import { localDate } from '../utils/localDate.js'
import { api, notifyApiWriteError } from './api.js'
// ==========================================================================
// Comprehensive Database & Persistent Storage Service for LegalCase Suite
// Supports Clients, Cases, Payments, Due List, Daily Collections,
// Expense Heads, Expenses, Consultancy Fees, Documents (IndexedDB backed),
// Next Date Reminders, Extra Briefs, and Waiting List.
// ==========================================================================

const STORAGE_PREFIX = 'legalcase_'
const CLIENTS_KEY = `${STORAGE_PREFIX}clients_data_v2`
const CASES_KEY = `${STORAGE_PREFIX}cases_data_v2`
const PAYMENTS_KEY = `${STORAGE_PREFIX}payments_data_v2`
const BILLS_KEY = `${STORAGE_PREFIX}bills_data_v2`
const APPEARANCES_KEY = `${STORAGE_PREFIX}appearances_data_v2`
const EXPENSE_HEADS_KEY = `${STORAGE_PREFIX}expense_heads_v2`
const EXPENSES_KEY = `${STORAGE_PREFIX}expenses_data_v2`
const CONSULTANCY_KEY = `${STORAGE_PREFIX}consultancy_fees_v2`
const DOCUMENTS_META_KEY = `${STORAGE_PREFIX}documents_meta_v2`
const REMINDERS_KEY = `${STORAGE_PREFIX}reminders_data_v2`
const EXTRA_BRIEFS_KEY = `${STORAGE_PREFIX}extra_briefs_v2`
const WAITING_LIST_KEY = `${STORAGE_PREFIX}waiting_list_v2`
const ANNOUNCEMENTS_KEY = `${STORAGE_PREFIX}tv_announcements_v2`

const EVENT_NAME = 'legalcase_storage_updated'
const IDB_NAME = 'LegalCaseAppDB'
const IDB_VERSION = 1
const IDB_DOCS_STORE = 'documents_store'

// ----------------- IndexedDB Helper for Permanent File Storage -----------------
function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      resolve(null)
      return
    }
    const req = window.indexedDB.open(IDB_NAME, IDB_VERSION)
    req.onupgradeneeded = (e) => {
      const db = e.target.result
      if (!db.objectStoreNames.contains(IDB_DOCS_STORE)) {
        db.createObjectStore(IDB_DOCS_STORE, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => {
      console.warn('IndexedDB open error:', req.error)
      resolve(null)
    }
  })
}

async function idbSaveDocument(doc) {
  try {
    const db = await openDB()
    if (!db) return
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_DOCS_STORE, 'readwrite')
      const store = tx.objectStore(IDB_DOCS_STORE)
      store.put(doc)
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
    })
  } catch (err) {
    console.error('idbSaveDocument error:', err)
  }
}

async function idbGetDocument(id) {
  try {
    const db = await openDB()
    if (!db) return null
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_DOCS_STORE, 'readonly')
      const store = tx.objectStore(IDB_DOCS_STORE)
      const req = store.get(id)
      req.onsuccess = () => resolve(req.result || null)
      req.onerror = () => resolve(null)
    })
  } catch (err) {
    console.error('idbGetDocument error:', err)
    return null
  }
}

async function idbDeleteDocument(id) {
  try {
    const db = await openDB()
    if (!db) return
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_DOCS_STORE, 'readwrite')
      const store = tx.objectStore(IDB_DOCS_STORE)
      store.delete(id)
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
    })
  } catch (err) {
    console.error('idbDeleteDocument error:', err)
  }
}

// ----------------- Dispatch Event -----------------
export function dispatchStorageEvent() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EVENT_NAME))
  }
}

export function onStorageUpdate(callback) {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(EVENT_NAME, callback)
  window.addEventListener('storage', callback)
  return () => {
    window.removeEventListener(EVENT_NAME, callback)
    window.removeEventListener('storage', callback)
  }
}

// ----------------- SEED DATA (EMPTY - REAL DATA PERSISTED IN MYSQL) -----------------
const SEED_CLIENTS = []
const SEED_CASES = []
const SEED_BILLS = []
const SEED_APPEARANCES = []
const SEED_PAYMENTS = []
const SEED_EXPENSE_HEADS = []
const SEED_EXPENSES = []
const SEED_CONSULTANCY = []
const SEED_DOCUMENTS_META = []
const SEED_REMINDERS = []
const SEED_EXTRA_BRIEFS = []
const SEED_WAITING_LIST = []

// ----------------- Memory Store & Fast In-Memory Cache -----------------
const memoryStore = {
  [CLIENTS_KEY]: null,
  [CASES_KEY]: null,
  [REMINDERS_KEY]: null,
  [BILLS_KEY]: null,
  [PAYMENTS_KEY]: null,
  [EXPENSE_HEADS_KEY]: null,
  [EXPENSES_KEY]: null,
  [WAITING_LIST_KEY]: null,
  [ANNOUNCEMENTS_KEY]: null,
  [CONSULTANCY_KEY]: null,
  [EXTRA_BRIEFS_KEY]: null,
  [DOCUMENTS_META_KEY]: null,
  overview: null,
}

function readStorage(key, seedValue) {
  // 1. Instant O(1) memory lookup
  if (memoryStore[key] !== null && memoryStore[key] !== undefined) {
    return memoryStore[key]
  }
  // 2. Read from LocalStorage once, cache in memory
  try {
    const raw = localStorage.getItem(key)
    if (!raw) {
      memoryStore[key] = seedValue
      return seedValue
    }
    const parsed = JSON.parse(raw)
    memoryStore[key] = parsed
    return parsed
  } catch (err) {
    memoryStore[key] = seedValue
    return seedValue
  }
}

const writeCounts = {} // per key, to notice changes made while a full list is loading

// The server creates, edits and removes the payment entry of a consultancy fee
async function refreshPayments() {
  await loadList(PAYMENTS_KEY, api.getPayments)
}

function writeStorage(key, data) {
  writeCounts[key] = (writeCounts[key] || 0) + 1
  memoryStore[key] = data
  try {
    localStorage.setItem(key, JSON.stringify(data))
  } catch (err) {
    // Quota reached; data remains preserved in memoryStore
  }
  dispatchStorageEvent()
}

// ----------------- Server Sync: Temporary IDs & Undo on Failure -----------------
// A new record shows a temporary ID until MySQL returns the real one. Updates and
// deletes wait for the real ID, and a failed save is undone on screen.
const pendingIds = new Map() // "kind:tempId" -> promise of the real ID (null if the save failed)
const realIds = new Map() // "kind:tempId" -> real ID

// What a real database ID looks like (plain number unless listed here)
const SERVER_ID_FORMAT = { consultancy: /^C[FN]-\d+$/, document: /^DOC-\d+$/, extraBrief: /^EB-\d+$/ }

export async function resolveServerId(kind, id) {
  const key = `${kind}:${id}`
  if (pendingIds.has(key)) return pendingIds.get(key)
  return (SERVER_ID_FORMAT[kind] || /^\d+$/).test(String(id)) ? String(id) : null
}

// ID of a linked record (e.g. the case of a new hearing) before sending it to the server
async function linkedId(kind, id) {
  const isTemp = pendingIds.has(`${kind}:${id}`) ||
    (kind === 'case' && /^CS-\d+$/.test(id)) ||
    (kind === 'expenseHead' && /^EH-\d+$/.test(id))
  if (!isTemp) return id
  const realId = await resolveServerId(kind, id)
  if (!realId) throw new Error('Not saved: the linked record was not saved.')
  return realId
}

// True if a stored record is the one known by this ID (temporary or real)
function isRecord(kind, record, id) {
  const wanted = String(id).toLowerCase()
  const current = String(record.id).toLowerCase()
  return current === wanted || current === String(realIds.get(`${kind}:${id}`) || '').toLowerCase()
}

function readList(key) {
  const list = readStorage(key, [])
  return Array.isArray(list) ? list : []
}

function reportSyncError(err) {
  console.warn('MySQL sync:', err.message)
  if (!err.notified) notifyApiWriteError('', 'POST', 0, err.message)
}

function syncCreate(kind, tempId, key, send, merge = (record, res) => ({ ...record, id: String(res.id) })) {
  const promise = send().then((res) => {
    realIds.set(`${kind}:${tempId}`, String(res.id))
    writeStorage(key, readList(key).map((r) => (r.id === tempId ? merge(r, res) : r)))
    return String(res.id)
  }).catch((err) => {
    writeStorage(key, readList(key).filter((r) => r.id !== tempId))
    reportSyncError(err)
    return null
  })
  pendingIds.set(`${kind}:${tempId}`, promise)
  return promise
}

// Put the previous copy of a record back (keeping its current ID)
function restoreRecord(kind, key, previous) {
  writeStorage(key, readList(key).map((r) => (isRecord(kind, r, previous.id) ? { ...previous, id: r.id } : r)))
}

async function syncUpdate(kind, id, key, previous, send) {
  try {
    const realId = await resolveServerId(kind, id)
    if (!realId) {
      // A failed create has already removed the record and shown its own error
      if (!readList(key).some((r) => isRecord(kind, r, id))) return false
      throw new Error('This entry was never saved to the database. Delete it and add it again.')
    }
    await send(realId)
    return true
  } catch (err) {
    restoreRecord(kind, key, previous)
    reportSyncError(err)
    return false
  }
}

// `removed` and `index` let a failed delete put the record back where it was
async function syncDelete(kind, id, key, removed, index, send) {
  let realId = null
  try {
    realId = await resolveServerId(kind, id)
    if (realId) await send(realId) // no real ID: it only ever existed on this screen
    return true
  } catch (err) {
    // 404 means it is already gone from the database, so leave it removed
    if (removed && err.status !== 404) {
      const list = [...readList(key)]
      list.splice(index, 0, { ...removed, id: realId || removed.id })
      writeStorage(key, list)
    }
    reportSyncError(err)
    return false
  }
}

