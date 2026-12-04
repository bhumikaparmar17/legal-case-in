import { lazy, Suspense } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Construction, ChevronRight, Home } from 'lucide-react'
import { ALL_MODULES } from '../data/menu.js'

// Lazy-loaded Module Components so each /module/:slug route loads only its own chunk
const ClientManagement = lazy(() => import('./ClientManagement.jsx'))
const CaseManagement = lazy(() => import('./CaseManagement.jsx'))
const CaseSearchReports = lazy(() => import('./CaseSearchReports.jsx'))
const PaymentManagement = lazy(() => import('./PaymentManagement.jsx'))
const DueList = lazy(() => import('./DueList.jsx'))
const DailyCollectionReport = lazy(() => import('./DailyCollectionReport.jsx'))
const ExpenseManagement = lazy(() => import('./ExpenseManagement.jsx'))
const ConsultancyFees = lazy(() => import('./ConsultancyFees.jsx'))
const DocumentUploadSystem = lazy(() => import('./DocumentUploadSystem.jsx'))
const NextDateReminders = lazy(() => import('./NextDateReminders.jsx'))
const DateWiseCaseSearch = lazy(() => import('./DateWiseCaseSearch.jsx'))
const DateWiseReminders = lazy(() => import('./DateWiseReminders.jsx'))
const ExtraBriefAdvocate = lazy(() => import('./ExtraBriefAdvocate.jsx'))
const WaitingList = lazy(() => import('./WaitingList.jsx'))
const ClientLedgerReport = lazy(() => import('./ClientLedgerReport.jsx'))
const IncomeExpenseReport = lazy(() => import('./IncomeExpenseReport.jsx'))
const ForWiseCaseReport = lazy(() => import('./ForWiseCaseReport.jsx'))
const WelcomeScreen = lazy(() => import('./WelcomeScreen.jsx'))
const TvDisplayScreen = lazy(() => import('./TvDisplayScreen.jsx'))
import './dashboard.css'

const ModuleLoader = () => (
  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '240px', width: '100%' }}>
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 18px', background: '#ffffff', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '13px', color: '#475569', fontWeight: '600' }}>
      <span className="pulse-dot" />
      <span>Loading module...</span>
    </div>
  </div>
)

export default function ModulePage() {
  const { slug } = useParams()
  const navigate = useNavigate()

  const renderContent = () => {

  // Module 1: Client Master & Client Information
  if (slug === 'client-information') {
    return <ClientManagement viewMode="information" />
  }
  if (slug === 'client-master') {
    return <ClientManagement viewMode="master" />
  }

  // Module 2: Case Master
  if (slug === 'case-master') {
    return <CaseManagement />
  }

  // Module 3: Case Search & Head-Wise Reports
  if (slug === 'case-search-reports') {
    return <CaseSearchReports />
  }

  // Module 4: Payment Management & Client Billing
  if (slug === 'client-billing') {
    return <PaymentManagement initialTab="billing" />
  }
  if (slug === 'client-payment') {
    return <PaymentManagement initialTab="payments" />
  }
  if (slug === 'date-wise-payments') {
    return <PaymentManagement initialTab="date-wise" />
  }

  // Module 5: Due List
  if (slug === 'due-list') {
    return <DueList />
  }

  // Module 6: Daily Collection Report
  if (slug === 'daily-collection-report') {
    return <DailyCollectionReport />
  }

  // Module 7: Expense Head Master, Expense Entry & Head-Wise Expense Reports
  if (slug === 'expense-head-master') {
    return <ExpenseManagement initialTab="heads" />
  }
  if (slug === 'expense') {
    return <ExpenseManagement initialTab="expenses" />
  }
  if (slug === 'head-wise-expense-report') {
    return <ExpenseManagement initialTab="summary" />
  }

  // Module 8: Consultancy Fees
  if (slug === 'consultancy-fees') {
    return <ConsultancyFees />
  }

  // Module 9: ID-Wise Document Upload System
  if (slug === 'document-upload') {
    return <DocumentUploadSystem />
  }

  // Module 10: Next Date Reminder System & Case Cause List
  if (slug === 'case-next-entry' || slug === 'date-wise-case-list-report' || slug === 'next-date-reminders') {
    return <NextDateReminders />
  }

  // Module 11: Date-Wise Case Searching (PDF Specification)
  if (slug === 'date-wise-case-search') {
    return <DateWiseCaseSearch />
  }

  // Module 12: Date-Wise Reminders for Anupam Maity (PDF Specification)
  if (slug === 'date-wise-reminders') {
    return <DateWiseReminders />
  }

  // Module 13: Extra Brief for Court to Other Advocate (Evidence)
  if (slug === 'extra-brief') {
    return <ExtraBriefAdvocate />
  }

  // Supporting Operational Modules
  if (slug === 'add-waiting-list' || slug === 'waiting-list') {
    return <WaitingList />
  }
  if (slug === 'client-ledger-report') {
    return <ClientLedgerReport />
  }
  if (slug === 'income-expense-report') {
    return <IncomeExpenseReport />
  }
  if (slug === 'for-wise-case-report') {
    return <ForWiseCaseReport />
  }
  if (slug === 'welcome-screen') {
    return <WelcomeScreen />
  }
  if (slug === 'tv-display' || slug === 'tvdisplay') {
    return <TvDisplayScreen />
  }

  const mod = ALL_MODULES.find((m) => m.slug === slug)
  const Icon = mod?.icon || Construction

  return (
    <>
        <main className="dash">
          <div className="crumbs">
            <button className="crumbs-link" onClick={() => navigate('/dashboard')}>
              <Home size={13} />
              <span>Dashboard</span>
            </button>
            <ChevronRight size={12} className="crumbs-sep" />
            <span className="crumbs-muted">{mod?.group || 'Module'}</span>
            <ChevronRight size={12} className="crumbs-sep" />
            <b className="crumbs-active">{mod?.label || slug}</b>
          </div>

          <div className="module-head">
            <div className="module-head-left">
              <span className="module-icon">
                <Icon size={20} strokeWidth={2.2} />
              </span>
              <div>
                <div className="module-badge-row">
                  <span className="module-group-tag">{mod?.group || 'Advocate Module'}</span>
                  <span className="module-route-tag">/{slug}</span>
                </div>
                <h1 className="module-title">{mod?.label || 'Module Workspace'}</h1>
                <p className="module-desc">{mod?.desc || 'Operational data records and practice interface'}</p>
              </div>
            </div>
            <button className="btn-secondary" onClick={() => navigate('/dashboard')}>
              <ArrowLeft size={14} />
              <span>Back to Dashboard</span>
            </button>
          </div>

          <div className="panel module-empty">
            <div className="me-badge">
              <Construction size={28} strokeWidth={1.8} />
            </div>
            <h2>{mod?.label || slug} Workspace</h2>
            <p className="me-text">
              The operational workspace for this module is configured and active.
            </p>
            <button className="btn-primary" onClick={() => navigate('/dashboard')}>
              Return to Dashboard
            </button>
          </div>
        </main>
      </>
    )
  }

  return <Suspense fallback={<ModuleLoader />}>{renderContent()}</Suspense>
}