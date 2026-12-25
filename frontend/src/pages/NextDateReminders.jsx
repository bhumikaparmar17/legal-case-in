import { localDate } from '../utils/localDate.js'
import { useState, useEffect, useRef, useMemo, Fragment } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  CalendarClock, Calendar, MessageSquare, Send, CheckCircle2,
  AlertCircle, ArrowLeft, ChevronRight, Search, Phone, User,
  Building2, Hash, Copy, Check, Clock, AlertTriangle, Printer,
  Plus, Edit3, Trash2, RefreshCw, X, Save, RotateCcw, Scale, FileText, ChevronDown, ChevronUp, History, Upload
} from 'lucide-react'
import Pagination from '../components/Pagination.jsx'
import DataImportModal from '../components/DataImportModal.jsx'
import PrintAdvocateHeader from '../components/PrintAdvocateHeader.jsx'
import { OFFICE } from '../data/menu.js'
import {
  getCases, getClients, saveCase, updateCase, deleteCase,
  getReminders, getAppearances, saveAppearance, onStorageUpdate, resolveServerId
} from '../services/storageService.js'
import { api } from '../services/api.js'
import './management.css'

export default function NextDateReminders() {
  const navigate = useNavigate()
  const causeListRef = useRef(null)
  const [cases, setCases] = useState(() => getCases())
  const [clients, setClients] = useState(() => getClients())
  const [reminders, setReminders] = useState(() => getReminders())
  const [appearances, setAppearances] = useState(() => getAppearances())
  const [expandedHistoryCaseId, setExpandedHistoryCaseId] = useState(null)
  const [activeFilter, setActiveFilter] = useState('all') // 'today' | 'upcoming' | 'overdue' | 'all'
  const selectFilterAndScroll = (filter) => {
    setActiveFilter(filter)
    setTimeout(() => {
      causeListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 50)
  }
  const [search, setSearch] = useState('')
  const [searchMode, setSearchMode] = useState('all') // 'all' | 'clientId' | 'caseNumber'
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [showImportModal, setShowImportModal] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [toast, setToast] = useState(null)
  const [copiedId, setCopiedId] = useState(null)

  // ---------------- Section 4: + New Entry Modal States ----------------
  const [showNewEntryModal, setShowNewEntryModal] = useState(false)
  const [newEntrySearchQuery, setNewEntrySearchQuery] = useState('')
  const [showCaseSelectorDropdown, setShowCaseSelectorDropdown] = useState(false)
  const [showCaseNumberDropdown, setShowCaseNumberDropdown] = useState(false)
  const initialNewEntryForm = {
    caseId: '',
    isExistingClient: false,
    clientId: '',
    clientName: '',
    phone: '',
    caseNumber: '',
    psCaseNumber: '',
    courtName: '',
    underSection: '',
    nextDate: localDate(),
    purpose: '',
    ppName: '',
    lc: '',
    tcc: '',
    notes: '',
  }
  const [newEntryForm, setNewEntryForm] = useState(initialNewEntryForm)
  const [newEntryErrors, setNewEntryErrors] = useState({})

  // ---------------- Section 5: Reminder Action Section States ----------------
  const [actionCase, setActionCase] = useState(null)
  const reminderActionRef = useRef(null)

  // Three Editable Fields inside Reminder Action
  const [editingCourt, setEditingCourt] = useState(false)
  const [editCourtVal, setEditCourtVal] = useState('')
  const [editingPP, setEditingPP] = useState(false)
  const [editPPVal, setEditPPVal] = useState('')
  const [editingOtherCase, setEditingOtherCase] = useState(false)
  const [editOtherCaseVal, setEditOtherCaseVal] = useState('')

  // Quick Date Reschedule Modal
  const [rescheduleCase, setRescheduleCase] = useState(null)
  const [newNextDate, setNewNextDate] = useState('')
  const [newPurpose, setNewPurpose] = useState('')

  // Edit Previous Hearing History Modal
  const [editingHistoryItem, setEditingHistoryItem] = useState(null)
  const [historyEditForm, setHistoryEditForm] = useState({
    nextDate: '',
    purpose: '',
    courtName: '',
    ppName: '',
    notes: '',
  })
  const [savingHistoryEdit, setSavingHistoryEdit] = useState(false)

  // Delete Confirmation Modal
  const [deleteConfirmCase, setDeleteConfirmCase] = useState(null)

  useEffect(() => {
    // Live API fetch on mount -> registered in Network tab
    api.getCases().then((data) => {
      if (Array.isArray(data)) setCases(data)
    }).catch(() => {})

    api.getClients().then((data) => {
      if (Array.isArray(data)) setClients(data)
    }).catch(() => {})

    api.getReminders().then((data) => {
      if (Array.isArray(data)) setReminders(data)
    }).catch(() => {})

    return onStorageUpdate(() => {
      setCases(getCases())
      setClients(getClients())
      setReminders(getReminders())
      setAppearances(getAppearances())
    })
  }, [])

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 3500)
      return () => clearTimeout(timer)
    }
  }, [toast])

  const showToast = (type, message) => setToast({ type, message })

  const todayStr = localDate()

  // Classify cases by appearance date
  const todayCases = useMemo(() => cases.filter((c) => c.nextDate === todayStr), [cases, todayStr])
  const upcomingCases = useMemo(
    () => cases.filter((c) => c.nextDate && c.nextDate > todayStr).sort((a, b) => a.nextDate.localeCompare(b.nextDate)),
    [cases, todayStr]
  )
  const overdueCases = useMemo(
    () => cases.filter((c) => c.nextDate && c.nextDate < todayStr).sort((a, b) => b.nextDate.localeCompare(a.nextDate)),
    [cases, todayStr]
  )

  const displayedCases = useMemo(() => {
    if (activeFilter === 'today') return todayCases
    if (activeFilter === 'upcoming') return upcomingCases
    if (activeFilter === 'overdue') return overdueCases
    return cases
  }, [activeFilter, todayCases, upcomingCases, overdueCases, cases])

  // Build case-wise previous hearing history map from MySQL casenext (reminders) + local appearances
  const caseHistoryMap = useMemo(() => {
    const byCase = new Map()
    const addRecord = (caseIdRaw, rec) => {
      const cid = String(caseIdRaw || '').trim()
      const date = String(rec.date || '').trim()
      if (!cid || !date) return
      if (!byCase.has(cid)) byCase.set(cid, new Map())
      const dateMap = byCase.get(cid)
      const existing = dateMap.get(date)
      const purpose = String(rec.purpose || '').trim()
      const courtName = String(rec.courtName || '').trim()
      const ppName = String(rec.ppName || '').trim()
      const notes = String(rec.notes || '').trim()

      if (!existing) {
        dateMap.set(date, {
          date,
          purpose: purpose || 'Court appearance',
          courtName,
          ppName,
          notes,
          reminderId: rec.reminderId || '',
          appearanceId: rec.appearanceId || '',
        })
      } else {
        // Merge non-empty details if duplicate date exists
        dateMap.set(date, {
          date,
          purpose:
            existing.purpose && existing.purpose !== 'Court appearance'
              ? existing.purpose
              : purpose || existing.purpose || 'Court appearance',
          courtName: existing.courtName || courtName,
          ppName: existing.ppName || ppName,
          notes: existing.notes || notes,
          reminderId: existing.reminderId || rec.reminderId || '',
          appearanceId: existing.appearanceId || rec.appearanceId || '',
        })
      }
    }

    reminders.forEach((r) => {
      addRecord(r.caseId, {
        date: r.nextDate || r.hearingDate || r.date,
        purpose: r.for || r.stage || r.reasons || r.purpose,
        courtName: r.courtName,
        ppName: r.ppName,
        notes: r.notes || r.otherAc,
        reminderId: r.id ? String(r.id) : '',
      })
    })

    appearances.forEach((a) => {
      addRecord(a.caseId, {
        date: a.appearanceDate || a.nextDate,
        purpose: a.purpose || a.for,
        courtName: a.courtName,
        ppName: a.ppName,
        notes: a.notes || a.otherCaseNumber,
        appearanceId: a.id ? String(a.id) : '',
      })
    })

    const result = {}
    cases.forEach((cs) => {
      const cid = String(cs.id || '').trim()
      if (!cid) return
      const dateMap = byCase.get(cid)
      if (!dateMap) {
        result[cid] = []
        return
      }
      const currentNext = String(cs.nextDate || '').trim()
      result[cid] = Array.from(dateMap.values())
        .filter((entry) => entry.date !== currentNext)
        .sort((a, b) => a.date.localeCompare(b.date))
    })
    return result
  }, [cases, reminders, appearances])

  const matchesSearchQuery = (c, q, mode) => {
    if (!q) return true
    if (mode === 'clientId') {
      return c.clientId !== undefined && c.clientId !== null && String(c.clientId).toLowerCase().includes(q)
    }
    if (mode === 'caseNumber') {
      return (
        (c.caseNumber && c.caseNumber.toLowerCase().includes(q)) ||
        (c.caseNo && c.caseNo.toLowerCase().includes(q)) ||
        (c.id && String(c.id).toLowerCase().includes(q))
      )
    }
    return (
      (c.clientId !== undefined && c.clientId !== null && String(c.clientId).toLowerCase().includes(q)) ||
      (c.clientName && c.clientName.toLowerCase().includes(q)) ||
      (c.caseNumber && c.caseNumber.toLowerCase().includes(q)) ||
      (c.caseNo && c.caseNo.toLowerCase().includes(q)) ||
      (c.courtName && c.courtName.toLowerCase().includes(q)) ||
      (c.phone && c.phone.includes(q)) ||
      (c.id && String(c.id).toLowerCase().includes(q)) ||
      (c.purpose && c.purpose.toLowerCase().includes(q)) ||
      (c.nextFor && c.nextFor.toLowerCase().includes(q)) ||
      (c.ppName && c.ppName.toLowerCase().includes(q)) ||
      (c.psCaseNumber && c.psCaseNumber.toLowerCase().includes(q))
    )
  }

  const filteredCases = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return displayedCases
    return displayedCases.filter((c) => matchesSearchQuery(c, q, searchMode))
  }, [displayedCases, search, searchMode])

  const paginatedCases = useMemo(() => {
    return filteredCases.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  }, [filteredCases, currentPage, pageSize])

  // Format WhatsApp Message
  const buildReminderMessage = (cs) => {
    const advocate = cs.advocateName || OFFICE.name
    return `COURT APPEARANCE NOTICE:\nDear ${cs.clientName},\nThis is a court appearance notification from the Chambers of Adv. ${advocate}.\n\nCase No: ${cs.caseNumber}\nCourt: ${cs.courtName}\nAppearance Date: ${cs.nextDate}\nPurpose: ${cs.nextFor || cs.purpose || 'Court appearance'}\nPP Name: ${cs.ppName || 'N/A'}\n\nPlease reach chambers or court premises by 10:30 AM with all relevant briefs and papers.\nChambers: ${OFFICE.address}`
  }

  // Open WhatsApp Click-to-Chat
  const handleSendWhatsApp = (cs) => {
    const cleanPhone = String(cs.phone || '').replace(/[\s-+]/g, '')
    if (!cleanPhone || cleanPhone.length < 10) {
      showToast('error', 'Client mobile number is missing or invalid.')
      return
    }

    const message = buildReminderMessage(cs)
    const encoded = encodeURIComponent(message)
    const phoneWithCountry = cleanPhone.startsWith('91') ? cleanPhone : `91${cleanPhone}`
    const waUrl = `https://wa.me/${phoneWithCountry}?text=${encoded}`

    window.open(waUrl, '_blank')
    showToast('success', `WhatsApp click-to-chat launched for ${cs.clientName}!`)
  }

  // Copy Message to Clipboard
  const handleCopyMessage = (cs) => {
    const message = buildReminderMessage(cs)
    navigator.clipboard.writeText(message)
    setCopiedId(cs.id)
    showToast('info', `Appearance notice text copied to clipboard!`)
    setTimeout(() => setCopiedId(null), 2500)
  }

  // Reschedule Appearance Date
  const handleOpenReschedule = (cs) => {
    setRescheduleCase(cs)
    setNewNextDate(cs.nextDate || '')
    setNewPurpose(cs.nextFor || cs.purpose || '')
  }

  const handleSaveReschedule = (e) => {
    e.preventDefault()
    if (!newNextDate) {
      showToast('error', 'Please choose an appearance date.')
      return
    }

    try {
      const prevDate = rescheduleCase.nextDate
      const prevPurpose = rescheduleCase.nextFor || rescheduleCase.purpose
      const updated = updateCase(rescheduleCase.id, {
        nextDate: newNextDate,
        nextFor: newPurpose || prevPurpose,
      })
      setCases(getCases())
      setReminders((prev) => {
        const nextList = [...prev]
        const cid = String(rescheduleCase.id)
        if (prevDate && !nextList.some((r) => String(r.caseId) === cid && r.nextDate === prevDate)) {
          nextList.push({
            id: `local-prev-${cid}-${prevDate}`,
            caseId: cid,
            nextDate: prevDate,
            for: prevPurpose || 'Court appearance',
            courtName: rescheduleCase.courtName || '',
            ppName: rescheduleCase.ppName || '',
            notes: rescheduleCase.notes || '',
          })
        }
        if (newNextDate && !nextList.some((r) => String(r.caseId) === cid && r.nextDate === newNextDate)) {
          nextList.push({
            id: `local-next-${cid}-${newNextDate}`,
            caseId: cid,
            nextDate: newNextDate,
            for: newPurpose || prevPurpose || 'Court appearance',
            courtName: rescheduleCase.courtName || '',
            ppName: rescheduleCase.ppName || '',
            notes: rescheduleCase.notes || '',
          })
        }
        return nextList
      })
      setTimeout(() => {
        api.getReminders().then((data) => {
          if (Array.isArray(data)) setReminders(data)
        }).catch(() => {})
      }, 500)
      showToast('success', `Appearance date updated to ${newNextDate} for ${rescheduleCase.caseNumber}!`)
      setRescheduleCase(null)
      if (actionCase && actionCase.id === rescheduleCase.id) {
        setActionCase(updated)
      }
    } catch (err) {
      showToast('error', err.message || 'Failed to update appearance date.')
    }
  }

  const handleOpenEditHistory = (cs, h) => {
    setEditingHistoryItem({
      caseObj: cs,
      originalDate: h.date,
      reminderId: h.reminderId || '',
      appearanceId: h.appearanceId || '',
    })
    setHistoryEditForm({
      nextDate: h.date || '',
      purpose: h.purpose || '',
      courtName: h.courtName || cs.courtName || '',
      ppName: h.ppName || '',
      notes: h.notes || '',
    })
  }

  const handleSaveEditHistory = async (e) => {
    e.preventDefault()
    if (!editingHistoryItem || !historyEditForm.nextDate) {
      showToast('error', 'Please choose a valid hearing date.')
      return
    }
    setSavingHistoryEdit(true)
    try {
      const { caseObj, originalDate, reminderId, appearanceId } = editingHistoryItem
      const payload = {
        nextDate: historyEditForm.nextDate,
        for: historyEditForm.purpose.trim(),
        courtName: historyEditForm.courtName.trim(),
        ppName: historyEditForm.ppName.trim(),
        notes: historyEditForm.notes.trim(),
        otherAc: historyEditForm.notes.trim(),
      }

      const isServerReminder = reminderId && !String(reminderId).startsWith('local-')
      let updatedReminder = null
      if (isServerReminder) {
        const serverReminderId = await resolveServerId('reminder', reminderId)
        if (!serverReminderId) throw new Error('This hearing was never saved to the database.')
        updatedReminder = await api.updateReminder(serverReminderId, payload)
      } else {
        const serverCaseId = await resolveServerId('case', caseObj.id)
        if (!serverCaseId) throw new Error('This case was never saved to the database.')
        updatedReminder = await api.createReminder({
          caseId: serverCaseId,
          clientName: caseObj.clientName,
          phone: caseObj.phone,
          caseNo: caseObj.caseNumber,
          ...payload,
        })
      }

      // Update local reminders state & localStorage immediately
      setReminders((prev) => {
        const cid = String(caseObj.id)
        const idx = prev.findIndex(
          (r) =>
            (reminderId && String(r.id) === String(reminderId)) ||
            (String(r.caseId) === cid && (r.nextDate || r.hearingDate || r.date) === originalDate)
        )
        const nextEntry = updatedReminder || {
          id: reminderId || `local-edit-${cid}-${historyEditForm.nextDate}`,
          caseId: cid,
          nextDate: historyEditForm.nextDate,
          hearingDate: historyEditForm.nextDate,
          date: historyEditForm.nextDate,
          for: payload.for,
          stage: payload.for,
          reasons: payload.for,
          courtName: payload.courtName,
          ppName: payload.ppName,
          notes: payload.notes,
          otherAc: payload.otherAc,
        }
        const nextArr =
          idx !== -1
            ? prev.map((item, i) => (i === idx ? { ...item, ...nextEntry } : item))
            : [nextEntry, ...prev]
        try {
          localStorage.setItem('legalcase_reminders', JSON.stringify(nextArr))
        } catch {
          /* ignore */
        }
        return nextArr
      })

      // Update localStorage appearances if present
      if (appearanceId) {
        const nextApps = appearances.map((a) =>
          String(a.id) === String(appearanceId)
            ? {
                ...a,
                appearanceDate: historyEditForm.nextDate,
                nextDate: historyEditForm.nextDate,
                purpose: payload.for,
                courtName: payload.courtName,
                ppName: payload.ppName,
                notes: payload.notes,
              }
            : a
        )
        setAppearances(nextApps)
        try {
          localStorage.setItem('legalcase_appearances', JSON.stringify(nextApps))
        } catch {
          /* ignore */
        }
      }

      api.getReminders().then((data) => {
        if (Array.isArray(data)) setReminders(data)
      }).catch(() => {})

      showToast('success', `Previous hearing history updated for ${caseObj.caseNumber || `Case #${caseObj.id}`}!`)
      setEditingHistoryItem(null)
    } catch (err) {
      showToast('error', err.message || 'Failed to update hearing history.')
    } finally {
      setSavingHistoryEdit(false)
    }
  }

  // ---------------- Section 5: Reminder Action Open & In-place Editing ----------------
  const handleOpenReminderAction = (cs) => {
    setActionCase(cs)
    setEditingCourt(false)
    setEditingPP(false)
    setEditingOtherCase(false)
    setTimeout(() => {
      if (reminderActionRef.current) {
        reminderActionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    }, 100)
  }

  const handleStartEditCourt = () => {
    setEditCourtVal(actionCase.courtName || '')
    setEditingCourt(true)
  }

  const handleSaveCourt = () => {
    if (!editCourtVal.trim()) {
      showToast('error', 'Court Name cannot be blank.')
      return
    }
    try {
      const updated = updateCase(actionCase.id, { courtName: editCourtVal.trim() })
      setActionCase(updated)
      setCases(getCases())
      setEditingCourt(false)
      showToast('success', `Court Name updated to "${editCourtVal.trim()}"!`)
    } catch (err) {
      showToast('error', err.message || 'Failed to update Court Name.')
    }
  }

  const handleStartEditPP = () => {
    setEditPPVal(actionCase.ppName || '')
    setEditingPP(true)
  }

  const handleSavePP = () => {
    try {
      const updated = updateCase(actionCase.id, { ppName: editPPVal.trim() })
      setActionCase(updated)
      setCases(getCases())
      setEditingPP(false)
      showToast('success', `PP Name updated to "${editPPVal.trim()}"!`)
    } catch (err) {
      showToast('error', err.message || 'Failed to update PP Name.')
    }
  }

  const handleStartEditOtherCase = () => {
    setEditOtherCaseVal(actionCase.otherCaseNumber || actionCase.psCaseNumber || '')
    setEditingOtherCase(true)
  }

  const handleSaveOtherCase = () => {
    try {
      const updated = updateCase(actionCase.id, {
        otherCaseNumber: editOtherCaseVal.trim(),
        psCaseNumber: editOtherCaseVal.trim(),
      })
      setActionCase(updated)
      setCases(getCases())
      setEditingOtherCase(false)
      showToast('success', `Other Case No. updated to "${editOtherCaseVal.trim()}"!`)
    } catch (err) {
      showToast('error', err.message || 'Failed to update Other Case No.')
    }
  }

  // ---------------- Section 4: + New Entry Form Handlers ----------------
  const handleSelectCaseForNewEntry = (cs) => {
    const clientPool = clients.length > 0 ? clients : getClients()
    const matchedClient = clientPool.find(
      (c) => String(c.id).toLowerCase() === String(cs.clientId || '').toLowerCase()
    )
    const caseNoVal = cs.caseNumber || cs.caseNo || ''
    const psCaseVal = cs.psCaseNumber || cs.psCaseNo || cs.otherCaseNumber || ''
    const purposeVal = cs.nextFor || cs.caseFor || cs.for || cs.purpose || 'Court appearance'
    setNewEntryForm({
      caseId: cs.id,
      isExistingClient: true,
      clientId: cs.clientId || matchedClient?.id || '',
      clientName: cs.clientName || matchedClient?.name || '',
      phone: cs.phone || matchedClient?.phone || '',
      caseNumber: caseNoVal,
      psCaseNumber: psCaseVal,
      courtName: cs.courtName || '',
      underSection: cs.underSection || cs.us || '',
      nextDate: cs.nextDate || localDate(),
      purpose: purposeVal,
      ppName: cs.ppName || '',
      lc: cs.lc || cs.lcName || '',
      tcc: cs.tcc || '',
      notes: cs.notes || cs.caseDetails || '',
    })
    setNewEntryErrors({})
    setNewEntrySearchQuery('')
    setShowCaseSelectorDropdown(false)
    showToast('info', `Populated details from ${caseNoVal ? `Case ${caseNoVal}` : `Client ${cs.clientId || ''}`} (${cs.clientName || matchedClient?.name || ''})`)
  }

  const handleClientIdAutoFill = (rawId) => {
    const trimmed = String(rawId || '').trim()
    if (!trimmed) {
      setNewEntryForm((p) => ({
        ...p,
        clientId: rawId,
        caseId: '',
        isExistingClient: false,
      }))
      return
    }

    const lower = trimmed.toLowerCase()
    const clientPool = clients.length > 0 ? clients : getClients()
    const casePool = cases.length > 0 ? cases : getCases()
    const matchedClient = clientPool.find(
      (c) => String(c.id || '').trim().toLowerCase() === lower
    )
    const matchedCase = casePool.find(
      (cs) => String(cs.clientId || '').trim().toLowerCase() === lower
    )

    if (matchedCase) {
      const caseNoVal = matchedCase.caseNumber || matchedCase.caseNo || ''
      const psCaseVal = matchedCase.psCaseNumber || matchedCase.psCaseNo || matchedCase.otherCaseNumber || ''
      const purposeVal = matchedCase.nextFor || matchedCase.caseFor || matchedCase.for || matchedCase.purpose || 'Court appearance'
      setNewEntryForm((p) => ({
        ...p,
        caseId: matchedCase.id,
        isExistingClient: true,
        clientId: rawId,
        clientName: matchedCase.clientName || matchedClient?.name || '',
        phone: matchedCase.phone || matchedClient?.phone || '',
        caseNumber: caseNoVal,
        psCaseNumber: psCaseVal,
        courtName: matchedCase.courtName || '',
        underSection: matchedCase.underSection || matchedCase.us || '',
        nextDate: matchedCase.nextDate || localDate(),
        purpose: purposeVal,
        ppName: matchedCase.ppName || '',
        lc: matchedCase.lc || matchedCase.lcName || '',
        tcc: matchedCase.tcc || '',
        notes: matchedCase.notes || matchedCase.caseDetails || '',
      }))
      setNewEntryErrors({})
      return
    }

    if (matchedClient) {
      setNewEntryForm((p) => ({
        ...p,
        caseId: '',
        isExistingClient: true,
        clientId: rawId,
        clientName: matchedClient.name || '',
        phone: matchedClient.phone || '',
      }))
      setNewEntryErrors({})
      return
    }

    setNewEntryForm((p) => ({
      ...p,
      clientId: rawId,
      caseId: '',
      isExistingClient: false,
    }))
  }

  const handleConfirmDeleteSchedule = (e) => {
    e.preventDefault()
    if (!deleteConfirmCase) return
    const label = deleteConfirmCase.caseNumber || deleteConfirmCase.caseNo || `Entry #${deleteConfirmCase.id}`
    try {
      deleteCase(deleteConfirmCase.id)
      setCases(getCases())
      if (actionCase && String(actionCase.id) === String(deleteConfirmCase.id)) {
        setActionCase(null)
      }
      setDeleteConfirmCase(null)
      showToast('success', `Deleted schedule entry "${label}"!`)
    } catch (err) {
      showToast('error', err.message || 'Failed to delete schedule entry.')
    }
  }

  const handleClearNextDateOnly = () => {
    if (!deleteConfirmCase) return
    const label = deleteConfirmCase.caseNumber || deleteConfirmCase.caseNo || `Entry #${deleteConfirmCase.id}`
    try {
      const updated = updateCase(deleteConfirmCase.id, {
        nextDate: '',
        clearNextDate: true,
      })
      setCases(getCases())
      setTimeout(() => {
        api.getReminders().then((data) => {
          if (Array.isArray(data)) setReminders(data)
        }).catch(() => {})
      }, 500)
      if (actionCase && String(actionCase.id) === String(deleteConfirmCase.id)) {
        setActionCase(updated)
      }
      setDeleteConfirmCase(null)
      showToast('success', `Cleared appearance date for "${label}" (Case Master record kept)!`)
    } catch (err) {
      showToast('error', err.message || 'Failed to clear appearance date.')
    }
  }

  const handleRefreshRecords = async () => {
    setIsRefreshing(true)
    setSearch('')
    setSearchMode('all')
    setActiveFilter('all')
    setCurrentPage(1)
    try {
      const [freshCases, freshClients] = await Promise.all([
        api.getCases().catch(() => null),
        api.getClients().catch(() => null),
      ])
      if (Array.isArray(freshCases)) setCases(freshCases)
      else setCases(getCases())
      if (Array.isArray(freshClients)) setClients(freshClients)
      else setClients(getClients())
      showToast('success', 'Records refreshed from database!')
    } finally {
      setIsRefreshing(false)
    }
  }

  const handleSaveNewEntry = (e) => {
    e.preventDefault()
    const errs = {}
    if (!newEntryForm.clientName.trim()) errs.clientName = 'Client Name is required'
    if (!newEntryForm.caseNumber.trim()) errs.caseNumber = 'Case Number is required'
    if (!newEntryForm.courtName.trim()) errs.courtName = 'Court Name is required'
    if (!newEntryForm.nextDate) errs.nextDate = 'Appearance Date is required'

    if (Object.keys(errs).length > 0) {
      setNewEntryErrors(errs)
      showToast('error', 'Please resolve all required fields.')
      return
    }

    try {
      let targetCase = newEntryForm.caseId ? cases.find((c) => c.id === newEntryForm.caseId) : null
      // Typed (not selected) case: the same Case Number AND Court means it already exists
      const sameText = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()
      let matchedByNumber = false
      if (!targetCase) {
        targetCase = cases.find((c) =>
          sameText(c.caseNumber || c.caseNo, newEntryForm.caseNumber) && sameText(c.courtName, newEntryForm.courtName)
        )
        matchedByNumber = Boolean(targetCase)
      }

      let finalCaseId = targetCase ? targetCase.id : null
      let finalClientId = targetCase ? targetCase.clientId : newEntryForm.clientId

      if (targetCase && matchedByNumber) {
        // Only add the hearing: a short New Entry form must not overwrite the case's saved details
        updateCase(targetCase.id, {
          nextDate: newEntryForm.nextDate,
          nextFor: newEntryForm.purpose || 'Court appearance',
          ...(newEntryForm.ppName && { ppName: newEntryForm.ppName }),
          ...(newEntryForm.notes && !(targetCase.caseDetails || targetCase.notes) && { notes: newEntryForm.notes }),
        })
      } else if (targetCase) {
        // Update existing case - preserve registered client name & phone
        const lockedClientName = newEntryForm.caseId ? (targetCase.clientName || newEntryForm.clientName) : newEntryForm.clientName
        const lockedPhone = newEntryForm.caseId ? (targetCase.phone ?? newEntryForm.phone) : newEntryForm.phone
        updateCase(targetCase.id, {
          clientName: lockedClientName,
          phone: lockedPhone,
          caseNumber: newEntryForm.caseNumber,
          courtName: newEntryForm.courtName,
          nextDate: newEntryForm.nextDate,
          nextFor: newEntryForm.purpose || targetCase.nextFor || 'Court appearance',
          psCaseNumber: newEntryForm.psCaseNumber,
          ppName: newEntryForm.ppName,
          notes: newEntryForm.notes,
        })
        finalCaseId = targetCase.id
        finalClientId = targetCase.clientId
      } else {
        const saved = saveCase({
          ...newEntryForm,
          clientId: finalClientId,
          caseDetails: newEntryForm.notes || '',
          caseNo: newEntryForm.caseNumber.trim(),
          psCaseNo: newEntryForm.psCaseNumber,
          caseFor: newEntryForm.purpose,
          nextFor: newEntryForm.purpose,
          lcName: newEntryForm.lc,
        })
        finalCaseId = saved.id
        finalClientId = saved.clientId
      }

      // Record separate appearance history entry for date-wise searching
      saveAppearance({
        caseId: finalCaseId,
        clientId: finalClientId,
        clientName: newEntryForm.clientName,
        phone: newEntryForm.phone,
        caseNumber: newEntryForm.caseNumber,
        courtName: newEntryForm.courtName,
        appearanceDate: newEntryForm.nextDate,
        purpose: newEntryForm.purpose || 'Court appearance',
        ppName: newEntryForm.ppName || '',
        otherCaseNumber: newEntryForm.psCaseNumber || '',
        notes: newEntryForm.notes || '',
      })

      setCases(getCases())
      setAppearances(getAppearances())
      setTimeout(() => {
        api.getReminders().then((data) => {
          if (Array.isArray(data)) setReminders(data)
        }).catch(() => {})
      }, 500)
      showToast('success', `Saved appearance entry for Case ${newEntryForm.caseNumber} on ${newEntryForm.nextDate}!`)
      setShowNewEntryModal(false)
      setNewEntryForm(initialNewEntryForm)
      setNewEntryErrors({})
      setNewEntrySearchQuery('')
    } catch (err) {
      showToast('error', err.message || 'Failed to save case entry.')
    }
  }

  const matchedNewEntryCases = useMemo(() => {
    if (!showCaseSelectorDropdown) return []
    const q = (newEntrySearchQuery || '').trim().toLowerCase()
    return cases
      .filter((cs) => {
        const cNo = (cs.caseNumber || cs.caseNo || '').toLowerCase()
        return (
          !q ||
          cs.clientName?.toLowerCase().includes(q) ||
          String(cs.clientId || '').toLowerCase().includes(q) ||
          cNo.includes(q) ||
          cs.courtName?.toLowerCase().includes(q)
        )
      })
      .slice(0, 40)
  }, [cases, newEntrySearchQuery, showCaseSelectorDropdown])

  const clientCasesForSelectedId = useMemo(() => {
    const enteredId = String(newEntryForm.clientId || '').trim().toLowerCase()
    if (!enteredId) return []
    return cases.filter(
      (cs) => String(cs.clientId || '').trim().toLowerCase() === enteredId
    )
  }, [cases, newEntryForm.clientId])

  const isRegisteredClientLocked = Boolean(newEntryForm.caseId || newEntryForm.isExistingClient)

  return (
    <>

        <main className="dash mgmt-page">
          <div className="crumbs">
            <button className="crumbs-link" onClick={() => navigate('/dashboard')}>
              <ArrowLeft size={13} />
              <span>Dashboard</span>
            </button>
            <ChevronRight size={12} className="crumbs-sep" />
            <span className="crumbs-muted">Operations</span>
            <ChevronRight size={12} className="crumbs-sep" />
            <b className="crumbs-active">Case Next Entry &amp; Appearance Reminders</b>
          </div>

          <div className="mgmt-header">
            <div className="mgmt-header-left">
              <span className="mgmt-icon-badge" style={{ background: '#f5f3ff', color: '#7c3aed', border: '1px solid #ddd6fe' }}>
                <CalendarClock size={20} strokeWidth={2.2} />
              </span>
              <div>
                <div className="mgmt-tag-row">
                  <span className="tag-violet">Case Next Entry &amp; Reminders</span>
                  <span className="tag-muted">{cases.length} Listed Dockets</span>
                </div>
                <h1 className="mgmt-title">Case Next Entry &amp; Appearance Schedule</h1>
                <p className="mgmt-desc">Manage judicial appearance dates, view date-wise register &amp; execute reminder actions</p>
              </div>
            </div>
            <div className="mgmt-header-actions">
              <button
                type="button"
                className="btn-secondary btn-import"
                onClick={() => setShowImportModal(true)}
                title="Import appearance dates from Excel / CSV"
              >
                <Upload size={14} />
                <span>Import</span>
              </button>
              {/* Section 4: Prominently Placed + New Entry Button */}
              <button
                className="btn-primary"
                onClick={() => {
                  setNewEntryForm(initialNewEntryForm)
                  setNewEntryErrors({})
                  setShowNewEntryModal(true)
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}
              >
                <Plus size={15} strokeWidth={2.4} />
                <span>New Entry</span>
              </button>

              <button className="btn-secondary" onClick={() => window.print()}>
                <Printer size={14} />
                <span>Print Cause List</span>
              </button>
              <button className="btn-secondary" onClick={() => navigate('/dashboard')}>
                <ArrowLeft size={14} />
                <span>Dashboard</span>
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

          {/* 4 Interactive Filter Tabs Strip */}
          <div className="no-print" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px', marginBottom: '12px' }}>
            <button
              type="button"
              className="panel"
              style={{
                padding: '14px 16px',
                textAlign: 'left',
                border: activeFilter === 'today' ? '2px solid #2563eb' : '1px solid #e2e8f0',
                background: activeFilter === 'today' ? '#eff6ff' : '#ffffff',
                cursor: 'pointer',
                borderRadius: '8px',
              }}
              onClick={() => selectFilterAndScroll('today')}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', textTransform: 'uppercase', fontWeight: '700', color: '#1e40af' }}>Today's Listings</span>
                <Clock size={16} color="#2563eb" />
              </div>
              <div style={{ fontSize: '22px', fontWeight: '800', color: '#1d4ed8', marginTop: '4px' }}>
                {todayCases.length} Hearings
              </div>
              <small style={{ color: '#64748b', fontSize: '11px' }}>Listed for today ({todayStr})</small>
            </button>

            <button
              type="button"
              className="panel"
              style={{
                padding: '14px 16px',
                textAlign: 'left',
                border: activeFilter === 'upcoming' ? '2px solid #16a34a' : '1px solid #e2e8f0',
                background: activeFilter === 'upcoming' ? '#f0fdf4' : '#ffffff',
                cursor: 'pointer',
                borderRadius: '8px',
              }}
              onClick={() => selectFilterAndScroll('upcoming')}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', textTransform: 'uppercase', fontWeight: '700', color: '#15803d' }}>Upcoming Hearings</span>
                <Calendar size={16} color="#16a34a" />
              </div>
              <div style={{ fontSize: '22px', fontWeight: '800', color: '#16a34a', marginTop: '4px' }}>
                {upcomingCases.length} Hearings
              </div>
              <small style={{ color: '#64748b', fontSize: '11px' }}>Scheduled for future dates</small>
            </button>

            <button
              type="button"
              className="panel"
              style={{
                padding: '14px 16px',
                textAlign: 'left',
                border: activeFilter === 'overdue' ? '2px solid #dc2626' : '1px solid #e2e8f0',
                background: activeFilter === 'overdue' ? '#fef2f2' : '#ffffff',
                cursor: 'pointer',
                borderRadius: '8px',
              }}
              onClick={() => selectFilterAndScroll('overdue')}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', textTransform: 'uppercase', fontWeight: '700', color: '#b91c1c' }}>Past / Need Next Date</span>
                <AlertTriangle size={16} color="#dc2626" />
              </div>
              <div style={{ fontSize: '22px', fontWeight: '800', color: '#dc2626', marginTop: '4px' }}>
                {overdueCases.length} Cases
              </div>
              <small style={{ color: '#64748b', fontSize: '11px' }}>Hearing passed, needs next date</small>
            </button>

            <button
              type="button"
              className="panel"
              style={{
                padding: '14px 16px',
                textAlign: 'left',
                border: activeFilter === 'all' ? '2px solid #7c3aed' : '1px solid #e2e8f0',
                background: activeFilter === 'all' ? '#f5f3ff' : '#ffffff',
                cursor: 'pointer',
                borderRadius: '8px',
              }}
              onClick={() => selectFilterAndScroll('all')}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', textTransform: 'uppercase', fontWeight: '700', color: '#6d28d9' }}>All Court Dockets</span>
                <CalendarClock size={16} color="#7c3aed" />
              </div>
              <div style={{ fontSize: '22px', fontWeight: '800', color: '#7c3aed', marginTop: '4px' }}>
                {cases.length} Total
              </div>
              <small style={{ color: '#64748b', fontSize: '11px' }}>Entire practice cause list</small>
            </button>
          </div>

          {/* Search Bar */}
          <div className="panel no-print" style={{ padding: '10px 14px', background: '#ffffff', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '12px' }}>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                value={searchMode}
                onChange={(e) => {
                  setSearchMode(e.target.value)
                  setCurrentPage(1)
                }}
                className="form-input"
                style={{ width: '140px', fontWeight: '600', fontSize: '12.5px', cursor: 'pointer', background: '#f8fafc' }}
                title="Choose search filter type"
              >
                <option value="all">All Fields</option>
                <option value="clientId">Client ID</option>
                <option value="caseNumber">Case No.</option>
              </select>

              <div style={{ position: 'relative', flex: 1, minWidth: '220px' }}>
                <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                <input
                  type="text"
                  placeholder={
                    searchMode === 'clientId'
                      ? 'Enter Client ID (e.g. 1604)...'
                      : searchMode === 'caseNumber'
                        ? 'Enter Case Number (e.g. CR-234/456)...'
                        : 'Search by Client ID, Case No., client name, mobile number, court, PP Name...'
                  }
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value)
                    setCurrentPage(1)
                  }}
                  className="form-input"
                  style={{ paddingLeft: '32px' }}
                />
              </div>

              <button
                type="button"
                className="btn-secondary"
                onClick={handleRefreshRecords}
                disabled={isRefreshing}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 12px', fontWeight: '600', whiteSpace: 'nowrap' }}
                title="Clear filters & refresh live records"
              >
                <RefreshCw size={14} />
                <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
              </button>
            </div>
          </div>

          {/* All Listings Schedule Table */}
          <div ref={causeListRef} className="panel" style={{ background: '#ffffff', borderRadius: '8px', border: '1px solid #e2e8f0', overflow: 'hidden', marginBottom: '20px' }}>
            <PrintAdvocateHeader
              title="COURT APPEARANCE CAUSE LIST & DISPATCH"
              meta={`${filteredCases.length} Dockets · Printed: ${todayStr}`}
            />
            <div className="panel-card-head">
              <div className="pch-title">
                <span className="pch-dot pch-violet" />
                <h3 style={{ fontSize: '16px', fontWeight: '700' }}>Court Appearance Cause List &amp; Dispatch</h3>
              </div>
              <span className="panel-count">{filteredCases.length} Dockets</span>
            </div>

            <div className="table-scroll-container">
              <table className="mgmt-table case-next-entry-table">
                <thead>
                  <tr>
                    <th style={{ width: '110px' }}>APPEARANCE DATE</th>
                    <th>CLIENT NAME &amp; PHONE</th>
                    <th>CASE NUMBER &amp; COURT</th>
                    <th style={{ width: '90px' }}>CASE ID</th>
                    <th>FOR / REASON / PURPOSE</th>
                    <th className="no-print" style={{ width: '210px', textAlign: 'center' }}>REMINDER ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCases.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="empty-table-cell">
                        <AlertCircle size={18} className="empty-ic" />
                        <span>No cases found in this view.</span>
                      </td>
                    </tr>
                  ) : (
                    paginatedCases.map((cs) => {
                      const isToday = cs.nextDate === todayStr
                      const isPast = cs.nextDate && cs.nextDate < todayStr
                      const prevHistory = caseHistoryMap[String(cs.id)] || []
                      const isHistoryExpanded = expandedHistoryCaseId === cs.id
                      return (
                        <Fragment key={cs.id}>
                          <tr>
                            <td>
                              <div className="hearing-date-badge" style={isToday ? { background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe' } : isPast ? { background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca' } : {}}>
                                <Calendar size={11} className="h-cal-ic" />
                                <strong style={{ fontSize: '12px' }}>{cs.nextDate || 'Not Set'}</strong>
                              </div>
                              {isToday && <small style={{ color: '#1d4ed8', fontWeight: '700', display: 'block', fontSize: '10px' }}>TODAY</small>}
                              {isPast && <small style={{ color: '#dc2626', fontWeight: '700', display: 'block', fontSize: '10px' }}>OVERDUE</small>}
                              {prevHistory.length > 0 && (
                                <div style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                  <small style={{ color: '#64748b', fontSize: '10px', fontWeight: '600' }}>
                                    Prev: {prevHistory[prevHistory.length - 1].date}
                                  </small>
                                  <button
                                    type="button"
                                    className="no-print"
                                    onClick={() => setExpandedHistoryCaseId(isHistoryExpanded ? null : cs.id)}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '3px',
                                      padding: '2px 6px',
                                      fontSize: '10px',
                                      fontWeight: '700',
                                      borderRadius: '4px',
                                      border: '1px solid #cbd5e1',
                                      background: isHistoryExpanded ? '#ede9fe' : '#f8fafc',
                                      color: isHistoryExpanded ? '#6d28d9' : '#334155',
                                      cursor: 'pointer',
                                      width: 'fit-content',
                                    }}
                                    title="View Previous Case Hearing History"
                                  >
                                    <History size={10} />
                                    <span>History ({prevHistory.length})</span>
                                    {isHistoryExpanded ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
                                  </button>
                                </div>
                              )}
                            </td>
                            <td>
                              <strong className="primary-text">{cs.clientName}</strong>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                                <Phone size={10} color="#64748b" />
                                <span style={{ fontSize: '11px', color: '#475569', fontWeight: '600' }}>{cs.phone || 'No phone'}</span>
                              </div>
                            </td>
                            <td>
                              <strong style={{ color: '#0f172a' }}>{cs.caseNumber}</strong>
                              <small className="muted-subtext">{cs.courtName}</small>
                            </td>
                            <td>
                              <span className="id-pill case-id">{cs.id}</span>
                            </td>
                            <td>
                              <span style={{ fontSize: '12px', color: '#334155', fontWeight: '500' }}>
                                {cs.nextFor || cs.purpose || 'Court appearance'}
                              </span>
                            </td>
                            <td className="no-print" style={{ textAlign: 'center' }}>
                              <div style={{ display: 'flex', justifyContent: 'center', gap: '4px' }}>
                                <button
                                  type="button"
                                  className="btn-primary"
                                  style={{ padding: '3px 8px', fontSize: '11px', background: '#7c3aed', borderColor: '#6d28d9' }}
                                  onClick={() => handleOpenReminderAction(cs)}
                                  title="Open Reminder Action and Scroll Down"
                                >
                                  Reminder Action
                                </button>
                                <button
                                  type="button"
                                  className="btn-icon-subtle"
                                  style={{ padding: '4px 8px', background: '#dcfce7', border: '1px solid #86efac', color: '#15803d', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: '600', cursor: 'pointer', borderRadius: '4px' }}
                                  onClick={() => handleSendWhatsApp(cs)}
                                  title="Open WhatsApp Notice"
                                >
                                  <MessageSquare size={12} color="#16a34a" />
                                </button>
                                <button
                                  type="button"
                                  className="btn-icon-subtle"
                                  style={{ padding: '4px 6px', border: '1px solid #cbd5e1', background: '#ffffff', cursor: 'pointer', borderRadius: '4px' }}
                                  onClick={() => handleCopyMessage(cs)}
                                  title="Copy Notice"
                                >
                                  {copiedId === cs.id ? <Check size={12} color="#16a34a" /> : <Copy size={12} color="#475569" />}
                                </button>
                                <button
                                  type="button"
                                  className="btn-icon-subtle"
                                  style={{ padding: '4px 6px', border: '1px solid #cbd5e1', background: '#f8fafc', cursor: 'pointer', borderRadius: '4px' }}
                                  onClick={() => handleOpenReschedule(cs)}
                                  title="Update Appearance Date"
                                >
                                  <Calendar size={12} color="#7c3aed" />
                                </button>
                              </div>
                            </td>
                          </tr>
                          {isHistoryExpanded && prevHistory.length > 0 && (
                            <tr style={{ background: '#f8fafc' }}>
                              <td colSpan={6} style={{ padding: '10px 16px', borderBottom: '2px solid #e2e8f0' }}>
                                <div style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '10px 12px' }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: '700', color: '#4c1d95' }}>
                                      <History size={14} color="#7c3aed" />
                                      <span>Previous Hearing History — {cs.caseNumber || `Case #${cs.id}`} ({prevHistory.length} {prevHistory.length === 1 ? 'record' : 'records'})</span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setExpandedHistoryCaseId(null)}
                                      style={{ border: 'none', background: 'transparent', color: '#64748b', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '2px', fontSize: '11px' }}
                                    >
                                      <X size={13} /> Close
                                    </button>
                                  </div>
                                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                                    <thead>
                                      <tr style={{ borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#64748b', fontSize: '11px' }}>
                                        <th style={{ padding: '4px 8px', width: '120px' }}>PREVIOUS DATE</th>
                                        <th style={{ padding: '4px 8px' }}>STAGE / PURPOSE (FOR)</th>
                                        <th style={{ padding: '4px 8px' }}>COURT</th>
                                        <th style={{ padding: '4px 8px' }}>PP / NOTES</th>
                                        <th className="no-print" style={{ padding: '4px 8px', width: '70px', textAlign: 'center' }}>ACTION</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {prevHistory.map((h, idx) => (
                                        <tr key={`${cs.id}-${h.date}-${idx}`} style={{ borderBottom: idx < prevHistory.length - 1 ? '1px solid #f1f5f9' : 'none' }}>
                                          <td style={{ padding: '5px 8px', fontWeight: '700', color: '#1e293b' }}>{h.date}</td>
                                          <td style={{ padding: '5px 8px', color: '#334155' }}>{h.purpose || 'Court appearance'}</td>
                                          <td style={{ padding: '5px 8px', color: '#475569' }}>{h.courtName || cs.courtName || '—'}</td>
                                          <td style={{ padding: '5px 8px', color: '#64748b' }}>
                                            {[h.ppName, h.notes].filter(Boolean).join(' · ') || '—'}
                                          </td>
                                          <td className="no-print" style={{ padding: '5px 8px', textAlign: 'center' }}>
                                            <button
                                              type="button"
                                              onClick={() => handleOpenEditHistory(cs, h)}
                                              style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '3px',
                                                padding: '3px 8px',
                                                fontSize: '11px',
                                                fontWeight: '600',
                                                borderRadius: '4px',
                                                border: '1px solid #cbd5e1',
                                                background: '#ffffff',
                                                color: '#4c1d95',
                                                cursor: 'pointer',
                                              }}
                                              title="Edit this previous hearing record"
                                            >
                                              <Edit3 size={11} />
                                              <span>Edit</span>
                                            </button>
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>

            <Pagination
              currentPage={currentPage}
              totalItems={filteredCases.length}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={(sz) => {
                setPageSize(sz)
                setCurrentPage(1)
              }}
            />
          </div>

          {/* ---------------- Section 5: REMINDER ACTION SECTION (Persistent, Auto-Scroll, Editable Court/PP/OtherCase) ---------------- */}
          {actionCase && (
            <div
              ref={reminderActionRef}
              id="reminder-action-section"
              className="panel no-print"
              style={{
                background: '#ffffff',
                border: '1.5px solid #c4b5fd',
                borderRadius: '12px',
                padding: '18px 20px',
                marginBottom: '24px',
                boxShadow: '0 8px 24px rgba(124, 58, 237, 0.1)',
              }}
            >
              {/* Header with ONLY EXPLICIT CLOSE (X) BUTTON */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#f5f3ff', color: '#6d28d9', padding: '3px 9px', borderRadius: '6px', fontSize: '11px', fontWeight: '700', marginBottom: '6px' }}>
                    <CalendarClock size={13} />
                    <span>Active Reminder Action Dossier</span>
                  </div>
                  <h3 style={{ margin: 0, fontSize: '16.5px', fontWeight: '800', color: '#0f172a', lineHeight: 1.35, wordBreak: 'break-word' }}>
                    {actionCase.caseNumber && actionCase.caseNumber !== '—'
                      ? `${actionCase.caseNumber} — ${actionCase.clientName}`
                      : actionCase.clientName}{' '}
                    <span style={{ fontSize: '12.5px', fontWeight: '700', color: '#6d28d9', background: '#f5f3ff', padding: '1px 7px', borderRadius: '5px', verticalAlign: 'middle' }}>
                      ID: {actionCase.id}
                    </span>
                  </h3>
                  <p style={{ margin: '5px 0 0', fontSize: '12px', color: '#64748b', lineHeight: 1.4 }}>
                    <strong style={{ color: '#475569' }}>Mobile:</strong> {actionCase.phone || 'N/A'} &nbsp;·&nbsp; <strong style={{ color: '#475569' }}>Under Section:</strong> {actionCase.underSection || 'N/A'}
                  </p>
                </div>

                {/* Only Close (X) button dismisses this section */}
                <button
                  type="button"
                  onClick={() => setActionCase(null)}
                  title="Close Reminder Action Section"
                  aria-label="Close Reminder Action Section"
                  style={{
                    width: '30px',
                    height: '30px',
                    flexShrink: 0,
                    display: 'grid',
                    placeItems: 'center',
                    fontSize: '14px',
                    fontWeight: '700',
                    color: '#475569',
                    background: '#f1f5f9',
                    border: '1px solid #e2e8f0',
                    borderRadius: '8px',
                    cursor: 'pointer',
                  }}
                >
                  ✕
                </button>
              </div>

              {/* 3 EDITABLE CASE INFORMATION FIELDS: Court Name, PP Name, Other Case No. */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '14px', margin: '16px 0' }}>
                {/* 1. Court Name */}
                <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label style={{ fontSize: '11px', fontWeight: '700', textTransform: 'uppercase', color: '#475569' }}>
                      Court Name
                    </label>
                    {!editingCourt && (
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '2px 8px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                        onClick={handleStartEditCourt}
                      >
                        <Edit3 size={11} />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                  {editingCourt ? (
                    <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
                      <input
                        type="text"
                        className="form-input"
                        value={editCourtVal}
                        onChange={(e) => setEditCourtVal(e.target.value)}
                        placeholder="Enter updated Court Name"
                        autoFocus
                      />
                      <button type="button" className="btn-primary" style={{ padding: '4px 8px', fontSize: '11px' }} onClick={handleSaveCourt}>
                        Save
                      </button>
                      <button type="button" className="btn-secondary" style={{ padding: '4px 8px', fontSize: '11px' }} onClick={() => setEditingCourt(false)}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <strong style={{ fontSize: '13px', color: '#0f172a', display: 'block' }}>
                      {actionCase.courtName || '—'}
                    </strong>
                  )}
                </div>

                {/* 2. PP Name */}
                <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label style={{ fontSize: '11px', fontWeight: '700', textTransform: 'uppercase', color: '#475569' }}>
                      PP Name (Public Prosecutor)
                    </label>
                    {!editingPP && (
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '2px 8px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                        onClick={handleStartEditPP}
                      >
                        <Edit3 size={11} />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                  {editingPP ? (
                    <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
                      <input
                        type="text"
                        className="form-input"
                        value={editPPVal}
                        onChange={(e) => setEditPPVal(e.target.value)}
                        placeholder="Enter PP Name"
                        autoFocus
                      />
                      <button type="button" className="btn-primary" style={{ padding: '4px 8px', fontSize: '11px' }} onClick={handleSavePP}>
                        Save
                      </button>
                      <button type="button" className="btn-secondary" style={{ padding: '4px 8px', fontSize: '11px' }} onClick={() => setEditingPP(false)}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <strong style={{ fontSize: '13px', color: '#0f172a', display: 'block' }}>
                      {actionCase.ppName || '—'}
                    </strong>
                  )}
                </div>

                {/* 3. Other Case No. */}
                <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label style={{ fontSize: '11px', fontWeight: '700', textTransform: 'uppercase', color: '#475569' }}>
                      Other Case No. / P.S. Case No.
                    </label>
                    {!editingOtherCase && (
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '2px 8px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                        onClick={handleStartEditOtherCase}
                      >
                        <Edit3 size={11} />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                  {editingOtherCase ? (
                    <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
                      <input
                        type="text"
                        className="form-input"
                        value={editOtherCaseVal}
                        onChange={(e) => setEditOtherCaseVal(e.target.value)}
                        placeholder="Enter Other Case Number"
                        autoFocus
                      />
                      <button type="button" className="btn-primary" style={{ padding: '4px 8px', fontSize: '11px' }} onClick={handleSaveOtherCase}>
                        Save
                      </button>
                      <button type="button" className="btn-secondary" style={{ padding: '4px 8px', fontSize: '11px' }} onClick={() => setEditingOtherCase(false)}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <strong style={{ fontSize: '13px', color: '#0f172a', display: 'block' }}>
                      {actionCase.otherCaseNumber || actionCase.psCaseNumber || '—'}
                    </strong>
                  )}
                </div>
              </div>

              {/* Additional Reminder Case Details */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}>
                <div>
                  <span style={{ color: '#64748b', display: 'block' }}>Appearance Date:</span>
                  <strong style={{ fontSize: '13px', color: '#7c3aed' }}>{actionCase.nextDate || 'Not set'}</strong>
                </div>
                <div>
                  <span style={{ color: '#64748b', display: 'block' }}>For / Hearing Purpose:</span>
                  <strong style={{ fontSize: '13px', color: '#0f172a' }}>{actionCase.nextFor || actionCase.purpose || 'Court appearance'}</strong>
                </div>
                <div>
                  <span style={{ color: '#64748b', display: 'block' }}>Total Case Contract:</span>
                  <strong style={{ fontSize: '13px', color: '#0f172a' }}>{actionCase.tcc || '—'}</strong>
                </div>
                <div>
                  <span style={{ color: '#64748b', display: 'block' }}>Law Clerk (L/C):</span>
                  <strong style={{ fontSize: '13px', color: '#0f172a' }}>{actionCase.lc || '—'}</strong>
                </div>
              </div>

              {/* Previous Case Hearing History Timeline */}
              {(() => {
                const actionHistory = caseHistoryMap[String(actionCase.id)] || []
                return (
                  <div style={{ marginTop: '14px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: '700', color: '#1e293b' }}>
                        <History size={14} color="#7c3aed" />
                        <span>Previous Case Hearing History</span>
                      </div>
                      <span style={{ fontSize: '11px', fontWeight: '700', color: '#6d28d9', background: '#f3e8ff', padding: '2px 8px', borderRadius: '999px' }}>
                        {actionHistory.length} {actionHistory.length === 1 ? 'Previous Date' : 'Previous Dates'}
                      </span>
                    </div>
                    {actionHistory.length === 0 ? (
                      <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>
                        No previous hearing dates recorded for this case yet.
                      </p>
                    ) : (
                      <div style={{ maxHeight: '200px', overflowY: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                          <thead>
                            <tr style={{ borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#64748b', fontSize: '11px' }}>
                              <th style={{ padding: '4px 8px', width: '120px' }}>DATE</th>
                              <th style={{ padding: '4px 8px' }}>FOR / HEARING PURPOSE</th>
                              <th style={{ padding: '4px 8px' }}>COURT</th>
                              <th style={{ padding: '4px 8px' }}>PP / NOTES</th>
                              <th className="no-print" style={{ padding: '4px 8px', width: '70px', textAlign: 'center' }}>ACTION</th>
                            </tr>
                          </thead>
                          <tbody>
                            {actionHistory.map((h, idx) => (
                              <tr key={`act-${actionCase.id}-${h.date}-${idx}`} style={{ borderBottom: idx < actionHistory.length - 1 ? '1px solid #f1f5f9' : 'none' }}>
                                <td style={{ padding: '5px 8px', fontWeight: '700', color: '#0f172a' }}>{h.date}</td>
                                <td style={{ padding: '5px 8px', color: '#334155' }}>{h.purpose || 'Court appearance'}</td>
                                <td style={{ padding: '5px 8px', color: '#475569' }}>{h.courtName || actionCase.courtName || '—'}</td>
                                <td style={{ padding: '5px 8px', color: '#64748b' }}>
                                  {[h.ppName, h.notes].filter(Boolean).join(' · ') || '—'}
                                </td>
                                <td className="no-print" style={{ padding: '5px 8px', textAlign: 'center' }}>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditHistory(actionCase, h)}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '3px',
                                      padding: '3px 8px',
                                      fontSize: '11px',
                                      fontWeight: '600',
                                      borderRadius: '4px',
                                      border: '1px solid #cbd5e1',
                                      background: '#ffffff',
                                      color: '#4c1d95',
                                      cursor: 'pointer',
                                    }}
                                    title="Edit this previous hearing record"
                                  >
                                    <Edit3 size={11} />
                                    <span>Edit</span>
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )
              })()}

              {/* Quick Actions Row inside Reminder Section */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ background: '#16a34a', borderColor: '#15803d', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                    onClick={() => handleSendWhatsApp(actionCase)}
                  >
                    <MessageSquare size={14} />
                    <span>Send WhatsApp Appearance Notice</span>
                  </button>

                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                    onClick={() => handleCopyMessage(actionCase)}
                  >
                    {copiedId === actionCase.id ? <Check size={14} color="#16a34a" /> : <Copy size={14} />}
                    <span>Copy Full Notice Text</span>
                  </button>

                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                    onClick={() => handleOpenReschedule(actionCase)}
                  >
                    <Calendar size={14} />
                    <span>Reschedule Appearance Date</span>
                  </button>
                </div>

                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setActionCase(null)}
                  style={{ fontWeight: '600' }}
                >
                  Close Dossier (X)
                </button>
              </div>
            </div>
          )}

          {/* ---------------- Section 4: + NEW ENTRY MODAL ---------------- */}
          {showNewEntryModal && (
            <div className="mgmt-modal-overlay" onClick={() => setShowNewEntryModal(false)}>
              <div
                className="mgmt-modal-box"
                style={{ maxWidth: '680px', width: '92%', padding: '18px 22px 20px', borderRadius: '14px' }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="mgmt-modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px', marginBottom: '14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{ width: '34px', height: '34px', borderRadius: '8px', background: '#f5f3ff', color: '#7c3aed', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                      <Plus size={18} strokeWidth={2.4} />
                    </div>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: '800', color: '#0f172a' }}>New Case Entry</h3>
                      <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748b' }}>
                        Register new case schedule entry in the active practice database
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNewEntryModal(false)}
                    aria-label="Close modal"
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '7px',
                      border: '1px solid #e2e8f0',
                      background: '#f8fafc',
                      color: '#475569',
                      display: 'grid',
                      placeItems: 'center',
                      cursor: 'pointer',
                      fontSize: '13px',
                      fontWeight: '700',
                    }}
                  >
                    ✕
                  </button>
                </div>

                {/* Searchable Case / Client Dropdown */}
                <div style={{ background: '#f8fafc', padding: '12px 14px', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '16px', position: 'relative' }}>
                  <label className="field-lbl" style={{ marginBottom: '6px', fontWeight: '700', color: '#1e293b' }}>
                    Select Case / Client to Schedule Appearance
                  </label>
                  <div style={{ position: 'relative' }}>
                    <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                    <input
                      type="text"
                      placeholder="Search by Client Name, Client ID (e.g. CL-1001), Case Number, or Court..."
                      value={newEntrySearchQuery || (newEntryForm.caseNumber ? `${newEntryForm.caseNumber} — ${newEntryForm.clientName} (${newEntryForm.clientId || 'Client'})` : '')}
                      onChange={(e) => {
                        setNewEntrySearchQuery(e.target.value)
                        setShowCaseSelectorDropdown(true)
                      }}
                      onFocus={() => setShowCaseSelectorDropdown(true)}
                      className="form-input"
                      style={{ paddingLeft: '32px', paddingRight: '28px', fontSize: '12px' }}
                    />
                    {(newEntrySearchQuery || newEntryForm.caseNumber) && (
                      <button
                        type="button"
                        onClick={() => {
                          setNewEntrySearchQuery('')
                          setShowCaseSelectorDropdown(false)
                          setNewEntryForm(initialNewEntryForm)
                        }}
                        style={{
                          position: 'absolute',
                          right: '8px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          color: '#94a3b8',
                          fontSize: '14px',
                        }}
                        title="Clear selection"
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  {/* Dropdown Options */}
                  {showCaseSelectorDropdown && (
                    <div
                      style={{
                        position: 'absolute',
                        left: '14px',
                        right: '14px',
                        top: '100%',
                        zIndex: 40,
                        background: '#ffffff',
                        border: '1px solid #cbd5e1',
                        borderRadius: '6px',
                        boxShadow: '0 8px 20px rgba(0,0,0,0.12)',
                        maxHeight: '220px',
                        overflowY: 'auto',
                        marginTop: '4px',
                      }}
                    >
                      {(() => {
                        if (matchedNewEntryCases.length === 0) {
                          return (
                            <div style={{ padding: '10px 12px', fontSize: '12px', color: '#64748b' }}>
                              No matching case or client found for "{newEntrySearchQuery}". You can enter details manually below.
                            </div>
                          )
                        }
                        return matchedNewEntryCases.map((cs) => {
                          const cNo = cs.caseNumber || cs.caseNo || 'No Case No'
                          const cPurpose = cs.nextFor || cs.caseFor || cs.for || cs.purpose || ''
                          return (
                            <div
                              key={cs.id}
                              onClick={() => handleSelectCaseForNewEntry(cs)}
                              style={{
                                padding: '9px 12px',
                                borderBottom: '1px solid #f1f5f9',
                                cursor: 'pointer',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                fontSize: '12px',
                                background: newEntryForm.caseId === cs.id ? '#eff6ff' : '#ffffff',
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.background = '#f8fafc')}
                              onMouseLeave={(e) => (e.currentTarget.style.background = newEntryForm.caseId === cs.id ? '#eff6ff' : '#ffffff')}
                            >
                              <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <strong style={{ color: '#0f172a' }}>{cNo}</strong>
                                  <span className="id-pill" style={{ fontSize: '10px', background: '#eff6ff', color: '#1d4ed8' }}>{cs.clientId}</span>
                                </div>
                                <div style={{ color: '#475569', fontSize: '11px', marginTop: '2px' }}>
                                  {cs.clientName} · {cs.courtName}
                                </div>
                                {cPurpose && (
                                  <div style={{ color: '#7c3aed', fontSize: '11px', fontWeight: '500' }}>
                                    Current Purpose: {cPurpose}
                                  </div>
                                )}
                              </div>
                              <div style={{ textAlign: 'right' }}>
                                <span className="cell-date">{cs.nextDate || 'No date'}</span>
                              </div>
                            </div>
                          )
                        })
                      })()}
                    </div>
                  )}
                </div>

                <form onSubmit={handleSaveNewEntry}>
                  {/* Section 1: Client Information */}
                  <div style={{ marginBottom: '14px' }}>
                    <div style={{ fontSize: '11px', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.4px', color: '#64748b', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span>Client Information</span>
                      {isRegisteredClientLocked && (
                        <span style={{ fontSize: '10px', fontWeight: '600', color: '#b45309', background: '#fef3c7', padding: '1px 6px', borderRadius: '4px', textTransform: 'none', letterSpacing: 'normal' }}>
                          Locked (Registered Client)
                        </span>
                      )}
                    </div>

                    <div className="form-field" style={{ marginBottom: '10px' }}>
                      <label className="field-lbl">Client ID (Auto-fills registered client details)</label>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <div className="input-with-icon" style={{ flex: 1 }}>
                          <Hash size={14} className="input-ic" />
                          <input
                            type="text"
                            className="form-input"
                            placeholder="Enter Client ID (e.g. 1604 or 3270)"
                            value={newEntryForm.clientId}
                            onChange={(e) => handleClientIdAutoFill(e.target.value)}
                          />
                        </div>
                        {isRegisteredClientLocked && (
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => {
                              setNewEntryForm(initialNewEntryForm)
                              setNewEntryErrors({})
                            }}
                            style={{ whiteSpace: 'nowrap', padding: '8px 10px', fontSize: '12px' }}
                            title="Clear selected client and enter manually"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="form-row-2">
                      <div className="form-field">
                        <label className="field-lbl">Client Full Name <span className="req">*</span></label>
                        <input
                          type="text"
                          className={`form-input ${newEntryErrors.clientName ? 'input-err' : ''}`}
                          placeholder="Client legal name"
                          value={newEntryForm.clientName}
                          onChange={(e) => {
                            if (!isRegisteredClientLocked) {
                              setNewEntryForm((p) => ({ ...p, clientName: e.target.value }))
                            }
                          }}
                          readOnly={isRegisteredClientLocked}
                          style={isRegisteredClientLocked ? { background: '#f1f5f9', color: '#475569', cursor: 'not-allowed' } : undefined}
                          title={isRegisteredClientLocked ? 'Registered client name cannot be edited' : undefined}
                          required
                        />
                        {newEntryErrors.clientName && <span className="err-msg">{newEntryErrors.clientName}</span>}
                      </div>

                      <div className="form-field">
                        <label className="field-lbl">Client Mobile Number</label>
                        <div className="input-with-icon">
                          <Phone size={14} className="input-ic" />
                          <input
                            type="tel"
                            className="form-input"
                            placeholder="10-digit mobile number"
                            maxLength={isRegisteredClientLocked ? undefined : 10}
                            value={newEntryForm.phone}
                            onChange={(e) => {
                              if (!isRegisteredClientLocked) {
                                setNewEntryForm((p) => ({ ...p, phone: e.target.value }))
                              }
                            }}
                            readOnly={isRegisteredClientLocked}
                            style={isRegisteredClientLocked ? { background: '#f1f5f9', color: '#475569', cursor: 'not-allowed' } : undefined}
                            title={isRegisteredClientLocked ? 'Registered client mobile number cannot be edited' : undefined}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Section 2: Court & Case Information */}
                  <div style={{ marginBottom: '14px' }}>
                    <div style={{ fontSize: '11px', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.4px', color: '#64748b', marginBottom: '8px' }}>
                      Court &amp; Case Information
                    </div>
                    <div className="form-row-2">
                      <div className="form-field" style={{ position: 'relative' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                          <label className="field-lbl" style={{ marginBottom: 0 }}>Case Number <span className="req">*</span></label>
                          {clientCasesForSelectedId.length > 0 && (
                            <span style={{ fontSize: '10.5px', fontWeight: '600', color: '#1d4ed8', background: '#eff6ff', padding: '1px 7px', borderRadius: '999px' }}>
                              {clientCasesForSelectedId.length} {clientCasesForSelectedId.length === 1 ? 'case' : 'cases'} found
                            </span>
                          )}
                        </div>
                        <div className="input-with-icon" style={{ position: 'relative' }}>
                          <Hash size={14} className="input-ic" />
                          <input
                            type="text"
                            className={`form-input ${newEntryErrors.caseNumber ? 'input-err' : ''}`}
                            style={clientCasesForSelectedId.length > 0 ? { paddingRight: '30px' } : undefined}
                            placeholder={clientCasesForSelectedId.length > 0 ? 'Select from client cases or type Case No.' : 'e.g. CR/342/2026 or TS/108/2026'}
                            value={newEntryForm.caseNumber}
                            onFocus={() => {
                              if (clientCasesForSelectedId.length > 0) setShowCaseNumberDropdown(true)
                            }}
                            onClick={() => {
                              if (clientCasesForSelectedId.length > 0) setShowCaseNumberDropdown(true)
                            }}
                            onBlur={() => setTimeout(() => setShowCaseNumberDropdown(false), 180)}
                            onChange={(e) => setNewEntryForm((p) => ({ ...p, caseNumber: e.target.value }))}
                            required
                          />
                          {clientCasesForSelectedId.length > 0 && (
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault()
                                setShowCaseNumberDropdown((p) => !p)
                              }}
                              style={{
                                position: 'absolute',
                                right: '8px',
                                top: '50%',
                                transform: 'translateY(-50%)',
                                background: 'none',
                                border: 'none',
                                color: '#64748b',
                                cursor: 'pointer',
                                padding: '2px',
                                display: 'flex',
                                alignItems: 'center',
                              }}
                              title="Show all cases for this Client ID"
                            >
                              <ChevronDown size={14} />
                            </button>
                          )}
                        </div>
                        {showCaseNumberDropdown && clientCasesForSelectedId.length > 0 && (
                          <div
                            style={{
                              position: 'absolute',
                              left: 0,
                              right: 0,
                              top: '100%',
                              zIndex: 45,
                              background: '#ffffff',
                              border: '1px solid #cbd5e1',
                              borderRadius: '8px',
                              boxShadow: '0 10px 24px rgba(15, 23, 42, 0.14)',
                              maxHeight: '210px',
                              overflowY: 'auto',
                              marginTop: '4px',
                            }}
                          >
                            {clientCasesForSelectedId.map((cs) => {
                              const cNo = cs.caseNumber || cs.caseNo || `Case #${cs.id}`
                              const cPurpose = cs.nextFor || cs.caseFor || cs.for || cs.purpose || ''
                              const isSelected = String(newEntryForm.caseId) === String(cs.id)
                              return (
                                <div
                                  key={cs.id}
                                  onMouseDown={(e) => {
                                    e.preventDefault()
                                    handleSelectCaseForNewEntry(cs)
                                    setShowCaseNumberDropdown(false)
                                  }}
                                  style={{
                                    padding: '8px 11px',
                                    borderBottom: '1px solid #f1f5f9',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    gap: '8px',
                                    fontSize: '12px',
                                    background: isSelected ? '#eff6ff' : '#ffffff',
                                  }}
                                  onMouseEnter={(e) => (e.currentTarget.style.background = '#f8fafc')}
                                  onMouseLeave={(e) => (e.currentTarget.style.background = isSelected ? '#eff6ff' : '#ffffff')}
                                >
                                  <div style={{ minWidth: 0 }}>
                                    <div style={{ fontWeight: '700', color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                      {cNo}
                                    </div>
                                    <div style={{ color: '#475569', fontSize: '11px' }}>
                                      {cs.courtName || 'Court N/A'}{cPurpose ? ` · ${cPurpose}` : ''}
                                    </div>
                                  </div>
                                  <span className="cell-date" style={{ fontSize: '11px', flexShrink: 0 }}>
                                    {cs.nextDate || 'No date'}
                                  </span>
                                </div>
                              )
                            })}
                          </div>
                        )}
                        {newEntryErrors.caseNumber && <span className="err-msg">{newEntryErrors.caseNumber}</span>}
                      </div>

                      <div className="form-field">
                        <label className="field-lbl">Court Name <span className="req">*</span></label>
                        <div className="input-with-icon">
                          <Building2 size={14} className="input-ic" />
                          <input
                            type="text"
                            className={`form-input ${newEntryErrors.courtName ? 'input-err' : ''}`}
                            placeholder="e.g. ACJM Court, Contai"
                            value={newEntryForm.courtName}
                            onChange={(e) => setNewEntryForm((p) => ({ ...p, courtName: e.target.value }))}
                            required
                          />
                        </div>
                        {newEntryErrors.courtName && <span className="err-msg">{newEntryErrors.courtName}</span>}
                      </div>
                    </div>

                    <div className="form-row-2" style={{ marginTop: '8px' }}>
                      <div className="form-field">
                        <label className="field-lbl">P.S. Case Number</label>
                        <input
                          type="text"
                          className="form-input"
                          placeholder="e.g. Ramnagar PS Case No. 84/2025"
                          value={newEntryForm.psCaseNumber}
                          onChange={(e) => setNewEntryForm((p) => ({ ...p, psCaseNumber: e.target.value }))}
                        />
                      </div>

                      <div className="form-field">
                        <label className="field-lbl">PP Name (Public Prosecutor)</label>
                        <input
                          type="text"
                          className="form-input"
                          placeholder="e.g. Mr. S. K. Bera (APP)"
                          value={newEntryForm.ppName}
                          onChange={(e) => setNewEntryForm((p) => ({ ...p, ppName: e.target.value }))}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Section 3: Appearance Schedule & Hearing Purpose */}
                  <div style={{ marginBottom: '14px' }}>
                    <div style={{ fontSize: '11px', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.4px', color: '#64748b', marginBottom: '8px' }}>
                      Appearance Schedule
                    </div>
                    <div className="form-row-2">
                      <div className="form-field">
                        <label className="field-lbl">Appearance Date <span className="req">*</span></label>
                        <div className="input-with-icon">
                          <Calendar size={14} className="input-ic" />
                          <input
                            type="date"
                            className={`form-input ${newEntryErrors.nextDate ? 'input-err' : ''}`}
                            value={newEntryForm.nextDate}
                            onChange={(e) => setNewEntryForm((p) => ({ ...p, nextDate: e.target.value }))}
                            required
                          />
                        </div>
                        {newEntryErrors.nextDate && <span className="err-msg">{newEntryErrors.nextDate}</span>}
                      </div>

                      <div className="form-field">
                        <label className="field-lbl">For / Purpose of Hearing (Bail Petition, etc.)</label>
                        <input
                          type="text"
                          className="form-input"
                          placeholder="e.g. Bail Petition / Evidence / Cross Examination (Optional)"
                          value={newEntryForm.purpose}
                          onChange={(e) => setNewEntryForm((p) => ({ ...p, purpose: e.target.value }))}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Section 4: Remarks & Notes */}
                  <div className="form-field" style={{ marginBottom: '16px' }}>
                    <label className="field-lbl" style={{ marginBottom: '4px' }}>Hearing Notes &amp; Remarks</label>
                    <textarea
                      rows={3}
                      className="form-input form-textarea"
                      style={{ padding: '9px 12px', minHeight: '72px', fontSize: '13px' }}
                      placeholder="Enter hearing instructions, witness summons or brief notes..."
                      value={newEntryForm.notes}
                      onChange={(e) => setNewEntryForm((p) => ({ ...p, notes: e.target.value }))}
                    />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', borderTop: '1px solid #e2e8f0', paddingTop: '12px' }}>
                    <button type="button" className="btn-secondary" onClick={() => setShowNewEntryModal(false)}>
                      Cancel
                    </button>
                    <button type="submit" className="btn-primary" style={{ background: '#7c3aed', borderColor: '#6d28d9', padding: '8px 18px' }}>
                      Save New Entry
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Quick Reschedule Modal */}
          {rescheduleCase && (
            <div className="mgmt-modal-overlay" onClick={() => setRescheduleCase(null)}>
              <div
                className="mgmt-modal-box"
                style={{ maxWidth: '460px', width: '92%', padding: '20px 22px', borderRadius: '12px' }}
                onClick={(e) => e.stopPropagation()}
              >
                <div
                  className="mgmt-modal-header"
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px' }}
                >
                  <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: '800', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Calendar size={16} color="#7c3aed" />
                    <span>
                      Reschedule Appearance Date
                      {rescheduleCase.caseNumber && rescheduleCase.caseNumber !== '—' ? ` (${rescheduleCase.caseNumber})` : ''}
                    </span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => setRescheduleCase(null)}
                    aria-label="Close modal"
                    style={{
                      width: '30px',
                      height: '30px',
                      flexShrink: 0,
                      display: 'grid',
                      placeItems: 'center',
                      fontSize: '14px',
                      fontWeight: '700',
                      color: '#475569',
                      background: '#f1f5f9',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      cursor: 'pointer',
                    }}
                  >
                    ✕
                  </button>
                </div>

                <div style={{ background: '#f8fafc', padding: '12px 14px', borderRadius: '8px', border: '1px solid #e2e8f0', margin: '14px 0', fontSize: '12px', lineHeight: 1.65, color: '#334155' }}>
                  <div><strong style={{ color: '#0f172a' }}>Client:</strong> {rescheduleCase.clientName || '—'} {rescheduleCase.phone ? `(${rescheduleCase.phone})` : ''}</div>
                  <div><strong style={{ color: '#0f172a' }}>Court:</strong> {rescheduleCase.courtName || '—'}</div>
                  <div><strong style={{ color: '#0f172a' }}>Current Appearance Date:</strong> <span style={{ color: '#7c3aed', fontWeight: '700' }}>{rescheduleCase.nextDate || 'None'}</span></div>
                </div>

                <form onSubmit={handleSaveReschedule}>
                  <div className="form-field" style={{ marginBottom: '12px' }}>
                    <label className="field-lbl">New Appearance Date <span className="req">*</span></label>
                    <input
                      type="date"
                      className="form-input"
                      value={newNextDate}
                      onChange={(e) => setNewNextDate(e.target.value)}
                      required
                      autoFocus
                    />
                  </div>

                  <div className="form-field" style={{ marginBottom: '16px' }}>
                    <label className="field-lbl">Hearing Stage / Purpose</label>
                    <input
                      type="text"
                      className="form-input"
                      value={newPurpose}
                      onChange={(e) => setNewPurpose(e.target.value)}
                      placeholder="e.g. Evidence, Arguments, Charge Framing..."
                    />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', borderTop: '1px solid #e2e8f0', paddingTop: '14px' }}>
                    <button type="button" className="btn-secondary" onClick={() => setRescheduleCase(null)}>Cancel</button>
                    <button type="submit" className="btn-primary" style={{ background: '#7c3aed', borderColor: '#6d28d9' }}>
                      Update Appearance Date
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Edit Previous Hearing History Modal */}
          {editingHistoryItem && (
            <div className="mgmt-modal-overlay" onClick={() => setEditingHistoryItem(null)}>
              <div
                className="mgmt-modal-box"
                style={{
                  maxWidth: '480px',
                  width: '92%',
                  padding: '22px 24px',
                  borderRadius: '12px',
                  border: '1.5px solid #cbd5e1',
                  boxShadow: '0 20px 40px rgba(15, 23, 42, 0.22)',
                  background: '#ffffff',
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="mgmt-modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px', marginBottom: '16px' }}>
                  <div style={{ minWidth: 0 }}>
                    <h3 style={{ margin: 0, fontSize: '16px', fontWeight: '700', color: '#0f172a' }}>
                      Edit Previous Hearing History
                    </h3>
                    <small style={{ color: '#64748b', fontSize: '12px', display: 'block', marginTop: '2px' }}>
                      {editingHistoryItem.caseObj.clientName} · {editingHistoryItem.caseObj.caseNumber || `Case #${editingHistoryItem.caseObj.id}`}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="clear-search-btn"
                    onClick={() => setEditingHistoryItem(null)}
                    style={{ width: '30px', height: '30px', borderRadius: '6px', border: '1px solid #e2e8f0', background: '#f8fafc', cursor: 'pointer', display: 'grid', placeItems: 'center', flexShrink: 0 }}
                  >
                    <X size={14} />
                  </button>
                </div>

                <form onSubmit={handleSaveEditHistory}>
                  <div className="form-field" style={{ marginBottom: '12px' }}>
                    <label className="field-lbl">Hearing Date <span className="req">*</span></label>
                    <input
                      type="date"
                      className="form-input"
                      value={historyEditForm.nextDate}
                      onChange={(e) => setHistoryEditForm((p) => ({ ...p, nextDate: e.target.value }))}
                      required
                    />
                  </div>

                  <div className="form-field" style={{ marginBottom: '12px' }}>
                    <label className="field-lbl">Stage / Purpose (For)</label>
                    <input
                      type="text"
                      className="form-input"
                      value={historyEditForm.purpose}
                      onChange={(e) => setHistoryEditForm((p) => ({ ...p, purpose: e.target.value }))}
                      placeholder="e.g. Bail Petition / Evidence / H.G."
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '12px' }}>
                    <div className="form-field">
                      <label className="field-lbl">Court Name</label>
                      <input
                        type="text"
                        className="form-input"
                        value={historyEditForm.courtName}
                        onChange={(e) => setHistoryEditForm((p) => ({ ...p, courtName: e.target.value }))}
                        placeholder="e.g. ACJM / SDEM"
                      />
                    </div>
                    <div className="form-field">
                      <label className="field-lbl">PP Name</label>
                      <input
                        type="text"
                        className="form-input"
                        value={historyEditForm.ppName}
                        onChange={(e) => setHistoryEditForm((p) => ({ ...p, ppName: e.target.value }))}
                        placeholder="Optional"
                      />
                    </div>
                  </div>

                  <div className="form-field" style={{ marginBottom: '14px' }}>
                    <label className="field-lbl">Notes / Remarks</label>
                    <textarea
                      rows={3}
                      className="form-input form-textarea"
                      style={{ padding: '9px 12px', minHeight: '70px', fontSize: '13px' }}
                      value={historyEditForm.notes}
                      onChange={(e) => setHistoryEditForm((p) => ({ ...p, notes: e.target.value }))}
                      placeholder="Optional notes..."
                    />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', borderTop: '1px solid #e2e8f0', paddingTop: '12px' }}>
                    <button type="button" className="btn-secondary" onClick={() => setEditingHistoryItem(null)}>
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="btn-primary"
                      disabled={savingHistoryEdit}
                      style={{ background: '#7c3aed', borderColor: '#6d28d9' }}
                    >
                      {savingHistoryEdit ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Proper Delete Confirmation Form Modal */}
          {deleteConfirmCase && (
            <div className="mgmt-modal-overlay" onClick={() => setDeleteConfirmCase(null)}>
              <div
                className="mgmt-modal-box"
                style={{ maxWidth: '500px', width: '92%', padding: '20px 22px', borderRadius: '12px' }}
                onClick={(e) => e.stopPropagation()}
              >
                <div
                  className="mgmt-modal-header"
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px', marginBottom: '14px' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span style={{ width: '34px', height: '34px', borderRadius: '8px', background: '#fee2e2', color: '#dc2626', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Trash2 size={16} />
                    </span>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: '700', color: '#0f172a' }}>
                        Delete Appearance Schedule
                      </h3>
                      <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748b' }}>
                        Review schedule details before removing
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '4px 9px', fontSize: '13px', lineHeight: 1.2, borderRadius: '6px' }}
                    onClick={() => setDeleteConfirmCase(null)}
                    aria-label="Close delete modal"
                  >
                    ✕
                  </button>
                </div>

                <form onSubmit={handleConfirmDeleteSchedule}>
                  <div
                    style={{
                      background: '#f8fafc',
                      padding: '12px 14px',
                      borderRadius: '8px',
                      border: '1px solid #e2e8f0',
                      marginBottom: '12px',
                      fontSize: '12.5px',
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: '10px 14px',
                    }}
                  >
                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '600', color: '#64748b', textTransform: 'uppercase' }}>Case Number</span>
                      <strong style={{ color: '#0f172a' }}>{deleteConfirmCase.caseNumber || deleteConfirmCase.caseNo || '—'}</strong>
                    </div>
                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '600', color: '#64748b', textTransform: 'uppercase' }}>Client ID</span>
                      <strong style={{ color: '#0f172a' }}>{deleteConfirmCase.clientId || '—'}</strong>
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '600', color: '#64748b', textTransform: 'uppercase' }}>Client Name</span>
                      <strong style={{ color: '#0f172a' }}>{deleteConfirmCase.clientName || '—'}</strong>
                    </div>
                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '600', color: '#64748b', textTransform: 'uppercase' }}>Court Name</span>
                      <strong style={{ color: '#0f172a' }}>{deleteConfirmCase.courtName || '—'}</strong>
                    </div>
                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '600', color: '#64748b', textTransform: 'uppercase' }}>Appearance Date</span>
                      <strong style={{ color: '#7c3aed' }}>{deleteConfirmCase.nextDate || 'Not Set'}</strong>
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '600', color: '#64748b', textTransform: 'uppercase' }}>For / Purpose</span>
                      <strong style={{ color: '#0f172a' }}>{deleteConfirmCase.nextFor || deleteConfirmCase.purpose || 'Court appearance'}</strong>
                    </div>
                  </div>

                  <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '10px 12px', borderRadius: '8px', fontSize: '12px', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                    <span>This will permanently delete the whole case and all its hearing history. To remove only the appearance date, use "Clear Date Only".</span>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap', borderTop: '1px solid #e2e8f0', paddingTop: '14px' }}>
                    <button type="button" className="btn-secondary" style={{ padding: '8px 14px' }} onClick={() => setDeleteConfirmCase(null)}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '8px 14px', borderColor: '#f59e0b', color: '#b45309', background: '#fffbeb', fontWeight: '600' }}
                      onClick={handleClearNextDateOnly}
                      title="Only clear the appearance date while keeping the case in Case Master"
                    >
                      Clear Date Only
                    </button>
                    <button type="submit" className="btn-primary" style={{ background: '#dc2626', borderColor: '#b91c1c', padding: '8px 16px' }}>
                      Delete Full Case
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
          <DataImportModal
            isOpen={showImportModal}
            onClose={() => setShowImportModal(false)}
            entityKey="appearances"
            onImported={(count) => showToast('success', `Successfully imported ${count} appearance date(s)!`)}
          />
        </main>
      </>
  )
}