import * as XLSXModule from 'xlsx-js-style'
import { api } from '../services/api.js'
import {
  getClients, getCases, getReminders, getBills, getPayments,
  getConsultancyFees, getExpenseHeads, getExpenses, getWaitingList, getAnnouncements,
  getExtraBriefs, getDocuments
} from '../services/storageService.js'

const XLSX = XLSXModule?.utils ? XLSXModule : (XLSXModule?.default || XLSXModule)

const TABLE_BORDER = {
  top: { style: 'thin', color: { rgb: '94A3B8' } },
  bottom: { style: 'thin', color: { rgb: '94A3B8' } },
  left: { style: 'thin', color: { rgb: '94A3B8' } },
  right: { style: 'thin', color: { rgb: '94A3B8' } },
}

const HEADER_STYLE = {
  font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '000000' } },
  fill: { patternType: 'solid', fgColor: { rgb: 'F1F5F9' } },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: false },
  border: TABLE_BORDER,
}

const PRIMARY_ID_STYLE = {
  font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '1D4ED8' } },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: false },
  border: TABLE_BORDER,
}

const DATA_CELL_STYLE = {
  font: { name: 'Calibri', sz: 11, color: { rgb: '1E293B' } },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: false },
  border: TABLE_BORDER,
}

/**
 * Creates a styled worksheet matching Client Master format:
 * light grey bold headings, subtle borders, blue bold ID column, center-aligned single-line rows.
 */
function createStyledWorksheet(rows, headers) {
  const worksheet = XLSX.utils.json_to_sheet(rows, { header: headers })
  const colWidths = headers.map((h) => Math.max(12, h.length + 4))

  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const rowObj = rows[rIdx]
    for (let cIdx = 0; cIdx < headers.length; cIdx++) {
      const key = headers[cIdx]
      const rawVal = rowObj[key] !== undefined && rowObj[key] !== null
        ? String(rowObj[key]).replace(/\r?\n/g, ' ')
        : ''
      colWidths[cIdx] = Math.min(28, Math.max(colWidths[cIdx], rawVal.length + 2))

      const cellAddr = XLSX.utils.encode_cell({ r: rIdx + 1, c: cIdx })
      if (!worksheet[cellAddr]) {
        worksheet[cellAddr] = { t: 's', v: rawVal }
      } else if (worksheet[cellAddr].t !== 'n') {
        worksheet[cellAddr].v = rawVal
      }
      worksheet[cellAddr].s = cIdx === 0 ? PRIMARY_ID_STYLE : DATA_CELL_STYLE
    }
  }

  for (let cIdx = 0; cIdx < headers.length; cIdx++) {
    const headerAddr = XLSX.utils.encode_cell({ r: 0, c: cIdx })
    if (worksheet[headerAddr]) {
      worksheet[headerAddr].s = HEADER_STYLE
    }
  }

  worksheet['!cols'] = colWidths.map((wch) => ({ wch }))
  worksheet['!rows'] = [{ hpt: 22 }, ...rows.map(() => ({ hpt: 19 }))]
  return worksheet
}

function downloadSingleSheet(rows, headers, sheetName, filePrefix) {
  const worksheet = createStyledWorksheet(rows, headers)
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName)
  const todayStr = new Date().toISOString().split('T')[0]
  XLSX.writeFile(workbook, `${filePrefix}_${todayStr}.xlsx`)
  return { count: rows.length }
}