// -------------------------------------------------------------
// MODULE 1: CLIENT MASTER APIS
// -------------------------------------------------------------
export function getClients() {
  return readStorage(CLIENTS_KEY, SEED_CLIENTS)
}

export function getClientById(id) {
  const clients = getClients()
  return clients.find((c) => String(c.id).toLowerCase() === String(id).toLowerCase()) || null
}

export function checkDuplicateClient(phone, name, excludeId = null) {
  const clients = getClients()
  const cleanPhone = String(phone || '').replace(/[\s-+]/g, '')
  const cleanName = String(name || '').trim().toLowerCase()

  return clients.find((c) => {
    if (excludeId && String(c.id).toLowerCase() === String(excludeId).toLowerCase()) {
      return false
    }
    const cPhone = String(c.phone || '').replace(/[\s-+]/g, '')
    const cName = String(c.name || '').trim().toLowerCase()
    return (cleanPhone && cPhone === cleanPhone) || (cleanName && cName === cleanName)
  }) || null
}

export function saveClient(clientData) {
  const clients = getClients()
  let maxNum = 1000
  clients.forEach((c) => {
    const match = String(c.id).match(/\d+/)
    if (match) {
      const num = parseInt(match[0], 10)
      if (num > maxNum) maxNum = num
    }
  })
  const newId = `CL-${maxNum + 1}`

  const newClient = {
    ...clientData,
    id: newId,
    phone: String(clientData.phone || '').trim(),
    extraPhone: String(clientData.extraPhone || '').trim(),
    fees: Number(clientData.fees || 0),
    clientCategory: clientData.clientCategory || 'Civil',
    casePosition: clientData.casePosition || 'Petitioner / Plaintiff',
    urgency: clientData.urgency || 'Normal',
    feeAgreement: clientData.feeAgreement || 'Lump Sum Agreed',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }

  const updated = [newClient, ...clients]
  writeStorage(CLIENTS_KEY, updated)
  syncCreate('client', newId, CLIENTS_KEY, async () => api.createClient(clientData))
  return newClient
}

export function updateClient(id, clientData) {
  const clients = getClients()
  const idx = clients.findIndex((c) => String(c.id).toLowerCase() === String(id).toLowerCase())
  if (idx === -1) {
    throw new Error(`Client with ID ${id} not found`)
  }

  const previous = clients[idx]
  let previousCases = []
  const updatedClient = {
    ...clients[idx],
    ...clientData,
    id: clients[idx].id, // Preserve original ID
    phone: String(clientData.phone || '').trim(),
    extraPhone: String(clientData.extraPhone || '').trim(),
    fees: Number(clientData.fees || 0),
    updatedAt: new Date().toISOString(),
  }

  clients[idx] = updatedClient
  writeStorage(CLIENTS_KEY, clients)

  // Sync client name and phone across linked cases
  try {
    const cases = getCases()
    let changed = false
    const updatedCases = cases.map((cs) => {
      if (String(cs.clientId).toLowerCase() === String(id).toLowerCase()) {
        changed = true
        previousCases.push(cs)
        return {
          ...cs,
          clientName: updatedClient.name,
          phone: updatedClient.phone,
        }
      }
      return cs
    })
    if (changed) {
      writeStorage(CASES_KEY, updatedCases)
    }
  } catch (e) {
    console.error('Error updating linked cases:', e)
  }

  syncUpdate('client', id, CLIENTS_KEY, previous, (realId) => api.updateClient(realId, clientData)).then((ok) => {
    if (!ok) previousCases.forEach((cs) => restoreRecord('case', CASES_KEY, cs))
  })

  return updatedClient
}

export function deleteClient(id) {
  const clients = getClients()
  const index = clients.findIndex((c) => isRecord('client', c, id))
  const removed = clients[index]
  const isTheirs = (r) => String(r.clientId) === String(removed?.id ?? id)
  if (getCases().some(isTheirs) || getBills().some(isTheirs) || getPayments().some(isTheirs)) {
    throw new Error('This client has cases, bills or payments. Delete those first.')
  }
  writeStorage(CLIENTS_KEY, clients.filter((c) => !isRecord('client', c, id)))
  syncDelete('client', id, CLIENTS_KEY, removed, index, (realId) => api.deleteClient(realId))
  return true
}

export function getClientHistory(clientId) {
  const client = getClientById(clientId)
  const cases = getCases().filter((cs) => String(cs.clientId).toLowerCase() === String(clientId).toLowerCase())
  const caseIds = new Set(cases.map((c) => c.id))
  const bills = getBills().filter((b) => String(b.clientId).toLowerCase() === String(clientId).toLowerCase() || caseIds.has(b.caseId))
  const payments = getPayments().filter((p) => String(p.clientId).toLowerCase() === String(clientId).toLowerCase() || caseIds.has(p.caseId))
  const totalFees = bills.length > 0 ? bills.reduce((acc, b) => acc + Number(b.totalAmount || 0), 0) : cases.reduce((acc, c) => acc + Number(c.totalFees || 0), 0)
  const totalPaid = payments.reduce((acc, p) => acc + Number(p.amount || 0), 0)
  const totalDue = Math.max(0, totalFees - totalPaid)
  const documents = getDocuments().filter((d) => String(d.associatedId).toLowerCase() === String(clientId).toLowerCase() || caseIds.has(d.associatedId))

  return {
    client,
    cases,
    bills,
    payments,
    documents,
    financials: {
      totalFees,
      totalPaid,
      totalDue,
    },
  }
}

// -------------------------------------------------------------
// MODULE 2: CASE MASTER APIS
// -------------------------------------------------------------
export function getCases() {
  const cases = readStorage(CASES_KEY, SEED_CASES)
  if (!cases || !Array.isArray(cases)) return []
  return cases.map((cs) => ({
    ...cs,
    clientId: cs.clientId || '',
    regNumber: cs.regNumber || cs.reck || '',
    reck: cs.reck || cs.regNumber || '',
  }))
}

export function getCaseById(id) {
  const cases = getCases()
  return cases.find((c) => String(c.id).toLowerCase() === String(id).toLowerCase()) || null
}

export function getCasesByClientId(clientId) {
  const cases = getCases()
  return cases.filter((c) => String(c.clientId).toLowerCase() === String(clientId).toLowerCase())
}

export function saveBulkCases(casesArray) {
  if (!Array.isArray(casesArray) || casesArray.length === 0) return []
  const existing = getCases()
  let maxNum = 2000
  existing.forEach((c) => {
    const match = String(c.id).match(/\d+/)
    if (match) {
      const num = parseInt(match[0], 10)
      if (num > maxNum) maxNum = num
    }
  })

  const newCases = casesArray.map((c, idx) => ({
    ...c,
    id: c.id || `CS-${maxNum + idx + 1}`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }))

  const updated = [...newCases, ...existing]
  writeStorage(CASES_KEY, updated)

  // Persist to MySQL backend, then reload so the new cases get their real IDs
  api.createBulkCases(newCases).catch((err) => {
    const tempIds = new Set(newCases.map((c) => c.id))
    writeStorage(CASES_KEY, readList(CASES_KEY).filter((c) => !tempIds.has(c.id)))
    reportSyncError(err)
  }).then(() => api.getCases()).then((fresh) => {
    if (Array.isArray(fresh)) writeStorage(CASES_KEY, fresh)
  })

  return newCases
}

export function saveCase(caseData) {
  const cases = getCases()
  let maxNum = 2000
  cases.forEach((c) => {
    const match = String(c.id).match(/\d+/)
    if (match) {
      const num = parseInt(match[0], 10)
      if (num > maxNum) maxNum = num
    }
  })
  const newId = `CS-${maxNum + 1}`

  const totalFees = Number(caseData.totalFees || 0)
  const paidAmount = Number(caseData.paidAmount || 0)
  const dueAmount = Math.max(0, totalFees - paidAmount)

  const newCase = {
    ...caseData,
    id: newId,
    advocateName: caseData.advocateName || 'ANUPAM MAITY (ADVOCATE)',
    totalFees,
    paidAmount,
    dueAmount,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }

  const updated = [newCase, ...cases]
  writeStorage(CASES_KEY, updated)
  syncCreate('case', newId, CASES_KEY, async () => api.createCase({
    ...caseData,
    clientId: await linkedId('client', caseData.clientId),
  }))

  // If initial paidAmount > 0, automatically record initial payment entry
  if (paidAmount > 0) {
    savePayment({
      caseId: newId,
      clientId: newCase.clientId,
      clientName: newCase.clientName,
      tcc: newCase.tcc || '',
      idNumber: newCase.idNumber || '',
      paymentDate: localDate(),
      amount: paidAmount,
      dueAmount,
      mode: caseData.paymentMode || 'Cash',
      remarks: 'Initial retainer payment during case registration',
    }, false) // skip case update since we already computed it
  }

  return newCase
}

const caseSaves = new Map() // case ID -> its latest save, still running or finished

export function updateCase(id, caseData) {
  const cases = getCases()
  const idx = cases.findIndex((c) => String(c.id).toLowerCase() === String(id).toLowerCase())
  if (idx === -1) {
    throw new Error(`Case with ID ${id} not found`)
  }

  // Calculate accurate paid amount from all payments
  const payments = getPayments().filter((p) => String(p.caseId).toLowerCase() === String(id).toLowerCase())
  const calculatedPaid = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0)
  const totalFees = Number(caseData.totalFees !== undefined ? caseData.totalFees : cases[idx].totalFees || 0)
  const dueAmount = Math.max(0, totalFees - calculatedPaid)

  const previous = cases[idx]
  // clearNextDate is a one-time instruction for the server, never part of the stored case
  const { clearNextDate, ...fields } = caseData
  const restoreDate = clearNextDate ? clearStoredDate(previous) : null
  const updatedCase = {
    ...cases[idx],
    ...fields,
    id: cases[idx].id, // CRITICAL: Preserve existing Case ID
    totalFees,
    paidAmount: calculatedPaid,
    dueAmount,
    updatedAt: new Date().toISOString(),
  }
  // A new date starts a new hearing: show its purpose, not the previous hearing's
  if (fields.nextDate && fields.nextDate !== previous.nextDate && fields.nextFor === undefined) {
    updatedCase.nextFor = fields.purpose || fields.caseFor || previous.caseFor || ''
  }

  cases[idx] = updatedCase
  writeStorage(CASES_KEY, cases)
  const saving = syncUpdate('case', id, CASES_KEY, previous, async (realId) => {
    const payload = { ...caseData }
    // 'CL-1001' is the on-screen default for a case with no client: do not link it to client 1001
    if (payload.clientId === 'CL-1001' && !pendingIds.has('client:CL-1001')) delete payload.clientId
    else if (payload.clientId !== undefined) payload.clientId = await linkedId('client', payload.clientId)
    return api.updateCase(realId, payload)
  }).then((ok) => {
    if (!ok && restoreDate) restoreDate()
  })
  caseSaves.set(String(id), saving)
  return updatedCase
}

