import { PDFDocument, StandardFonts } from 'pdf-lib'
import { openPdf } from '../pdf-tools/services/pdf-renderer'
import { fileStem } from '../../shared/services/file-name'
import { desktop } from '../../shared/services/desktop'
import { canvasBlob, encodeRaster, lossyRasterFormats, type RasterFormat } from './raster-formats'
import { pdfInputLimit, pdfOutputLimit } from './pdf-size'

export type ImageFormat = RasterFormat
export type FileOutput = { name: string; blob: Blob }
export type ImageEdits = {
  width: number
  height: number
  crop: 'original' | 'square' | 'portrait' | 'wide'
  rotation: number
  flip: boolean
  brightness: number
  contrast: number
  saturation: number
}

const maxImagePixels = 32_000_000
const baseName = (name: string) => fileStem(name, 'document')
const normalize = (value: number) => Math.max(1, Math.round(value))

export function dimensions(width: number, height: number, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(width, height))
  return { width: normalize(width * scale), height: normalize(height * scale) }
}

export async function loadImage(file: File) {
  if (file.size > 32 * 1024 * 1024) throw new Error('Choose an image under 32 MB.')
  let image: ImageBitmap
  try { image = await createImageBitmap(file) }
  catch {
    if (!window.omniTool?.tools.convertMedia || !/\.(tiff?|heic|heif|jxl|jp2|qoi|ico)$/i.test(file.name))
      throw new Error('Use a supported image such as PNG, JPEG, WebP, GIF, BMP, AVIF, or TIFF.')
    const { bytes } = await desktop().tools.convertMedia(await file.arrayBuffer(), file.name, {
      format: 'png', quality: 1, maxSide: 5656,
    })
    image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
  }
  if (image.width * image.height > maxImagePixels) {
    image.close()
    throw new Error('Choose an image under 32 megapixels.')
  }
  return image
}

export function cropBox(image: ImageBitmap, crop: ImageEdits['crop']) {
  const ratio = crop === 'square' ? 1 : crop === 'portrait' ? 4 / 5 : crop === 'wide' ? 16 / 9 : image.width / image.height
  const width = Math.min(image.width, image.height * ratio)
  const height = width / ratio
  return { x: (image.width - width) / 2, y: (image.height - height) / 2, width, height }
}

function contextFor(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Image processing is unavailable.')
  return context
}

export function paintImage(canvas: HTMLCanvasElement, image: ImageBitmap, edits: ImageEdits, transparent: boolean) {
  const { width, height, rotation } = edits
  const sideways = rotation % 180 !== 0
  if (width * height > maxImagePixels || width > 8192 || height > 8192)
    throw new Error('Choose an output under 8,192 pixels per side and 32 megapixels.')
  canvas.width = sideways ? height : width
  canvas.height = sideways ? width : height
  const context = contextFor(canvas)
  if (!transparent) {
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate(rotation * Math.PI / 180)
  context.scale(edits.flip ? -1 : 1, 1)
  context.filter = 'brightness(' + edits.brightness + '%) contrast(' + edits.contrast + '%) saturate(' + edits.saturation + '%)'
  context.imageSmoothingQuality = 'high'
  const crop = cropBox(image, edits.crop)
  context.drawImage(image, crop.x, crop.y, crop.width, crop.height, -width / 2, -height / 2, width, height)
}

export async function exportImage(image: ImageBitmap, edits: ImageEdits, format: ImageFormat, quality: number, targetBytes = 0) {
  let size = format === 'ico' ? dimensions(edits.width, edits.height, 256) : { width: edits.width, height: edits.height }
  let currentQuality = quality
  const canvas = document.createElement('canvas')
  try {
    for (let attempt = 0; attempt < 12; attempt++) {
      paintImage(canvas, image, { ...edits, ...size }, format !== 'jpg' && format !== 'bmp')
      const blob = await encodeRaster(canvas, format, currentQuality)
      if (!targetBytes || blob.size <= targetBytes) return { blob, width: canvas.width, height: canvas.height }
      if (size.width === 1 && size.height === 1) break
      // Reduce lossy encoding quality first. Then shrink by the observed size ratio.
      if (lossyRasterFormats.has(format) && currentQuality > 0.52) currentQuality = Math.max(0.5, currentQuality - 0.17)
      else {
        const scale = Math.min(0.86, Math.max(0.28, Math.sqrt(targetBytes / blob.size) * 0.93))
        size = { width: normalize(size.width * scale), height: normalize(size.height * scale) }
      }
    }
    throw new Error('The image could not reach that target. Try a higher byte limit.')
  } finally {
    canvas.width = canvas.height = 1
  }
}

export const originalEdits = (image: ImageBitmap): ImageEdits => ({
  ...dimensions(image.width, image.height, 8192),
  crop: 'original', rotation: 0, flip: false, brightness: 100, contrast: 100, saturation: 100,
})

async function pdfFile(name: string, document: PDFDocument): Promise<FileOutput> {
  const bytes = await document.save()
  if (bytes.byteLength > pdfOutputLimit) throw new Error('Keep the output under 125 MB.')
  return { name, blob: new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }) }
}

