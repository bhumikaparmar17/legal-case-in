const express = require('express')
const router = express.Router()
const path = require('path')
const fs = require('fs')
const crypto = require('crypto')
const db = require('../config/db')
const { createToken, requireAuth } = require('../middleware/auth')
const { officeDate, officeDateTime } = require('../utils/officeDate')
const { checkAmounts, requireName } = require('../utils/validate')
const { DATA_DIR, UPLOADS_DOCS_DIR } = require('../utils/storagePaths')
const { limitLogin } = require('../middleware/loginLimiter')
const { hashPassword, verifyPassword, isLegacyHash } = require('../utils/password')

// Every route below needs a login token, except the public ones listed in middleware/auth.js
router.use(requireAuth)

function readJsonFile(filePath, defaultVal = []) {
  try {
    if (!fs.existsSync(filePath)) return defaultVal
    const content = fs.readFileSync(filePath, 'utf8')
    return JSON.parse(content || '[]')
  } catch (e) {
    return defaultVal
  }
}

function writeJsonFile(filePath, data) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8')
  } catch (e) {
    console.error(`Error writing to ${filePath}:`, e)
  }
}

// Table name normalization map to guarantee all queries match lowercase database tables on Linux/Railway
const KNOWN_TABLES = [
  'clientmaster', 'casemaster', 'casenext', 'billing', 'payment',
  'expenseheadmaster', 'expense', 'waitinglist', 'announcements', 'clientinformation',
  'advocate_settings', 'client_extra_contacts'
]
const TABLE_REGEX = new RegExp(`\\b(${KNOWN_TABLES.join('|')})\\b`, 'gi')

// Helper function to execute query safely across Windows and Linux
async function query(sql, params = []) {
  const normalizedSql = typeof sql === 'string'
    ? sql.replace(TABLE_REGEX, (match) => match.toLowerCase())
    : sql
  const [rows] = await db.query(normalizedSql, params)
  return rows
}

// Update/delete must receive the exact database ID. A temporary frontend ID such as
// "PM-3001" is rejected, so it can never be turned into record 3001.
function requireId(pattern = /^\d+$/) {
  return (req, res, next) =>
    pattern.test(req.params.id) ? next() : res.status(400).json({ error: 'Invalid record ID' })
}

// Columns added by db/phase5_add_columns.sql. Until that file has been run they are
// missing: nothing is saved in them and the app works as before.
const foundColumns = new Set()
async function hasColumn(table, column) {
  const key = `${table}.${column}`
  if (!foundColumns.has(key)) {
    try {
      const rows = await query(`SHOW COLUMNS FROM ${table}`)
      rows.forEach((r) => foundColumns.add(`${table}.${r.Field}`))
    } catch (err) {
      // a table from db/phase8 that is not there yet is expected
      if (err.code !== 'ER_NO_SUCH_TABLE') console.warn(`${table} column check:`, err.message)
    }
  }
  return foundColumns.has(key)
}

async function saveNewColumns(table, id, values) {
  for (const [column, value] of Object.entries(values)) {
    if (value === undefined || !(await hasColumn(table, column))) continue
    await query(`UPDATE ${table} SET ${column} = ? WHERE ID = ?`, [value, id])
  }
}

// Only a real case ID is stored; "CLIENT-5" and the like mean the payment has no case
const toCaseId = (value) => (value === undefined ? undefined : /^\d+$/.test(String(value)) ? Number(value) : null)

// A blank fee box means "no fee", which the database stores as NULL
const toFees = (value) => (value === undefined ? undefined : value === '' || value === null ? null : Number(value))

async function paidByCase() {
  if (!(await hasColumn('payment', 'CaseId'))) return new Map()
  const rows = await query('SELECT CaseId, SUM(Amount) AS paid FROM payment WHERE CaseId IS NOT NULL GROUP BY CaseId')
  return new Map(rows.map((r) => [String(r.CaseId), Number(r.paid || 0)]))
}

function caseMoney(row, paidMap) {
  if (row.TotalFees === undefined) return {}
  const totalFees = Number(row.TotalFees || 0)
  const paidAmount = paidMap.get(String(row.ID)) || 0
  return { totalFees, paidAmount, dueAmount: Math.max(0, totalFees - paidAmount) }
}

const billExtras = (row) => (row.WrittenOff === undefined ? {} : { writtenOff: Number(row.WrittenOff || 0) })

const toBillId = toCaseId // same rule: only a real ID is stored

function paymentExtras(row) {
  return {
    ...(row.BillId !== undefined && { billId: row.BillId ? String(row.BillId) : '' }),
    ...(row.CaseId !== undefined && { caseId: row.CaseId ? String(row.CaseId) : '' }),
    ...(row.PaymentMode && { mode: row.PaymentMode, paymentMode: row.PaymentMode }),
  }
}

// =====================================================================
// 1. CLIENT MASTER APIS
// =====================================================================
let clientExtraReady = false
async function ensureClientExtraTable() {
  if (clientExtraReady) return
  await query(`
    CREATE TABLE IF NOT EXISTS client_extra_contacts (
      ClientId INT PRIMARY KEY,
      OtherPhonesJson TEXT,
      OtherRefsJson TEXT
    )
  `)
  clientExtraReady = true
}

