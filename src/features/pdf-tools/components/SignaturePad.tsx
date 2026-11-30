import { useEffect, useRef, useState } from 'react'
import { RotateCcw, X } from 'lucide-react'

export function SignaturePad({ onCancel, onUse }: { onCancel(): void; onUse(data: string): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const [hasInk, setHasInk] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} className="confirm-dialog pdf-signature-dialog" aria-labelledby="pdf-signature-title" onCancel={(event) => { event.preventDefault(); onCancel() }}>
    <header><div><p className="eyebrow">Make it yours</p><h3 id="pdf-signature-title">Draw your signature</h3></div><button className="icon-button" type="button" aria-label="Close signature pad" onClick={onCancel}><X size={18} /></button></header>
    <p>Use your mouse, pen, or touch screen. This adds a visual signature, not a digital certificate.</p>
    <canvas ref={canvas} width={1000} height={300} aria-label="Draw signature" onPointerDown={(event) => {
      const target = canvas.current!; const bounds = target.getBoundingClientRect(); const context = target.getContext('2d')!
      drawing.current = true; context.beginPath(); context.lineWidth = 4; context.lineCap = 'round'; context.lineJoin = 'round'; context.strokeStyle = '#172033'; context.moveTo((event.clientX - bounds.left) / bounds.width * target.width, (event.clientY - bounds.top) / bounds.height * target.height); target.setPointerCapture(event.pointerId)
    }} onPointerMove={(event) => {
      if (!drawing.current) return
      const target = canvas.current!; const bounds = target.getBoundingClientRect(); const context = target.getContext('2d')!
      context.lineTo((event.clientX - bounds.left) / bounds.width * target.width, (event.clientY - bounds.top) / bounds.height * target.height); context.stroke(); setHasInk(true)
    }} onPointerUp={(event) => { drawing.current = false; if (canvas.current?.hasPointerCapture(event.pointerId)) canvas.current.releasePointerCapture(event.pointerId) }} onPointerCancel={() => { drawing.current = false }} />
    <footer><button className="utility-button" type="button" onClick={() => { canvas.current?.getContext('2d')?.clearRect(0, 0, 1000, 300); setHasInk(false) }}><RotateCcw size={16} />Clear</button><button className="utility-button primary" type="button" disabled={!hasInk} onClick={() => { if (canvas.current) onUse(canvas.current.toDataURL('image/png')) }}>Add signature</button></footer>
  </dialog>
}
