import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Scale, MapPin, Phone, Building2, ArrowRight, ShieldCheck,
  Briefcase, CalendarClock, Tv, Wallet, UploadCloud, FileText,
  CheckCircle2, LogIn, LayoutDashboard, Menu, X, BellRing, Users
} from 'lucide-react'
import { useAuth } from '../context/AuthContext.jsx'
import { useOfficeProfile } from '../hooks/useOfficeProfile.js'
import './LandingPage.css'

const SHOWCASE_PILLARS = [
  {
    id: 'cases',
    label: 'Client & Case Management',
    icon: Briefcase,
    badge: 'Core Registry',
    title: 'Structured Client & Court Case Records',
    description:
      'Maintain complete client profiles linked directly to court case records, party details, contract references, and ID-wise uploaded documents.',
    points: [
      'Client Master with searchable ID and contact records',
      'Case Master supporting multiple cases per client',
      'ID-wise Document Upload for case files and briefs',
    ],
    workflowTag: 'Case Operations',
    steps: [
      { title: 'Client Onboarding', sub: 'Register verified client profile in Client Master' },
      { title: 'Case Registration', sub: 'Link court details, purpose & contract number' },
      { title: 'Document Archive', sub: 'Attach and manage case documents by ID' },
    ],
  },
  {
    id: 'hearings',
    label: 'Hearing & Schedule Tracking',
    icon: CalendarClock,
    badge: 'Court Calendar',
    title: 'Hearing Dates, Cause Lists & Briefs',
    description:
      'Track upcoming court appearances with Next Date Reminders, filter schedules by date, generate printable cause-list reports, and prepare advocate briefs.',
    points: [
      'Next Date Reminder system for upcoming hearings',
      'Date-Wise Case Search with printable PDF register',
      'Extra Brief preparation for appearing advocates',
    ],
    workflowTag: 'Court Schedule',
    steps: [
      { title: 'Next Hearing Entry', sub: 'Record next date and hearing purpose' },
      { title: 'Date-Wise Search', sub: 'Filter daily court list and print PDF schedules' },
      { title: 'Advocate Briefs', sub: 'Prepare evidence & extra brief notes' },
    ],
  },
  {
    id: 'tv',
    label: 'Waiting List & TV Display',
    icon: Tv,
    badge: 'Chamber Queue',
    title: 'Live Waiting Queue & Multilingual TV Display',
    description:
      'Coordinate chamber consultations with a real-time Waiting List, fixed daily token numbers, emergency priority separation, and automated voice announcements.',
    points: [
      'FIFO daily queue with fixed token numbers',
      'Separate Emergency and Conference consultation queues',
      'Multilingual TV voice announcements (Bengali, Hindi, English)',
    ],
    workflowTag: 'Reception & TV Sync',
    steps: [
      { title: 'Reception Check-In', sub: 'Add visitor to daily Waiting List queue' },
      { title: 'Live TV Display', sub: 'Show token order & chamber notices on screen' },
      { title: 'Voice Callout', sub: 'Announce client token & next in line automatically' },
    ],
  },
  {
    id: 'accounts',
    label: 'Accounts & Financial Management',
    icon: Wallet,
    badge: 'Practice Ledger',
    title: 'Transparent Billing, Receipts & Ledgers',
    description:
      'Record case fee bills, client payments, walk-in consultancy fees, and office expenses while keeping client ledgers and outstanding dues accurate.',
    points: [
      'Client Billing, Payment History & Client Ledger reports',
      'Consultancy Fees tracking for non-case consultations',
      'Outstanding Dues, Daily Collection & Income/Expense reports',
    ],
    workflowTag: 'Chamber Accounts',
    steps: [
      { title: 'Fee Billing & Receipts', sub: 'Record billed amounts and payment entries' },
      { title: 'Expense & Consultancy', sub: 'Log office expenses and consultation fees' },
      { title: 'Ledger & Dues', sub: 'Track net client balances and daily collections' },
    ],
  },
]