function parseJsonArr(raw) {
  if (!raw) return []
  try {
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

router.get('/clients', async (req, res) => {
  try {
    await ensureClientExtraTable()
    await ensureWaitingListFeeColumn()
    await ensureCaseNextOutsiderColumns()
    const rows = await query(`
      SELECT c.*, ex.OtherPhonesJson, ex.OtherRefsJson
      FROM clientmaster c
      LEFT JOIN client_extra_contacts ex ON ex.ClientId = c.ID
      ORDER BY c.ID DESC
    `)
    const clients = rows.map((r) => {
      const otherPhones = parseJsonArr(r.OtherPhonesJson)
      const otherReferences = parseJsonArr(r.OtherRefsJson)
      const firstOtherPhone = otherPhones.find((p) => p && p.phone)?.phone || ''
      return {
        id: String(r.ID),
        name: r.ClientName || '',
        relation: r.So || '',
        address: r.Address || '',
        phone: r.PhoneNo || '',
        extraPhone: firstOtherPhone,
        otherPhones,
        referenceName: r.RefName || '',
        referencePhone: r.RefPhNo || '',
        otherReferences,
        fees: Number(r.ConFees || 0),
        date: r.ClientDate || '',
        createdAt: r.created_at,
      }
    })
    res.json(clients)
  } catch (err) {
    console.error('Error fetching clients:', err)
    res.status(500).json({ error: 'Failed to fetch clients' })
  }
})

router.post('/clients', requireName('name'), checkAmounts('fees'), async (req, res) => {
  try {
    await ensureClientExtraTable()
    await ensureWaitingListFeeColumn()
    await ensureCaseNextOutsiderColumns()
    const { name, relation, address, phone, referenceName, referencePhone, fees, date, otherPhones, otherReferences } = req.body
    // Two people saving at the same moment can get the same next ID: take a new one and retry
    let nextId
    for (let attempt = 1; ; attempt += 1) {
      const [maxRow] = await query('SELECT COALESCE(MAX(ID), 0) + 1 AS nextId FROM clientmaster')
      nextId = maxRow ? maxRow.nextId : 1
      try {
        await query(
          'INSERT INTO clientmaster (ID, ClientName, So, Address, PhoneNo, RefName, RefPhNo, ConFees, ClientDate) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [nextId, name || '', relation || '', address || '', phone || '', referenceName || '', referencePhone || '', Number(fees || 0), date || '']
        )
        break
      } catch (err) {
        if (err.code !== 'ER_DUP_ENTRY' || attempt >= 5) throw err
      }
    }

    const cleanPhones = Array.isArray(otherPhones) ? otherPhones.filter((p) => p && (p.name || p.phone)) : []
    const cleanRefs = Array.isArray(otherReferences) ? otherReferences.filter((r) => r && (r.name || r.phone)) : []
    if (cleanPhones.length > 0 || cleanRefs.length > 0) {
      await query(
        'INSERT INTO client_extra_contacts (ClientId, OtherPhonesJson, OtherRefsJson) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE OtherPhonesJson = VALUES(OtherPhonesJson), OtherRefsJson = VALUES(OtherRefsJson)',
        [nextId, JSON.stringify(cleanPhones), JSON.stringify(cleanRefs)]
      )
    }

    const newClient = {
      id: String(nextId),
      name: name || '',
      relation: relation || '',
      address: address || '',
      phone: phone || '',
      extraPhone: cleanPhones.find((p) => p.phone)?.phone || '',
      otherPhones: cleanPhones,
      referenceName: referenceName || '',
      referencePhone: referencePhone || '',
      otherReferences: cleanRefs,
      fees: Number(fees || 0),
      date: date || '',
    }
    res.status(201).json(newClient)
  } catch (err) {
    console.error('Error creating client:', err)
    res.status(500).json({ error: 'Failed to create client' })
  }
})

router.put('/clients/:id', requireId(), requireName('name'), checkAmounts('fees'), async (req, res) => {
  try {
    await ensureClientExtraTable()
    await ensureWaitingListFeeColumn()
    await ensureCaseNextOutsiderColumns()
    const numericId = parseInt(String(req.params.id).replace(/\D/g, ''), 10)
    if (!numericId) {
      return res.status(400).json({ error: 'Invalid client ID' })
    }
    const [existing] = await query('SELECT * FROM clientmaster WHERE ID = ?', [numericId])
    if (!existing) {
      return res.status(404).json({ error: 'Client not found' })
    }
    // Fields that are not sent keep their saved value
    const {
      name = existing.ClientName,
      relation = existing.So,
      address = existing.Address,
      phone = existing.PhoneNo,
      referenceName = existing.RefName,
      referencePhone = existing.RefPhNo,
      fees = existing.ConFees,
      date = existing.ClientDate,
    } = req.body
    let { otherPhones, otherReferences } = req.body
    if (otherPhones === undefined || otherReferences === undefined) {
      const [extra] = await query('SELECT * FROM client_extra_contacts WHERE ClientId = ?', [numericId])
      if (otherPhones === undefined) otherPhones = parseJsonArr(extra?.OtherPhonesJson)
      if (otherReferences === undefined) otherReferences = parseJsonArr(extra?.OtherRefsJson)
    }
    await query(
      'UPDATE clientmaster SET ClientName = ?, So = ?, Address = ?, PhoneNo = ?, RefName = ?, RefPhNo = ?, ConFees = ?, ClientDate = ? WHERE ID = ?',
      [name || '', relation || '', address || '', phone || '', referenceName || '', referencePhone || '', Number(fees || 0), date || '', numericId]
    )

    const cleanPhones = Array.isArray(otherPhones) ? otherPhones.filter((p) => p && (p.name || p.phone)) : []
    const cleanRefs = Array.isArray(otherReferences) ? otherReferences.filter((r) => r && (r.name || r.phone)) : []
    await query(
      'INSERT INTO client_extra_contacts (ClientId, OtherPhonesJson, OtherRefsJson) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE OtherPhonesJson = VALUES(OtherPhonesJson), OtherRefsJson = VALUES(OtherRefsJson)',
      [numericId, JSON.stringify(cleanPhones), JSON.stringify(cleanRefs)]
    )

    res.json({
      id: String(numericId),
      name,
      relation,
      address,
      phone,
      extraPhone: cleanPhones.find((p) => p.phone)?.phone || '',
      otherPhones: cleanPhones,
      referenceName,
      referencePhone,
      otherReferences: cleanRefs,
      fees: Number(fees || 0),
      date,
    })
  } catch (err) {
    console.error('Error updating client:', err)
    res.status(500).json({ error: 'Failed to update client' })
  }
})

router.delete('/clients/:id', requireId(), async (req, res) => {
  try {
    await ensureClientExtraTable()
    await ensureWaitingListFeeColumn()
    await ensureCaseNextOutsiderColumns()
    const numericId = parseInt(String(req.params.id).replace(/\D/g, ''), 10)
    if (!numericId) {
      return res.status(400).json({ error: 'Invalid client ID' })
    }
    // A client with records is kept, so no case, bill or payment is left without an owner
    const [linked] = await query(
      `SELECT
        (SELECT COUNT(*) FROM casemaster WHERE ClientId = ?) AS cases,
        (SELECT COUNT(*) FROM billing WHERE ClientId = ?) AS bills,
        (SELECT COUNT(*) FROM payment WHERE ClientId = ?) AS payments`,
      [numericId, numericId, numericId]
    )
    if (linked && (Number(linked.cases) || Number(linked.bills) || Number(linked.payments))) {
      return res.status(409).json({
        error: `Cannot delete this client: ${linked.cases} case(s), ${linked.bills} bill(s) and ${linked.payments} payment(s) are linked. Delete those first.`,
      })
    }
    if (await hasConsultancyTable()) {
      const [used] = await query('SELECT COUNT(*) as count FROM consultancy WHERE ClientId = ?', [numericId])
      if (used && Number(used.count)) {
        return res.status(409).json({ error: 'Cannot delete this client: consultancy entries are linked. Delete those first.' })
      }
    }
    await query('DELETE FROM client_extra_contacts WHERE ClientId = ?', [numericId])
    const result = await query('DELETE FROM clientmaster WHERE ID = ?', [numericId])
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Client not found' })
    }
    res.json({ success: true, id: String(numericId) })
  } catch (err) {
    console.error('Error deleting client:', err)
    res.status(500).json({ error: 'Failed to delete client' })
  }
})

// =====================================================================
// 2. CASE MASTER APIS
// =====================================================================
router.get('/cases', async (req, res) => {
  try {
    const sql = `
      SELECT c.*, cl.ClientName, cl.PhoneNo as ClientPhone,
        (SELECT NextDate FROM casenext cn WHERE cn.CaseId = c.ID ORDER BY cn.ID DESC LIMIT 1) as NextDate,
        (SELECT cn.For FROM casenext cn WHERE cn.CaseId = c.ID ORDER BY cn.ID DESC LIMIT 1) as NextFor,
        (SELECT cn.CourtName FROM casenext cn WHERE cn.CaseId = c.ID ORDER BY cn.ID DESC LIMIT 1) as NextCourt
      FROM casemaster c
      LEFT JOIN clientmaster cl ON c.ClientId = cl.ID
      ORDER BY c.ID DESC
    `
    const rows = await query(sql)
    const paidMap = await paidByCase()
    const cases = rows.map((r) => ({
      id: String(r.ID),
      clientId: r.ClientId ? String(r.ClientId) : '',
      clientName: r.ClientName || '',
      phone: r.ClientPhone || '',
      caseNo: r.CaseNo || '',
      psCaseNo: r.PsCaseNo || '',
      courtName: r.CourtName || '',
      startDate: r.StartDate || '',
      ppName: r.PPName || '',
      psCaseDate: r.PsCaseDate || '',
      rackNo: r.RackNo || '',
      roomNo: r.RoomNo || '',
      underSection: r.Us || '',
      caseFor: r.For || '',
      lcName: r.LcName || '',
      versusName: r.VersusName || '',
      adAdvName: r.AdAdvName || '',
      caseDetails: r.CaseDetails || '',
      nextDate: r.NextDate || '',
      nextFor: r.NextFor || '',
      nextCourt: r.NextCourt || '',
      ...caseMoney(r, paidMap),
    }))
    res.json(cases)
  } catch (err) {
    console.error('Error fetching cases:', err)
    res.status(500).json({ error: 'Failed to fetch cases' })
  }
})

router.post('/cases/bulk', async (req, res) => {
  try {
    const cases = req.body
    if (!Array.isArray(cases) || cases.length === 0) {
      return res.status(400).json({ error: 'Expected non-empty array of cases' })
    }

    let insertedCount = 0
    for (const c of cases) {
      const parsedClientId = c.clientId ? parseInt(String(c.clientId).replace(/\D/g, ''), 10) || null : null
      const result = await query(
        `INSERT INTO casemaster 
        (ClientId, CaseNo, PsCaseNo, CourtName, StartDate, PPName, PsCaseDate, RackNo, RoomNo, Us, \`For\`, LcName, VersusName, AdAdvName, CaseDetails) 
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          parsedClientId, c.caseNo || '', c.psCaseNo || '', c.courtName || '', c.startDate || '',
          c.ppName || '', c.psCaseDate || '', c.rackNo || '', c.roomNo || '', c.underSection || c.us || '',
          c.caseFor || c.for || c.purpose || '', c.lcName || c.lc || '', c.versusName || c.vsName || '', c.adAdvName || '', c.caseDetails || c.notes || ''
        ]
      )
      const caseId = result.insertId
      if (c.nextDate) {
        await query(
          `INSERT INTO casenext (CaseId, NextDate, \`For\`, CourtName, PPName) VALUES (?, ?, ?, ?, ?)`,
          [caseId, c.nextDate, c.nextFor || c.caseFor || c.purpose || '', c.courtName || '', c.ppName || '']
        )
      }
      insertedCount++
    }

    res.status(201).json({ success: true, count: insertedCount })
  } catch (err) {
    console.error('Bulk case import error:', err)
    res.status(500).json({ error: 'Failed to bulk import cases' })
  }
})

router.post('/cases', checkAmounts('totalFees'), async (req, res) => {
  try {
    const {
      clientId, caseNo, psCaseNo, courtName, startDate, ppName, psCaseDate,
      rackNo, roomNo, underSection, caseFor, lcName, versusName, adAdvName,
      caseDetails, nextDate, nextFor
    } = req.body

    const parsedClientId = clientId ? parseInt(String(clientId).replace(/\D/g, ''), 10) || null : null

    const result = await query(
      `INSERT INTO casemaster 
      (ClientId, CaseNo, PsCaseNo, CourtName, StartDate, PPName, PsCaseDate, RackNo, RoomNo, Us, \`For\`, LcName, VersusName, AdAdvName, CaseDetails) 
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        parsedClientId, caseNo || '', psCaseNo || '', courtName || '', startDate || '',
        ppName || '', psCaseDate || '', rackNo || '', roomNo || '', underSection || '',
        caseFor || '', lcName || '', versusName || '', adAdvName || '', caseDetails || ''
      ]
    )

    const caseId = result.insertId
    await saveNewColumns('casemaster', caseId, { TotalFees: toFees(req.body.totalFees) })

    // Insert initial next date in casenext if provided
    if (nextDate) {
      await query(
        `INSERT INTO casenext (CaseId, NextDate, \`For\`, CourtName, PPName) VALUES (?, ?, ?, ?, ?)`,
        [caseId, nextDate, nextFor || caseFor || '', courtName || '', ppName || '']
      )
    }

    res.status(201).json({
      id: String(caseId),
      clientId: parsedClientId ? String(parsedClientId) : '',
      caseNo,
      psCaseNo,
      courtName,
      startDate,
      ppName,
      psCaseDate,
      rackNo,
      roomNo,
      underSection,
      caseFor,
      lcName,
      versusName,
      adAdvName,
      caseDetails,
      nextDate: nextDate || '',
      nextFor: nextFor || '',
    })
  } catch (err) {
    console.error('Error creating case:', err)
    res.status(500).json({ error: 'Failed to create case' })
  }
})

router.put('/cases/:id', requireId(), checkAmounts('totalFees'), async (req, res) => {
  try {
    const { id } = req.params
    const [existing] = await query('SELECT * FROM casemaster WHERE ID = ?', [id])
    if (!existing) {
      return res.status(404).json({ error: 'Case not found' })
    }

    const clientIdVal = req.body.clientId !== undefined
      ? (req.body.clientId ? parseInt(String(req.body.clientId).replace(/\D/g, ''), 10) || null : null)
      : existing.ClientId

    const caseNoVal = req.body.caseNo !== undefined ? req.body.caseNo : existing.CaseNo
    const psCaseNoVal = req.body.psCaseNo !== undefined ? req.body.psCaseNo : (req.body.otherCaseNumber !== undefined ? req.body.otherCaseNumber : existing.PsCaseNo)
    const courtNameVal = req.body.courtName !== undefined ? req.body.courtName : existing.CourtName
    const startDateVal = req.body.startDate !== undefined ? req.body.startDate : existing.StartDate
    const ppNameVal = req.body.ppName !== undefined ? req.body.ppName : existing.PPName
    const psCaseDateVal = req.body.psCaseDate !== undefined ? req.body.psCaseDate : existing.PsCaseDate
    const rackNoVal = req.body.rackNo !== undefined ? req.body.rackNo : existing.RackNo
    const roomNoVal = req.body.roomNo !== undefined ? req.body.roomNo : existing.RoomNo
    const underSectionVal = req.body.underSection !== undefined ? req.body.underSection : (req.body.us !== undefined ? req.body.us : existing.Us)
    const forVal = req.body.caseFor !== undefined ? req.body.caseFor : (req.body.purpose !== undefined ? req.body.purpose : (req.body.for !== undefined ? req.body.for : existing.For))
    const lcNameVal = req.body.lcName !== undefined ? req.body.lcName : (req.body.lc !== undefined ? req.body.lc : existing.LcName)
    const versusNameVal = req.body.versusName !== undefined ? req.body.versusName : (req.body.vsName !== undefined ? req.body.vsName : existing.VersusName)
    const adAdvNameVal = req.body.adAdvName !== undefined ? req.body.adAdvName : existing.AdAdvName
    const caseDetailsVal = req.body.caseDetails !== undefined ? req.body.caseDetails : (req.body.notes !== undefined ? req.body.notes : existing.CaseDetails)

    await query(
      `UPDATE casemaster SET 
      ClientId = ?, CaseNo = ?, PsCaseNo = ?, CourtName = ?, StartDate = ?, PPName = ?, 
      PsCaseDate = ?, RackNo = ?, RoomNo = ?, Us = ?, \`For\` = ?, LcName = ?, 
      VersusName = ?, AdAdvName = ?, CaseDetails = ?
      WHERE ID = ?`,
      [
        clientIdVal, caseNoVal || '', psCaseNoVal || '', courtNameVal || '', startDateVal || '',
        ppNameVal || '', psCaseDateVal || '', rackNoVal || '', roomNoVal || '', underSectionVal || '',
        forVal || '', lcNameVal || '', versusNameVal || '', adAdvNameVal || '', caseDetailsVal || '',
        id
      ]
    )

    await saveNewColumns('casemaster', id, { TotalFees: toFees(req.body.totalFees) })

    // "Clear Date Only": blank the current appearance date. Hearing rows are kept, none are deleted.
    if (req.body.clearNextDate === true) {
      const [latest] = await query('SELECT NextDate FROM casenext WHERE CaseId = ? ORDER BY ID DESC LIMIT 1', [id])
      if (latest && latest.NextDate) {
        await query("UPDATE casenext SET NextDate = '' WHERE CaseId = ? AND NextDate = ?", [id, latest.NextDate])
      }
    }

    const nextDateVal = req.body.nextDate
    const nextForVal = req.body.nextFor || req.body.purpose || req.body.caseFor || req.body.for || forVal
    if (nextDateVal) {
      const [current] = await query('SELECT * FROM casenext WHERE CaseId = ? ORDER BY ID DESC LIMIT 1', [id])
      if (current && current.NextDate === nextDateVal) {
        // Same date: no new hearing row. Carry over only what was actually changed.
        const changed = (sent, saved) => sent !== undefined && sent !== (saved || '')
        const hearingFor = req.body.nextFor || current.For
        const hearingCourt = changed(req.body.courtName, existing.CourtName) ? req.body.courtName : current.CourtName
        const hearingPP = changed(req.body.ppName, existing.PPName) ? req.body.ppName : current.PPName
        await query('UPDATE casenext SET `For` = ?, CourtName = ?, PPName = ? WHERE ID = ?', [
          hearingFor || '', hearingCourt || '', hearingPP || '', current.ID,
        ])
      } else {
        await query(
          `INSERT INTO casenext (CaseId, NextDate, \`For\`, CourtName, PPName) VALUES (?, ?, ?, ?, ?)`,
          [id, nextDateVal, nextForVal || '', courtNameVal || '', ppNameVal || '']
        )
      }
    }

    res.json({
      id: String(id),
      clientId: clientIdVal ? String(clientIdVal) : '',
      caseNo: caseNoVal,
      psCaseNo: psCaseNoVal,
      courtName: courtNameVal,
      startDate: startDateVal,
      ppName: ppNameVal,
      psCaseDate: psCaseDateVal,
      rackNo: rackNoVal,
      roomNo: roomNoVal,
      underSection: underSectionVal,
      caseFor: forVal,
      lcName: lcNameVal,
      versusName: versusNameVal,
      adAdvName: adAdvNameVal,
      caseDetails: caseDetailsVal,
      nextDate: nextDateVal || '',
      nextFor: nextForVal || '',
    })
  } catch (err) {
    console.error('Error updating case:', err)
    res.status(500).json({ error: 'Failed to update case' })
  }
})

router.delete('/cases/:id', requireId(), async (req, res) => {
  try {
    const { id } = req.params
    await query('DELETE FROM casenext WHERE CaseId = ?', [id])
    const result = await query('DELETE FROM casemaster WHERE ID = ?', [id])
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Case not found' })
    }
    res.json({ success: true, id })
  } catch (err) {
    console.error('Error deleting case:', err)
    res.status(500).json({ error: 'Failed to delete case' })
  }
})

// =====================================================================
// 3. CASE NEXT / REMINDERS APIS
// =====================================================================
let caseNextOutsiderColumnsEnsured = false

async function ensureCaseNextOutsiderColumns() {
  if (caseNextOutsiderColumnsEnsured) return
  const cols = [
    "ALTER TABLE casenext ADD COLUMN ClientName VARCHAR(255) DEFAULT ''",
    "ALTER TABLE casenext ADD COLUMN PhoneNo VARCHAR(50) DEFAULT ''",
    "ALTER TABLE casenext ADD COLUMN CaseNo VARCHAR(100) DEFAULT ''",
    'ALTER TABLE casenext ADD COLUMN IsOutsider TINYINT(1) NOT NULL DEFAULT 0',
  ]
  for (const sql of cols) {
    try {
      await query(sql)
    } catch (err) {
      if (!String(err.message || '').includes('Duplicate column')) {
        console.warn('casenext column check:', err.message)
      }
    }
  }
  caseNextOutsiderColumnsEnsured = true
}

router.get('/reminders', async (req, res) => {
  try {
    await ensureCaseNextOutsiderColumns()
    const sql = `
      SELECT cn.*,
        COALESCE(NULLIF(c.CaseNo, ''), cn.CaseNo, '') AS ResolvedCaseNo,
        c.VersusName,
        COALESCE(NULLIF(cl.ClientName, ''), cn.ClientName, '') AS ResolvedClientName,
        COALESCE(NULLIF(cl.PhoneNo, ''), cn.PhoneNo, '') AS ResolvedPhoneNo
      FROM casenext cn
      LEFT JOIN casemaster c ON cn.CaseId = c.ID
      LEFT JOIN clientmaster cl ON c.ClientId = cl.ID
      ORDER BY cn.NextDate ASC
    `
    const rows = await query(sql)
    const reminders = rows.map((r) => ({
      id: String(r.ID),
      caseId: r.CaseId ? String(r.CaseId) : '',
      caseNo: r.ResolvedCaseNo || '',
      clientName: r.ResolvedClientName || '',
      phone: r.ResolvedPhoneNo || '',
      nextDate: r.NextDate || '',
      hearingDate: r.NextDate || '',
      date: r.NextDate || '',
      for: r.For || '',
      stage: r.For || '',
      reasons: r.For || '',
      courtName: r.CourtName || '',
      ppName: r.PPName || '',
      otherAc: r.OtherAc || '',
      notes: r.OtherAc || '',
      isOutsider: Boolean(r.IsOutsider),
      status: 'Active',
    }))
    res.json(reminders)
  } catch (err) {
    console.error('Error fetching reminders:', err)
    res.status(500).json({ error: 'Failed to fetch reminders' })
  }
})