// Removes a case's current appearance date from the hearings kept in the browser.
// Returns a function that puts it back if the server update fails.
function clearStoredDate(cs) {
  const date = cs.nextDate
  if (!date) return null
  const sameCase = (entry) => String(entry.caseId) === String(cs.id)
  const reminders = getReminders()
  const appearances = getAppearances()
  const clearedReminders = reminders.filter((r) => sameCase(r) && r.nextDate === date)
  const removedAppearances = appearances.filter((a) => sameCase(a) && (a.appearanceDate || a.nextDate) === date)

  writeStorage(REMINDERS_KEY, reminders.map((r) =>
    clearedReminders.includes(r) ? { ...r, nextDate: '', hearingDate: '', date: '' } : r
  ))
  writeStorage(APPEARANCES_KEY, appearances.filter((a) => !removedAppearances.includes(a)))

  return () => {
    writeStorage(REMINDERS_KEY, getReminders().map((r) => clearedReminders.find((c) => c.id === r.id) || r))
    writeStorage(APPEARANCES_KEY, [...removedAppearances, ...getAppearances()])
  }
}

export function deleteCase(id) {
  const cases = getCases()
  const index = cases.findIndex((c) => isRecord('case', c, id))
  const removed = cases[index]
  writeStorage(CASES_KEY, cases.filter((c) => !isRecord('case', c, id)))
  syncDelete('case', id, CASES_KEY, removed, index, (realId) => api.deleteCase(realId))
  return true
}

export function recalculateCaseFinancials(caseId) {
  const cases = getCases()
  const idx = cases.findIndex((c) => String(c.id).toLowerCase() === String(caseId).toLowerCase())
  if (idx === -1) return null

  const payments = getPayments().filter((p) => String(p.caseId).toLowerCase() === String(caseId).toLowerCase())
  const totalPaid = payments.reduce((acc, p) => acc + Number(p.amount || 0), 0)
  const totalFees = Number(cases[idx].totalFees || 0)
  const dueAmount = Math.max(0, totalFees - totalPaid)

  cases[idx].paidAmount = totalPaid
  cases[idx].dueAmount = dueAmount
  cases[idx].updatedAt = new Date().toISOString()

  writeStorage(CASES_KEY, cases)
  return cases[idx]
}

export function clearCaseDue(caseId) {
  const cases = getCases()
  const idx = cases.findIndex((c) => String(c.id).toLowerCase() === String(caseId).toLowerCase())
  if (idx === -1) return false

  const previous = { ...cases[idx] }
  const paid = Number(cases[idx].paidAmount || 0)
  cases[idx].totalFees = paid
  cases[idx].dueAmount = 0
  cases[idx].updatedAt = new Date().toISOString()

  writeStorage(CASES_KEY, cases)
  syncUpdate('case', previous.id, CASES_KEY, previous, (realId) => api.updateCase(realId, { totalFees: paid }))
  return cases[idx]
}

// -------------------------------------------------------------
// MODULE 4: PAYMENT MANAGEMENT & ACCOUNTS APIS
// -------------------------------------------------------------
export function getPayments() {
  return readStorage(PAYMENTS_KEY, SEED_PAYMENTS)
}

export function getPaymentById(id) {
  const payments = getPayments()
  return payments.find((p) => String(p.id).toLowerCase() === String(id).toLowerCase()) || null
}

export function getPaymentsByCaseId(caseId) {
  const payments = getPayments()
  return payments.filter((p) => String(p.caseId).toLowerCase() === String(caseId).toLowerCase())
}

export function getPaymentsByDate(date) {
  const payments = getPayments()
  return payments.filter((p) => String(p.paymentDate) === String(date))
}

export function savePayment(paymentData, updateCaseRecord = true) {
  const payments = getPayments()
  let maxNum = 3000
  payments.forEach((p) => {
    const match = String(p.id).match(/\d+/)
    if (match) {
      const num = parseInt(match[0], 10)
      if (num > maxNum) maxNum = num
    }
  })
  const newId = `PM-${maxNum + 1}`

  const amount = Number(paymentData.amount || 0)
  const newPayment = {
    ...paymentData,
    id: newId,
    amount,
    paymentDate: paymentData.paymentDate || localDate(),
    mode: paymentData.mode || paymentData.paymentMode || 'Cash',
    remarks: paymentData.remarks || '',
    createdAt: new Date().toISOString(),
  }

  const updatedPayments = [newPayment, ...payments]
  writeStorage(PAYMENTS_KEY, updatedPayments)

  if (updateCaseRecord && paymentData.caseId) {
    recalculateCaseFinancials(paymentData.caseId)
  }

  // Persist to MySQL Payment table
  const apiPayload = {
    clientId: paymentData.clientId,
    paymentDate: newPayment.paymentDate,
    amount: newPayment.amount,
    paidAmount: newPayment.amount,
    remarks: paymentData.remarks || paymentData.details || paymentData.mode || 'Payment',
    details: paymentData.remarks || paymentData.details || paymentData.mode || 'Payment',
  }
  syncCreate('payment', newId, PAYMENTS_KEY, async () => {
    // waits for a new case to be saved, and stops if it was not
    const caseId = paymentData.caseId ? await linkedId('case', paymentData.caseId) : ''
    const billId = paymentData.billId ? await linkedId('bill', paymentData.billId) : ''
    return api.createPayment({
      ...apiPayload,
      caseId,
      billId,
      paymentMode: newPayment.mode,
      clientId: await linkedId('client', apiPayload.clientId),
    })
  }).then((realId) => {
    if (!realId && paymentData.caseId) recalculateCaseFinancials(paymentData.caseId)
  })

  return newPayment
}

export function updatePayment(id, paymentData) {
  const payments = getPayments()
  const idx = payments.findIndex((p) => String(p.id).toLowerCase() === String(id).toLowerCase())
  if (idx === -1) {
    throw new Error(`Payment ${id} not found`)
  }

  const previous = payments[idx]
  const updatedPayment = {
    ...payments[idx],
    ...paymentData,
    id: payments[idx].id,
    amount: Number(paymentData.amount || 0),
    updatedAt: new Date().toISOString(),
  }

  payments[idx] = updatedPayment
  writeStorage(PAYMENTS_KEY, payments)

  if (updatedPayment.caseId) {
    recalculateCaseFinancials(updatedPayment.caseId)
  }

  // Persist update to MySQL Payment table
  syncUpdate('payment', id, PAYMENTS_KEY, previous, async (realId) => api.updatePayment(realId, {
    clientId: await linkedId('client', updatedPayment.clientId),
    paymentDate: updatedPayment.paymentDate,
    ...(updatedPayment.caseId && { caseId: await linkedId('case', updatedPayment.caseId) }),
    ...(updatedPayment.billId && { billId: await linkedId('bill', updatedPayment.billId) }),
    paymentMode: updatedPayment.mode,
    amount: updatedPayment.amount,
    paidAmount: updatedPayment.amount,
    remarks: updatedPayment.remarks || updatedPayment.details || updatedPayment.mode || '',
    details: updatedPayment.remarks || updatedPayment.details || updatedPayment.mode || '',
  })).then((ok) => {
    if (!ok && previous.caseId) recalculateCaseFinancials(previous.caseId)
  })

  return updatedPayment
}

export function deletePayment(id) {
  const payments = getPayments()
  const index = payments.findIndex((p) => isRecord('payment', p, id))
  const target = payments[index]
  if (!target) return false

  writeStorage(PAYMENTS_KEY, payments.filter((p) => !isRecord('payment', p, id)))
  syncDelete('payment', id, PAYMENTS_KEY, target, index, (realId) => api.deletePayment(realId)).then((ok) => {
    if (!ok && target.caseId) recalculateCaseFinancials(target.caseId)
  })

  if (target.caseId) {
    recalculateCaseFinancials(target.caseId)
  }

  return true
}

// -------------------------------------------------------------
// MODULE: BILLING & INVOICING APIS (SEPARATE FROM PAYMENTS)
// -------------------------------------------------------------
export function getBills() {
  let bills = readStorage(BILLS_KEY, null)
  if (!bills || !Array.isArray(bills)) {
    return []
  }
  return bills
}

export function getBillById(id) {
  const bills = getBills()
  return bills.find((b) => String(b.id).toLowerCase() === String(id).toLowerCase() || String(b.billNumber).toLowerCase() === String(id).toLowerCase()) || null
}

export function getBillsByClientId(clientId) {
  const bills = getBills()
  return bills.filter((b) => String(b.clientId).toLowerCase() === String(clientId).toLowerCase())
}

export function getBillsByCaseId(caseId) {
  const bills = getBills()
  return bills.filter((b) => String(b.caseId).toLowerCase() === String(caseId).toLowerCase())
}