async function prepareClientMasterSheet() {
  let clients = await api.getClients().catch(() => null)
  if (!Array.isArray(clients)) clients = getClients()

  const headers = [
    'Client ID', 'Client Name', 'Relation (S/O)', 'Address', 'Phone No',
    'Other Phones', 'Reference Name', 'Reference Phone', 'Other References',
    'Consultancy Fees', 'Registration Date',
  ]
  const rows = (clients || []).map((c) => {
    const otherPhones = Array.isArray(c.otherPhones) && c.otherPhones.length > 0
      ? c.otherPhones.map((p) => (p.name ? `${p.name}: ${p.phone}` : p.phone)).filter(Boolean).join(', ')
      : (c.extraPhone || '')
    const otherRefs = Array.isArray(c.otherReferences) && c.otherReferences.length > 0
      ? c.otherReferences.map((r) => (r.name ? `${r.name}: ${r.phone || ''}`.trim() : r.phone)).filter(Boolean).join(', ')
      : ''

    return {
      'Client ID': c.id || '',
      'Client Name': c.name || '',
      'Relation (S/O)': c.relation || '',
      'Address': c.address || '',
      'Phone No': c.phone || '',
      'Other Phones': otherPhones,
      'Reference Name': c.referenceName || '',
      'Reference Phone': c.referencePhone || '',
      'Other References': otherRefs,
      'Consultancy Fees': Number(c.fees || 0),
      'Registration Date': c.date || '',
    }
  })

  return { sheetName: 'Client Master', filePrefix: 'Client_Master', headers, rows }
}

async function prepareCaseMasterSheet() {
  let cases = await api.getCases().catch(() => null)
  if (!Array.isArray(cases)) cases = getCases()

  const headers = [
    'Case ID', 'Client ID', 'Client Name', 'Case No', 'PS Case No', 'Court Name',
    'Start Date', 'PP Name', 'PS Case Date', 'Rack No', 'Room No',
    'Under Section', 'For', 'L/C Name', 'V/S Name', 'Ad. Adv. Name', 'Case Details',
  ]
  const rows = (cases || []).map((cs) => ({
    'Case ID': cs.id || '',
    'Client ID': cs.clientId || '',
    'Client Name': cs.clientName || '',
    'Case No': cs.caseNo || cs.caseNumber || '',
    'PS Case No': cs.psCaseNo || cs.psCaseNumber || '',
    'Court Name': cs.courtName || '',
    'Start Date': cs.startDate || '',
    'PP Name': cs.ppName || '',
    'PS Case Date': cs.psCaseDate || '',
    'Rack No': cs.rackNo || '',
    'Room No': cs.roomNo || '',
    'Under Section': cs.underSection || cs.us || '',
    'For': cs.caseFor || cs.purpose || '',
    'L/C Name': cs.lcName || cs.lc || '',
    'V/S Name': cs.versusName || cs.vsName || '',
    'Ad. Adv. Name': cs.adAdvName || '',
    'Case Details': cs.caseDetails || cs.notes || '',
  }))

  return { sheetName: 'Case Master', filePrefix: 'Case_Master', headers, rows }
}

async function prepareAppearanceDatesSheet() {
  let reminders = await api.getReminders().catch(() => null)
  if (!Array.isArray(reminders)) reminders = getReminders()

  const headers = [
    'Schedule ID', 'Case ID', 'Case No', 'Client Name', 'Phone No',
    'Next Date', 'For / Purpose', 'Court Name', 'PP Name', 'Notes / Other Ac', 'Outsider', 'Status',
  ]
  const rows = (reminders || []).map((r) => ({
    'Schedule ID': r.id || '',
    'Case ID': r.caseId || '',
    'Case No': r.caseNo || r.caseNumber || '',
    'Client Name': r.clientName || '',
    'Phone No': r.phone || '',
    'Next Date': r.nextDate || r.hearingDate || r.date || '',
    'For / Purpose': r.for || r.stage || r.reasons || '',
    'Court Name': r.courtName || '',
    'PP Name': r.ppName || '',
    'Notes / Other Ac': r.otherAc || r.notes || '',
    'Outsider': r.isOutsider ? 'Yes' : 'No',
    'Status': r.status || 'Active',
  }))

  return { sheetName: 'Appearance Dates', filePrefix: 'Appearance_Dates', headers, rows }
}

