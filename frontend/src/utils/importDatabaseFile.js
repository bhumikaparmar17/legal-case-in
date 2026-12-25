import { localDate } from './localDate.js'
import {
  saveClient,
  saveBulkCases,
  saveAppearance,
  saveBill,
  savePayment,
  saveConsultancyFee,
  saveExpenseHead,
  saveExpense,
  saveWaitingListEntry,
  saveAnnouncement,
} from '../services/storageService.js'

function normalizeKey(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

function toStr(val) {
  if (val === null || val === undefined) return ''
  return String(val).trim()
}

function toNum(val, fallback = 0) {
  if (val === null || val === undefined || val === '') return fallback
  const cleaned = String(val).replace(/[₹,\s]/g, '')
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : fallback
}

function toIsoDate(val, fallbackToday = false) {
  const today = localDate()
  if (val === null || val === undefined || val === '') return fallbackToday ? today : ''
  if (typeof val === 'number' && val > 20000 && val < 80000) {
    // Excel serial date (days since 1899-12-30)
    const utcDays = Math.floor(val - 25569)
    const d = new Date(utcDays * 86400 * 1000)
    if (!Number.isNaN(d.getTime())) return d.toISOString().split('T')[0]
  }
  const s = String(val).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
  if (dmy) {
    const [, dd, mm, yyyy] = dmy
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`
  }
  const parsed = new Date(s)
  if (!Number.isNaN(parsed.getTime())) return localDate(parsed)
  return fallbackToday ? today : s
}

function pickField(rowMap, aliases) {
  for (const alias of aliases) {
    const key = normalizeKey(alias)
    if (key in rowMap && rowMap[key] !== '' && rowMap[key] !== undefined && rowMap[key] !== null) {
      return rowMap[key]
    }
  }
  return ''
}

function parseOtherPhones(raw) {
  const str = toStr(raw)
  if (!str) return []
  return str
    .split(',')
    .map((part) => {
      const trimmed = part.trim()
      if (!trimmed) return null
      const colonIdx = trimmed.indexOf(':')
      if (colonIdx > 0) {
        return {
          name: trimmed.slice(0, colonIdx).trim(),
          phone: trimmed.slice(colonIdx + 1).trim(),
        }
      }
      return { name: '', phone: trimmed }
    })
    .filter(Boolean)
}

export const IMPORT_CONFIGS = {
  clients: {
    title: 'Import Clients (Client Master)',
    preferredSheets: ['Client Master', 'Clients', 'clientmaster'],
    sampleHeaders: [
      'Client Name', 'Relation (S/O)', 'Address', 'Phone No',
      'Other Phones', 'Reference Name', 'Reference Phone', 'Consultancy Fees', 'Registration Date',
    ],
    sampleRow: [
      'Ramesh Kumar', 'S/O Suresh Kumar', 'Contai, Purba Medinipur', '9876543210',
      'Brother: 9876543211', 'Adv. Anupam Maity', '9123456789', 500, '2026-12-07',
    ],
    previewColumns: [
      { key: 'name', label: 'Client Name' },
      { key: 'relation', label: 'Relation' },
      { key: 'phone', label: 'Phone No' },
      { key: 'address', label: 'Address' },
      { key: 'fees', label: 'Fees' },
    ],
    mapRow: (rowMap) => {
      const name = toStr(pickField(rowMap, ['Client Name', 'ClientName', 'Name', 'Party Name']))
      const phone = toStr(pickField(rowMap, ['Phone No', 'PhoneNo', 'Phone', 'Mobile', 'Mobile Number', 'Contact']))
      if (!name) return null
      const otherPhonesRaw = pickField(rowMap, ['Other Phones', 'OtherPhones', 'Extra Phone', 'ExtraPhone'])
      const otherPhones = parseOtherPhones(otherPhonesRaw)
      const otherRefsRaw = pickField(rowMap, ['Other References', 'OtherReferences'])
      const otherReferences = parseOtherPhones(otherRefsRaw)
      const refName = toStr(pickField(rowMap, ['Reference Name', 'ReferenceName', 'RefName', 'Reference']))
      const refPhone = toStr(pickField(rowMap, ['Reference Phone', 'ReferencePhone', 'RefPhNo', 'Ref Phone']))
      if (otherReferences.length === 0 && (refName || refPhone)) {
        otherReferences.push({ name: refName, phone: refPhone })
      }
      return {
        name,
        relation: toStr(pickField(rowMap, ['Relation (S/O)', 'Relation', 'So', 'S/O', 'W/O', 'Father Name'])),
        address: toStr(pickField(rowMap, ['Address', 'Residential Address', 'Addr'])),
        phone,
        extraPhone: otherPhones[0]?.phone || '',
        otherPhones,
        referenceName: refName || otherReferences[0]?.name || '',
        referencePhone: refPhone || otherReferences[0]?.phone || '',
        otherReferences,
        fees: toNum(pickField(rowMap, ['Consultancy Fees', 'ConFees', 'Fees', 'Fee']), 0),
        date: toIsoDate(pickField(rowMap, ['Registration Date', 'ClientDate', 'Date', 'Reg Date']), true),
      }
    },
    saveAll: (items) => {
      items.forEach((item) => saveClient(item))
      return items.length
    },
  },

  cases: {
    title: 'Import Cases (Case Master)',
    preferredSheets: ['Case Master', 'Cases', 'casemaster'],
    sampleHeaders: [
      'Case No', 'Client ID', 'Client Name', 'Court Name', 'V/S Name',
      'Under Section', 'For', 'PS Case No', 'Start Date', 'Rack No', 'Room No', 'PP Name', 'L/C Name', 'Ad. Adv. Name', 'Case Details',
    ],
    sampleRow: [
      'GR-104/2026', 'CL-3271', 'Ramesh Kumar', 'ACJM Contai', 'State of West Bengal',
      '302/34 IPC', 'Bail Scrutiny', 'PS-22/2026', '2026-12-07', 'R-4', 'Room-2', 'PP Roy', 'LC Das', 'ANUPAM MAITY (ADVOCATE)', 'Bail hearing',
    ],
    previewColumns: [
      { key: 'caseNo', label: 'Case No' },
      { key: 'clientName', label: 'Client Name' },
      { key: 'courtName', label: 'Court' },
      { key: 'vsName', label: 'V/S Name' },
      { key: 'startDate', label: 'Start Date' },
    ],
    mapRow: (rowMap) => {
      const caseNo = toStr(pickField(rowMap, ['Case No', 'CaseNo', 'Case Number', 'CaseNumber', 'Case ID']))
      const clientName = toStr(pickField(rowMap, ['Client Name', 'ClientName', 'Name', 'Party Name']))
      if (!caseNo && !clientName) return null
      const purpose = toStr(pickField(rowMap, ['For', 'Purpose', 'Purpose / Stage', 'Stage'])) || 'Bail Scrutiny'
      const psCaseNo = toStr(pickField(rowMap, ['PS Case No', 'PSCaseNo', 'PS Case Number', 'PS']))
      const vsName = toStr(pickField(rowMap, ['V/S Name', 'VSName', 'Versus', 'Versus Party', 'VS']))
      const underSection = toStr(pickField(rowMap, ['Under Section', 'UnderSection', 'Section', 'US']))
      const lcName = toStr(pickField(rowMap, ['L/C Name', 'LCName', 'LC', 'Legal Counsel']))
      const adAdvName = toStr(pickField(rowMap, ['Ad. Adv. Name', 'AdAdvName', 'Advocate Name', 'Appearing Advocate'])) || 'ANUPAM MAITY (ADVOCATE)'
      const details = toStr(pickField(rowMap, ['Case Details', 'CaseDetails', 'Notes', 'Remarks']))
      return {
        clientId: toStr(pickField(rowMap, ['Client ID', 'ClientId'])),
        clientName,
        caseNo: caseNo || 'NEW CASE',
        caseNumber: caseNo || 'NEW CASE',
        psCaseNo,
        psCaseNumber: psCaseNo,
        courtName: toStr(pickField(rowMap, ['Court Name', 'CourtName', 'Court'])),
        startDate: toIsoDate(pickField(rowMap, ['Start Date', 'StartDate', 'Filing Date', 'Date']), true),
        ppName: toStr(pickField(rowMap, ['PP Name', 'PPName', 'Public Prosecutor', 'PP'])),
        psCaseDate: toIsoDate(pickField(rowMap, ['PS Case Date', 'PSCaseDate']), false),
        rackNo: toStr(pickField(rowMap, ['Rack No', 'RackNo', 'Rack'])),
        roomNo: toStr(pickField(rowMap, ['Room No', 'RoomNo', 'Room'])),
        underSection,
        us: underSection,
        for: purpose,
        caseFor: purpose,
        purpose,
        lcName,
        lc: lcName,
        vsName,
        versusName: vsName,
        adAdvName,
        advocateName: adAdvName,
        caseDetails: details,
        notes: details,
      }
    },
    saveAll: (items) => {
      saveBulkCases(items)
      return items.length
    },
  },

  appearances: {
    title: 'Import Appearance Dates',
    preferredSheets: ['Appearance Dates', 'Case Next', 'casenext', 'Reminders'],
    sampleHeaders: [
      'Case ID', 'Case No', 'Client Name', 'Phone No', 'Next Date', 'For / Purpose', 'Court Name', 'PP Name', 'Notes / Other Ac',
    ],
    sampleRow: [
      'CS-2001', 'GR-104/2026', 'Ramesh Kumar', '9876543210', '2026-12-15', 'Evidence', 'ACJM Contai', 'PP Roy', 'Bring original documents',
    ],
    previewColumns: [
      { key: 'caseNo', label: 'Case No' },
      { key: 'clientName', label: 'Client Name' },
      { key: 'nextDate', label: 'Next Date' },
      { key: 'for', label: 'Purpose' },
      { key: 'courtName', label: 'Court' },
    ],
    mapRow: (rowMap) => {
      const caseNo = toStr(pickField(rowMap, ['Case No', 'CaseNo', 'Case Number']))
      const clientName = toStr(pickField(rowMap, ['Client Name', 'ClientName', 'Party Name']))
      const nextDate = toIsoDate(pickField(rowMap, ['Next Date', 'NextDate', 'Hearing Date', 'Date']), false)
      if (!caseNo && !clientName && !nextDate) return null
      const purpose = toStr(pickField(rowMap, ['For / Purpose', 'For', 'Purpose', 'Stage', 'Reasons'])) || 'Hearing'
      const notes = toStr(pickField(rowMap, ['Notes / Other Ac', 'OtherAc', 'Notes', 'Remarks']))
      const outsiderRaw = toStr(pickField(rowMap, ['Outsider', 'IsOutsider', 'Is Outsider'])).toLowerCase()
      const isOutsider = outsiderRaw === 'yes' || outsiderRaw === 'true' || outsiderRaw === '1'
      return {
        caseId: isOutsider ? '' : toStr(pickField(rowMap, ['Case ID', 'CaseId'])),
        caseNo,
        caseNumber: caseNo,
        clientName,
        phone: toStr(pickField(rowMap, ['Phone No', 'PhoneNo', 'Phone', 'Mobile'])),
        nextDate: nextDate || localDate(),
        hearingDate: nextDate || localDate(),
        for: purpose,
        stage: purpose,
        courtName: toStr(pickField(rowMap, ['Court Name', 'CourtName', 'Court'])),
        ppName: toStr(pickField(rowMap, ['PP Name', 'PPName', 'PP'])),
        otherAc: notes,
        notes,
        isOutsider,
        status: toStr(pickField(rowMap, ['Status'])) || 'Scheduled',
      }
    },
    saveAll: (items) => {
      items.forEach((item) => saveAppearance(item))
      return items.length
    },
  },

  bills: {
    title: 'Import Bills',
    preferredSheets: ['Bills', 'Billing'],
    sampleHeaders: ['Bill No', 'Client ID', 'Client Name', 'Billing Date', 'Amount', 'Details'],
    sampleRow: ['BILL-101', 'CL-3271', 'Ramesh Kumar', '2026-12-07', 5000, 'Drafting & Filing Fee'],
    previewColumns: [
      { key: 'billNumber', label: 'Bill No' },
      { key: 'clientName', label: 'Client Name' },
      { key: 'date', label: 'Billing Date' },
      { key: 'amount', label: 'Amount' },
      { key: 'details', label: 'Details' },
    ],
    mapRow: (rowMap) => {
      const clientName = toStr(pickField(rowMap, ['Client Name', 'ClientName', 'Name']))
      const amount = toNum(pickField(rowMap, ['Amount', 'Bill Amount', 'Total']), 0)
      if (!clientName && amount <= 0) return null
      const billNo = toStr(pickField(rowMap, ['Bill No', 'BillNo', 'Bill Number', 'BillNumber']))
      const date = toIsoDate(pickField(rowMap, ['Billing Date', 'BillingDate', 'Date', 'Bill Date']), true)
      return {
        billNumber: billNo,
        billNo,
        clientId: toStr(pickField(rowMap, ['Client ID', 'ClientId'])),
        clientName,
        date,
        billingDate: date,
        amount,
        details: toStr(pickField(rowMap, ['Details', 'Remarks', 'Description', 'Particulars'])),
      }
    },
    saveAll: (items) => {
      items.forEach((item) => saveBill(item))
      return items.length
    },
  },

  payments: {
    title: 'Import Payments',
    preferredSheets: ['Payments', 'Receipts'],
    sampleHeaders: ['Receipt No', 'Client ID', 'Client Name', 'Payment Date', 'Amount', 'Payment Mode', 'Details / Remarks'],
    sampleRow: ['REC-101', 'CL-3271', 'Ramesh Kumar', '2026-12-07', 3000, 'Cash', 'Part payment received'],
    previewColumns: [
      { key: 'receiptNumber', label: 'Receipt No' },
      { key: 'clientName', label: 'Client Name' },
      { key: 'date', label: 'Date' },
      { key: 'amount', label: 'Amount' },
      { key: 'paymentMode', label: 'Mode' },
    ],
    mapRow: (rowMap) => {
      const clientName = toStr(pickField(rowMap, ['Client Name', 'ClientName', 'Name']))
      const amount = toNum(pickField(rowMap, ['Amount', 'Paid Amount', 'PaidAmount']), 0)
      if (!clientName && amount <= 0) return null
      const receiptNo = toStr(pickField(rowMap, ['Receipt No', 'ReceiptNo', 'Receipt Number']))
      const date = toIsoDate(pickField(rowMap, ['Payment Date', 'PaymentDate', 'Date']), true)
      const details = toStr(pickField(rowMap, ['Details / Remarks', 'Details', 'Remarks', 'Notes']))
      return {
        receiptNumber: receiptNo,
        receiptNo,
        clientId: toStr(pickField(rowMap, ['Client ID', 'ClientId'])),
        clientName,
        date,
        paymentDate: date,
        amount,
        paidAmount: amount,
        paymentMode: toStr(pickField(rowMap, ['Payment Mode', 'PaymentMode', 'Mode'])) || 'Cash',
        details,
        remarks: details,
      }
    },
    saveAll: (items) => {
      items.forEach((item) => savePayment(item, false))
      return items.length
    },
  },

  consultancyFees: {
    title: 'Import Consultancy Fees',
    preferredSheets: ['Consultancy Fees', 'ConsultancyFees'],
    sampleHeaders: ['Receipt No', 'Client Name', 'Phone No', 'Consultation Date', 'Amount', 'Payment Mode', 'Remarks'],
    sampleRow: ['CF-101', 'Ramesh Kumar', '9876543210', '2026-12-07', 1000, 'Cash', 'Initial legal consultation'],
    previewColumns: [
      { key: 'receiptNo', label: 'Receipt No' },
      { key: 'clientName', label: 'Client Name' },
      { key: 'phone', label: 'Phone No' },
      { key: 'date', label: 'Date' },
      { key: 'amount', label: 'Amount' },
    ],
    mapRow: (rowMap) => {
      const clientName = toStr(pickField(rowMap, ['Client Name', 'ClientName', 'Name']))
      const amount = toNum(pickField(rowMap, ['Amount', 'Fee', 'Fees']), 0)
      if (!clientName && amount <= 0) return null
      const date = toIsoDate(pickField(rowMap, ['Consultation Date', 'ConsultationDate', 'Date']), true)
      return {
        receiptNo: toStr(pickField(rowMap, ['Receipt No', 'ReceiptNo', 'Receipt Number'])),
        clientName,
        phone: toStr(pickField(rowMap, ['Phone No', 'PhoneNo', 'Phone', 'Mobile'])),
        date,
        consultationDate: date,
        amount,
        paymentMode: toStr(pickField(rowMap, ['Payment Mode', 'PaymentMode', 'Mode'])) || 'Cash',
        remarks: toStr(pickField(rowMap, ['Remarks', 'Details', 'Notes'])),
      }
    },
    saveAll: (items) => {
      items.forEach((item) => saveConsultancyFee(item))
      return items.length
    },
  },

  expenseHeads: {
    title: 'Import Expense Heads',
    preferredSheets: ['Expense Heads', 'ExpenseHeads'],
    sampleHeaders: ['Expense Head'],
    sampleRow: ['Court Stamp & Printing'],
    previewColumns: [
      { key: 'name', label: 'Expense Head' },
    ],
    mapRow: (rowMap) => {
      const name = toStr(pickField(rowMap, ['Expense Head', 'ExpenseHead', 'Head Name', 'HeadName', 'Name']))
      if (!name) return null
      return { name, expenseHead: name }
    },
    saveAll: (items) => {
      items.forEach((item) => saveExpenseHead(item))
      return items.length
    },
  },

  expenses: {
    title: 'Import Expenses',
    preferredSheets: ['Expenses'],
    sampleHeaders: ['Head ID', 'Head Name', 'Paid To', 'Expense Date', 'Amount', 'Details / Remarks'],
    sampleRow: ['EH-101', 'Office Stationery', 'ABC Store', '2026-12-07', 450, 'A4 Paper & Files'],
    previewColumns: [
      { key: 'headName', label: 'Head Name' },
      { key: 'paidTo', label: 'Paid To' },
      { key: 'date', label: 'Date' },
      { key: 'amount', label: 'Amount' },
      { key: 'details', label: 'Details' },
    ],
    mapRow: (rowMap) => {
      const headName = toStr(pickField(rowMap, ['Head Name', 'HeadName', 'Expense Head', 'Category']))
      const paidTo = toStr(pickField(rowMap, ['Paid To', 'PaidTo', 'Payee', 'Vendor']))
      const amount = toNum(pickField(rowMap, ['Amount', 'Expense Amount']), 0)
      if (!headName && !paidTo && amount <= 0) return null
      const date = toIsoDate(pickField(rowMap, ['Expense Date', 'ExpenseDate', 'Date']), true)
      const details = toStr(pickField(rowMap, ['Details / Remarks', 'Details', 'Remarks', 'Notes']))
      return {
        headId: toStr(pickField(rowMap, ['Head ID', 'HeadId', 'Expense ID'])),
        headName: headName || 'General Expense',
        paidTo,
        date,
        expenseDate: date,
        amount,
        details,
        remarks: details,
      }
    },
    saveAll: (items) => {
      items.forEach((item) => saveExpense(item))
      return items.length
    },
  },

  waitingList: {
    title: 'Import Waiting List',
    preferredSheets: ['Waiting List', 'WaitingList'],
    sampleHeaders: ['Client Name', 'Phone No', 'Address / Purpose', 'Queue Date', 'Time Slot', 'Consultancy Type', 'Consultancy Fee', 'Registered By', 'Status'],
    sampleRow: ['Ramesh Kumar', '9876543210', 'Bail Consultation', '2026-12-07', '11:30 AM', 'Conference', '500', 'Assistant', 'Waiting'],
    previewColumns: [
      { key: 'clientName', label: 'Client Name' },
      { key: 'phone', label: 'Phone No' },
      { key: 'date', label: 'Queue Date' },
      { key: 'consultancyFee', label: 'Fee (₹)' },
      { key: 'staffName', label: 'Registered By' },
      { key: 'status', label: 'Status' },
    ],
    mapRow: (rowMap) => {
      const clientName = toStr(pickField(rowMap, ['Client Name', 'ClientName', 'Name']))
      if (!clientName) return null
      const date = toIsoDate(pickField(rowMap, ['Queue Date', 'QueueDate', 'Date']), true)
      const fee = toNum(pickField(rowMap, ['Consultancy Fee', 'ConsultancyFee', 'Fee', 'Amount']), 0)
      const staffName = toStr(pickField(rowMap, ['Registered By', 'RegisteredBy', 'Register By', 'Staff Name', 'StaffName']))
      return {
        clientName,
        name: clientName,
        phone: toStr(pickField(rowMap, ['Phone No', 'PhoneNo', 'Phone', 'Mobile'])),
        address: toStr(pickField(rowMap, ['Address / Purpose', 'Address', 'Purpose'])),
        date,
        queueDate: date,
        timeSlot: toStr(pickField(rowMap, ['Time Slot', 'TimeSlot', 'Time'])),
        consultancyType: toStr(pickField(rowMap, ['Consultancy Type', 'ConsultancyType', 'Type'])) || 'Conference',
        consultancyFee: fee,
        fee,
        staffName,
        registeredBy: staffName,
        status: toStr(pickField(rowMap, ['Status'])) || 'Waiting',
      }
    },
    saveAll: (items) => {
      items.forEach((item) => saveWaitingListEntry(item))
      return items.length
    },
  },

  announcements: {
    title: 'Import TV Announcements',
    preferredSheets: ['TV Announcements', 'Announcements'],
    sampleHeaders: ['Headline', 'Message', 'Category', 'Priority', 'Notice Date', 'Active'],
    sampleRow: ['Chamber Closed Tomorrow', 'Chamber will remain closed on Sunday.', 'Chamber Advisory', 'Normal', '2026-12-07', 'Yes'],
    previewColumns: [
      { key: 'headline', label: 'Headline' },
      { key: 'text', label: 'Message' },
      { key: 'tag', label: 'Category' },
      { key: 'priority', label: 'Priority' },
      { key: 'date', label: 'Date' },
    ],
    mapRow: (rowMap) => {
      const headline = toStr(pickField(rowMap, ['Headline', 'Title', 'Subject']))
      const text = toStr(pickField(rowMap, ['Message', 'Text', 'Notice', 'Description']))
      if (!headline && !text) return null
      const activeRaw = toStr(pickField(rowMap, ['Active', 'IsActive'])).toLowerCase()
      const isActive = activeRaw === 'no' || activeRaw === 'false' || activeRaw === '0' ? false : true
      const date = toIsoDate(pickField(rowMap, ['Notice Date', 'NoticeDate', 'Date']), true)
      return {
        headline: headline || text.slice(0, 60),
        text: text || headline,
        tag: toStr(pickField(rowMap, ['Category', 'Tag'])) || 'Chamber Advisory',
        priority: toStr(pickField(rowMap, ['Priority'])) || 'Normal',
        date,
        noticeDate: date,
        isActive,
      }
    },
    saveAll: (items) => {
      items.forEach((item) => saveAnnouncement(item))
      return items.length
    },
  },
}

// The Excel library is large, so it is downloaded only when a file is read or written
const loadXlsx = async () => (await import('xlsx-js-style')).default

export async function parseImportFile(file, entityKey) {
  const config = IMPORT_CONFIGS[entityKey]
  if (!config) throw new Error(`Unsupported import module: ${entityKey}`)

  const buffer = await file.arrayBuffer()
  const XLSX = await loadXlsx()
  const workbook = XLSX.read(buffer, { type: 'array' })
  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error('No sheets found in uploaded file.')
  }

  // Pick matching sheet if multi-sheet workbook (e.g., Complete Data Backup), else first sheet
  const preferredLower = (config.preferredSheets || []).map((s) => normalizeKey(s))
  let targetSheetName = workbook.SheetNames.find((name) => preferredLower.includes(normalizeKey(name)))
  if (!targetSheetName) {
    targetSheetName = workbook.SheetNames[0]
  }

  const sheet = workbook.Sheets[targetSheetName]
  const rawObjects = XLSX.utils.sheet_to_json(sheet, { defval: '' })
  if (!rawObjects || rawObjects.length === 0) {
    throw new Error(`No data rows found in sheet "${targetSheetName}".`)
  }

  const detectedColumns = Object.keys(rawObjects[0] || {})
  const validRows = []
  let skippedCount = 0

  for (const rawRow of rawObjects) {
    const rowMap = {}
    for (const [k, v] of Object.entries(rawRow)) {
      const nk = normalizeKey(k)
      if (nk) rowMap[nk] = v
    }
    const mapped = config.mapRow(rowMap)
    if (mapped) {
      validRows.push(mapped)
    } else {
      skippedCount += 1
    }
  }

  return {
    sheetName: targetSheetName,
    detectedColumns,
    validRows,
    skippedCount,
    totalRows: rawObjects.length,
  }
}

export async function downloadImportTemplate(entityKey) {
  const config = IMPORT_CONFIGS[entityKey]
  if (!config) return
  const XLSX = await loadXlsx()
  const ws = XLSX.utils.aoa_to_sheet([config.sampleHeaders, config.sampleRow])
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Template')
  XLSX.writeFile(wb, `${entityKey}_import_template.xlsx`)
}
