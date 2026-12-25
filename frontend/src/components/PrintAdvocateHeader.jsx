import { Scale } from 'lucide-react'
import { OFFICE } from '../data/menu.js'

export default function PrintAdvocateHeader({ title = '', meta = '' }) {
  const name = OFFICE?.name ? OFFICE.name.replace(/\s*\(ADVOCATE\)/i, '') : 'ANUPAM MAITY'
  const phone = OFFICE?.phone || '9732667758/ 7407514569'

  return (
    <div
      className="print-only-header"
      style={{
        borderBottom: '2px solid #0f172a',
        paddingBottom: '10px',
        marginBottom: '12px',
        color: '#0f172a',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px' }}>
        <div
          style={{
            width: '64px',
            height: '64px',
            borderRadius: '50%',
            background: 'linear-gradient(145deg, #0f172a 0%, #1e293b 100%)',
            color: '#fde68a',
            border: '2.5px solid #b45309',
            boxShadow: 'inset 0 0 0 2px #fde68a, 0 2px 6px rgba(15, 23, 42, 0.25)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            WebkitPrintColorAdjust: 'exact',
            printColorAdjust: 'exact',
          }}
        >
          <Scale size={22} strokeWidth={2.2} color="#fde68a" />
          <span style={{ fontSize: '7px', fontWeight: '800', letterSpacing: '0.6px', marginTop: '2px', color: '#fde68a' }}>ADVOCATE</span>
        </div>

        <div style={{ flex: 1, textAlign: 'center' }}>
          <div
            style={{
              display: 'inline-block',
              fontFamily: "'Georgia', 'Times New Roman', serif",
              fontSize: '30px',
              fontWeight: '900',
              letterSpacing: '2px',
              lineHeight: 1.2,
              paddingBottom: '4px',
              borderBottom: '2.5px solid #b45309',
              color: '#0f172a',
            }}
          >
            {name}
          </div>
          <div
            style={{
              fontFamily: "'Georgia', 'Times New Roman', serif",
              fontSize: '12.5px',
              fontWeight: '800',
              marginTop: '6px',
              letterSpacing: '0.8px',
              color: '#1e293b',
            }}
          >
            ADVOCATE · CONTAI CRIMINAL BAR ASSOCIATION
          </div>
          <div
            style={{
              fontFamily: "'Georgia', 'Times New Roman', serif",
              fontSize: '12px',
              fontWeight: '800',
              marginTop: '3px',
              letterSpacing: '0.7px',
              color: '#1e293b',
            }}
          >
            CONTAI :: PURBA MEDINIPUR
          </div>
          <div
            style={{
              fontFamily: "'Georgia', 'Times New Roman', serif",
              fontSize: '12.5px',
              fontWeight: '800',
              marginTop: '4px',
              letterSpacing: '0.6px',
              color: '#0f172a',
            }}
          >
            PHONE NO: {phone}
          </div>
        </div>

        <div
          style={{
            width: '64px',
            height: '64px',
            borderRadius: '50%',
            background: 'linear-gradient(145deg, #0f172a 0%, #1e293b 100%)',
            color: '#fde68a',
            border: '2.5px solid #b45309',
            boxShadow: 'inset 0 0 0 2px #fde68a, 0 2px 6px rgba(15, 23, 42, 0.25)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            WebkitPrintColorAdjust: 'exact',
            printColorAdjust: 'exact',
          }}
        >
          <Scale size={22} strokeWidth={2.2} color="#fde68a" />
          <span style={{ fontSize: '7px', fontWeight: '800', letterSpacing: '0.6px', marginTop: '2px', color: '#fde68a' }}>ADVOCATE</span>
        </div>
      </div>

      {(title || meta) && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', paddingTop: '6px', borderTop: '1px solid #cbd5e1', fontSize: '11px', fontWeight: '700' }}>
          <span>{title}</span>
          {meta && <span style={{ color: '#475569', fontWeight: '600' }}>{meta}</span>}
        </div>
      )}
    </div>
  )
}
