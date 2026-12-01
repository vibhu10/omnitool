import { desktop } from '../../shared/services/desktop'

export const rasterFormats = ['png', 'jpg', 'webp', 'avif', 'gif', 'bmp', 'tiff', 'ico'] as const
export type RasterFormat = typeof rasterFormats[number]
export type BrowserImageFormat = 'png' | 'jpg' | 'webp'
export const lossyRasterFormats = new Set<RasterFormat>(['jpg', 'webp', 'avif'])

const browserMimes: Record<BrowserImageFormat, string> = {
  png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp',
}

export function canvasBlob(canvas: HTMLCanvasElement, format: BrowserImageFormat, quality: number) {
  const mime = browserMimes[format]
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob?.type === mime) resolve(blob)
      else reject(new Error('This image format could not be exported.'))
    }, mime, quality)
  })
}

function getPixels(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Image processing is unavailable.')
  return context.getImageData(0, 0, canvas.width, canvas.height)
}

// 24-bit, top-down DIB with 4-byte row alignment. BMP readers interpret the
// untagged channels as sRGB. Transparent pixels are flattened onto white.
function bitmap(canvas: HTMLCanvasElement) {
  const { width, height, data } = getPixels(canvas)
  const stride = Math.ceil(width * 3 / 4) * 4
  const buffer = new ArrayBuffer(54 + stride * height)
  const view = new DataView(buffer)
  const bytes = new Uint8Array(buffer)
  view.setUint16(0, 0x4d42, true)
  view.setUint32(2, buffer.byteLength, true)
  view.setUint32(10, 54, true)
  view.setUint32(14, 40, true)
  view.setInt32(18, width, true)
  view.setInt32(22, -height, true)
  view.setUint16(26, 1, true)
  view.setUint16(28, 24, true)
  view.setUint32(34, stride * height, true)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4
      const out = 54 + y * stride + x * 3
      const alpha = data[src + 3]
      bytes[out] = Math.round((data[src + 2] * alpha + 255 * (255 - alpha)) / 255)
      bytes[out + 1] = Math.round((data[src + 1] * alpha + 255 * (255 - alpha)) / 255)
      bytes[out + 2] = Math.round((data[src] * alpha + 255 * (255 - alpha)) / 255)
    }
  }
  return new Blob([buffer], { type: 'image/bmp' })
}

// Baseline little-endian TIFF, RGB with an unassociated alpha channel. Each
// strip is lossless and the image can be decoded by common print tools.
function tiff(canvas: HTMLCanvasElement) {
  const { width, height, data } = getPixels(canvas)
  const tags = 12
  const directoryEnd = 8 + 2 + tags * 12 + 4
  const imageStart = directoryEnd + 8
  const header = new ArrayBuffer(imageStart)
  const view = new DataView(header)
  view.setUint16(0, 0x4949, true)
  view.setUint16(2, 42, true)
  view.setUint32(4, 8, true)
  view.setUint16(8, tags, true)
  const fields = [
    [256, 4, 1, width], [257, 4, 1, height], [258, 3, 4, directoryEnd],
    [259, 3, 1, 1], [262, 3, 1, 2], [273, 4, 1, imageStart], [274, 3, 1, 1],
    [277, 3, 1, 4], [278, 4, 1, height], [279, 4, 1, data.byteLength],
    [284, 3, 1, 1], [338, 3, 1, 2],
  ]
  for (const [index, [tag, type, count, value]] of fields.entries()) {
    const offset = 10 + index * 12
    view.setUint16(offset, tag, true)
    view.setUint16(offset + 2, type, true)
    view.setUint32(offset + 4, count, true)
    view.setUint32(offset + 8, value, true)
  }
  for (let sample = 0; sample < 4; sample++) view.setUint16(directoryEnd + sample * 2, 8, true)
  return new Blob([header, new Uint8Array(data)], { type: 'image/tiff' })
}

async function icon(canvas: HTMLCanvasElement) {
  const scale = Math.min(1, 256 / Math.max(canvas.width, canvas.height))
  const scaled = document.createElement('canvas')
  scaled.width = Math.max(1, Math.round(canvas.width * scale))
  scaled.height = Math.max(1, Math.round(canvas.height * scale))
  const context = scaled.getContext('2d')
  if (!context) throw new Error('Image processing is unavailable.')
  context.imageSmoothingQuality = 'high'
  context.drawImage(canvas, 0, 0, scaled.width, scaled.height)
  const bitmap = await canvasBlob(scaled, 'png', 1)
  const directory = new ArrayBuffer(22)
  const view = new DataView(directory)
  view.setUint16(2, 1, true)
  view.setUint16(4, 1, true)
  view.setUint8(6, scaled.width % 256)
  view.setUint8(7, scaled.height % 256)
  view.setUint16(10, 1, true)
  view.setUint16(12, 32, true)
  view.setUint32(14, bitmap.size, true)
  view.setUint32(18, directory.byteLength, true)
  return new Blob([directory, bitmap], { type: 'image/x-icon' })
}

export async function encodeRaster(canvas: HTMLCanvasElement, format: RasterFormat, quality: number): Promise<Blob> {
  if (format === 'bmp') return bitmap(canvas)
  if (format === 'tiff') return tiff(canvas)
  if (format === 'ico') return icon(canvas)
  if (format === 'avif' || format === 'gif') {
    const original = await canvasBlob(canvas, 'png', 1)
    const result = await desktop().tools.convertMedia(await original.arrayBuffer(), 'image.png', {
      format, quality, maxSide: Math.max(canvas.width, canvas.height),
    })
    return new Blob([result.bytes], { type: result.mime })
  }
  return canvasBlob(canvas, format, quality)
}