export function saveBill(billData) {
  const bills = getBills()
  let maxNum = 1000
  bills.forEach((b) => {
    const match = String(b.id || b.billNumber).match(/\d+/)
    if (match) {
      const num = parseInt(match[0], 10)
      if (num > maxNum) maxNum = num
    }
  })
  const newId = `BL-${maxNum + 1}`
  const billNumber = billData.billNumber || `BILL-${maxNum + 1}`

  const contractAmount = Number(billData.contractAmount || 0)
  const additionalCharges = Number(billData.additionalCharges || 0)
  const discount = Number(billData.discount || 0)
  const totalAmount = Math.max(0, contractAmount + additionalCharges - discount)
  const paidAmount = Number(billData.paidAmount || 0)
  const dueAmount = Math.max(0, totalAmount - paidAmount)

  const newBill = {
    ...billData,
    id: newId,
    billNumber,
    contractAmount,
    additionalCharges,
    discount,
    totalAmount,
    paidAmount,
    dueAmount,
    billDate: billData.billDate || localDate(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }

  const updated = [newBill, ...bills]
  writeStorage(BILLS_KEY, updated)
  syncCreate('bill', newId, BILLS_KEY, async () => api.createBill({
    ...billData,
    clientId: await linkedId('client', billData.clientId),
  }))
  return newBill
}

export function updateBill(id, billData) {
  const bills = getBills()
  const idx = bills.findIndex((b) => String(b.id).toLowerCase() === String(id).toLowerCase() || String(b.billNumber).toLowerCase() === String(id).toLowerCase())
  if (idx === -1) throw new Error(`Bill ${id} not found`)

  const contractAmount = Number(billData.contractAmount !== undefined ? billData.contractAmount : bills[idx].contractAmount || 0)
  const additionalCharges = Number(billData.additionalCharges !== undefined ? billData.additionalCharges : bills[idx].additionalCharges || 0)
  const discount = Number(billData.discount !== undefined ? billData.discount : bills[idx].discount || 0)
  const totalAmount = Math.max(0, contractAmount + additionalCharges - discount)

  const payments = getPayments().filter((p) => p.billId === bills[idx].id || p.billId === bills[idx].billNumber || (p.caseId && p.caseId === bills[idx].caseId))
  const computedPaid = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0)
  const paidAmount = billData.paidAmount !== undefined ? Number(billData.paidAmount) : computedPaid
  const dueAmount = Math.max(0, totalAmount - paidAmount - Number(bills[idx].writtenOff || 0))

  const previous = bills[idx]
  bills[idx] = {
    ...bills[idx],
    ...billData,
    id: bills[idx].id,
    billNumber: bills[idx].billNumber,
    contractAmount,
    additionalCharges,
    discount,
    totalAmount,
    totalBillAmount: totalAmount,
    paidAmount,
    dueAmount,
    updatedAt: new Date().toISOString(),
  }

  // The server reads "particulars" first, so an edited description must replace it too
  if (billData.description !== undefined || billData.details !== undefined) {
    const text = billData.description || billData.details || billData.remarks || ''
    bills[idx].particulars = text
    bills[idx].details = text
  }
  writeStorage(BILLS_KEY, bills)
  const payload = {
    ...bills[idx],
    amount: totalAmount,
    totalAmount,
    totalBillAmount: totalAmount,
    details: bills[idx].details ?? billData.remarks ?? '',
  }
  syncUpdate('bill', previous.id, BILLS_KEY, previous, async (realId) => api.updateBill(realId, {
    ...payload,
    clientId: await linkedId('client', payload.clientId),
  }))
  return bills[idx]
}

// "Remove Due": record the unpaid amount as written off, newest bill first.
// It is not a payment, so it never shows up as money received.
export function writeOffDue(clientId, amount) {
  const bills = getBills()
  const newestFirst = bills
    .filter((b) => String(b.clientId || '').trim() === String(clientId).trim())
    .sort((a, b) => String(b.billDate || b.date || '').localeCompare(String(a.billDate || a.date || '')))
  let left = Number(amount || 0)
  newestFirst.forEach((bill) => {
    const total = Number(bill.totalBillAmount ?? bill.totalAmount ?? bill.amount ?? 0)
    const part = Math.min(total - Number(bill.writtenOff || 0), left)
    if (part <= 0) return
    left -= part
    const writtenOff = Number(bill.writtenOff || 0) + part
    writeStorage(BILLS_KEY, getBills().map((b) => (b.id === bill.id ? { ...b, writtenOff } : b)))
    syncUpdate('bill', bill.id, BILLS_KEY, bill, (realId) => api.updateBill(realId, { writtenOff }))
  })
}

export function deleteBill(id) {
  const bills = getBills()
  const target = bills.find((b) => String(b.id).toLowerCase() === String(id).toLowerCase() || String(b.billNumber).toLowerCase() === String(id).toLowerCase())
  if (!target) return false

  const payments = getPayments().filter((p) => p.billId === target.id || p.billId === target.billNumber)
  if (payments.length > 0) {
    throw new Error(`Cannot delete Bill ${target.billNumber} because it has ${payments.length} payment receipt(s) recorded against it. Remove payments first.`)
  }

  const index = bills.indexOf(target)
  writeStorage(BILLS_KEY, bills.filter((b) => b.id !== target.id))
  syncDelete('bill', target.id, BILLS_KEY, target, index, (realId) => api.deleteBill(realId))
  return true
}

export function recalculateBillFinancials(billIdOrCaseId) {
  const bills = getBills()
  let changed = false
  bills.forEach((b) => {
    if (b.id === billIdOrCaseId || b.billNumber === billIdOrCaseId || b.caseId === billIdOrCaseId) {
      const payments = getPayments().filter((p) => p.billId === b.id || p.billId === b.billNumber || p.caseId === b.caseId)
      const paid = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0)
      b.paidAmount = paid
      b.dueAmount = Math.max(0, Number(b.totalAmount || 0) - paid)
      b.updatedAt = new Date().toISOString()
      changed = true
    }
  })
  if (changed) {
    writeStorage(BILLS_KEY, bills)
  }
}

// -------------------------------------------------------------
// MODULE: APPEARANCE HISTORY APIS
// -------------------------------------------------------------
export function getAppearances() {
  const appearances = readStorage(APPEARANCES_KEY, SEED_APPEARANCES)
  return appearances.sort((a, b) => (b.appearanceDate || '').localeCompare(a.appearanceDate || ''))
}

export function saveAppearance(entryData) {
  const appearances = getAppearances()
  let maxNum = 1000
  appearances.forEach((a) => {
    const match = String(a.id).match(/\d+/)
    if (match) {
      const num = parseInt(match[0], 10)
      if (num > maxNum) maxNum = num
    }
  })
  const newId = `APP-${maxNum + 1}`

  const newEntry = {
    ...entryData,
    id: newId,
    appearanceDate: entryData.appearanceDate || entryData.nextDate || localDate(),
    createdAt: new Date().toISOString(),
  }

  const updated = [newEntry, ...appearances]
  writeStorage(APPEARANCES_KEY, updated)

  // Persist to MySQL CaseNext hearing records
  const appearanceDate = entryData.appearanceDate || entryData.nextDate || localDate()
  const caseSave = caseSaves.get(String(entryData.caseId))
  const send = async () => api.createReminder({
    caseId: await Promise.resolve(caseSave).then(() => linkedId('case', entryData.caseId)),
    clientName: entryData.clientName,
    phone: entryData.phone,
    nextDate: appearanceDate,
    for: entryData.purpose || 'Court appearance',
    courtName: entryData.courtName || '',
    ppName: entryData.ppName || '',
    otherAc: entryData.otherCaseNumber || '',
  })
  send().catch((err) => {
    writeStorage(APPEARANCES_KEY, getAppearances().filter((a) => a.id !== newId))
    reportSyncError(err)
  })

  return newEntry
}

export function getAppearancesByDateRange(fromDate, toDate) {
  const apps = getAppearances()
  return apps.filter((a) => {
    const d = a.appearanceDate
    if (!d) return false
    if (fromDate && d < fromDate) return false
    if (toDate && d > toDate) return false
    return true
  })
}

// -------------------------------------------------------------
// MODULE 5: DUE LIST APIS
// -------------------------------------------------------------
export function getDueList() {
  const cases = getCases()
  const bills = getBills()
  const payments = getPayments()
  const clients = getClients()

  const clientMetaMap = new Map()
  clients.forEach((cl) => {
    if (cl.id) clientMetaMap.set(String(cl.id).trim(), cl)
  })

  const caseByClientMap = new Map()
  cases.forEach((c) => {
    const cid = String(c.clientId || '').trim()
    if (cid && !caseByClientMap.has(cid)) {
      caseByClientMap.set(cid, c)
    }
  })

  // Sum all actual payments received per clientId
  const paidByClient = new Map()
  payments.forEach((p) => {
    const cid = String(p.clientId || '').trim()
    if (!cid) return
    paidByClient.set(cid, (paidByClient.get(cid) || 0) + Number(p.amount || p.paidAmount || 0))
  })

  // Sum all billed amounts per clientId and verify against payments
  const billedByClient = new Map()
  bills.forEach((b) => {
    const cid = String(b.clientId || '').trim()
    if (!cid) return
    const amt = Number(b.totalBillAmount ?? b.totalAmount ?? b.contractAmount ?? b.amount ?? 0)
    const writtenOff = Number(b.writtenOff || 0)
    const prev = billedByClient.get(cid)
    if (!prev) {
      billedByClient.set(cid, { total: amt, writtenOff, latestBill: b, billCount: 1 })
    } else {
      prev.total += amt
      prev.writtenOff += writtenOff
      prev.billCount += 1
      if (String(b.billDate || b.date || '') > String(prev.latestBill.billDate || prev.latestBill.date || '')) {
        prev.latestBill = b
      }
    }
  })

  const dueEntries = []
  const handledClients = new Set()

  // 1. Client-wise verified net due from Billing minus Payments
  billedByClient.forEach(({ total, writtenOff, latestBill, billCount }, cid) => {
    const paid = paidByClient.get(cid) || 0
    const due = Math.max(0, total - paid - writtenOff)
    if (due <= 0) return

    handledClients.add(cid)
    const cl = clientMetaMap.get(cid)
    const cs = caseByClientMap.get(cid)
    dueEntries.push({
      id: cs?.id || latestBill.caseId || `CL-${cid}`,
      billId: latestBill.id,
      billNumber: latestBill.billNumber || latestBill.id,
      clientId: cid,
      clientName: cl?.name || latestBill.clientName || cs?.clientName || `Client #${cid}`,
      phone: cl?.phone || cs?.phone || latestBill.phone || '',
      caseNumber: cs?.caseNumber || latestBill.caseNumber || `${billCount} Bill${billCount > 1 ? 's' : ''}`,
      courtName: cs?.courtName || 'Chamber Billing',
      idNumber: cs?.idNumber || latestBill.idNumber || '',
      tcc: cs?.tcc || '',
      totalFees: total,
      paidAmount: paid,
      dueAmount: due,
      nextDate: cs?.nextDate || latestBill.billDate || latestBill.date || '',
      status: paid > 0 ? 'Partial' : 'Unpaid',
      sourceType: 'bill',
    })
  })

  // 2. Include any Case Master entries with explicit dueAmount > 0 not already covered by billing
  cases.forEach((cs) => {
    const cid = String(cs.clientId || '').trim()
    if (cid && handledClients.has(cid)) return
    const due = Number(cs.dueAmount || 0)
    if (due <= 0) return
    const paid = Number(cs.paidAmount || 0)
    dueEntries.push({
      ...cs,
      totalFees: Number(cs.totalFees || 0),
      paidAmount: paid,
      dueAmount: due,
      status: paid > 0 ? 'Partial' : 'Unpaid',
      sourceType: 'case',
    })
  })

  return dueEntries.sort((a, b) => Number(b.dueAmount || 0) - Number(a.dueAmount || 0))
}

