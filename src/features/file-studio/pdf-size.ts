import { PDFDocument, degrees } from 'pdf-lib'

export const pdfInputLimit = 100 * 1024 * 1024
export const pdfOutputLimit = 125 * 1024 * 1024

export async function optimizePdf(bytes: Uint8Array) {
  const document = await PDFDocument.load(bytes, { updateMetadata: false })
  const compact = await document.save({
    useObjectStreams: true, updateFieldAppearances: false, addDefaultPage: false,
  })
  return compact.byteLength < bytes.byteLength ? compact : bytes
}

const pointsPerMillimetre = 72 / 25.4
export type PaperOptions = { widthMM: number; heightMM: number; marginMM: number; matchOrientation: boolean }

export async function resizePdfPages(bytes: Uint8Array, options: PaperOptions) {
  const { widthMM, heightMM, marginMM, matchOrientation } = options
  if (!Number.isFinite(widthMM) || !Number.isFinite(heightMM) || Math.min(widthMM, heightMM) < 10 ||
      Math.max(widthMM, heightMM) > 2000 || !Number.isFinite(marginMM) || marginMM < 0 ||
      marginMM * 2 >= Math.min(widthMM, heightMM)) {
    throw new Error('Choose paper sides between 10 and 2,000 mm and margins that fit the page.')
  }
  const source = await PDFDocument.load(bytes, { updateMetadata: false })
  if (!source.getPageCount() || source.getPageCount() > 300)
    throw new Error('Choose a document with 1 to 300 pages to resize.')
  const output = await PDFDocument.create()
  const title = source.getTitle()
  if (title) output.setTitle(title)
  const margin = marginMM * pointsPerMillimetre
  for (const page of source.getPages()) {
    const { x, y, width, height } = page.getCropBox()
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0)
      throw new Error('The source PDF has an invalid page size.')
    const rotation = ((page.getRotation().angle % 360) + 360) % 360
    if (rotation % 90 !== 0) throw new Error('The source PDF has an unsupported page rotation.')
    const sideways = rotation === 90 || rotation === 270
    const contentWidth = sideways ? height : width
    const contentHeight = sideways ? width : height
    const sourceLandscape = contentWidth > contentHeight
    const swap = matchOrientation && sourceLandscape !== (widthMM > heightMM)
    const paperWidth = (swap ? heightMM : widthMM) * pointsPerMillimetre
    const paperHeight = (swap ? widthMM : heightMM) * pointsPerMillimetre
    const resized = output.addPage([paperWidth, paperHeight])
    if (!page.node.Contents()) continue
    const embedded = await output.embedPage(page, { left: x, bottom: y, right: x + width, top: y + height })
    const scale = Math.min((paperWidth - margin * 2) / contentWidth, (paperHeight - margin * 2) / contentHeight)
    const left = (paperWidth - contentWidth * scale) / 2
    const bottom = (paperHeight - contentHeight * scale) / 2
    const originX = left + (rotation === 180 ? width * scale : rotation === 270 ? height * scale : 0)
    const originY = bottom + (rotation === 90 ? width * scale : rotation === 180 ? height * scale : 0)
    resized.drawPage(embedded, { x: originX, y: originY, xScale: scale, yScale: scale, rotate: degrees(-rotation) })
  }
  return output.save({ useObjectStreams: true })
}