const KEY_CAPABILITIES = [
  {
    icon: Users,
    title: 'Client & Case Linking',
    desc: 'Connect every client profile to their active and historical court cases with fast search across IDs and names.',
  },
  {
    icon: BellRing,
    title: 'Hearing & Cause-List Alerts',
    desc: 'Stay prepared for upcoming court dates with next-date reminders and date-wise hearing registers.',
  },
  {
    icon: Tv,
    title: 'Live Chamber TV & Voice Queue',
    desc: 'Display active waiting tokens, chamber advisories, and multilingual audio announcements on the waiting-room screen.',
  },
  {
    icon: Wallet,
    title: 'Billing, Dues & Client Ledgers',
    desc: 'Track fee bills, partial payments, consultancy receipts, and verified outstanding dues per client.',
  },
  {
    icon: UploadCloud,
    title: 'ID-Wise Document Storage',
    desc: 'Upload and organize client and case-related documents in a structured repository linked to their records.',
  },
  {
    icon: FileText,
    title: 'Printable Chamber Reports',
    desc: 'Generate clean date-wise case schedules, daily collection summaries, and income-expense statements.',
  },
]

export default function LandingPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const office = useOfficeProfile()
  const [activeTab, setActiveTab] = useState(SHOWCASE_PILLARS[0].id)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  useEffect(() => {
    const els = Array.from(document.querySelectorAll('.lp-reveal'))
    if (!('IntersectionObserver' in window)) {
      els.forEach((el) => el.classList.add('is-visible'))
      return
    }
    const revealVisible = () => {
      els.forEach((el) => {
        const rect = el.getBoundingClientRect()
        if (rect.top < window.innerHeight + 80 && rect.bottom > -80) {
          el.classList.add('is-visible')
        }
      })
    }
    revealVisible()
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible')
            observer.unobserve(entry.target)
          }
        })
      },
      { threshold: 0.02, rootMargin: '60px 0px' }
    )
    els.forEach((el) => observer.observe(el))
    const t1 = setTimeout(revealVisible, 150)
    const t2 = setTimeout(() => els.forEach((el) => el.classList.add('is-visible')), 900)
    window.addEventListener('scroll', revealVisible, { passive: true })
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
      observer.disconnect()
      window.removeEventListener('scroll', revealVisible)
    }
  }, [])

  const handleLoginClick = () => {
    setMobileMenuOpen(false)
    navigate(user ? '/dashboard' : '/login')
  }

  const currentPillar =
    SHOWCASE_PILLARS.find((p) => p.id === activeTab) || SHOWCASE_PILLARS[0]
  const CurrentPillarIcon = currentPillar.icon

  return (
    <div className="lp-root">
      {/* A. Navigation */}
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <a href="#home" className="lp-brand">
            <span className="lp-brand-icon">
              <Scale size={20} strokeWidth={2.3} />
            </span>
            <div>
              <div className="lp-brand-title">LegalCase</div>
              <div className="lp-brand-sub">Advocate Office Management</div>
            </div>
          </a>

          <nav className="lp-nav-links" aria-label="Primary Navigation">
            <a href="#home" className="lp-nav-link">Home</a>
            <a href="#about" className="lp-nav-link">About</a>
            <a href="#features" className="lp-nav-link">Features</a>
            <a href="#chambers" className="lp-nav-link">Chamber Details</a>
          </nav>

          <div className="lp-nav-actions">
            <button type="button" className="lp-nav-cta" onClick={handleLoginClick}>
              {user ? <LayoutDashboard size={15} /> : <LogIn size={15} />}
              <span>{user ? 'Go to Dashboard' : 'Advocate Login'}</span>
            </button>
            <button
              type="button"
              className="lp-mobile-menu-btn"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        <nav
          className={`lp-mobile-drawer ${mobileMenuOpen ? 'open' : ''}`}
          aria-label="Mobile Navigation"
        >
          <a href="#home" className="lp-mobile-link" onClick={() => setMobileMenuOpen(false)}>Home</a>
          <a href="#about" className="lp-mobile-link" onClick={() => setMobileMenuOpen(false)}>About</a>
          <a href="#features" className="lp-mobile-link" onClick={() => setMobileMenuOpen(false)}>Features</a>
          <a href="#chambers" className="lp-mobile-link" onClick={() => setMobileMenuOpen(false)}>Chamber Details</a>
        </nav>
      </header>

      {/* B. Hero Section */}
      <section id="home" className="lp-hero">
        <img
          src="/chamber-bg.jpg"
          alt="Advocate chamber interior"
          className="lp-hero-bg-photo"
        />

        <div className="lp-hero-inner">
          <div>
            <div className="lp-eyebrow lp-hero-stagger-1">
              <ShieldCheck size={14} />
              <span>Advocate High Court, Contai Court &amp; District Judges Court</span>
            </div>

            <h1 className="lp-hero-title lp-hero-stagger-2">
              Modern Legal Practice. <span>Smarter Chamber Management.</span>
            </h1>

            <p className="lp-hero-desc lp-hero-stagger-3">
              LegalCase is the dedicated practice management system for {office.name} — unifying
              client records, court case tracking, hearing reminders, chamber queue displays, and financial ledgers.
            </p>

            <div className="lp-hero-identity lp-hero-stagger-3">
              <Building2 size={16} color="#C6A44D" />
              <span>
                <strong>{office.name}</strong> · {office.chamber}
              </span>
            </div>

            <div className="lp-hero-actions lp-hero-stagger-4">
              <button type="button" className="lp-btn-primary" onClick={handleLoginClick}>
                <span>{user ? 'Open Dashboard' : 'Advocate Login'}</span>
                <ArrowRight size={15} />
              </button>
              <a href="#features" className="lp-btn-secondary">
                <span>Explore Features</span>
              </a>
            </div>
          </div>

          <aside className="lp-hero-panel lp-hero-stagger-4" aria-label="Verified Chamber Overview">
            <div className="lp-hero-panel-head">
              <Scale size={15} />
              <span>Verified Chamber Practice</span>
            </div>
            <div className="lp-hero-panel-list">
              <div className="lp-hero-panel-row">
                <span className="lp-hero-panel-icon"><Building2 size={16} /></span>
                <div>
                  <div className="lp-hero-panel-label">Chambers</div>
                  <div className="lp-hero-panel-val">{office.chamber}</div>
                </div>
              </div>

              <div className="lp-hero-panel-row">
                <span className="lp-hero-panel-icon"><MapPin size={16} /></span>
                <div>
                  <div className="lp-hero-panel-label">Office Address</div>
                  <div className="lp-hero-panel-val">{office.address}</div>
                </div>
              </div>

              <div className="lp-hero-panel-row">
                <span className="lp-hero-panel-icon"><Phone size={16} /></span>
                <div>
                  <div className="lp-hero-panel-label">Contact Number</div>
                  <a href={`tel:${office.phone}`} className="lp-hero-panel-val">
                    {office.phone}
                  </a>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </section>

      {/* C. About LegalCase */}
      <section id="about" className="lp-section lp-band lp-band-about">
        <div className="lp-container">
          <div className="lp-about-grid">
            <div className="lp-reveal">
              <span className="lp-kicker">About LegalCase</span>
              <h2 className="lp-h2">Built for Organized, Dependable Chamber Operations</h2>
              <p className="lp-lead">
                Designed exclusively for the personal legal practice of {office.name}, LegalCase
                replaces scattered registers with one cohesive system connecting reception, court
                schedules, case documents, and chamber accounts.
              </p>
            </div>

            <div className="lp-about-pillars lp-reveal">
              <div className="lp-pillar-card">
                <span className="lp-pillar-icon"><Briefcase size={18} /></span>
                <div>
                  <div className="lp-pillar-title">Centralized Case &amp; Client Registry</div>
                  <div className="lp-pillar-desc">
                    Keep client profiles, court case entries, next hearing dates, and uploaded documents linked together.
                  </div>
                </div>
              </div>

              <div className="lp-pillar-card">
                <span className="lp-pillar-icon"><Tv size={18} /></span>
                <div>
                  <div className="lp-pillar-title">Real-Time Chamber Reception Sync</div>
                  <div className="lp-pillar-desc">
                    Manage daily client queues with fixed token numbers and clear TV waiting-room announcements.
                  </div>
                </div>
              </div>

              <div className="lp-pillar-card">
                <span className="lp-pillar-icon"><Wallet size={18} /></span>
                <div>
                  <div className="lp-pillar-title">Accurate Fee &amp; Expense Accounting</div>
                  <div className="lp-pillar-desc">
                    Track billing, payments, consultancy fees, and office expenses with verified client ledgers.
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* D. Product Showcase */}
      <section id="showcase" className="lp-section lp-band lp-band-showcase">
        <div className="lp-container">
          <div className="lp-section-head centered lp-reveal">
            <span className="lp-kicker">Product Showcase</span>
            <h2 className="lp-h2">Four Pillars of Practice Management</h2>
            <p className="lp-lead">
              Explore how LegalCase streamlines daily chamber operations from client intake to
              hearing preparation, live waiting queues, and accounting.
            </p>
          </div>

          <div className="lp-showcase-tabs lp-reveal" role="tablist" aria-label="Core Capabilities">
            {SHOWCASE_PILLARS.map((pillar) => {
              const Icon = pillar.icon
              const isActive = pillar.id === activeTab
              return (
                <button
                  key={pillar.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`lp-tab-btn ${isActive ? 'active' : ''}`}
                  onClick={() => setActiveTab(pillar.id)}
                >
                  <Icon size={17} className="lp-tab-icon" />
                  <span>{pillar.label}</span>
                </button>
              )
            })}
          </div>

          <div className="lp-showcase-panel lp-reveal" role="tabpanel">
            <div>
              <div className="lp-showcase-badge">
                <CurrentPillarIcon size={13} />
                <span>{currentPillar.badge}</span>
              </div>
              <h3 className="lp-showcase-title">{currentPillar.title}</h3>
              <p className="lp-showcase-desc">{currentPillar.description}</p>
              <ul className="lp-showcase-points">
                {currentPillar.points.map((pt) => (
                  <li key={pt}>
                    <CheckCircle2 size={16} />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="lp-blueprint-box">
              <div className="lp-blueprint-bar">
                <div className="lp-blueprint-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
                <span className="lp-blueprint-tag">{currentPillar.workflowTag}</span>
              </div>
              <div className="lp-blueprint-steps">
                {currentPillar.steps.map((step, index) => (
                  <div key={step.title} className="lp-blueprint-step">
                    <span className="lp-blueprint-step-num">0{index + 1}</span>
                    <div>
                      <div className="lp-blueprint-step-title">{step.title}</div>
                      <div className="lp-blueprint-step-sub">{step.sub}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* E. Key Capabilities */}
      <section id="features" className="lp-section lp-band lp-band-features">
        <div className="lp-container">
          <div className="lp-section-head centered lp-reveal">
            <span className="lp-kicker">Key Capabilities</span>
            <h2 className="lp-h2">Everything Required for Daily Legal Operations</h2>
            <p className="lp-lead">
              Focused tools engineered for clarity, speed, and dependable record keeping.
            </p>
          </div>

          <div className="lp-marquee-viewport">
            <div className="lp-marquee-track">
              {[...KEY_CAPABILITIES, ...KEY_CAPABILITIES].map((cap, idx) => {
                const Icon = cap.icon
                return (
                  <article
                    key={`${cap.title}-${idx}`}
                    className="lp-feature-card"
                    aria-hidden={idx >= KEY_CAPABILITIES.length}
                  >
                    <div className="lp-feature-icon">
                      <Icon size={18} />
                    </div>
                    <h3 className="lp-feature-title">{cap.title}</h3>
                    <p className="lp-feature-desc">{cap.desc}</p>
                  </article>
                )
              })}
            </div>
          </div>
        </div>
      </section>

      {/* F. Footer (with Chamber Details anchor) */}
      <footer id="chambers" className="lp-band lp-band-footer">
        <div className="lp-footer-inner">
          <div>
            <div className="lp-footer-brand">LegalCase — {office.name}</div>
            <div className="lp-footer-meta">
              {office.chamber} · {office.address} · Tel: {office.phone}
            </div>
          </div>

          <div className="lp-footer-links">
            <a href="#home" className="lp-footer-link">Home</a>
            <a href="#about" className="lp-footer-link">About</a>
            <a href="#features" className="lp-footer-link">Features</a>
            <a href="#chambers" className="lp-footer-link">Chamber Details</a>
            <button type="button" className="lp-footer-link" onClick={handleLoginClick}>
              {user ? 'Dashboard' : 'Advocate Login'}
            </button>
          </div>
        </div>

        <div className="lp-footer-bottom">
          <span>© 2026 LegalCase. All rights reserved.</span>
          <span>Advocate Office Automation &amp; Practice Suite</span>
        </div>
      </footer>
    </div>
  )
}