export async function refreshDueSources() {
  try {
    const [casesData, billsData, paymentsData, clientsData] = await Promise.all([
      api.getCases().catch(() => null),
      api.getBills().catch(() => null),
      api.getPayments().catch(() => null),
      api.getClients().catch(() => null),
    ])
    if (Array.isArray(casesData)) writeStorage(CASES_KEY, casesData)
    if (Array.isArray(billsData)) writeStorage(BILLS_KEY, billsData)
    if (Array.isArray(paymentsData)) writeStorage(PAYMENTS_KEY, paymentsData)
    if (Array.isArray(clientsData)) writeStorage(CLIENTS_KEY, clientsData)
  } catch {
    // fallback to existing storage
  }
  return getDueList()
}

// -------------------------------------------------------------
// MODULE 6: DAILY COLLECTION REPORT APIS
// -------------------------------------------------------------
// The server also records every consultancy fee as a payment. Reports that add
// payments and consultancy fees together use this so the money is counted once.
// A payment is skipped only if its client really is in the consultancy list.
export function excludeConsultancyPayments(payments, consultancy) {
  const clientIds = new Set(consultancy.map((c) => String(c.dbId || String(c.id).replace(/^CF-/, ''))))
  return payments.filter((p) => !(
    String(p.details || p.remarks || '').startsWith('Consultancy Fee (Direct Advice)') &&
    clientIds.has(String(p.clientId))
  ))
}

export function getDailyCollection(targetDate) {
  const dateStr = String(targetDate || localDate()).slice(0, 10)
  const payments = excludeConsultancyPayments(getPayments(), getConsultancyFees())
    .filter((p) => String(p.paymentDate || p.date || '').slice(0, 10) === dateStr)
  const consultancy = getConsultancyFees().filter((c) => String(c.consultationDate || c.date || '').slice(0, 10) === dateStr)

  const totalCasePayments = payments.reduce((acc, p) => acc + Number(p.amount || p.paidAmount || 0), 0)
  const totalConsultancy = consultancy.reduce((acc, c) => acc + Number(c.amount || 0), 0)
  const grandTotal = totalCasePayments + totalConsultancy

  // Unified collection rows
  const collectionRows = [
    ...payments.map((p) => ({
      id: p.id,
      type: 'Case Payment',
      category: 'Litigation Fee',
      refId: p.caseId,
      tcc: p.tcc || '—',
      idNumber: p.idNumber || '—',
      clientName: p.clientName,
      amount: Number(p.amount || 0),
      mode: p.mode || 'Cash',
      remarks: p.remarks || 'Court case appearance fee',
      time: p.createdAt ? p.createdAt.split('T')[1]?.substring(0, 5) : '10:00',
    })),
    ...consultancy.map((c) => ({
      id: c.id,
      type: 'Consultancy Fee',
      category: 'Legal Advice',
      refId: c.receiptNo || 'Consultancy',
      tcc: '—',
      idNumber: '—',
      clientName: c.clientName,
      amount: Number(c.amount || 0),
      mode: c.paymentMode || 'Cash',
      remarks: c.remarks || 'Chamber legal consultation',
      time: c.createdAt ? c.createdAt.split('T')[1]?.substring(0, 5) : '11:00',
    })),
  ]

  return {
    date: dateStr,
    rows: collectionRows,
    totalCasePayments,
    totalConsultancy,
    grandTotal,
    count: collectionRows.length,
  }
}

// -------------------------------------------------------------
// MODULE 7: EXPENSE HEAD MASTER & EXPENSES APIS
// -------------------------------------------------------------
export function getExpenseHeads() {
  return readStorage(EXPENSE_HEADS_KEY, SEED_EXPENSE_HEADS)
}

export function getExpenseHeadById(id) {
  const heads = getExpenseHeads()
  return heads.find((h) => String(h.id).toLowerCase() === String(id).toLowerCase()) || null
}

export function saveExpenseHead(headData) {
  const heads = getExpenseHeads()
  let maxNum = 100
  heads.forEach((h) => {
    const match = String(h.id).match(/\d+/)
    if (match) {
      const num = parseInt(match[0], 10)
      if (num > maxNum) maxNum = num
    }
  })
  const newId = `EH-${maxNum + 1}`

  const newHead = {
    ...headData,
    id: newId,
    createdAt: localDate(),
  }

  const updated = [newHead, ...heads]
  writeStorage(EXPENSE_HEADS_KEY, updated)
  syncCreate('expenseHead', newId, EXPENSE_HEADS_KEY, async () => api.createExpenseHead(headData))
  return newHead
}

export function updateExpenseHead(id, headData) {
  const heads = getExpenseHeads()
  const idx = heads.findIndex((h) => String(h.id).toLowerCase() === String(id).toLowerCase())
  if (idx === -1) throw new Error(`Expense Head ${id} not found`)

  const previous = heads[idx]
  heads[idx] = { ...heads[idx], ...headData, id: previous.id }
  writeStorage(EXPENSE_HEADS_KEY, heads)
  syncUpdate('expenseHead', id, EXPENSE_HEADS_KEY, previous, (realId) => api.updateExpenseHead(realId, headData))
  return heads[idx]
}

export function deleteExpenseHead(id) {
  const expenses = getExpenses()
  const isUsed = expenses.some((e) => String(e.headId).toLowerCase() === String(id).toLowerCase())
  if (isUsed) {
    throw new Error('Cannot delete this Expense Head because it is linked to existing expense transactions. Please reassign or delete the associated expenses first.')
  }

  const heads = getExpenseHeads()
  const index = heads.findIndex((h) => isRecord('expenseHead', h, id))
  const removed = heads[index]
  writeStorage(EXPENSE_HEADS_KEY, heads.filter((h) => !isRecord('expenseHead', h, id)))
  syncDelete('expenseHead', id, EXPENSE_HEADS_KEY, removed, index, (realId) => api.deleteExpenseHead(realId))
  return true
}

export function getExpenses() {
  return readStorage(EXPENSES_KEY, SEED_EXPENSES)
}

async function withHeadId(expenseData) {
  return {
    ...expenseData,
    ...(expenseData.headId && { headId: await linkedId('expenseHead', expenseData.headId) }),
  }
}

export function saveExpense(expenseData) {
  const expenses = getExpenses()
  let maxNum = 4000
  expenses.forEach((e) => {
    const match = String(e.id).match(/\d+/)
    if (match) {
      const num = parseInt(match[0], 10)
      if (num > maxNum) maxNum = num
    }
  })
  const newId = `EX-${maxNum + 1}`

  const newExpense = {
    ...expenseData,
    id: newId,
    amount: Number(expenseData.amount || 0),
    expenseDate: expenseData.expenseDate || localDate(),
    createdAt: new Date().toISOString(),
  }

  const updated = [newExpense, ...expenses]
  writeStorage(EXPENSES_KEY, updated)
  syncCreate('expense', newId, EXPENSES_KEY, async () => api.createExpense(await withHeadId(expenseData)))
  return newExpense
}

export function updateExpense(id, expenseData) {
  const expenses = getExpenses()
  const idx = expenses.findIndex((e) => String(e.id).toLowerCase() === String(id).toLowerCase())
  if (idx === -1) throw new Error(`Expense ${id} not found`)

  const previous = expenses[idx]
  expenses[idx] = {
    ...expenses[idx],
    ...expenseData,
    id: previous.id,
    amount: Number(expenseData.amount || 0),
    updatedAt: new Date().toISOString(),
  }
  writeStorage(EXPENSES_KEY, expenses)
  syncUpdate('expense', id, EXPENSES_KEY, previous, async (realId) => api.updateExpense(realId, await withHeadId(expenseData)))
  return expenses[idx]
}

export function deleteExpense(id) {
  const expenses = getExpenses()
  const index = expenses.findIndex((e) => isRecord('expense', e, id))
  const removed = expenses[index]
  writeStorage(EXPENSES_KEY, expenses.filter((e) => !isRecord('expense', e, id)))
  syncDelete('expense', id, EXPENSES_KEY, removed, index, (realId) => api.deleteExpense(realId))
  return true
}

