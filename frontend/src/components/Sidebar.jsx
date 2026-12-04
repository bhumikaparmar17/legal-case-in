import { useState, useEffect } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import {
  LayoutDashboard, Briefcase, Scale, CreditCard,
  BellRing, Tv, ChevronLeft, ChevronRight,
  BadgeIndianRupee, Users, X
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

  // Auto-close mobile sidebar drawer on navigation
  useEffect(() => {
    setMobileOpen(false)
  }, [path])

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
      active: path === '/dashboard' || path === '/',
    },
    {
      label: 'Client Master',
      shortLabel: 'Clients',
      path: '/clients',
      icon: Scale,
      active: path.startsWith('/clients') || path.startsWith('/client-master') || path.startsWith('/client-info'),
    },
    {
      label: 'Case Master',
      shortLabel: 'Cases',
      path: '/cases',
      icon: Briefcase,
      active: path.startsWith('/cases') || path.startsWith('/case-master'),
    },
    {
      label: 'Hearing Reminders',
      shortLabel: 'Hearings',
      path: '/reminders',
      icon: BellRing,
      active: path.startsWith('/reminder') || path.startsWith('/case-next'),
    },
    {
      label: 'Waiting List',
      shortLabel: 'Queue',
      path: '/waiting-list',
      icon: Users,
      active: path.startsWith('/waiting-list'),
    },
    {
      label: 'Payments & Bills',
      shortLabel: 'Payments',
      path: '/payments',
      icon: CreditCard,
      active: path.startsWith('/payment') || path.startsWith('/client-billing') || path.startsWith('/client-payment'),
    },
    {
      label: 'Consultancy Fees',
      shortLabel: 'Consultancy',
      path: '/consultancy-fees',
      icon: BadgeIndianRupee,
      active: path.startsWith('/consultancy'),
    },
    {
      label: 'Chamber TV Display',
      shortLabel: 'TV Screen',
      path: '/tv-display',
      icon: Tv,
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
                  onClick={() => {
                    navigate(item.path)
                    setMobileOpen(false)
                  }}
                  title={item.label}
                >
                  <Icon size={17} />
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