async function prepareBillsSheet() {
  let bills = await api.getBills().catch(() => null)
  if (!Array.isArray(bills)) bills = getBills()

  const headers = [
    'Bill ID', 'Bill No', 'Client ID', 'Client Name', 'Billing Date', 'Amount', 'Details',
  ]
  const rows = (bills || []).map((b) => ({
    'Bill ID': b.id || '',
    'Bill No': b.billNumber || b.billNo || '',
    'Client ID': b.clientId || '',
    'Client Name': b.clientName || '',
    'Billing Date': b.billingDate || b.billDate || b.date || '',
    'Amount': Number(b.amount || b.totalAmount || b.totalBillAmount || b.contractAmount || 0),
    'Details': b.details || b.particulars || b.description || '',
  }))

  return { sheetName: 'Bills', filePrefix: 'Bills', headers, rows }
}

async function preparePaymentsSheet() {
  let payments = await api.getPayments().catch(() => null)
  if (!Array.isArray(payments)) payments = getPayments()

  const headers = [
    'Payment ID', 'Receipt No', 'Client ID', 'Client Name', 'Payment Date',
    'Amount', 'Payment Mode', 'Details / Remarks',
  ]
  const rows = (payments || []).map((p) => ({
    'Payment ID': p.id || '',
    'Receipt No': p.receiptNo || p.receiptNumber || '',
    'Client ID': p.clientId || '',
    'Client Name': p.clientName || '',
    'Payment Date': p.paymentDate || p.date || '',
    'Amount': Number(p.amount || p.paidAmount || 0),
    'Payment Mode': p.paymentMode || '',
    'Details / Remarks': p.details || p.remarks || '',
  }))

  return { sheetName: 'Payments', filePrefix: 'Payments', headers, rows }
}

async function prepareConsultancyFeesSheet() {
  let fees = await api.getConsultancyFees().catch(() => null)
  if (!Array.isArray(fees)) fees = getConsultancyFees()

  const headers = [
    'Fee ID', 'Receipt No', 'Client Name', 'Phone No', 'Consultation Date',
    'Status', 'Amount', 'Payment Mode', 'Remarks',
  ]
  const rows = (fees || []).map((f) => ({
    'Fee ID': f.id || '',
    'Receipt No': f.receiptNo || '',
    'Client Name': f.clientName || '',
    'Phone No': f.phone || '',
    'Consultation Date': f.consultationDate || f.date || '',
    'Status': f.status || (Number(f.amount || 0) > 0 ? 'Paid' : 'Pending'),
    'Amount': Number(f.amount || 0),
    'Payment Mode': f.paymentMode || '',
    'Remarks': f.remarks || '',
  }))

  return { sheetName: 'Consultancy Fees', filePrefix: 'Consultancy_Fees', headers, rows }
}

async function prepareExpenseHeadsSheet() {
  let heads = await api.getExpenseHeads().catch(() => null)
  if (!Array.isArray(heads)) heads = getExpenseHeads()

  const headers = ['Head ID', 'Expense Head']
  const rows = (heads || []).map((h) => ({
    'Head ID': h.id || '',
    'Expense Head': h.name || h.expenseHead || '',
  }))

  return { sheetName: 'Expense Heads', filePrefix: 'Expense_Heads', headers, rows }
}

async function prepareExpensesSheet() {
  let expenses = await api.getExpenses().catch(() => null)
  if (!Array.isArray(expenses)) expenses = getExpenses()

  const headers = [
    'Expense ID', 'Head ID', 'Head Name', 'Paid To', 'Expense Date',
    'Amount', 'Details / Remarks',
  ]
  const rows = (expenses || []).map((ex) => ({
    'Expense ID': ex.id || '',
    'Head ID': ex.headId || ex.expenseId || '',
    'Head Name': ex.headName || '',
    'Paid To': ex.paidTo || '',
    'Expense Date': ex.expenseDate || ex.date || '',
    'Amount': Number(ex.amount || 0),
    'Details / Remarks': ex.details || ex.remarks || '',
  }))

  return { sheetName: 'Expenses', filePrefix: 'Expenses', headers, rows }
}