export function getExpenseHeadWiseSummary() {
  const heads = getExpenseHeads()
  const expenses = getExpenses()
  const totalsByHead = new Map()
  for (let i = 0; i < expenses.length; i++) {
    const e = expenses[i]
    const key = String(e.headId || '').toLowerCase()
    const prev = totalsByHead.get(key)
    const amt = Number(e.amount || 0)
    if (prev) {
      prev.count += 1
      prev.total += amt
    } else {
      totalsByHead.set(key, { count: 1, total: amt })
    }
  }
  return heads.map((h) => {
    const agg = totalsByHead.get(String(h.id || '').toLowerCase())
    return {
      ...h,
      count: agg ? agg.count : 0,
      total: agg ? agg.total : 0,
    }
  })
}

// -------------------------------------------------------------
// MODULE 8: CONSULTANCY FEES (NO CASE ID)
// -------------------------------------------------------------
export function getConsultancyFees() {
  return readStorage(CONSULTANCY_KEY, SEED_CONSULTANCY)
}

export function saveConsultancyFee(feeData) {
  const fees = getConsultancyFees()
  let maxNum = 5000
  fees.forEach((f) => {
    const match = String(f.id).match(/\d+/)
    if (match) {
      const num = parseInt(match[0], 10)
      if (num > maxNum) maxNum = num
    }
  })
  const newId = `CF-NEW-${maxNum + 1}` // temporary: must not look like a real CF- ID
  const receiptNo = `REC-CF-${maxNum + 1}`

  // IMPORTANT: NO CASE ID GENERATED
  const newEntry = {
    ...feeData,
    id: newId,
    receiptNo: feeData.receiptNo || receiptNo,
    amount: Number(feeData.amount || 0),
    consultationDate: feeData.consultationDate || localDate(),
    createdAt: new Date().toISOString(),
  }

  const updated = [newEntry, ...fees]
  writeStorage(CONSULTANCY_KEY, updated)

  // Sync to MySQL ClientMaster & Payment via Backend API
  syncCreate('consultancy', newId, CONSULTANCY_KEY, async () => api.createConsultancyFee({
    clientName: newEntry.clientName,
    phone: newEntry.phone,
    consultationDate: newEntry.consultationDate,
    amount: newEntry.amount,
    paymentMode: newEntry.paymentMode || 'Cash',
    remarks: newEntry.remarks || '',
  }), (record, res) => ({
    ...record,
    id: String(res.id),
    receiptNo: res.receiptNo || `REC-${res.id}`,
    dbId: res.dbId,
  })).then((realId) => realId && refreshPayments())

  return newEntry
}

export function updateConsultancyFee(id, feeData) {
  const fees = getConsultancyFees()
  const idx = fees.findIndex((f) => String(f.id).toLowerCase() === String(id).toLowerCase())
  if (idx === -1) throw new Error(`Consultancy entry ${id} not found`)

  const previous = fees[idx]
  fees[idx] = {
    ...fees[idx],
    ...feeData,
    id: previous.id,
    amount: Number(feeData.amount || 0),
    updatedAt: new Date().toISOString(),
  }
  writeStorage(CONSULTANCY_KEY, fees)

  // Sync update to MySQL
  const payload = {
    clientName: fees[idx].clientName,
    phone: fees[idx].phone,
    consultationDate: fees[idx].consultationDate,
    amount: fees[idx].amount,
    paymentMode: fees[idx].paymentMode,
    remarks: fees[idx].remarks,
  }
  syncUpdate('consultancy', id, CONSULTANCY_KEY, previous, (realId) => api.updateConsultancyFee(realId, payload))
    .then((ok) => ok && Promise.all([loadList(CONSULTANCY_KEY, api.getConsultancyFees), refreshPayments()]))

  return fees[idx]
}

export function deleteConsultancyFee(id) {
  const fees = getConsultancyFees()
  const index = fees.findIndex((f) => isRecord('consultancy', f, id))
  const removed = fees[index]
  writeStorage(CONSULTANCY_KEY, fees.filter((f) => !isRecord('consultancy', f, id)))
  syncDelete('consultancy', id, CONSULTANCY_KEY, removed, index, (realId) => api.deleteConsultancyFee(realId))
    .then((ok) => ok && Promise.all([loadList(CONSULTANCY_KEY, api.getConsultancyFees), refreshPayments()]))
  return true
}

// -------------------------------------------------------------
// MODULE 9: ID-WISE DOCUMENT UPLOAD SYSTEM (IndexedDB Backed)
// -------------------------------------------------------------
export function getDocuments(filterId = null) {
  const docs = readStorage(DOCUMENTS_META_KEY, SEED_DOCUMENTS_META)
  if (!filterId) return docs
  const f = String(filterId).toLowerCase()
  return docs.filter((d) =>
    String(d.associatedId || '').toLowerCase() === f ||
    String(d.idNumber || '').toLowerCase() === f
  )
}

export async function saveDocument(docData) {
  const docs = getDocuments()
  let maxNum = 6000
  docs.forEach((d) => {
    const match = String(d.id).match(/\d+/)
    if (match) {
      const num = parseInt(match[0], 10)
      if (num > maxNum) maxNum = num
    }
  })
  const newId = `DOC-NEW-${maxNum + 1}`

  const now = new Date()
  const dateStr = `${localDate(now)} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`

  const docRecord = {
    id: newId,
    entityType: docData.entityType || 'case',
    associatedId: docData.associatedId || '',
    idNumber: docData.idNumber || '',
    docName: docData.docName || 'Untitled_Document',
    docType: docData.docType || 'Court Document',
    fileSize: docData.fileSize || 0,
    fileType: docData.fileType || 'application/pdf',
    uploadDate: dateStr,
    remarks: docData.remarks || '',
    downloadUrl: docData.fileData || '#',
  }

  // Dual store: full data in IndexedDB, metadata in localStorage
  if (docData.fileData) {
    await idbSaveDocument({
      id: newId,
      ...docRecord,
      fileData: docData.fileData,
    })
  }

  const updated = [docRecord, ...docs]
  writeStorage(DOCUMENTS_META_KEY, updated)

  // Persist file and metadata to Backend API & MySQL audit log
  syncCreate('document', newId, DOCUMENTS_META_KEY, async () => api.uploadDocument({
    entityType: docRecord.entityType,
    associatedId: docRecord.associatedId,
    idNumber: docRecord.idNumber,
    docName: docRecord.docName,
    docType: docRecord.docType,
    fileSize: docRecord.fileSize,
    fileType: docRecord.fileType,
    fileData: docData.fileData || null,
    remarks: docRecord.remarks,
  }), (record, res) => ({
    ...record,
    id: String(res.id),
    downloadUrl: res.downloadUrl || record.downloadUrl,
  })).then((realId) => {
    if (!realId) idbDeleteDocument(newId)
  })

  return docRecord
}

export async function getDocumentById(id) {
  // Try IndexedDB first for full binary file
  const fullDoc = await idbGetDocument(id)
  if (fullDoc) return fullDoc

  const docs = getDocuments()
  const localDoc = docs.find((d) => String(d.id).toLowerCase() === String(id).toLowerCase())
  if (localDoc && localDoc.fileData) return localDoc

  // Fetch full file from backend API if not in client storage
  try {
    const apiDoc = await api.getDocumentById(id)
    if (apiDoc) return apiDoc
  } catch (e) {}

  return localDoc || null
}

export async function deleteDocument(id) {
  const docs = getDocuments()
  const index = docs.findIndex((d) => isRecord('document', d, id))
  const removed = docs[index]
  writeStorage(DOCUMENTS_META_KEY, docs.filter((d) => !isRecord('document', d, id)))
  // The browser copy of the file is removed only after the server delete succeeds
  syncDelete('document', id, DOCUMENTS_META_KEY, removed, index, (realId) => api.deleteDocument(realId)).then((ok) => {
    if (ok) idbDeleteDocument(id)
  })
  return true
}

// -------------------------------------------------------------
// MODULE 10 & 12: NEXT DATE REMINDERS & HEARING CAUSE LIST
// -------------------------------------------------------------
export function getReminders() {
  return readStorage(REMINDERS_KEY, SEED_REMINDERS)
}

export function saveReminder(reminderData) {
  const reminders = getReminders()
  let maxNum = 7000
  reminders.forEach((r) => {
    const match = String(r.id).match(/\d+/)
    if (match) {
      const num = parseInt(match[0], 10)
      if (num > maxNum) maxNum = num
    }
  })
  const newId = `REM-${maxNum + 1}`

  const isOutsiderFlag = Boolean(reminderData.isOutsider)
  const newReminder = {
    ...reminderData,
    id: newId,
    caseId: isOutsiderFlag ? '' : (reminderData.caseId || ''),
    clientId: isOutsiderFlag ? '' : (reminderData.clientId || ''),
    isOutsider: isOutsiderFlag,
    status: reminderData.status || 'Pending',
    createdAt: new Date().toISOString(),
  }

  const updated = [newReminder, ...reminders]
  writeStorage(REMINDERS_KEY, updated)
  syncCreate('reminder', newId, REMINDERS_KEY, async () => api.createReminder({
    ...reminderData,
    caseId: isOutsiderFlag ? '' : await linkedId('case', reminderData.caseId),
    isOutsider: isOutsiderFlag,
    nextDate: reminderData.date || reminderData.nextDate,
    for: reminderData.reasons || reminderData.for,
  }), (record, res) => ({
    ...record,
    id: String(res.id),
    isOutsider: Boolean(res.isOutsider ?? isOutsiderFlag),
  })).then((realId) => {
    if (!realId) return
    const list = readList(REMINDERS_KEY)
    const first = list.findIndex((r) => String(r.id) === realId)
    writeStorage(REMINDERS_KEY, list.filter((r, i) => i === first || String(r.id) !== realId))
  })
  return newReminder
}