router.post('/reminders', async (req, res) => {
  try {
    await ensureCaseNextOutsiderColumns()
    const {
      caseId, caseNo, nextDate, hearingDate, date, stage,
      courtName, courtNo, ppName, otherAc, notes, reasons,
      clientName, phone, isOutsider,
    } = req.body
    const outsiderFlag = Boolean(isOutsider)
    const dateVal = nextDate || hearingDate || date || ''
    const stageVal = req.body.for || stage || reasons || ''
    const courtVal = courtName || courtNo || ''
    const notesVal = otherAc || notes || ''
    const clientNameVal = String(clientName || '').trim()
    const phoneVal = String(phone || '').trim()
    const caseNoVal = String(caseNo || '').trim()
    let parsedCaseId = !outsiderFlag && caseId ? parseInt(String(caseId).replace(/\D/g, ''), 10) || null : null

    if (!outsiderFlag) {
      // Without a caseId, link only on an exact match that points to a single case.
      // A wrong link is worse than none: the reminder keeps its typed case number and name.
      if (!parsedCaseId && caseNoVal) {
        let matches = await query('SELECT ID, CourtName FROM casemaster WHERE CaseNo = ?', [caseNoVal])
        if (matches.length > 1 && courtVal) {
          matches = matches.filter((c) => String(c.CourtName || '').trim().toLowerCase() === courtVal.trim().toLowerCase())
        }
        if (matches.length === 1) parsedCaseId = matches[0].ID
      } else if (!parsedCaseId && clientNameVal) {
        const matches = await query(
          `SELECT c.ID FROM casemaster c 
           LEFT JOIN clientmaster cl ON c.ClientId = cl.ID 
           WHERE cl.ClientName = ?`,
          [clientNameVal]
        )
        if (matches.length === 1) parsedCaseId = matches[0].ID
      }
    }

    if (parsedCaseId && dateVal) {
      const [same] = await query(
        'SELECT * FROM casenext WHERE CaseId = ? AND NextDate = ? ORDER BY ID DESC LIMIT 1',
        [parsedCaseId, dateVal]
      )
      if (same) {
        const merged = {
          for: stageVal || same.For || '',
          courtName: courtVal || same.CourtName || '',
          ppName: ppName || same.PPName || '',
          notes: same.OtherAc || notesVal,
        }
        await query('UPDATE casenext SET `For` = ?, CourtName = ?, PPName = ?, OtherAc = ? WHERE ID = ?', [
          merged.for, merged.courtName, merged.ppName, merged.notes, same.ID,
        ])
        return res.status(200).json({
          id: String(same.ID),
          caseId: String(parsedCaseId),
          caseNo: caseNoVal,
          clientName: clientNameVal,
          phone: phoneVal,
          nextDate: dateVal,
          hearingDate: dateVal,
          date: dateVal,
          for: merged.for,
          stage: merged.for,
          reasons: merged.for,
          courtName: merged.courtName,
          courtNo: merged.courtName,
          ppName: merged.ppName,
          otherAc: merged.notes,
          notes: merged.notes,
          isOutsider: false,
          status: 'Active',
        })
      }
    }

    const result = await query(
      `INSERT INTO casenext (CaseId, NextDate, \`For\`, CourtName, PPName, OtherAc, ClientName, PhoneNo, CaseNo, IsOutsider) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [parsedCaseId, dateVal, stageVal, courtVal, ppName || '', notesVal, clientNameVal, phoneVal, caseNoVal, outsiderFlag ? 1 : 0]
    )

    res.status(201).json({
      id: String(result.insertId),
      caseId: parsedCaseId ? String(parsedCaseId) : '',
      caseNo: caseNoVal,
      clientName: clientNameVal,
      phone: phoneVal,
      nextDate: dateVal,
      hearingDate: dateVal,
      date: dateVal,
      for: stageVal,
      stage: stageVal,
      reasons: stageVal,
      courtName: courtVal,
      courtNo: courtVal,
      ppName: ppName || '',
      otherAc: notesVal,
      notes: notesVal,
      isOutsider: outsiderFlag,
      status: 'Active',
    })
  } catch (err) {
    console.error('Error saving reminder:', err)
    res.status(500).json({ error: 'Failed to save reminder' })
  }
})

router.put('/reminders/:id', requireId(), async (req, res) => {
  try {
    await ensureCaseNextOutsiderColumns()
    const { id } = req.params
    const numericId = parseInt(String(id).replace(/\D/g, ''), 10)
    if (!numericId || Number.isNaN(numericId)) {
      return res.status(404).json({ error: 'Reminder not found' })
    }
    const [existing] = await query('SELECT * FROM casenext WHERE ID = ?', [numericId])
    if (!existing) {
      return res.status(404).json({ error: 'Reminder not found' })
    }

    const dateVal = req.body.nextDate !== undefined ? req.body.nextDate : (req.body.hearingDate !== undefined ? req.body.hearingDate : (req.body.date !== undefined ? req.body.date : existing.NextDate))
    const stageVal = req.body.for !== undefined ? req.body.for : (req.body.stage !== undefined ? req.body.stage : (req.body.reasons !== undefined ? req.body.reasons : existing.For))
    const courtVal = req.body.courtName !== undefined ? req.body.courtName : (req.body.courtNo !== undefined ? req.body.courtNo : existing.CourtName)
    const ppVal = req.body.ppName !== undefined ? req.body.ppName : existing.PPName
    const notesVal = req.body.otherAc !== undefined ? req.body.otherAc : (req.body.notes !== undefined ? req.body.notes : existing.OtherAc)
    const clientNameVal = req.body.clientName !== undefined ? String(req.body.clientName || '').trim() : (existing.ClientName || '')
    const phoneVal = req.body.phone !== undefined ? String(req.body.phone || '').trim() : (existing.PhoneNo || '')
    const caseNoVal = req.body.caseNo !== undefined ? String(req.body.caseNo || '').trim() : (existing.CaseNo || '')
    const outsiderFlag = req.body.isOutsider !== undefined ? Boolean(req.body.isOutsider) : Boolean(existing.IsOutsider)

    await query(
      'UPDATE casenext SET NextDate = ?, `For` = ?, CourtName = ?, PPName = ?, OtherAc = ?, ClientName = ?, PhoneNo = ?, CaseNo = ?, IsOutsider = ? WHERE ID = ?',
      [dateVal || '', stageVal || '', courtVal || '', ppVal || '', notesVal || '', clientNameVal, phoneVal, caseNoVal, outsiderFlag ? 1 : 0, numericId]
    )

    res.json({
      id: String(numericId),
      caseId: existing.CaseId ? String(existing.CaseId) : '',
      caseNo: caseNoVal,
      clientName: clientNameVal,
      phone: phoneVal,
      nextDate: dateVal,
      hearingDate: dateVal,
      date: dateVal,
      for: stageVal,
      stage: stageVal,
      reasons: stageVal,
      courtName: courtVal,
      courtNo: courtVal,
      ppName: ppVal,
      otherAc: notesVal,
      notes: notesVal,
      isOutsider: outsiderFlag,
      status: 'Active',
    })
  } catch (err) {
    console.error('Error updating reminder:', err)
    res.status(500).json({ error: 'Failed to update reminder' })
  }
})

router.delete('/reminders/:id', requireId(), async (req, res) => {
  try {
    const { id } = req.params
    const numericId = parseInt(String(id).replace(/\D/g, ''), 10)
    if (!numericId || Number.isNaN(numericId)) {
      return res.status(404).json({ error: 'Reminder not found' })
    }
    const result = await query('DELETE FROM casenext WHERE ID = ?', [numericId])
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Reminder not found' })
    }
    res.json({ success: true, id: String(numericId) })
  } catch (err) {
    console.error('Error deleting reminder:', err)
    res.status(500).json({ error: 'Failed to delete reminder' })
  }
})

// =====================================================================
// 4. BILLING APIS
// =====================================================================
router.get('/bills', async (req, res) => {
  try {
    const sql = `
      SELECT b.*, cl.ClientName
      FROM billing b
      LEFT JOIN clientmaster cl ON b.ClientId = cl.ID
      ORDER BY b.ID DESC
    `
    const rows = await query(sql)
    const bills = rows.map((r) => ({
      id: String(r.ID),
      billNumber: `BILL-${r.ID}`,
      billNo: String(r.ID),
      billDate: r.BillingDate ? String(r.BillingDate).split(' ')[0] : '',
      date: r.BillingDate || '',
      billingDate: r.BillingDate || '',
      clientId: r.ClientId ? String(r.ClientId) : '',
      clientName: r.ClientName || '',
      amount: Number(r.Amount || 0),
      totalAmount: Number(r.Amount || 0),
      totalBillAmount: Number(r.Amount || 0),
      contractAmount: Number(r.Amount || 0),
      particulars: r.Details || '',
      details: r.Details || '',
      description: r.Details || '',
      ...billExtras(r),
    }))
    res.json(bills)
  } catch (err) {
    console.error('Error fetching bills:', err)
    res.status(500).json({ error: 'Failed to fetch bills' })
  }
})

router.post('/bills', checkAmounts('amount', 'totalAmount', 'totalBillAmount'), async (req, res) => {
  try {
    const {
      clientId, date, billingDate, billDate,
      amount, totalAmount, totalBillAmount,
      particulars, details, description, remarks
    } = req.body
    const parsedClientId = clientId ? parseInt(String(clientId).replace(/\D/g, ''), 10) || null : null
    const dateVal = billDate || billingDate || date || officeDate()
    const amountVal = Number(amount || totalAmount || totalBillAmount || 0)
    const detailsVal = particulars || details || description || remarks || ''

    const result = await query(
      'INSERT INTO billing (ClientId, BillingDate, Amount, Details) VALUES (?, ?, ?, ?)',
      [parsedClientId, dateVal, amountVal, detailsVal]
    )

    res.status(201).json({
      id: String(result.insertId),
      billNumber: `BILL-${result.insertId}`,
      billNo: String(result.insertId),
      clientId: parsedClientId ? String(parsedClientId) : '',
      date: dateVal,
      billingDate: dateVal,
      billDate: dateVal,
      amount: amountVal,
      totalAmount: amountVal,
      totalBillAmount: amountVal,
      particulars: detailsVal,
      details: detailsVal,
      description: detailsVal,
    })
  } catch (err) {
    console.error('Error saving bill:', err)
    res.status(500).json({ error: 'Failed to save bill' })
  }
})

router.put('/bills/:id', requireId(), checkAmounts('amount', 'totalAmount', 'totalBillAmount', 'writtenOff'), async (req, res) => {
  try {
    const numericId = parseInt(String(req.params.id).replace(/\D/g, ''), 10)
    if (!numericId) {
      return res.status(400).json({ error: 'Invalid bill ID' })
    }

    const {
      clientId, date, billingDate, billDate,
      amount, totalAmount, totalBillAmount,
      particulars, details, description, remarks
    } = req.body

    const [existing] = await query('SELECT * FROM billing WHERE ID = ?', [numericId])
    if (!existing) {
      return res.status(404).json({ error: 'Bill not found' })
    }
    // Fields that are not sent keep their saved value
    const sent = (...values) => values.some((v) => v !== undefined)
    const parsedClientId = sent(clientId)
      ? (clientId ? parseInt(String(clientId).replace(/\D/g, ''), 10) || null : null)
      : existing.ClientId
    const dateVal = billDate || billingDate || date || existing.BillingDate || officeDate()
    const amountVal = sent(amount, totalAmount, totalBillAmount)
      ? Number(amount || totalAmount || totalBillAmount || 0)
      : Number(existing.Amount || 0)
    const detailsVal = sent(particulars, details, description, remarks)
      ? particulars || details || description || remarks || ''
      : existing.Details || ''

    await query(
      'UPDATE billing SET ClientId = ?, BillingDate = ?, Amount = ?, Details = ? WHERE ID = ?',
      [parsedClientId, dateVal, amountVal, detailsVal, numericId]
    )
    await saveNewColumns('billing', numericId, { WrittenOff: req.body.writtenOff })

    res.json({
      id: String(numericId),
      billNumber: `BILL-${numericId}`,
      clientId: parsedClientId ? String(parsedClientId) : '',
      date: dateVal,
      billingDate: dateVal,
      billDate: dateVal,
      amount: amountVal,
      totalAmount: amountVal,
      totalBillAmount: amountVal,
      particulars: detailsVal,
      details: detailsVal,
      description: detailsVal,
    })
  } catch (err) {
    console.error('Error updating bill:', err)
    res.status(500).json({ error: 'Failed to update bill' })
  }
})

router.delete('/bills/:id', requireId(), async (req, res) => {
  try {
    const numericId = parseInt(String(req.params.id).replace(/\D/g, ''), 10)
    if (!numericId) {
      return res.status(400).json({ error: 'Invalid bill ID' })
    }
    const result = await query('DELETE FROM billing WHERE ID = ?', [numericId])
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Bill not found' })
    }
    res.json({ success: true, id: String(numericId) })
  } catch (err) {
    console.error('Error deleting bill:', err)
    res.status(500).json({ error: 'Failed to delete bill' })
  }
})

// =====================================================================
// 5. PAYMENT APIS
// =====================================================================
router.get('/payments', async (req, res) => {
  try {
    const sql = `
      SELECT p.*, cl.ClientName
      FROM payment p
      LEFT JOIN clientmaster cl ON p.ClientId = cl.ID
      ORDER BY p.ID DESC
    `
    const rows = await query(sql)
    const payments = rows.map((r) => ({
      id: String(r.ID),
      receiptNo: `REC-${r.ID}`,
      receiptNumber: `REC-${r.ID}`,
      clientId: r.ClientId ? String(r.ClientId) : '',
      clientName: r.ClientName || '',
      date: r.PaymentDate ? String(r.PaymentDate).split(' ')[0] : '',
      paymentDate: r.PaymentDate ? String(r.PaymentDate).split(' ')[0] : '',
      amount: Number(r.Amount || 0),
      paidAmount: Number(r.Amount || 0),
      remarks: r.Details || '',
      details: r.Details || '',
      paymentMode: r.Details || 'Cash',
      ...paymentExtras(r),
    }))
    res.json(payments)
  } catch (err) {
    console.error('Error fetching payments:', err)
    res.status(500).json({ error: 'Failed to fetch payments' })
  }
})

router.post('/payments', checkAmounts('amount', 'paidAmount'), async (req, res) => {
  try {
    const { clientId, date, paymentDate, amount, paidAmount, remarks, details } = req.body
    const parsedClientId = clientId ? parseInt(String(clientId).replace(/\D/g, ''), 10) || null : null
    const dateVal = paymentDate || date || officeDate()
    const amountVal = Number(amount || paidAmount || 0)
    const detailsVal = remarks || details || ''

    // Duplicate submission prevention: check for identical payment in the last 5 seconds
    if (parsedClientId && amountVal > 0) {
      const existing = await query(
        `SELECT ID, ClientId, PaymentDate, Amount, Details 
         FROM payment 
         WHERE ClientId = ? AND PaymentDate = ? AND Amount = ? 
           AND created_at >= NOW() - INTERVAL 5 SECOND
         ORDER BY ID DESC LIMIT 1`,
        [parsedClientId, dateVal, amountVal]
      )
      if (existing && existing.length > 0) {
        return res.status(200).json({
          id: String(existing[0].ID),
          clientId: parsedClientId ? String(parsedClientId) : '',
          date: dateVal,
          paymentDate: dateVal,
          amount: amountVal,
          paidAmount: amountVal,
          remarks: detailsVal,
          details: detailsVal,
          duplicatePrevented: true,
        })
      }
    }

    const result = await query(
      'INSERT INTO payment (ClientId, PaymentDate, Amount, Details) VALUES (?, ?, ?, ?)',
      [parsedClientId, dateVal, amountVal, detailsVal]
    )
    await saveNewColumns('payment', result.insertId, {
      CaseId: toCaseId(req.body.caseId),
      BillId: toBillId(req.body.billId),
      PaymentMode: req.body.paymentMode || undefined,
    })

    res.status(201).json({
      id: String(result.insertId),
      clientId: parsedClientId ? String(parsedClientId) : '',
      date: dateVal,
      paymentDate: dateVal,
      amount: amountVal,
      paidAmount: amountVal,
      remarks: detailsVal,
      details: detailsVal,
    })
  } catch (err) {
    console.error('Error saving payment:', err)
    res.status(500).json({ error: 'Failed to save payment' })
  }
})

router.put('/payments/:id', requireId(), checkAmounts('amount', 'paidAmount'), async (req, res) => {
  try {
    const { id } = req.params
    const numericId = parseInt(String(id).replace(/\D/g, ''), 10) || id
    const { clientId, date, paymentDate, amount, paidAmount, remarks, details } = req.body
    const [existing] = await query('SELECT ID FROM payment WHERE ID = ?', [numericId])
    if (!existing) {
      return res.status(404).json({ error: 'Payment not found' })
    }

    const updates = []
    const params = []

    if (clientId !== undefined) {
      const parsedClientId = clientId ? parseInt(String(clientId).replace(/\D/g, ''), 10) || null : null
      updates.push('ClientId = ?')
      params.push(parsedClientId)
    }
    if (paymentDate !== undefined || date !== undefined) {
      updates.push('PaymentDate = ?')
      params.push(paymentDate || date)
    }
    if (amount !== undefined || paidAmount !== undefined) {
      updates.push('Amount = ?')
      params.push(Number(amount !== undefined ? amount : paidAmount))
    }
    if (details !== undefined || remarks !== undefined) {
      updates.push('Details = ?')
      params.push(details !== undefined ? details : remarks)
    }

    if (updates.length > 0) {
      params.push(numericId)
      await query(`UPDATE payment SET ${updates.join(', ')} WHERE ID = ?`, params)
    }
    await saveNewColumns('payment', numericId, {
      CaseId: toCaseId(req.body.caseId),
      BillId: toBillId(req.body.billId),
      PaymentMode: req.body.paymentMode || undefined,
    })

    res.json({ success: true, id: String(numericId) })
  } catch (err) {
    console.error('Error updating payment:', err)
    res.status(500).json({ error: 'Failed to update payment' })
  }
})

router.delete('/payments/:id', requireId(), async (req, res) => {
  try {
    const { id } = req.params
    const numericId = parseInt(String(id).replace(/\D/g, ''), 10) || id
    const result = await query('DELETE FROM payment WHERE ID = ?', [numericId])
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Payment not found' })
    }
    res.json({ success: true, id })
  } catch (err) {
    console.error('Error deleting payment:', err)
    res.status(500).json({ error: 'Failed to delete payment' })
  }
})

// =====================================================================
// 6. EXPENSE & EXPENSE HEAD APIS
// =====================================================================
router.get('/expense-heads', async (req, res) => {
  try {
    const rows = await query('SELECT * FROM expenseheadmaster ORDER BY ExpenseHead ASC')
    const heads = rows.map((r) => ({
      id: String(r.ID),
      name: r.ExpenseHead || '',
      expenseHead: r.ExpenseHead || '',
    }))
    res.json(heads)
  } catch (err) {
    console.error('Error fetching expense heads:', err)
    res.status(500).json({ error: 'Failed to fetch expense heads' })
  }
})

router.post('/expense-heads', async (req, res) => {
  try {
    const { name, expenseHead } = req.body
    const headName = (name || expenseHead || '').trim()
    if (!headName) {
      return res.status(400).json({ error: 'Expense head name is required' })
    }
    const result = await query('INSERT INTO expenseheadmaster (ExpenseHead) VALUES (?)', [headName])
    res.status(201).json({
      id: String(result.insertId),
      name: headName,
      expenseHead: headName,
    })
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'This expense head already exists' })
    console.error('Error saving expense head:', err)
    res.status(500).json({ error: 'Failed to save expense head' })
  }
})

router.put('/expense-heads/:id', requireId(), async (req, res) => {
  try {
    const { id } = req.params
    const headName = (req.body.name || req.body.expenseHead || '').trim()
    if (!headName) {
      return res.status(400).json({ error: 'Expense head name is required' })
    }
    const result = await query('UPDATE expenseheadmaster SET ExpenseHead = ? WHERE ID = ?', [headName, id])
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Expense head not found' })
    }
    res.json({ id: String(id), name: headName, expenseHead: headName })
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'This expense head already exists' })
    console.error('Error updating expense head:', err)
    res.status(500).json({ error: 'Failed to update expense head' })
  }
})

router.delete('/expense-heads/:id', requireId(), async (req, res) => {
  try {
    const { id } = req.params
    const [used] = await query('SELECT COUNT(*) as count FROM expense WHERE ExpenseId = ?', [id])
    if (used && used.count > 0) {
      return res.status(400).json({ error: 'Cannot delete expense head linked to existing expenses' })
    }
    const result = await query('DELETE FROM expenseheadmaster WHERE ID = ?', [id])
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Expense head not found' })
    }
    res.json({ success: true, id })
  } catch (err) {
    console.error('Error deleting expense head:', err)
    res.status(500).json({ error: 'Failed to delete expense head' })
  }
})

router.get('/expenses', async (req, res) => {
  try {
    const sql = `
      SELECT e.*, ehm.ExpenseHead as HeadName
      FROM expense e
      LEFT JOIN expenseheadmaster ehm ON e.ExpenseId = ehm.ID
      ORDER BY e.ID DESC
    `
    const rows = await query(sql)
    const expenses = rows.map((r) => ({
      id: String(r.ID),
      headId: r.ExpenseId ? String(r.ExpenseId) : '',
      expenseId: r.ExpenseId ? String(r.ExpenseId) : '',
      headName: r.HeadName || '',
      paidTo: r.PaidTo || '',
      date: r.ExpenseDate || '',
      expenseDate: r.ExpenseDate || '',
      amount: Number(r.Amount || 0),
      remarks: r.Details || '',
      details: r.Details || '',
    }))
    res.json(expenses)
  } catch (err) {
    console.error('Error fetching expenses:', err)
    res.status(500).json({ error: 'Failed to fetch expenses' })
  }
})

router.post('/expenses', checkAmounts('amount'), async (req, res) => {
  try {
    const { headId, expenseId, paidTo, date, expenseDate, amount, remarks, details } = req.body
    const parsedHeadId = (headId || expenseId) ? parseInt(String(headId || expenseId).replace(/\D/g, ''), 10) || null : null
    const dateVal = expenseDate || date || officeDate()
    const amountVal = Number(amount || 0)
    const detailsVal = remarks || details || ''

    const result = await query(
      'INSERT INTO expense (ExpenseId, PaidTo, ExpenseDate, Amount, Details) VALUES (?, ?, ?, ?, ?)',
      [parsedHeadId, paidTo || '', dateVal, amountVal, detailsVal]
    )

    res.status(201).json({
      id: String(result.insertId),
      headId: parsedHeadId ? String(parsedHeadId) : '',
      paidTo: paidTo || '',
      date: dateVal,
      amount: amountVal,
      remarks: detailsVal,
    })
  } catch (err) {
    console.error('Error saving expense:', err)
    res.status(500).json({ error: 'Failed to save expense' })
  }
})

router.put('/expenses/:id', requireId(), checkAmounts('amount'), async (req, res) => {
  try {
    const { id } = req.params
    const { headId, expenseId, paidTo, date, expenseDate, amount, remarks, details } = req.body
    const [existing] = await query('SELECT * FROM expense WHERE ID = ?', [id])
    if (!existing) {
      return res.status(404).json({ error: 'Expense not found' })
    }
    // Fields that are not sent keep their saved value
    const sent = (...values) => values.some((v) => v !== undefined)
    const parsedHeadId = sent(headId, expenseId)
      ? ((headId || expenseId) ? parseInt(String(headId || expenseId).replace(/\D/g, ''), 10) || null : null)
      : existing.ExpenseId
    const paidToVal = sent(paidTo) ? paidTo || '' : existing.PaidTo || ''
    const dateVal = expenseDate || date || existing.ExpenseDate || officeDate()
    const amountVal = sent(amount) ? Number(amount || 0) : Number(existing.Amount || 0)
    const detailsVal = sent(remarks, details) ? remarks || details || '' : existing.Details || ''

    const result = await query(
      'UPDATE expense SET ExpenseId = ?, PaidTo = ?, ExpenseDate = ?, Amount = ?, Details = ? WHERE ID = ?',
      [parsedHeadId, paidToVal, dateVal, amountVal, detailsVal, id]
    )
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Expense not found' })
    }
    res.json({
      id: String(id),
      headId: parsedHeadId ? String(parsedHeadId) : '',
      paidTo: paidToVal,
      date: dateVal,
      expenseDate: dateVal,
      amount: amountVal,
      remarks: detailsVal,
      details: detailsVal,
    })
  } catch (err) {
    console.error('Error updating expense:', err)
    res.status(500).json({ error: 'Failed to update expense' })
  }
})

router.delete('/expenses/:id', requireId(), async (req, res) => {
  try {
    const { id } = req.params
    const result = await query('DELETE FROM expense WHERE ID = ?', [id])
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Expense not found' })
    }
    res.json({ success: true, id })
  } catch (err) {
    console.error('Error deleting expense:', err)
    res.status(500).json({ error: 'Failed to delete expense' })
  }
})

// =====================================================================
// 7. WAITING LIST & CONSULTATION QUEUE APIS (Chamber & TV Display)
// =====================================================================
// In-memory recall timestamp map for cross-device TV Display recall sync
const recallTimestamps = new Map()
let waitingListFeeColumnEnsured = false

async function ensureWaitingListFeeColumn() {
  if (waitingListFeeColumnEnsured) return
  const cols = [
    'ALTER TABLE waitinglist ADD COLUMN ConsultancyFee DECIMAL(10,2) DEFAULT 0',
    "ALTER TABLE waitinglist ADD COLUMN StaffName VARCHAR(150) DEFAULT ''",
  ]
  for (const sql of cols) {
    try {
      await query(sql)
    } catch (err) {
      // Ignore ER_DUP_FIELDNAME when column already exists
      if (!String(err.message || '').includes('Duplicate column')) {
        console.warn('waitinglist column check:', err.message)
      }
    }
  }
  waitingListFeeColumnEnsured = true
}

router.get('/waiting-list', async (req, res) => {
  try {
    await ensureWaitingListFeeColumn()
    const { date } = req.query
    let rows
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(String(date).trim())) {
      rows = await query('SELECT * FROM waitinglist WHERE QueueDate = ? ORDER BY ID ASC', [String(date).trim()])
    } else {
      rows = await query('SELECT * FROM waitinglist ORDER BY ID ASC')
    }
    const list = rows.map((r) => {
      const fallbackDate = r.created_at ? String(r.created_at).split(' ')[0].split('T')[0] : ''
      const dateVal = r.QueueDate || fallbackDate
      const feeVal = Number(r.ConsultancyFee || 0)
      return {
        id: String(r.ID),
        name: r.Name || '',
        clientName: r.Name || '',
        status: r.Status === 1 ? 'In Consultation' : r.Status === 2 ? 'Completed' : 'Waiting',
        statusCode: r.Status,
        address: r.Address || '',
        purpose: r.Address || '',
        phone: r.PhoneNo || '',
        phoneNo: r.PhoneNo || '',
        mobile: r.PhoneNo || '',
        consultancyFee: feeVal,
        fee: feeVal,
        staffName: r.StaffName || '',
        registeredBy: r.StaffName || '',
        timeSlot: r.TimeSlot || '',
        consultancyType: r.ConsultancyType || 'Conference',
        date: dateVal,
        queueDate: dateVal,
        recalledAt: recallTimestamps.get(String(r.ID)) || null,
        createdAt: r.created_at,
      }
    })
    res.json(list)
  } catch (err) {
    console.error('Error fetching waiting list:', err)
    res.status(500).json({ error: 'Failed to fetch waiting list' })
  }
})

router.post('/waiting-list/:id/recall', (req, res) => {
  const { id } = req.params
  const ts = Date.now()
  recallTimestamps.set(String(id), ts)
  res.json({ success: true, id: String(id), recalledAt: ts })
})

router.post('/waiting-list', requireName('name', 'clientName'), checkAmounts('consultancyFee', 'fee', 'amount'), async (req, res) => {
  try {
    await ensureWaitingListFeeColumn()
    const { name, clientName, status, address, phoneNo, mobile, phone, consultancyFee, fee, amount, staffName, registeredBy, timeSlot, consultancyType, date, queueDate } = req.body
    const nameVal = (name || clientName || '').trim()
    const phoneVal = phoneNo || mobile || phone || ''
    const dateVal = queueDate || date || officeDate()
    const typeVal = consultancyType || 'Conference'
    const statusVal = status === 'In Consultation' ? 1 : status === 'Completed' ? 2 : 0
    const feeVal = Number(consultancyFee ?? fee ?? amount ?? 0) || 0
    const staffVal = String(staffName ?? registeredBy ?? '').trim()

    // Prevent duplicate registration only when Name + 10-digit Mobile + QueueDate all match
    const incomingPhoneDigits = String(phoneVal || '').replace(/\D/g, '').slice(-10)
    if (nameVal && dateVal && incomingPhoneDigits.length >= 10) {
      const existingRows = await query(
        'SELECT ID, Name, PhoneNo, TimeSlot, StaffName, Status FROM waitinglist WHERE QueueDate = ? AND LOWER(TRIM(Name)) = LOWER(?)',
        [dateVal, nameVal]
      )
      const dup = (existingRows || []).find((row) => {
        const existingDigits = String(row.PhoneNo || '').replace(/\D/g, '').slice(-10)
        return existingDigits.length >= 10 && existingDigits === incomingPhoneDigits
      })
      if (dup) {
        const statusLabel = dup.Status === 1 ? 'In Consultation' : dup.Status === 2 ? 'Completed' : 'Waiting'
        const details = [
          dup.TimeSlot ? `Slot: ${dup.TimeSlot}` : null,
          dup.StaffName ? `Registered by: ${dup.StaffName}` : null,
          `Status: ${statusLabel}`,
        ].filter(Boolean).join(', ')
        return res.status(409).json({
          error: `Client "${dup.Name}" (${incomingPhoneDigits}) is already registered for ${dateVal} (${details}).`,
          duplicate: true,
        })
      }
    }

    const result = await query(
      'INSERT INTO waitinglist (Name, Status, Address, PhoneNo, TimeSlot, ConsultancyType, QueueDate, ConsultancyFee, StaffName) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [nameVal, statusVal, address || '', phoneVal, timeSlot || '', typeVal, dateVal, feeVal, staffVal]
    )

    res.status(201).json({
      id: String(result.insertId),
      name: nameVal,
      clientName: nameVal,
      status: statusVal === 1 ? 'In Consultation' : statusVal === 2 ? 'Completed' : 'Waiting',
      statusCode: statusVal,
      address: address || '',
      phone: phoneVal,
      phoneNo: phoneVal,
      mobile: phoneVal,
      consultancyFee: feeVal,
      fee: feeVal,
      staffName: staffVal,
      registeredBy: staffVal,
      timeSlot: timeSlot || '',
      consultancyType: typeVal,
      date: dateVal,
      queueDate: dateVal,
    })
  } catch (err) {
    console.error('Error creating waiting list entry:', err)
    res.status(500).json({ error: 'Failed to create waiting list entry' })
  }
})

router.put('/waiting-list/:id', requireId(), requireName('name', 'clientName'), checkAmounts('consultancyFee', 'fee', 'amount'), async (req, res) => {
  try {
    await ensureWaitingListFeeColumn()
    const { id } = req.params
    const {
      name,
      clientName,
      status,
      address,
      phoneNo,
      mobile,
      phone,
      consultancyFee,
      fee,
      amount,
      staffName,
      registeredBy,
      timeSlot,
      consultancyType,
      date,
      queueDate,
    } = req.body

    const [existing] = await query('SELECT ID FROM waitinglist WHERE ID = ?', [id])
    if (!existing) {
      return res.status(404).json({ error: 'Waiting list entry not found' })
    }

    const updates = []
    const params = []

    const nameVal = name !== undefined ? name : clientName
    if (nameVal !== undefined) {
      updates.push('Name = ?')
      params.push(String(nameVal).trim())
    }

    let statusVal
    if (status !== undefined) {
      statusVal = 0
      if (typeof status === 'number') {
        statusVal = status
      } else if (status === 'In Consultation') {
        statusVal = 1
      } else if (status === 'Completed') {
        statusVal = 2
      }
      updates.push('Status = ?')
      params.push(statusVal)
    }

    if (address !== undefined) {
      updates.push('Address = ?')
      params.push(address || '')
    }

    const phoneVal = phoneNo !== undefined ? phoneNo : (mobile !== undefined ? mobile : phone)
    if (phoneVal !== undefined) {
      updates.push('PhoneNo = ?')
      params.push(phoneVal || '')
    }

    const rawFee = consultancyFee !== undefined ? consultancyFee : (fee !== undefined ? fee : amount)
    if (rawFee !== undefined) {
      updates.push('ConsultancyFee = ?')
      params.push(Number(rawFee) || 0)
    }

    const rawStaff = staffName !== undefined ? staffName : registeredBy
    if (rawStaff !== undefined) {
      updates.push('StaffName = ?')
      params.push(String(rawStaff || '').trim())
    }

    if (timeSlot !== undefined) {
      updates.push('TimeSlot = ?')
      params.push(timeSlot || '')
    }

    if (consultancyType !== undefined) {
      updates.push('ConsultancyType = ?')
      params.push(consultancyType || 'Conference')
    }

    const dateVal = queueDate !== undefined ? queueDate : date
    if (dateVal !== undefined) {
      updates.push('QueueDate = ?')
      params.push(dateVal || '')
    }

    if (updates.length > 0) {
      params.push(id)
      await query(`UPDATE waitinglist SET ${updates.join(', ')} WHERE ID = ?`, params)
    }

    res.json({ id, status, statusVal })
  } catch (err) {
    console.error('Error updating waiting list entry:', err)
    res.status(500).json({ error: 'Failed to update waiting list entry' })
  }
})

router.delete('/waiting-list/:id', requireId(), async (req, res) => {
  try {
    const { id } = req.params
    const result = await query('DELETE FROM waitinglist WHERE ID = ?', [id])
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Waiting list entry not found' })
    }
    res.json({ success: true, id })
  } catch (err) {
    console.error('Error deleting waiting list entry:', err)
    res.status(500).json({ error: 'Failed to delete waiting list entry' })
  }
})

// =====================================================================
// 7B. CHAMBER ASSISTANTS APIS (Dropdown for Waiting List Registration)
// =====================================================================
let assistantsTableEnsured = false
async function ensureAssistantsTable() {
  if (assistantsTableEnsured) return
  await query(`
    CREATE TABLE IF NOT EXISTS assistants (
      ID INT NOT NULL AUTO_INCREMENT,
      Name VARCHAR(150) NOT NULL,
      PhoneNo VARCHAR(50) DEFAULT '',
      OtherPhonesJson TEXT DEFAULT NULL,
      Address TEXT DEFAULT NULL,
      RoleTitle VARCHAR(120) DEFAULT 'Assistant',
      JoiningDate VARCHAR(30) DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (ID),
      UNIQUE KEY uniq_assistant_name (Name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  const extraCols = [
    "ALTER TABLE assistants ADD COLUMN PhoneNo VARCHAR(50) DEFAULT ''",
    'ALTER TABLE assistants ADD COLUMN OtherPhonesJson TEXT DEFAULT NULL',
    'ALTER TABLE assistants ADD COLUMN Address TEXT DEFAULT NULL',
    "ALTER TABLE assistants ADD COLUMN RoleTitle VARCHAR(120) DEFAULT 'Assistant'",
    "ALTER TABLE assistants ADD COLUMN JoiningDate VARCHAR(30) DEFAULT ''",
  ]
  for (const sql of extraCols) {
    try {
      await query(sql)
    } catch (err) {
      if (!String(err.message || '').includes('Duplicate column')) {
        console.warn('assistants column check:', err.message)
      }
    }
  }
  assistantsTableEnsured = true
}

function mapAssistantRow(r) {
  let otherPhones = []
  try {
    const parsed = r.OtherPhonesJson ? JSON.parse(r.OtherPhonesJson) : []
    if (Array.isArray(parsed)) otherPhones = parsed
  } catch {
    otherPhones = []
  }
  return {
    id: String(r.ID),
    name: r.Name || '',
    phone: r.PhoneNo || '',
    otherPhones,
    address: r.Address || '',
    role: r.RoleTitle || 'Assistant',
    joiningDate: r.JoiningDate || '',
  }
}

router.get('/assistants', async (req, res) => {
  try {
    await ensureAssistantsTable()
    const rows = await query('SELECT * FROM assistants ORDER BY Name ASC')
    res.json(rows.map(mapAssistantRow))
  } catch (err) {
    console.error('Error fetching assistants:', err)
    res.status(500).json({ error: 'Failed to fetch assistants' })
  }
})

router.post('/assistants', async (req, res) => {
  try {
    await ensureAssistantsTable()
    const name = String(req.body?.name || '').trim()
    const phone = String(req.body?.phone || '').trim()
    const otherPhones = Array.isArray(req.body?.otherPhones)
      ? req.body.otherPhones.map((p) => String(p || '').trim()).filter(Boolean)
      : []
    const address = String(req.body?.address || '').trim()
    const role = String(req.body?.role || 'Assistant').trim() || 'Assistant'
    const joiningDate = String(req.body?.joiningDate || '').trim()

    if (!name) {
      return res.status(400).json({ error: 'Assistant name is required' })
    }
    const [existing] = await query('SELECT * FROM assistants WHERE LOWER(Name) = LOWER(?) LIMIT 1', [name])
    if (existing) {
      await query(
        'UPDATE assistants SET PhoneNo = ?, OtherPhonesJson = ?, Address = ?, RoleTitle = ?, JoiningDate = ? WHERE ID = ?',
        [
          phone || existing.PhoneNo || '',
          JSON.stringify(otherPhones.length > 0 ? otherPhones : (existing.OtherPhonesJson ? JSON.parse(existing.OtherPhonesJson) : [])),
          address || existing.Address || '',
          role || existing.RoleTitle || 'Assistant',
          joiningDate || existing.JoiningDate || '',
          existing.ID,
        ]
      )
      const [updated] = await query('SELECT * FROM assistants WHERE ID = ?', [existing.ID])
      return res.status(200).json(mapAssistantRow(updated))
    }
    const result = await query(
      'INSERT INTO assistants (Name, PhoneNo, OtherPhonesJson, Address, RoleTitle, JoiningDate) VALUES (?, ?, ?, ?, ?, ?)',
      [name, phone, JSON.stringify(otherPhones), address, role, joiningDate]
    )
    const [created] = await query('SELECT * FROM assistants WHERE ID = ?', [result.insertId])
    res.status(201).json(mapAssistantRow(created))
  } catch (err) {
    console.error('Error adding assistant:', err)
    res.status(500).json({ error: 'Failed to add assistant' })
  }
})

router.put('/assistants/:id', requireId(), async (req, res) => {
  try {
    await ensureAssistantsTable()
    const { id } = req.params
    const numericId = parseInt(String(id).replace(/\D/g, ''), 10)
    if (!numericId || Number.isNaN(numericId)) {
      return res.status(404).json({ error: 'Assistant not found' })
    }
    const [existing] = await query('SELECT * FROM assistants WHERE ID = ?', [numericId])
    if (!existing) {
      return res.status(404).json({ error: 'Assistant not found' })
    }
    const name = req.body?.name !== undefined ? String(req.body.name || '').trim() : existing.Name
    if (!name) {
      return res.status(400).json({ error: 'Assistant name is required' })
    }
    const phone = req.body?.phone !== undefined ? String(req.body.phone || '').trim() : (existing.PhoneNo || '')
    const otherPhones = Array.isArray(req.body?.otherPhones)
      ? req.body.otherPhones.map((p) => String(p || '').trim()).filter(Boolean)
      : (existing.OtherPhonesJson ? JSON.parse(existing.OtherPhonesJson) : [])
    const address = req.body?.address !== undefined ? String(req.body.address || '').trim() : (existing.Address || '')
    const role = req.body?.role !== undefined ? String(req.body.role || 'Assistant').trim() : (existing.RoleTitle || 'Assistant')
    const joiningDate = req.body?.joiningDate !== undefined ? String(req.body.joiningDate || '').trim() : (existing.JoiningDate || '')

    await query(
      'UPDATE assistants SET Name = ?, PhoneNo = ?, OtherPhonesJson = ?, Address = ?, RoleTitle = ?, JoiningDate = ? WHERE ID = ?',
      [name, phone, JSON.stringify(otherPhones), address, role || 'Assistant', joiningDate, numericId]
    )
    const [updated] = await query('SELECT * FROM assistants WHERE ID = ?', [numericId])
    res.json(mapAssistantRow(updated))
  } catch (err) {
    console.error('Error updating assistant:', err)
    res.status(500).json({ error: 'Failed to update assistant' })
  }
})

router.delete('/assistants/:id', requireId(), async (req, res) => {
  try {
    await ensureAssistantsTable()
    const { id } = req.params
    const numericId = parseInt(String(id).replace(/\D/g, ''), 10)
    if (!numericId || Number.isNaN(numericId)) {
      return res.status(404).json({ error: 'Assistant not found' })
    }
    const result = await query('DELETE FROM assistants WHERE ID = ?', [numericId])
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Assistant not found' })
    }
    res.json({ success: true, id: String(numericId) })
  } catch (err) {
    console.error('Error deleting assistant:', err)
    res.status(500).json({ error: 'Failed to delete assistant' })
  }
})

// =====================================================================
// 8. ANNOUNCEMENTS APIS (Digital Signage / TV Display Feature)
// =====================================================================
router.get('/announcements', async (req, res) => {
  try {
    const rows = await query('SELECT * FROM announcements WHERE IsActive = 1 ORDER BY Priority DESC, ID DESC')
    const announcements = rows.map((r) => ({
      id: String(r.ID),
      headline: r.Headline || '',
      text: r.Message || '',
      message: r.Message || '',
      tag: r.Category || 'Chamber Advisory',
      category: r.Category || 'Chamber Advisory',
      priority: r.Priority || 'Normal',
      date: r.NoticeDate || 'Today',
      noticeDate: r.NoticeDate || 'Today',
      isActive: Boolean(r.IsActive),
    }))
    res.json(announcements)
  } catch (err) {
    console.error('Error fetching announcements:', err)
    res.status(500).json({ error: 'Failed to fetch announcements' })
  }
})

router.post('/announcements', async (req, res) => {
  try {
    const { headline, text, message, tag, category, priority, date, noticeDate } = req.body
    const headVal = (headline || '').trim()
    const msgVal = (text || message || '').trim()
    const catVal = tag || category || 'Chamber Advisory'
    const prioVal = priority || 'Normal'
    const dateVal = noticeDate || date || officeDate()

    const result = await query(
      'INSERT INTO announcements (Headline, Message, Category, Priority, NoticeDate, IsActive) VALUES (?, ?, ?, ?, ?, 1)',
      [headVal, msgVal, catVal, prioVal, dateVal]
    )

    res.status(201).json({
      id: String(result.insertId),
      headline: headVal,
      text: msgVal,
      message: msgVal,
      tag: catVal,
      category: catVal,
      priority: prioVal,
      date: dateVal,
      noticeDate: dateVal,
      isActive: true,
    })
  } catch (err) {
    console.error('Error saving announcement:', err)
    res.status(500).json({ error: 'Failed to save announcement' })
  }
})

router.delete('/announcements/:id', requireId(), async (req, res) => {
  try {
    const { id } = req.params
    const result = await query('DELETE FROM announcements WHERE ID = ?', [id])
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Announcement not found' })
    }
    res.json({ success: true, id })
  } catch (err) {
    console.error('Error deleting announcement:', err)
    res.status(500).json({ error: 'Failed to delete announcement' })
  }
})

// =====================================================================
// 9. DIRECT CONSULTANCY FEES APIS (NO CASE ID)
// Pure chamber advice fees recorded directly in clientmaster & payment
// =====================================================================
// Consultancies live in their own table (db/phase8), so a returning client is not created
// again. Entries made before that stay on the client record and keep their "CF-<client>" ID;
// new ones are "CN-<entry>". Until the table exists everything works the old way.
const hasConsultancyTable = () => hasColumn('consultancy', 'ID')

// Payments that belong to a table entry must not be touched by the old per-client edit/delete
async function notNewConsultancy(clientId) {
  if (!(await hasConsultancyTable())) return { sql: '', params: [] }
  const rows = await query('SELECT PaymentId FROM consultancy WHERE ClientId = ?', [clientId])
  const ids = rows.map((r) => r.PaymentId).filter(Boolean)
  return ids.length ? { sql: ` AND ID NOT IN (${ids.map(() => '?').join(',')})`, params: ids } : { sql: '', params: [] }
}

async function newConsultancyEntries() {
  if (!(await hasConsultancyTable())) return []
  const rows = await query(`
    SELECT cs.*, cl.ClientName, cl.PhoneNo
    FROM consultancy cs
    LEFT JOIN clientmaster cl ON cs.ClientId = cl.ID
    ORDER BY cs.ID DESC
  `)
  return rows.map((r) => ({
    id: `CN-${r.ID}`,
    dbId: r.ClientId,
    receiptNo: `REC-CN-${r.ID}`,
    clientName: r.ClientName || '',
    phone: r.PhoneNo || '',
    consultationDate: r.ConsultDate || '',
    amount: Number(r.Amount || 0),
    paymentMode: r.PaymentMode || 'Cash',
    remarks: r.Remarks || '',
    createdAt: r.created_at,
  }))
}

const lastTenDigits = (value) => String(value || '').replace(/\D/g, '').slice(-10)

// The same client only when both the name and the 10-digit phone number match
async function findClient(name, phone) {
  const digits = lastTenDigits(phone)
  if (digits.length < 10) return null
  const rows = await query('SELECT ID, PhoneNo FROM clientmaster WHERE ClientName = ? ORDER BY ID ASC', [String(name).trim()])
  return rows.find((r) => lastTenDigits(r.PhoneNo) === digits)?.ID || null
}

async function findOrCreateClient(name, phone, date) {
  const found = await findClient(name, phone)
  if (found) return found
  const result = await query(
    'INSERT INTO clientmaster (ClientName, PhoneNo, ConFees, ClientDate) VALUES (?, ?, ?, ?)',
    [String(name).trim(), phone || '', 0, date]
  )
  return result.insertId
}

const consultancyDetails = (remarks, mode) => `Consultancy Fee (Direct Advice): ${remarks || mode}`.slice(0, 255)

async function createConsultancy({ clientName, phone, date, amount, mode, remarks }) {
  const clientId = await findOrCreateClient(clientName, phone, date)
  const reply = (id, extra) => ({
    id: `CN-${id}`, dbId: clientId, receiptNo: `REC-CN-${id}`, clientName, phone,
    consultationDate: date, amount, paymentMode: mode, remarks, ...extra,
  })

  // Duplicate check: the same client and amount within 5 seconds
  const [recent] = await query(
    'SELECT ID FROM consultancy WHERE ClientId = ? AND Amount = ? AND created_at >= NOW() - INTERVAL 5 SECOND ORDER BY ID DESC LIMIT 1',
    [clientId, amount]
  )
  if (recent) return { status: 200, body: reply(recent.ID, { duplicatePrevented: true }) }

  const payment = await query(
    'INSERT INTO payment (ClientId, PaymentDate, Amount, Details) VALUES (?, ?, ?, ?)',
    [clientId, date, amount, consultancyDetails(remarks, mode)]
  )
  await saveNewColumns('payment', payment.insertId, { PaymentMode: mode })
  const result = await query(
    'INSERT INTO consultancy (ClientId, ConsultDate, Amount, PaymentMode, Remarks, PaymentId) VALUES (?, ?, ?, ?, ?, ?)',
    [clientId, date, amount, mode, remarks, payment.insertId]
  )
  return { status: 201, body: reply(result.insertId) }
}

// A changed name or phone: correct the client in place only if nothing else belongs to them,
// otherwise move this consultancy to the matching (or a new) client.
async function consultancyClient(entry, clientName, phone) {
  const [client] = await query('SELECT * FROM clientmaster WHERE ID = ?', [entry.ClientId])
  const name = clientName ?? client?.ClientName ?? ''
  const number = phone ?? client?.PhoneNo ?? ''
  if (client && name === client.ClientName && number === (client.PhoneNo || '')) return entry.ClientId

  const [linked] = await query(
    `SELECT
      (SELECT COUNT(*) FROM casemaster WHERE ClientId = ?) AS cases,
      (SELECT COUNT(*) FROM billing WHERE ClientId = ?) AS bills,
      (SELECT COUNT(*) FROM payment WHERE ClientId = ?) AS payments`,
    [entry.ClientId, entry.ClientId, entry.ClientId]
  )
  const onlyThis = client && !Number(client.ConFees) && linked &&
    !Number(linked.cases) && !Number(linked.bills) && Number(linked.payments) <= 1
  const match = await findClient(name, number)
  if (onlyThis && (!match || match === entry.ClientId)) {
    await query('UPDATE clientmaster SET ClientName = ?, PhoneNo = ? WHERE ID = ?', [name, number, entry.ClientId])
    return entry.ClientId
  }
  return findOrCreateClient(name, number, entry.ConsultDate || officeDate())
}

async function updateConsultancy(entryId, body) {
  const [entry] = await query('SELECT * FROM consultancy WHERE ID = ?', [entryId])
  if (!entry) return null
  const { clientName, phone, consultationDate, amount, paymentMode, remarks } = body
  const clientId = await consultancyClient(entry, clientName, phone)
  const date = consultationDate ?? entry.ConsultDate
  const value = amount !== undefined ? Number(amount) : Number(entry.Amount || 0)
  const mode = paymentMode || entry.PaymentMode || 'Cash'
  const note = remarks ?? entry.Remarks ?? ''

  await query(
    'UPDATE consultancy SET ClientId = ?, ConsultDate = ?, Amount = ?, PaymentMode = ?, Remarks = ? WHERE ID = ?',
    [clientId, date, value, mode, note, entryId]
  )
  if (entry.PaymentId) {
    await query('UPDATE payment SET ClientId = ?, PaymentDate = ?, Amount = ?, Details = ? WHERE ID = ?', [
      clientId, date, value, consultancyDetails(note, mode), entry.PaymentId,
    ])
    await saveNewColumns('payment', entry.PaymentId, { PaymentMode: mode })
  }
  return clientId
}

async function deleteConsultancy(entryId) {
  const [entry] = await query('SELECT * FROM consultancy WHERE ID = ?', [entryId])
  if (!entry) return false
  if (entry.PaymentId) await query('DELETE FROM payment WHERE ID = ?', [entry.PaymentId])
  await query('DELETE FROM consultancy WHERE ID = ?', [entryId])
  return true
}

router.get('/consultancy-fees', async (req, res) => {
  try {
    const rows = await query(`
      SELECT ID, ClientName, So, Address, PhoneNo, RefName, RefPhNo, ConFees, ClientDate, created_at
      FROM clientmaster
      WHERE ConFees > 0
      ORDER BY ID DESC
    `)
    const fees = rows.map((r) => ({
      id: `CF-${r.ID}`,
      dbId: r.ID,
      receiptNo: `REC-CF-${r.ID}`,
      clientName: r.ClientName || '',
      phone: r.PhoneNo || '',
      consultationDate: r.ClientDate || (r.created_at ? String(r.created_at).split(' ')[0].split('T')[0] : ''),
      amount: Number(r.ConFees || 0),
      paymentMode: r.RefName || 'Cash',
      remarks: r.Address || '',
      createdAt: r.created_at,
    }))
    res.json([...(await newConsultancyEntries()), ...fees])
  } catch (err) {
    console.error('Error fetching consultancy fees:', err)
    res.status(500).json({ error: 'Failed to fetch consultancy fees' })
  }
})

router.post('/consultancy-fees', requireName('clientName'), checkAmounts('amount'), async (req, res) => {
  try {
    const { clientName, phone, consultationDate, amount, paymentMode, remarks } = req.body
    const dateVal = consultationDate || officeDate()
    const amountVal = Number(amount || 0)
    const modeVal = paymentMode || 'Cash'
    const remarksVal = remarks || ''

    if (await hasConsultancyTable()) {
      const { status, body } = await createConsultancy({
        clientName, phone: phone || '', date: dateVal, amount: amountVal, mode: modeVal, remarks: remarksVal,
      })
      return res.status(status).json(body)
    }

    // Duplicate check: Same clientName & amount within 5 seconds
    const [recent] = await query(
      `SELECT ID, ClientName, PhoneNo, ConFees, ClientDate 
       FROM clientmaster 
       WHERE ClientName = ? AND ConFees = ? 
         AND created_at >= NOW() - INTERVAL 5 SECOND
       ORDER BY ID DESC LIMIT 1`,
      [clientName, amountVal]
    )
    if (recent) {
      return res.status(200).json({
        id: `CF-${recent.ID}`,
        dbId: recent.ID,
        receiptNo: `REC-CF-${recent.ID}`,
        clientName,
        phone,
        consultationDate: dateVal,
        amount: amountVal,
        paymentMode: modeVal,
        remarks: remarksVal,
        duplicatePrevented: true,
      })
    }

    // Insert into clientmaster with ConFees
    const result = await query(
      `INSERT INTO clientmaster (ClientName, PhoneNo, ConFees, ClientDate, RefName, Address)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [clientName, phone || '', amountVal, dateVal, modeVal, remarksVal]
    )
    const newDbId = result.insertId

    // Record in payment table for practice financials & collection reports
    const paymentRow = await query(
      `INSERT INTO payment (ClientId, PaymentDate, Amount, Details)
       VALUES (?, ?, ?, ?)`,
      [newDbId, dateVal, amountVal, `Consultancy Fee (Direct Advice): ${remarksVal || modeVal}`]
    )
    await saveNewColumns('payment', paymentRow.insertId, { PaymentMode: modeVal })

    res.status(201).json({
      id: `CF-${newDbId}`,
      dbId: newDbId,
      receiptNo: `REC-CF-${newDbId}`,
      clientName,
      phone,
      consultationDate: dateVal,
      amount: amountVal,
      paymentMode: modeVal,
      remarks: remarksVal,
    })
  } catch (err) {
    console.error('Error saving consultancy fee:', err)
    res.status(500).json({ error: 'Failed to save consultancy fee' })
  }
})

router.put('/consultancy-fees/:id', requireId(/^((CF|CN)-)?\d+$/), requireName('clientName'), checkAmounts('amount'), async (req, res) => {
  try {
    const { id } = req.params
    const dbId = parseInt(String(id).replace(/\D/g, ''), 10) || id
    const { clientName, phone, consultationDate, amount, paymentMode, remarks } = req.body
    if (String(id).startsWith('CN-')) {
      const clientId = (await hasConsultancyTable()) ? await updateConsultancy(dbId, req.body) : null
      if (!clientId) return res.status(404).json({ error: 'Consultancy fee not found' })
      return res.json({ success: true, id, dbId: clientId })
    }
    const [existing] = await query('SELECT ID FROM clientmaster WHERE ID = ?', [dbId])
    if (!existing) {
      return res.status(404).json({ error: 'Consultancy fee not found' })
    }

    const updates = []
    const params = []
    if (clientName !== undefined) { updates.push('ClientName = ?'); params.push(clientName) }
    if (phone !== undefined) { updates.push('PhoneNo = ?'); params.push(phone) }
    if (consultationDate !== undefined) { updates.push('ClientDate = ?'); params.push(consultationDate) }
    if (amount !== undefined) { updates.push('ConFees = ?'); params.push(Number(amount)) }
    if (paymentMode !== undefined) { updates.push('RefName = ?'); params.push(paymentMode) }
    if (remarks !== undefined) { updates.push('Address = ?'); params.push(remarks) }

    if (updates.length > 0) {
      params.push(dbId)
      await query(`UPDATE clientmaster SET ${updates.join(', ')} WHERE ID = ?`, params)

      // Synchronize payment record
      if (amount !== undefined || consultationDate !== undefined) {
        const payUpdates = []
        const payParams = []
        if (amount !== undefined) { payUpdates.push('Amount = ?'); payParams.push(Number(amount)) }
        if (consultationDate !== undefined) { payUpdates.push('PaymentDate = ?'); payParams.push(consultationDate) }
        const skip = await notNewConsultancy(dbId)
        payParams.push(dbId, ...skip.params)
        await query(`UPDATE payment SET ${payUpdates.join(', ')} WHERE ClientId = ? AND Details LIKE 'Consultancy Fee%'${skip.sql}`, payParams)
      }
      if (paymentMode && (await hasColumn('payment', 'PaymentMode'))) {
        const skip = await notNewConsultancy(dbId)
        await query(`UPDATE payment SET PaymentMode = ? WHERE ClientId = ? AND Details LIKE 'Consultancy Fee%'${skip.sql}`, [paymentMode, dbId, ...skip.params])
      }
    }

    res.json({ success: true, id: `CF-${dbId}`, dbId })
  } catch (err) {
    console.error('Error updating consultancy fee:', err)
    res.status(500).json({ error: 'Failed to update consultancy fee' })
  }
})

router.delete('/consultancy-fees/:id', requireId(/^((CF|CN)-)?\d+$/), async (req, res) => {
  try {
    const { id } = req.params
    const dbId = parseInt(String(id).replace(/\D/g, ''), 10) || id
    if (String(id).startsWith('CN-')) {
      const removed = (await hasConsultancyTable()) && (await deleteConsultancy(dbId))
      if (!removed) return res.status(404).json({ error: 'Consultancy fee not found' })
      return res.json({ success: true, id })
    }
    const result = await query('UPDATE clientmaster SET ConFees = 0 WHERE ID = ?', [dbId])
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Consultancy fee not found' })
    }
    const skip = await notNewConsultancy(dbId)
    await query(`DELETE FROM payment WHERE ClientId = ? AND Details LIKE 'Consultancy Fee%'${skip.sql}`, [dbId, ...skip.params])
    res.json({ success: true, id })
  } catch (err) {
    console.error('Error deleting consultancy fee:', err)
    res.status(500).json({ error: 'Failed to delete consultancy fee' })
  }
})

// =====================================================================
// 10. EXTRA BRIEF FOR COURT TO OTHER ADVOCATE (EVIDENCE) APIS
// Seamless persistence with clientinformation logging and persistent storage
// =====================================================================
const EXTRA_BRIEFS_FILE = path.join(DATA_DIR, 'extra_briefs.json')

router.get('/extra-briefs', async (req, res) => {
  try {
    const briefs = readJsonFile(EXTRA_BRIEFS_FILE, [])
    res.json(briefs)
  } catch (err) {
    console.error('Error fetching extra briefs:', err)
    res.status(500).json({ error: 'Failed to fetch extra briefs' })
  }
})

router.post('/extra-briefs', async (req, res) => {
  try {
    const { clientName, hasIdNumber, idNumber, advocateLawClerk, courtName, caseNumber, date, evidenceDetails, remarks } = req.body
    const briefs = readJsonFile(EXTRA_BRIEFS_FILE, [])
    
    let maxNum = 8000
    briefs.forEach((b) => {
      const match = String(b.id).match(/\d+/)
      if (match) {
        const num = parseInt(match[0], 10)
        if (num > maxNum) maxNum = num
      }
    })
    const newId = `EB-${maxNum + 1}`

    const newBrief = {
      id: newId,
      clientName: (clientName || '').trim(),
      hasIdNumber: !!hasIdNumber,
      idNumber: hasIdNumber ? String(idNumber || '').trim() : '',
      advocateLawClerk: (advocateLawClerk || '').trim(),
      courtName: (courtName || '').trim(),
      caseNumber: (caseNumber || '').trim(),
      date: date || officeDate(),
      evidenceDetails: (evidenceDetails || '').trim(),
      remarks: (remarks || '').trim(),
      createdAt: new Date().toISOString(),
    }

    const updated = [newBrief, ...briefs]
    writeJsonFile(EXTRA_BRIEFS_FILE, updated)

    // Log to clientinformation table in MySQL
    try {
      const parsedClientId = newBrief.idNumber ? parseInt(String(newBrief.idNumber).replace(/\D/g, ''), 10) || null : null
      const note = `EXTRA_BRIEF: ${newBrief.advocateLawClerk} | ${newBrief.courtName} | ${newBrief.caseNumber} | ${newBrief.evidenceDetails} | ${newBrief.remarks}`.slice(0, 255)
      await query('INSERT INTO clientinformation (ClientId, CallDate, Details) VALUES (?, ?, ?)', [
        parsedClientId,
        newBrief.date,
        note
      ])
    } catch (logErr) {
      console.warn('Logging extra brief to clientinformation:', logErr.message)
    }

    res.status(201).json(newBrief)
  } catch (err) {
    console.error('Error saving extra brief:', err)
    res.status(500).json({ error: 'Failed to save extra brief' })
  }
})

router.put('/extra-briefs/:id', async (req, res) => {
  try {
    const { id } = req.params
    const briefs = readJsonFile(EXTRA_BRIEFS_FILE, [])
    const idx = briefs.findIndex((b) => String(b.id).toLowerCase() === String(id).toLowerCase())
    if (idx === -1) {
      return res.status(404).json({ error: `Extra brief ${id} not found` })
    }

    const updatedBrief = {
      ...briefs[idx],
      ...req.body,
      id,
      updatedAt: new Date().toISOString(),
    }

    // The ID number changes only when it, or its checkbox, is sent
    updatedBrief.hasIdNumber = !!updatedBrief.hasIdNumber
    updatedBrief.idNumber = updatedBrief.hasIdNumber ? String(updatedBrief.idNumber || '').trim() : ''

    briefs[idx] = updatedBrief
    writeJsonFile(EXTRA_BRIEFS_FILE, briefs)
    res.json(updatedBrief)
  } catch (err) {
    console.error('Error updating extra brief:', err)
    res.status(500).json({ error: 'Failed to update extra brief' })
  }
})

router.delete('/extra-briefs/:id', async (req, res) => {
  try {
    const { id } = req.params
    const briefs = readJsonFile(EXTRA_BRIEFS_FILE, [])
    const filtered = briefs.filter((b) => String(b.id).toLowerCase() !== String(id).toLowerCase())
    if (filtered.length === briefs.length) {
      return res.status(404).json({ error: 'Extra brief not found' })
    }
    writeJsonFile(EXTRA_BRIEFS_FILE, filtered)
    res.json({ success: true, id })
  } catch (err) {
    console.error('Error deleting extra brief:', err)
    res.status(500).json({ error: 'Failed to delete extra brief' })
  }
})

// =====================================================================
// 11. ID-WISE DOCUMENT UPLOAD SYSTEM APIS
// Secure filesystem storage with JSON metadata catalog & MySQL audit trail
// =====================================================================
const DOCUMENTS_FILE = path.join(DATA_DIR, 'documents.json')

// Lists carry only the details of each document; the file itself comes from /documents/:id
function withoutFile({ fileData, downloadUrl, ...details }) {
  return { ...details, downloadUrl: String(downloadUrl || '').startsWith('data:') ? '#' : downloadUrl }
}

router.get('/documents', async (req, res) => {
  try {
    const { filterId } = req.query
    const docs = readJsonFile(DOCUMENTS_FILE, [])
    if (!filterId) {
      return res.json(docs.map(withoutFile))
    }
    const f = String(filterId).toLowerCase()
    const filtered = docs.filter((d) =>
      String(d.associatedId || '').toLowerCase() === f ||
      String(d.idNumber || '').toLowerCase() === f
    )
    res.json(filtered.map(withoutFile))
  } catch (err) {
    console.error('Error fetching documents:', err)
    res.status(500).json({ error: 'Failed to fetch documents' })
  }
})

router.get('/documents/:id', async (req, res) => {
  try {
    const { id } = req.params
    const docs = readJsonFile(DOCUMENTS_FILE, [])
    const found = docs.find((d) => String(d.id).toLowerCase() === String(id).toLowerCase())
    if (!found) {
      return res.status(404).json({ error: `Document ${id} not found` })
    }

    // If fileData is not stored directly in JSON, read from disk if available
    let fileData = found.fileData || (String(found.downloadUrl || '').startsWith('data:') ? found.downloadUrl : null)
    if (!fileData && found.fileName) {
      const diskPath = path.join(UPLOADS_DOCS_DIR, found.fileName)
      if (fs.existsSync(diskPath)) {
        const buffer = fs.readFileSync(diskPath)
        const mime = found.fileType || 'application/octet-stream'
        fileData = `data:${mime};base64,${buffer.toString('base64')}`
      }
    }

    res.json({ ...found, fileData })
  } catch (err) {
    console.error('Error fetching document details:', err)
    res.status(500).json({ error: 'Failed to fetch document' })
  }
})

// Allowed upload types and the file extension each one is saved with
const UPLOAD_TYPES = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
}

router.post('/documents', async (req, res) => {
  try {
    const { entityType, associatedId, idNumber, docName, docType, fileSize, fileType, fileData, remarks } = req.body
    const docs = readJsonFile(DOCUMENTS_FILE, [])

    // The type is taken from the file data itself, never from the name the user typed
    const uploadType = fileData ? /^data:([^;,]+);base64,/.exec(String(fileData))?.[1] : null
    if (fileData && !UPLOAD_TYPES[uploadType]) {
      return res.status(400).json({ error: 'Only PDF, JPG, PNG, DOC and DOCX files can be uploaded' })
    }

    let maxNum = 6000
    docs.forEach((d) => {
      const match = String(d.id).match(/\d+/)
      if (match) {
        const num = parseInt(match[0], 10)
        if (num > maxNum) maxNum = num
      }
    })
    const newId = `DOC-${maxNum + 1}`

    const dateStr = officeDateTime()

    // Save binary file to uploads directory if provided
    let savedFileName = null
    let downloadUrl = '#'
    if (fileData && typeof fileData === 'string' && fileData.startsWith('data:')) {
      try {
        const matches = fileData.match(/^data:([^;]+);base64,(.+)$/)
        if (matches) {
          const extension = UPLOAD_TYPES[uploadType]
          const safeName = `${newId}_${Date.now()}.${extension}`
          const diskPath = path.join(UPLOADS_DOCS_DIR, safeName)
          fs.writeFileSync(diskPath, Buffer.from(matches[2], 'base64'))
          savedFileName = safeName
          downloadUrl = `/uploads/documents/${safeName}`
        }
      } catch (fileErr) {
        console.warn('Saving file to disk:', fileErr.message)
      }
    }

    const docRecord = {
      id: newId,
      entityType: entityType || 'case',
      associatedId: associatedId || '',
      idNumber: idNumber || '',
      docName: docName || 'Untitled_Document',
      docType: docType || 'Court Document',
      fileSize: fileSize || 0,
      fileType: uploadType || fileType || 'application/pdf',
      uploadDate: dateStr,
      remarks: remarks || '',
      fileName: savedFileName,
      downloadUrl: downloadUrl !== '#' ? downloadUrl : fileData || '#',
      fileData: fileData || null,
    }

    const updated = [docRecord, ...docs]
    writeJsonFile(DOCUMENTS_FILE, updated)

    // Log to clientinformation table in MySQL
    try {
      const parsedClientId = associatedId ? parseInt(String(associatedId).replace(/\D/g, ''), 10) || null : null
      const note = `DOC_UPLOAD: ${docRecord.docName} (${docRecord.docType})`.slice(0, 255)
      await query('INSERT INTO clientinformation (ClientId, CallDate, Details) VALUES (?, ?, ?)', [
        parsedClientId,
        dateStr.split(' ')[0],
        note
      ])
    } catch (logErr) {
      console.warn('Logging document upload to clientinformation:', logErr.message)
    }

    res.status(201).json(docRecord)
  } catch (err) {
    console.error('Error saving document:', err)
    res.status(500).json({ error: 'Failed to upload document' })
  }
})

router.delete('/documents/:id', async (req, res) => {
  try {
    const { id } = req.params
    const docs = readJsonFile(DOCUMENTS_FILE, [])
    const found = docs.find((d) => String(d.id).toLowerCase() === String(id).toLowerCase())
    if (!found) {
      return res.status(404).json({ error: 'Document not found' })
    }
    if (found.fileName) {
      const diskPath = path.join(UPLOADS_DOCS_DIR, found.fileName)
      if (fs.existsSync(diskPath)) {
        try { fs.unlinkSync(diskPath) } catch (e) {}
      }
    }

    const filtered = docs.filter((d) => String(d.id).toLowerCase() !== String(id).toLowerCase())
    writeJsonFile(DOCUMENTS_FILE, filtered)
    res.json({ success: true, id })
  } catch (err) {
    console.error('Error deleting document:', err)
    res.status(500).json({ error: 'Failed to delete document' })
  }
})

// =====================================================================
// 12. COMPLETE SYSTEM DATA SYNC API
// Returns full database snapshot in a single fast call for UI initialization
// =====================================================================
router.get('/sync', async (req, res) => {
  try {
    await ensureClientExtraTable()
    await ensureWaitingListFeeColumn()
    await ensureCaseNextOutsiderColumns()
    const [clientsRaw, casesRaw, remindersRaw, billsRaw, paymentsRaw, headsRaw, expensesRaw, waitingRaw, announcementsRaw] = await Promise.all([
      query(`
        SELECT c.*, ex.OtherPhonesJson, ex.OtherRefsJson
        FROM clientmaster c
        LEFT JOIN client_extra_contacts ex ON ex.ClientId = c.ID
        ORDER BY c.ID DESC
      `),
      query(`
        SELECT c.*, cl.ClientName, cl.PhoneNo as ClientPhone,
          (SELECT NextDate FROM casenext cn WHERE cn.CaseId = c.ID ORDER BY cn.ID DESC LIMIT 1) as NextDate,
          (SELECT cn.For FROM casenext cn WHERE cn.CaseId = c.ID ORDER BY cn.ID DESC LIMIT 1) as NextFor,
          (SELECT cn.CourtName FROM casenext cn WHERE cn.CaseId = c.ID ORDER BY cn.ID DESC LIMIT 1) as NextCourt
        FROM casemaster c
        LEFT JOIN clientmaster cl ON c.ClientId = cl.ID
        ORDER BY c.ID DESC
      `),
      query(`
        SELECT cn.*,
          COALESCE(NULLIF(c.CaseNo, ''), cn.CaseNo, '') AS ResolvedCaseNo,
          c.VersusName,
          COALESCE(NULLIF(cl.ClientName, ''), cn.ClientName, '') AS ResolvedClientName,
          COALESCE(NULLIF(cl.PhoneNo, ''), cn.PhoneNo, '') AS ResolvedPhoneNo
        FROM casenext cn
        LEFT JOIN casemaster c ON cn.CaseId = c.ID
        LEFT JOIN clientmaster cl ON c.ClientId = cl.ID
        ORDER BY cn.ID DESC
        LIMIT 300
      `),
      query('SELECT b.*, cl.ClientName FROM billing b LEFT JOIN clientmaster cl ON b.ClientId = cl.ID ORDER BY b.ID DESC LIMIT 300'),
      query('SELECT p.*, cl.ClientName FROM payment p LEFT JOIN clientmaster cl ON p.ClientId = cl.ID ORDER BY p.ID DESC LIMIT 300'),
      query('SELECT * FROM expenseheadmaster ORDER BY ExpenseHead ASC'),
      query(`
        SELECT e.*, ehm.ExpenseHead as HeadName
        FROM expense e
        LEFT JOIN expenseheadmaster ehm ON e.ExpenseId = ehm.ID
        ORDER BY e.ID DESC
        LIMIT 300
      `),
      query('SELECT * FROM waitinglist ORDER BY ID ASC'),
      query('SELECT * FROM announcements WHERE IsActive = 1 ORDER BY Priority DESC, ID DESC')
    ])

    const clients = clientsRaw.map((r) => {
      const otherPhones = parseJsonArr(r.OtherPhonesJson)
      const otherReferences = parseJsonArr(r.OtherRefsJson)
      const firstOtherPhone = otherPhones.find((p) => p && p.phone)?.phone || ''
      return {
        id: String(r.ID),
        name: r.ClientName || '',
        relation: r.So || '',
        address: r.Address || '',
        phone: r.PhoneNo || '',
        extraPhone: firstOtherPhone,
        otherPhones,
        referenceName: r.RefName || '',
        referencePhone: r.RefPhNo || '',
        otherReferences,
        fees: Number(r.ConFees || 0),
        date: r.ClientDate || '',
        createdAt: r.created_at,
      }
    })

    const paidMap = await paidByCase()
    const cases = casesRaw.map((r) => ({
      id: String(r.ID),
      clientId: r.ClientId ? String(r.ClientId) : '',
      clientName: r.ClientName || '',
      phone: r.ClientPhone || '',
      caseNo: r.CaseNo || '',
      psCaseNo: r.PsCaseNo || '',
      courtName: r.CourtName || '',
      startDate: r.StartDate || '',
      ppName: r.PPName || '',
      psCaseDate: r.PsCaseDate || '',
      rackNo: r.RackNo || '',
      roomNo: r.RoomNo || '',
      underSection: r.Us || '',
      caseFor: r.For || '',
      lcName: r.LcName || '',
      versusName: r.VersusName || '',
      adAdvName: r.AdAdvName || '',
      caseDetails: r.CaseDetails || '',
      nextDate: r.NextDate || '',
      nextFor: r.NextFor || '',
      nextCourt: r.NextCourt || '',
      ...caseMoney(r, paidMap),
    }))

    const reminders = remindersRaw.map((r) => ({
      id: String(r.ID),
      caseId: r.CaseId ? String(r.CaseId) : '',
      caseNo: r.ResolvedCaseNo || '',
      clientName: r.ResolvedClientName || '',
      phone: r.ResolvedPhoneNo || '',
      nextDate: r.NextDate || '',
      hearingDate: r.NextDate || '',
      date: r.NextDate || '',
      for: r.For || '',
      stage: r.For || '',
      reasons: r.For || '',
      courtName: r.CourtName || '',
      ppName: r.PPName || '',
      otherAc: r.OtherAc || '',
      notes: r.OtherAc || '',
      isOutsider: Boolean(r.IsOutsider),
      status: 'Active',
    }))

    const bills = billsRaw.map((r) => ({
      id: String(r.ID),
      billNumber: `BILL-${r.ID}`,
      billNo: String(r.ID),
      billDate: r.BillingDate ? String(r.BillingDate).split(' ')[0] : '',
      date: r.BillingDate || '',
      billingDate: r.BillingDate || '',
      clientId: r.ClientId ? String(r.ClientId) : '',
      clientName: r.ClientName || '',
      amount: Number(r.Amount || 0),
      totalAmount: Number(r.Amount || 0),
      totalBillAmount: Number(r.Amount || 0),
      contractAmount: Number(r.Amount || 0),
      particulars: r.Details || '',
      details: r.Details || '',
      description: r.Details || '',
      ...billExtras(r),
    }))

    const payments = paymentsRaw.map((r) => ({
      id: String(r.ID),
      receiptNo: `REC-${r.ID}`,
      receiptNumber: `REC-${r.ID}`,
      clientId: r.ClientId ? String(r.ClientId) : '',
      clientName: r.ClientName || '',
      date: r.PaymentDate ? String(r.PaymentDate).split(' ')[0] : '',
      paymentDate: r.PaymentDate ? String(r.PaymentDate).split(' ')[0] : '',
      amount: Number(r.Amount || 0),
      paidAmount: Number(r.Amount || 0),
      remarks: r.Details || '',
      details: r.Details || '',
      paymentMode: r.Details || 'Cash',
      ...paymentExtras(r),
    }))

    const expenseHeads = headsRaw.map((r) => ({
      id: String(r.ID),
      name: r.ExpenseHead || '',
      expenseHead: r.ExpenseHead || '',
    }))

    const expenses = expensesRaw.map((r) => ({
      id: String(r.ID),
      headId: r.ExpenseId ? String(r.ExpenseId) : '',
      expenseId: r.ExpenseId ? String(r.ExpenseId) : '',
      headName: r.HeadName || '',
      paidTo: r.PaidTo || '',
      date: r.ExpenseDate || '',
      expenseDate: r.ExpenseDate || '',
      amount: Number(r.Amount || 0),
      remarks: r.Details || '',
      details: r.Details || '',
    }))

    const waitingList = waitingRaw.map((r) => {
      const feeVal = Number(r.ConsultancyFee || 0)
      return {
        id: String(r.ID),
        name: r.Name || '',
        clientName: r.Name || '',
        status: r.Status === 1 ? 'In Consultation' : r.Status === 2 ? 'Completed' : 'Waiting',
        statusCode: r.Status,
        address: r.Address || '',
        purpose: r.Address || '',
        phone: r.PhoneNo || '',
        phoneNo: r.PhoneNo || '',
        mobile: r.PhoneNo || '',
        consultancyFee: feeVal,
        fee: feeVal,
        staffName: r.StaffName || '',
        registeredBy: r.StaffName || '',
        timeSlot: r.TimeSlot || '',
        consultancyType: r.ConsultancyType || 'Conference',
        date: r.QueueDate || '',
        queueDate: r.QueueDate || '',
      }
    })

    const announcements = announcementsRaw.map((r) => ({
      id: String(r.ID),
      headline: r.Headline || '',
      text: r.Message || '',
      message: r.Message || '',
      tag: r.Category || 'Chamber Advisory',
      category: r.Category || 'Chamber Advisory',
      priority: r.Priority || 'Normal',
      date: r.NoticeDate || 'Today',
      noticeDate: r.NoticeDate || 'Today',
      isActive: Boolean(r.IsActive),
    }))

    const tableConsultancies = await newConsultancyEntries()
    const consultancyFees = clientsRaw
      .filter((r) => Number(r.ConFees || 0) > 0)
      .map((r) => ({
        id: `CF-${r.ID}`,
        dbId: r.ID,
        receiptNo: `REC-CF-${r.ID}`,
        clientName: r.ClientName || '',
        phone: r.PhoneNo || '',
        consultationDate: r.ClientDate || (r.created_at ? String(r.created_at).split(' ')[0].split('T')[0] : ''),
        amount: Number(r.ConFees || 0),
        paymentMode: r.RefName || 'Cash',
        remarks: r.Address || '',
        createdAt: r.created_at,
      }))

    const extraBriefs = readJsonFile(EXTRA_BRIEFS_FILE, [])
    const documents = readJsonFile(DOCUMENTS_FILE, [])

    res.json({
      success: true,
      timestamp: new Date().toISOString(),
      counts: {
        clients: clients.length,
        cases: cases.length,
        reminders: reminders.length,
        bills: bills.length,
        payments: payments.length,
        expenseHeads: expenseHeads.length,
        expenses: expenses.length,
        waitingList: waitingList.length,
        announcements: announcements.length,
        consultancyFees: consultancyFees.length + tableConsultancies.length,
        extraBriefs: extraBriefs.length,
        documents: documents.length,
      },
      data: {
        clients,
        cases,
        reminders,
        bills,
        payments,
        expenseHeads,
        expenses,
        waitingList,
        announcements,
        consultancyFees: [...tableConsultancies, ...consultancyFees],
        extraBriefs,
        documents: documents.map(withoutFile),
      }
    })
  } catch (err) {
    console.error('Sync Error:', err)
    res.status(500).json({ error: 'Failed to synchronize system data' })
  }
})

// =====================================================================
// 10. REAL-TIME PRACTICE OVERVIEW METRICS API
// Instant SQL aggregation directly from MySQL legalcase_db
// =====================================================================
router.get('/overview', async (req, res) => {
  try {
    const [clientRow] = await query('SELECT COUNT(*) as count, COALESCE(SUM(ConFees), 0) as totalConFees FROM clientmaster')
    const [caseRow] = await query('SELECT COUNT(*) as count FROM casemaster')
    const [billingRow] = await query('SELECT COALESCE(SUM(Amount), 0) as totalBilling FROM billing')
    const [paymentRow] = await query('SELECT COALESCE(SUM(Amount), 0) as totalPayment FROM payment')
    const [expenseRow] = await query('SELECT COALESCE(SUM(Amount), 0) as totalExpense FROM expense')

    const [newConsultancyRow] = (await hasConsultancyTable())
      ? await query('SELECT COALESCE(SUM(Amount), 0) as total FROM consultancy')
      : [{ total: 0 }]

    res.json({
      success: true,
      data: {
        totalClients: Number(clientRow?.count || 0),
        totalCases: Number(caseRow?.count || 0),
        totalBilling: Number(billingRow?.totalBilling || 0),
        totalPayment: Number(paymentRow?.totalPayment || 0),
        totalExpense: Number(expenseRow?.totalExpense || 0),
        totalConsultancy: Number(clientRow?.totalConFees || 0) + Number(newConsultancyRow?.total || 0),
      }
    })
  } catch (err) {
    console.error('Overview Error:', err)
    res.status(500).json({ error: 'Failed to fetch practice overview metrics' })
  }
})

// =====================================================================
// 11. ADVOCATE PROFILE & PASSWORD SETTINGS APIS (MySQL advocate_settings)
// =====================================================================
const DEFAULT_ADVOCATE_PROFILE = {
  name: 'ANUPAM MAITY (ADVOCATE)',
  chamber: 'Contai Court Chambers & Ramnagar Office',
  address: 'Talgachhari, PS-Ramnagar, Medinipur East, PIN-721441',
  phone: '9832104512',
  username: 'admin',
}

async function ensureAdvocateSettings() {
  await query(`
    CREATE TABLE IF NOT EXISTS advocate_settings (
      ID INT PRIMARY KEY,
      Name VARCHAR(255) NOT NULL,
      Chamber VARCHAR(255) NOT NULL,
      Address TEXT NOT NULL,
      Phone VARCHAR(64) NOT NULL,
      Username VARCHAR(100) NOT NULL,
      PasswordHash VARCHAR(255) NOT NULL,
      UpdatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `)
  const rows = await query('SELECT * FROM advocate_settings WHERE ID = 1')
  if (!rows || rows.length === 0) {
    await query(
      'INSERT INTO advocate_settings (ID, Name, Chamber, Address, Phone, Username, PasswordHash) VALUES (1, ?, ?, ?, ?, ?, ?)',
      [
        DEFAULT_ADVOCATE_PROFILE.name,
        DEFAULT_ADVOCATE_PROFILE.chamber,
        DEFAULT_ADVOCATE_PROFILE.address,
        DEFAULT_ADVOCATE_PROFILE.phone,
        DEFAULT_ADVOCATE_PROFILE.username,
        hashPassword('admin123'),
      ]
    )
    return {
      ...DEFAULT_ADVOCATE_PROFILE,
      passwordHash: hashPassword('admin123'),
    }
  }
  const r = rows[0]
  return {
    name: r.Name || DEFAULT_ADVOCATE_PROFILE.name,
    chamber: r.Chamber || DEFAULT_ADVOCATE_PROFILE.chamber,
    address: r.Address || DEFAULT_ADVOCATE_PROFILE.address,
    phone: r.Phone || DEFAULT_ADVOCATE_PROFILE.phone,
    username: r.Username || DEFAULT_ADVOCATE_PROFILE.username,
    passwordHash: r.PasswordHash || hashPassword('admin123'),
  }
}

router.get('/advocate-profile', async (req, res) => {
  try {
    const profile = await ensureAdvocateSettings()
    res.json({
      name: profile.name,
      chamber: profile.chamber,
      address: profile.address,
      phone: profile.phone,
      username: profile.username,
    })
  } catch (err) {
    console.error('Error fetching advocate profile:', err)
    res.status(500).json({ error: 'Failed to fetch advocate profile' })
  }
})

router.put('/advocate-profile', async (req, res) => {
  try {
    const current = await ensureAdvocateSettings()
    const name = String(req.body?.name ?? current.name).trim()
    const chamber = String(req.body?.chamber ?? current.chamber).trim()
    const address = String(req.body?.address ?? current.address).trim()
    const phone = String(req.body?.phone ?? current.phone).trim()

    if (!name || !address || !phone) {
      return res.status(400).json({ error: 'Name, office address, and contact number are required' })
    }

    await query(
      'UPDATE advocate_settings SET Name = ?, Chamber = ?, Address = ?, Phone = ? WHERE ID = 1',
      [name, chamber, address, phone]
    )
    res.json({
      ok: true,
      profile: { name, chamber, address, phone, username: current.username },
    })
  } catch (err) {
    console.error('Error updating advocate profile:', err)
    res.status(500).json({ error: 'Failed to update advocate profile' })
  }
})

router.put('/advocate-password', async (req, res) => {
  try {
    const current = await ensureAdvocateSettings()
    const { currentPassword, newPassword } = req.body || {}
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current password and new password are required' })
    }
    if (String(newPassword).length < 4) {
      return res.status(400).json({ error: 'New password must be at least 4 characters' })
    }
    if (!verifyPassword(currentPassword, current.passwordHash)) {
      return res.status(401).json({ error: 'Current password is incorrect' })
    }
    await query('UPDATE advocate_settings SET PasswordHash = ? WHERE ID = 1', [
      hashPassword(newPassword),
    ])
    res.json({ ok: true, message: 'Password updated successfully' })
  } catch (err) {
    console.error('Error updating advocate password:', err)
    res.status(500).json({ error: 'Failed to update password' })
  }
})

router.post('/auth/login', limitLogin, async (req, res) => {
  try {
    const profile = await ensureAdvocateSettings()
    const { username, password } = req.body || {}
    if (
      String(username || '').trim() === profile.username &&
      verifyPassword(password, profile.passwordHash)
    ) {
      req.clearLoginAttempts()
      if (isLegacyHash(profile.passwordHash)) {
        try {
          await query('UPDATE advocate_settings SET PasswordHash = ? WHERE ID = 1', [hashPassword(password)])
        } catch (upgradeErr) {
          console.warn('Password hash upgrade skipped:', upgradeErr.message)
        }
      }
      return res.json({
        ok: true,
        user: { username: profile.username, name: profile.name },
        token: createToken(profile.username),
      })
    }
    return res.status(401).json({ ok: false, message: 'Invalid username or password' })
  } catch (err) {
    console.error('Auth login error:', err)
    res.status(500).json({ ok: false, message: 'Authentication error' })
  }
})

module.exports = router
