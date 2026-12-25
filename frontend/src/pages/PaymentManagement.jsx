import { localDate } from '../utils/localDate.js'
import { useState, useEffect, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  CreditCard, Save, RefreshCw, Printer, Search, Calendar, ArrowLeft, CheckCircle2, AlertCircle, ChevronRight, IndianRupee, FileText, Trash2, Receipt, Eye, X, Upload
} from 'lucide-react'
import Pagination from '../components/Pagination.jsx'
import DataImportModal from '../components/DataImportModal.jsx'
import { OFFICE } from '../data/menu.js'
import {
  getCases, getClients, getPayments, savePayment, updatePayment, deletePayment,
  getBills, saveBill, updateBill, deleteBill, onStorageUpdate
} from '../services/storageService.js'
import { api } from '../services/api.js'
import './management.css'

export default function PaymentManagement({ initialTab = 'billing' }) {
  const navigate = useNavigate()
  const [cases, setCases] = useState(() => getCases())
  const [clients, setClients] = useState(() => getClients())
  const [payments, setPayments] = useState(() => getPayments())
  const [bills, setBills] = useState(() => getBills())
  const [showImportModal, setShowImportModal] = useState(false)

  // Tabs: 'billing' | 'payments' | 'date-wise'
  const [activeTab, setActiveTab] = useState(
    initialTab === 'entry' ? 'billing' : initialTab === 'date-wise' ? 'date-wise' : initialTab
  )

  const [toast, setToast] = useState(null)
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [billPage, setBillPage] = useState(1)
  const [billPageSize, setBillPageSize] = useState(50)
  const [paymentPage, setPaymentPage] = useState(1)
  const [paymentPageSize, setPaymentPageSize] = useState(50)

  // Modals
  const [showBillModal, setShowBillModal] = useState(false)
  const [selectedBillForPrint, setSelectedBillForPrint] = useState(null)
  const [showReceiptModal, setShowReceiptModal] = useState(false)
  const [selectedReceiptForPrint, setSelectedReceiptForPrint] = useState(null)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [itemToDelete, setItemToDelete] = useState(null) // { type: 'bill' | 'payment', id: string }

  // ----------------------------------------------------
  // BILLING FORM STATE
  // ----------------------------------------------------
  const getInitialBillForm = () => ({
    billNumber: `BILL-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`,
    billDate: localDate(),
    caseId: '',
    clientId: '',
    clientName: '',
    caseNumber: '',
    courtName: '',
    contractAmount: '',
    additionalCharges: '0',
    discount: '0',
    totalBillAmount: '',
    paidAmount: '0',
    dueAmount: '0',
    status: 'Due',
    description: 'Legal representation and court appearance fees',
    remarks: '',
  })

  // Pre-index payments for instant O(1) lookup per bill row
  const { paymentsByClient, paymentsByBill } = useMemo(() => {
    const byClient = new Map()
    const byBill = new Map()
    for (let i = 0; i < payments.length; i++) {
      const p = payments[i]
      const amt = Number(p.amount || 0)
      if (amt <= 0) continue
      const cId = String(p.clientId || '').replace(/\D/g, '')
      if (cId) byClient.set(cId, (byClient.get(cId) || 0) + amt)
      if (p.billId) {
        const bKey = String(p.billId)
        byBill.set(bKey, (byBill.get(bKey) || 0) + amt)
      }
    }
    return { paymentsByClient: byClient, paymentsByBill: byBill }
  }, [payments])

  // Helper to compute real-time Paid, Due, and Status for any bill in O(1) time
  const getBillFinancials = (b) => {
    const total = Number(b.totalBillAmount || b.totalAmount || b.amount || 0)
    const bBillId = String(b.id || '')
    const bBillNo = String(b.billNumber || '')
    const bClientId = String(b.clientId || '').replace(/\D/g, '')

    const paidFromBill = (bBillId ? paymentsByBill.get(bBillId) : 0) || (bBillNo ? paymentsByBill.get(bBillNo) : 0) || 0
    const paidFromClient = bClientId ? (paymentsByClient.get(bClientId) || 0) : 0
    const paid = Math.max(Number(b.paidAmount || 0), paidFromBill || paidFromClient)
    const writtenOff = Number(b.writtenOff || 0)
    const due = Math.max(0, total - paid - writtenOff)
    const status = total > 0 && paid + writtenOff >= total ? 'Paid' : paid > 0 ? 'Partial' : 'Due'
    return { total, paid, due, status }
  }

  const [billFormData, setBillFormData] = useState(getInitialBillForm)
  const [billSearchQuery, setBillSearchQuery] = useState('')
  const [billDropdownOpen, setBillDropdownOpen] = useState(false)
  const billDropdownRef = useRef(null)
  const [billErrors, setBillErrors] = useState({})
  const [selectedBillId, setSelectedBillId] = useState(null)
  const [selectedClientFilter, setSelectedClientFilter] = useState(null)

  // ----------------------------------------------------
  // PAYMENT FORM STATE
  // ----------------------------------------------------
  const getInitialPaymentForm = () => ({
    caseId: '',
    clientId: '',
    clientName: '',
    billId: '',
    contract: '', // Total Case Contract label
    totalBillAmount: '',
    alreadyPaid: '0',
    dueAmount: '',
    paymentDate: localDate(),
    amount: '',
    dueAfterPayment: '',
    mode: 'Cash',
    reference: '',
    remarks: '',
  })

  const [paymentFormData, setPaymentFormData] = useState(getInitialPaymentForm)
  const [paymentSearchQuery, setPaymentSearchQuery] = useState('')
  const [paymentDropdownOpen, setPaymentDropdownOpen] = useState(false)
  const paymentDropdownRef = useRef(null)
  const [paymentErrors, setPaymentErrors] = useState({})
  const [selectedPaymentId, setSelectedPaymentId] = useState(null)
  const [selectedPaymentClientFilter, setSelectedPaymentClientFilter] = useState(null)

  // Date-wise Tab Date
  const [selectedDate, setSelectedDate] = useState(() => localDate())

  useEffect(() => {
    // Only fetch from API if local storage cache is empty (avoids re-downloading 12MB+ on every tab switch)
    if (bills.length === 0) {
      api.getBills().then((data) => {
        if (Array.isArray(data)) setBills(data)
      }).catch(() => {})
    }

    if (payments.length === 0) {
      api.getPayments().then((data) => {
        if (Array.isArray(data)) setPayments(data)
      }).catch(() => {})
    }

    if (cases.length === 0) {
      api.getCases().then((data) => {
        if (Array.isArray(data)) setCases(data)
      }).catch(() => {})
    }

    if (clients.length === 0) {
      api.getClients().then((data) => {
        if (Array.isArray(data)) setClients(data)
      }).catch(() => {})
    }

    // Storage event listener for instant reactivity across components
    return onStorageUpdate(() => {
      setCases(getCases())
      setClients(getClients())
      setPayments(getPayments())
      setBills(getBills())
    })
  }, [])

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 3500)
      return () => clearTimeout(timer)
    }
  }, [toast])

  const showToast = (type, message) => {
    setToast({ type, message })
  }

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (billDropdownRef.current && !billDropdownRef.current.contains(e.target)) {
        setBillDropdownOpen(false)
      }
      if (paymentDropdownRef.current && !paymentDropdownRef.current.contains(e.target)) {
        setPaymentDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // ----------------------------------------------------
  // BILLING HANDLERS
  // ----------------------------------------------------
  // Filter cases/clients for Bill Registration (early exit at 10 results for zero lag)
  const billSearchResults = useMemo(() => {
    const q = billSearchQuery.trim().toLowerCase()

    const matchedCases = []
    for (let i = 0; i < cases.length && matchedCases.length < 6; i++) {
      const cs = cases[i]
      if (!q || (
        (cs.clientId && String(cs.clientId).toLowerCase().includes(q)) ||
        (cs.clientName && String(cs.clientName).toLowerCase().includes(q)) ||
        (cs.id && String(cs.id).toLowerCase().includes(q)) ||
        (cs.caseNumber && String(cs.caseNumber).toLowerCase().includes(q)) ||
        (cs.phone && String(cs.phone).includes(q))
      )) {
        matchedCases.push(cs)
      }
    }

    const matchedClients = []
    for (let i = 0; i < clients.length && matchedClients.length < 10; i++) {
      const c = clients[i]
      if (!q) {
        matchedClients.push(c)
      } else {
        const cId = String(c.clientId || c.id || '').toLowerCase()
        const cName = String(c.clientName || c.name || '').toLowerCase()
        const cPhone = String(c.phone || c.mobile || '')
        if (cId.includes(q) || cName.includes(q) || cPhone.includes(q)) {
          matchedClients.push(c)
        }
      }
    }

    // Map only the top 10 matched clients
    const clientOptions = matchedClients.map((c) => {
      const cId = String(c.clientId || c.id || '')
      const cName = c.clientName || c.name || ''
      const existingCase = cases.find((cs) =>
        (cs.clientId && String(cs.clientId).toLowerCase() === cId.toLowerCase()) ||
        (cs.clientName && String(cs.clientName).trim().toLowerCase() === cName.trim().toLowerCase())
      )

      return {
        id: existingCase ? existingCase.id : `client-${cId}`,
        dropdownKey: `client-${cId}`,
        caseId: existingCase ? existingCase.id : `CLIENT-${cId}`,
        clientId: cId,
        clientName: cName,
        caseNumber: existingCase ? existingCase.caseNumber : 'Direct Client (No Case Docket)',
        courtName: existingCase ? (existingCase.courtName || 'Court') : 'Chamber Consultation',
        contractAmount: Number(c.fees || existingCase?.contractAmount || existingCase?.tcc || 0),
        phone: c.phone || c.mobile || '',
        isDirectClient: !existingCase,
      }
    })

    const seenKeys = new Set()
    const combined = []

    // Priority 1: Add matched cases
    for (const cs of matchedCases) {
      const key = `case-${cs.id}`
      if (!seenKeys.has(key)) {
        seenKeys.add(key)
        combined.push({
          ...cs,
          dropdownKey: key,
          caseId: cs.id,
          clientId: cs.clientId || '',
          clientName: cs.clientName || '',
          caseNumber: cs.caseNumber || cs.caseNo || '',
          courtName: cs.courtName || '',
          contractAmount: Number(cs.contractAmount || cs.tcc || cs.totalFees || 0),
        })
      }
      if (combined.length >= 6 && q) break
    }

    // Priority 2: Add matched clients (including newly added clients with no court case docket yet)
    for (const cl of clientOptions) {
      const alreadyHasCase = combined.some(
        (item) => String(item.clientId).toLowerCase() === String(cl.clientId).toLowerCase()
      )
      if (!alreadyHasCase && !seenKeys.has(cl.dropdownKey)) {
        seenKeys.add(cl.dropdownKey)
        combined.push(cl)
      }
      if (combined.length >= 10) break
    }

    // If query exists and room left, allow direct billing entry even if case exists
    if (q && combined.length < 8) {
      for (const cl of clientOptions) {
        const directKey = `direct-${cl.clientId}`
        if (!seenKeys.has(directKey) && !seenKeys.has(cl.dropdownKey)) {
          seenKeys.add(directKey)
          combined.push({ ...cl, dropdownKey: directKey })
        }
        if (combined.length >= 8) break
      }
    }

    return combined.slice(0, 10)
  }, [cases, clients, billSearchQuery])

  const handleSelectCaseForBill = (cs) => {
    const contract = Number(cs.contractAmount || cs.tcc || cs.totalFees || cs.fees || 0)
    const addl = Number(billFormData.additionalCharges || 0)
    const disc = Number(billFormData.discount || 0)
    const total = Math.max(0, contract + addl - disc)

    const resolvedClientId = cs.clientId || ''
    const resolvedClientName = cs.clientName || cs.name || ''
    const resolvedCaseId = cs.caseId || (cs.isDirectClient ? `CLIENT-${resolvedClientId}` : cs.id)
    const resolvedCaseNo = cs.caseNumber || (cs.isDirectClient ? 'Direct Client (No Case Docket)' : '')
    const resolvedCourt = cs.courtName || (cs.isDirectClient ? 'Chamber Consultation' : '')

    setSelectedBillId(null)
    setSelectedClientFilter({
      clientId: resolvedClientId,
      clientName: resolvedClientName,
    })

    setBillFormData((prev) => ({
      ...prev,
      caseId: resolvedCaseId,
      clientId: resolvedClientId,
      clientName: resolvedClientName,
      caseNumber: resolvedCaseNo,
      courtName: resolvedCourt,
      contractAmount: String(contract),
      totalBillAmount: String(total),
      paidAmount: '0',
      dueAmount: String(total),
      status: 'Due',
    }))
    setBillSearchQuery(`${resolvedClientId} - ${resolvedClientName} (${resolvedCaseNo})`)
    setBillDropdownOpen(false)
    if (billErrors.caseId) setBillErrors((prev) => ({ ...prev, caseId: null }))
  }

  const handleSelectBillForEdit = (b) => {
    setSelectedBillId(b.id)
    setSelectedClientFilter({
      clientId: b.clientId || '',
      clientName: b.clientName || '',
    })
    const { total, paid, due, status } = getBillFinancials(b)
    setBillFormData({
      billNumber: b.billNumber || '',
      billDate: b.billDate || localDate(),
      caseId: b.caseId || (b.clientId ? `CLIENT-${b.clientId}` : ''),
      clientId: b.clientId || '',
      clientName: b.clientName || '',
      caseNumber: b.caseNumber || '',
      courtName: b.courtName || '',
      contractAmount: String(b.contractAmount || total || 0),
      additionalCharges: String(b.additionalCharges || 0),
      discount: String(b.discount || 0),
      totalBillAmount: String(total),
      paidAmount: String(paid),
      dueAmount: String(due),
      status,
      description: b.description || 'Legal representation and court appearance fees',
      remarks: b.remarks || '',
    })
    setBillSearchQuery(b.clientId ? `${b.clientId} - ${b.clientName} (${b.caseNumber || b.caseId || ''})` : b.clientName)
    setBillErrors({})
    showToast('info', `Loaded bill ${b.billNumber} (${b.clientName}) into form for editing`)
  }

  const handleBillAmountMath = (contractStr, addlStr, discStr) => {
    const contract = Number(contractStr || 0)
    const addl = Number(addlStr || 0)
    const disc = Number(discStr || 0)
    return Math.max(0, contract + addl - disc)
  }

  const handleBillInputChange = (e) => {
    const { name, value } = e.target
    setBillFormData((prev) => {
      const next = { ...prev, [name]: value }
      if (name === 'contractAmount' || name === 'additionalCharges' || name === 'discount') {
        const newTotal = handleBillAmountMath(
          name === 'contractAmount' ? value : next.contractAmount,
          name === 'additionalCharges' ? value : next.additionalCharges,
          name === 'discount' ? value : next.discount
        )
        const paid = Number(next.paidAmount || 0)
        const due = Math.max(0, newTotal - paid)
        next.totalBillAmount = String(newTotal)
        next.dueAmount = String(due)
        next.status = newTotal > 0 && paid >= newTotal ? 'Paid' : paid > 0 ? 'Partial' : 'Due'
      } else if (name === 'totalBillAmount') {
        const total = Math.max(0, Number(value || 0))
        const paid = Math.max(0, Number(next.paidAmount || 0))
        const due = Math.max(0, total - paid)
        next.dueAmount = String(due)
        next.status = total > 0 && paid >= total ? 'Paid' : paid > 0 ? 'Partial' : 'Due'
      } else if (name === 'paidAmount') {
        const total = Number(next.totalBillAmount || 0)
        const paid = Math.max(0, Number(value || 0))
        const due = Math.max(0, total - paid)
        next.dueAmount = String(due)
        next.status = total > 0 && paid >= total ? 'Paid' : paid > 0 ? 'Partial' : 'Due'
      } else if (name === 'status') {
        const total = Number(next.totalBillAmount || 0)
        if (value === 'Paid') {
          next.paidAmount = String(total)
          next.dueAmount = '0'
        } else if (value === 'Due') {
          next.paidAmount = '0'
          next.dueAmount = String(total)
        }
      }
      return next
    })
    if (billErrors[name]) setBillErrors((prev) => ({ ...prev, [name]: null }))
  }

  const handleClearBillForm = () => {
    setSelectedBillId(null)
    setSelectedClientFilter(null)
    setBillFormData(getInitialBillForm())
    setBillSearchQuery('')
    setBillErrors({})
  }

  const handleSaveBill = (e) => {
    if (e) e.preventDefault()
    const errs = {}
    if (!billFormData.caseId && !billFormData.clientId) errs.caseId = 'Please select a Client Case Docket'
    if (!billFormData.totalBillAmount || Number(billFormData.totalBillAmount) <= 0) {
      errs.totalBillAmount = 'Total bill amount must be greater than 0'
    }
    if (!billFormData.billDate) errs.billDate = 'Bill date is required'
    if (Object.keys(errs).length > 0) {
      setBillErrors(errs)
      showToast('error', 'Please resolve errors in the bill form.')
      return
    }

    setLoading(true)
    setTimeout(() => {
      try {
        const totalAmt = Number(billFormData.totalBillAmount || 0)
        const paidAmt = Math.max(0, Number(billFormData.paidAmount || 0))
        const dueAmt = Math.max(0, totalAmt - paidAmt)
        const statusVal = totalAmt > 0 && paidAmt >= totalAmt ? 'Paid' : paidAmt > 0 ? 'Partial' : 'Due'

        const payload = {
          billNumber: billFormData.billNumber,
          billDate: billFormData.billDate,
          caseId: billFormData.caseId,
          clientId: billFormData.clientId,
          clientName: billFormData.clientName,
          caseNumber: billFormData.caseNumber,
          courtName: billFormData.courtName,
          contractAmount: Number(billFormData.contractAmount || 0),
          additionalCharges: Number(billFormData.additionalCharges || 0),
          discount: Number(billFormData.discount || 0),
          totalBillAmount: totalAmt,
          paidAmount: paidAmt,
          dueAmount: dueAmt,
          status: statusVal,
          description: billFormData.description,
          remarks: billFormData.remarks,
        }

        if (selectedBillId) {
          const existingBill = bills.find((b) => String(b.id) === String(selectedBillId))
          const prevPaid = existingBill ? getBillFinancials(existingBill).paid : 0
          const updated = updateBill(selectedBillId, payload)
          // Sync any additional paid amount into Client Payment & Date-Wise Receipts
          const extraPaid = paidAmt - prevPaid
          if (extraPaid > 0) {
            savePayment({
              caseId: billFormData.caseId,
              clientId: billFormData.clientId,
              clientName: billFormData.clientName,
              billId: updated.id,
              paymentDate: billFormData.billDate,
              amount: extraPaid,
              mode: 'Cash',
              remarks: `Payment recorded via Bill ${updated.billNumber || selectedBillId}`,
            })
          }
          showToast('success', `Bill ${updated.billNumber || selectedBillId} updated successfully!`)
        } else {
          const saved = saveBill(payload)
          // If paid amount entered directly while creating bill, also record payment receipt
          if (paidAmt > 0) {
            savePayment({
              caseId: billFormData.caseId,
              clientId: billFormData.clientId,
              clientName: billFormData.clientName,
              billId: saved.id,
              paymentDate: billFormData.billDate,
              amount: paidAmt,
              mode: 'Cash',
              remarks: `Initial payment for Bill ${saved.billNumber}`,
            })
          }
          showToast('success', `Bill ${saved.billNumber} created successfully!`)
        }
        handleClearBillForm()
      } catch (err) {
        showToast('error', err.message || 'Failed to save bill.')
      } finally {
        setLoading(false)
      }
    }, 100)
  }

  // ----------------------------------------------------
  // PAYMENT HANDLERS
  // ----------------------------------------------------
  // Filter cases/bills for Payment Receipt
  const paymentSearchResults = useMemo(() => {
    const q = paymentSearchQuery.trim().toLowerCase()

    // Early exit at 6 cases and 10 clients to avoid 50M+ loop iterations
    const matchedCases = []
    for (let i = 0; i < cases.length && matchedCases.length < 6; i++) {
      const cs = cases[i]
      if (!q || (
        (cs.clientId && String(cs.clientId).toLowerCase().includes(q)) ||
        (cs.clientName && String(cs.clientName).toLowerCase().includes(q)) ||
        (cs.id && String(cs.id).toLowerCase().includes(q)) ||
        (cs.caseNumber && String(cs.caseNumber).toLowerCase().includes(q)) ||
        (cs.phone && String(cs.phone).includes(q))
      )) {
        matchedCases.push(cs)
      }
    }

    const matchedClients = []
    for (let i = 0; i < clients.length && matchedClients.length < 10; i++) {
      const c = clients[i]
      if (!q) {
        matchedClients.push(c)
      } else {
        const cId = String(c.clientId || c.id || '').toLowerCase()
        const cName = String(c.clientName || c.name || '').toLowerCase()
        const cPhone = String(c.phone || c.mobile || '')
        if (cId.includes(q) || cName.includes(q) || cPhone.includes(q)) {
          matchedClients.push(c)
        }
      }
    }

    const clientOptions = matchedClients.map((c) => {
      const cId = String(c.clientId || c.id || '')
      const cName = c.clientName || c.name || ''
      const existingCase = cases.find((cs) =>
        (cs.clientId && String(cs.clientId).toLowerCase() === cId.toLowerCase()) ||
        (cs.clientName && String(cs.clientName).trim().toLowerCase() === cName.trim().toLowerCase())
      )

      const clientBills = bills.filter((b) =>
        String(b.clientId).toLowerCase() === cId.toLowerCase() ||
        (b.clientName && String(b.clientName).trim().toLowerCase() === cName.trim().toLowerCase())
      )
      const totalBilled = clientBills.reduce((sum, b) => sum + Number(b.totalBillAmount || b.amount || 0), 0)
      const totalPaid = clientBills.reduce((sum, b) => sum + Number(b.paidAmount || 0), 0)
      const calculatedDue = Math.max(0, totalBilled - totalPaid)

      return {
        id: existingCase ? existingCase.id : `client-${cId}`,
        dropdownKey: `client-${cId}`,
        caseId: existingCase ? existingCase.id : `CLIENT-${cId}`,
        clientId: cId,
        clientName: cName,
        caseNumber: existingCase ? existingCase.caseNumber : 'Direct Client / Advance Fee',
        courtName: existingCase ? (existingCase.courtName || 'Court') : 'Chamber Consultation',
        contractAmount: Number(c.fees || totalBilled || existingCase?.contractAmount || 0),
        dueAmount: existingCase ? (existingCase.dueAmount || 0) : calculatedDue,
        phone: c.phone || c.mobile || '',
        isDirectClient: !existingCase,
      }
    })

    const seenKeys = new Set()
    const combined = []

    for (const cs of matchedCases) {
      const key = `case-${cs.id}`
      if (!seenKeys.has(key)) {
        seenKeys.add(key)
        combined.push({
          ...cs,
          dropdownKey: key,
          caseId: cs.id,
          clientId: cs.clientId || '',
          clientName: cs.clientName || '',
          caseNumber: cs.caseNumber || cs.caseNo || '',
          courtName: cs.courtName || '',
          contractAmount: Number(cs.contractAmount || cs.tcc || cs.totalFees || 0),
          dueAmount: Number(cs.dueAmount !== undefined ? cs.dueAmount : 0),
        })
      }
      if (combined.length >= 6 && q) break
    }

    for (const cl of clientOptions) {
      const alreadyHasCase = combined.some(
        (item) => String(item.clientId).toLowerCase() === String(cl.clientId).toLowerCase()
      )
      if (!alreadyHasCase && !seenKeys.has(cl.dropdownKey)) {
        seenKeys.add(cl.dropdownKey)
        combined.push(cl)
      }
      if (combined.length >= 10) break
    }

    return combined.slice(0, 10)
  }, [cases, clients, bills, paymentSearchQuery])

  const handleSelectCaseForPayment = (cs) => {
    const contract = Number(cs.contractAmount || cs.tcc || cs.totalFees || cs.fees || 0)
    const resolvedClientId = cs.clientId || ''
    const resolvedClientName = cs.clientName || cs.name || ''
    const resolvedCaseId = cs.caseId || (cs.isDirectClient ? `CLIENT-${resolvedClientId}` : cs.id)
    const resolvedCaseNo = cs.caseNumber || (cs.isDirectClient ? 'Direct Client / Chamber' : '')

    const cIdClean = String(resolvedClientId || '').replace(/\D/g, '')
    const clientBills = bills.filter((b) =>
      (b.caseId && b.caseId === resolvedCaseId) ||
      (cIdClean && String(b.clientId || '').replace(/\D/g, '') === cIdClean)
    )
    const clientPayments = payments.filter((pm) =>
      (pm.caseId && pm.caseId === resolvedCaseId) ||
      (cIdClean && String(pm.clientId || '').replace(/\D/g, '') === cIdClean)
    )

    const relatedBill = clientBills[0] || null
    const totalBilled = clientBills.reduce((s, b) => s + Number(b.totalBillAmount || b.totalAmount || b.amount || 0), 0)
    const effectiveTotal = totalBilled > 0 ? totalBilled : contract
    const totalPaidSoFar = clientPayments.reduce((s, pm) => s + Number(pm.amount || 0), 0)
    const due = Math.max(0, effectiveTotal - totalPaidSoFar)

    setSelectedPaymentId(null)
    setSelectedPaymentClientFilter({
      clientId: resolvedClientId,
      clientName: resolvedClientName,
    })

    setPaymentFormData((prev) => ({
      ...prev,
      caseId: resolvedCaseId,
      clientId: resolvedClientId,
      clientName: resolvedClientName,
      billId: relatedBill ? relatedBill.id : '',
      contract: String(effectiveTotal),
      totalBillAmount: String(effectiveTotal),
      alreadyPaid: String(totalPaidSoFar),
      dueAmount: String(due),
      amount: '',
      dueAfterPayment: String(due),
    }))
    setPaymentSearchQuery(`${resolvedClientId} - ${resolvedClientName} (${resolvedCaseNo})`)
    setPaymentDropdownOpen(false)
    if (paymentErrors.caseId) setPaymentErrors((prev) => ({ ...prev, caseId: null }))
  }

  const handleSelectPaymentForEdit = (p) => {
    setSelectedPaymentId(p.id)
    setSelectedPaymentClientFilter({
      clientId: p.clientId || '',
      clientName: p.clientName || '',
    })

    const relatedCase = cases.find((c) => c.id === p.caseId)
    const contract = Number(relatedCase?.contractAmount || relatedCase?.tcc || relatedCase?.totalFees || p.contract || 0)

    const pClientClean = String(p.clientId || '').replace(/\D/g, '')
    const clientBills = bills.filter((b) =>
      (p.billId && (String(b.id) === String(p.billId) || String(b.billNumber) === String(p.billId))) ||
      (p.caseId && b.caseId === p.caseId) ||
      (pClientClean && String(b.clientId || '').replace(/\D/g, '') === pClientClean)
    )
    const clientPayments = payments.filter((pm) =>
      (p.caseId && pm.caseId === p.caseId) ||
      (pClientClean && String(pm.clientId || '').replace(/\D/g, '') === pClientClean)
    )

    const totalBilled = clientBills.reduce((s, b) => s + Number(b.totalBillAmount || b.totalAmount || b.amount || 0), 0)
    const effectiveTotal = totalBilled > 0 ? totalBilled : contract
    const totalPaidOther = clientPayments
      .filter((pm) => String(pm.id) !== String(p.id))
      .reduce((s, pm) => s + Number(pm.amount || 0), 0)
    const dueBeforeThis = Math.max(0, effectiveTotal - totalPaidOther)
    const dueAfterThis = Math.max(0, dueBeforeThis - Number(p.amount || 0))

    setPaymentFormData({
      caseId: p.caseId || '',
      clientId: p.clientId || '',
      clientName: p.clientName || '',
      billId: p.billId || '',
      contract: String(effectiveTotal),
      totalBillAmount: String(effectiveTotal),
      alreadyPaid: String(totalPaidOther),
      dueAmount: String(dueBeforeThis),
      paymentDate: p.paymentDate || localDate(),
      amount: String(p.amount || ''),
      dueAfterPayment: String(dueAfterThis),
      mode: p.mode || 'Cash',
      reference: p.reference || '',
      remarks: p.remarks || '',
    })
    setPaymentSearchQuery(p.clientId ? `${p.clientId} - ${p.clientName} (${p.caseId || ''})` : p.clientName)
    setPaymentErrors({})
    showToast('info', `Loaded receipt ${p.receiptNumber || p.id} (${p.clientName}) into form for editing`)
  }

  const handlePaymentAmountChange = (e) => {
    const amtStr = e.target.value
    const amt = Number(amtStr || 0)
    const currentDue = Number(paymentFormData.dueAmount || 0)
    const remaining = Math.max(0, currentDue - amt)

    setPaymentFormData((prev) => ({
      ...prev,
      amount: amtStr,
      dueAfterPayment: String(remaining),
    }))
    if (paymentErrors.amount) setPaymentErrors((prev) => ({ ...prev, amount: null }))
  }

  const handlePaymentInputChange = (e) => {
    const { name, value } = e.target
    setPaymentFormData((prev) => ({ ...prev, [name]: value }))
    if (paymentErrors[name]) setPaymentErrors((prev) => ({ ...prev, [name]: null }))
  }

  const handleClearPaymentForm = () => {
    setSelectedPaymentId(null)
    setSelectedPaymentClientFilter(null)
    setPaymentFormData(getInitialPaymentForm())
    setPaymentSearchQuery('')
    setPaymentErrors({})
  }

  const handleSavePayment = (e) => {
    if (e) e.preventDefault()
    if (loading) return
    const errs = {}
    if (!paymentFormData.caseId) errs.caseId = 'Please select a Client Case Docket'
    if (!paymentFormData.amount || Number(paymentFormData.amount) <= 0) {
      errs.amount = 'Enter a valid payment amount'
    }
    if (!paymentFormData.paymentDate) errs.paymentDate = 'Payment date is required'
    if (Object.keys(errs).length > 0) {
      setPaymentErrors(errs)
      showToast('error', 'Please resolve form errors.')
      return
    }

    setLoading(true)
    setTimeout(() => {
      try {
        if (selectedPaymentId) {
          const updated = updatePayment(selectedPaymentId, {
            caseId: paymentFormData.caseId,
            clientId: paymentFormData.clientId,
            clientName: paymentFormData.clientName,
            billId: paymentFormData.billId,
            contract: paymentFormData.contract,
            paymentDate: paymentFormData.paymentDate,
            amount: Number(paymentFormData.amount),
            mode: paymentFormData.mode,
            reference: paymentFormData.reference,
            remarks: paymentFormData.remarks,
          })
          showToast('success', `Payment receipt ${updated.receiptNumber || updated.id} updated!`)
        } else {
          const saved = savePayment({
            caseId: paymentFormData.caseId,
            clientId: paymentFormData.clientId,
            clientName: paymentFormData.clientName,
            billId: paymentFormData.billId,
            contract: paymentFormData.contract,
            paymentDate: paymentFormData.paymentDate,
            amount: Number(paymentFormData.amount),
            mode: paymentFormData.mode,
            reference: paymentFormData.reference,
            remarks: paymentFormData.remarks,
          })
          showToast('success', `Payment receipt ${saved.receiptNumber || saved.id} of ₹${Number(saved.amount).toLocaleString('en-IN')} recorded!`)
        }
        handleClearPaymentForm()
      } catch (err) {
        showToast('error', err.message || 'Failed to record payment.')
      } finally {
        setLoading(false)
      }
    }, 100)
  }

  // ----------------------------------------------------
  // DELETE HANDLERS
  // ----------------------------------------------------
  const confirmDelete = () => {
    if (!itemToDelete) return
    try {
      if (itemToDelete.type === 'bill') {
        deleteBill(itemToDelete.id)
        showToast('success', `Bill ${itemToDelete.id} removed.`)
      } else if (itemToDelete.type === 'payment') {
        deletePayment(itemToDelete.id)
        showToast('success', `Payment ${itemToDelete.id} deleted. Case balance adjusted.`)
      }
    } catch (err) {
      showToast('error', err.message || 'Failed to delete.')
    } finally {
      setShowDeleteModal(false)
      setItemToDelete(null)
    }
  }

  // ----------------------------------------------------
  // FILTERED LISTS
  // ----------------------------------------------------
  const filteredBills = useMemo(() => {
    const q = search.toLowerCase()
    return bills.filter((b) => {
      // If a client is selected from the billing search, filter specifically for this client
      if (selectedClientFilter) {
        const matchesClient =
          (selectedClientFilter.clientId && b.clientId && b.clientId.toLowerCase() === selectedClientFilter.clientId.toLowerCase()) ||
          (selectedClientFilter.clientName && b.clientName && b.clientName.toLowerCase() === selectedClientFilter.clientName.toLowerCase())
        if (!matchesClient) return false
      }

      return (
        !q ||
        (b.billNumber && b.billNumber.toLowerCase().includes(q)) ||
        (b.clientId && b.clientId.toLowerCase().includes(q)) ||
        (b.clientName && b.clientName.toLowerCase().includes(q)) ||
        (b.caseNumber && b.caseNumber.toLowerCase().includes(q)) ||
        (b.description && b.description.toLowerCase().includes(q))
      )
    })
  }, [bills, search, selectedClientFilter])

  const filteredPayments = useMemo(() => {
    const q = search.toLowerCase()
    return payments.filter((p) => {
      // If a client is selected from the payment search, filter specifically for this client
      if (selectedPaymentClientFilter) {
        const matchesClient =
          (selectedPaymentClientFilter.clientId && p.clientId && p.clientId.toLowerCase() === selectedPaymentClientFilter.clientId.toLowerCase()) ||
          (selectedPaymentClientFilter.clientName && p.clientName && p.clientName.toLowerCase() === selectedPaymentClientFilter.clientName.toLowerCase())
        if (!matchesClient) return false
      }

      return (
        !q ||
        (p.id && p.id.toLowerCase().includes(q)) ||
        (p.receiptNumber && p.receiptNumber.toLowerCase().includes(q)) ||
        (p.clientId && p.clientId.toLowerCase().includes(q)) ||
        (p.clientName && p.clientName.toLowerCase().includes(q)) ||
        (p.caseId && p.caseId.toLowerCase().includes(q)) ||
        (p.mode && p.mode.toLowerCase().includes(q)) ||
        (p.remarks && p.remarks.toLowerCase().includes(q))
      )
    })
  }, [payments, search, selectedPaymentClientFilter])

  const paginatedBills = useMemo(() => {
    return filteredBills.slice((billPage - 1) * billPageSize, billPage * billPageSize)
  }, [filteredBills, billPage, billPageSize])

  const paginatedPayments = useMemo(() => {
    return filteredPayments.slice((paymentPage - 1) * paymentPageSize, paymentPage * paymentPageSize)
  }, [filteredPayments, paymentPage, paymentPageSize])

  // Date-wise payments for Date-Wise Tab
  const dateWisePayments = payments.filter((p) => String(p.paymentDate) === selectedDate)
  const totalDateWiseAmt = dateWisePayments.reduce((acc, p) => acc + Number(p.amount || 0), 0)

  return (
    <>

        <main className="dash mgmt-page">
          <div className="crumbs">
            <button className="crumbs-link" onClick={() => navigate('/dashboard')}>
              <ArrowLeft size={13} />
              <span>Dashboard</span>
            </button>
            <ChevronRight size={12} className="crumbs-sep" />
            <span className="crumbs-muted">Accounts</span>
            <ChevronRight size={12} className="crumbs-sep" />
            <b className="crumbs-active">
              {activeTab === 'billing' ? 'Client Billing' : activeTab === 'payments' ? 'Client Payment' : 'Date-Wise Payments'}
            </b>
          </div>

          <div className="mgmt-header">
            <div className="mgmt-header-left">
              <span className="mgmt-icon-badge" style={{ background: '#ecfdf5', color: '#059669', border: '1px solid #a7f3d0' }}>
                <CreditCard size={20} strokeWidth={2.2} />
              </span>
              <div>
                <div className="mgmt-tag-row">
                  <span className="tag-green">Accounts &amp; Financial Management</span>
                  <span className="tag-muted">{bills.length} Bills · {payments.length} Receipts</span>
                </div>
                <h1 className="mgmt-title">
                  {activeTab === 'billing' ? 'Client Billing (Invoices & Claims)' : activeTab === 'payments' ? 'Client Payment (Fee Receipts)' : 'Date-Wise Payment Details'}
                </h1>
                <p className="mgmt-desc">
                  {activeTab === 'billing'
                    ? 'Generate and manage client bills, fee contracts, and additional legal disbursements'
                    : 'Record fee payments, issue signed receipts, and track outstanding case balances'}
                </p>
              </div>
            </div>

            <div className="mgmt-header-actions">
              <button
                type="button"
                className="btn-secondary btn-import"
                onClick={() => setShowImportModal(true)}
                title={`Import ${activeTab === 'payments' ? 'payments' : 'bills'} from Excel / CSV`}
              >
                <Upload size={14} />
                <span>Import</span>
              </button>
              <button
                type="button"
                className={`btn-secondary ${activeTab === 'billing' ? 'active-tab' : ''}`}
                style={activeTab === 'billing' ? { background: '#0f172a', color: '#ffffff', fontWeight: '700' } : {}}
                onClick={() => {
                  setActiveTab('billing')
                  setSearch('')
                }}
              >
                <FileText size={14} />
                <span>Client Billing</span>
              </button>

              <button
                type="button"
                className={`btn-secondary ${activeTab === 'payments' ? 'active-tab' : ''}`}
                style={activeTab === 'payments' ? { background: '#0f172a', color: '#ffffff', fontWeight: '700' } : {}}
                onClick={() => {
                  setActiveTab('payments')
                  setSearch('')
                }}
              >
                <CreditCard size={14} />
                <span>Client Payment</span>
              </button>

              <button
                type="button"
                className={`btn-secondary ${activeTab === 'date-wise' ? 'active-tab' : ''}`}
                style={activeTab === 'date-wise' ? { background: '#0f172a', color: '#ffffff', fontWeight: '700' } : {}}
                onClick={() => {
                  setActiveTab('date-wise')
                  setSearch('')
                }}
              >
                <Receipt size={14} />
                <span>Date-Wise Receipts</span>
              </button>
            </div>
          </div>

          {toast && (
            <div className={`mgmt-toast toast-${toast.type}`}>
              {toast.type === 'success' && <CheckCircle2 size={16} />}
              {toast.type === 'error' && <AlertCircle size={16} />}
              {toast.type === 'info' && <CheckCircle2 size={16} />}
              <span>{toast.message}</span>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 1: CLIENT BILLING (BILLS / CLAIMS ISSUED)                             */}
          {/* ========================================================================= */}
          {activeTab === 'billing' && (
            <div className="mgmt-two-panel">
              {/* LEFT: Create Bill Form */}
              <div className="mgmt-form-panel" style={{ flex: '0 0 420px' }}>
                <div className="panel-card-head">
                  <div className="pch-title">
                    <span className="pch-dot" style={{ background: '#2563eb' }} />
                    <h3>{selectedBillId ? `Edit Bill (${billFormData.billNumber})` : 'Create Client Bill / Invoice'}</h3>
                  </div>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    {selectedBillId ? (
                      <>
                        <span className="status-badge" style={{ background: '#dbeafe', color: '#1d4ed8' }}>Editing</span>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ padding: '3px 8px', fontSize: '11px' }}
                          onClick={handleClearBillForm}
                          title="Start new bill registration"
                        >
                          + New Bill
                        </button>
                      </>
                    ) : (
                      <span className="status-badge creating">New Bill</span>
                    )}
                  </div>
                </div>

                <form className="mgmt-form" onSubmit={handleSaveBill}>
                  {/* Searchable Client & Case Selector */}
                  <div className="form-field" ref={billDropdownRef} style={{ position: 'relative' }}>
                    <label className="field-lbl">Select Client <span className="req">*</span></label>
                    <div style={{ position: 'relative' }}>
                      <input
                        type="text"
                        placeholder="Search Client ID or Name..."
                        className={`form-input ${billErrors.caseId ? 'input-err' : ''}`}
                        value={billSearchQuery}
                        onChange={(e) => {
                          setBillSearchQuery(e.target.value)
                          setBillDropdownOpen(true)
                        }}
                        onFocus={() => setBillDropdownOpen(true)}
                      />
                      {billSearchQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setBillSearchQuery('')
                            setSelectedClientFilter(null)
                            setSelectedBillId(null)
                            setBillFormData(prev => ({
                              ...prev,
                              caseId: '',
                              clientId: '',
                              clientName: '',
                              caseNumber: '',
                              contractAmount: '',
                              totalBillAmount: ''
                            }))
                          }}
                          style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8' }}
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>

                    {billDropdownOpen && billSearchResults.length > 0 && (
                      <div style={{
                        position: 'absolute',
                        top: '100%',
                        left: 0,
                        right: 0,
                        zIndex: 40,
                        background: '#ffffff',
                        border: '1.5px solid #2563eb',
                        borderRadius: '6px',
                        boxShadow: '0 10px 25px -5px rgba(0,0,0,0.15)',
                        maxHeight: '220px',
                        overflowY: 'auto',
                        marginTop: '4px'
                      }}>
                        {billSearchResults.map((cs) => (
                          <div
                            key={cs.dropdownKey || cs.id}
                            onClick={() => handleSelectCaseForBill(cs)}
                            style={{
                              padding: '10px 12px',
                              borderBottom: '1px solid #f1f5f9',
                              cursor: 'pointer',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center'
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.background = '#f8fafc'}
                            onMouseLeave={(e) => e.currentTarget.style.background = '#ffffff'}
                          >
                            <div>
                              <div style={{ fontSize: '11px', fontWeight: '700', color: '#2563eb' }}>{cs.clientId || '—'}</div>
                              <strong style={{ fontSize: '13px', color: '#0f172a' }}>{cs.clientName}</strong>
                              <div style={{ fontSize: '11px', color: '#64748b' }}>{cs.caseNumber} · {cs.courtName}</div>
                            </div>
                            <span style={{ fontSize: '12px', fontWeight: '700', color: '#0f172a' }}>
                              ₹{Number(cs.contractAmount || cs.tcc || cs.totalFees || 0).toLocaleString('en-IN')}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {billErrors.caseId && <span className="err-msg">{billErrors.caseId}</span>}
                  </div>

                  {/* Bill Number & Date */}
                  <div className="form-row-2">
                    <div className="form-field">
                      <label className="field-lbl">Bill Number <span className="req">*</span></label>
                      <input
                        type="text"
                        name="billNumber"
                        className="form-input"
                        value={billFormData.billNumber}
                        onChange={handleBillInputChange}
                      />
                    </div>
                    <div className="form-field">
                      <label className="field-lbl">Bill Date <span className="req">*</span></label>
                      <input
                        type="date"
                        name="billDate"
                        className={`form-input ${billErrors.billDate ? 'input-err' : ''}`}
                        value={billFormData.billDate}
                        onChange={handleBillInputChange}
                      />
                    </div>
                  </div>

                  {/* Client Info (Read Only Display) */}
                  <div className="form-row-2">
                    <div className="form-field">
                      <label className="field-lbl">Client ID</label>
                      <input
                        type="text"
                        className="form-input readonly-input"
                        value={billFormData.clientId || '—'}
                        readOnly
                      />
                    </div>
                    <div className="form-field">
                      <label className="field-lbl">Client Name</label>
                      <input
                        type="text"
                        className="form-input readonly-input"
                        value={billFormData.clientName || 'Auto-filled from client'}
                        readOnly
                      />
                    </div>
                  </div>

                  {/* Contract Amount, Additional Charges, Discount */}
                  <div className="form-row-3">
                    <div className="form-field">
                      <label className="field-lbl">Contract (₹)</label>
                      <input
                        type="number"
                        name="contractAmount"
                        placeholder="0"
                        className="form-input"
                        value={billFormData.contractAmount}
                        onChange={handleBillInputChange}
                      />
                    </div>
                    <div className="form-field">
                      <label className="field-lbl">Addl Charges (₹)</label>
                      <input
                        type="number"
                        name="additionalCharges"
                        placeholder="0"
                        className="form-input"
                        value={billFormData.additionalCharges}
                        onChange={handleBillInputChange}
                      />
                    </div>
                    <div className="form-field">
                      <label className="field-lbl">Discount (₹)</label>
                      <input
                        type="number"
                        name="discount"
                        placeholder="0"
                        className="form-input"
                        value={billFormData.discount}
                        onChange={handleBillInputChange}
                      />
                    </div>
                  </div>

                  {/* Total Bill Amount */}
                  <div className="form-field">
                    <label className="field-lbl" style={{ color: '#1e40af', fontWeight: '800' }}>
                      Total Bill Amount (₹) = Contract + Addl - Discount
                    </label>
                    <div className="input-with-icon">
                      <IndianRupee size={15} className="input-ic" />
                      <input
                        type="number"
                        name="totalBillAmount"
                        min="0"
                        placeholder="Enter or calculate total"
                        className={`form-input ${billErrors.totalBillAmount ? 'input-err' : ''}`}
                        value={billFormData.totalBillAmount}
                        onChange={handleBillInputChange}
                        style={{ fontSize: '16px', fontWeight: '800', color: '#1e3a8a', background: '#eff6ff' }}
                      />
                    </div>
                    {billErrors.totalBillAmount && <span className="err-msg">{billErrors.totalBillAmount}</span>}
                  </div>

                  {/* Paid, Due & Status Row */}
                  <div className="form-row-3">
                    <div className="form-field">
                      <label className="field-lbl" style={{ color: '#15803d', fontWeight: '700' }}>Paid (₹)</label>
                      <input
                        type="number"
                        name="paidAmount"
                        min="0"
                        placeholder="0"
                        className="form-input"
                        value={billFormData.paidAmount}
                        onChange={handleBillInputChange}
                        style={{ color: '#15803d', fontWeight: '700', background: '#f0fdf4', borderColor: '#bbf7d0' }}
                      />
                    </div>
                    <div className="form-field">
                      <label className="field-lbl" style={{ color: '#b91c1c', fontWeight: '700' }}>Due (₹)</label>
                      <input
                        type="number"
                        name="dueAmount"
                        className="form-input readonly-input"
                        value={billFormData.dueAmount}
                        readOnly
                        style={{
                          color: Number(billFormData.dueAmount || 0) > 0 ? '#dc2626' : '#64748b',
                          fontWeight: '700',
                          background: Number(billFormData.dueAmount || 0) > 0 ? '#fef2f2' : '#f8fafc',
                          borderColor: Number(billFormData.dueAmount || 0) > 0 ? '#fecaca' : '#e2e8f0'
                        }}
                      />
                    </div>
                    <div className="form-field">
                      <label className="field-lbl" style={{ fontWeight: '700' }}>Status</label>
                      <select
                        name="status"
                        className="form-input"
                        value={billFormData.status}
                        onChange={handleBillInputChange}
                        style={{
                          fontWeight: '700',
                          color: billFormData.status === 'Paid' ? '#15803d' : billFormData.status === 'Partial' ? '#b45309' : '#b91c1c',
                          background: billFormData.status === 'Paid' ? '#dcfce7' : billFormData.status === 'Partial' ? '#fef3c7' : '#fee2e2',
                          borderColor: billFormData.status === 'Paid' ? '#86efac' : billFormData.status === 'Partial' ? '#fde68a' : '#fca5a5'
                        }}
                      >
                        <option value="Due">Due</option>
                        <option value="Partial">Partial</option>
                        <option value="Paid">Paid</option>
                      </select>
                    </div>
                  </div>

                  {/* Description / Particulars (Maps to Details column in DB) */}
                  <div className="form-field">
                    <label className="field-lbl">Details / Billing Particulars</label>
                    <input
                      type="text"
                      name="description"
                      placeholder="e.g. Legal defense, draft petitions, and hearing fees"
                      className="form-input"
                      value={billFormData.description}
                      onChange={handleBillInputChange}
                    />
                  </div>

                  <div className="form-actions-split" style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
                    <button
                      type="submit"
                      className="btn-primary"
                      disabled={loading}
                      style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '6px' }}
                    >
                      <Save size={14} />
                      <span>{loading ? 'Saving...' : selectedBillId ? 'Update Bill' : 'Generate Bill'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleClearBillForm}
                      style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
                    >
                      <RefreshCw size={14} />
                      <span>Clear</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* RIGHT: Bills Register Table */}
              <div className="mgmt-table-panel" style={{ flex: 1 }}>
                <div className="panel-card-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div className="pch-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span className="pch-dot" style={{ background: '#2563eb' }} />
                    <h3>Client Bills Register</h3>
                    <span className="panel-count">{filteredBills.length} Invoices</span>
                    {selectedClientFilter && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{
                          background: '#eff6ff',
                          color: '#1d4ed8',
                          border: '1px solid #bfdbfe',
                          padding: '2px 8px',
                          borderRadius: '12px',
                          fontSize: '11px',
                          fontWeight: '600',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}>
                          Filtered for: {selectedClientFilter.clientName} ({selectedClientFilter.clientId})
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedClientFilter(null)}
                          className="btn-secondary"
                          style={{ padding: '2px 8px', fontSize: '11px', color: '#475569', background: '#f8fafc', borderColor: '#cbd5e1', cursor: 'pointer' }}
                          title="Show all bills of all clients"
                        >
                          ✕ View All Bills
                        </button>
                      </div>
                    )}
                  </div>
                  <div style={{ width: '240px', position: 'relative' }}>
                    <Search size={13} style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                    <input
                      type="text"
                      placeholder="Search bill no, client, case..."
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value)
                        setBillPage(1)
                      }}
                      className="form-input"
                      style={{ paddingLeft: '28px', fontSize: '12px', height: '32px' }}
                    />
                  </div>
                </div>

                <div className="table-scroll-container">
                  <table className="mgmt-table">
                    <thead>
                      <tr>
                        <th>BILL NO</th>
                        <th>DATE</th>
                        <th>CLIENT ID</th>
                        <th>CLIENT NAME</th>
                        <th style={{ textAlign: 'right' }}>TOTAL BILL</th>
                        <th style={{ textAlign: 'right' }}>PAID</th>
                        <th style={{ textAlign: 'right' }}>DUE</th>
                        <th style={{ textAlign: 'center' }}>STATUS</th>
                        <th style={{ textAlign: 'center' }}>ACTIONS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredBills.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="empty-table-cell">
                            <AlertCircle size={18} className="empty-ic" />
                            <span>No bills found matching search.</span>
                          </td>
                        </tr>
                      ) : (
                        paginatedBills.map((b) => {
                          const { total: billTotal, paid: billPaid, due: billDue, status: billStatus } = getBillFinancials(b)
                          const isFullyPaid = billStatus === 'Paid'
                          const isPartial = billStatus === 'Partial'

                          const displayBillNo = b.billNumber || b.billNo || (b.id ? `BILL-${b.id}` : '—')
                          const displayDate = b.billDate || b.billingDate || b.date || '—'

                          return (
                            <tr
                              key={b.id}
                              className={`table-row-clickable ${selectedBillId === b.id ? 'row-selected' : ''}`}
                              onClick={() => handleSelectBillForEdit(b)}
                              style={{ cursor: 'pointer' }}
                              title="Click to load bill into form for editing"
                            >
                              <td>
                                <strong style={{ color: '#1e40af', fontSize: '12px' }}>{displayBillNo}</strong>
                              </td>
                              <td><span style={{ fontSize: '11px', color: '#475569' }}>{displayDate}</span></td>
                              <td>
                                <span className="id-pill" style={{ background: '#eff6ff', color: '#1d4ed8' }}>
                                  {b.clientId}
                                </span>
                              </td>
                              <td><strong className="primary-text">{b.clientName}</strong></td>
                              <td style={{ textAlign: 'right', fontWeight: '800', color: '#0f172a' }}>
                                ₹{billTotal.toLocaleString('en-IN')}
                              </td>
                              <td style={{ textAlign: 'right', fontWeight: '700', color: '#16a34a' }}>
                                ₹{billPaid.toLocaleString('en-IN')}
                              </td>
                              <td style={{ textAlign: 'right', fontWeight: '700', color: billDue > 0 ? '#dc2626' : '#64748b' }}>
                                ₹{billDue.toLocaleString('en-IN')}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                <span style={{
                                  padding: '2px 8px',
                                  borderRadius: '12px',
                                  fontSize: '10.5px',
                                  fontWeight: '700',
                                  background: isFullyPaid ? '#dcfce7' : isPartial ? '#fef3c7' : '#fee2e2',
                                  color: isFullyPaid ? '#15803d' : isPartial ? '#b45309' : '#b91c1c'
                                }}>
                                  {isFullyPaid ? 'Paid' : isPartial ? 'Partial' : 'Due'}
                                </span>
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }} onClick={(e) => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    title="View / Print Bill"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setSelectedBillForPrint(b)
                                      setShowBillModal(true)
                                    }}
                                    style={{ padding: '4px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '4px', cursor: 'pointer', color: '#1d4ed8' }}
                                  >
                                    <Eye size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    title="Delete Bill"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setItemToDelete({ type: 'bill', id: b.id })
                                      setShowDeleteModal(true)
                                    }}
                                    style={{ padding: '4px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '4px', cursor: 'pointer', color: '#dc2626' }}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                <Pagination
                  currentPage={billPage}
                  totalItems={filteredBills.length}
                  pageSize={billPageSize}
                  onPageChange={setBillPage}
                  onPageSizeChange={(sz) => {
                    setBillPageSize(sz)
                    setBillPage(1)
                  }}
                />

                <div className="table-foot-hint" style={{ marginTop: '8px' }}>
                  <span className="hint-highlight">Tip:</span>
                  <span>Click any bill row to load into form for editing. Click the <Eye size={12} style={{ display: 'inline', verticalAlign: 'middle' }} /> icon to preview or print invoice.</span>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 2: CLIENT PAYMENT (FEE RECEIPTS RECORDED)                             */}
          {/* ========================================================================= */}
          {activeTab === 'payments' && (
            <div className="mgmt-two-panel">
              {/* LEFT: Record Payment Form */}
              <div className="mgmt-form-panel" style={{ flex: '0 0 420px' }}>
                <div className="panel-card-head">
                  <div className="pch-title">
                    <span className="pch-dot" style={{ background: '#10b981' }} />
                    <h3>{selectedPaymentId ? `Edit Receipt (${selectedPaymentId})` : 'Record Fee Payment Receipt'}</h3>
                  </div>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    {selectedPaymentId ? (
                      <>
                        <span className="status-badge" style={{ background: '#dcfce7', color: '#15803d' }}>Editing</span>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ padding: '3px 8px', fontSize: '11px' }}
                          onClick={handleClearPaymentForm}
                          title="Start new fee payment receipt"
                        >
                          + New Receipt
                        </button>
                      </>
                    ) : (
                      <span className="status-badge" style={{ background: '#dcfce7', color: '#15803d' }}>New Receipt</span>
                    )}
                  </div>
                </div>

                <form className="mgmt-form" onSubmit={handleSavePayment}>
                  {/* Searchable Case / Client Selector */}
                  <div className="form-field" ref={paymentDropdownRef} style={{ position: 'relative' }}>
                    <label className="field-lbl">Select Client <span className="req">*</span></label>
                    <div style={{ position: 'relative' }}>
                      <input
                        type="text"
                        placeholder="Search Client ID or Name..."
                        className={`form-input ${paymentErrors.caseId ? 'input-err' : ''}`}
                        value={paymentSearchQuery}
                        onChange={(e) => {
                          setPaymentSearchQuery(e.target.value)
                          setPaymentDropdownOpen(true)
                        }}
                        onFocus={() => setPaymentDropdownOpen(true)}
                      />
                      {paymentSearchQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setPaymentSearchQuery('')
                            setSelectedPaymentClientFilter(null)
                            setSelectedPaymentId(null)
                            setPaymentFormData(getInitialPaymentForm())
                          }}
                          style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8' }}
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>

                    {paymentDropdownOpen && paymentSearchResults.length > 0 && (
                      <div style={{
                        position: 'absolute',
                        top: '100%',
                        left: 0,
                        right: 0,
                        zIndex: 40,
                        background: '#ffffff',
                        border: '1.5px solid #10b981',
                        borderRadius: '6px',
                        boxShadow: '0 10px 25px -5px rgba(0,0,0,0.15)',
                        maxHeight: '220px',
                        overflowY: 'auto',
                        marginTop: '4px'
                      }}>
                        {paymentSearchResults.map((cs) => (
                          <div
                            key={cs.dropdownKey || cs.id}
                            onClick={() => handleSelectCaseForPayment(cs)}
                            style={{
                              padding: '10px 12px',
                              borderBottom: '1px solid #f1f5f9',
                              cursor: 'pointer',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center'
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.background = '#f8fafc'}
                            onMouseLeave={(e) => e.currentTarget.style.background = '#ffffff'}
                          >
                            <div>
                              <div style={{ fontSize: '11px', fontWeight: '700', color: '#10b981' }}>{cs.clientId || '—'}</div>
                              <strong style={{ fontSize: '13px', color: '#0f172a' }}>{cs.clientName}</strong>
                              <div style={{ fontSize: '11px', color: '#64748b' }}>{cs.caseNumber} · {cs.courtName}</div>
                            </div>
                            <div style={{ textAlign: 'right' }}>
                              <div style={{ fontSize: '11px', color: '#64748b' }}>Due</div>
                              <span style={{ fontSize: '12px', fontWeight: '800', color: '#dc2626' }}>
                                ₹{Number(cs.dueAmount !== undefined ? cs.dueAmount : 0).toLocaleString('en-IN')}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {paymentErrors.caseId && <span className="err-msg">{paymentErrors.caseId}</span>}
                  </div>

                  {/* Financial Balance Summary Banner */}
                  {paymentFormData.caseId && (
                    <div style={{ background: '#f8fafc', padding: '10px 14px', borderRadius: '6px', border: '1px solid #e2e8f0', margin: '4px 0', fontSize: '12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                        <span><b>Contract:</b> ₹{Number(paymentFormData.contract || 0).toLocaleString('en-IN')}</span>
                        <span><b>Total Billed:</b> ₹{Number(paymentFormData.totalBillAmount || 0).toLocaleString('en-IN')}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span><b>Already Paid:</b> <span style={{ color: '#16a34a', fontWeight: '700' }}>₹{Number(paymentFormData.alreadyPaid || 0).toLocaleString('en-IN')}</span></span>
                        <span><b>Current Due:</b> <span style={{ color: '#dc2626', fontWeight: '800' }}>₹{Number(paymentFormData.dueAmount || 0).toLocaleString('en-IN')}</span></span>
                      </div>
                    </div>
                  )}

                  {/* Client Name & Payment Date */}
                  <div className="form-row-2">
                    <div className="form-field">
                      <label className="field-lbl">Client Name</label>
                      <input
                        type="text"
                        className="form-input readonly-input"
                        value={paymentFormData.clientName || 'Auto-filled from Case'}
                        readOnly
                      />
                    </div>
                    <div className="form-field">
                      <label className="field-lbl">Payment Date <span className="req">*</span></label>
                      <input
                        type="date"
                        name="paymentDate"
                        className={`form-input ${paymentErrors.paymentDate ? 'input-err' : ''}`}
                        value={paymentFormData.paymentDate}
                        onChange={handlePaymentInputChange}
                      />
                    </div>
                  </div>

                  {/* Contract Field strictly labelled "Contract" (NO TCC wording, NO ID Number) */}
                  <div className="form-field">
                    <label className="field-lbl">Contract (₹)</label>
                    <input
                      type="text"
                      name="contract"
                      className="form-input readonly-input"
                      value={paymentFormData.contract ? `₹${Number(paymentFormData.contract).toLocaleString('en-IN')}` : 'Auto-filled from docket'}
                      readOnly
                    />
                  </div>

                  {/* Payment Amount & Due After Payment */}
                  <div className="form-row-2">
                    <div className="form-field">
                      <label className="field-lbl">Amount Received (₹) <span className="req">*</span></label>
                      <div className="input-with-icon">
                        <IndianRupee size={14} className="input-ic" />
                        <input
                          type="number"
                          name="amount"
                          placeholder="Amount paid"
                          className={`form-input ${paymentErrors.amount ? 'input-err' : ''}`}
                          value={paymentFormData.amount}
                          onChange={handlePaymentAmountChange}
                          style={{ fontWeight: '700', fontSize: '15px' }}
                        />
                      </div>
                      {paymentErrors.amount && <span className="err-msg">{paymentErrors.amount}</span>}
                    </div>

                    <div className="form-field">
                      <label className="field-lbl">Due After Payment (₹)</label>
                      <input
                        type="number"
                        className="form-input readonly-input"
                        value={paymentFormData.dueAfterPayment}
                        readOnly
                        style={{
                          color: Number(paymentFormData.dueAfterPayment || 0) > 0 ? '#dc2626' : '#16a34a',
                          fontWeight: '800'
                        }}
                      />
                    </div>
                  </div>

                  {/* Payment Mode & Reference */}
                  <div className="form-row-2">
                    <div className="form-field">
                      <label className="field-lbl">Payment Mode</label>
                      <select
                        name="mode"
                        className="form-input form-select"
                        value={paymentFormData.mode}
                        onChange={handlePaymentInputChange}
                      >
                        <option value="Cash">Cash at Chambers</option>
                        <option value="UPI">UPI / GPay / PhonePe</option>
                        <option value="Bank Transfer">Bank Transfer / NEFT</option>
                        <option value="Cheque">Bank Cheque / DD</option>
                      </select>
                    </div>

                    <div className="form-field">
                      <label className="field-lbl">Txn / Cheque Ref No</label>
                      <input
                        type="text"
                        name="reference"
                        placeholder="Ref / Chq / Txn ID"
                        className="form-input"
                        value={paymentFormData.reference}
                        onChange={handlePaymentInputChange}
                      />
                    </div>
                  </div>

                  {/* Remarks / Details */}
                  <div className="form-field">
                    <label className="field-lbl">Receipt Remarks / Particulars</label>
                    <input
                      type="text"
                      name="remarks"
                      placeholder="e.g. Contract Advance, Witness deposition charges..."
                      className="form-input"
                      value={paymentFormData.remarks}
                      onChange={handlePaymentInputChange}
                    />
                  </div>

                  <div className="form-actions-split" style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
                    <button
                      type="submit"
                      className="btn-primary"
                      disabled={loading}
                      style={{ flex: 1, background: '#059669', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '6px' }}
                    >
                      <Save size={14} />
                      <span>{loading ? 'Recording...' : selectedPaymentId ? 'Update Receipt' : 'Save Payment Receipt'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleClearPaymentForm}
                    >
                      <RefreshCw size={14} />
                      <span>Clear</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* RIGHT: Payment Receipts Table */}
              <div className="mgmt-table-panel" style={{ flex: 1 }}>
                <div className="panel-card-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div className="pch-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span className="pch-dot" style={{ background: '#10b981' }} />
                    <h3>Client Payment Receipts</h3>
                    <span className="panel-count">{filteredPayments.length} Receipts</span>
                    {selectedPaymentClientFilter && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{
                          background: '#ecfdf5',
                          color: '#047857',
                          border: '1px solid #a7f3d0',
                          padding: '2px 8px',
                          borderRadius: '12px',
                          fontSize: '11px',
                          fontWeight: '600',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}>
                          Filtered for: {selectedPaymentClientFilter.clientName} ({selectedPaymentClientFilter.clientId})
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedPaymentClientFilter(null)}
                          className="btn-secondary"
                          style={{ padding: '2px 8px', fontSize: '11px', color: '#475569', background: '#f8fafc', borderColor: '#cbd5e1', cursor: 'pointer' }}
                          title="Show all receipts of all clients"
                        >
                          ✕ View All Receipts
                        </button>
                      </div>
                    )}
                  </div>
                  <div style={{ width: '240px', position: 'relative' }}>
                    <Search size={13} style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                    <input
                      type="text"
                      placeholder="Search receipt no, client, mode..."
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value)
                        setPaymentPage(1)
                      }}
                      className="form-input"
                      style={{ paddingLeft: '28px', fontSize: '12px', height: '32px' }}
                    />
                  </div>
                </div>

                <div className="table-scroll-container">
                  <table className="mgmt-table">
                    <thead>
                      <tr>
                        <th>RECEIPT NO</th>
                        <th>DATE</th>
                        <th>CLIENT ID</th>
                        <th>CLIENT NAME</th>
                        <th>CASE DOCKET</th>
                        <th style={{ textAlign: 'right' }}>AMOUNT</th>
                        <th>MODE</th>
                        <th>DETAILS / REMARKS</th>
                        <th style={{ textAlign: 'center' }}>ACTIONS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredPayments.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="empty-table-cell">
                            <AlertCircle size={18} className="empty-ic" />
                            <span>No payments found matching search.</span>
                          </td>
                        </tr>
                      ) : (
                        paginatedPayments.map((p) => (
                          <tr
                            key={p.id}
                            className={`table-row-clickable ${selectedPaymentId === p.id ? 'row-selected' : ''}`}
                            onClick={() => handleSelectPaymentForEdit(p)}
                            style={{ cursor: 'pointer' }}
                            title="Click to load receipt into form for editing"
                          >
                            <td>
                              <strong style={{ color: '#059669', fontSize: '12px' }}>{p.receiptNumber || p.id}</strong>
                            </td>
                            <td><span style={{ fontSize: '11px', color: '#475569' }}>{p.paymentDate}</span></td>
                            <td>
                              <span className="id-pill" style={{ background: '#ecfdf5', color: '#047857' }}>
                                {p.clientId || '—'}
                              </span>
                            </td>
                            <td><strong className="primary-text">{p.clientName}</strong></td>
                            <td><span style={{ color: '#7c3aed', fontSize: '12px', fontWeight: '600' }}>{p.caseId}</span></td>
                            <td style={{ textAlign: 'right', fontWeight: '800', color: '#16a34a' }}>
                              ₹{Number(p.amount || 0).toLocaleString('en-IN')}
                            </td>
                            <td>
                              <span style={{ fontSize: '11px', padding: '2px 6px', background: '#f1f5f9', borderRadius: '4px', fontWeight: '600', color: '#334155' }}>
                                {p.mode || 'Cash'}
                              </span>
                            </td>
                            <td>
                              <span style={{ fontSize: '12px', color: '#475569' }}>
                                {p.remarks || 'Fee installment'}
                              </span>
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }} onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  title="Print Payment Receipt"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setSelectedReceiptForPrint(p)
                                    setShowReceiptModal(true)
                                  }}
                                  style={{ padding: '4px', background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '4px', cursor: 'pointer', color: '#059669' }}
                                >
                                  <Printer size={13} />
                                </button>
                                <button
                                  type="button"
                                  title="Delete Receipt"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setItemToDelete({ type: 'payment', id: p.id })
                                    setShowDeleteModal(true)
                                  }}
                                  style={{ padding: '4px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '4px', cursor: 'pointer', color: '#dc2626' }}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <Pagination
                  currentPage={paymentPage}
                  totalItems={filteredPayments.length}
                  pageSize={paymentPageSize}
                  onPageChange={setPaymentPage}
                  onPageSizeChange={(sz) => {
                    setPaymentPageSize(sz)
                    setPaymentPage(1)
                  }}
                />

                <div className="table-foot-hint" style={{ marginTop: '8px' }}>
                  <span className="hint-highlight">Tip:</span>
                  <span>Click any receipt row to load into form for editing. Click the <Printer size={12} style={{ display: 'inline', verticalAlign: 'middle' }} /> icon to preview or print payment receipt.</span>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 3: DATE-WISE PAYMENTS (PDF SPECIFICATION)                             */}
          {/* ========================================================================= */}
          {activeTab === 'date-wise' && (
            <div>
              {/* Date Filter Bar */}
              <div className="panel" style={{ padding: '14px 18px', background: '#ffffff', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '16px', display: 'flex', gap: '14px', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Calendar size={18} style={{ color: '#059669' }} />
                  <span style={{ fontSize: '14px', fontWeight: '800', color: '#0f172a' }}>Select Collection Date:</span>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="form-input"
                    style={{ width: '180px', fontWeight: '600' }}
                  />
                </div>
                <div style={{ fontSize: '13px', fontWeight: '700', color: '#0f172a' }}>
                  Total Day Receipts: <span style={{ color: '#16a34a', fontSize: '16px' }}>₹{totalDateWiseAmt.toLocaleString('en-IN')}</span> ({dateWisePayments.length} entries)
                </div>
              </div>

              {/* Printable Card Layout */}
              <div className="panel" style={{ background: '#ffffff', borderRadius: '8px', border: '2px solid #0f172a', padding: '24px' }}>
                <div style={{ background: '#059669', color: '#ffffff', padding: '8px 16px', textAlign: 'center', fontWeight: '900', fontSize: '16px', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: '20px' }}>
                  DATE WISE PAYMENT DETAILS
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: '700', fontSize: '13px', color: '#0f172a', marginBottom: '18px', borderBottom: '1px solid #e2e8f0', paddingBottom: '8px' }}>
                  <span>Listing Date: <u>{selectedDate}</u></span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <span>Total Amount Collected: <u style={{ color: '#16a34a' }}>₹{totalDateWiseAmt.toLocaleString('en-IN')}</u></span>
                    <button
                      type="button"
                      className="btn-secondary no-print"
                      onClick={() => window.print()}
                      style={{ padding: '4px 10px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                    >
                      <Printer size={13} />
                      <span>Print</span>
                    </button>
                  </div>
                </div>

                {dateWisePayments.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '40px 20px', color: '#64748b' }}>
                    <AlertCircle size={24} style={{ margin: '0 auto 8px', display: 'block', color: '#94a3b8' }} />
                    No fee receipts recorded on {selectedDate}.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    {dateWisePayments.map((p, idx) => (
                      <div
                        key={p.id}
                        style={{
                          border: '1.5px solid #0f172a',
                          borderRadius: '4px',
                          padding: '14px 16px',
                          background: '#ffffff',
                        }}
                      >
                        <div
                          className="ledger-summary-grid"
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '1.6fr 1.1fr 1.2fr 1.2fr 1.2fr',
                            gap: '12px',
                            borderBottom: '1px dashed #cbd5e1',
                            paddingBottom: '8px',
                            fontSize: '12.5px',
                            alignItems: 'baseline',
                          }}
                        >
                          <div>
                            <strong>{idx + 1}. Client Name :</strong>{' '}
                            <span style={{ fontWeight: '700', color: '#0f172a' }}>{p.clientName}</span>
                          </div>
                          <div>
                            <strong>Client ID:</strong>{' '}
                            <span style={{ fontWeight: '700', color: '#1d4ed8' }}>{p.clientId || '—'}</span>
                          </div>
                          <div>
                            <strong>Receipt No:</strong>{' '}
                            <span style={{ fontWeight: '700', color: '#059669' }}>{p.receiptNumber || p.id}</span>
                          </div>
                          <div>
                            <strong>Mode:</strong>{' '}
                            <span style={{ fontWeight: '600', color: '#334155' }}>{p.mode || 'Cash'}</span>
                          </div>
                          <div style={{ textAlign: 'right' }}>
                            <strong>Amount:</strong>{' '}
                            <span style={{ fontWeight: '800', color: '#16a34a', fontSize: '14px' }}>
                              ₹{Number(p.amount || 0).toLocaleString('en-IN')}
                            </span>
                          </div>
                        </div>

                        <div style={{ paddingTop: '8px', fontSize: '12px', display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                          <span><b>Case Docket:</b> {p.caseId} {p.reference ? `· Ref: ${p.reference}` : ''}</span>
                          <span><b>Remarks:</b> {p.remarks || 'Fee installment credited'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '36px', paddingTop: '16px', borderTop: '1px solid #0f172a' }}>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>
                    <strong>{OFFICE.name}</strong> · {OFFICE.address}
                  </div>
                  <div style={{ fontSize: '11px', fontWeight: '700', color: '#0f172a' }}>
                    Official Chambers Collection Statement
                  </div>
                </div>
              </div>
            </div>
          )}
          <DataImportModal
            isOpen={showImportModal}
            onClose={() => setShowImportModal(false)}
            entityKey={activeTab === 'payments' ? 'payments' : 'bills'}
            onImported={(count) =>
              showToast('success', `Successfully imported ${count} ${activeTab === 'payments' ? 'payment(s)' : 'bill(s)'}!`)
            }
          />
        </main>

      {/* ========================================================================= */}
      {/* MODAL 1: VIEW / PRINT BILL MODAL                                          */}
      {/* ========================================================================= */}
      {showBillModal && selectedBillForPrint && (
        <div className="mgmt-modal-overlay preview-overlay" onClick={() => setShowBillModal(false)}>
          <div className="mgmt-modal-box" onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: '650px', padding: '28px' }}>
            {/* Invoice Header */}
            <div style={{ textAlign: 'center', borderBottom: '2px solid #0f172a', paddingBottom: '16px', marginBottom: '20px' }}>
              <h2 style={{ margin: 0, fontSize: '20px', fontWeight: '900', color: '#0f172a', textTransform: 'uppercase' }}>
                {OFFICE.name}
              </h2>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#475569' }}>
                {OFFICE.address} · Phone: {OFFICE.phone} · Chambers: {OFFICE.chamber}
              </p>
              <div style={{ marginTop: '12px', display: 'inline-block', background: '#0f172a', color: '#ffffff', padding: '4px 16px', fontWeight: '800', fontSize: '13px', borderRadius: '4px' }}>
                FEE BILL &amp; CLAIM INVOICE
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', fontSize: '12.5px', marginBottom: '20px' }}>
              <div>
                <div><b>Billed To:</b> {selectedBillForPrint.clientName}</div>
                <div><b>Client ID:</b> {selectedBillForPrint.clientId}</div>
                <div><b>Case Docket:</b> {selectedBillForPrint.caseNumber || selectedBillForPrint.caseId}</div>
                <div><b>Court:</b> {selectedBillForPrint.courtName || 'Court of Civil / Criminal Judge'}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div><b>Bill No:</b> {selectedBillForPrint.billNumber}</div>
                <div><b>Bill Date:</b> {selectedBillForPrint.billDate}</div>
                <div><b>Status:</b> {Number(selectedBillForPrint.paidAmount || 0) + Number(selectedBillForPrint.writtenOff || 0) >= Number(selectedBillForPrint.totalBillAmount || 0) ? 'PAID' : 'DUE'}</div>
              </div>
            </div>

            {/* Invoice Line Items */}
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', marginBottom: '20px' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1.5px solid #0f172a' }}>
                  <th style={{ textAlign: 'left', padding: '8px' }}>Description</th>
                  <th style={{ textAlign: 'right', padding: '8px', width: '120px' }}>Amount (₹)</th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                  <td style={{ padding: '8px' }}>
                    <strong>Contract Fee / Retainer</strong>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>{selectedBillForPrint.description || 'Legal counsel'}</div>
                  </td>
                  <td style={{ textAlign: 'right', padding: '8px', fontWeight: '600' }}>
                    ₹{Number(selectedBillForPrint.contractAmount || 0).toLocaleString('en-IN')}
                  </td>
                </tr>
                {Number(selectedBillForPrint.additionalCharges || 0) > 0 && (
                  <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '8px' }}>Additional Court &amp; Drafting Charges</td>
                    <td style={{ textAlign: 'right', padding: '8px', fontWeight: '600' }}>
                      ₹{Number(selectedBillForPrint.additionalCharges || 0).toLocaleString('en-IN')}
                    </td>
                  </tr>
                )}
                {Number(selectedBillForPrint.discount || 0) > 0 && (
                  <tr style={{ borderBottom: '1px solid #e2e8f0', color: '#16a34a' }}>
                    <td style={{ padding: '8px' }}>Concession / Discount</td>
                    <td style={{ textAlign: 'right', padding: '8px', fontWeight: '600' }}>
                      -₹{Number(selectedBillForPrint.discount || 0).toLocaleString('en-IN')}
                    </td>
                  </tr>
                )}
                <tr style={{ borderTop: '2px solid #0f172a', fontWeight: '800' }}>
                  <td style={{ padding: '10px 8px', fontSize: '14px' }}>Total Bill Amount</td>
                  <td style={{ textAlign: 'right', padding: '10px 8px', fontSize: '15px', color: '#1e3a8a' }}>
                    ₹{Number(selectedBillForPrint.totalBillAmount || 0).toLocaleString('en-IN')}
                  </td>
                </tr>
                <tr>
                  <td style={{ padding: '6px 8px', fontSize: '12px', color: '#16a34a' }}>Amount Paid So Far</td>
                  <td style={{ textAlign: 'right', padding: '6px 8px', fontSize: '13px', color: '#16a34a', fontWeight: '700' }}>
                    ₹{Number(selectedBillForPrint.paidAmount || 0).toLocaleString('en-IN')}
                  </td>
                </tr>
                <tr>
                  <td style={{ padding: '6px 8px', fontSize: '12px', color: '#dc2626' }}>Balance Payable</td>
                  <td style={{ textAlign: 'right', padding: '6px 8px', fontSize: '13px', color: '#dc2626', fontWeight: '800' }}>
                    ₹{Math.max(0, Number(selectedBillForPrint.totalBillAmount || 0) - Number(selectedBillForPrint.paidAmount || 0) - Number(selectedBillForPrint.writtenOff || 0)).toLocaleString('en-IN')}
                  </td>
                </tr>
              </tbody>
            </table>

            {/* Signature Area */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: '36px', paddingTop: '16px', borderTop: '1px dashed #cbd5e1' }}>
              <div style={{ fontSize: '11px', color: '#64748b' }}>
                Terms: Fees payable upon receipt or before appearance date.
              </div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ borderTop: '1px solid #0f172a', width: '160px', paddingTop: '4px', fontSize: '12px', fontWeight: '700' }}>
                  Advocate Signature &amp; Seal
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '24px' }}>
              <button className="btn-secondary" onClick={() => setShowBillModal(false)}>Close</button>
              <button className="btn-primary" onClick={() => window.print()} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Printer size={14} /> Print Bill
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: VIEW / PRINT PAYMENT RECEIPT MODAL                               */}
      {/* ========================================================================= */}
      {showReceiptModal && selectedReceiptForPrint && (
        <div className="mgmt-modal-overlay preview-overlay" onClick={() => setShowReceiptModal(false)}>
          <div className="mgmt-modal-box" onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: '580px', padding: '26px' }}>
            <div style={{ textAlign: 'center', borderBottom: '2px solid #059669', paddingBottom: '14px', marginBottom: '18px' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: '900', color: '#0f172a', textTransform: 'uppercase' }}>
                {OFFICE.name}
              </h2>
              <p style={{ margin: '4px 0 0', fontSize: '11px', color: '#475569' }}>
                {OFFICE.address} · Phone: {OFFICE.phone}
              </p>
              <div style={{ marginTop: '10px', display: 'inline-block', background: '#059669', color: '#ffffff', padding: '3px 14px', fontWeight: '800', fontSize: '12px', borderRadius: '4px' }}>
                OFFICIAL PAYMENT RECEIPT
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', fontSize: '12px', marginBottom: '18px' }}>
              <div>
                <div><b>Receipt No:</b> {selectedReceiptForPrint.receiptNumber || selectedReceiptForPrint.id}</div>
                <div><b>Date:</b> {selectedReceiptForPrint.paymentDate}</div>
                <div><b>Client ID:</b> {selectedReceiptForPrint.clientId || '—'}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div><b>Case Docket:</b> {selectedReceiptForPrint.caseId}</div>
                <div><b>Mode:</b> {selectedReceiptForPrint.mode || 'Cash'}</div>
                {selectedReceiptForPrint.reference && <div><b>Txn Ref:</b> {selectedReceiptForPrint.reference}</div>}
              </div>
            </div>

            <div style={{ background: '#f8fafc', padding: '14px', borderRadius: '6px', border: '1px solid #e2e8f0', marginBottom: '18px', fontSize: '13px' }}>
              <p style={{ margin: '0 0 8px', color: '#334155' }}>
                Received with thanks from <strong>{selectedReceiptForPrint.clientName}</strong>:
              </p>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#ecfdf5', padding: '10px 14px', borderRadius: '6px', border: '1px solid #a7f3d0' }}>
                <span style={{ fontWeight: '700', color: '#065f46' }}>Sum of:</span>
                <span style={{ fontSize: '20px', fontWeight: '900', color: '#047857' }}>
                  ₹{Number(selectedReceiptForPrint.amount || 0).toLocaleString('en-IN')}
                </span>
              </div>
              <p style={{ margin: '8px 0 0', fontSize: '12px', color: '#64748b' }}>
                <b>Particulars:</b> {selectedReceiptForPrint.remarks || 'Fee installment towards legal counsel'}
              </p>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: '28px', paddingTop: '14px', borderTop: '1px dashed #cbd5e1' }}>
              <div style={{ fontSize: '11px', color: '#64748b' }}>
                Thank you for your trust in our counsel.
              </div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ borderTop: '1px solid #0f172a', width: '150px', paddingTop: '4px', fontSize: '11px', fontWeight: '700' }}>
                  Authorized Receiver
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
              <button className="btn-secondary" onClick={() => setShowReceiptModal(false)}>Close</button>
              <button className="btn-primary" onClick={() => window.print()} style={{ background: '#059669', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Printer size={14} /> Print Receipt
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: CONFIRM DELETE MODAL                                             */}
      {/* ========================================================================= */}
      {showDeleteModal && (
        <div className="mgmt-modal-overlay" onClick={() => setShowDeleteModal(false)}>
          <div className="mgmt-modal-box" onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: '420px', padding: '22px' }}>
            <h3 style={{ margin: '0 0 10px', fontSize: '16px', fontWeight: '800', color: '#dc2626' }}>
              Confirm Deletion
            </h3>
            <p style={{ fontSize: '13px', color: '#475569', margin: '0 0 18px', lineHeight: '1.5' }}>
              Are you sure you want to delete this {itemToDelete?.type}? Case balance and ledger entries will be updated automatically.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button className="btn-secondary" onClick={() => setShowDeleteModal(false)}>Cancel</button>
              <button className="btn-primary" onClick={confirmDelete} style={{ background: '#dc2626' }}>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}