export function updateReminder(id, reminderData) {
  const reminders = getReminders()
  const idx = reminders.findIndex((r) => String(r.id).toLowerCase() === String(id).toLowerCase())
  if (idx === -1) throw new Error(`Reminder ${id} not found`)

  const previous = reminders[idx]
  reminders[idx] = { ...previous, ...reminderData, id: previous.id, updatedAt: new Date().toISOString() }
  writeStorage(REMINDERS_KEY, reminders)
  syncUpdate('reminder', id, REMINDERS_KEY, previous, (realId) => api.updateReminder(realId, {
    ...reminderData,
    nextDate: reminderData.date || reminderData.nextDate,
    for: reminderData.reasons || reminderData.for,
  }))
  return reminders[idx]
}

export function deleteReminder(id) {
  const reminders = getReminders()
  const index = reminders.findIndex((r) => isRecord('reminder', r, id))
  const removed = reminders[index]
  writeStorage(REMINDERS_KEY, reminders.filter((r) => !isRecord('reminder', r, id)))
  syncDelete('reminder', id, REMINDERS_KEY, removed, index, (realId) => api.deleteReminder(realId))
  return true
}

export function markReminderSent(id) {
  return updateReminder(id, {
    status: 'Sent',
    sentAt: new Date().toISOString(),
  })
}

// -------------------------------------------------------------
// MODULE 13: EXTRA BRIEF FOR COURT TO OTHER ADVOCATE (EVIDENCE)
// -------------------------------------------------------------
export function getExtraBriefs() {
  return readStorage(EXTRA_BRIEFS_KEY, SEED_EXTRA_BRIEFS)
}

export function saveExtraBrief(briefData) {
  const briefs = getExtraBriefs()
  let maxNum = 8000
  briefs.forEach((b) => {
    const match = String(b.id).match(/\d+/)
    if (match) {
      const num = parseInt(match[0], 10)
      if (num > maxNum) maxNum = num
    }
  })
  const newId = `EB-NEW-${maxNum + 1}`

  const newBrief = {
    ...briefData,
    id: newId,
    hasIdNumber: !!briefData.hasIdNumber,
    idNumber: briefData.hasIdNumber ? String(briefData.idNumber || '').trim() : '',
    createdAt: new Date().toISOString(),
  }

  const updated = [newBrief, ...briefs]
  writeStorage(EXTRA_BRIEFS_KEY, updated)

  // Persist to Backend API & MySQL clientinformation
  syncCreate('extraBrief', newId, EXTRA_BRIEFS_KEY, async () => api.createExtraBrief(newBrief))

  return newBrief
}

export function updateExtraBrief(id, briefData) {
  const briefs = getExtraBriefs()
  const idx = briefs.findIndex((b) => String(b.id).toLowerCase() === String(id).toLowerCase())
  if (idx === -1) throw new Error(`Extra Brief ${id} not found`)

  const previous = briefs[idx]
  briefs[idx] = {
    ...briefs[idx],
    ...briefData,
    id: previous.id,
    hasIdNumber: !!briefData.hasIdNumber,
    idNumber: briefData.hasIdNumber ? String(briefData.idNumber || '').trim() : '',
    updatedAt: new Date().toISOString(),
  }
  writeStorage(EXTRA_BRIEFS_KEY, briefs)

  const payload = briefs[idx]
  syncUpdate('extraBrief', id, EXTRA_BRIEFS_KEY, previous, (realId) => api.updateExtraBrief(realId, payload))

  return briefs[idx]
}

export function deleteExtraBrief(id) {
  const briefs = getExtraBriefs()
  const index = briefs.findIndex((b) => isRecord('extraBrief', b, id))
  const removed = briefs[index]
  writeStorage(EXTRA_BRIEFS_KEY, briefs.filter((b) => !isRecord('extraBrief', b, id)))
  syncDelete('extraBrief', id, EXTRA_BRIEFS_KEY, removed, index, (realId) => api.deleteExtraBrief(realId))
  return true
}

// -------------------------------------------------------------
// WAITING LIST APIS
// -------------------------------------------------------------
export function getWaitingList() {
  const list = readStorage(WAITING_LIST_KEY, SEED_WAITING_LIST)
  if (!Array.isArray(list)) return []
  return [...list].sort((a, b) => {
    const na = parseInt(String(a.id || '').replace(/\D/g, ''), 10) || 0
    const nb = parseInt(String(b.id || '').replace(/\D/g, ''), 10) || 0
    return na - nb
  })
}

export function saveWaitingListEntry(entryData, onSyncError) {
  const list = getWaitingList()
  let maxNum = 9000
  list.forEach((w) => {
    const match = String(w.id).match(/\d+/)
    if (match) {
      const num = parseInt(match[0], 10)
      if (num > maxNum) maxNum = num
    }
  })
  const newId = `WL-${maxNum + 1}`

  const feeVal = Number(entryData.consultancyFee ?? entryData.fee ?? 0) || 0
  const staffVal = String(entryData.staffName ?? entryData.registeredBy ?? '').trim()
  const newEntry = {
    consultancyType: entryData.consultancyType || 'Conference',
    ...entryData,
    consultancyFee: feeVal,
    fee: feeVal,
    staffName: staffVal,
    registeredBy: staffVal,
    id: newId,
    status: entryData.status || 'Waiting',
    date: entryData.date || localDate(),
    createdAt: new Date().toISOString(),
  }

  const updated = [...list, newEntry]
  writeStorage(WAITING_LIST_KEY, updated)
  syncCreate('waiting', newId, WAITING_LIST_KEY, async () => {
    try {
      return await api.createWaitingListEntry({ ...entryData, consultancyFee: feeVal, staffName: staffVal })
    } catch (err) {
      if (err.status === 409 && typeof onSyncError === 'function') onSyncError(err.message)
      throw err
    }
  })
  return newEntry
}

export function updateWaitingListEntry(id, entryData) {
  const list = getWaitingList()
  const idx = list.findIndex((w) => String(w.id).toLowerCase() === String(id).toLowerCase())
  if (idx === -1) throw new Error(`Waiting list item ${id} not found`)

  const feePatch = (entryData.consultancyFee !== undefined || entryData.fee !== undefined)
    ? {
        consultancyFee: Number(entryData.consultancyFee ?? entryData.fee ?? 0) || 0,
        fee: Number(entryData.consultancyFee ?? entryData.fee ?? 0) || 0,
      }
    : {}
  const staffPatch = (entryData.staffName !== undefined || entryData.registeredBy !== undefined)
    ? {
        staffName: String(entryData.staffName ?? entryData.registeredBy ?? '').trim(),
        registeredBy: String(entryData.staffName ?? entryData.registeredBy ?? '').trim(),
      }
    : {}
  const previous = list[idx]
  list[idx] = { ...previous, ...entryData, ...feePatch, ...staffPatch, id: previous.id, updatedAt: new Date().toISOString() }
  writeStorage(WAITING_LIST_KEY, list)
  syncUpdate('waiting', id, WAITING_LIST_KEY, previous, (realId) => api.updateWaitingListEntry(realId, { ...entryData, ...feePatch, ...staffPatch }))
  return list[idx]
}

export function toggleWaitingListPriority(id) {
  const list = getWaitingList()
  const idx = list.findIndex((w) => String(w.id).toLowerCase() === String(id).toLowerCase())
  if (idx === -1) throw new Error(`Waiting list item ${id} not found`)
  const current = list[idx].consultancyType === 'Emergency' ? 'Emergency' : 'Conference'
  const nextType = current === 'Emergency' ? 'Conference' : 'Emergency'
  const previous = list[idx]
  const { status } = previous
  list[idx] = { ...previous, consultancyType: nextType, updatedAt: new Date().toISOString() }
  writeStorage(WAITING_LIST_KEY, list)
  syncUpdate('waiting', id, WAITING_LIST_KEY, previous, (realId) => api.updateWaitingListEntry(realId, {
    status,
    consultancyType: nextType,
  }))
  return list[idx]
}

export function deleteWaitingListEntry(id) {
  const list = getWaitingList()
  const index = list.findIndex((w) => isRecord('waiting', w, id))
  const removed = list[index]
  writeStorage(WAITING_LIST_KEY, list.filter((w) => !isRecord('waiting', w, id)))
  syncDelete('waiting', id, WAITING_LIST_KEY, removed, index, (realId) => api.deleteWaitingListEntry(realId))
  return true
}

// -------------------------------------------------------------
// TV DIGITAL SIGNAGE ANNOUNCEMENTS & CUSTOMER NOTICES
// -------------------------------------------------------------
export const SEED_ANNOUNCEMENTS = []

export function getAnnouncements() {
  return readStorage(ANNOUNCEMENTS_KEY, SEED_ANNOUNCEMENTS)
}

export function saveAnnouncement(noticeData) {
  const list = getAnnouncements()
  const newNotice = {
    ...noticeData,
    id: noticeData.id || `ANN-${Date.now()}`,
    createdAt: new Date().toISOString(),
  }
  const updated = [newNotice, ...list]
  writeStorage(ANNOUNCEMENTS_KEY, updated)
  syncCreate('announcement', newNotice.id, ANNOUNCEMENTS_KEY, async () => api.createAnnouncement(noticeData))
  return newNotice
}

export function deleteAnnouncement(id) {
  const list = getAnnouncements()
  const index = list.findIndex((a) => isRecord('announcement', a, id))
  const removed = list[index]
  writeStorage(ANNOUNCEMENTS_KEY, list.filter((a) => !isRecord('announcement', a, id)))
  syncDelete('announcement', id, ANNOUNCEMENTS_KEY, removed, index, (realId) => api.deleteAnnouncement(realId))
  return true
}

export function resetAnnouncements() {
  const existing = getAnnouncements()
  existing.forEach((a) => {
    if (a && a.id) {
      api.deleteAnnouncement(a.id).catch((e) => console.warn('MySQL resetAnnouncements delete sync:', e.message))
    }
  })
  writeStorage(ANNOUNCEMENTS_KEY, SEED_ANNOUNCEMENTS)
  SEED_ANNOUNCEMENTS.forEach((notice) => {
    api.createAnnouncement(notice).catch((e) => console.warn('MySQL resetAnnouncements seed sync:', e.message))
  })
  return SEED_ANNOUNCEMENTS
}