async function prepareWaitingListSheet() {
  let list = await api.getWaitingList().catch(() => null)
  if (!Array.isArray(list)) list = getWaitingList()

  const headers = [
    'Queue ID', 'Client Name', 'Phone No', 'Address / Purpose', 'Queue Date',
    'Time Slot', 'Consultancy Type', 'Consultancy Fee', 'Registered By', 'Status',
  ]
  const rows = (list || []).map((w) => ({
    'Queue ID': w.id || '',
    'Client Name': w.clientName || w.name || '',
    'Phone No': w.phone || w.phoneNo || w.mobile || '',
    'Address / Purpose': w.address || w.purpose || '',
    'Queue Date': w.date || w.queueDate || '',
    'Time Slot': w.timeSlot || '',
    'Consultancy Type': w.consultancyType || 'Conference',
    'Consultancy Fee': Number(w.consultancyFee ?? w.fee ?? 0) || 0,
    'Registered By': w.staffName || w.registeredBy || '',
    'Status': w.status || 'Waiting',
  }))

  return { sheetName: 'Waiting List', filePrefix: 'Waiting_List', headers, rows }
}

async function prepareAnnouncementsSheet() {
  let notices = await api.getAnnouncements().catch(() => null)
  if (!Array.isArray(notices)) notices = getAnnouncements()

  const headers = [
    'Notice ID', 'Headline', 'Message', 'Category', 'Priority', 'Notice Date', 'Active',
  ]
  const rows = (notices || []).map((a) => ({
    'Notice ID': a.id || '',
    'Headline': a.headline || '',
    'Message': a.text || a.message || '',
    'Category': a.tag || a.category || 'Chamber Advisory',
    'Priority': a.priority || 'Normal',
    'Notice Date': a.date || a.noticeDate || '',
    'Active': a.isActive === false ? 'No' : 'Yes',
  }))

  return { sheetName: 'TV Announcements', filePrefix: 'TV_Announcements', headers, rows }
}

async function prepareExtraBriefsSheet() {
  let briefs = await api.getExtraBriefs().catch(() => null)
  if (!Array.isArray(briefs)) briefs = getExtraBriefs()

  const headers = [
    'Brief ID', 'ID Number', 'Client Name', 'Advocate / Law Clerk',
    'Court Name', 'Case Number', 'Brief Date', 'Evidence Details', 'Remarks',
  ]
  const rows = (briefs || []).map((b) => ({
    'Brief ID': b.id || '',
    'ID Number': b.idNumber || '',
    'Client Name': b.clientName || '',
    'Advocate / Law Clerk': b.advocateLawClerk || '',
    'Court Name': b.courtName || '',
    'Case Number': b.caseNumber || '',
    'Brief Date': b.date || '',
    'Evidence Details': b.evidenceDetails || '',
    'Remarks': b.remarks || '',
  }))

  return { sheetName: 'Extra Briefs', filePrefix: 'Extra_Briefs', headers, rows }
}

async function prepareDocumentsSheet() {
  let docs = await api.getDocuments().catch(() => null)
  if (!Array.isArray(docs)) docs = getDocuments()

  const headers = [
    'Document ID', 'Associated ID', 'ID Type', 'Client Name', 'Title',
    'Category', 'File Name', 'Upload Date', 'Notes',
  ]
  const rows = (docs || []).map((d) => ({
    'Document ID': d.id || '',
    'Associated ID': d.associatedId || d.idNumber || '',
    'ID Type': d.idType || '',
    'Client Name': d.clientName || '',
    'Title': d.title || d.documentTitle || '',
    'Category': d.category || '',
    'File Name': d.fileName || '',
    'Upload Date': d.uploadDate || d.date || '',
    'Notes': d.notes || d.remarks || '',
  }))

  return { sheetName: 'Documents', filePrefix: 'Documents', headers, rows }
}

