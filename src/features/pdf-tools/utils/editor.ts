import type { PdfAnnotation, PdfEditorPage, PdfRotation } from '../../../shared/types/pdf-editor'
import { AnnotationMode, type PDFDocumentProxy } from 'pdfjs-dist'

export function displayedSize(page: Pick<PdfEditorPage, 'width' | 'height' | 'rotation'>) {
  return page.rotation % 180 ? { width: page.height, height: page.width } : { width: page.width, height: page.height }
}

export function rotateEditorPage(page: PdfEditorPage): PdfEditorPage {
  const { height } = displayedSize(page)
  return {
    ...page,
    rotation: ((page.rotation + 90) % 360) as PdfRotation,
    annotations: page.annotations.map((item) => ({ ...item, x: height - item.y - item.height, y: item.x, width: item.height, height: item.width, rotation: (((item.rotation ?? 0) + 90) % 360) as PdfRotation })),
  }
}

export function wrapPdfText(text: string, width: number, fontSize: number, measure?: (value: string) => number) {
  if (!measure && typeof document !== 'undefined') {
    const context = document.createElement('canvas').getContext('2d')
    if (context) { context.font = `${fontSize}px Arial, sans-serif`; measure = (value) => context.measureText(value).width }
  }
  const lines: string[] = []
  const fits = (value: string) => (measure ? measure(value) : value.length * fontSize * 0.54) <= width
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const character of Array.from(paragraph)) {
      if (line && !fits(line + character)) { lines.push(line); line = character }
      else line += character
    }
    lines.push(line)
  }
  return lines
}

export function annotationLocalSize(item: PdfAnnotation) {
  return (item.rotation ?? 0) % 180 ? { width: item.height, height: item.width } : { width: item.width, height: item.height }
}

function imageFromDataUrl(value: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('An added image could not be decoded. Remove it and add it again.'))
    image.src = value
  })
}

export async function renderAnnotationLayer(page: PdfEditorPage): Promise<ArrayBuffer | undefined> {
  if (!page.annotations.length) return undefined
  const size = displayedSize(page)
  const scale = Math.min(2, 4096 / Math.max(size.width, size.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(size.width * scale))
  canvas.height = Math.max(1, Math.ceil(size.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Annotation rendering is unavailable.')
  context.scale(scale, scale)
  for (const item of page.annotations) {
    const local = annotationLocalSize(item)
    context.save()
    context.translate(item.x + item.width / 2, item.y + item.height / 2)
    context.rotate((item.rotation ?? 0) * Math.PI / 180)
    context.translate(-local.width / 2, -local.height / 2)
    context.globalAlpha = item.opacity
    context.strokeStyle = item.color
    context.fillStyle = item.fill
    context.lineWidth = item.strokeWidth
    context.lineCap = 'round'
    context.lineJoin = 'round'
    if (item.type === 'text') {
      if (item.replacement) {
        context.fillStyle = item.fill === 'transparent' ? '#ffffff' : item.fill
        context.fillRect(-1.5, -1.5, local.width + 3, local.height + 3)
      }
      context.fillStyle = item.color
      const fontSize = item.fontSize ?? 16
      context.font = `${fontSize}px Arial, sans-serif`
      context.textBaseline = 'top'
      wrapPdfText(item.text ?? '', local.width, fontSize, (text) => context.measureText(text).width).forEach((line, index) => context.fillText(line, 0, index * fontSize * 1.25))
    } else if (item.type === 'image' || item.type === 'signature') {
      if (item.image) context.drawImage(await imageFromDataUrl(item.image), 0, 0, local.width, local.height)
    } else if (item.type === 'rectangle' || item.type === 'highlight') {
      if (item.fill !== 'transparent') context.fillRect(0, 0, local.width, local.height)
      if (item.type === 'rectangle') context.strokeRect(0, 0, local.width, local.height)
    } else if (item.type === 'ellipse') {
      context.beginPath()
      context.ellipse(local.width / 2, local.height / 2, local.width / 2, local.height / 2, 0, 0, Math.PI * 2)
      if (item.fill !== 'transparent') context.fill()
      context.stroke()
    } else {
      const points = item.points?.length ? item.points : [{ x: 0, y: 0 }, { x: 1, y: 1 }]
      context.beginPath()
      points.forEach((point, index) => { const x = point.x * local.width; const y = point.y * local.height; if (index) context.lineTo(x, y); else context.moveTo(x, y) })
      context.stroke()
    }
    context.restore()
  }
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Could not render annotations.')), 'image/png'))
  const result = await blob.arrayBuffer()
  canvas.width = 1
  canvas.height = 1
  return result
}

/** A replacement page contains visible pixels only, so covered original text is
 * not accidentally retained as hidden searchable content in the edited copy. */
export async function renderReplacedPage(document: PDFDocumentProxy, page: PdfEditorPage, formValues: Record<string, string | boolean | string[]>) {

  const size = displayedSize(page)
  const scale = Math.min(2, 4096 / Math.max(size.width, size.height))
  const canvas = window.document.createElement('canvas')
  canvas.width = Math.ceil(size.width * scale)
  canvas.height = Math.ceil(size.height * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Page flattening is unavailable.')
  const fields = await document.getFieldObjects()
  for (const [name, value] of Object.entries(formValues)) {
    for (const field of fields?.[name] ?? []) {
      if ('id' in field && typeof field.id === 'string') document.annotationStorage.setValue(field.id, { value })
    }
  }
  if (page.sourceIndex !== null) {
    const source = await document.getPage(page.sourceIndex + 1)
    await source.render({ canvas, canvasContext: context, viewport: source.getViewport({ scale, rotation: page.rotation }), annotationMode: AnnotationMode.ENABLE_STORAGE }).promise
  } else { context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height) }
  const layer = await renderAnnotationLayer(page)
  if (layer) {
    const objectUrl = URL.createObjectURL(new Blob([layer], { type: 'image/png' }))
    try { context.drawImage(await imageFromDataUrl(objectUrl), 0, 0, canvas.width, canvas.height) }
    finally { URL.revokeObjectURL(objectUrl) }
  }
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Could not flatten the edited page.')), 'image/png'))
  const result = await blob.arrayBuffer()
  canvas.width = 1; canvas.height = 1
  return result
}