// -------------------------------------------------------------
// COMPREHENSIVE PRACTICE OVERVIEW & STATS
// -------------------------------------------------------------
export function getPracticeOverviewStats() {
  if (memoryStore.overview) {
    return memoryStore.overview
  }
  try {
    const cached = localStorage.getItem('legalcase_practice_overview')
    if (cached) {
      const parsed = JSON.parse(cached)
      if (parsed && typeof parsed.totalClients === 'number') {
        return parsed
      }
    }
  } catch (e) {}

  const clients = getClients()
  const cases = getCases()
  const bills = getBills()
  const payments = getPayments()
  const expenses = getExpenses()
  const consultancy = getConsultancyFees()

  const totalClients = clients.length
  const totalCases = cases.length

  // Real sums of current records from MySQL database (Zero fake/hardcoded numbers)
  const totalBilling = bills.length > 0
    ? bills.reduce((sum, b) => sum + Number(b.totalAmount || b.amount || 0), 0)
    : cases.reduce((sum, c) => sum + Number(c.totalFees || 0), 0)
  const totalPayment = payments.reduce((sum, p) => sum + Number(p.amount || p.paidAmount || 0), 0)
  const totalExpense = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0)
  const totalConsultancy = consultancy.reduce((sum, c) => sum + Number(c.amount || 0), 0)

  return {
    totalClients,
    totalCases,
    totalBilling,
    totalPayment,
    totalExpense,
    totalConsultancy,
  }
}

// -------------------------------------------------------------
// DATABASE BACKUP & RESTORE UTILITIES
// -------------------------------------------------------------
export function exportDatabaseAsJSON() {
  const payload = {
    version: '2.0',
    exportDate: new Date().toISOString(),
    clients: getClients(),
    cases: getCases(),
    bills: getBills(),
    payments: getPayments(),
    appearances: getAppearances(),
    expenseHeads: getExpenseHeads(),
    expenses: getExpenses(),
    consultancyFees: getConsultancyFees(),
    documents: getDocuments(),
    reminders: getReminders(),
    extraBriefs: getExtraBriefs(),
    waitingList: getWaitingList(),
  }
  return JSON.stringify(payload, null, 2)
}

export function importDatabaseFromJSON(jsonString) {
  try {
    const data = JSON.parse(jsonString)
    if (Array.isArray(data.clients)) writeStorage(CLIENTS_KEY, data.clients)
    if (Array.isArray(data.cases)) writeStorage(CASES_KEY, data.cases)
    if (Array.isArray(data.bills)) writeStorage(BILLS_KEY, data.bills)
    if (Array.isArray(data.payments)) writeStorage(PAYMENTS_KEY, data.payments)
    if (Array.isArray(data.appearances)) writeStorage(APPEARANCES_KEY, data.appearances)
    if (Array.isArray(data.expenseHeads)) writeStorage(EXPENSE_HEADS_KEY, data.expenseHeads)
    if (Array.isArray(data.expenses)) writeStorage(EXPENSES_KEY, data.expenses)
    if (Array.isArray(data.consultancyFees)) writeStorage(CONSULTANCY_KEY, data.consultancyFees)
    if (Array.isArray(data.documents)) writeStorage(DOCUMENTS_META_KEY, data.documents)
    if (Array.isArray(data.reminders)) writeStorage(REMINDERS_KEY, data.reminders)
    if (Array.isArray(data.extraBriefs)) writeStorage(EXTRA_BRIEFS_KEY, data.extraBriefs)
    if (Array.isArray(data.waitingList)) writeStorage(WAITING_LIST_KEY, data.waitingList)
    dispatchStorageEvent()
    return true
  } catch (err) {
    console.error('Failed to import database:', err)
    throw new Error('Invalid JSON backup file format.')
  }
}


// =====================================================================
// LIVE BACKEND SYNCHRONIZATION
// Synchronizes frontend memory cache with MySQL legalcase_db
// =====================================================================
let isSyncing = false
let session = 0 // goes up on logout, so a download still running cannot bring data back

// Browser settings that hold no client data and are kept on logout
const KEEP_ON_LOGOUT = [
  'legalcase_sidebar_expanded', 'legalcase_tv_display_lang', 'legalcase_tv_audio_enabled',
  'legalcase_tv_langs', 'legalcase_office_profile', 'legalcase_read_notifications_v1',
]

export async function clearClientData() {
  session += 1
  isSyncing = false
  Object.keys(memoryStore).forEach((key) => delete memoryStore[key])
  pendingIds.clear()
  realIds.clear()
  caseSaves.clear()
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(STORAGE_PREFIX) && !KEEP_ON_LOGOUT.includes(key))
      .forEach((key) => localStorage.removeItem(key))
  } catch {
    /* storage not available */
  }
  // Copies of uploaded files kept in the browser
  const db = await openDB()
  if (db) db.transaction(IDB_DOCS_STORE, 'readwrite').objectStore(IDB_DOCS_STORE).clear()
}

// After a new login, download everything again
export function syncAfterLogin() {
  isSyncing = false
  return initStorageSync()
}

// /sync sends only the latest 300 of these so the app opens quickly. Reports add up
// totals, so the complete list is fetched afterwards when there may be more.
const SYNC_LIMIT = 300

async function loadFullList(key, syncRows, fetchAll, sort) {
  if ((syncRows || []).length < SYNC_LIMIT) return
  await loadList(key, fetchAll, sort)
}

async function loadList(key, fetchAll, sort) {
  // Try again if something was saved or deleted while the list was downloading
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const writesBefore = writeCounts[key]
    const startedIn = session
    const rows = await fetchAll()
    if (!Array.isArray(rows) || startedIn !== session) return
    if (writeCounts[key] !== writesBefore) continue
    memoryStore[key] = sort ? rows.sort(sort) : rows
    dispatchStorageEvent()
    return
  }
}

function hasAuthToken() {
  try {
    return Boolean(JSON.parse(sessionStorage.getItem('legalcase_user'))?.token)
  } catch {
    return false
  }
}

export async function initStorageSync() {
  if (typeof window === 'undefined' || isSyncing || !hasAuthToken()) return
  isSyncing = true
  const startedIn = session

  // 1. Instantly fetch live overview metrics from MySQL legalcase_db
  try {
    const overviewRes = await api.getOverview()
    if (startedIn === session && overviewRes && overviewRes.success && overviewRes.data) {
      memoryStore.overview = overviewRes.data
      try {
        localStorage.setItem('legalcase_practice_overview', JSON.stringify(overviewRes.data))
      } catch (e) {}
      dispatchStorageEvent()
    }
  } catch (err) {
    console.warn('Backend overview fetch error:', err)
  }

  // 4. Fetch fresh snapshot from MySQL database legalcase_db
  try {
    const res = await api.getSync()
    if (startedIn === session && res && res.success && res.data) {
      // Retain full dataset in memoryStore so all UI modules have access to all records
      memoryStore[CLIENTS_KEY] = res.data.clients || []
      memoryStore[CASES_KEY] = res.data.cases || []
      memoryStore[REMINDERS_KEY] = res.data.reminders || []
      memoryStore[BILLS_KEY] = res.data.bills || []
      memoryStore[PAYMENTS_KEY] = res.data.payments || []
      memoryStore[EXPENSE_HEADS_KEY] = res.data.expenseHeads || []
      memoryStore[EXPENSES_KEY] = res.data.expenses || []
      memoryStore[WAITING_LIST_KEY] = res.data.waitingList || []
      memoryStore[ANNOUNCEMENTS_KEY] = res.data.announcements || []
      memoryStore[CONSULTANCY_KEY] = res.data.consultancyFees || []
      memoryStore[EXTRA_BRIEFS_KEY] = res.data.extraBriefs || []
      memoryStore[DOCUMENTS_META_KEY] = res.data.documents || []

      // Safely write to localStorage with quota protection
      const safeWrite = (k, v) => {
        try {
          localStorage.setItem(k, JSON.stringify(v))
        } catch (e) {
          // If 5MB quota is exceeded, data remains safe in memoryStore
        }
      }

      safeWrite(CLIENTS_KEY, (res.data.clients || []).slice(0, 200))
      safeWrite(CASES_KEY, (res.data.cases || []).slice(0, 200))
      safeWrite(EXPENSE_HEADS_KEY, res.data.expenseHeads || [])
      safeWrite(WAITING_LIST_KEY, res.data.waitingList || [])
      safeWrite(ANNOUNCEMENTS_KEY, res.data.announcements || [])
      safeWrite(CONSULTANCY_KEY, res.data.consultancyFees || [])
      safeWrite(EXTRA_BRIEFS_KEY, res.data.extraBriefs || [])
      safeWrite(DOCUMENTS_META_KEY, res.data.documents || [])
      safeWrite(REMINDERS_KEY, (res.data.reminders || []).slice(0, 100))
      safeWrite(BILLS_KEY, (res.data.bills || []).slice(0, 100))
      safeWrite(PAYMENTS_KEY, (res.data.payments || []).slice(0, 100))
      safeWrite(EXPENSES_KEY, (res.data.expenses || []).slice(0, 100))

      dispatchStorageEvent()

      await Promise.all([
        loadFullList(BILLS_KEY, res.data.bills, api.getBills),
        loadFullList(PAYMENTS_KEY, res.data.payments, api.getPayments),
        loadFullList(EXPENSES_KEY, res.data.expenses, api.getExpenses),
        loadFullList(REMINDERS_KEY, res.data.reminders, api.getReminders, (a, b) => Number(b.id) - Number(a.id)),
      ])
    }
  } catch (err) {
    console.warn('Backend MySQL initial sync error:', err)
  } finally {
    isSyncing = false
  }
}

// Auto-trigger on initial browser load only when an authenticated session exists
if (typeof window !== 'undefined' && hasAuthToken()) {
  initStorageSync()
}