export async function downloadClientMasterExcel() {
  const { rows, headers, sheetName, filePrefix } = await prepareClientMasterSheet()
  return downloadSingleSheet(rows, headers, sheetName, filePrefix)
}

export async function downloadCaseMasterExcel() {
  const { rows, headers, sheetName, filePrefix } = await prepareCaseMasterSheet()
  return downloadSingleSheet(rows, headers, sheetName, filePrefix)
}

export async function downloadAppearanceDatesExcel() {
  const { rows, headers, sheetName, filePrefix } = await prepareAppearanceDatesSheet()
  return downloadSingleSheet(rows, headers, sheetName, filePrefix)
}

export async function downloadBillsExcel() {
  const { rows, headers, sheetName, filePrefix } = await prepareBillsSheet()
  return downloadSingleSheet(rows, headers, sheetName, filePrefix)
}

export async function downloadPaymentsExcel() {
  const { rows, headers, sheetName, filePrefix } = await preparePaymentsSheet()
  return downloadSingleSheet(rows, headers, sheetName, filePrefix)
}

export async function downloadConsultancyFeesExcel() {
  const { rows, headers, sheetName, filePrefix } = await prepareConsultancyFeesSheet()
  return downloadSingleSheet(rows, headers, sheetName, filePrefix)
}

export async function downloadExpenseHeadsExcel() {
  const { rows, headers, sheetName, filePrefix } = await prepareExpenseHeadsSheet()
  return downloadSingleSheet(rows, headers, sheetName, filePrefix)
}

export async function downloadExpensesExcel() {
  const { rows, headers, sheetName, filePrefix } = await prepareExpensesSheet()
  return downloadSingleSheet(rows, headers, sheetName, filePrefix)
}

export async function downloadWaitingListExcel() {
  const { rows, headers, sheetName, filePrefix } = await prepareWaitingListSheet()
  return downloadSingleSheet(rows, headers, sheetName, filePrefix)
}

export async function downloadAnnouncementsExcel() {
  const { rows, headers, sheetName, filePrefix } = await prepareAnnouncementsSheet()
  return downloadSingleSheet(rows, headers, sheetName, filePrefix)
}

export async function downloadExtraBriefsExcel() {
  const { rows, headers, sheetName, filePrefix } = await prepareExtraBriefsSheet()
  return downloadSingleSheet(rows, headers, sheetName, filePrefix)
}

export async function downloadDocumentsExcel() {
  const { rows, headers, sheetName, filePrefix } = await prepareDocumentsSheet()
  return downloadSingleSheet(rows, headers, sheetName, filePrefix)
}

/**
 * Complete Data Backup: fetches & builds all 12 tables sequentially one by one
 * into 12 separate named sheets inside a single .xlsx workbook.
 */
export async function downloadCompleteDatabaseExcel() {
  const preparers = [
    prepareClientMasterSheet,
    prepareCaseMasterSheet,
    prepareAppearanceDatesSheet,
    prepareBillsSheet,
    preparePaymentsSheet,
    prepareConsultancyFeesSheet,
    prepareExpensesSheet,
    prepareExpenseHeadsSheet,
    prepareWaitingListSheet,
    prepareAnnouncementsSheet,
    prepareExtraBriefsSheet,
    prepareDocumentsSheet,
  ]

  const workbook = XLSX.utils.book_new()
  let totalRows = 0

  for (const prepareFn of preparers) {
    const { sheetName, headers, rows } = await prepareFn()
    const worksheet = createStyledWorksheet(rows, headers)
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName)
    totalRows += rows.length
  }

  const todayStr = new Date().toISOString().split('T')[0]
  XLSX.writeFile(workbook, `LegalCase_Complete_Backup_${todayStr}.xlsx`)
  return { sheets: preparers.length, totalRows }
}
