import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import type { PdfAnnotation, PdfEditorPage, PdfEditorTool } from '../../../shared/types/pdf-editor'
import { annotationLocalSize, displayedSize, wrapPdfText } from '../utils/editor'

export function AnnotationShape({ item }: { item: PdfAnnotation }) {
  const local = annotationLocalSize(item)
  const transform = `translate(${item.x + item.width / 2} ${item.y + item.height / 2}) rotate(${item.rotation ?? 0}) translate(${-local.width / 2} ${-local.height / 2})`
  return <g transform={transform} opacity={item.opacity}>
    {item.replacement && <rect x={-1.5} y={-1.5} width={local.width + 3} height={local.height + 3} fill={item.fill === 'transparent' ? '#ffffff' : item.fill} />}
    {item.type === 'text' ? <text fill={item.color} fontFamily="Arial, sans-serif" fontSize={item.fontSize ?? 16} dominantBaseline="text-before-edge">{wrapPdfText(item.text ?? '', local.width, item.fontSize ?? 16).map((line, index) => <tspan key={index} x={0} y={index * (item.fontSize ?? 16) * 1.25}>{line || ' '}</tspan>)}</text>
      : item.type === 'image' || item.type === 'signature' ? <image href={item.image} width={local.width} height={local.height} preserveAspectRatio="none" />
        : item.type === 'highlight' || item.type === 'rectangle' ? <rect width={local.width} height={local.height} fill={item.fill} stroke={item.type === 'highlight' ? 'none' : item.color} strokeWidth={item.strokeWidth} />
          : item.type === 'ellipse' ? <ellipse cx={local.width / 2} cy={local.height / 2} rx={local.width / 2} ry={local.height / 2} fill={item.fill} stroke={item.color} strokeWidth={item.strokeWidth} />
            : <polyline points={(item.points ?? [{ x: 0, y: 0 }, { x: 1, y: 1 }]).map((point) => `${point.x * local.width},${point.y * local.height}`).join(' ')} fill="none" stroke={item.color} strokeWidth={item.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />}
  </g>
}

export function PdfPageCanvas({ document, page, zoom = 1 }: { document: PDFDocumentProxy | null; page: PdfEditorPage; zoom?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState('')
  const size = displayedSize(page)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    let task: RenderTask | undefined
    let canceled = false
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.ceil(size.width * zoom * ratio)
    canvas.height = Math.ceil(size.height * zoom * ratio)
    setError('')
    if (page.sourceIndex === null || !document) return
    void document.getPage(page.sourceIndex + 1).then(async (source) => {
      if (canceled) return
      const context = canvas.getContext('2d')
      if (!context) return
      const viewport = source.getViewport({ scale: zoom * ratio, rotation: page.rotation })
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      task = source.render({ canvasContext: context, canvas, viewport })
      await task.promise
    }).catch((value: unknown) => {
      if (!canceled && !(value instanceof Error && value.name === 'RenderingCancelledException')) setError('This page could not be previewed. Try reopening the PDF.')
    })
    return () => { canceled = true; task?.cancel() }
  }, [document, page.sourceIndex, page.rotation, size.width, size.height, zoom])
  return <><canvas ref={ref} aria-label={page.sourceIndex === null ? 'Blank PDF page' : `PDF page ${page.sourceIndex + 1}`} style={{ width: size.width * zoom, height: size.height * zoom }} />{error && <span className="pdf-render-error" role="alert">{error}</span>}</>
}

type Drag = { kind: 'move' | 'resize' | 'draw'; start: { x: number; y: number }; original: PdfAnnotation; base: PdfEditorPage[]; points: Array<{ x: number; y: number }> }

