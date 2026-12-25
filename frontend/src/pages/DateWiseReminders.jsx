import { useState, useEffect, useMemo, useDeferredValue } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import {
  BellRing, Calendar, Phone, Plus, Trash2, Edit3, Save, Printer,
  Download, ArrowLeft, ChevronRight, Search, CheckCircle2, AlertCircle,
  MessageSquare, User, LayoutGrid, List
} from 'lucide-react'
import Pagination from '../components/Pagination.jsx'
import PrintAdvocateHeader from '../components/PrintAdvocateHeader.jsx'
import { OFFICE } from '../data/menu.js'
import {
  getReminders, saveReminder, updateReminder, deleteReminder,
  getClients, getCases, onStorageUpdate
} from '../services/storageService.js'
import { api } from '../services/api.js'
import './management.css'

export default function DateWiseReminders() {
  const navigate = useNavigate()
  const location = useLocation()
  const backTarget = location.state?.returnTo || '/dashboard'
  const backLabel = location.state?.returnLabel || 'Dashboard'
  const [reminders, setReminders] = useState(() => getReminders())
  const [clients, setClients] = useState(() => getClients())
  const [cases, setCases] = useState(() => getCases())
  const [clientSearch, setClientSearch] = useState('')
  const [showClientDropdown, setShowClientDropdown] = useState(false)
  const [selectedDate, setSelectedDate] = useState(() => {
    const r = getReminders()
    return r.length > 0 ? (r[0].date || r[0].nextDate || r[0].hearingDate || '') : new Date().toISOString().split('T')[0]
  })
  const [search, setSearch] = useState('')
  const [toast, setToast] = useState(null)
  const [showAddModal, setShowAddModal] = useState(false)
  const [editingReminder, setEditingReminder] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [viewMode, setViewMode] = useState('table') // 'pdf' | 'table'
  const deferredSearch = useDeferredValue(search)
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)

  // New / Edit Reminder Form State
  const initialForm = {
    clientName: '',
    phone: '',
    caseNo: '',
    courtName: '',
    date: new Date().toISOString().split('T')[0],
    reasons: '',
    isOutsider: false,
  }
  const [formData, setFormData] = useState(initialForm)

  useEffect(() => {
    // Live API fetch on mount -> register in Network tab & hydrate
    api.getReminders().then((data) => {
      if (Array.isArray(data)) setReminders(data)
    }).catch(() => {})

    api.getClients().then((data) => {
      if (Array.isArray(data)) setClients(data)
    }).catch(() => {})

    api.getCases().then((data) => {
      if (Array.isArray(data)) setCases(data)
    }).catch(() => {})

    return onStorageUpdate(() => {
      setReminders(getReminders())
      setClients(getClients())
      setCases(getCases())
    })
  }, [])

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 3500)
      return () => clearTimeout(timer)
    }
  }, [toast])

  const showToast = (type, message) => setToast({ type, message })

  // Searchable client/case autofill suggestions (by Client Name, ID, or Case No.)
  const clientSearchMatches = (() => {
    const q = clientSearch.trim().toLowerCase()
    if (!q) return []
    const results = []
    const seen = new Set()

    // 1. Match by Case No. / Case Client
    cases.forEach((cs) => {
      const caseNo = String(cs.caseNo || '').trim()
      const cName = String(cs.clientName || '').trim()
      const cId = String(cs.clientId || '').trim()
      const cPhone = String(cs.phone || cs.clientPhone || '').trim()
      if (
        caseNo.toLowerCase().includes(q) ||
        cName.toLowerCase().includes(q) ||
        cId.toLowerCase().includes(q) ||
        cPhone.toLowerCase().includes(q)
      ) {
        const matchedClient = clients.find((c) => String(c.id) === cId)
        const key = `${cId}-${caseNo}`
        if (!seen.has(key)) {
          seen.add(key)
          results.push({
            key,
            clientId: cId,
            clientName: cName || matchedClient?.name || '',
            phone: cPhone || matchedClient?.phone || '',
            caseNo,
            courtName: cs.courtName || cs.nextCourt || '',
          })
        }
      }
    })

    // 2. Match directly from Clients list (by Name, ID, or Phone)
    clients.forEach((c) => {
      const cId = String(c.id || '').trim()
      const cName = String(c.name || '').trim()
      const cPhone = String(c.phone || '').trim()
      if (
        cName.toLowerCase().includes(q) ||
        cId.toLowerCase().includes(q) ||
        cPhone.toLowerCase().includes(q)
      ) {
        const linkedCase = cases.find((cs) => String(cs.clientId || '') === cId)
        const caseNo = linkedCase ? String(linkedCase.caseNo || '').trim() : ''
        const key = `${cId}-${caseNo}`
        if (!seen.has(key)) {
          seen.add(key)
          results.push({
            key,
            clientId: cId,
            clientName: cName,
            phone: cPhone,
            caseNo,
            courtName: linkedCase?.courtName || linkedCase?.nextCourt || '',
          })
        }
      }
    })

    return results.slice(0, 12)
  })()

  const handleSelectSearchSuggestion = (item) => {
    setFormData((prev) => ({
      ...prev,
      clientName: item.clientName || '',
      phone: item.phone || '',
      caseNo: item.caseNo || '',
      courtName: item.courtName || prev.courtName || '',
    }))
    setClientSearch(item.caseNo ? `${item.clientName} (${item.caseNo})` : item.clientName)
    setShowClientDropdown(false)
  }

  const handleClearSearchSuggestion = () => {
    setClientSearch('')
    setShowClientDropdown(false)
    setFormData((prev) => ({
      ...prev,
      clientName: '',
      phone: '',
      caseNo: '',
      courtName: '',
    }))
  }

  const handleOpenAddModal = () => {
    setEditingReminder(null)
    setClientSearch('')
    setShowClientDropdown(false)
    setFormData({
      ...initialForm,
      date: selectedDate || new Date().toISOString().split('T')[0],
      isOutsider: false,
    })
    setShowAddModal(true)
  }

  const handleOpenEditModal = (rem) => {
    setEditingReminder(rem)
    setClientSearch('')
    setShowClientDropdown(false)
    setFormData({
      clientName: rem.clientName || '',
      phone: rem.phone || '',
      caseNo: rem.caseNo || '',
      courtName: rem.courtName || rem.courtNo || '',
      date: rem.date || rem.nextDate || rem.hearingDate || '',
      reasons: rem.reasons || rem.for || rem.stage || '',
      isOutsider: Boolean(rem.isOutsider),
    })
    setShowAddModal(true)
  }

  const handleSaveReminder = (e) => {
    e.preventDefault()
    if (!formData.clientName.trim() || !formData.date || !formData.reasons.trim()) {
      showToast('error', 'Please fill in Client Name, Date and Reasons.')
      return
    }

    try {
      if (editingReminder) {
        updateReminder(editingReminder.id, formData)
        showToast('success', `Reminder for ${formData.clientName} updated!`)
      } else {
        saveReminder(formData)
        showToast('success', `Reminder for ${formData.clientName} created for ${formData.date}!`)
      }
      setShowAddModal(false)
    } catch (err) {
      showToast('error', err.message || 'Operation failed.')
    }
  }

  const confirmDelete = () => {
    if (!deleteTarget) return
    try {
      deleteReminder(deleteTarget.id)
      showToast('success', `Reminder deleted.`)
    } catch (err) {
      showToast('error', err.message || 'Deletion failed.')
    } finally {
      setDeleteTarget(null)
    }
  }

  // Filter reminders by selectedDate and search (memoized)
  const filteredReminders = useMemo(() => {
    const q = deferredSearch.toLowerCase()
    return reminders.filter((r) => {
      const rDate = r.date || r.nextDate || r.hearingDate || ''
      const matchesDate = !selectedDate || rDate === selectedDate
      const rReasons = r.reasons || r.for || r.stage || ''
      const matchesSearch =
        !q ||
        (r.clientName && r.clientName.toLowerCase().includes(q)) ||
        (r.phone && r.phone.includes(q)) ||
        (r.caseNo && r.caseNo.toLowerCase().includes(q)) ||
        (rReasons && rReasons.toLowerCase().includes(q)) ||
        (r.courtName && r.courtName.toLowerCase().includes(q))

      return matchesDate && matchesSearch
    })
  }, [reminders, selectedDate, deferredSearch])

  const totalPages = Math.max(1, Math.ceil(filteredReminders.length / pageSize))
  const safePage = Math.min(currentPage, totalPages)
  const paginatedReminders = useMemo(
    () => filteredReminders.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredReminders, safePage, pageSize]
  )

  // WhatsApp click-to-chat
  const handleSendWhatsApp = (rem) => {
    const cleanPhone = String(rem.phone || '').replace(/[\s-+]/g, '')
    if (!cleanPhone || cleanPhone.length < 10) {
      showToast('error', 'Mobile number missing or invalid.')
      return
    }
    const remReasons = rem.reasons || rem.for || rem.stage || 'Court Appearance'
    const remDate = rem.date || rem.nextDate || rem.hearingDate || 'Today'
    const msg = `CHAMBERS REMINDER (${OFFICE.name}):\nDear ${rem.clientName},\nThis is an advance court & chamber notice regarding:\n${remReasons}\nDate: ${remDate}\nChambers: ${OFFICE.address}`
    const phoneWithCountry = cleanPhone.startsWith('91') ? cleanPhone : `91${cleanPhone}`
    window.open(`https://wa.me/${phoneWithCountry}?text=${encodeURIComponent(msg)}`, '_blank')
    showToast('success', `WhatsApp launched for ${rem.clientName}!`)
  }

  return (
    <>

        <main className="dash mgmt-page">
          <div className="crumbs">
            <button className="crumbs-link" onClick={() => navigate(backTarget)}>
              <ArrowLeft size={13} />
              <span>{backLabel}</span>
            </button>
            <ChevronRight size={12} className="crumbs-sep" />
            <span className="crumbs-muted">Reports</span>
            <ChevronRight size={12} className="crumbs-sep" />
            <b className="crumbs-active">Date-Wise Reminders (PDF)</b>
          </div>

          <div className="mgmt-header">
            <div className="mgmt-header-left">
              <span className="mgmt-icon-badge" style={{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca' }}>
                <BellRing size={20} strokeWidth={2.2} />
              </span>
              <div>
                <div className="mgmt-tag-row">
                  <span className="tag-muted" style={{ background: '#fee2e2', color: '#991b1b', border: '1px solid #fca5a5' }}>
                    Module 12: Client Spec (Software.pdf)
                  </span>
                  <span className="tag-muted">{filteredReminders.length} Scheduled Reminders</span>
                </div>
                <h1 className="mgmt-title">DATE WISE REMINDERS FOR ANUPAM MAITY</h1>
                <p className="mgmt-desc">Exact specification from client PDF: Client Name, Mob. No. &amp; Reasons with date filtering</p>
              </div>
            </div>
            <div className="mgmt-header-actions">
              <div style={{ display: 'flex', border: '1px solid #cbd5e1', borderRadius: '6px', overflow: 'hidden' }}>
                <button
                  type="button"
                  style={{ padding: '6px 10px', background: viewMode === 'pdf' ? '#0f172a' : '#ffffff', color: viewMode === 'pdf' ? '#ffffff' : '#475569', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}
                  onClick={() => setViewMode('pdf')}
                >
                  <LayoutGrid size={13} /> PDF Card Layout
                </button>
                <button
                  type="button"
                  style={{ padding: '6px 10px', background: viewMode === 'table' ? '#0f172a' : '#ffffff', color: viewMode === 'table' ? '#ffffff' : '#475569', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}
                  onClick={() => setViewMode('table')}
                >
                  <List size={13} /> Table Layout
                </button>
              </div>
              <button className="btn-primary" onClick={handleOpenAddModal}>
                <Plus size={14} />
                <span>Add Reminder</span>
              </button>
              <button className="btn-secondary" onClick={() => window.print()}>
                <Printer size={14} />
                <span>Print</span>
              </button>
              <button className="btn-secondary" onClick={() => navigate(backTarget)}>
                <ArrowLeft size={14} />
                <span>{backLabel}</span>
              </button>
            </div>
          </div>

          {toast && (
            <div className={`mgmt-toast toast-${toast.type}`}>
              {toast.type === 'success' && <CheckCircle2 size={16} />}
              {toast.type === 'error' && <AlertCircle size={16} />}
              <span>{toast.message}</span>
            </div>
          )}

          {/* Date Selector & Search Bar */}
          <div className="panel no-print" style={{ padding: '14px 18px', background: '#ffffff', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '16px', display: 'flex', gap: '14px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '14px', fontWeight: '800', color: '#0f172a' }}>Date.-</span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="form-input"
                style={{ width: '180px', fontWeight: '600' }}
              />
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '11px', padding: '4px 8px' }}
                onClick={() => setSelectedDate('')}
              >
                All Dates
              </button>
            </div>

            <div style={{ width: '320px', maxWidth: '100%', position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
              <input
                type="text"
                placeholder="Search Client Name, Mobile, Reason..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="form-input"
                style={{ paddingLeft: '32px', fontSize: '12px' }}
              />
            </div>
          </div>

          {/* ================= VIEW 1: EXACT PDF SPECIFICATION CARD VIEW ================= */}
          {viewMode === 'pdf' && (
            <div className="panel no-print" style={{ background: '#ffffff', borderRadius: '8px', border: '2px solid #0f172a', padding: '24px', boxShadow: '0 4px 12px rgba(0,0,0,0.06)' }}>
              {/* PDF Header Banner */}
              <div style={{ background: '#dc2626', color: '#ffffff', padding: '10px 16px', textAlign: 'center', fontWeight: '900', fontSize: '16px', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: '24px' }}>
                DATE WISE REMINDERS FOR ANUPAM MAITY
              </div>

              {selectedDate && (
                <div style={{ textAlign: 'right', fontWeight: '700', fontSize: '13px', color: '#0f172a', marginBottom: '16px' }}>
                  Reminder Date: <u>{selectedDate}</u>
                </div>
              )}

              {filteredReminders.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px 20px', color: '#64748b' }}>
                  <AlertCircle size={24} style={{ margin: '0 auto 8px', display: 'block', color: '#94a3b8' }} />
                  No reminders scheduled for <strong>{selectedDate || 'all dates'}</strong>.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  {paginatedReminders.map((rem, idx) => (
                    <div
                      key={rem.id}
                      className="reminder-pdf-card"
                      style={{
                        border: '1.5px solid #0f172a',
                        borderRadius: '4px',
                        padding: '14px 18px',
                        background: '#ffffff',
                        display: 'grid',
                        gridTemplateColumns: '1.5fr 1.2fr 3fr auto',
                        gap: '16px',
                        alignItems: 'center',
                      }}
                    >
                      {/* 1. Client Name : */}
                      <div>
                        <strong>{(safePage - 1) * pageSize + idx + 1}. Client Name :</strong>{' '}
                        <span style={{ fontWeight: '700', color: '#0f172a' }}>{rem.clientName}</span>
                        {rem.isOutsider && (
                          <span style={{ marginLeft: '6px', fontSize: '10px', fontWeight: '700', padding: '1px 6px', borderRadius: '4px', background: '#fef3c7', color: '#b45309', border: '1px solid #fcd34d' }}>
                            OUTSIDER
                          </span>
                        )}
                        {(rem.caseNo || rem.courtName || rem.courtNo) && (
                          <div style={{ fontSize: '12px', color: '#475569', marginTop: '3px' }}>
                            {rem.caseNo ? <span><strong>Case No:</strong> {rem.caseNo}</span> : null}
                            {rem.caseNo && (rem.courtName || rem.courtNo) ? ' · ' : ''}
                            {(rem.courtName || rem.courtNo) ? <span><strong>Court:</strong> {rem.courtName || rem.courtNo}</span> : null}
                          </div>
                        )}
                      </div>

                      {/* Mob. No.- */}
                      <div>
                        <strong>Mob. No.-</strong>{' '}
                        <span style={{ fontWeight: '700', color: '#0f172a' }}>{rem.phone || '—'}</span>
                      </div>

                      {/* Reasons */}
                      <div>
                        <strong>Reasons :</strong>{' '}
                        <span style={{ color: '#334155', lineHeight: '1.4' }}>{rem.reasons || rem.for || rem.stage || '—'}</span>
                      </div>

                      {/* Actions */}
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          type="button"
                          className="btn-icon-subtle"
                          style={{ padding: '4px 8px', background: '#dcfce7', border: '1px solid #86efac', color: '#15803d', cursor: 'pointer', borderRadius: '4px' }}
                          onClick={() => handleSendWhatsApp(rem)}
                          title="Send WhatsApp Reminder"
                        >
                          <MessageSquare size={13} color="#16a34a" />
                        </button>
                        <button
                          type="button"
                          className="btn-icon-subtle"
                          style={{ padding: '4px 6px', border: '1px solid #cbd5e1', background: '#ffffff', cursor: 'pointer', borderRadius: '4px' }}
                          onClick={() => handleOpenEditModal(rem)}
                          title="Edit Reminder"
                        >
                          <Edit3 size={13} color="#475569" />
                        </button>
                        <button
                          type="button"
                          className="btn-icon-subtle"
                          style={{ padding: '4px 6px', border: '1px solid #fecaca', background: '#fff1f2', cursor: 'pointer', borderRadius: '4px' }}
                          onClick={() => setDeleteTarget(rem)}
                          title="Delete Reminder"
                        >
                          <Trash2 size={13} color="#dc2626" />
                        </button>
                      </div>
                    </div>
                  ))}
                  <Pagination
                    currentPage={safePage}
                    totalItems={filteredReminders.length}
                    pageSize={pageSize}
                    pageSizeOptions={[25, 50, 100]}
                    onPageChange={setCurrentPage}
                    onPageSizeChange={(sz) => {
                      setPageSize(sz)
                      setCurrentPage(1)
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* ================= VIEW 2: TABLE LAYOUT ================= */}
          {viewMode === 'table' && (
            <div className="panel no-print" style={{ background: '#ffffff', borderRadius: '8px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
              <div className="panel-card-head">
                <div className="pch-title">
                  <span className="pch-dot" style={{ background: '#dc2626' }} />
                  <h3>Reminders Roster ({selectedDate || 'All Dates'})</h3>
                </div>
                <span className="panel-count">{filteredReminders.length} Entries</span>
              </div>

              <div className="table-scroll-container">
                <table className="mgmt-table">
                  <thead>
                    <tr>
                      <th style={{ width: '45px' }}>#</th>
                      <th style={{ width: '95px' }}>DATE</th>
                      <th>CLIENT NAME</th>
                      <th style={{ width: '130px' }}>CASE NO.</th>
                      <th style={{ width: '125px' }}>COURT NO.</th>
                      <th style={{ width: '120px' }}>MOB. NO.</th>
                      <th>REASONS</th>
                      <th className="no-print" style={{ width: '120px', textAlign: 'center' }}>ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredReminders.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="empty-table-cell">
                          <AlertCircle size={18} className="empty-ic" />
                          <span>No reminders scheduled for this criteria.</span>
                        </td>
                      </tr>
                    ) : (
                      paginatedReminders.map((rem, idx) => (
                        <tr key={rem.id}>
                          <td><b>{(safePage - 1) * pageSize + idx + 1}</b></td>
                          <td><span className="cell-date">{rem.date || rem.nextDate || rem.hearingDate || '—'}</span></td>
                          <td>
                            <strong className="primary-text">{rem.clientName}</strong>
                            {rem.isOutsider && (
                              <span style={{ marginLeft: '6px', fontSize: '10px', fontWeight: '700', padding: '1px 6px', borderRadius: '4px', background: '#fef3c7', color: '#b45309', border: '1px solid #fcd34d' }}>
                                OUTSIDER
                              </span>
                            )}
                          </td>
                          <td><span style={{ fontSize: '12.5px', fontWeight: '600', color: '#0f172a' }}>{rem.caseNo || '—'}</span></td>
                          <td><span style={{ fontSize: '12.5px', fontWeight: '600', color: '#334155' }}>{rem.courtName || rem.courtNo || '—'}</span></td>
                          <td><span className="cell-phone">{rem.phone || '—'}</span></td>
                          <td><span style={{ fontSize: '13px', color: '#334155' }}>{rem.reasons || rem.for || rem.stage || '—'}</span></td>
                          <td className="no-print" style={{ textAlign: 'center' }}>
                            <div style={{ display: 'flex', justifyContent: 'center', gap: '4px' }}>
                              <button
                                type="button"
                                className="btn-icon-subtle"
                                style={{ padding: '3px 6px', background: '#dcfce7', border: '1px solid #86efac', cursor: 'pointer' }}
                                onClick={() => handleSendWhatsApp(rem)}
                                title="WhatsApp"
                              >
                                <MessageSquare size={12} color="#16a34a" />
                              </button>
                              <button
                                type="button"
                                className="btn-icon-subtle"
                                style={{ padding: '3px 6px', border: '1px solid #cbd5e1', cursor: 'pointer' }}
                                onClick={() => handleOpenEditModal(rem)}
                                title="Edit"
                              >
                                <Edit3 size={12} color="#475569" />
                              </button>
                              <button
                                type="button"
                                className="btn-icon-subtle"
                                style={{ padding: '3px 6px', border: '1px solid #fecaca', background: '#fff1f2', cursor: 'pointer' }}
                                onClick={() => setDeleteTarget(rem)}
                                title="Delete"
                              >
                                <Trash2 size={12} color="#dc2626" />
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
                currentPage={safePage}
                totalItems={filteredReminders.length}
                pageSize={pageSize}
                pageSizeOptions={[25, 50, 100]}
                onPageChange={setCurrentPage}
                onPageSizeChange={(sz) => {
                  setPageSize(sz)
                  setCurrentPage(1)
                }}
              />
            </div>
          )}

          {/* ================= PRINT-ONLY A4 TABLE LAYOUT (9 CLIENTS PER PAGE) ================= */}
          <div className="printable-docket" style={{ padding: 0 }}>
            {(() => {
              const perPage = 9
              const pages = []
              for (let i = 0; i < filteredReminders.length; i += perPage) {
                pages.push(filteredReminders.slice(i, i + perPage))
              }
              if (pages.length === 0) pages.push([])
              return pages.map((pageRows, pIdx) => (
                <div
                  key={`rem-print-page-${pIdx}`}
                  style={{
                    pageBreakAfter: pIdx < pages.length - 1 ? 'always' : 'auto',
                    breakAfter: pIdx < pages.length - 1 ? 'page' : 'auto',
                    paddingBottom: '6px',
                  }}
                >
                  <PrintAdvocateHeader
                    title="DATE WISE REMINDERS FOR ANUPAM MAITY"
                    meta={`Date: ${selectedDate || 'All Dates'} · Page ${pIdx + 1} of ${pages.length} (${filteredReminders.length} Entries)`}
                  />
                  <table className="mgmt-table" style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #475569' }}>
                    <thead>
                      <tr>
                        <th style={{ width: '44px', textAlign: 'center' }}>SL</th>
                        <th style={{ width: '84px' }}>DATE</th>
                        <th style={{ width: '30%' }}>CLIENT NAME &amp; CASE / COURT</th>
                        <th style={{ width: '24%' }}>MOB. NO.</th>
                        <th>REASONS / MATTERS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageRows.length === 0 ? (
                        <tr>
                          <td colSpan={5} style={{ textAlign: 'center', padding: '14px' }}>
                            No reminders scheduled for this criteria.
                          </td>
                        </tr>
                      ) : (
                        pageRows.map((rem, idx) => (
                          <tr key={`pr-${rem.id}-${idx}`}>
                            <td style={{ textAlign: 'center', fontWeight: '700' }}>{pIdx * perPage + idx + 1}</td>
                            <td style={{ fontWeight: '700' }}>{rem.date || rem.nextDate || rem.hearingDate || '—'}</td>
                            <td>
                              <strong style={{ color: '#0f172a' }}>{rem.clientName}</strong>
                              {(rem.caseNo || rem.courtName || rem.courtNo) && (
                                <div style={{ fontSize: '8.5px', color: '#334155', marginTop: '2px' }}>
                                  {rem.caseNo ? `Case: ${rem.caseNo}` : ''}
                                  {rem.caseNo && (rem.courtName || rem.courtNo) ? ' · ' : ''}
                                  {(rem.courtName || rem.courtNo) ? `Court: ${rem.courtName || rem.courtNo}` : ''}
                                </div>
                              )}
                            </td>
                            <td style={{ fontWeight: '600' }}>{rem.phone || '—'}</td>
                            <td>{rem.reasons || rem.for || rem.stage || '—'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              ))
            })()}
          </div>

          {/* Add / Edit Reminder Modal */}
          {showAddModal && (
            <div className="mgmt-modal-overlay" onClick={() => setShowAddModal(false)}>
              <div
                className="mgmt-modal-box"
                style={{
                  maxWidth: '500px',
                  width: '92%',
                  padding: '22px 24px',
                  border: '1.5px solid #cbd5e1',
                  borderRadius: '12px',
                  boxShadow: '0 20px 40px rgba(15, 23, 42, 0.22)',
                  maxHeight: '88vh',
                  overflowY: 'auto',
                  background: '#ffffff'
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="mgmt-modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px', marginBottom: '14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <h3 style={{ margin: 0, fontSize: '16px', fontWeight: '700', color: '#0f172a' }}>
                      {editingReminder
                        ? 'Edit Reminder'
                        : formData.isOutsider
                          ? 'Add Outsider Reminder'
                          : 'Add New Chamber Reminder'}
                    </h3>
                    {formData.isOutsider && (
                      <span style={{ fontSize: '10px', fontWeight: '700', padding: '2px 7px', borderRadius: '4px', background: '#fef3c7', color: '#b45309', border: '1px solid #fcd34d' }}>
                        OUTSIDER
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="clear-search-btn"
                    onClick={() => setShowAddModal(false)}
                    style={{ width: '28px', height: '28px', borderRadius: '6px', border: '1px solid #e2e8f0', background: '#f8fafc', cursor: 'pointer', display: 'grid', placeItems: 'center' }}
                  >
                    ✕
                  </button>
                </div>

                <form onSubmit={handleSaveReminder}>
                  {!editingReminder && (
                    <div style={{ display: 'flex', gap: '6px', marginBottom: '12px', background: '#f1f5f9', padding: '4px', borderRadius: '8px' }}>
                      <button
                        type="button"
                        onClick={() => setFormData((prev) => ({ ...prev, isOutsider: false }))}
                        style={{
                          flex: 1,
                          padding: '6px 10px',
                          fontSize: '12px',
                          fontWeight: '700',
                          borderRadius: '6px',
                          border: 'none',
                          cursor: 'pointer',
                          background: !formData.isOutsider ? '#ffffff' : 'transparent',
                          color: !formData.isOutsider ? '#0f172a' : '#64748b',
                          boxShadow: !formData.isOutsider ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                        }}
                      >
                        Registered Client
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setClientSearch('')
                          setShowClientDropdown(false)
                          setFormData((prev) => ({ ...prev, isOutsider: true }))
                        }}
                        style={{
                          flex: 1,
                          padding: '6px 10px',
                          fontSize: '12px',
                          fontWeight: '700',
                          borderRadius: '6px',
                          border: 'none',
                          cursor: 'pointer',
                          background: formData.isOutsider ? '#fffbeb' : 'transparent',
                          color: formData.isOutsider ? '#b45309' : '#64748b',
                          boxShadow: formData.isOutsider ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                        }}
                      >
                        Outsider (Non-Registered)
                      </button>
                    </div>
                  )}

                  {!formData.isOutsider && (
                  <div className="form-field" style={{ marginBottom: '12px', position: 'relative' }}>
                    <label className="field-lbl">Search Client (Name, ID, or Case No.)</label>
                    <div style={{ position: 'relative' }}>
                      <Search
                        size={14}
                        style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', pointerEvents: 'none' }}
                      />
                      <input
                        type="text"
                        className="form-input"
                        style={{ paddingLeft: '32px', paddingRight: clientSearch ? '30px' : '10px' }}
                        value={clientSearch}
                        onChange={(e) => {
                          setClientSearch(e.target.value)
                          setShowClientDropdown(true)
                        }}
                        onFocus={() => {
                          if (clientSearch.trim()) setShowClientDropdown(true)
                        }}
                        placeholder="Type client name, ID, or case no. to search..."
                      />
                      {clientSearch && (
                        <button
                          type="button"
                          onClick={handleClearSearchSuggestion}
                          title="Clear selected client"
                          style={{
                            position: 'absolute',
                            right: '8px',
                            top: '50%',
                            transform: 'translateY(-50%)',
                            border: 'none',
                            background: '#e2e8f0',
                            color: '#334155',
                            width: '18px',
                            height: '18px',
                            borderRadius: '50%',
                            fontSize: '12px',
                            lineHeight: 1,
                            cursor: 'pointer',
                            display: 'grid',
                            placeItems: 'center',
                          }}
                        >
                          ×
                        </button>
                      )}
                    </div>

                    {showClientDropdown && clientSearch.trim() && (
                      <div
                        style={{
                          position: 'absolute',
                          top: '100%',
                          left: 0,
                          right: 0,
                          zIndex: 50,
                          background: '#ffffff',
                          border: '1px solid #cbd5e1',
                          borderRadius: '8px',
                          marginTop: '4px',
                          maxHeight: '210px',
                          overflowY: 'auto',
                          boxShadow: '0 10px 25px rgba(15, 23, 42, 0.14)',
                        }}
                      >
                        {clientSearchMatches.length === 0 ? (
                          <div style={{ padding: '10px 12px', fontSize: '12px', color: '#64748b' }}>
                            No matching client or case found.
                          </div>
                        ) : (
                          clientSearchMatches.map((item) => (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => handleSelectSearchSuggestion(item)}
                              style={{
                                width: '100%',
                                textAlign: 'left',
                                padding: '8px 12px',
                                border: 'none',
                                borderBottom: '1px solid #f1f5f9',
                                background: '#ffffff',
                                cursor: 'pointer',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '2px',
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                                <strong style={{ fontSize: '12.5px', color: '#0f172a' }}>{item.clientName}</strong>
                                {item.clientId && (
                                  <span style={{ fontSize: '10.5px', fontWeight: '700', color: '#2563eb', background: '#eff6ff', padding: '1px 6px', borderRadius: '4px' }}>
                                    ID: {item.clientId}
                                  </span>
                                )}
                              </div>
                              <div style={{ fontSize: '11.5px', color: '#475569' }}>
                                {item.phone || 'No Phone'}
                                {item.caseNo ? ` · Case: ${item.caseNo}` : ''}
                                {item.courtName ? ` · Court: ${item.courtName}` : ''}
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                  )}

                  <div className="form-field" style={{ marginBottom: '10px' }}>
                    <label className="field-lbl">Client Full Name <span className="req">*</span></label>
                    <input
                      type="text"
                      className="form-input"
                      value={formData.clientName}
                      onChange={(e) => setFormData((p) => ({ ...p, clientName: e.target.value }))}
                      placeholder="e.g. Rajesh Kumar Sharma"
                      required
                    />
                  </div>

                  <div className="form-row-2" style={{ marginBottom: '10px' }}>
                    <div className="form-field">
                      <label className="field-lbl">Mobile Number</label>
                      <input
                        type="tel"
                        className="form-input"
                        value={formData.phone}
                        onChange={(e) => setFormData((p) => ({ ...p, phone: e.target.value }))}
                        placeholder="10-digit mobile"
                      />
                    </div>
                    <div className="form-field">
                      <label className="field-lbl">Reminder Date <span className="req">*</span></label>
                      <input
                        type="date"
                        className="form-input"
                        value={formData.date}
                        onChange={(e) => setFormData((p) => ({ ...p, date: e.target.value }))}
                        required
                      />
                    </div>
                  </div>

                  <div className="form-row-2" style={{ marginBottom: '10px' }}>
                    <div className="form-field">
                      <label className="field-lbl">Case No.</label>
                      <input
                        type="text"
                        className="form-input"
                        value={formData.caseNo}
                        onChange={(e) => setFormData((p) => ({ ...p, caseNo: e.target.value }))}
                        placeholder="e.g. MATSUIT-599/24"
                      />
                    </div>
                    <div className="form-field">
                      <label className="field-lbl">Court No.</label>
                      <input
                        type="text"
                        className="form-input"
                        value={formData.courtName}
                        onChange={(e) => setFormData((p) => ({ ...p, courtName: e.target.value }))}
                        placeholder="e.g. ACJM, ADJ-1, Court No. 2"
                      />
                    </div>
                  </div>

                  <div className="form-field" style={{ marginBottom: '16px' }}>
                    <label className="field-lbl">Reasons / Matters for Adv. Anupam Maity <span className="req">*</span></label>
                    <textarea
                      rows={3}
                      className="form-input form-textarea"
                      style={{ height: 'auto', padding: '8px 10px' }}
                      value={formData.reasons}
                      onChange={(e) => setFormData((p) => ({ ...p, reasons: e.target.value }))}
                      placeholder="e.g. Production of certified deed; witness cross-examination; anticipatory bail reminder..."
                      required
                    />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '12px', borderTop: '1px solid #e2e8f0' }}>
                    <button type="button" className="btn-secondary" onClick={() => setShowAddModal(false)}>Cancel</button>
                    <button type="submit" className="btn-primary" style={{ background: '#dc2626', borderColor: '#b91c1c' }}>
                      {editingReminder ? 'Update Reminder' : 'Save Reminder'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Delete Modal */}
          {deleteTarget && (
            <div className="mgmt-modal-overlay" onClick={() => setDeleteTarget(null)}>
              <div
                className="mgmt-modal-box"
                style={{
                  maxWidth: '430px',
                  width: '92%',
                  padding: '22px 24px',
                  border: '1.5px solid #cbd5e1',
                  borderRadius: '12px',
                  boxShadow: '0 20px 40px rgba(15, 23, 42, 0.22)',
                  background: '#ffffff'
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px', paddingBottom: '12px', borderBottom: '1px solid #e2e8f0' }}>
                  <div style={{ width: '38px', height: '38px', borderRadius: '50%', background: '#fee2e2', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                    <Trash2 size={18} color="#dc2626" />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '15px', fontWeight: '700', color: '#991b1b' }}>Delete Reminder?</h3>
                    <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748b' }}>This action cannot be undone.</p>
                  </div>
                </div>
                <p style={{ fontSize: '13px', color: '#334155', lineHeight: '1.5', margin: '0 0 18px' }}>
                  Are you sure you want to delete this reminder for <strong>{deleteTarget.clientName}</strong> on <strong>{deleteTarget.date}</strong>?
                </p>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '12px', borderTop: '1px solid #e2e8f0' }}>
                  <button className="btn-secondary" onClick={() => setDeleteTarget(null)}>Cancel</button>
                  <button className="btn-primary" style={{ background: '#dc2626', borderColor: '#b91c1c' }} onClick={confirmDelete}>
                    Confirm Delete
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </>
  )
}