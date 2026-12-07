import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  BadgeIndianRupee, Save, RefreshCw, Printer, XCircle, Search,
  Calendar, Phone, ArrowLeft, CheckCircle2, AlertCircle, ChevronRight,
  IndianRupee, Trash2, ShieldCheck, UserCheck, Users, Clock, Upload
} from 'lucide-react'
import DataImportModal from '../components/DataImportModal.jsx'
import { OFFICE } from '../data/menu.js'
import {
  getConsultancyFees, saveConsultancyFee, updateConsultancyFee,
  deleteConsultancyFee, getWaitingList, onStorageUpdate
} from '../services/storageService.js'
import { api } from '../services/api.js'
import './management.css'

export default function ConsultancyFees() {
  const navigate = useNavigate()
  const [records, setRecords] = useState(() => getConsultancyFees())
  const [selectedId, setSelectedId] = useState(null)
  const [search, setSearch] = useState('')
  const [toast, setToast] = useState(null)
  const [loading, setLoading] = useState(false)
  const [showImportModal, setShowImportModal] = useState(false)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [itemToDelete, setItemToDelete] = useState(null)
  const [receiptToPrint, setReceiptToPrint] = useState(null)
  const [hoveredBtn, setHoveredBtn] = useState(null)
  const [activeTab, setActiveTab] = useState('receipts')
  const [waitingQueue, setWaitingQueue] = useState(() => getWaitingList())
  const [queueDateFilter, setQueueDateFilter] = useState('')
  const [queueStatusFilter, setQueueStatusFilter] = useState('All')
  const [queueSearch, setQueueSearch] = useState('')

  // Form State - IMPORTANT: NO CASE ID FIELD
  const getInitialForm = () => ({
    clientName: '',
    phone: '',
    consultationDate: new Date().toISOString().split('T')[0],
    amount: '',
    paymentMode: 'Cash',
    remarks: '',
  })
  const [formData, setFormData] = useState(getInitialForm)
  const [errors, setErrors] = useState({})

  useEffect(() => {
    api.getConsultancyFees().then((data) => {
      if (Array.isArray(data) && data.length > 0) {
        setRecords(data)
      }
    }).catch(() => {})

    api.getWaitingList().then((data) => {
      if (Array.isArray(data)) {
        setWaitingQueue(data)
      }
    }).catch(() => {})

    return onStorageUpdate(() => {
      setRecords(getConsultancyFees())
      setWaitingQueue(getWaitingList())
    })
  }, [])

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 3500)
      return () => clearTimeout(timer)
    }
  }, [toast])

  const showToast = (type, message) => setToast({ type, message })

  const handleChange = (e) => {
    const { name, value } = e.target
    setFormData((prev) => ({ ...prev, [name]: value }))
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: null }))
  }

  const validateForm = () => {
    const errs = {}
    if (!formData.clientName.trim()) errs.clientName = 'Client Name is required'
    if (!formData.phone.trim()) {
      errs.phone = 'Mobile number is required'
    } else if (!/^\d{10}$/.test(formData.phone.replace(/[\s-+]/g, ''))) {
      errs.phone = 'Enter valid 10-digit mobile number'
    }
    if (!formData.amount || Number(formData.amount) <= 0) {
      errs.amount = 'Enter valid consultancy fee amount'
    }
    if (!formData.consultationDate) errs.consultationDate = 'Date is required'
    setErrors(errs)
    return Object.keys(errs).length === 0
  }

  const handleSelectRecord = (rec) => {
    setSelectedId(rec.id)
    setFormData({
      clientName: rec.clientName || '',
      phone: rec.phone || '',
      consultationDate: rec.consultationDate || '',
      amount: String(rec.amount || ''),
      paymentMode: rec.paymentMode || 'Cash',
      remarks: rec.remarks || '',
    })
    setErrors({})
    showToast('info', `Selected consultation receipt ${rec.id}`)
  }

  const handleClear = () => {
    setSelectedId(null)
    setFormData(getInitialForm())
    setErrors({})
  }

  const handleSave = (e) => {
    e.preventDefault()
    if (!validateForm()) return

    setLoading(true)
    setTimeout(() => {
      try {
        const saved = saveConsultancyFee(formData)
        setSelectedId(saved.id)
        showToast('success', `Consultancy fee (₹${Number(saved.amount).toLocaleString('en-IN')}) saved for ${saved.clientName}!`)
      } catch (err) {
        showToast('error', err.message || 'Failed to save consultancy record.')
      } finally {
        setLoading(false)
      }
    }, 120)
  }

  const handleUpdate = (e) => {
    e.preventDefault()
    if (!selectedId) return
    if (!validateForm()) return

    setLoading(true)
    setTimeout(() => {
      try {
        const updated = updateConsultancyFee(selectedId, formData)
        showToast('success', `Consultancy record ${updated.id} updated!`)
      } catch (err) {
        showToast('error', err.message || 'Failed to update record.')
      } finally {
        setLoading(false)
      }
    }, 120)
  }

  const confirmDelete = () => {
    if (!itemToDelete) return
    try {
      deleteConsultancyFee(itemToDelete.id)
      if (selectedId === itemToDelete.id) handleClear()
      showToast('success', `Consultancy record ${itemToDelete.id} deleted.`)
    } catch (err) {
      showToast('error', err.message || 'Failed to delete.')
    } finally {
      setShowDeleteModal(false)
      setItemToDelete(null)
    }
  }

  const handleUseQueueClient = (item) => {
    setSelectedId(null)
    setFormData({
      clientName: item.clientName || item.name || '',
      phone: (item.phone || item.phoneNo || item.mobile || '').replace(/\D/g, '').slice(-10),
      consultationDate: item.date || item.queueDate || new Date().toISOString().split('T')[0],
      amount: '',
      paymentMode: 'Cash',
      remarks: item.address || item.purpose || '',
    })
    setErrors({})
    showToast('info', `Loaded ${item.clientName || item.name} into consultancy form`)
  }

  const todayStr = new Date().toISOString().split('T')[0]
  const filteredQueue = waitingQueue
    .filter((w) => {
      const itemDate = w.date || w.queueDate || ''
      if (queueDateFilter && itemDate !== queueDateFilter) return false
      if (queueStatusFilter !== 'All' && (w.status || 'Waiting') !== queueStatusFilter) return false
      if (!queueSearch.trim()) return true
      const q = queueSearch.toLowerCase()
      return (
        (w.clientName && w.clientName.toLowerCase().includes(q)) ||
        (w.name && w.name.toLowerCase().includes(q)) ||
        (w.phone && w.phone.includes(q)) ||
        (w.phoneNo && w.phoneNo.includes(q)) ||
        (w.mobile && w.mobile.includes(q)) ||
        (w.address && w.address.toLowerCase().includes(q)) ||
        (w.status && w.status.toLowerCase().includes(q)) ||
        (w.consultancyType && w.consultancyType.toLowerCase().includes(q)) ||
        itemDate.includes(q)
      )
    })
    .sort((a, b) => {
      const da = a.date || a.queueDate || ''
      const db = b.date || b.queueDate || ''
      if (da !== db) return db.localeCompare(da)
      return Number(b.id) - Number(a.id)
    })

  const filteredRecords = records.filter((r) => {
    const q = search.toLowerCase()
    return (
      (r.clientName && r.clientName.toLowerCase().includes(q)) ||
      (r.phone && r.phone.includes(q)) ||
      (r.id && r.id.toLowerCase().includes(q)) ||
      (r.remarks && r.remarks.toLowerCase().includes(q)) ||
      (r.consultationDate && r.consultationDate.includes(q))
    )
  })

  const totalConsultancyAmt = filteredRecords.reduce((acc, r) => acc + Number(r.amount || 0), 0)

  const handlePrintReceipt = (rec) => {
    setReceiptToPrint(rec)
    setTimeout(() => {
      window.print()
    }, 100)
  }

  return (
    <>

        <main className="dash mgmt-page">
          <div className="crumbs">
            <button className="crumbs-link" onClick={() => navigate('/dashboard')}>
              <ArrowLeft size={13} />
              <span>Dashboard</span>
            </button>
            <ChevronRight size={12} className="crumbs-sep" />
            <span className="crumbs-muted">Data Entry</span>
            <ChevronRight size={12} className="crumbs-sep" />
            <b className="crumbs-active">Consultancy Fees (Direct Advice)</b>
          </div>

          <div className="mgmt-header">
            <div className="mgmt-header-left">
              <span className="mgmt-icon-badge" style={{ background: '#f0fdfa', color: '#0d9488', border: '1px solid #99f6e4' }}>
                <BadgeIndianRupee size={20} strokeWidth={2.2} />
              </span>
              <div>
                <div className="mgmt-tag-row">
                  <span className="tag-muted" style={{ color: '#0f766e', background: '#ccfbf1', border: '1px solid #99f6e4' }}>
                    Module 8: Direct Chamber Legal Advice
                  </span>
                  <span className="tag-muted">Independent Record — No Case ID Generated</span>
                </div>
                <h1 className="mgmt-title">Consultancy Fees Management</h1>
                <p className="mgmt-desc">Record direct legal opinions, pre-litigation consultations, &amp; issue advice receipts</p>
              </div>
            </div>
            <div className="mgmt-header-actions">
              <button
                type="button"
                className="btn-secondary btn-import"
                onClick={() => setShowImportModal(true)}
                title="Import consultancy fees from Excel / CSV"
              >
                <Upload size={14} />
                <span>Import</span>
              </button>
              <button className="btn-secondary" onClick={() => navigate('/daily-collection')}>
                <span>View in Daily Collections</span>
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
              {toast.type === 'info' && <UserCheck size={16} />}
              <span>{toast.message}</span>
            </div>
          )}

          {/* Important Rule Notice */}
          <div style={{ background: '#f0fdfa', border: '1px solid #99f6e4', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <ShieldCheck size={18} color="#0d9488" />
            <span style={{ fontSize: '13px', color: '#134e4a' }}>
              <strong>Notice:</strong> Consultancy-only records represent advisory consultations that do not enter court litigation. As per system rules, no Case Master record or Case ID is generated for these entries. They feed automatically into the Daily Collection Report.
            </span>
          </div>

          <div className="mgmt-two-panel">
            {/* Form */}
            <div className="mgmt-form-panel">
              <div className="panel-card-head">
                <div className="pch-title">
                  <span className="pch-dot" style={{ background: '#0d9488' }} />
                  <h3>{selectedId ? 'Edit Consultation Entry' : 'New Consultancy Entry'}</h3>
                </div>
                {selectedId ? (
                  <span className="status-badge editing">Editing Consultation</span>
                ) : (
                  <span className="status-badge creating">Direct Opinion</span>
                )}
              </div>

              <form className="mgmt-form" onSubmit={(e) => e.preventDefault()}>
                <div className="form-field">
                  <label className="field-lbl">Client Legal Name <span className="req">*</span></label>
                  <input
                    type="text"
                    name="clientName"
                    placeholder="Full name of client seeking advice"
                    className={`form-input ${errors.clientName ? 'input-err' : ''}`}
                    value={formData.clientName}
                    onChange={handleChange}
                    autoFocus
                  />
                  {errors.clientName && <span className="err-msg">{errors.clientName}</span>}
                </div>

                <div className="form-row-2">
                  <div className="form-field">
                    <label className="field-lbl" style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', minHeight: '18px', whiteSpace: 'nowrap' }}>
                      Mobile Phone <span className="req">*</span>
                    </label>
                    <div className="input-with-icon">
                      <Phone size={14} className="input-ic" />
                      <input
                        type="tel"
                        name="phone"
                        placeholder="10-digit mobile no."
                        maxLength={10}
                        className={`form-input ${errors.phone ? 'input-err' : ''}`}
                        style={{ height: '34px' }}
                        value={formData.phone}
                        onChange={handleChange}
                      />
                    </div>
                    {errors.phone && <span className="err-msg">{errors.phone}</span>}
                  </div>

                  <div className="form-field">
                    <label className="field-lbl" style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', minHeight: '18px', whiteSpace: 'nowrap' }}>
                      Consultation Date <span className="req">*</span>
                    </label>
                    <input
                      type="date"
                      name="consultationDate"
                      className={`form-input ${errors.consultationDate ? 'input-err' : ''}`}
                      style={{ height: '34px' }}
                      value={formData.consultationDate}
                      onChange={handleChange}
                    />
                  </div>
                </div>

                <div className="form-row-2">
                  <div className="form-field">
                    <label className="field-lbl" style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', minHeight: '18px', whiteSpace: 'nowrap' }}>
                      Fee Amount (₹) <span className="req">*</span>
                    </label>
                    <div className="input-with-icon">
                      <IndianRupee size={14} className="input-ic" />
                      <input
                        type="number"
                        name="amount"
                        placeholder="e.g. 1500"
                        className={`form-input ${errors.amount ? 'input-err' : ''}`}
                        style={{ height: '34px' }}
                        value={formData.amount}
                        onChange={handleChange}
                      />
                    </div>
                    {errors.amount && <span className="err-msg">{errors.amount}</span>}
                  </div>

                  <div className="form-field">
                    <label className="field-lbl" style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', minHeight: '18px', whiteSpace: 'nowrap' }}>
                      Payment Mode
                    </label>
                    <select
                      name="paymentMode"
                      className="form-input form-select"
                      style={{ height: '34px' }}
                      value={formData.paymentMode}
                      onChange={handleChange}
                    >
                      <option value="Cash">Cash at Chambers</option>
                      <option value="UPI">UPI / GPay / PhonePe</option>
                      <option value="Bank Transfer">Bank Transfer / NEFT</option>
                      <option value="Cheque">Cheque</option>
                    </select>
                  </div>
                </div>

                <div className="form-field">
                  <label className="field-lbl">Legal Advice Subject / Remarks</label>
                  <textarea
                    name="remarks"
                    rows={3}
                    placeholder="Brief legal issue discussed (e.g. land partition, consumer grievance, deed scrutiny)..."
                    className="form-input form-textarea"
                    style={{ height: 'auto', padding: '8px 10px' }}
                    value={formData.remarks}
                    onChange={handleChange}
                  />
                </div>

                <div className="mgmt-btn-bar" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
                  <button
                    type="button"
                    className="act-btn btn-save"
                    onClick={handleSave}
                    disabled={loading || !!selectedId}
                    style={{ flex: 1, height: '36px', background: '#0d9488', borderColor: '#0f766e', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
                  >
                    <Save size={14} />
                    <span>SAVE</span>
                  </button>

                  <button
                    type="button"
                    className="act-btn btn-update"
                    onClick={handleUpdate}
                    disabled={loading || !selectedId}
                    title={!selectedId ? 'Select a record from the table to update' : 'Update'}
                    aria-label="Update"
                    onMouseEnter={() => setHoveredBtn('update')}
                    onMouseLeave={() => setHoveredBtn(null)}
                    style={{ position: 'relative', width: '38px', height: '36px', padding: 0, flexShrink: 0 }}
                  >
                    <RefreshCw size={15} />
                    {hoveredBtn === 'update' && (
                      <span style={{
                        position: 'absolute', bottom: 'calc(100% + 6px)', left: '50%', transform: 'translateX(-50%)',
                        background: '#0f172a', color: '#ffffff', fontSize: '10.5px', fontWeight: '600',
                        padding: '3px 8px', borderRadius: '4px', whiteSpace: 'nowrap', pointerEvents: 'none', zIndex: 50,
                        boxShadow: '0 4px 8px rgba(0,0,0,0.15)'
                      }}>
                        Update
                      </span>
                    )}
                  </button>

                  {selectedId && (
                    <button
                      type="button"
                      className="act-btn"
                      title="Delete"
                      aria-label="Delete"
                      onMouseEnter={() => setHoveredBtn('delete')}
                      onMouseLeave={() => setHoveredBtn(null)}
                      style={{
                        position: 'relative', width: '38px', height: '36px', padding: 0, flexShrink: 0,
                        background: '#fee2e2', color: '#dc2626', borderColor: '#fca5a5'
                      }}
                      onClick={() => {
                        const r = records.find((x) => x.id === selectedId)
                        if (r) {
                          setItemToDelete(r)
                          setShowDeleteModal(true)
                        }
                      }}
                    >
                      <Trash2 size={15} />
                      {hoveredBtn === 'delete' && (
                        <span style={{
                          position: 'absolute', bottom: 'calc(100% + 6px)', left: '50%', transform: 'translateX(-50%)',
                          background: '#0f172a', color: '#ffffff', fontSize: '10.5px', fontWeight: '600',
                          padding: '3px 8px', borderRadius: '4px', whiteSpace: 'nowrap', pointerEvents: 'none', zIndex: 50,
                          boxShadow: '0 4px 8px rgba(0,0,0,0.15)'
                        }}>
                          Delete
                        </span>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    className="act-btn btn-clear"
                    onClick={handleClear}
                    title="Clear"
                    aria-label="Clear"
                    onMouseEnter={() => setHoveredBtn('clear')}
                    onMouseLeave={() => setHoveredBtn(null)}
                    style={{ position: 'relative', width: '38px', height: '36px', padding: 0, flexShrink: 0 }}
                  >
                    <XCircle size={15} />
                    {hoveredBtn === 'clear' && (
                      <span style={{
                        position: 'absolute', bottom: 'calc(100% + 6px)', left: '50%', transform: 'translateX(-50%)',
                        background: '#0f172a', color: '#ffffff', fontSize: '10.5px', fontWeight: '600',
                        padding: '3px 8px', borderRadius: '4px', whiteSpace: 'nowrap', pointerEvents: 'none', zIndex: 50,
                        boxShadow: '0 4px 8px rgba(0,0,0,0.15)'
                      }}>
                        Clear
                      </span>
                    )}
                  </button>
                </div>
              </form>
            </div>

            {/* Table */}
            <div className="mgmt-table-panel">
              <div className="panel-card-head" style={{ flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setActiveTab('receipts')}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '6px',
                      padding: '6px 12px', borderRadius: '8px', cursor: 'pointer', fontSize: '12.5px', fontWeight: '700',
                      background: activeTab === 'receipts' ? '#0d9488' : '#f1f5f9',
                      color: activeTab === 'receipts' ? '#ffffff' : '#475569',
                      border: activeTab === 'receipts' ? '1px solid #0f766e' : '1px solid #cbd5e1',
                    }}
                  >
                    <BadgeIndianRupee size={14} />
                    <span>Consultation Register ({filteredRecords.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('queue')
                      api.getWaitingList(queueDateFilter || undefined).then((data) => {
                        if (Array.isArray(data)) setWaitingQueue(data)
                      }).catch(() => {})
                    }}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '6px',
                      padding: '6px 12px', borderRadius: '8px', cursor: 'pointer', fontSize: '12.5px', fontWeight: '700',
                      background: activeTab === 'queue' ? '#0f172a' : '#f1f5f9',
                      color: activeTab === 'queue' ? '#ffffff' : '#475569',
                      border: activeTab === 'queue' ? '1px solid #0f172a' : '1px solid #cbd5e1',
                    }}
                  >
                    <Users size={14} />
                    <span>Chamber Queue Date-Wise ({filteredQueue.length})</span>
                  </button>
                </div>
                <span className="panel-count">
                  {activeTab === 'receipts'
                    ? `Total: ₹${Number(totalConsultancyAmt).toLocaleString('en-IN')}`
                    : `${filteredQueue.length} Queue Entries`}
                </span>
              </div>

              {activeTab === 'receipts' ? (
                <>
                  <div className="table-search-bar">
                    <Search size={14} className="search-ic" />
                    <input
                      type="text"
                      placeholder="Search by client name, mobile, date, or advice topic..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="table-search-input"
                    />
                    {search && <button className="clear-search-btn" onClick={() => setSearch('')}>×</button>}
                  </div>

                  <div className="table-scroll-container">
                    <table className="mgmt-table">
                      <thead>
                        <tr>
                          <th style={{ width: '65px', textAlign: 'center' }}>SL NO.</th>
                          <th>CLIENT NAME</th>
                          <th style={{ width: '105px' }}>PHONE</th>
                          <th style={{ width: '90px' }}>DATE</th>
                          <th>LEGAL ADVICE SUBJECT</th>
                          <th style={{ width: '90px', textAlign: 'right' }}>FEE (₹)</th>
                          <th style={{ width: '70px', textAlign: 'center' }}>ACTION</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredRecords.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="empty-table-cell">
                              <AlertCircle size={18} className="empty-ic" />
                              <span>No consultancy fee records match your search query.</span>
                            </td>
                          </tr>
                        ) : (
                          filteredRecords.map((rec, idx) => {
                            const isSelected = rec.id === selectedId
                            return (
                              <tr
                                key={rec.id}
                                className={`table-row-clickable ${isSelected ? 'row-selected' : ''}`}
                                onClick={() => handleSelectRecord(rec)}
                              >
                                <td style={{ textAlign: 'center', fontWeight: '700', color: '#64748b' }}>{idx + 1}</td>
                                <td><strong className="primary-text">{rec.clientName}</strong></td>
                                <td><span className="cell-phone">{rec.phone}</span></td>
                                <td><span className="cell-date">{rec.consultationDate}</span></td>
                                <td><span style={{ fontSize: '12px', color: '#475569' }}>{rec.remarks || 'General advice'}</span></td>
                                <td style={{ textAlign: 'right' }}>
                                  <span style={{ color: '#0d9488', fontWeight: '800', fontSize: '13px' }}>
                                    ₹{Number(rec.amount || 0).toLocaleString('en-IN')}
                                  </span>
                                </td>
                                <td style={{ textAlign: 'center' }}>
                                  <button
                                    type="button"
                                    className="btn-icon-subtle"
                                    style={{ padding: '3px 6px', border: '1px solid #cbd5e1', background: '#ffffff', cursor: 'pointer' }}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      handlePrintReceipt(rec)
                                    }}
                                    title="Print Consultation Slip"
                                  >
                                    <Printer size={12} color="#0d9488" />
                                  </button>
                                </td>
                              </tr>
                            )
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '8px',
                      alignItems: 'center',
                      padding: '10px 16px',
                      background: '#f8fafc',
                      borderBottom: '1px solid #e2e8f0',
                    }}
                  >
                    <div className="input-with-icon" style={{ flex: '1 1 200px', minWidth: '180px' }}>
                      <Search size={14} className="input-ic" />
                      <input
                        type="text"
                        placeholder="Search client, phone, type, or address..."
                        value={queueSearch}
                        onChange={(e) => setQueueSearch(e.target.value)}
                        className="form-input"
                        style={{ height: '34px', paddingRight: queueSearch ? '26px' : '10px', fontSize: '12.5px' }}
                      />
                      {queueSearch && (
                        <button
                          type="button"
                          className="clear-search-btn"
                          onClick={() => setQueueSearch('')}
                          style={{ position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)' }}
                        >
                          ×
                        </button>
                      )}
                    </div>

                    <select
                      value={queueStatusFilter}
                      onChange={(e) => setQueueStatusFilter(e.target.value)}
                      className="form-input form-select"
                      style={{ height: '34px', width: '142px', padding: '0 26px 0 10px', fontSize: '12.5px', fontWeight: '600', flexShrink: 0 }}
                      title="Filter by Status"
                    >
                      <option value="All">All Status</option>
                      <option value="Waiting">Waiting</option>
                      <option value="In Consultation">In Consultation</option>
                      <option value="Completed">Completed</option>
                    </select>

                    <input
                      type="date"
                      value={queueDateFilter}
                      onChange={(e) => setQueueDateFilter(e.target.value)}
                      className="form-input"
                      style={{ height: '34px', width: '138px', padding: '0 8px', fontSize: '12.5px', flexShrink: 0 }}
                      title="Filter by Date"
                    />

                    <div
                      style={{
                        display: 'inline-flex',
                        borderRadius: '7px',
                        overflow: 'hidden',
                        border: '1px solid #cbd5e1',
                        flexShrink: 0,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setQueueDateFilter(todayStr)}
                        style={{
                          height: '32px', padding: '0 10px', fontSize: '12px', fontWeight: '600',
                          cursor: 'pointer', border: 'none', borderRight: '1px solid #cbd5e1',
                          background: queueDateFilter === todayStr ? '#0d9488' : '#ffffff',
                          color: queueDateFilter === todayStr ? '#ffffff' : '#334155',
                        }}
                      >
                        Today
                      </button>
                      <button
                        type="button"
                        onClick={() => setQueueDateFilter('')}
                        style={{
                          height: '32px', padding: '0 10px', fontSize: '12px', fontWeight: '600',
                          cursor: 'pointer', border: 'none',
                          background: !queueDateFilter ? '#0f172a' : '#ffffff',
                          color: !queueDateFilter ? '#ffffff' : '#334155',
                        }}
                      >
                        All Dates
                      </button>
                    </div>

                    {(queueDateFilter || queueStatusFilter !== 'All' || queueSearch) && (
                      <button
                        type="button"
                        onClick={() => {
                          setQueueDateFilter('')
                          setQueueStatusFilter('All')
                          setQueueSearch('')
                        }}
                        style={{
                          height: '34px', padding: '0 10px', fontSize: '12px', fontWeight: '600',
                          borderRadius: '7px', cursor: 'pointer', background: '#fff1f2',
                          color: '#be123c', border: '1px solid #fecdd3', flexShrink: 0,
                        }}
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  <div className="table-scroll-container">
                    <table className="mgmt-table">
                      <thead>
                        <tr>
                          <th style={{ width: '55px', textAlign: 'center' }}>SL</th>
                          <th style={{ width: '115px' }}>DATE &amp; SLOT</th>
                          <th>CLIENT DETAILS</th>
                          <th style={{ width: '100px' }}>TYPE</th>
                          <th style={{ width: '118px' }}>STATUS</th>
                          <th style={{ width: '92px', textAlign: 'center' }}>ACTION</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredQueue.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="empty-table-cell">
                              <AlertCircle size={18} className="empty-ic" />
                              <span>No chamber waiting list records found for this date/filter.</span>
                            </td>
                          </tr>
                        ) : (
                          filteredQueue.map((item, idx) => {
                            const statusColors =
                              item.status === 'Completed'
                                ? { bg: '#dcfce7', color: '#166534', border: '#86efac' }
                                : item.status === 'In Consultation'
                                  ? { bg: '#dbeafe', color: '#1e40af', border: '#93c5fd' }
                                  : { bg: '#fef3c7', color: '#92400e', border: '#fcd34d' }
                            const isEmergency = item.consultancyType === 'Emergency'
                            const phoneText = item.phone || item.phoneNo || item.mobile || '—'
                            const addrText = item.address || item.purpose || '—'
                            return (
                              <tr key={item.id}>
                                <td style={{ textAlign: 'center', fontWeight: '700', color: '#64748b' }}>{idx + 1}</td>
                                <td>
                                  <div className="cell-date" style={{ fontWeight: '700', color: '#0f172a' }}>
                                    {item.date || item.queueDate || '—'}
                                  </div>
                                  <div style={{ fontSize: '11px', color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '3px', marginTop: '2px' }}>
                                    <Clock size={10} />
                                    <span>{item.timeSlot || '—'}</span>
                                  </div>
                                </td>
                                <td>
                                  <strong className="primary-text" style={{ display: 'block' }}>{item.clientName || item.name}</strong>
                                  <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '2px' }}>
                                    📞 {phoneText} · {addrText}
                                  </div>
                                </td>
                                <td>
                                  <span style={{
                                    display: 'inline-block', padding: '2px 8px', borderRadius: '999px', fontSize: '11px', fontWeight: '700',
                                    background: isEmergency ? '#fee2e2' : '#f1f5f9',
                                    color: isEmergency ? '#b91c1c' : '#334155',
                                    border: `1px solid ${isEmergency ? '#fecaca' : '#cbd5e1'}`,
                                  }}>
                                    {item.consultancyType || 'Conference'}
                                  </span>
                                </td>
                                <td>
                                  <span style={{
                                    display: 'inline-block', padding: '3px 9px', borderRadius: '999px', fontSize: '11px', fontWeight: '700',
                                    background: statusColors.bg, color: statusColors.color, border: `1px solid ${statusColors.border}`,
                                  }}>
                                    {item.status || 'Waiting'}
                                  </span>
                                </td>
                                <td style={{ textAlign: 'center' }}>
                                  <button
                                    type="button"
                                    className="btn-icon-subtle"
                                    style={{
                                      padding: '4px 8px', border: '1px solid #0d9488', background: '#f0fdfa',
                                      color: '#0f766e', fontSize: '11px', fontWeight: '700', cursor: 'pointer', borderRadius: '6px',
                                    }}
                                    onClick={() => handleUseQueueClient(item)}
                                    title="Load client details into Consultancy Form"
                                  >
                                    Record Fee
                                  </button>
                                </td>
                              </tr>
                            )
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Delete Modal */}
          {showDeleteModal && itemToDelete && (
            <div className="mgmt-modal-overlay" onClick={() => setShowDeleteModal(false)}>
              <div className="mgmt-modal-box" style={{ maxWidth: '420px', width: '90%' }} onClick={(e) => e.stopPropagation()}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                  <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: '#fee2e2', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                    <Trash2 size={18} color="#dc2626" />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '15px', fontWeight: '700', color: '#991b1b' }}>Delete Consultation Record?</h3>
                    <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748b' }}>Action cannot be undone.</p>
                  </div>
                </div>
                <p style={{ fontSize: '13px', color: '#334155', lineHeight: '1.5', margin: '10px 0 16px' }}>
                  Are you sure you want to delete consultancy record <strong>{itemToDelete.id}</strong> ({itemToDelete.clientName} — ₹{Number(itemToDelete.amount).toLocaleString('en-IN')})?
                </p>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button className="btn-secondary" onClick={() => setShowDeleteModal(false)}>Cancel</button>
                  <button className="btn-primary" style={{ background: '#dc2626', borderColor: '#b91c1c' }} onClick={confirmDelete}>
                    Confirm Delete
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Printable Receipt */}
          {receiptToPrint && (
            <div className="printable-docket">
              <div className="print-header">
                <div className="print-chambers">
                  <h2>{OFFICE.name}</h2>
                  <p className="print-address">{OFFICE.address}</p>
                  <p className="print-title">LEGAL CONSULTATION &amp; ADVICE FEE RECEIPT</p>
                </div>
                <div className="print-meta">
                  <div><b>Receipt No:</b> {receiptToPrint.id}</div>
                  <div><b>Date:</b> {receiptToPrint.consultationDate}</div>
                </div>
              </div>

              <div className="print-divider" />

              <table className="print-table">
                <tbody>
                  <tr>
                    <th>Client Name:</th>
                    <td><strong>{receiptToPrint.clientName}</strong></td>
                    <th>Contact Phone:</th>
                    <td>{receiptToPrint.phone}</td>
                  </tr>
                  <tr>
                    <th>Consultation Nature:</th>
                    <td colSpan={3}>{receiptToPrint.remarks || 'Legal consultation and documentation scrutiny'}</td>
                  </tr>
                  <tr>
                    <th>Fee Amount Received:</th>
                    <td><strong style={{ fontSize: '15px' }}>₹{Number(receiptToPrint.amount).toLocaleString('en-IN')}</strong></td>
                    <th>Payment Mode:</th>
                    <td>{receiptToPrint.paymentMode}</td>
                  </tr>
                </tbody>
              </table>

              <div className="print-signatures">
                <div className="print-sig-box">
                  <div className="sig-line" />
                  <span>Client Acknowledgement</span>
                </div>
                <div className="print-sig-box right">
                  <div className="sig-line" />
                  <span>Advocate Signature &amp; Stamp</span>
                </div>
              </div>
            </div>
          )}
          <DataImportModal
            isOpen={showImportModal}
            onClose={() => setShowImportModal(false)}
            entityKey="consultancyFees"
            onImported={(count) => showToast('success', `Successfully imported ${count} consultancy fee record(s)!`)}
          />
        </main>
      </>
  )
}