import { localDate } from '../utils/localDate.js'
import { useState, useEffect, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ChartPie, ArrowLeft, ChevronRight, ChevronLeft, Calendar, Printer, Download,
  RotateCcw, Search, AlertCircle, TrendingUp, TrendingDown, IndianRupee
} from 'lucide-react'
import { OFFICE } from '../data/menu.js'
import PrintAdvocateHeader from '../components/PrintAdvocateHeader.jsx'
import {
  getPayments, getExpenses, getConsultancyFees, onStorageUpdate, excludeConsultancyPayments
} from '../services/storageService.js'
import { api } from '../services/api.js'
import './management.css'

export default function IncomeExpenseReport() {
  const navigate = useNavigate()
  const [payments, setPayments] = useState(() => getPayments())
  const [expenses, setExpenses] = useState(() => getExpenses())
  const [consultancy, setConsultancy] = useState(() => getConsultancyFees())

  // Date filters
  // Opens on the current month: 1st of the month up to today
  const monthStart = `${localDate().slice(0, 8)}01`
  const [fromDate, setFromDate] = useState(monthStart)
  const [toDate, setToDate] = useState(() => localDate())
  const [appliedFrom, setAppliedFrom] = useState(monthStart)
  const [appliedTo, setAppliedTo] = useState(() => localDate())
  const [dateError, setDateError] = useState('')
  const [showPreviousBalance, setShowPreviousBalance] = useState(true)

  // Unified Single-Date & Range Calendar Popover State
  const [showCalendar, setShowCalendar] = useState(false)
  const [calendarMode, setCalendarMode] = useState('range') // 'single' | 'range'
  const [rangePickStep, setRangePickStep] = useState(0) // 0: start, 1: end
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date()
    return { year: d.getFullYear(), month: d.getMonth() }
  })
  const calWrapRef = useRef(null)

  useEffect(() => {
    if (!showCalendar) return
    const onOutside = (e) => {
      if (calWrapRef.current && !calWrapRef.current.contains(e.target)) {
        setShowCalendar(false)
        setRangePickStep(0)
      }
    }
    document.addEventListener('mousedown', onOutside)
    return () => document.removeEventListener('mousedown', onOutside)
  }, [showCalendar])

  useEffect(() => {
    Promise.all([
      api.getPayments().catch(() => null),
      api.getExpenses().catch(() => null),
      api.getConsultancyFees().catch(() => null),
    ]).then(([pData, eData, cData]) => {
      if (Array.isArray(pData)) setPayments(pData)
      if (Array.isArray(eData)) setExpenses(eData)
      if (Array.isArray(cData)) setConsultancy(cData)
    }).catch(() => {})

    return onStorageUpdate(() => {
      setPayments(getPayments())
      setExpenses(getExpenses())
      setConsultancy(getConsultancyFees())
    })
  }, [])

  // Consolidate Income Entries: Payments Received + Consultancy Fees
  const allIncomeEntries = useMemo(() => {
    const list = []

    // 1. Fee Payments from court cases
    excludeConsultancyPayments(payments, consultancy).forEach((p) => {
      let displayName = p.clientName || 'CLIENT'
      if (p.caseId && !displayName.includes(p.caseId)) {
        displayName = `${displayName} (${p.caseId})`
      }
      if (p.remarks && !displayName.includes(p.remarks)) {
        displayName = `${displayName} - ${p.remarks}`
      }
      list.push({
        id: `pay-${p.id}`,
        date: p.paymentDate || p.date || '',
        clientName: displayName.toUpperCase(),
        amount: Number(p.amount || p.paidAmount || 0) || 0,
        source: 'Litigation Payment',
      })
    })

    // 2. Chamber Consultancy Fees
    consultancy.forEach((c) => {
      const displayName = c.clientName ? `${c.clientName} (CONSULTANCY)` : 'CONSULTANCY'
      list.push({
        id: `con-${c.id}`,
        date: c.date || c.consultationDate || '',
        clientName: displayName.toUpperCase(),
        amount: Number(c.amount || 0) || 0,
        source: 'Chamber Consultancy',
      })
    })

    return list.sort((a, b) => (b.date || '').localeCompare(a.date || ''))
  }, [payments, consultancy])

  // Consolidate Expense Entries
  const allExpenseEntries = useMemo(() => {
    return expenses.map((e) => ({
      id: `exp-${e.id}`,
      date: e.expenseDate || e.date || '',
      paidTo: (e.paidTo || e.headName || e.head || e.category || 'EXPENSE').toUpperCase(),
      amount: Number(e.amount || 0) || 0,
      remarks: e.remarks || e.details || '',
    })).sort((a, b) => (b.date || '').localeCompare(a.date || ''))
  }, [expenses])

  const normalizeDateStr = (raw) => {
    const s = String(raw || '').trim().split(' ')[0].split('T')[0]
    const dmy = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/)
    if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`
    return s
  }

  // Apply Date Range Filter
  const filteredIncome = useMemo(() => {
    return allIncomeEntries.filter((item) => {
      const d = normalizeDateStr(item.date)
      if (appliedFrom && (!d || d < appliedFrom)) return false
      if (appliedTo && (!d || d > appliedTo)) return false
      return true
    })
  }, [allIncomeEntries, appliedFrom, appliedTo])

  const filteredExpenses = useMemo(() => {
    return allExpenseEntries.filter((item) => {
      const d = normalizeDateStr(item.date)
      if (appliedFrom && (!d || d < appliedFrom)) return false
      if (appliedTo && (!d || d > appliedTo)) return false
      return true
    })
  }, [allExpenseEntries, appliedFrom, appliedTo])

  const previousBalance = useMemo(() => {
    if (!appliedFrom) return 0
    const prevInc = allIncomeEntries
      .filter((item) => {
        const d = normalizeDateStr(item.date)
        return d && d < appliedFrom
      })
      .reduce((acc, item) => acc + item.amount, 0)
    const prevExp = allExpenseEntries
      .filter((item) => {
        const d = normalizeDateStr(item.date)
        return d && d < appliedFrom
      })
      .reduce((acc, item) => acc + item.amount, 0)
    return prevInc - prevExp
  }, [allIncomeEntries, allExpenseEntries, appliedFrom])

  const openingBalance = showPreviousBalance ? previousBalance : 0
  const totalIncome = filteredIncome.reduce((acc, item) => acc + item.amount, 0)
  const grandTotal = openingBalance + totalIncome
  const totalExpense = filteredExpenses.reduce((acc, item) => acc + item.amount, 0)
  const closingBalance = grandTotal - totalExpense

  const handleApplyFilter = (e) => {
    if (e) e.preventDefault()
    if (fromDate && toDate && fromDate > toDate) {
      setDateError('From Date cannot be later than To Date.')
      return
    }
    setDateError('')
    setAppliedFrom(fromDate)
    setAppliedTo(toDate)
  }

  const handleClear = () => {
    setFromDate('')
    setToDate('')
    setAppliedFrom('')
    setAppliedTo('')
    setDateError('')
    setRangePickStep(0)
    setShowCalendar(false)
  }

  const formatShortDate = (iso) => {
    if (!iso) return ''
    const parts = String(iso).split('-')
    if (parts.length !== 3) return iso
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    const mIdx = Number(parts[1]) - 1
    return `${parts[2]} ${months[mIdx] || parts[1]} ${parts[0]}`
  }

  const handleSelectToday = () => {
    const todayIso = localDate()
    const now = new Date()
    setCalendarMode('single')
    setFromDate(todayIso)
    setToDate(todayIso)
    setAppliedFrom(todayIso)
    setAppliedTo(todayIso)
    setDateError('')
    setRangePickStep(0)
    setCalMonth({ year: now.getFullYear(), month: now.getMonth() })
    setShowCalendar(false)
  }

  const handleCalendarDayClick = (iso) => {
    setDateError('')
    if (calendarMode === 'single') {
      setFromDate(iso)
      setToDate(iso)
      setAppliedFrom(iso)
      setAppliedTo(iso)
      setRangePickStep(0)
      setShowCalendar(false)
      return
    }
    // Range (Bunch) mode
    if (rangePickStep === 0) {
      setFromDate(iso)
      setToDate(iso)
      setRangePickStep(1)
    } else {
      const start = iso < fromDate ? iso : fromDate
      const end = iso < fromDate ? fromDate : iso
      setFromDate(start)
      setToDate(end)
      setAppliedFrom(start)
      setAppliedTo(end)
      setRangePickStep(0)
      setShowCalendar(false)
    }
  }

  const calMonthLabel = useMemo(() => {
    const d = new Date(calMonth.year, calMonth.month, 1)
    return d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
  }, [calMonth])

  const calDays = useMemo(() => {
    const firstDay = new Date(calMonth.year, calMonth.month, 1).getDay()
    const daysInMonth = new Date(calMonth.year, calMonth.month + 1, 0).getDate()
    const cells = []
    for (let i = 0; i < firstDay; i++) cells.push(null)
    for (let day = 1; day <= daysInMonth; day++) {
      const mm = String(calMonth.month + 1).padStart(2, '0')
      const dd = String(day).padStart(2, '0')
      cells.push({ day, iso: `${calMonth.year}-${mm}-${dd}` })
    }
    return cells
  }, [calMonth])

  const handlePrint = () => {
    window.print()
  }

  const handleExportCSV = () => {
    const effFrom = fromDate
    const effTo = toDate
    if (effFrom && effTo && effFrom > effTo) {
      setDateError('From Date cannot be later than To Date.')
      return
    }
    if (effFrom !== appliedFrom || effTo !== appliedTo) {
      setDateError('')
      setAppliedFrom(effFrom)
      setAppliedTo(effTo)
    }

    const expIncomeList = allIncomeEntries.filter((item) => {
      const d = normalizeDateStr(item.date)
      if (effFrom && (!d || d < effFrom)) return false
      if (effTo && (!d || d > effTo)) return false
      return true
    })
    const expExpenseList = allExpenseEntries.filter((item) => {
      const d = normalizeDateStr(item.date)
      if (effFrom && (!d || d < effFrom)) return false
      if (effTo && (!d || d > effTo)) return false
      return true
    })

    const expPrevBalance = effFrom
      ? allIncomeEntries
          .filter((item) => {
            const d = normalizeDateStr(item.date)
            return d && d < effFrom
          })
          .reduce((acc, item) => acc + item.amount, 0) -
        allExpenseEntries
          .filter((item) => {
            const d = normalizeDateStr(item.date)
            return d && d < effFrom
          })
          .reduce((acc, item) => acc + item.amount, 0)
      : 0

    const expOpeningBalance = showPreviousBalance ? expPrevBalance : 0
    const expTotalIncome = expIncomeList.reduce((acc, item) => acc + item.amount, 0)
    const expGrandTotal = expOpeningBalance + expTotalIncome
    const expTotalExpense = expExpenseList.reduce((acc, item) => acc + item.amount, 0)
    const expClosingBalance = expGrandTotal - expTotalExpense

    const rows = [
      ['INCOME & EXPENSE STATEMENT', `From: ${effFrom || 'All'}`, `Closing Date (To): ${effTo || 'All'}`],
      [],
      ['INCOME', '', '', 'EXPENSES', '', ''],
      ['Date', 'Client Name', 'Amount', 'Date', 'Paid To', 'Amount']
    ]

    const maxLen = Math.max(expIncomeList.length, expExpenseList.length)
    for (let i = 0; i < maxLen; i++) {
      const inc = expIncomeList[i] || {}
      const exp = expExpenseList[i] || {}
      rows.push([
        inc.date || '',
        `"${String(inc.clientName || '').replace(/"/g, '""')}"`,
        inc.amount !== undefined && inc.amount !== '' ? inc.amount : '',
        exp.date || '',
        `"${String(exp.paidTo || '').replace(/"/g, '""')}"`,
        exp.amount !== undefined && exp.amount !== '' ? exp.amount : ''
      ])
    }

    rows.push([])
    rows.push(['', "Today's Earning (Total Income)", expTotalIncome, '', 'Total Expense', expTotalExpense])
    rows.push([
      '',
      showPreviousBalance ? 'Opening Balance' : 'Opening Balance (Excluded)',
      expOpeningBalance,
      '',
      'Closing Balance',
      expClosingBalance,
    ])
    rows.push(['', 'Grand Total', expGrandTotal, '', 'Grand Total', expGrandTotal])

    const csvText = rows.map((r) => r.join(',')).join('\n')
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.setAttribute('href', url)
    link.setAttribute('download', `Income_Expense_Statement_${effFrom || 'Start'}_to_${effTo || 'End'}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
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
            <b className="crumbs-active">Income &amp; Expense Statement</b>
          </div>

          <div className="mgmt-header">
            <div className="mgmt-header-left">
              <span className="mgmt-icon-badge" style={{ background: '#ede9fe', color: '#7c3aed', border: '1px solid #ddd6fe' }}>
                <ChartPie size={20} strokeWidth={2.2} />
              </span>
              <div>
                <div className="mgmt-tag-row">
                  <span className="tag-violet">Practice Financial Balance</span>
                  <span className="tag-muted">Income &amp; Expense Report</span>
                </div>
                <h1 className="mgmt-title">Income &amp; Expense Statement</h1>
                <p className="mgmt-desc">Side-by-side statement of chambers collections vs operating disbursements and net profit</p>
              </div>
            </div>
            <div className="mgmt-header-actions">
              <button className="btn-secondary" onClick={handleExportCSV}>
                <Download size={14} />
                <span>Export CSV</span>
              </button>
              <button className="btn-secondary" onClick={handlePrint}>
                <Printer size={14} />
                <span>Print Statement</span>
              </button>
            </div>
          </div>

          {/* ========================================================================= */}
          {/* UNIFIED SINGLE-DATE & RANGE CALENDAR FILTER BAR                            */}
          {/* ========================================================================= */}
          <div
            className="panel no-print"
            style={{
              background: '#f8fafc',
              border: '1.5px solid #0f172a',
              borderRadius: '6px',
              padding: '12px 18px',
              marginBottom: '16px',
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
              <label style={{ fontSize: '13px', fontStyle: 'italic', fontWeight: '700', color: '#0f172a', whiteSpace: 'nowrap' }}>
                Select Date / Range:
              </label>

              {/* Single Unified Calendar Trigger + Popover */}
              <div ref={calWrapRef} style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => setShowCalendar((prev) => !prev)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '9px',
                    padding: '6px 14px',
                    background: '#ffffff',
                    border: '1.5px solid #0f172a',
                    borderRadius: '5px',
                    fontSize: '13px',
                    fontWeight: '700',
                    color: '#0f172a',
                    cursor: 'pointer',
                    minWidth: '220px',
                    justifyContent: 'space-between',
                    boxShadow: showCalendar ? '0 0 0 2px rgba(37, 99, 235, 0.2)' : 'none',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    <Calendar size={15} color="#2563eb" />
                    {fromDate && toDate
                      ? fromDate === toDate
                        ? formatShortDate(fromDate)
                        : `${formatShortDate(fromDate)}  —  ${formatShortDate(toDate)}`
                      : fromDate
                        ? `From ${formatShortDate(fromDate)}`
                        : toDate
                          ? `Until ${formatShortDate(toDate)}`
                          : 'All Dates'}
                  </span>
                  <span style={{ fontSize: '10.5px', fontWeight: '700', color: '#2563eb', background: '#eff6ff', padding: '1px 6px', borderRadius: '4px' }}>
                    {fromDate && fromDate === toDate ? 'Single' : (fromDate || toDate) ? 'Range' : 'All'}
                  </span>
                </button>

                {showCalendar && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 'calc(100% + 6px)',
                      left: 0,
                      zIndex: 1200,
                      width: '300px',
                      background: '#ffffff',
                      border: '1.5px solid #0f172a',
                      borderRadius: '8px',
                      padding: '12px',
                      boxShadow: '0 14px 32px rgba(15, 23, 42, 0.22)',
                    }}
                  >
                    {/* Mode Switcher: Single Date vs Date Range */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px', background: '#f1f5f9', padding: '3px', borderRadius: '6px', marginBottom: '10px' }}>
                      <button
                        type="button"
                        onClick={() => { setCalendarMode('single'); setRangePickStep(0) }}
                        style={{
                          padding: '5px 8px',
                          borderRadius: '4px',
                          border: 'none',
                          fontSize: '11.5px',
                          fontWeight: '700',
                          cursor: 'pointer',
                          background: calendarMode === 'single' ? '#0f172a' : 'transparent',
                          color: calendarMode === 'single' ? '#ffffff' : '#475569',
                        }}
                      >
                        Single Date
                      </button>
                      <button
                        type="button"
                        onClick={() => { setCalendarMode('range'); setRangePickStep(0) }}
                        style={{
                          padding: '5px 8px',
                          borderRadius: '4px',
                          border: 'none',
                          fontSize: '11.5px',
                          fontWeight: '700',
                          cursor: 'pointer',
                          background: calendarMode === 'range' ? '#0f172a' : 'transparent',
                          color: calendarMode === 'range' ? '#ffffff' : '#475569',
                        }}
                      >
                        Date Range
                      </button>
                    </div>

                    <div style={{ fontSize: '11px', color: '#475569', fontWeight: '600', textAlign: 'center', marginBottom: '8px' }}>
                      {calendarMode === 'single'
                        ? 'Click any date to view that day'
                        : rangePickStep === 0
                          ? 'Click start date of range'
                          : `Start: ${formatShortDate(fromDate)} — now click end date`}
                    </div>

                    {/* Month Header */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <button
                        type="button"
                        onClick={() => setCalMonth((m) => m.month === 0 ? { year: m.year - 1, month: 11 } : { year: m.year, month: m.month - 1 })}
                        style={{ border: '1px solid #cbd5e1', background: '#f8fafc', borderRadius: '4px', padding: '4px 6px', cursor: 'pointer', display: 'grid', placeItems: 'center' }}
                      >
                        <ChevronLeft size={14} />
                      </button>
                      <span style={{ fontSize: '13px', fontWeight: '800', color: '#0f172a' }}>{calMonthLabel}</span>
                      <button
                        type="button"
                        onClick={() => setCalMonth((m) => m.month === 11 ? { year: m.year + 1, month: 0 } : { year: m.year, month: m.month + 1 })}
                        style={{ border: '1px solid #cbd5e1', background: '#f8fafc', borderRadius: '4px', padding: '4px 6px', cursor: 'pointer', display: 'grid', placeItems: 'center' }}
                      >
                        <ChevronRight size={14} />
                      </button>
                    </div>

                    {/* Weekday Headers */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '2px', textAlign: 'center', marginBottom: '4px' }}>
                      {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((wd) => (
                        <span key={wd} style={{ fontSize: '10.5px', fontWeight: '800', color: '#64748b', padding: '2px 0' }}>{wd}</span>
                      ))}
                    </div>

                    {/* Days Grid */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '2px' }}>
                      {calDays.map((cell, cIdx) => {
                        if (!cell) return <div key={`empty-${cIdx}`} />
                        const isStart = fromDate && cell.iso === fromDate
                        const isEnd = toDate && cell.iso === toDate
                        const isSelected = isStart || isEnd
                        const inRange = fromDate && toDate && cell.iso > fromDate && cell.iso < toDate
                        return (
                          <button
                            key={cell.iso}
                            type="button"
                            onClick={() => handleCalendarDayClick(cell.iso)}
                            style={{
                              height: '30px',
                              border: 'none',
                              borderRadius: isSelected ? '6px' : inRange ? '2px' : '5px',
                              fontSize: '12px',
                              fontWeight: isSelected ? '800' : '600',
                              cursor: 'pointer',
                              background: isSelected ? '#2563eb' : inRange ? '#dbeafe' : 'transparent',
                              color: isSelected ? '#ffffff' : inRange ? '#1e40af' : '#0f172a',
                            }}
                          >
                            {cell.day}
                          </button>
                        )
                      })}
                    </div>

                    {/* Footer Actions inside Popover */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px', paddingTop: '8px', borderTop: '1px solid #e2e8f0', gap: '6px' }}>
                      <button
                        type="button"
                        onClick={handleSelectToday}
                        style={{ padding: '4px 10px', borderRadius: '4px', border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: '11.5px', fontWeight: '700', color: '#0f172a', cursor: 'pointer' }}
                      >
                        Today
                      </button>
                      {calendarMode === 'range' && rangePickStep === 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setAppliedFrom(fromDate)
                            setAppliedTo(fromDate)
                            setRangePickStep(0)
                            setShowCalendar(false)
                          }}
                          style={{ padding: '4px 10px', borderRadius: '4px', border: 'none', background: '#2563eb', fontSize: '11.5px', fontWeight: '700', color: '#ffffff', cursor: 'pointer' }}
                        >
                          Apply Single Date
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleClear}
                        style={{ padding: '4px 10px', borderRadius: '4px', border: '1px solid #cbd5e1', background: '#ffffff', fontSize: '11.5px', fontWeight: '600', color: '#475569', cursor: 'pointer' }}
                      >
                        All Dates
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Quick Today Button */}
              <button
                type="button"
                onClick={handleSelectToday}
                style={{
                  padding: '6px 12px',
                  background: '#ffffff',
                  border: '1.5px solid #0f172a',
                  borderRadius: '4px',
                  fontWeight: '700',
                  fontSize: '12px',
                  cursor: 'pointer',
                  boxShadow: '1px 1px 0px #0f172a',
                }}
              >
                Today
              </button>

              {/* Show All Button */}
              <button
                type="button"
                onClick={handleClear}
                style={{
                  padding: '6px 12px',
                  background: '#f1f5f9',
                  border: '1px solid #cbd5e1',
                  borderRadius: '4px',
                  fontSize: '12px',
                  fontWeight: '600',
                  color: '#475569',
                  cursor: 'pointer',
                }}
              >
                Show All
              </button>

              <div style={{ marginLeft: 'auto', fontSize: '12px', color: '#64748b' }}>
                {appliedFrom && appliedFrom === appliedTo ? (
                  <>Active Date: <b>{appliedFrom}</b></>
                ) : (
                  <>Active Range: <b>{appliedFrom || 'All'}</b> to <b>{appliedTo || 'All'}</b></>
                )}
              </div>
            </div>

            {dateError && (
              <div style={{ marginTop: '8px', color: '#dc2626', fontSize: '12px', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <AlertCircle size={14} />
                <span>{dateError}</span>
              </div>
            )}
          </div>

          {/* ========================================================================= */}
          {/* TWO SIDE-BY-SIDE TABLES (MATCHES REFERENCE SCREENSHOT EXACTLY)             */}
          {/* ========================================================================= */}
          <PrintAdvocateHeader
            title="INCOME & EXPENSE STATEMENT"
            meta={appliedFrom && appliedFrom === appliedTo ? `Date: ${appliedFrom}` : `Period: ${appliedFrom || 'Start'} to ${appliedTo || 'End'}`}
          />
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))',
              gap: '16px',
              marginBottom: '16px',
            }}
          >
            {/* ----------------------------------------------------------------------- */}
            {/* LEFT TABLE: INCOME                                                      */}
            {/* ----------------------------------------------------------------------- */}
            <div
              style={{
                background: '#ffffff',
                border: '1.5px solid #0f172a',
                borderRadius: '4px',
                display: 'flex',
                flexDirection: 'column',
                boxShadow: '0 2px 6px rgba(0,0,0,0.05)'
              }}
            >
              {/* Header Row */}
              <div style={{ borderBottom: '1.5px solid #0f172a', background: '#ffffff' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #0f172a' }}>
                      <th style={{ textAlign: 'left', padding: '8px 10px', width: '105px', fontStyle: 'italic', fontWeight: '800', color: '#0f172a' }}>
                        DATE
                      </th>
                      <th style={{ textAlign: 'left', padding: '8px 10px', fontStyle: 'italic', fontWeight: '800', color: '#0f172a' }}>
                        CLIENT NAME
                      </th>
                      <th style={{ textAlign: 'right', padding: '8px 10px', width: '110px', fontStyle: 'italic', fontWeight: '800', color: '#0f172a' }}>
                        AMOUNT
                      </th>
                    </tr>
                  </thead>
                </table>
              </div>

              {/* Scrollable Rows */}
              <div
                style={{
                  flex: 1,
                  minHeight: '280px',
                  maxHeight: '420px',
                  overflowY: 'auto',
                  background: '#94a3b8',
                  display: 'flex',
                  flexDirection: 'column'
                }}
              >
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', background: '#ffffff' }}>
                  <tbody>
                    {filteredIncome.length === 0 ? (
                      <tr>
                        <td colSpan={3} style={{ padding: '30px', textAlign: 'center', color: '#64748b', fontStyle: 'italic' }}>
                          No income receipts in this date range.
                        </td>
                      </tr>
                    ) : (
                      filteredIncome.map((item, idx) => (
                        <tr
                          key={item.id || idx}
                          style={{
                            borderBottom: '1px solid #e2e8f0',
                            background: idx % 2 === 0 ? '#ffffff' : '#f8fafc'
                          }}
                        >
                          <td style={{ padding: '8px 10px', width: '105px', color: '#0f172a', fontWeight: '500' }}>
                            {item.date}
                          </td>
                          <td style={{ padding: '8px 10px', color: '#1e293b', fontStyle: 'italic', textTransform: 'uppercase' }}>
                            {item.clientName}
                          </td>
                          <td style={{ padding: '8px 10px', width: '110px', textAlign: 'right', fontWeight: '700', color: '#16a34a' }}>
                            {item.amount.toLocaleString('en-IN')}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                <div style={{ flex: 1, minHeight: '60px', background: '#94a3b8' }} />
              </div>

              {/* Bottom: Previous Balance Option + Today's Earning + Opening Balance + Grand Total */}
              <div
                style={{
                  marginTop: 'auto',
                  padding: '12px 16px',
                  background: '#f8fafc',
                  borderTop: '1.5px solid #0f172a',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '14px',
                  flexWrap: 'wrap',
                  minHeight: '126px',
                  boxSizing: 'border-box',
                }}
              >
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '7px 12px',
                    borderRadius: '8px',
                    background: showPreviousBalance ? '#eff6ff' : '#ffffff',
                    border: `1px solid ${showPreviousBalance ? '#93c5fd' : '#cbd5e1'}`,
                    fontSize: '12.5px',
                    fontWeight: '700',
                    color: showPreviousBalance ? '#1e40af' : '#334155',
                    cursor: 'pointer',
                    userSelect: 'none',
                    boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={showPreviousBalance}
                    onChange={(e) => setShowPreviousBalance(e.target.checked)}
                    style={{ width: '15px', height: '15px', cursor: 'pointer', accentColor: '#2563eb' }}
                  />
                  <span>Show Previous Balance</span>
                </label>

                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px', marginLeft: 'auto' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span style={{ fontSize: '12.5px', fontWeight: '700', color: '#475569' }}>
                      Today&apos;s Earning:
                    </span>
                    <div
                      style={{
                        border: '1px solid #bbf7d0',
                        borderRadius: '6px',
                        padding: '4px 12px',
                        fontSize: '13.5px',
                        fontWeight: '800',
                        background: '#f0fdf4',
                        color: '#15803d',
                        minWidth: '120px',
                        textAlign: 'right',
                      }}
                    >
                      ₹{totalIncome.toLocaleString('en-IN')}
                    </div>
                  </div>

                  {showPreviousBalance && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span style={{ fontSize: '12.5px', fontWeight: '700', color: '#475569' }}>
                        Opening Balance:
                      </span>
                      <div
                        style={{
                          border: '1px solid #cbd5e1',
                          borderRadius: '6px',
                          padding: '4px 12px',
                          fontSize: '13.5px',
                          fontWeight: '800',
                          background: '#ffffff',
                          color: openingBalance >= 0 ? '#0f172a' : '#dc2626',
                          minWidth: '120px',
                          textAlign: 'right',
                        }}
                      >
                        ₹{openingBalance.toLocaleString('en-IN')}
                      </div>
                    </div>
                  )}

                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', paddingTop: '4px', borderTop: '1px dashed #cbd5e1' }}>
                    <span style={{ fontSize: '13px', fontWeight: '800', color: '#0f172a' }}>
                      Grand Total:
                    </span>
                    <div
                      style={{
                        border: '1.5px solid #0f172a',
                        borderRadius: '6px',
                        padding: '4px 12px',
                        fontSize: '14px',
                        fontWeight: '900',
                        background: '#ffffff',
                        color: grandTotal >= 0 ? '#0f172a' : '#dc2626',
                        minWidth: '120px',
                        textAlign: 'right',
                      }}
                    >
                      ₹{grandTotal.toLocaleString('en-IN')}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* ----------------------------------------------------------------------- */}
            {/* RIGHT TABLE: EXPENSES                                                   */}
            {/* ----------------------------------------------------------------------- */}
            <div
              style={{
                background: '#ffffff',
                border: '1.5px solid #0f172a',
                borderRadius: '4px',
                display: 'flex',
                flexDirection: 'column',
                boxShadow: '0 2px 6px rgba(0,0,0,0.05)'
              }}
            >
              {/* Header Row */}
              <div style={{ borderBottom: '1.5px solid #0f172a', background: '#ffffff' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #0f172a' }}>
                      <th style={{ textAlign: 'left', padding: '8px 10px', width: '105px', fontStyle: 'italic', fontWeight: '800', color: '#0f172a' }}>
                        DATE
                      </th>
                      <th style={{ textAlign: 'left', padding: '8px 10px', fontStyle: 'italic', fontWeight: '800', color: '#0f172a' }}>
                        PAID TO
                      </th>
                      <th style={{ textAlign: 'right', padding: '8px 10px', width: '110px', fontStyle: 'italic', fontWeight: '800', color: '#0f172a' }}>
                        AMOUNT
                      </th>
                    </tr>
                  </thead>
                </table>
              </div>

              {/* Scrollable Rows */}
              <div
                style={{
                  flex: 1,
                  minHeight: '280px',
                  maxHeight: '420px',
                  overflowY: 'auto',
                  background: '#94a3b8',
                  display: 'flex',
                  flexDirection: 'column'
                }}
              >
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', background: '#ffffff' }}>
                  <tbody>
                    {filteredExpenses.length === 0 ? (
                      <tr>
                        <td colSpan={3} style={{ padding: '30px', textAlign: 'center', color: '#64748b', fontStyle: 'italic' }}>
                          No expenses recorded in this date range.
                        </td>
                      </tr>
                    ) : (
                      filteredExpenses.map((exp, idx) => (
                        <tr
                          key={exp.id || idx}
                          style={{
                            borderBottom: '1px solid #e2e8f0',
                            background: idx % 2 === 0 ? '#ffffff' : '#f8fafc'
                          }}
                        >
                          <td style={{ padding: '8px 10px', width: '105px', color: '#0f172a', fontWeight: '500' }}>
                            {exp.date}
                          </td>
                          <td style={{ padding: '8px 10px', color: '#1e293b', fontStyle: 'italic', textTransform: 'uppercase' }}>
                            {exp.paidTo}
                          </td>
                          <td style={{ padding: '8px 10px', width: '110px', textAlign: 'right', fontWeight: '700', color: '#dc2626' }}>
                            {exp.amount.toLocaleString('en-IN')}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                <div style={{ flex: 1, minHeight: '60px', background: '#94a3b8' }} />
              </div>

              {/* Bottom: Total Expense, Closing Balance & Grand Total */}
              <div
                style={{
                  marginTop: 'auto',
                  padding: '12px 16px',
                  background: '#f8fafc',
                  borderTop: '1.5px solid #0f172a',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  alignItems: 'flex-end',
                  gap: '6px',
                  minHeight: '126px',
                  boxSizing: 'border-box',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '12.5px', fontWeight: '700', color: '#475569' }}>
                    Total Expense:
                  </span>
                  <div
                    style={{
                      border: '1px solid #fecaca',
                      borderRadius: '6px',
                      padding: '4px 12px',
                      fontSize: '13.5px',
                      fontWeight: '800',
                      background: '#fef2f2',
                      color: '#dc2626',
                      minWidth: '120px',
                      textAlign: 'right',
                    }}
                  >
                    ₹{totalExpense.toLocaleString('en-IN')}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '12.5px', fontWeight: '700', color: '#475569' }}>
                    Closing Balance:
                  </span>
                  <div
                    style={{
                      border: `1px solid ${closingBalance >= 0 ? '#bbf7d0' : '#fecaca'}`,
                      borderRadius: '6px',
                      padding: '4px 12px',
                      fontSize: '13.5px',
                      fontWeight: '800',
                      background: closingBalance >= 0 ? '#f0fdf4' : '#fef2f2',
                      color: closingBalance >= 0 ? '#15803d' : '#dc2626',
                      minWidth: '120px',
                      textAlign: 'right',
                    }}
                  >
                    ₹{closingBalance.toLocaleString('en-IN')}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', paddingTop: '4px', borderTop: '1px dashed #cbd5e1' }}>
                  <span style={{ fontSize: '13px', fontWeight: '800', color: '#0f172a' }}>
                    Grand Total:
                  </span>
                  <div
                    style={{
                      border: '1.5px solid #0f172a',
                      borderRadius: '6px',
                      padding: '4px 12px',
                      fontSize: '14px',
                      fontWeight: '900',
                      background: '#ffffff',
                      color: grandTotal >= 0 ? '#0f172a' : '#dc2626',
                      minWidth: '120px',
                      textAlign: 'right',
                    }}
                  >
                    ₹{grandTotal.toLocaleString('en-IN')}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Footer */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', background: '#ffffff', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '12px', color: '#64748b' }}>
            <span>
              <strong>{OFFICE.name}</strong> · {OFFICE.address}
            </span>
            <span>
              Official Balance Sheet Statement
            </span>
          </div>
        </main>
      </>
  )
}