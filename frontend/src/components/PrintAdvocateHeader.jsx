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
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
          <div style={{ width: '44px', height: '44px', borderRadius: '50%', background: '#0f172a', color: '#ffffff', display: 'grid', placeItems: 'center', border: '2px solid #0f172a' }}>
            <Scale size={20} color="#ffffff" />
          </div>
          <span style={{ fontSize: '7.5px', fontWeight: '800', letterSpacing: '0.5px' }}>ADVOCATE</span>
        </div>

        <div style={{ flex: 1, textAlign: 'center' }}>
          <div style={{ fontSize: '20px', fontWeight: '900', letterSpacing: '1px', textDecoration: 'underline', textUnderlineOffset: '3px', color: '#0f172a' }}>
            {name}
          </div>
          <div style={{ fontSize: '10.5px', fontWeight: '800', marginTop: '3px', letterSpacing: '0.4px', color: '#0f172a' }}>
            ADVOCATE · CONTAI CRIMINAL BAR ASSOCIATION
          </div>
          <div style={{ fontSize: '9.5px', fontWeight: '700', marginTop: '1px', color: '#334155' }}>
            CONTAI :: PURBA MEDINIPUR
          </div>
          <div style={{ fontSize: '10.5px', fontWeight: '800', marginTop: '2px', color: '#0f172a' }}>
            PHONE NO: {phone}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
          <div style={{ width: '44px', height: '44px', borderRadius: '50%', background: '#0f172a', color: '#ffffff', display: 'grid', placeItems: 'center', border: '2px solid #0f172a' }}>
            <Scale size={20} color="#ffffff" />
          </div>
          <span style={{ fontSize: '7.5px', fontWeight: '800', letterSpacing: '0.5px' }}>ADVOCATE</span>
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
