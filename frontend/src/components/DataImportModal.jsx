import { useState, useRef } from 'react'
import { Upload, XCircle, FileSpreadsheet, CheckCircle2, AlertCircle, Download } from 'lucide-react'
import { IMPORT_CONFIGS, parseImportFile, downloadImportTemplate } from '../utils/importDatabaseFile.js'

export default function DataImportModal({ isOpen, onClose, entityKey, onImported }) {
  const [parseResult, setParseResult] = useState(null)
  const [fileName, setFileName] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const [importing, setImporting] = useState(false)
  const fileInputRef = useRef(null)

  if (!isOpen) return null

  const config = IMPORT_CONFIGS[entityKey]
  if (!config) return null

  const resetState = () => {
    setParseResult(null)
    setFileName('')
    setErrorMsg('')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleClose = () => {
    if (importing) return
    resetState()
    onClose()
  }

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setErrorMsg('')
    setParseResult(null)
    setFileName(file.name)

    try {
      const result = await parseImportFile(file, entityKey)
      if (!result.validRows || result.validRows.length === 0) {
        setErrorMsg('No valid rows matched the required columns. Please check the column headers or download the sample template.')
        return
      }
      setParseResult(result)
    } catch (err) {
      setErrorMsg(err.message || 'Unable to read uploaded file.')
    }
  }

  const handleConfirmImport = async () => {
    if (!parseResult || parseResult.validRows.length === 0 || importing) return
    setImporting(true)
    setErrorMsg('')
    try {
      const count = await config.saveAll(parseResult.validRows)
      resetState()
      onImported?.(count)
      onClose()
    } catch (err) {
      setErrorMsg(err.message || 'Failed to import records.')
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="mgmt-modal-overlay" onClick={handleClose} style={{ zIndex: 1000 }}>
      <div
        className="mgmt-modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '720px', width: '94%', padding: '20px 22px', background: '#ffffff', borderRadius: '12px' }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileSpreadsheet size={18} color="#2563eb" />
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>{config.title}</h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', padding: '2px' }}
            title="Close"
          >
            <XCircle size={18} />
          </button>
        </div>

        {/* Supported Columns & Template Download */}
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px 12px', marginBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: '#334155' }}>
              Supports <strong>.xlsx</strong>, <strong>.xls</strong>, and <strong>.csv</strong> files
            </span>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => downloadImportTemplate(entityKey)}
              style={{ height: '28px', padding: '0 10px', fontSize: '11.5px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
            >
              <Download size={12} />
              <span>Sample Template (.xlsx)</span>
            </button>
          </div>
          <div style={{ marginTop: '6px', fontSize: '11px', color: '#64748b', lineHeight: 1.5 }}>
            Columns: {config.sampleHeaders.join(', ')}
          </div>
        </div>

        {/* File Picker */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFileChange}
            style={{
              flex: 1,
              fontSize: '12.5px',
              padding: '7px 10px',
              border: '1px dashed #94a3b8',
              borderRadius: '8px',
              background: '#ffffff',
              cursor: 'pointer',
            }}
          />
          {fileName && (
            <button
              type="button"
              className="btn-secondary"
              onClick={resetState}
              style={{ height: '32px', padding: '0 10px', fontSize: '12px' }}
            >
              Clear
            </button>
          )}
        </div>

        {/* Error Message */}
        {errorMsg && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '8px 12px', borderRadius: '8px', fontSize: '12.5px', marginBottom: '12px' }}>
            <AlertCircle size={15} />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Preview */}
        {parseResult && (
          <div style={{ marginBottom: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', fontSize: '12px', color: '#0f172a' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 600, color: '#047857' }}>
                <CheckCircle2 size={14} />
                Sheet &ldquo;{parseResult.sheetName}&rdquo;: {parseResult.validRows.length} valid rows ready
                {parseResult.skippedCount > 0 ? ` (${parseResult.skippedCount} empty/invalid skipped)` : ''}
              </span>
              <span style={{ color: '#64748b' }}>Showing first {Math.min(5, parseResult.validRows.length)} rows</span>
            </div>

            <div style={{ maxHeight: '210px', overflow: 'auto', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
                <thead>
                  <tr style={{ background: '#f1f5f9', textAlign: 'left' }}>
                    <th style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>#</th>
                    {config.previewColumns.map((col) => (
                      <th key={col.key} style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                        {col.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {parseResult.validRows.slice(0, 5).map((row, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '5px 8px', color: '#64748b' }}>{idx + 1}</td>
                      {config.previewColumns.map((col) => (
                        <td key={col.key} style={{ padding: '5px 8px', color: '#0f172a', maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {row[col.key] !== undefined && row[col.key] !== '' ? String(row[col.key]) : '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
          <button
            type="button"
            className="btn-secondary"
            onClick={handleClose}
            disabled={importing}
            style={{ height: '34px', padding: '0 14px', fontSize: '12.5px' }}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={handleConfirmImport}
            disabled={!parseResult || parseResult.validRows.length === 0 || importing}
            style={{ height: '34px', padding: '0 16px', fontSize: '12.5px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <Upload size={13} />
            <span>{importing ? 'Importing...' : `Import ${parseResult?.validRows.length || 0} Records`}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
