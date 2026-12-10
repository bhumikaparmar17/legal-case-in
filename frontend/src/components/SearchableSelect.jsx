import { useState, useEffect, useRef, useMemo } from 'react'
import { Search } from 'lucide-react'

/**
 * Lightweight searchable dropdown that caps rendered options to `maxResults`
 * so 3,000+ client/case lists never freeze the DOM.
 */
export default function SearchableSelect({
  items = [],
  valueLabel = '',
  onSelect,
  onClear,
  getKey = (item) => item.id,
  getLabel = (item) => item.name || '',
  getSubLabel = () => '',
  getBadge = () => '',
  matchItem,
  placeholder = 'Search...',
  maxResults = 15,
  hasError = false,
  inputStyle = {},
}) {
  const [query, setQuery] = useState(valueLabel)
  const [open, setOpen] = useState(false)
  const containerRef = useRef(null)

  useEffect(() => {
    setQuery(valueLabel)
  }, [valueLabel])

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const matches = useMemo(() => {
    if (!open) return []
    const q = query.trim().toLowerCase()
    const out = []
    for (let i = 0; i < items.length && out.length < maxResults; i += 1) {
      const item = items[i]
      if (!q) {
        out.push(item)
      } else if (matchItem) {
        if (matchItem(item, q)) out.push(item)
      } else {
        const lbl = String(getLabel(item) || '').toLowerCase()
        const sub = String(getSubLabel(item) || '').toLowerCase()
        const bdg = String(getBadge(item) || '').toLowerCase()
        if (lbl.includes(q) || sub.includes(q) || bdg.includes(q)) {
          out.push(item)
        }
      }
    }
    return out
  }, [items, query, open, maxResults, matchItem, getLabel, getSubLabel, getBadge])

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      <div style={{ position: 'relative' }}>
        <Search
          size={14}
          style={{
            position: 'absolute',
            left: '10px',
            top: '50%',
            transform: 'translateY(-50%)',
            color: '#94a3b8',
            pointerEvents: 'none',
          }}
        />
        <input
          type="text"
          className={`form-input ${hasError ? 'input-err' : ''}`}
          style={{
            paddingLeft: '32px',
            paddingRight: query ? '28px' : '10px',
            height: '34px',
            fontSize: '12.5px',
            ...inputStyle,
          }}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          placeholder={placeholder}
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('')
              setOpen(false)
              if (onClear) onClear()
            }}
            title="Clear selection"
            style={{
              position: 'absolute',
              right: '8px',
              top: '50%',
              transform: 'translateY(-50%)',
              border: 'none',
              background: '#e2e8f0',
              color: '#334155',
              width: '18px',
              height: '18px',
              borderRadius: '50%',
              fontSize: '12px',
              lineHeight: 1,
              cursor: 'pointer',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            ×
          </button>
        )}
      </div>

      {open && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 60,
            background: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: '8px',
            marginTop: '4px',
            maxHeight: '220px',
            overflowY: 'auto',
            boxShadow: '0 10px 25px rgba(15, 23, 42, 0.14)',
          }}
        >
          {matches.length === 0 ? (
            <div style={{ padding: '10px 12px', fontSize: '12px', color: '#64748b' }}>
              No matching records found.
            </div>
          ) : (
            matches.map((item) => {
              const label = getLabel(item)
              const sub = getSubLabel(item)
              const badge = getBadge(item)
              return (
                <button
                  key={getKey(item)}
                  type="button"
                  onClick={() => {
                    setQuery(label)
                    setOpen(false)
                    if (onSelect) onSelect(item)
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '8px 12px',
                    border: 'none',
                    borderBottom: '1px solid #f1f5f9',
                    background: '#ffffff',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <strong style={{ fontSize: '12.5px', color: '#0f172a' }}>{label}</strong>
                    {badge && (
                      <span
                        style={{
                          fontSize: '10.5px',
                          fontWeight: '700',
                          color: '#2563eb',
                          background: '#eff6ff',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          flexShrink: 0,
                        }}
                      >
                        {badge}
                      </span>
                    )}
                  </div>
                  {sub && <div style={{ fontSize: '11.5px', color: '#475569' }}>{sub}</div>}
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
