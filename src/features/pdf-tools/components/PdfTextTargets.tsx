import { useEffect, useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
import type { PdfRotation } from '../../../shared/types/pdf-editor'

export type TextFragment = {
  key: number
  text: string
  x: number
  y: number
  width: number
  height: number
  fontSize: number
  rotation: PdfRotation
}

export function PdfTextTargets({ fragments, zoom, pageWidth, pageHeight, onReplace }: {
  fragments: TextFragment[]
  zoom: number
  pageWidth: number
  pageHeight: number
  onReplace(fragment: TextFragment, text: string): void
}) {
  const [selection, setSelection] = useState<TextFragment>()
  const [value, setValue] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (selection) { input.current?.focus({ preventScroll: true }); input.current?.select() }
  }, [selection])
  const close = () => { setSelection(undefined); trigger.current?.focus({ preventScroll: true }) }
  const apply = () => {
    if (!selection) return
    if (value !== selection.text) onReplace(selection, value)
    close()
  }
  return <div className="pdf-text-targets" aria-label="Editable PDF text">
    {fragments.map((fragment) => <button
      key={fragment.key}
      type="button"
      className="pdf-text-target"
      aria-label={'Edit text: ' + fragment.text}
      aria-pressed={selection?.key === fragment.key}
      title={fragment.text}
      style={{ left: fragment.x * zoom, top: fragment.y * zoom, width: fragment.width * zoom, height: fragment.height * zoom }}
      onClick={(event) => { trigger.current = event.currentTarget; setSelection(fragment); setValue(fragment.text) }}
    />)}
    {selection && <form
      className="pdf-inline-editor"
      style={{
        left: Math.max(0, Math.min(selection.x * zoom, pageWidth - 310)),
        top: Math.max(0, Math.min((selection.y + selection.height) * zoom + 8, pageHeight - 158)),
      }}
      onSubmit={(event) => { event.preventDefault(); apply() }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.target === input.current) {
          event.preventDefault()
          apply()
        }
      }}
    >
      <label>Replace text<textarea aria-label="PDF replacement text" ref={input} value={value} maxLength={4000} rows={2} onChange={(event) => setValue(event.target.value)} /></label>
      <small>The edited page is flattened in the saved copy.</small>
      <div className="tool-actions">
        <button type="button" className="icon-button" aria-label="Cancel text edit" onClick={close}><X size={16} /></button>
        <button type="submit" className="utility-button primary"><Check size={15} />Apply</button>
      </div>
    </form>}
  </div>
}
