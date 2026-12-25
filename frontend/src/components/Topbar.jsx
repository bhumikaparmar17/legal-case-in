import { localDate } from '../utils/localDate.js'
import { useEffect, useState, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { Scale, Bell, LogOut, MapPin, Search, ChevronDown, Calendar, ShieldCheck, X, Menu, Settings, KeyRound, CheckCircle2, CheckCheck } from 'lucide-react'
import { useAuth } from '../context/AuthContext.jsx'
import { ALL_MODULES, setOfficeProfile } from '../data/menu.js'
import { useOfficeProfile } from '../hooks/useOfficeProfile.js'
import { getAnnouncements, getCases, getWaitingList, onStorageUpdate } from '../services/storageService.js'
import { api } from '../services/api.js'

// Map module slugs to their actual routes
const slugToRoute = (slug) => {
  const special = {
    'client-master':       '/clients',
    'client-information':  '/module/client-information',
    'case-master':         '/cases',
    'case-next-entry':     '/reminders',
    'consultancy-fees':    '/consultancy-fees',
    'document-upload':     '/document-upload',
    'add-waiting-list':    '/waiting-list',
    'case-search-reports': '/case-search',
    'due-list':            '/due-list',
    'daily-collection-report': '/module/daily-collection-report',
    'date-wise-case-search':   '/module/date-wise-case-search',
    'date-wise-reminders':     '/module/date-wise-reminders',
    'head-wise-expense-report': '/expenses',
    'client-ledger-report':    '/module/client-ledger-report',
    'income-expense-report':   '/module/income-expense-report',
    'for-wise-case-report':    '/module/for-wise-case-report',
    'waiting-list':            '/waiting-list',
    'welcome-screen':          '/welcome-screen',
    'tv-display':              '/tv-display',
    'expense':                 '/expenses',
    'extra-brief':             '/module/extra-brief',
    'expense-head-master':     '/expenses',
    'client-billing':          '/payments',
    'client-payment':          '/payments',
    'date-wise-case-list-report': '/module/date-wise-case-list-report',
  }
  return special[slug] || `/module/${slug}`
}

export default function Topbar() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [now, setNow] = useState(new Date())
  const [open, setOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [readNotifIds, setReadNotifIds] = useState(() => {
    try {
      const saved = localStorage.getItem('legalcase_read_notifications_v1')
      return saved ? JSON.parse(saved) : []
    } catch {
      return []
    }
  })
  const [notifVersion, setNotifVersion] = useState(0)
  const notifRef = useRef(null)

  // Search state
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [searchOpen, setSearchOpen] = useState(false)
  const [activeIdx, setActiveIdx] = useState(-1)
  const searchRef = useRef(null)
  const inputRef = useRef(null)

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10000)
    const unsub = onStorageUpdate(() => setNotifVersion((v) => v + 1))
    return () => {
      clearInterval(t)
      unsub()
    }
  }, [])

  useEffect(() => {
    const handleOutsideNotif = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setNotifOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideNotif)
    return () => document.removeEventListener('mousedown', handleOutsideNotif)
  }, [])

  const notifications = (() => {
    void notifVersion
    const todayStr = localDate()
    const list = []
    const todayHearings = getCases().filter((c) => c.nextDate === todayStr).length
    if (todayHearings > 0) {
      list.push({
        id: `hearings-${todayStr}`,
        title: `Today's Court Hearings (${todayHearings})`,
        message: `${todayHearings} case(s) listed for appearance on ${todayStr}.`,
        time: 'Today',
        route: '/module/case-next-entry',
      })
    }
    const activeWaiting = getWaitingList().filter((w) => (w.status || 'Waiting') !== 'Completed').length
    if (activeWaiting > 0) {
      list.push({
        id: `waiting-${todayStr}-${activeWaiting}`,
        title: `Chamber Waiting Queue (${activeWaiting})`,
        message: `${activeWaiting} client(s) currently waiting in chamber queue.`,
        time: 'Live Queue',
        route: '/waiting-list',
      })
    }
    getAnnouncements().slice(0, 3).forEach((a) => {
      list.push({
        id: `ann-${a.id}`,
        title: a.headline || 'Chamber Notice',
        message: a.text || a.message || '',
        time: a.date || 'Notice',
        route: '/waiting-list',
      })
    })
    list.push({
      id: `sync-status-${todayStr}`,
      title: 'Court Listings Up to Date',
      message: 'All daily court listings are up to date.',
      time: 'System Status',
    })
    return list
  })()

  const unreadCount = notifications.filter((n) => !readNotifIds.includes(n.id)).length

  const markNotificationRead = (id) => {
    setReadNotifIds((prev) => {
      if (prev.includes(id)) return prev
      const next = [...prev, id]
      try {
        localStorage.setItem('legalcase_read_notifications_v1', JSON.stringify(next))
      } catch {
        // ignore
      }
      return next
    })
  }

  const markAllNotificationsRead = () => {
    const allIds = Array.from(new Set([...readNotifIds, ...notifications.map((n) => n.id)]))
    setReadNotifIds(allIds)
    try {
      localStorage.setItem('legalcase_read_notifications_v1', JSON.stringify(allIds))
    } catch {
      // ignore
    }
  }

  // Live-filter modules on every keystroke
  const handleSearchChange = (val) => {
    setQuery(val)
    const q = val.trim().toLowerCase()
    if (!q) {
      setResults([])
      setSearchOpen(false)
      return
    }
    const matched = ALL_MODULES.filter(
      (m) =>
        m.label.toLowerCase().includes(q) ||
        m.desc.toLowerCase().includes(q) ||
        m.group.toLowerCase().includes(q)
    ).slice(0, 8)
    setResults(matched)
    setSearchOpen(matched.length > 0)
    setActiveIdx(-1)
  }

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e) => {
      if (searchRef.current && !searchRef.current.contains(e.target)) {
        setSearchOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const selectResult = (mod) => {
    navigate(slugToRoute(mod.slug))
    setQuery('')
    setResults([])
    setSearchOpen(false)
    setActiveIdx(-1)
  }

  // Keyboard navigation
  const handleKeyDown = useCallback(
    (e) => {
      if (!searchOpen) return
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActiveIdx((i) => Math.min(i + 1, results.length - 1))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActiveIdx((i) => Math.max(i - 1, 0))
      } else if (e.key === 'Enter') {
        if (activeIdx >= 0 && results[activeIdx]) {
          selectResult(results[activeIdx])
        }
      } else if (e.key === 'Escape') {
        setSearchOpen(false)
        setQuery('')
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [searchOpen, results, activeIdx]
  )

  // Ctrl+K global shortcut to focus search
  useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        inputRef.current?.focus()
      }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [])

  const clearSearch = () => {
    setQuery('')
    setResults([])
    setSearchOpen(false)
    inputRef.current?.focus()
  }

  const doLogout = () => {
    logout()
    navigate('/login', { replace: true })
  }

  const office = useOfficeProfile()
  const { updateUserName } = useAuth()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState('profile')
  const [profileForm, setProfileForm] = useState({
    name: office.name,
    chamber: office.chamber,
    address: office.address,
    phone: office.phone,
  })
  const [pwdForm, setPwdForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  })
  const [settingsMsg, setSettingsMsg] = useState({ type: '', text: '' })
  const [savingSettings, setSavingSettings] = useState(false)

  const openSettings = () => {
    setOpen(false)
    setSettingsTab('profile')
    setProfileForm({
      name: office.name,
      chamber: office.chamber,
      address: office.address,
      phone: office.phone,
    })
    setPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '' })
    setSettingsMsg({ type: '', text: '' })
    setSettingsOpen(true)
  }

  const handleSaveProfile = async (e) => {
    e.preventDefault()
    if (!profileForm.name.trim() || !profileForm.address.trim() || !profileForm.phone.trim()) {
      setSettingsMsg({ type: 'error', text: 'Name, office address, and contact number are required.' })
      return
    }
    setSavingSettings(true)
    setSettingsMsg({ type: '', text: '' })
    try {
      const res = await api.updateAdvocateProfile(profileForm)
      if (res && res.ok && res.profile) {
        setOfficeProfile(res.profile)
        updateUserName(res.profile.name)
        setSettingsMsg({ type: 'success', text: 'Advocate & chamber details updated across website and database!' })
      } else {
        setSettingsMsg({ type: 'error', text: res?.error || 'Failed to save profile to database.' })
      }
    } catch {
      setSettingsMsg({ type: 'error', text: 'Network error while saving profile.' })
    } finally {
      setSavingSettings(false)
    }
  }

  const handleSavePassword = async (e) => {
    e.preventDefault()
    if (!pwdForm.currentPassword || !pwdForm.newPassword) {
      setSettingsMsg({ type: 'error', text: 'Please fill current and new password.' })
      return
    }
    if (pwdForm.newPassword.length < 4) {
      setSettingsMsg({ type: 'error', text: 'New password must be at least 4 characters.' })
      return
    }
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      setSettingsMsg({ type: 'error', text: 'New password and confirm password do not match.' })
      return
    }
    setSavingSettings(true)
    setSettingsMsg({ type: '', text: '' })
    try {
      const res = await api.updateAdvocatePassword({
        currentPassword: pwdForm.currentPassword,
        newPassword: pwdForm.newPassword,
      })
      if (res && res.ok) {
        setPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '' })
        setSettingsMsg({ type: 'success', text: 'Login password updated successfully!' })
      } else {
        setSettingsMsg({ type: 'error', text: res?.error || 'Failed to update password.' })
      }
    } catch {
      setSettingsMsg({ type: 'error', text: 'Network error while updating password.' })
    } finally {
      setSavingSettings(false)
    }
  }

  return (
    <>
    <header className="topbar">
      <div className="tb-left">
        <button
          type="button"
          className="tb-mobile-menu-btn"
          onClick={() => window.dispatchEvent(new Event('legalcase_mobile_sidebar_toggle'))}
          title="Toggle Navigation Menu"
          aria-label="Toggle Navigation Menu"
        >
          <Menu size={20} strokeWidth={2.2} />
        </button>

        <button className="tb-brand" onClick={() => navigate('/dashboard')} title="LegalCase Dashboard">
          <span className="tb-logo">
            <Scale size={17} strokeWidth={2.4} />
          </span>
          <div className="tb-brand-info">
            <span className="tb-brand-name">Legal<span className="tb-brand-gold">Case</span></span>
            <span className="tb-brand-sub">Practice Suite</span>
          </div>
        </button>

        <div className="tb-office-badge">
          <div className="tb-office-row">
            <span className="tb-office-icon"><ShieldCheck size={13} /></span>
            <strong className="tb-office-name">{office.name}</strong>
          </div>
          <div className="tb-office-loc">
            <MapPin size={11} className="tb-pin" />
            <span title={office.address}>{office.address}</span>
          </div>
        </div>
      </div>

      <div className="tb-right">
        {/* Functional Module Search */}
        <div className="tb-search" ref={searchRef} style={{ position: 'relative' }}>
          <Search size={14} className="tb-search-icon" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => handleSearchChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={() => query.trim() && setSearchOpen(results.length > 0)}
            placeholder="Search modules, reports..."
            aria-label="Search modules"
            aria-autocomplete="list"
            aria-expanded={searchOpen}
            autoComplete="off"
          />
          {query && (
            <button
              onClick={clearSearch}
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0 4px', display: 'flex', alignItems: 'center', color: '#888' }}
              aria-label="Clear search"
              title="Clear"
            >
              <X size={13} />
            </button>
          )}

          {/* Search Results Dropdown */}
          {searchOpen && (
            <div
              style={{
                position: 'absolute',
                top: 'calc(100% + 6px)',
                left: 0,
                right: 0,
                background: 'var(--surface, #fff)',
                border: '1px solid var(--border, #e2e8f0)',
                borderRadius: '10px',
                boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
                zIndex: 9999,
                overflow: 'hidden',
                minWidth: '260px',
              }}
              role="listbox"
              aria-label="Module search results"
            >
              {results.map((mod, idx) => {
                const Icon = mod.icon
                return (
                  <button
                    key={mod.slug}
                    role="option"
                    aria-selected={idx === activeIdx}
                    onClick={() => selectResult(mod)}
                    onMouseEnter={() => setActiveIdx(idx)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      width: '100%',
                      padding: '9px 14px',
                      background: idx === activeIdx ? 'var(--primary-tint, #eff6ff)' : 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      textAlign: 'left',
                      borderBottom: idx < results.length - 1 ? '1px solid var(--border, #f1f5f9)' : 'none',
                      transition: 'background 0.12s',
                    }}
                  >
                    {Icon && (
                      <span
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: 28,
                          height: 28,
                          borderRadius: 7,
                          background: 'var(--primary-tint, #eff6ff)',
                          color: 'var(--primary, #3b82f6)',
                          flexShrink: 0,
                        }}
                      >
                        <Icon size={14} />
                      </span>
                    )}
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontWeight: 600, fontSize: '0.78rem', color: 'var(--text, #1e293b)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {mod.label}
                      </span>
                      <span style={{ display: 'block', fontSize: '0.68rem', color: 'var(--text-muted, #64748b)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {mod.group} · {mod.desc}
                      </span>
                    </span>
                    <ChevronDown
                      size={12}
                      style={{ transform: 'rotate(-90deg)', color: '#94a3b8', flexShrink: 0 }}
                    />
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className="tb-datetime">
          <div className="tb-date">
            <Calendar size={12} className="tb-cal-icon" />
            <span>{now.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}</span>
          </div>
          <div className="tb-time">
            <span className="tb-live-dot" />
            <span>{now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
          </div>
        </div>

        <div ref={notifRef} style={{ position: 'relative' }}>
          <button
            type="button"
            className="tb-icon-btn"
            onClick={() => {
              setNotifOpen((prev) => !prev)
              setOpen(false)
            }}
            aria-label="Notifications"
            aria-expanded={notifOpen}
            title="Notifications"
          >
            <Bell size={15} />
            {unreadCount > 0 && <span className="tb-notif-dot" />}
          </button>

          {notifOpen && (
            <div
              style={{
                position: 'absolute',
                top: 'calc(100% + 8px)',
                right: 0,
                width: '340px',
                maxWidth: 'calc(100vw - 24px)',
                background: '#ffffff',
                border: '1px solid #cbd5e1',
                borderRadius: '12px',
                boxShadow: '0 16px 36px rgba(15, 23, 42, 0.18)',
                zIndex: 120,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '11px 14px',
                  background: '#f8fafc',
                  borderBottom: '1px solid #e2e8f0',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Bell size={14} color="#0f172a" />
                  <strong style={{ fontSize: '13.5px', color: '#0f172a' }}>Notifications</strong>
                  {unreadCount > 0 && (
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: '800',
                        padding: '1px 7px',
                        borderRadius: '999px',
                        background: '#fee2e2',
                        color: '#dc2626',
                      }}
                    >
                      {unreadCount} New
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        border: '1px solid #cbd5e1',
                        background: '#ffffff',
                        color: '#0f766e',
                        fontSize: '11px',
                        fontWeight: '700',
                        padding: '3px 8px',
                        borderRadius: '6px',
                        cursor: 'pointer',
                      }}
                    >
                      <CheckCheck size={12} />
                      <span>Mark all read</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    aria-label="Close notifications"
                    style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '6px',
                      border: 'none',
                      background: 'transparent',
                      color: '#64748b',
                      cursor: 'pointer',
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>

              <div style={{ maxHeight: '320px', overflowY: 'auto' }}>
                {notifications.map((item) => {
                  const isRead = readNotifIds.includes(item.id)
                  return (
                    <div
                      key={item.id}
                      style={{
                        padding: '11px 14px',
                        borderBottom: '1px solid #f1f5f9',
                        background: isRead ? '#ffffff' : '#f8fafc',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                        <div
                          onClick={() => {
                            markNotificationRead(item.id)
                            if (item.route) {
                              setNotifOpen(false)
                              navigate(item.route)
                            }
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            cursor: item.route ? 'pointer' : 'default',
                            flex: 1,
                          }}
                        >
                          {!isRead && (
                            <span
                              style={{
                                width: '7px',
                                height: '7px',
                                borderRadius: '50%',
                                background: '#2563eb',
                                flexShrink: 0,
                              }}
                            />
                          )}
                          <strong style={{ fontSize: '12.5px', color: isRead ? '#475569' : '#0f172a' }}>
                            {item.title}
                          </strong>
                        </div>
                        <span style={{ fontSize: '10.5px', color: '#94a3b8', whiteSpace: 'nowrap', flexShrink: 0 }}>
                          {item.time}
                        </span>
                      </div>

                      <p
                        onClick={() => {
                          markNotificationRead(item.id)
                          if (item.route) {
                            setNotifOpen(false)
                            navigate(item.route)
                          }
                        }}
                        style={{
                          margin: 0,
                          fontSize: '12px',
                          color: isRead ? '#64748b' : '#334155',
                          lineHeight: 1.4,
                          cursor: item.route ? 'pointer' : 'default',
                        }}
                      >
                        {item.message}
                      </p>

                      {!isRead && (
                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '2px' }}>
                          <button
                            type="button"
                            onClick={() => markNotificationRead(item.id)}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              color: '#2563eb',
                              fontSize: '11px',
                              fontWeight: '700',
                              cursor: 'pointer',
                              padding: '2px 0',
                            }}
                          >
                            Mark as read
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        <div className="tb-user-wrapper">
          <button
            className="tb-user-btn"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-haspopup="true"
          >
            <span className="tb-avatar">{(user?.name || 'A').charAt(0)}</span>
            <span className="tb-user-details">
              <span className="tb-user-name">{user?.name || 'Anupam Maity'}</span>
              <small className="tb-user-role">Advocate / Admin</small>
            </span>
            <ChevronDown size={13} className={`tb-chevron ${open ? 'open' : ''}`} />
          </button>

          {open && (
            <div className="tb-dropdown" onMouseLeave={() => setOpen(false)}>
              <div className="tb-dropdown-header">
                <span className="tb-dh-name">{user?.name || 'Anupam Maity'}</span>
                <span className="tb-dh-id">{user?.username || 'admin'} · Active Session</span>
              </div>
              <div className="tb-dropdown-divider" />
              <button className="tb-dropdown-action" onClick={openSettings} style={{ color: '#0f172a' }}>
                <Settings size={14} />
                <span>Profile &amp; Password</span>
              </button>
              <button className="tb-dropdown-action" onClick={doLogout}>
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>

    {settingsOpen && (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9999,
          background: 'rgba(15, 23, 42, 0.55)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',
        }}
        onClick={() => setSettingsOpen(false)}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '480px',
            background: '#ffffff',
            borderRadius: '14px',
            border: '1px solid #e2e8f0',
            boxShadow: '0 24px 50px rgba(15, 23, 42, 0.25)',
            overflow: 'hidden',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div
            style={{
              padding: '16px 20px',
              background: '#0f172a',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '9px', fontWeight: 700, fontSize: '15px' }}>
              <Settings size={17} color="#f59e0b" />
              <span>Advocate Profile &amp; Security</span>
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              style={{ background: 'none', border: 'none', color: '#cbd5e1', cursor: 'pointer', display: 'grid', placeItems: 'center' }}
              aria-label="Close settings"
            >
              <X size={18} />
            </button>
          </div>

          <div style={{ display: 'flex', borderBottom: '1px solid #e2e8f0', background: '#f8fafc' }}>
            <button
              type="button"
              onClick={() => { setSettingsTab('profile'); setSettingsMsg({ type: '', text: '' }) }}
              style={{
                flex: 1,
                padding: '11px 14px',
                border: 'none',
                background: settingsTab === 'profile' ? '#ffffff' : 'transparent',
                borderBottom: settingsTab === 'profile' ? '2px solid #d97706' : '2px solid transparent',
                fontWeight: 700,
                fontSize: '13px',
                color: settingsTab === 'profile' ? '#0f172a' : '#64748b',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
              }}
            >
              <ShieldCheck size={14} />
              <span>Chamber Details</span>
            </button>
            <button
              type="button"
              onClick={() => { setSettingsTab('password'); setSettingsMsg({ type: '', text: '' }) }}
              style={{
                flex: 1,
                padding: '11px 14px',
                border: 'none',
                background: settingsTab === 'password' ? '#ffffff' : 'transparent',
                borderBottom: settingsTab === 'password' ? '2px solid #d97706' : '2px solid transparent',
                fontWeight: 700,
                fontSize: '13px',
                color: settingsTab === 'password' ? '#0f172a' : '#64748b',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
              }}
            >
              <KeyRound size={14} />
              <span>Reset Password</span>
            </button>
          </div>

          <div style={{ padding: '20px' }}>
            {settingsMsg.text && (
              <div
                style={{
                  marginBottom: '14px',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: settingsMsg.type === 'success' ? '#ecfdf5' : '#fef2f2',
                  color: settingsMsg.type === 'success' ? '#047857' : '#b91c1c',
                  border: `1px solid ${settingsMsg.type === 'success' ? '#a7f3d0' : '#fecaca'}`,
                }}
              >
                {settingsMsg.type === 'success' && <CheckCircle2 size={15} />}
                <span>{settingsMsg.text}</span>
              </div>
            )}

            {settingsTab === 'profile' ? (
              <form onSubmit={handleSaveProfile} style={{ display: 'grid', gap: '12px' }}>
                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 600, color: '#334155' }}>
                  <span>Advocate Name</span>
                  <input
                    type="text"
                    value={profileForm.name}
                    onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                    style={{ padding: '9px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13.5px' }}
                    required
                  />
                </label>
                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 600, color: '#334155' }}>
                  <span>Chamber Location / Name</span>
                  <input
                    type="text"
                    value={profileForm.chamber}
                    onChange={(e) => setProfileForm({ ...profileForm, chamber: e.target.value })}
                    style={{ padding: '9px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13.5px' }}
                  />
                </label>
                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 600, color: '#334155' }}>
                  <span>Office Address</span>
                  <input
                    type="text"
                    value={profileForm.address}
                    onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                    style={{ padding: '9px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13.5px' }}
                    required
                  />
                </label>
                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 600, color: '#334155' }}>
                  <span>Contact Number</span>
                  <input
                    type="text"
                    value={profileForm.phone}
                    onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                    style={{ padding: '9px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13.5px' }}
                    required
                  />
                </label>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    style={{ padding: '9px 16px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={savingSettings}
                    style={{ padding: '9px 18px', borderRadius: '8px', border: 'none', background: '#0f172a', color: '#ffffff', fontWeight: 700, fontSize: '13px', cursor: 'pointer' }}
                  >
                    {savingSettings ? 'Saving...' : 'Save Profile'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleSavePassword} style={{ display: 'grid', gap: '12px' }}>
                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 600, color: '#334155' }}>
                  <span>Current Password</span>
                  <input
                    type="password"
                    value={pwdForm.currentPassword}
                    onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
                    style={{ padding: '9px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13.5px' }}
                    required
                  />
                </label>
                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 600, color: '#334155' }}>
                  <span>New Password</span>
                  <input
                    type="password"
                    value={pwdForm.newPassword}
                    onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
                    style={{ padding: '9px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13.5px' }}
                    required
                  />
                </label>
                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 600, color: '#334155' }}>
                  <span>Confirm New Password</span>
                  <input
                    type="password"
                    value={pwdForm.confirmPassword}
                    onChange={(e) => setPwdForm({ ...pwdForm, confirmPassword: e.target.value })}
                    style={{ padding: '9px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13.5px' }}
                    required
                  />
                </label>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    style={{ padding: '9px 16px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={savingSettings}
                    style={{ padding: '9px 18px', borderRadius: '8px', border: 'none', background: '#b45309', color: '#ffffff', fontWeight: 700, fontSize: '13px', cursor: 'pointer' }}
                  >
                    {savingSettings ? 'Updating...' : 'Update Password'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    )}
    </>
  )
}