export async function imagesToPdf(
  files: File[], options = { quality: 0.9, maxSide: 2400, paper: 'a4' as 'a4' | 'letter' },
): Promise<FileOutput> {
  const pdf = await PDFDocument.create()
  const [paperWidth, paperHeight] = options.paper === 'letter' ? [612, 792] : [595, 842]
  let bytes = 0
  for (const file of files) {
    const image = await loadImage(file)
    try {
      const { blob } = await exportImage(image, { ...originalEdits(image), ...dimensions(image.width, image.height, options.maxSide) }, 'jpg', options.quality)
      bytes += blob.size
      if (bytes > pdfOutputLimit) throw new Error('The PDF is too large. Choose lower resolution or export fewer pages.')
      const picture = await pdf.embedJpg(await blob.arrayBuffer())
      const landscape = image.width > image.height
      const page = pdf.addPage(landscape ? [paperHeight, paperWidth] : [paperWidth, paperHeight])
      const size = picture.scaleToFit(page.getWidth() - 36, page.getHeight() - 36)
      page.drawImage(picture, { ...size, x: (page.getWidth() - size.width) / 2, y: (page.getHeight() - size.height) / 2 })
    } finally { image.close() }
  }
  return pdfFile((files.length === 1 ? baseName(files[0].name) : 'Images') + '.pdf', pdf)
}

function textLines(text: string, limit: number) {
  const lines: string[] = []
  for (const raw of text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) {
    let line = raw
    while (line.length > limit) {
      const end = line.lastIndexOf(' ', limit)
      const at = end > limit / 3 ? end : limit
      lines.push(line.slice(0, at))
      line = line.slice(at).trimStart()
    }
    lines.push(line)
    if (lines.length > 4400) throw new Error('Split the text into smaller files before converting.')
  }
  return lines
}

export async function textToPdf(file: File): Promise<FileOutput> {
  if (file.size > 450_000) throw new Error('Choose a text file under 450 KB.')
  const text = await file.text()
  if (!text.trim()) throw new Error('The text file is empty.')
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Courier)
  const lines = textLines(text, 78)
  let unicode = false
  try { lines.forEach((line) => font.encodeText(line)) } catch { unicode = true }
  for (let start = 0; start < lines.length; start += 46) {
    const page = pdf.addPage([595, 842])
    const items = lines.slice(start, start + 46)
    if (!unicode) {
      items.forEach((line, i) => page.drawText(line, { x: 38, y: 790 - i * 16, font, size: 11 }))
    } else {
      const canvas = document.createElement('canvas')
      canvas.width = 1190
      canvas.height = 1684
      const ctx = contextFor(canvas)
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.font = '22px monospace'
      ctx.fillStyle = '#162033'
      items.forEach((line, i) => ctx.fillText(line, 76, 104 + i * 32, 1040))
      const image = await pdf.embedJpg(await (await canvasBlob(canvas, 'jpg', .9)).arrayBuffer())
      page.drawImage(image, { x: 0, y: 0, width: 595, height: 842 })
      canvas.width = canvas.height = 1
    }
  }
  return pdfFile(baseName(file.name) + '.pdf', pdf)
}

