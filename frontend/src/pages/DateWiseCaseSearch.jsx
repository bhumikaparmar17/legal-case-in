import { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  FileSpreadsheet, Calendar, Search, Printer, Download, ArrowLeft,
  ChevronRight, AlertCircle, LayoutGrid, List, RotateCcw, Scale,
  BellRing, FileText
} from 'lucide-react'
import { OFFICE } from '../data/menu.js'
import PrintAdvocateHeader from '../components/PrintAdvocateHeader.jsx'
import {
  getCases, getAppearances, getClients, getReminders, getExtraBriefs, onStorageUpdate
} from '../services/storageService.js'
import { api } from '../services/api.js'
import './management.css'

export default function DateWiseCaseSearch() {
  const navigate = useNavigate()
  const [cases, setCases] = useState(() => getCases())
  const [appearances, setAppearances] = useState(() => getAppearances())
  const [clients, setClients] = useState(() => getClients())
  const [reminders, setReminders] = useState(() => getReminders())
  const [extraBriefs, setExtraBriefs] = useState(() => getExtraBriefs())

  // Single Date selector state (defaults to earliest appearance or today)
  const [selectedDate, setSelectedDate] = useState(() => {
    const apps = getAppearances()
    if (apps.length > 0) {
      const dates = apps.map((a) => a.appearanceDate).filter(Boolean).sort()
      return dates[0] || new Date().toISOString().split('T')[0]
    }
    return new Date().toISOString().split('T')[0]
  })

  const [search, setSearch] = useState('')
  const [viewMode, setViewMode] = useState('pdf') // 'table' | 'pdf'
  const [pdfPage, setPdfPage] = useState(1)
  const PDF_PAGE_SIZE = 7

  useEffect(() => {
    api.getCases().then((data) => {
      if (Array.isArray(data)) setCases(data)
    }).catch(() => {})
    api.getReminders().then((data) => {
      if (Array.isArray(data)) setReminders(data)
    }).catch(() => {})
    api.getExtraBriefs().then((data) => {
      if (Array.isArray(data)) setExtraBriefs(data)
    }).catch(() => {})

    return onStorageUpdate(() => {
      setCases(getCases())
      setAppearances(getAppearances())
      setClients(getClients())
      setReminders(getReminders())
      setExtraBriefs(getExtraBriefs())
    })
  }, [])

  const clientLookup = useMemo(() => {
    const map = new Map()
    clients.forEach((cl) => {
      if (cl.id) map.set(String(cl.id).toLowerCase(), cl)
    })
    return map
  }, [clients])

  // Consolidate appearance records: all recorded appearances + cases nextDate fallback
  const allAppearanceRecords = useMemo(() => {
    const records = []
    const seen = new Set()

    // 1. Stored appearance events
    appearances.forEach((app) => {
      const key = `${app.caseId || ''}_${app.appearanceDate || ''}_${app.id || ''}`
      if (!seen.has(key)) {
        seen.add(key)
        // Find parent case for supplementary details if missing
        const parentCase = cases.find((c) => c.id === app.caseId) || {}
        const cid = app.clientId || parentCase.clientId || '—'
        const cl = clientLookup.get(String(cid).toLowerCase()) || {}
        records.push({
          id: app.id,
          caseId: app.caseId || parentCase.id || '—',
          clientId: cid,
          clientName: app.clientName || parentCase.clientName || '—',
          phone: app.phone || parentCase.phone || cl.phone || '—',
          caseNumber: app.caseNumber || app.caseNo || parentCase.caseNumber || parentCase.caseNo || '—',
          psCaseNumber: app.psCaseNumber || app.psCaseNo || parentCase.psCaseNumber || parentCase.psCaseNo || '',
          courtName: app.courtName || parentCase.courtName || '—',
          vsName: app.vsName || app.versusName || parentCase.vsName || parentCase.versusName || '',
          lcName: app.lcName || app.lc || parentCase.lcName || parentCase.lc || '',
          appearanceDate: app.appearanceDate || app.nextDate || parentCase.nextDate || '',
          purpose: app.for || app.stage || app.reasons || app.purpose || parentCase.nextFor || parentCase.caseFor || parentCase.for || parentCase.purpose || 'Hearing Scheduled',
          ppName: app.ppName || parentCase.ppName || '—',
          otherCaseNumber: app.otherCaseNumber || app.otherCaseNo || parentCase.otherCaseNumber || parentCase.otherCaseNo || '—',
          referenceName: cl.referenceName || (Array.isArray(cl.otherReferences) && cl.otherReferences[0]?.name) || '',
          referencePhone: cl.referencePhone || (Array.isArray(cl.otherReferences) && cl.otherReferences[0]?.phone) || '',
        })
      }
    })

    // 2. Add cases whose nextDate is set but not yet recorded in appearances
    cases.forEach((cs) => {
      if (cs.nextDate) {
        const alreadyIn = records.some((r) => r.caseId === cs.id && r.appearanceDate === cs.nextDate)
        if (!alreadyIn) {
          const cid = cs.clientId || '—'
          const cl = clientLookup.get(String(cid).toLowerCase()) || {}
          records.push({
            id: `cs-app-${cs.id}`,
            caseId: cs.id,
            clientId: cid,
            clientName: cs.clientName || '—',
            phone: cs.phone || cl.phone || '—',
            caseNumber: cs.caseNumber || cs.caseNo || '—',
            psCaseNumber: cs.psCaseNumber || cs.psCaseNo || '',
            courtName: cs.courtName || '—',
            vsName: cs.vsName || cs.versusName || '',
            lcName: cs.lcName || cs.lc || '',
            appearanceDate: cs.nextDate,
            purpose: cs.nextFor || cs.caseFor || cs.for || cs.purpose || 'Court Hearing Scheduled',
            ppName: cs.ppName || '—',
            otherCaseNumber: cs.otherCaseNumber || cs.otherCaseNo || '—',
            referenceName: cl.referenceName || (Array.isArray(cl.otherReferences) && cl.otherReferences[0]?.name) || '',
            referencePhone: cl.referencePhone || (Array.isArray(cl.otherReferences) && cl.otherReferences[0]?.phone) || '',
          })
        }
      }
    })

    // Sort chronologically by appearanceDate
    return records.sort((a, b) => (a.appearanceDate || '').localeCompare(b.appearanceDate || ''))
  }, [cases, appearances, clientLookup])

  // Filter according to selected single date and search query
  const filteredRecords = useMemo(() => {
    return allAppearanceRecords.filter((rec) => {
      // Single Date filter
      if (selectedDate && rec.appearanceDate !== selectedDate) return false

      // Text search
      if (search.trim()) {
        const q = search.toLowerCase()
        const matches =
          (rec.clientId && rec.clientId.toLowerCase().includes(q)) ||
          (rec.caseId && String(rec.caseId).toLowerCase().includes(q)) ||
          (rec.clientName && rec.clientName.toLowerCase().includes(q)) ||
          (rec.phone && rec.phone.includes(q)) ||
          (rec.caseNumber && rec.caseNumber.toLowerCase().includes(q)) ||
          (rec.courtName && rec.courtName.toLowerCase().includes(q)) ||
          (rec.appearanceDate && rec.appearanceDate.includes(q)) ||
          (rec.purpose && rec.purpose.toLowerCase().includes(q)) ||
          (rec.ppName && rec.ppName.toLowerCase().includes(q)) ||
          (rec.otherCaseNumber && rec.otherCaseNumber.toLowerCase().includes(q))
        if (!matches) return false
      }

      return true
    })
  }, [allAppearanceRecords, selectedDate, search])

  const totalPdfPages = Math.max(1, Math.ceil(filteredRecords.length / PDF_PAGE_SIZE))
  const safePdfPage = Math.min(pdfPage, totalPdfPages)

  // Filtered Date Reminders & Extra Briefs for the selectedDate (for combined printout appendix)
  const dateRemindersForSelectedDate = useMemo(() => {
    return reminders.filter((r) => {
      const rDate = r.date || r.nextDate || r.hearingDate || ''
      return !selectedDate || rDate === selectedDate
    })
  }, [reminders, selectedDate])

  const extraBriefsForSelectedDate = useMemo(() => {
    return extraBriefs.filter((b) => {
      const bDate = b.date || ''
      return !selectedDate || bDate === selectedDate
    })
  }, [extraBriefs, selectedDate])
  const paginatedPdfRecords = useMemo(() => {
    const start = (safePdfPage - 1) * PDF_PAGE_SIZE
    return filteredRecords.slice(start, start + PDF_PAGE_SIZE)
  }, [filteredRecords, safePdfPage])

  const handleClearFilter = () => {
    setSelectedDate('')
    setSearch('')
    setPdfPage(1)
  }

  const handlePrint = () => {
    window.print()
  }

  const handleExportCSV = () => {
    const headers = [
      'Serial Number',
      'Client ID',
      'Client Full Name',
      'Client Mobile Number',
      'Case Number',
      'Court Name',
      'Appearance Date',
      'For / Purpose of Hearing',
      'Contract',
      'Other Case Number'
    ]
    const rows = filteredRecords.map((r, idx) => [
      idx + 1,
      `"${r.clientId || ''}"`,
      `"${r.clientName || ''}"`,
      `"${r.phone || ''}"`,
      `"${r.caseNumber || ''}"`,
      `"${r.courtName || ''}"`,
      `"${r.appearanceDate || ''}"`,
      `"${(r.purpose || '').replace(/"/g, '""')}"`,
      `"${r.caseId || ''}"`,
      `"${r.otherCaseNumber || ''}"`
    ])
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((row) => row.join(','))].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `Date_Wise_Case_Search_${selectedDate || 'All_Dates'}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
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
            <span className="crumbs-muted">Reports</span>
            <ChevronRight size={12} className="crumbs-sep" />
            <b className="crumbs-active">Date-Wise Case Searching</b>
          </div>

          <div className="mgmt-header">
            <div className="mgmt-header-left">
              <span className="mgmt-icon-badge" style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca' }}>
                <FileSpreadsheet size={20} strokeWidth={2.2} />
              </span>
              <div>
                <div className="mgmt-tag-row">
                  <span className="tag-muted" style={{ background: '#fee2e2', color: '#991b1b', border: '1px solid #fca5a5' }}>
                    Module 11: Date-Wise Case Searching
                  </span>
                  <span className="tag-muted">{filteredRecords.length} Hearing Entries Found</span>
                </div>
                <h1 className="mgmt-title">Date-Wise Case Searching</h1>
                <p className="mgmt-desc">Multi-date appearance search across court hearings with independent appearance history</p>
              </div>
            </div>
            <div className="mgmt-header-actions">
              <div style={{ display: 'flex', border: '1px solid #cbd5e1', borderRadius: '6px', overflow: 'hidden' }}>
                <button
                  type="button"
                  style={{
                    padding: '6px 12px',
                    background: viewMode === 'table' ? '#0f172a' : '#ffffff',
                    color: viewMode === 'table' ? '#ffffff' : '#475569',
                    border: 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '12px',
                    fontWeight: '600'
                  }}
                  onClick={() => setViewMode('table')}
                >
                  <List size={14} /> Table Layout
                </button>
                <button
                  type="button"
                  style={{
                    padding: '6px 12px',
                    background: viewMode === 'pdf' ? '#0f172a' : '#ffffff',
                    color: viewMode === 'pdf' ? '#ffffff' : '#475569',
                    border: 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '12px',
                    fontWeight: '600'
                  }}
                  onClick={() => setViewMode('pdf')}
                >
                  <LayoutGrid size={14} /> PDF Card Layout
                </button>
              </div>
              <button
                type="button"
                className="btn-secondary no-print"
                onClick={() => navigate('/date-wise-reminders', { state: { returnTo: '/module/date-wise-case-search', returnLabel: 'Date-Wise Case Search' } })}
                title="Open Date-Wise Reminders"
                style={{ borderColor: '#f59e0b', color: '#92400e', background: '#fffbeb' }}
              >
                <BellRing size={14} />
                <span>Date Reminder</span>
              </button>
              <button
                type="button"
                className="btn-secondary no-print"
                onClick={() => navigate('/extra-brief', { state: { returnTo: '/module/date-wise-case-search', returnLabel: 'Date-Wise Case Search' } })}
                title="Open Extra Brief (Evidence)"
                style={{ borderColor: '#8b5cf6', color: '#5b21b6', background: '#f5f3ff' }}
              >
                <FileText size={14} />
                <span>Extra Brief</span>
              </button>
              <button className="btn-secondary" onClick={handleExportCSV}>
                <Download size={14} />
                <span>Export CSV</span>
              </button>
              <button className="btn-secondary" onClick={handlePrint}>
                <Printer size={14} />
                <span>Print Schedule</span>
              </button>
            </div>
          </div>

          {/* Hide filter controls box on printed page & force exact print colors for logos/badges */}
          <style>{`
            @media print {
              @page {
                size: A4 portrait;
                margin: 6mm 8mm;
              }
              .date-search-filter-panel,
              .no-print {
                display: none !important;
              }
              .pdf-sheet-panel,
              .pdf-sheet-panel * {
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              .pdf-sheet-panel {
                border: none !important;
                box-shadow: none !important;
                padding: 2px 4px !important;
              }
              .pdf-sheet-panel .pdf-col-header {
                font-size: 11.5px !important;
              }
              .pdf-sheet-panel .pdf-entry-row {
                break-inside: avoid;
                page-break-inside: avoid;
                font-size: 12px !important;
                line-height: 1.28 !important;
                padding-top: 4px !important;
              }
              .pdf-sheet-panel .pdf-client-name {
                font-size: 15px !important;
              }
              .pdf-sheet-panel .pdf-ref-row {
                font-size: 11.5px !important;
              }
              .table-scroll-container {
                overflow: visible !important;
                max-height: none !important;
              }
              .print-combined-appendix {
                border: none !important;
                box-shadow: none !important;
                margin-top: 12px !important;
                padding: 2px 4px !important;
              }
              .print-appendix-section {
                break-inside: avoid;
                page-break-inside: avoid;
              }
              .print-combined-appendix,
              .print-combined-appendix * {
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
            }
          `}</style>

          {/* Single Date Selector & Filter Form */}
          <div className="panel date-search-filter-panel no-print" style={{ padding: '16px 20px', background: '#ffffff', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '18px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', alignItems: 'flex-end', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'flex-end' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#1e293b', marginBottom: '4px' }}>
                    Select Court Hearing Date
                  </label>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => {
                      setSelectedDate(e.target.value)
                      setPdfPage(1)
                    }}
                    onClick={(e) => e.target.showPicker && e.target.showPicker()}
                    className="form-input"
                    style={{ width: '175px', fontSize: '13px', cursor: 'pointer', fontWeight: '600' }}
                  />
                </div>

                <button
                  type="button"
                  className="btn-secondary"
                  style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '8px 12px', height: '38px', fontSize: '12px', fontWeight: '600' }}
                  onClick={() => {
                    setSelectedDate(new Date().toISOString().split('T')[0])
                    setPdfPage(1)
                  }}
                  title="Jump to today's hearings"
                >
                  <Calendar size={13} />
                  <span>Today</span>
                </button>

                <button
                  type="button"
                  className="btn-secondary"
                  style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '8px 12px', height: '38px', fontSize: '12px', fontWeight: '600' }}
                  onClick={handleClearFilter}
                  title="Show all hearing dates"
                >
                  <RotateCcw size={13} />
                  <span>All Dates</span>
                </button>
              </div>

              {/* General Text Search */}
              <div style={{ minWidth: '280px', flex: '1', maxWidth: '380px', position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                <input
                  type="text"
                  placeholder="Search Client ID, Name, Case No, PP Name..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value)
                    setPdfPage(1)
                  }}
                  className="form-input"
                  style={{ paddingLeft: '34px', fontSize: '12px', height: '38px' }}
                />
              </div>
            </div>

            <div style={{ marginTop: '12px', fontSize: '12px', color: '#64748b', display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'center', borderTop: '1px dashed #e2e8f0', paddingTop: '10px' }}>
              <span>
                Selected Hearing Date: <b style={{ color: '#0f172a' }}>{selectedDate || 'All Registered Dates'}</b>
              </span>
              <span>Showing: <b style={{ color: '#0f172a' }}>{filteredRecords.length}</b> court appearance records</span>
            </div>
          </div>

          {/* ================= VIEW 1: TABLE LAYOUT (10 EXACT REQUIRED COLUMNS) ================= */}
          {viewMode === 'table' && (
            <div className="panel" style={{ background: '#ffffff', borderRadius: '8px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
              <PrintAdvocateHeader
                title={`COURT HEARING APPEARANCES (${selectedDate ? `Date: ${selectedDate}` : 'All Dates'})`}
                meta={`${filteredRecords.length} Records`}
              />
              <div className="panel-card-head" style={{ padding: '12px 18px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div className="pch-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="pch-dot" style={{ background: '#dc2626', width: '8px', height: '8px', borderRadius: '50%' }} />
                  <h3 style={{ fontSize: '14px', fontWeight: '700', color: '#0f172a', margin: 0 }}>
                    Court Hearing Appearances ({selectedDate ? `Date: ${selectedDate}` : 'All Dates'})
                  </h3>
                </div>
        <span style={{ fontSize: '12px', fontWeight: '600', color: '#64748b' }}>
          {filteredRecords.length} Records
        </span>
      </div>

      <div className="table-scroll-container" style={{ overflowX: 'auto' }}>
        <table className="mgmt-table" style={{ width: '100%', minWidth: '1100px', fontSize: '12px' }}>
          <thead>
            <tr>
              <th style={{ width: '45px', textAlign: 'center' }}>#</th>
              <th style={{ width: '100px' }}>CLIENT ID</th>
              <th style={{ width: '160px' }}>CLIENT FULL NAME</th>
              <th style={{ width: '110px' }}>MOBILE NO</th>
              <th style={{ width: '140px' }}>CASE NUMBER</th>
              <th style={{ width: '150px' }}>COURT NAME</th>
              <th style={{ width: '115px' }}>APPEARANCE DATE</th>
              <th style={{ minWidth: '220px' }}>FOR / PURPOSE OF HEARING</th>
              <th style={{ width: '95px' }}>CONTRACT</th>
              <th style={{ width: '120px' }}>OTHER CASE NO</th>
            </tr>
          </thead>
          <tbody>
            {filteredRecords.length === 0 ? (
              <tr>
                <td colSpan={10} style={{ textAlign: 'center', padding: '40px 20px', color: '#64748b' }}>
                  <AlertCircle size={24} style={{ margin: '0 auto 8px', display: 'block', color: '#94a3b8' }} />
                  No court appearance records found matching the selected date range and criteria.
                </td>
              </tr>
            ) : (
              filteredRecords.map((r, idx) => (
                <tr key={r.id || idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  {/* 1. Serial Number */}
                  <td style={{ textAlign: 'center', fontWeight: '700', color: '#475569' }}>
                    {idx + 1}
                  </td>

                  {/* 2. Client ID */}
                  <td>
                    <span className="id-pill" style={{ background: '#eff6ff', color: '#1d4ed8', fontWeight: '700', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', display: 'inline-block' }}>
                      {r.clientId}
                    </span>
                  </td>

                  {/* 3. Client Full Name */}
                  <td>
                    <strong style={{ color: '#0f172a', display: 'block' }}>
                      {r.clientName}
                    </strong>
                  </td>

                  {/* 4. Client Mobile Number */}
                  <td>
                    <span style={{ color: '#334155', fontFamily: 'monospace', fontSize: '12px' }}>
                      {r.phone}
                    </span>
                  </td>

                  {/* 5. Case Number */}
                  <td>
                    <strong style={{ color: '#7c3aed', fontSize: '12px' }}>
                      {r.caseNumber}
                    </strong>
                  </td>

                  {/* 6. Court Name */}
                  <td>
                    <span style={{ color: '#0f172a', fontWeight: '500' }}>
                      {r.courtName}
                    </span>
                  </td>

                  {/* 7. Appearance Date */}
                  <td>
                    <span style={{ fontWeight: '700', color: '#b91c1c', background: '#fef2f2', padding: '3px 6px', borderRadius: '4px', border: '1px solid #fecaca' }}>
                      {r.appearanceDate || '—'}
                    </span>
                  </td>

                  {/* 8. For / Purpose of Hearing (Fully visible with text-wrapping and tooltip) */}
                  <td style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: '1.4' }} title={r.purpose}>
                    <span style={{ color: '#1e293b', fontWeight: '500' }}>
                      {r.purpose || 'Hearing'}
                    </span>
                  </td>

                  {/* 9. Contract */}
                  <td>
                    <span className="id-pill" style={{ background: '#ede9fe', color: '#5b21b6', border: '1px solid #c4b5fd', fontWeight: '800', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', display: 'inline-block' }}>
                      {r.caseId || '—'}
                    </span>
                  </td>

                  {/* 10. Other Case Number */}
                  <td>
                    <span style={{ color: '#64748b', fontSize: '11px', fontFamily: 'monospace' }}>
                      {r.otherCaseNumber || '—'}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

{/* ================= VIEW 2: EXACT PDF SPECIFICATION CARD VIEW ================= */ }
{
  viewMode === 'pdf' && (
    <div className="panel pdf-sheet-panel" style={{ background: '#ffffff', borderRadius: '8px', border: '1.5px solid #0f172a', padding: '12px 16px', boxShadow: '0 4px 12px rgba(0,0,0,0.06)' }}>
      {/* Advocate Letterhead Header (Stylish Crest Logos & Typography) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '14px',
          paddingTop: '10px',
          paddingBottom: '14px',
          marginBottom: '8px',
          borderBottom: '2.5px solid #0f172a',
        }}
      >
        <div
          style={{
            width: '66px',
            height: '66px',
            borderRadius: '50%',
            background: 'linear-gradient(145deg, #0f172a 0%, #1e293b 100%)',
            color: '#fde68a',
            border: '2.5px solid #b45309',
            boxShadow: 'inset 0 0 0 2px #fde68a, 0 2px 6px rgba(15, 23, 42, 0.25)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            WebkitPrintColorAdjust: 'exact',
            printColorAdjust: 'exact',
          }}
        >
          <Scale size={24} strokeWidth={2.2} color="#fde68a" />
          <span style={{ fontSize: '7.5px', fontWeight: '800', letterSpacing: '0.6px', marginTop: '2px', color: '#fde68a' }}>ADVOCATE</span>
        </div>

        <div style={{ textAlign: 'center', flex: 1, padding: '4px 8px' }}>
          <div
            style={{
              display: 'inline-block',
              fontFamily: "'Georgia', 'Times New Roman', serif",
              fontSize: '32px',
              fontWeight: '900',
              color: '#0f172a',
              letterSpacing: '2px',
              lineHeight: 1.2,
              paddingBottom: '4px',
              borderBottom: '2.5px solid #b45309',
            }}
          >
            ANUPAM MAITY
          </div>
          <div
            style={{
              fontFamily: "'Georgia', 'Times New Roman', serif",
              fontSize: '13px',
              fontWeight: '800',
              color: '#1e293b',
              marginTop: '7px',
              letterSpacing: '0.8px',
              lineHeight: 1.35,
            }}
          >
            ADVOCATE · CONTAI CRIMINAL BAR ASSOCIATION
          </div>
          <div
            style={{
              fontFamily: "'Georgia', 'Times New Roman', serif",
              fontSize: '12.5px',
              fontWeight: '800',
              color: '#1e293b',
              marginTop: '3px',
              letterSpacing: '0.7px',
              lineHeight: 1.35,
            }}
          >
            CONTAI :: PURBA MEDINIPUR
          </div>
          <div
            style={{
              fontFamily: "'Georgia', 'Times New Roman', serif",
              fontSize: '13px',
              fontWeight: '800',
              color: '#0f172a',
              marginTop: '4px',
              letterSpacing: '0.6px',
              lineHeight: 1.35,
            }}
          >
            PHONE NO: {OFFICE.phone}
          </div>
        </div>

        <div
          style={{
            width: '66px',
            height: '66px',
            borderRadius: '50%',
            background: 'linear-gradient(145deg, #0f172a 0%, #1e293b 100%)',
            color: '#fde68a',
            border: '2.5px solid #b45309',
            boxShadow: 'inset 0 0 0 2px #fde68a, 0 2px 6px rgba(15, 23, 42, 0.25)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            WebkitPrintColorAdjust: 'exact',
            printColorAdjust: 'exact',
          }}
        >
          <Scale size={24} strokeWidth={2.2} color="#fde68a" />
          <span style={{ fontSize: '7.5px', fontWeight: '800', letterSpacing: '0.6px', marginTop: '2px', color: '#fde68a' }}>ADVOCATE</span>
        </div>
      </div>

      {/* 2-Row Column Header Strip (Matches Reference Register Format) */}
      <div className="pdf-col-header" style={{ borderBottom: '1.5px solid #0f172a', paddingBottom: '4px', marginBottom: '3px', fontSize: '11px', fontWeight: '800', color: '#0f172a', textTransform: 'uppercase' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1.05fr 1.15fr 1.1fr 1.25fr 1.15fr', gap: '6px', marginBottom: '1px' }}>
          <span>CASE NO</span>
          <span>PS CASE</span>
          <span>COURT NAME</span>
          <span>V/S NAME</span>
          <span>FOR</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 1.55fr 2.2fr', gap: '6px' }}>
          <span style={{ paddingLeft: '24px' }}>LC NAME</span>
          <span>DATE</span>
          <span>PhoneNo:</span>
        </div>
      </div>

      {filteredRecords.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '36px 20px', color: '#64748b' }}>
          <AlertCircle size={24} style={{ margin: '0 auto 8px', display: 'block', color: '#94a3b8' }} />
          No court case records found matching this date range.
        </div>
      ) : (
        <div>
          {paginatedPdfRecords.map((rec, idx) => {
            const serialNo = (safePdfPage - 1) * PDF_PAGE_SIZE + idx + 1
            const isLastRow = idx === paginatedPdfRecords.length - 1
            return (
              <div
                key={rec.id || serialNo}
                className="pdf-entry-row"
                style={{
                  padding: '6px 0 0',
                  background: '#ffffff',
                  breakInside: 'avoid',
                  pageBreakInside: 'avoid',
                  fontSize: '11.5px',
                  lineHeight: '1.35',
                  color: '#0f172a',
                }}
              >
                {/* Line 1: CASE NO (Yellow) | PS CASE | COURT NAME | V/S NAME | FOR (Blue) */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1.05fr 1.15fr 1.1fr 1.25fr 1.15fr',
                    gap: '6px',
                    alignItems: 'center',
                    fontWeight: '700',
                    marginBottom: '2px',
                  }}
                >
                  <div>
                    <span
                      style={{
                        display: 'inline-block',
                        backgroundColor: '#fde047',
                        border: '1px solid #eab308',
                        color: '#0f172a',
                        padding: '0 5px',
                        borderRadius: '2px',
                        fontWeight: '800',
                        WebkitPrintColorAdjust: 'exact',
                        printColorAdjust: 'exact',
                      }}
                    >
                      {rec.caseNumber || '—'}
                    </span>
                  </div>
                  <div style={{ fontWeight: '600' }}>{rec.psCaseNumber || rec.otherCaseNumber || '—'}</div>
                  <div>
                    {rec.courtName ? (
                      <span
                        style={{
                          display: 'inline-block',
                          backgroundColor: '#ffedd5',
                          border: '1px solid #fdba74',
                          color: '#0f172a',
                          padding: '0 5px',
                          borderRadius: '2px',
                          fontWeight: '800',
                          WebkitPrintColorAdjust: 'exact',
                          printColorAdjust: 'exact',
                        }}
                      >
                        {rec.courtName}
                      </span>
                    ) : '—'}
                  </div>
                  <div style={{ fontWeight: '600' }}>{rec.vsName || '—'}</div>
                  <div>
                    <span
                      style={{
                        display: 'inline-block',
                        backgroundColor: '#1d4ed8',
                        color: '#ffffff',
                        padding: '1px 6px',
                        borderRadius: '2px',
                        fontSize: '10.5px',
                        fontWeight: '800',
                        letterSpacing: '0.2px',
                        textTransform: 'uppercase',
                        WebkitPrintColorAdjust: 'exact',
                        printColorAdjust: 'exact',
                      }}
                    >
                      {rec.purpose || 'HEARING'}
                    </span>
                  </div>
                </div>

                {/* Line 2: Boxed Blue Client ID + Client Name */}
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '7px', paddingLeft: '54px', marginBottom: '2px' }}>
                  <span
                    style={{
                      display: 'inline-block',
                      border: '1.5px solid #1d4ed8',
                      backgroundColor: '#eff6ff',
                      color: '#1e40af',
                      borderRadius: '2px',
                      padding: '0 6px',
                      fontWeight: '800',
                      fontSize: '11px',
                      minWidth: '42px',
                      textAlign: 'center',
                      flexShrink: 0,
                      WebkitPrintColorAdjust: 'exact',
                      printColorAdjust: 'exact',
                    }}
                  >
                    {rec.clientId && rec.clientId !== '—' ? `ID no. ${rec.clientId}` : '—'}
                  </span>
                  <span className="pdf-client-name" style={{ fontSize: '14.5px', fontWeight: '900', lineHeight: '1.25', color: '#0f172a' }}>
                    {rec.clientName || '—'}
                  </span>
                </div>

                {/* Line 3: LC NAME | DATE | PhoneNo + Red DUE DATE badge */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1.35fr 1.55fr 2.2fr',
                    gap: '6px',
                    alignItems: 'start',
                    marginBottom: '1px',
                  }}
                >
                  <div style={{ paddingLeft: '24px', fontWeight: '600' }}>{rec.lcName || '—'}</div>
                  <div style={{ fontWeight: '600' }}>{rec.appearanceDate || '—'}</div>
                  <div>
                    <div style={{ fontWeight: '600', lineHeight: '1.25', wordBreak: 'break-word' }}>
                      {rec.phone || '—'}
                    </div>
                    <div style={{ marginTop: '1px' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          backgroundColor: '#dc2626',
                          color: '#ffffff',
                          padding: '0 6px',
                          borderRadius: '2px',
                          fontSize: '10px',
                          fontWeight: '800',
                          letterSpacing: '0.3px',
                          WebkitPrintColorAdjust: 'exact',
                          printColorAdjust: 'exact',
                        }}
                      >
                        FURTHER NEW DATE:
                      </span>
                    </div>
                  </div>
                </div>

                {/* Line 4: Ref Name (+ Ref Ph No) & FOR: */}
                <div
                  className="pdf-ref-row"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px',
                    fontSize: '11px',
                    color: '#1e293b',
                  }}
                >
                  <div>
                    <strong style={{ marginRight: '6px' }}>Ref Name:</strong>
                    <span style={{ fontWeight: '600' }}>
                      {[rec.referenceName, rec.referencePhone].filter(Boolean).join(' - ')}
                    </span>
                  </div>
                  <div style={{ minWidth: '180px', textAlign: 'left' }}>
                    <strong style={{ marginRight: '6px' }}>FOR:</strong>
                  </div>
                </div>
                {!isLastRow && (
                  <div
                    style={{
                      height: '2px',
                      backgroundColor: '#64748b',
                      marginTop: '4px',
                      WebkitPrintColorAdjust: 'exact',
                      printColorAdjust: 'exact',
                    }}
                  />
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* PDF Pagination Bar (Hidden on Print) */}
      {filteredRecords.length > PDF_PAGE_SIZE && (
        <div
          className="no-print"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: '14px',
            paddingTop: '12px',
            borderTop: '1px solid #e2e8f0',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: '12px', color: '#475569', fontWeight: '600' }}>
            Showing {(safePdfPage - 1) * PDF_PAGE_SIZE + 1}–{Math.min(safePdfPage * PDF_PAGE_SIZE, filteredRecords.length)} of {filteredRecords.length} entries ({PDF_PAGE_SIZE} per page)
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              className="btn-secondary"
              disabled={safePdfPage <= 1}
              onClick={() => setPdfPage((p) => Math.max(1, p - 1))}
              style={{ padding: '6px 12px', fontSize: '12px' }}
            >
              Previous
            </button>
            <span style={{ fontSize: '12.5px', fontWeight: '700', color: '#0f172a', padding: '0 6px' }}>
              Page {safePdfPage} / {totalPdfPages}
            </span>
            <button
              type="button"
              className="btn-secondary"
              disabled={safePdfPage >= totalPdfPages}
              onClick={() => setPdfPage((p) => Math.min(totalPdfPages, p + 1))}
              style={{ padding: '6px 12px', fontSize: '12px' }}
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Chambers Footer */}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '4px', paddingTop: '6px', borderTop: '1.5px solid #0f172a' }}>
        <div style={{ fontSize: '10.5px', color: '#64748b' }}>
          <strong>{OFFICE.name}</strong> · {OFFICE.address}
        </div>
        <div style={{ fontSize: '10.5px', fontWeight: '700', color: '#0f172a' }}>
          Advocate Chambers Judicial Diary
        </div>
      </div>
    </div>
  )
}

          {/* Combined Appendix Sections (Starts on New Page After List Ends — Separate List Format, No Outer Box) */}
          <div
            className="print-combined-appendix"
            style={{
              background: '#ffffff',
              padding: '14px 18px',
              marginTop: '18px',
              borderRadius: '8px',
            }}
          >
            {/* 1. DATE REMINDER (List Format — Selected Date Data) */}
            <div className="print-appendix-section" style={{ marginBottom: '36px' }}>
              <div
                style={{
                  textAlign: 'center',
                  borderBottom: '2px solid #0f172a',
                  paddingBottom: '5px',
                  marginBottom: '8px',
                }}
              >
                <div style={{ fontSize: '15px', fontWeight: '900', color: '#0f172a', letterSpacing: '1.2px', textTransform: 'uppercase' }}>
                  DATE REMINDER
                </div>
                <div style={{ fontSize: '11px', fontWeight: '700', color: '#334155', marginTop: '2px' }}>
                  Date: {selectedDate || 'All Dates'} ({dateRemindersForSelectedDate.length} {dateRemindersForSelectedDate.length === 1 ? 'Entry' : 'Entries'})
                </div>
              </div>

              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
                <thead>
                  <tr style={{ background: '#f1f5f9', borderBottom: '1.5px solid #0f172a', textAlign: 'left' }}>
                    <th style={{ padding: '5px 6px', width: '42px' }}>S.No.</th>
                    <th style={{ padding: '5px 6px' }}>CLIENT NAME</th>
                    <th style={{ padding: '5px 6px', width: '115px' }}>CASE NO</th>
                    <th style={{ padding: '5px 6px', width: '120px' }}>COURT</th>
                    <th style={{ padding: '5px 6px' }}>PURPOSE / NOTES</th>
                    <th style={{ padding: '5px 6px', width: '105px' }}>PHONE</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: Math.max(6, dateRemindersForSelectedDate.length) }).map((_, rIdx) => {
                    const rem = dateRemindersForSelectedDate[rIdx]
                    return rem ? (
                      <tr key={rem.id || rIdx} style={{ borderBottom: '1px solid #cbd5e1' }}>
                        <td style={{ padding: '5px 6px', fontWeight: '700' }}>{rIdx + 1}</td>
                        <td style={{ padding: '5px 6px', fontWeight: '800', color: '#0f172a' }}>{rem.clientName || '—'}</td>
                        <td style={{ padding: '5px 6px', fontWeight: '700' }}>{rem.caseNo || '—'}</td>
                        <td style={{ padding: '5px 6px' }}>{rem.courtName || '—'}</td>
                        <td style={{ padding: '5px 6px' }}>{rem.reasons || rem.for || rem.stage || rem.notes || '—'}</td>
                        <td style={{ padding: '5px 6px', fontWeight: '600' }}>{rem.phone || '—'}</td>
                      </tr>
                    ) : (
                      <tr key={`rem-blank-${rIdx}`} style={{ borderBottom: '1px solid #94a3b8', height: '24px' }}>
                        <td style={{ padding: '5px 6px', fontWeight: '700', color: '#475569' }}>{rIdx + 1}</td>
                        <td colSpan={5} style={{ padding: '5px 6px' }}>&nbsp;</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* 2. EXTRA BRIEF (List Format — Selected Date Data, Minimum 6 Lines with S.No.) */}
            <div className="print-appendix-section" style={{ marginBottom: '36px' }}>
              <div
                style={{
                  textAlign: 'center',
                  borderBottom: '2px solid #0f172a',
                  paddingBottom: '5px',
                  marginBottom: '8px',
                }}
              >
                <div style={{ fontSize: '15px', fontWeight: '900', color: '#0f172a', letterSpacing: '1.2px', textTransform: 'uppercase' }}>
                  EXTRA BRIEF
                </div>
                <div style={{ fontSize: '11px', fontWeight: '700', color: '#334155', marginTop: '2px' }}>
                  Date: {selectedDate || 'All Dates'} ({extraBriefsForSelectedDate.length} {extraBriefsForSelectedDate.length === 1 ? 'Entry' : 'Entries'})
                </div>
              </div>

              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
                <thead>
                  <tr style={{ background: '#f1f5f9', borderBottom: '1.5px solid #0f172a', textAlign: 'left' }}>
                    <th style={{ padding: '5px 6px', width: '42px' }}>S.No.</th>
                    <th style={{ padding: '5px 6px' }}>CLIENT NAME / ID</th>
                    <th style={{ padding: '5px 6px', width: '115px' }}>CASE NO</th>
                    <th style={{ padding: '5px 6px', width: '115px' }}>COURT</th>
                    <th style={{ padding: '5px 6px', width: '125px' }}>ADVOCATE / L/C</th>
                    <th style={{ padding: '5px 6px' }}>EVIDENCE / REMARKS</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: Math.max(6, extraBriefsForSelectedDate.length) }).map((_, bIdx) => {
                    const br = extraBriefsForSelectedDate[bIdx]
                    return br ? (
                      <tr key={br.id || bIdx} style={{ borderBottom: '1px solid #cbd5e1' }}>
                        <td style={{ padding: '5px 6px', fontWeight: '700' }}>{bIdx + 1}</td>
                        <td style={{ padding: '5px 6px', fontWeight: '800', color: '#0f172a' }}>
                          {br.clientName || '—'}{br.idNumber ? ` (ID: ${br.idNumber})` : ''}
                        </td>
                        <td style={{ padding: '5px 6px', fontWeight: '700' }}>{br.caseNumber || '—'}</td>
                        <td style={{ padding: '5px 6px' }}>{br.courtName || '—'}</td>
                        <td style={{ padding: '5px 6px' }}>{br.advocateLawClerk || '—'}</td>
                        <td style={{ padding: '5px 6px' }}>{[br.evidenceDetails, br.remarks].filter(Boolean).join(' — ') || '—'}</td>
                      </tr>
                    ) : (
                      <tr key={`brief-blank-${bIdx}`} style={{ borderBottom: '1px solid #94a3b8', height: '24px' }}>
                        <td style={{ padding: '5px 6px', fontWeight: '700', color: '#475569' }}>{bIdx + 1}</td>
                        <td colSpan={5} style={{ padding: '5px 6px' }}>&nbsp;</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* 3. PUT UP (Separate Clean List Format — Matching Date Reminder & Extra Brief) */}
            <div className="print-appendix-section">
              <div
                style={{
                  textAlign: 'center',
                  borderBottom: '2px solid #0f172a',
                  paddingBottom: '5px',
                  marginBottom: '8px',
                }}
              >
                <div style={{ fontSize: '15px', fontWeight: '900', color: '#0f172a', letterSpacing: '1.2px', textTransform: 'uppercase' }}>
                  PUT UP
                </div>
                <div style={{ fontSize: '11px', fontWeight: '700', color: '#334155', marginTop: '2px' }}>
                  New Bail Petition &nbsp;|&nbsp; New Filing &nbsp;|&nbsp; Compromise
                </div>
              </div>

              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
                <thead>
                  <tr style={{ background: '#f1f5f9', borderBottom: '1.5px solid #0f172a', textAlign: 'left' }}>
                    <th style={{ padding: '5px 6px', width: '42px' }}>S.No.</th>
                    <th style={{ padding: '5px 6px', width: '110px' }}>CASE NO</th>
                    <th style={{ padding: '5px 6px' }}>CLIENT NAME</th>
                    <th style={{ padding: '5px 6px', width: '130px' }}>COURT NAME</th>
                    <th style={{ padding: '5px 6px', width: '90px' }}>L/C</th>
                    <th style={{ padding: '5px 6px', width: '110px' }}>MOB. NO.</th>
                  </tr>
                </thead>
                <tbody>
                  {[0, 1, 2, 3, 4, 5].map((lineIdx) => (
                    <tr key={`putup-line-${lineIdx}`} style={{ borderBottom: '1px solid #94a3b8', height: '24px' }}>
                      <td style={{ padding: '5px 6px', fontWeight: '700', color: '#475569' }}>{lineIdx + 1}</td>
                      <td colSpan={5} style={{ padding: '5px 6px' }}>&nbsp;</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </main >
      </>
  )
}