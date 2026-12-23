import { useState, useEffect, useMemo, useDeferredValue } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Layers, Search, Printer, Download, ArrowLeft, ChevronRight,
  Gavel, Calendar, Building2, User, Hash, AlertCircle
} from 'lucide-react'
import Pagination from '../components/Pagination.jsx'
import PrintAdvocateHeader from '../components/PrintAdvocateHeader.jsx'
import { OFFICE } from '../data/menu.js'
import { getCases, onStorageUpdate } from '../services/storageService.js'
import { api } from '../services/api.js'
import './management.css'

export default function ForWiseCaseReport() {
  const navigate = useNavigate()
  const [cases, setCases] = useState(() => getCases())
  const [selectedPurpose, setSelectedPurpose] = useState('All')
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(50)

  useEffect(() => {
    api.getCases().then((data) => {
      if (Array.isArray(data)) setCases(data)
    }).catch(() => {})
    return onStorageUpdate(() => {
      setCases(getCases())
    })
  }, [])

  // Extract distinct purposes & grouped counts (memoized)
  const { purposes, purposeCounts } = useMemo(() => {
    const counts = {}
    const set = new Set()
    cases.forEach((c) => {
      if (c.purpose) set.add(c.purpose)
      const p = c.purpose || 'Other'
      counts[p] = (counts[p] || 0) + 1
    })
    return { purposes: ['All', ...Array.from(set)], purposeCounts: counts }
  }, [cases])

  // Filter (memoized with deferred search so typing never lags)
  const filteredCases = useMemo(() => {
    const q = deferredSearch.toLowerCase()
    return cases.filter((cs) => {
      const matchesPurpose = selectedPurpose === 'All' || cs.purpose === selectedPurpose
      const matchesSearch =
        !q ||
        (cs.clientName && cs.clientName.toLowerCase().includes(q)) ||
        (cs.caseNumber && cs.caseNumber.toLowerCase().includes(q)) ||
        (cs.courtName && cs.courtName.toLowerCase().includes(q)) ||
        (cs.purpose && cs.purpose.toLowerCase().includes(q))
      return matchesPurpose && matchesSearch
    })
  }, [cases, selectedPurpose, deferredSearch])

  const totalPages = Math.max(1, Math.ceil(filteredCases.length / pageSize))
  const safePage = Math.min(currentPage, totalPages)
  const paginatedCases = useMemo(
    () => filteredCases.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredCases, safePage, pageSize]
  )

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
            <b className="crumbs-active">For / Purpose Wise Case Report</b>
          </div>

          <div className="mgmt-header">
            <div className="mgmt-header-left">
              <span className="mgmt-icon-badge" style={{ background: '#ede9fe', color: '#6d28d9', border: '1px solid #ddd6fe' }}>
                <Layers size={20} strokeWidth={2.2} />
              </span>
              <div>
                <div className="mgmt-tag-row">
                  <span className="tag-violet">Procedural Stage Intelligence</span>
                  <span className="tag-muted">{cases.length} Total Court Dockets</span>
                </div>
                <h1 className="mgmt-title">For Wise Case Stage Report</h1>
                <p className="mgmt-desc">Case docket classification categorized by hearing purpose: Evidence, Arguments, Bail, Injunction &amp; Summons</p>
              </div>
            </div>
            <div className="mgmt-header-actions">
              <button className="btn-secondary" onClick={() => window.print()}>
                <Printer size={14} />
                <span>Print Report</span>
              </button>
              <button className="btn-secondary" onClick={() => navigate('/dashboard')}>
                <ArrowLeft size={14} />
                <span>Dashboard</span>
              </button>
            </div>
          </div>

          {/* Purpose Filter Pills */}
          <div className="no-print" style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '6px', marginBottom: '14px' }}>
            {purposes.map((p) => {
              const isSelected = selectedPurpose === p
              const count = p === 'All' ? cases.length : purposeCounts[p] || 0
              return (
                <button
                  key={p}
                  type="button"
                  style={{
                    padding: '6px 12px',
                    borderRadius: '20px',
                    border: isSelected ? '1.5px solid #6d28d9' : '1px solid #cbd5e1',
                    background: isSelected ? '#6d28d9' : '#ffffff',
                    color: isSelected ? '#ffffff' : '#334155',
                    fontSize: '12px',
                    fontWeight: '600',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    whiteSpace: 'nowrap',
                  }}
                  onClick={() => setSelectedPurpose(p)}
                >
                  <span>{p}</span>
                  <span style={{
                    fontSize: '10px',
                    padding: '1px 6px',
                    borderRadius: '10px',
                    background: isSelected ? 'rgba(255,255,255,0.25)' : '#f1f5f9',
                    color: isSelected ? '#ffffff' : '#64748b',
                  }}>
                    {count}
                  </span>
                </button>
              )
            })}
          </div>

          {/* Table */}
          <div className="panel no-print" style={{ background: '#ffffff', borderRadius: '8px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
            <div className="panel-card-head">
              <div className="pch-title">
                <span className="pch-dot pch-violet" />
                <h3>Cases Listed For: {selectedPurpose}</h3>
              </div>
              <span className="panel-count">{filteredCases.length} Matching Dockets</span>
            </div>

            <div className="table-scroll-container" style={{ overflowX: 'auto' }}>
              <table className="mgmt-table" style={{ tableLayout: 'fixed', width: '100%' }}>
                <thead>
                  <tr>
                    <th style={{ width: '75px' }}>CASE ID</th>
                    <th style={{ width: '22%' }}>FOR / PURPOSE OF HEARING</th>
                    <th style={{ width: '19%' }}>CASE NO &amp; COURT</th>
                    <th style={{ width: '20%' }}>CLIENT NAME</th>
                    <th style={{ width: '16%' }}>UNDER SECTION</th>
                    <th style={{ width: '95px' }}>NEXT DATE</th>
                    <th style={{ width: '85px', textAlign: 'right' }}>DUE (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCases.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="empty-table-cell">
                        <AlertCircle size={18} className="empty-ic" />
                        <span>No cases found for purpose "{selectedPurpose}".</span>
                      </td>
                    </tr>
                  ) : (
                    paginatedCases.map((cs) => (
                      <tr key={cs.id}>
                        <td style={{ whiteSpace: 'nowrap' }}><span className="id-pill case-id">{cs.id}</span></td>
                        <td style={{ overflow: 'hidden' }} title={cs.caseDetails || cs.purpose || ''}>
                          <strong style={{ color: '#6d28d9', fontSize: '12.5px', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {cs.purpose || '—'}
                          </strong>
                          {cs.caseDetails && (
                            <small className="muted-subtext" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {cs.caseDetails}
                            </small>
                          )}
                        </td>
                        <td style={{ overflow: 'hidden' }} title={`${cs.caseNumber || ''} - ${cs.courtName || ''}`}>
                          <strong className="primary-text" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {cs.caseNumber || '—'}
                          </strong>
                          <small className="muted-subtext" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {cs.courtName || '—'}
                          </small>
                        </td>
                        <td style={{ overflow: 'hidden' }} title={`${cs.clientName || ''} ${cs.phone || ''}`}>
                          <span className="cell-client" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {cs.clientName || '—'}
                          </span>
                          <small className="cell-cid" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {cs.phone || ''}
                          </small>
                        </td>
                        <td style={{ overflow: 'hidden' }} title={cs.underSection || ''}>
                          <span style={{ fontSize: '11px', color: '#475569', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {cs.underSection || '—'}
                          </span>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <div className="hearing-date-badge">
                            <Calendar size={11} className="h-cal-ic" />
                            <span>{cs.nextDate}</span>
                          </div>
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: '700', color: Number(cs.dueAmount || 0) > 0 ? '#dc2626' : '#16a34a' }}>
                          ₹{Number(cs.dueAmount || 0).toLocaleString('en-IN')}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={safePage}
              totalItems={filteredCases.length}
              pageSize={pageSize}
              pageSizeOptions={[25, 50, 100]}
              onPageChange={setCurrentPage}
              onPageSizeChange={(sz) => {
                setPageSize(sz)
                setCurrentPage(1)
              }}
            />
          </div>

          {/* Print-only A4 Table Layout (9 entries per page, full details, clean spacing) */}
          <div className="printable-docket" style={{ padding: 0 }}>
            {(() => {
              const perPage = 9
              const pages = []
              for (let i = 0; i < filteredCases.length; i += perPage) {
                pages.push(filteredCases.slice(i, i + perPage))
              }
              if (pages.length === 0) pages.push([])
              return pages.map((pageRows, pIdx) => (
                <div
                  key={`fw-print-page-${pIdx}`}
                  style={{
                    pageBreakAfter: pIdx < pages.length - 1 ? 'always' : 'auto',
                    breakAfter: pIdx < pages.length - 1 ? 'page' : 'auto',
                    paddingBottom: '6px',
                  }}
                >
                  <PrintAdvocateHeader
                    title={`PURPOSE-WISE CASE REPORT — ${selectedPurpose}`}
                    meta={`Page ${pIdx + 1} of ${pages.length} · ${filteredCases.length} Matching Dockets`}
                  />
                  <table className="mgmt-table" style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #475569' }}>
                    <thead>
                      <tr>
                        <th style={{ width: '54px' }}>CASE ID</th>
                        <th style={{ width: '20%' }}>FOR / PURPOSE</th>
                        <th style={{ width: '18%' }}>CASE NO &amp; COURT</th>
                        <th style={{ width: '22%' }}>CLIENT NAME &amp; PHONE</th>
                        <th style={{ width: '16%' }}>UNDER SECTION</th>
                        <th style={{ width: '74px' }}>NEXT DATE</th>
                        <th style={{ width: '68px', textAlign: 'right' }}>DUE (₹)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} style={{ textAlign: 'center', padding: '14px' }}>
                            No cases found for purpose "{selectedPurpose}".
                          </td>
                        </tr>
                      ) : (
                        pageRows.map((cs) => (
                          <tr key={`fw-pr-${cs.id}`}>
                            <td style={{ fontWeight: '700', color: '#4c1d95' }}>{cs.id}</td>
                            <td>
                              <strong style={{ color: '#6d28d9' }}>{cs.purpose || '—'}</strong>
                              {cs.caseDetails && (
                                <div style={{ fontSize: '8.5px', color: '#475569', marginTop: '2px' }}>{cs.caseDetails}</div>
                              )}
                            </td>
                            <td>
                              <strong style={{ color: '#0f172a' }}>{cs.caseNumber || '—'}</strong>
                              <div style={{ fontSize: '8.5px', color: '#475569', marginTop: '2px' }}>{cs.courtName || '—'}</div>
                            </td>
                            <td>
                              <strong style={{ color: '#0f172a' }}>{cs.clientName || '—'}</strong>
                              {cs.phone && (
                                <div style={{ fontSize: '8.5px', color: '#475569', marginTop: '2px' }}>{cs.phone}</div>
                              )}
                            </td>
                            <td>{cs.underSection || '—'}</td>
                            <td style={{ fontWeight: '700' }}>{cs.nextDate || '—'}</td>
                            <td style={{ textAlign: 'right', fontWeight: '700', color: Number(cs.dueAmount || 0) > 0 ? '#dc2626' : '#16a34a' }}>
                              ₹{Number(cs.dueAmount || 0).toLocaleString('en-IN')}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              ))
            })()}
          </div>
        </main>
      </>
  )
}