export function PdfPageSurface({ document, pages, pageIndex, zoom, tool, color, selectedId, onSelect, onPreview, onCommit, onEditText }: {
  document: PDFDocumentProxy | null
  pages: PdfEditorPage[]
  pageIndex: number
  zoom: number
  tool: PdfEditorTool
  color: string
  selectedId?: string
  onSelect(id?: string): void
  onPreview(pages: PdfEditorPage[]): void
  onCommit(pages: PdfEditorPage[], base?: PdfEditorPage[]): void
  onEditText(): void
}) {
  const page = pages[pageIndex]
  const size = displayedSize(page)
  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<Drag>()
  const currentPages = useRef(pages)
  currentPages.current = pages
  const point = (event: ReactPointerEvent<SVGElement>) => {
    const bounds = svgRef.current!.getBoundingClientRect()
    return { x: Math.max(0, Math.min(size.width, (event.clientX - bounds.left) / bounds.width * size.width)), y: Math.max(0, Math.min(size.height, (event.clientY - bounds.top) / bounds.height * size.height)) }
  }
  const replace = (annotation: PdfAnnotation, list = currentPages.current) => list.map((entry, index) => index === pageIndex ? { ...entry, annotations: entry.annotations.map((item) => item.id === annotation.id ? annotation : item) } : entry)
  const startExisting = (event: ReactPointerEvent<SVGElement>, item: PdfAnnotation, kind: 'move' | 'resize') => {
    if (tool !== 'select' || event.button !== 0) return
    event.stopPropagation()
    event.preventDefault()
    onSelect(item.id)
    drag.current = { kind, original: item, base: currentPages.current, start: point(event), points: [] }
    svgRef.current?.setPointerCapture(event.pointerId)
  }
  const down = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return
    const start = point(event)
    if (tool === 'select' || tool === 'image' || tool === 'signature') { onSelect(undefined); return }
    const item: PdfAnnotation = { id: crypto.randomUUID(), type: tool, x: start.x, y: start.y, width: tool === 'text' ? Math.min(200, size.width - start.x) : 1, height: tool === 'text' ? 60 : 1, color, fill: tool === 'highlight' ? '#facc15' : 'transparent', opacity: tool === 'highlight' ? 0.35 : 1, strokeWidth: 2, fontSize: 18, text: tool === 'text' ? 'Your text' : undefined }
    onSelect(item.id)
    const next = currentPages.current.map((entry, index) => index === pageIndex ? { ...entry, annotations: [...entry.annotations, item] } : entry)
    if (tool === 'text') { onCommit(next); onEditText(); return }
    drag.current = { kind: 'draw', start, original: item, base: currentPages.current, points: [start] }
    onPreview(next)
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const move = (event: ReactPointerEvent<SVGSVGElement>) => {
    const active = drag.current
    if (!active) return
    const next = point(event)
    const item = active.original
    if (active.kind === 'move') onPreview(replace({ ...item, x: Math.max(0, Math.min(size.width - item.width, item.x + next.x - active.start.x)), y: Math.max(0, Math.min(size.height - item.height, item.y + next.y - active.start.y)) }))
    else if (active.kind === 'resize') onPreview(replace({ ...item, width: Math.max(8, Math.min(size.width - item.x, item.width + next.x - active.start.x)), height: Math.max(8, Math.min(size.height - item.y, item.height + next.y - active.start.y)) }))
    else if (item.type === 'pen') {
      active.points.push(next)
      const xs = active.points.map((value) => value.x)
      const ys = active.points.map((value) => value.y)
      const x = Math.min(...xs); const y = Math.min(...ys)
      const width = Math.max(1, Math.max(...xs) - x); const height = Math.max(1, Math.max(...ys) - y)
      onPreview(replace({ ...item, x, y, width, height, points: active.points.map((value) => ({ x: (value.x - x) / width, y: (value.y - y) / height })) }))
    } else {
      const x = Math.min(active.start.x, next.x); const y = Math.min(active.start.y, next.y)
      const width = Math.max(1, Math.abs(next.x - active.start.x)); const height = Math.max(1, Math.abs(next.y - active.start.y))
      onPreview(replace({ ...item, x, y, width, height, points: item.type === 'line' ? [{ x: (active.start.x - x) / width, y: (active.start.y - y) / height }, { x: (next.x - x) / width, y: (next.y - y) / height }] : undefined }))
    }
  }
  const up = (event: ReactPointerEvent<SVGSVGElement>) => {
    const active = drag.current
    if (!active) return
    drag.current = undefined
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    let next = currentPages.current
    const item = next[pageIndex].annotations.find((value) => value.id === active.original.id)
    if (item && active.kind === 'draw' && item.width < 3 && item.height < 3) next = replace({ ...item, width: Math.min(100, size.width - item.x), height: Math.min(45, size.height - item.y) }, next)
    onCommit(next, active.base)
  }
  return <div className={`pdf-paper tool-${tool}`} style={{ width: size.width * zoom, height: size.height * zoom }}>
    <PdfPageCanvas document={document} page={page} zoom={zoom} />
    <svg ref={svgRef} className="pdf-edit-layer" viewBox={`0 0 ${size.width} ${size.height}`} aria-label="PDF page editor" role="img" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {page.annotations.map((item) => <g key={item.id} className={selectedId === item.id ? 'pdf-object is-selected' : 'pdf-object'} onPointerDown={(event) => startExisting(event, item, 'move')} onDoubleClick={() => { onSelect(item.id); if (item.type === 'text') onEditText() }}>
        <AnnotationShape item={item} />
        <rect x={item.x} y={item.y} width={item.width} height={item.height} fill="transparent" stroke="none" className="pdf-hit-area" />
        {selectedId === item.id && tool === 'select' && <>
          <rect className="pdf-selection" x={item.x - 2} y={item.y - 2} width={item.width + 4} height={item.height + 4} fill="none" stroke="#6366f1" strokeWidth={1.3 / zoom} strokeDasharray={`${4 / zoom} ${3 / zoom}`} pointerEvents="none" />
          <rect x={item.x + item.width - 5 / zoom} y={item.y + item.height - 5 / zoom} width={10 / zoom} height={10 / zoom} fill="#ffffff" stroke="#6366f1" strokeWidth={1 / zoom} className="pdf-resize-handle" onPointerDown={(event) => startExisting(event, item, 'resize')} />
        </>}
      </g>)}
    </svg>
  </div>
}