export async function convertPdf(
  file: File, format: ImageFormat | 'txt' | 'pdf', quality: number, maxSide: number,
  onProgress?: (text: string) => void,
): Promise<FileOutput[]> {
  if (file.size > pdfInputLimit) throw new Error('Choose a PDF under 100 MB.')
  const task = openPdf(await file.arrayBuffer())
  const base = baseName(file.name)
  try {
    const original = await task.promise
    const maxPages = format === 'txt' ? 800 : 100
    if (original.numPages > maxPages) throw new Error('This operation supports up to ' + maxPages + ' PDF pages at a time.')
    if (format === 'txt') {
      const segments: string[] = []
      let scalars = 0
      for (let index = 1; index <= original.numPages; index++) {
        onProgress?.('Reading page ' + index + ' of ' + original.numPages)
        const page = await original.getPage(index)
        const content = await page.getTextContent()
        const text = content.items.flatMap((item) => 'str' in item ? [item.str + (item.hasEOL ? '\n' : ' ')] : []).join('').trim()
        scalars += text.length
        if (scalars > pdfOutputLimit / 4) throw new Error('Keep the extracted text under 125 MB.')
        if (text) segments.push(text)
        page.cleanup()
      }
      if (!segments.length) throw new Error('The PDF has no selectable text. Scanned pages need OCR.')
      return [{ name: base + '.txt', blob: new Blob([segments.join('\n\n\f\n\n')], { type: 'text/plain;charset=utf-8' }) }]
    }
    const output: FileOutput[] = []
    const pdf = format === 'pdf' ? await PDFDocument.create() : undefined
    const canvas = document.createElement('canvas')
    let bytes = 0
    try {
      for (let index = 1; index <= original.numPages; index++) {
        onProgress?.('Rendering page ' + index + ' of ' + original.numPages)
        const page = await original.getPage(index)
        const natural = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: maxSide > 0 ? maxSide / Math.max(natural.width, natural.height) : 1 })
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        await page.render({ canvas, viewport, background: 'white' }).promise
        const blob = await encodeRaster(canvas, format === 'pdf' ? 'jpg' : format, quality)
        bytes += blob.size
        if (bytes > pdfOutputLimit) throw new Error('The output is too large. Reduce the image dimensions or quality.')
        if (pdf) {
          const image = await pdf.embedJpg(await blob.arrayBuffer())
          pdf.addPage([natural.width, natural.height]).drawImage(image, { width: natural.width, height: natural.height })
        } else output.push({ name: base + '-page-' + index + '.' + format, blob })
        page.cleanup()
      }
      return pdf ? [await pdfFile(base + '-compressed.pdf', pdf)] : output
    } finally {
      canvas.width = canvas.height = 1
    }
  } finally {
    await task.destroy()
  }
}

export async function rasterPdfForSize(
  file: File, quality: number, maxSide: number, targetBytes = 0, onProgress?: (text: string) => void,
) {
  let smallest: FileOutput | undefined
  let resolution = maxSide
  let detail = quality
  const maxAttempts = targetBytes > 0 ? 4 : 1
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const [output] = await convertPdf(file, 'pdf', detail, resolution, (text) => {
      onProgress?.(attempt ? 'Refining size · ' + text : text)
    })
    if (!smallest || output.blob.size < smallest.blob.size) smallest = output
    if (!targetBytes || output.blob.size <= targetBytes) break
    const scale = Math.max(0.45, Math.min(0.85, Math.sqrt(targetBytes / output.blob.size) * 0.92))
    const nextResolution = Math.max(360, Math.floor(resolution * scale))
    const nextDetail = Math.max(0.2, detail * 0.81)
    if (nextResolution === resolution && nextDetail === detail) break
    resolution = nextResolution
    detail = nextDetail
  }
  if (!smallest) throw new Error('The PDF could not be compressed.')
  return smallest
}
