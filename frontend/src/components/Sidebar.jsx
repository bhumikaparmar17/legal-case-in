import { useState, useEffect, useRef } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import {
  LayoutDashboard, Briefcase, Scale, CreditCard,
  BellRing, Tv, ChevronLeft, ChevronRight,
  BadgeIndianRupee, Users, X, Download, ChevronDown, Database
} from 'lucide-react'

export default function Sidebar() {
  const navigate = useNavigate()
  const location = useLocation()
  const path = location.pathname

  // Default is BADA (expanded) as requested; persisted in localStorage
  const [expanded, setExpanded] = useState(() => {
    try {
      const saved = localStorage.getItem('legalcase_sidebar_expanded')
      return saved !== null ? saved === 'true' : true
    } catch (e) {
      return true
    }
  })

  // Mobile drawer open state
  const [mobileOpen, setMobileOpen] = useState(false)
  const [showExportMenu, setShowExportMenu] = useState(false)
  const [downloadingTable, setDownloadingTable] = useState('')
  const [exportStatus, setExportStatus] = useState('')
  const exportWrapRef = useRef(null)

  const individualTables = [
    { key: 'clientmaster', label: 'Client Master', enabled: true },
    { key: 'casemaster', label: 'Case Master', enabled: true },
    { key: 'casenext', label: 'Appearance Dates', enabled: true },
    { key: 'billing', label: 'Bills', enabled: true },
    { key: 'payment', label: 'Payments', enabled: true },
    { key: 'consultancy', label: 'Consultancy Fees', enabled: true },
    { key: 'expenseheadmaster', label: 'Expense Heads', enabled: true },
    { key: 'expense', label: 'Expenses', enabled: true },
    { key: 'waitinglist', label: 'Waiting List', enabled: true },
    { key: 'announcements', label: 'TV Announcements', enabled: true },
  ]

  useEffect(() => {
    if (!showExportMenu) return
    const handleOutside = (e) => {
      if (exportWrapRef.current && !exportWrapRef.current.contains(e.target)) {
        setShowExportMenu(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [showExportMenu])

  const handleDownloadTable = async (tableKey, tableLabel) => {
    if (downloadingTable) return
    setDownloadingTable(tableKey)
    setExportStatus('')
    try {
      const exporters = await import('../utils/exportDatabaseExcel.js')
      const fnMap = {
        clientmaster: exporters.downloadClientMasterExcel,
        casemaster: exporters.downloadCaseMasterExcel,
        casenext: exporters.downloadAppearanceDatesExcel,
        billing: exporters.downloadBillsExcel,
        payment: exporters.downloadPaymentsExcel,
        consultancy: exporters.downloadConsultancyFeesExcel,
        expenseheadmaster: exporters.downloadExpenseHeadsExcel,
        expense: exporters.downloadExpensesExcel,
        waitinglist: exporters.downloadWaitingListExcel,
        announcements: exporters.downloadAnnouncementsExcel,
      }
      const fn = fnMap[tableKey]
      if (!fn) return
      const res = await fn()
      setExportStatus(`Downloaded ${res.count} ${tableLabel} rows`)
      setTimeout(() => setExportStatus(''), 3500)
    } catch {
      setExportStatus('Download failed')
      setTimeout(() => setExportStatus(''), 3500)
    } finally {
      setDownloadingTable('')
    }
  }

  const handleCompleteBackup = async () => {
    if (downloadingTable) return
    setDownloadingTable('complete')
    setExportStatus('')
    try {
      const { downloadCompleteDatabaseExcel } = await import('../utils/exportDatabaseExcel.js')
      const res = await downloadCompleteDatabaseExcel()
      setExportStatus(`Backup downloaded (${res.sheets} sheets, ${res.totalRows} rows)`)
      setTimeout(() => setExportStatus(''), 4000)
    } catch {
      setExportStatus('Download failed')
      setTimeout(() => setExportStatus(''), 3500)
    } finally {
      setDownloadingTable('')
    }
  }

  // Synchronize state across tabs and windows
  useEffect(() => {
    const handleToggle = () => {
      try {
        const saved = localStorage.getItem('legalcase_sidebar_expanded')
        if (saved !== null) {
          setExpanded(saved === 'true')
        }
      } catch (e) {}
    }
    const handleMobileToggle = () => {
      setMobileOpen((prev) => !prev)
    }
    const handleMobileClose = () => {
      setMobileOpen(false)
    }
    window.addEventListener('legalcase_sidebar_toggle', handleToggle)
    window.addEventListener('legalcase_mobile_sidebar_toggle', handleMobileToggle)
    window.addEventListener('legalcase_mobile_sidebar_close', handleMobileClose)
    return () => {
      window.removeEventListener('legalcase_sidebar_toggle', handleToggle)
      window.removeEventListener('legalcase_mobile_sidebar_toggle', handleMobileToggle)
      window.removeEventListener('legalcase_mobile_sidebar_close', handleMobileClose)
    }
  }, [])

  const toggle = () => {
    setExpanded((prev) => {
      const next = !prev
      try {
        localStorage.setItem('legalcase_sidebar_expanded', String(next))
      } catch (e) {}
      window.dispatchEvent(new Event('legalcase_sidebar_toggle'))
      return next
    })
  }

  const navItems = [
    {
      label: 'Dashboard',
      shortLabel: 'Dash',
      path: '/dashboard',
      icon: LayoutDashboard,
      accent: '#3478F6',
      accentBg: 'rgba(52, 120, 246, 0.22)',
      active: path === '/dashboard' || path === '/',
    },
    {
      label: 'Client Master',
      shortLabel: 'Clients',
      path: '/clients',
      icon: Scale,
      accent: '#0D9B83',
      accentBg: 'rgba(13, 155, 131, 0.24)',
      active: path.startsWith('/clients') || path.startsWith('/client-master') || path.startsWith('/client-info'),
    },
    {
      label: 'Case Master',
      shortLabel: 'Cases',
      path: '/cases',
      icon: Briefcase,
      accent: '#8056C7',
      accentBg: 'rgba(128, 86, 199, 0.24)',
      active: path.startsWith('/cases') || path.startsWith('/case-master'),
    },
    {
      label: 'Hearing Reminders',
      shortLabel: 'Hearings',
      path: '/reminders',
      icon: BellRing,
      accent: '#E69A32',
      accentBg: 'rgba(230, 154, 50, 0.24)',
      active: path.startsWith('/reminder') || path.startsWith('/case-next'),
    },
    {
      label: 'Waiting List',
      shortLabel: 'Queue',
      path: '/waiting-list',
      icon: Users,
      accent: '#D96778',
      accentBg: 'rgba(217, 103, 120, 0.24)',
      active: path.startsWith('/waiting-list'),
    },
    {
      label: 'Payments & Bills',
      shortLabel: 'Payments',
      path: '/payments',
      icon: CreditCard,
      accent: '#0D9B83',
      accentBg: 'rgba(13, 155, 131, 0.24)',
      active: path.startsWith('/payment') || path.startsWith('/client-billing') || path.startsWith('/client-payment'),
    },
    {
      label: 'Consultancy Fees',
      shortLabel: 'Consultancy',
      path: '/consultancy-fees',
      icon: BadgeIndianRupee,
      accent: '#E69A32',
      accentBg: 'rgba(230, 154, 50, 0.24)',
      active: path.startsWith('/consultancy'),
    },
    {
      label: 'Chamber TV Display',
      shortLabel: 'TV Screen',
      path: '/tv-display',
      icon: Tv,
      accent: '#8056C7',
      accentBg: 'rgba(128, 86, 199, 0.24)',
      active: path.startsWith('/tv-display'),
    },
  ]

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {mobileOpen && (
        <div
          className="mobile-sidebar-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
        />
      )}

      <aside className={`rail ${expanded ? 'expanded' : 'collapsed'} ${mobileOpen ? 'mobile-open' : ''}`}>
        <div className="rail-top">
          <nav className="rail-nav">
            {navItems.map((item, idx) => {
              const Icon = item.icon
              const btn = (
                <button
                  key={item.path}
                  className={`rail-btn ${item.active ? 'active' : ''}`}
                  style={{ '--nav-accent': item.accent, '--nav-tint': item.accentBg }}
                  onClick={() => {
                    navigate(item.path)
                    setMobileOpen(false)
                  }}
                  title={item.label}
                >
                  <span className="rail-icon-badge">
                    <Icon size={16} />
                  </span>
                  <span className="rail-label">{item.label}</span>
                  <span className="rail-tip">{item.shortLabel}</span>
                </button>
              )

              if (idx === 0) {
                return (
                  <div key={item.path} className="rail-first-row">
                    {btn}
                    <button
                      className="rail-toggle-btn desktop-toggle-btn"
                      onClick={toggle}
                      title={expanded ? 'Collapse to icon view' : 'Expand sidebar'}
                    >
                      {expanded ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
                    </button>
                    <button
                      className="rail-toggle-btn mobile-close-btn"
                      onClick={() => setMobileOpen(false)}
                      title="Close menu"
                      aria-label="Close menu"
                    >
                      <X size={16} />
                    </button>
                  </div>
                )
              }

              return btn
            })}

            {/* Export Database to Excel Dropdown */}
            <div ref={exportWrapRef} style={{ position: 'relative', marginTop: '6px', paddingTop: '6px', borderTop: '1px solid rgba(148, 163, 184, 0.22)' }}>
              <button
                type="button"
                className={`rail-btn ${showExportMenu ? 'active' : ''}`}
                style={{ '--nav-accent': '#3478F6', '--nav-tint': 'rgba(52, 120, 246, 0.24)' }}
                onClick={() => setShowExportMenu((prev) => !prev)}
                title="Export Database to Excel"
              >
                <span className="rail-icon-badge">
                  <Download size={16} />
                </span>
                <span className="rail-label" style={{ flex: 1, textAlign: 'left' }}>Export Database</span>
                {expanded && (
                  <ChevronDown
                    size={14}
                    style={{
                      transform: showExportMenu ? 'rotate(180deg)' : 'rotate(0deg)',
                      transition: 'transform 0.15s ease',
                    }}
                  />
                )}
                <span className="rail-tip">Export DB</span>
              </button>

              {showExportMenu && (
                <div
                  style={{
                    ...(expanded
                      ? {
                          marginTop: '6px',
                          background: '#ffffff',
                          border: '1px solid #cbd5e1',
                          borderRadius: '8px',
                          padding: '8px',
                          boxShadow: '0 8px 20px rgba(15, 23, 42, 0.12)',
                        }
                      : {
                          position: 'fixed',
                          left: '72px',
                          bottom: '56px',
                          width: '235px',
                          zIndex: 1200,
                          background: '#ffffff',
                          border: '1px solid #cbd5e1',
                          borderRadius: '10px',
                          padding: '10px',
                          boxShadow: '0 14px 32px rgba(15, 23, 42, 0.22)',
                        }),
                  }}
                >
                  <button
                    type="button"
                    className="sidebar-export-btn"
                    disabled={downloadingTable === 'complete'}
                    onClick={handleCompleteBackup}
                    title="Download all 10 tables in one Excel (.xlsx) workbook"
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '7px',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid #2563eb',
                      background: '#1d4ed8',
                      color: '#ffffff',
                      fontSize: '11.5px',
                      fontWeight: '700',
                      cursor: downloadingTable === 'complete' ? 'wait' : 'pointer',
                      marginBottom: '8px',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <Database size={13} />
                      <span>Complete Data Backup</span>
                    </span>
                    <span style={{ fontSize: '10.5px', opacity: 0.9 }}>
                      {downloadingTable === 'complete' ? '...' : '.xlsx'}
                    </span>
                  </button>

                  <div style={{ fontSize: '10px', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.4px', color: '#64748b', marginBottom: '5px', paddingLeft: '2px' }}>
                    Download Individual Data
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '250px', overflowY: 'auto', padding: '3px 4px' }}>
                    {individualTables.map((tbl) => (
                      <button
                        key={tbl.key}
                        type="button"
                        className="sidebar-export-btn"
                        disabled={!tbl.enabled || downloadingTable === tbl.key}
                        onClick={() => {
                          if (tbl.enabled) {
                            handleDownloadTable(tbl.key, tbl.label)
                          }
                        }}
                        style={{
                          width: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '6px 8px',
                          borderRadius: '6px',
                          border: tbl.enabled ? '1px solid #bfdbfe' : '1px solid #f1f5f9',
                          background: tbl.enabled ? '#eff6ff' : '#f8fafc',
                          color: tbl.enabled ? '#1d4ed8' : '#94a3b8',
                          fontSize: '11.5px',
                          fontWeight: tbl.enabled ? '700' : '500',
                          cursor: tbl.enabled ? 'pointer' : 'not-allowed',
                          textAlign: 'left',
                        }}
                        title={tbl.enabled ? `Download full ${tbl.label} Excel (.xlsx)` : `${tbl.label} (Disabled for now)`}
                      >
                        <span>{tbl.label}</span>
                        {tbl.enabled && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '10.5px' }}>
                            <Download size={11} />
                            <span>{downloadingTable === tbl.key ? '...' : '.xlsx'}</span>
                          </span>
                        )}
                      </button>
                    ))}
                  </div>

                  {exportStatus && (
                    <div style={{ marginTop: '6px', fontSize: '11px', fontWeight: '600', color: '#15803d', textAlign: 'center' }}>
                      {exportStatus}
                    </div>
                  )}
                </div>
              )}
            </div>
          </nav>
        </div>

        <div className="rail-bottom">
          <div className="rail-bottom-card">
            <span className="pulse-dot" />
            <span>Practice Suite Active</span>
          </div>
        </div>
      </aside>
    </>
  )
}
