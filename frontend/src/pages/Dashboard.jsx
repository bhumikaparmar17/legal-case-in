import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  FolderCog, PenSquare, BarChart3, QrCode, Plus, CalendarDays,
  ChevronRight, Scale, Briefcase, Receipt, LayoutDashboard,
  CreditCard, AlertTriangle, UploadCloud, BellRing, Tags, BadgeIndianRupee,
  Layers, Landmark, PanelLeftClose, PanelLeftOpen, Compass, Tv
} from 'lucide-react'
import StatCard from '../components/StatCard.jsx'
import {
  STATS,
  CASE_OPERATIONS_MODULES,
  ACCOUNTS_FINANCIAL_MODULES
} from '../data/menu.js'
import { getPracticeOverviewStats, onStorageUpdate } from '../services/storageService.js'
import { api } from '../services/api.js'
import './dashboard.css'

// Stat card click -> related screen
const STAT_LINK = {
  clients: '/clients',
  cases: '/cases',
  billing: '/due-list',
  payment: '/payments',
  expense: '/expenses',
  consultancy: '/consultancy-fees',
}

export default function Dashboard() {
  const navigate = useNavigate()
  const [sidebarExpanded, setSidebarExpanded] = useState(true)
  const [overviewStats, setOverviewStats] = useState(() => getPracticeOverviewStats())

  // Fetch real-time live database overview on mount and subscribe to updates
  useEffect(() => {
    api.getOverview().then((res) => {
      if (res && res.success && res.data) {
        setOverviewStats(res.data)
      }
    }).catch(() => {})

    return onStorageUpdate(() => {
      setOverviewStats(getPracticeOverviewStats())
    })
  }, [])

  const go = (target) => {
    if (target.startsWith('/')) {
      navigate(target)
    } else {
      navigate(`/module/${target}`)
    }
  }

  // Inject real dynamic counts into the statistics cards
  const displayStats = STATS.map((s) => {
    if (s.key === 'clients') return { ...s, value: overviewStats.totalClients, trend: `${Number(overviewStats.totalClients || 0).toLocaleString('en-IN')} Total` }
    if (s.key === 'cases') return { ...s, value: overviewStats.totalCases, trend: `${Number(overviewStats.totalCases || 0).toLocaleString('en-IN')} Total` }
    if (s.key === 'billing') return { ...s, value: overviewStats.totalBilling, trend: 'All time' }
    if (s.key === 'payment') {
      const pct = overviewStats.totalBilling > 0 ? ((overviewStats.totalPayment / overviewStats.totalBilling) * 100).toFixed(1) : '0'
      return { ...s, value: overviewStats.totalPayment, trend: `${pct}% collected` }
    }
    if (s.key === 'expense') return { ...s, value: overviewStats.totalExpense, trend: 'All heads' }
    if (s.key === 'consultancy') return { ...s, value: overviewStats.totalConsultancy, trend: 'Direct consultation' }
    return s
  })

  return (
    <main className="dash">
          {/* Executive Dashboard Header */}
          <div className="dash-head">
            <div className="dash-head-text">
              <div className="dash-meta-badge">
                <span className="pulse-dot" />
                <span>Advocate Practice Console</span>
                <span className="badge-divider">/</span>
                <span className="badge-highlight">Active Session</span>
              </div>
              <h1 className="dash-title">Practice Overview</h1>
              <p className="dash-desc">Real-time statistics for clients, cases, fee billing, recoveries and expenditures</p>
            </div>

            <div className="dash-head-actions">
              <button className="btn-secondary" onClick={() => go('/reminders')}>
                <CalendarDays size={14} />
                <span>Today's Hearings</span>
              </button>
              <button className="btn-primary" onClick={() => navigate('/cases?action=new')}>
                <Plus size={15} strokeWidth={2.4} />
                <span>New Case</span>
              </button>
            </div>
          </div>

          {/* Compact 6-Card Metric Strip with Subtle Professional Palette */}
          <section className="stats-section" aria-label="Key Performance Metrics">
            <div className="stats-grid">
              {displayStats.map((s, i) => {
                const { key: statKey, ...rest } = s
                return (
                  <StatCard key={statKey} {...rest} delay={i * 35} onClick={() => go(STAT_LINK[statKey])} />
                )
              })}
            </div>
          </section>

          {/* Two Clearly Separated Dashboard Groups */}
          <div className="dash-group-section">
            {/* GROUP 1 – CASE MANAGEMENT & OPERATIONS */}
            <section className="group-panel group-panel-case" aria-label="Case Management & Operations">
              <div className="panel-head">
                <div className="panel-head-left">
                  <span className="panel-icon-wrap" style={{ background: '#3478F6', color: '#ffffff', border: '1.5px solid #2563EB', boxShadow: '0 2px 8px rgba(52, 120, 246, 0.28)' }}>
                    <Briefcase size={16} strokeWidth={2.2} />
                  </span>
                  <div>
                    <h2 style={{ fontSize: '15px', fontWeight: '800', color: '#172B4D', letterSpacing: '0.2px' }}>
                      GROUP 1 – CASE MANAGEMENT &amp; OPERATIONS
                    </h2>
                    <span className="panel-sub" style={{ color: '#334155' }}>
                      Client Master, Case Master, Hearing Calendar, Cause Lists &amp; Litigation Registry
                    </span>
                  </div>
                </div>
                <span className="panel-badge" style={{ background: '#DBEAFE', color: '#172B4D', border: '1px solid #93C5FD', fontWeight: '800' }}>
                  {CASE_OPERATIONS_MODULES.length} Modules
                </span>
              </div>

              <div className="dash-group-grid">
                {CASE_OPERATIONS_MODULES.map((m, idx) => {
                  const accents = ['mc-blue', 'mc-purple', 'mc-amber', 'mc-teal', 'mc-coral']
                  const accentCls = accents[idx % accents.length]
                  return (
                  <button
                    key={m.slug}
                    className={`module-card ${accentCls} ${m.isMaster ? 'card-master' : ''}`}
                    onClick={() => go(m.slug)}
                    title={m.desc}
                  >
                    <span className="mod-icon-wrap">
                      <m.icon size={16} strokeWidth={2.2} />
                    </span>
                    <div className="mod-body">
                      <span className="mod-title">{m.label}</span>
                      <span className="mod-desc">{m.desc}</span>
                    </div>
                    <ChevronRight size={14} className="mod-arrow" />
                  </button>
                  )
                })}
              </div>
            </section>

            {/* GROUP 2 – ACCOUNTS & FINANCIAL MANAGEMENT */}
            <section className="group-panel group-panel-accounts" aria-label="Accounts & Financial Management">
              <div className="panel-head">
                <div className="panel-head-left">
                  <span className="panel-icon-wrap" style={{ background: '#0D9B83', color: '#ffffff', border: '1.5px solid #0F766E', boxShadow: '0 2px 8px rgba(13, 155, 131, 0.28)' }}>
                    <Receipt size={16} strokeWidth={2.2} />
                  </span>
                  <div>
                    <h2 style={{ fontSize: '15px', fontWeight: '800', color: '#172B4D', letterSpacing: '0.2px' }}>
                      GROUP 2 – ACCOUNTS &amp; FINANCIAL MANAGEMENT
                    </h2>
                    <span className="panel-sub" style={{ color: '#334155' }}>
                      Client Billing, Payment Receipts, Expenses, Consultancy Fees &amp; Outstanding Dues
                    </span>
                  </div>
                </div>
                <span className="panel-badge" style={{ background: '#CCFBF1', color: '#0F766E', border: '1px solid #5EEAD4', fontWeight: '800' }}>
                  {ACCOUNTS_FINANCIAL_MODULES.length} Modules
                </span>
              </div>

              <div className="dash-group-grid">
                {ACCOUNTS_FINANCIAL_MODULES.map((m, idx) => {
                  const accents = ['mc-teal', 'mc-blue', 'mc-amber', 'mc-coral', 'mc-purple']
                  const accentCls = accents[idx % accents.length]
                  return (
                  <button
                    key={m.slug}
                    className={`module-card ${accentCls}`}
                    onClick={() => go(m.slug)}
                    title={m.desc}
                  >
                    <span className="mod-icon-wrap">
                      <m.icon size={16} strokeWidth={2.2} />
                    </span>
                    <div className="mod-body">
                      <span className="mod-title">{m.label}</span>
                      <span className="mod-desc">{m.desc}</span>
                    </div>
                    <ChevronRight size={14} className="mod-arrow" />
                  </button>
                  )
                })}
              </div>
            </section>
          </div>

          <footer className="dash-foot">
            <div className="dash-foot-inner">
              <span>Advocate Office Automation &amp; Practice Management System</span>
              <span className="dash-foot-dot">·</span>
              <span>Secure Case Ledger</span>
              <span className="dash-foot-dot">·</span>
              <span>Practice Suite</span>
            </div>
          </footer>
        </main>
      )
}