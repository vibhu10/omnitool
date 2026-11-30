import { useState, useSyncExternalStore } from 'react'
import { ArrowDown, ArrowUp, Download, FileText, X } from 'lucide-react'
import { useWorkspace } from '../../app/workspace-context'
import { desktop } from '../../shared/services/desktop'
import { IconButton } from '../../shared/components/ToolUi'
import { formatBytes } from '../screen-recorder/utils/format'
import { PdfService } from './services/PdfService'
import type { PdfExportRequest } from '../../shared/types/desktop'
import { parsePageSelection } from './utils/pages'

export function PdfOperations() {
  const { run } = useWorkspace()
  const files = useSyncExternalStore(PdfService.subscribe, PdfService.getSnapshot)
  const [operation, setOperation] = useState<PdfExportRequest['operation']>('merge')
  const [selected, setSelected] = useState('')
  const [pages, setPages] = useState('')
  const [rotation, setRotation] = useState<90 | 180 | 270>(90)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<string>()
  const source = files.find((file) => file.id === selected) ?? files[0]
  let selectionError = ''
  let selectedCount = source?.pageCount ?? 0
  if (source && operation !== 'merge') {
    try {
      selectedCount = parsePageSelection(pages, source.pageCount).length
    } catch (error) {
      selectionError = error instanceof Error ? error.message : 'Check your page selection.'
    }
  }
  const exportPdf = async () => {
    setBusy(true)
    setSaved(undefined)
    await run(async () => {
      const result = await desktop().documents.exportPdf({
        operation,
        fileIds: operation === 'merge' ? files.map((file) => file.id) : source ? [source.id] : [],
        pages: operation === 'merge' ? '' : pages,
        rotation,
      })
      if (result) setSaved(result)
    })
    setBusy(false)
  }
  return (
    <section className="pdf-file-operations">
      <div className="segmented" aria-label="PDF operation">
        {(['merge', 'extract', 'rotate'] as const).map((value) => (
          <button
            key={value}
            aria-pressed={value === operation}
            disabled={busy}
            onClick={() => {
              setOperation(value)
              setSaved(undefined)
            }}
          >
            {value === 'merge' ? 'Merge' : value === 'extract' ? 'Extract pages' : 'Rotate'}
          </button>
        ))}
      </div>
      <div className="pdf-layout">
        <div className="pdf-files">
          {files.map((file, index) => (
            <article className="pdf-row" key={file.id}>
              <FileText size={27} />
              <div>
                <strong>{file.name}</strong>
                <span>
                  {file.pageCount} pages / {formatBytes(file.size)}
                </span>
              </div>
              <div className="tool-actions">
                <IconButton
                  icon={ArrowUp}
                  label={`Move ${file.name} up`}
                  disabled={busy || index === 0}
                  onClick={() => PdfService.move(file.id, -1)}
                />
                <IconButton
                  icon={ArrowDown}
                  label={`Move ${file.name} down`}
                  disabled={busy || index === files.length - 1}
                  onClick={() => PdfService.move(file.id, 1)}
                />
                <IconButton
                  icon={X}
                  label={`Remove ${file.name}`}
                  disabled={busy}
                  onClick={() => void run(() => PdfService.remove(file.id))}
                />
              </div>
            </article>
          ))}
          {!files.length && (
            <div className="tool-empty">
              <FileText size={36} />
              <span>No PDFs selected</span>
            </div>
          )}
        </div>
        <form
          className="pdf-options"
          onSubmit={(event) => {
            event.preventDefault()
            void exportPdf()
          }}
        >
          <h4>Export</h4>
          {operation !== 'merge' && (
            <>
              <label>
                Source document
                <select
                  aria-label="PDF source"
                  disabled={busy || !files.length}
                  value={source?.id ?? ''}
                  onChange={(event) => setSelected(event.target.value)}
                >
                  {!files.length && <option value="">No document</option>}
                  {files.map((file) => (
                    <option value={file.id} key={file.id}>
                      {file.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Pages
                <input
                  aria-label="Page selection"
                  disabled={busy}
                  placeholder="All pages"
                  maxLength={1000}
                  aria-invalid={!!selectionError}
                  aria-describedby="page-selection-help"
                  value={pages}
                  onChange={(event) => setPages(event.target.value)}
                />
                <span className="helper-text" id="page-selection-help">{selectionError || `${selectedCount} of ${source?.pageCount ?? 0} pages selected. Use 1, 3-5; blank selects all.`}</span>
              </label>
            </>
          )}
          {operation === 'rotate' && (
            <label>
              Clockwise rotation
              <select
                aria-label="PDF rotation"
                disabled={busy}
                value={rotation}
                onChange={(event) => setRotation(Number(event.target.value) as 90 | 180 | 270)}
              >
                <option value={90}>90 degrees</option>
                <option value={180}>180 degrees</option>
                <option value={270}>270 degrees</option>
              </select>
            </label>
          )}
          {operation === 'merge' && (
            <p className="muted">
              {files.reduce((total, file) => total + file.pageCount, 0)} pages in document order
            </p>
          )}
          <button className="utility-button primary" type="submit" disabled={busy || !files.length || !!selectionError}>
            <Download size={17} />
            {busy ? 'Processing...' : 'Export PDF'}
          </button>
          {saved && (
            <p className="success-notice" role="status">
              Saved: {saved}
            </p>
          )}
        </form>
      </div>
    </section>
  )
}
