import { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ChartPie, ArrowLeft, ChevronRight, Printer, Download,
  RotateCcw, Search, AlertCircle, TrendingUp, TrendingDown, IndianRupee
} from 'lucide-react'
import { OFFICE } from '../data/menu.js'
import PrintAdvocateHeader from '../components/PrintAdvocateHeader.jsx'
import {
  getPayments, getExpenses, getConsultancyFees, onStorageUpdate
} from '../services/storageService.js'
import { api } from '../services/api.js'
import './management.css'

export default function IncomeExpenseReport() {
  const navigate = useNavigate()
  const [payments, setPayments] = useState(() => getPayments())
  const [expenses, setExpenses] = useState(() => getExpenses())
  const [consultancy, setConsultancy] = useState(() => getConsultancyFees())

  // Date filters
  const [fromDate, setFromDate] = useState('2026-11-15')
  const [toDate, setToDate] = useState('2026-11-20')
  const [appliedFrom, setAppliedFrom] = useState('2026-11-15')
  const [appliedTo, setAppliedTo] = useState('2026-11-20')
  const [dateError, setDateError] = useState('')
  const [showPreviousBalance, setShowPreviousBalance] = useState(true)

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
    payments.forEach((p) => {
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
        amount: Number(p.amount || p.paidAmount || 0),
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
        amount: Number(c.amount || 0),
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
      amount: Number(e.amount || 0),
      remarks: e.remarks || e.details || '',
    })).sort((a, b) => (b.date || '').localeCompare(a.date || ''))
  }, [expenses])

  const normalizeDateStr = (raw) => String(raw || '').trim().split(' ')[0].split('T')[0]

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
  }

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
          {/* TOP DATE FILTER BAR (MATCHES REFERENCE SCREENSHOT EXACTLY)                 */}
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
            <form onSubmit={handleApplyFilter} style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', alignItems: 'center' }}>
              {/* From Date: [date] */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <label style={{ fontSize: '13px', fontStyle: 'italic', fontWeight: '700', color: '#0f172a', whiteSpace: 'nowrap' }}>
                  From Date:
                </label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value)
                    if (dateError) setDateError('')
                  }}
                  style={{
                    padding: '5px 10px',
                    border: '1.5px solid #0f172a',
                    borderRadius: '4px',
                    fontSize: '13px',
                    fontWeight: '600',
                    background: '#ffffff',
                    color: '#0f172a'
                  }}
                />
              </div>

              {/* From To: [date] */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <label style={{ fontSize: '13px', fontStyle: 'italic', fontWeight: '700', color: '#0f172a', whiteSpace: 'nowrap' }}>
                  From To:
                </label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => {
                    setToDate(e.target.value)
                    if (dateError) setDateError('')
                  }}
                  style={{
                    padding: '5px 10px',
                    border: '1.5px solid #0f172a',
                    borderRadius: '4px',
                    fontSize: '13px',
                    fontWeight: '600',
                    background: '#ffffff',
                    color: '#0f172a'
                  }}
                />
              </div>

              {/* [Search] Button */}
              <button
                type="submit"
                style={{
                  padding: '5px 16px',
                  background: '#ffffff',
                  border: '1.5px solid #0f172a',
                  borderRadius: '4px',
                  fontWeight: '700',
                  fontSize: '12px',
                  cursor: 'pointer',
                  boxShadow: '1px 1px 0px #0f172a'
                }}
              >
                Search
              </button>

              {/* [Clear] Button */}
              <button
                type="button"
                onClick={handleClear}
                style={{
                  padding: '5px 12px',
                  background: '#f1f5f9',
                  border: '1px solid #cbd5e1',
                  borderRadius: '4px',
                  fontSize: '12px',
                  color: '#475569',
                  cursor: 'pointer'
                }}
              >
                Show All
              </button>

              <div style={{ marginLeft: 'auto', fontSize: '12px', color: '#64748b' }}>
                Active Range: <b>{appliedFrom || 'All'}</b> to <b>{appliedTo || 'All'}</b>
              </div>
            </form>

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
            meta={`Period: ${appliedFrom || 'Start'} to ${appliedTo || 'End'}`}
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
                  padding: '12px 16px',
                  background: '#f8fafc',
                  borderTop: '1.5px solid #0f172a',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '14px',
                  flexWrap: 'wrap',
                  minHeight: '116px',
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
                  padding: '12px 16px',
                  background: '#f8fafc',
                  borderTop: '1.5px solid #0f172a',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  alignItems: 'flex-end',
                  gap: '6px',
                  minHeight: '116px',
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