import { encodeRaster, lossyRasterFormats, type RasterFormat } from './raster-formats'

export type Size = { width: number; height: number }
export type Point = { x: number; y: number }
export type CropBox = Size & Point
export type CropHandle = 'nw' | 'ne' | 'sw' | 'se'

export const cropRatios = {
  original: 0,
  square: 1,
  portrait: 4 / 5,
  classic: 4 / 3,
  wide: 16 / 9,
  story: 9 / 16,
} as const
export type CropRatio = keyof typeof cropRatios | 'custom'

export type ImageSettings = {
  crop: CropBox
  cropRatio: CropRatio
  width: number
  height: number
  rotation: number
  straighten: number
  flipHorizontal: boolean
  flipVertical: boolean
  brightness: number
  contrast: number
  saturation: number
  hue: number
  grayscale: number
  sepia: number
  watermark: string
  watermarkPosition: 'bottom-right' | 'bottom-left' | 'center'
  watermarkColor: string
  format: RasterFormat
  quality: number
  background: 'transparent' | 'white' | 'black'
  compress: boolean
  targetKB: number
}

export type ImageExport = Size & {
  blob: Blob
  quality: number
}

const MAX_SIDE = 8192
const MAX_PIXELS = 32_000_000

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function fitSize(size: Size, maxWidth = MAX_SIDE, maxHeight = MAX_SIDE, maxPixels = MAX_PIXELS): Size {
  const scale = Math.min(1, maxWidth / size.width, maxHeight / size.height, Math.sqrt(maxPixels / (size.width * size.height)))
  return {
    width: Math.max(1, Math.floor(size.width * scale + 1e-8)),
    height: Math.max(1, Math.floor(size.height * scale + 1e-8)),
  }
}

export function percent(value: number, total: number) {
  return 100 * value / total
}

export function clampCrop(box: CropBox, source: Size): CropBox {
  const width = clamp(Math.round(box.width), 1, source.width)
  const height = clamp(Math.round(box.height), 1, source.height)
  return {
    width, height,
    x: clamp(Math.round(box.x), 0, source.width - width),
    y: clamp(Math.round(box.y), 0, source.height - height),
  }
}

export function presetCrop(source: Size, ratio: number): CropBox {
  if (!ratio) return { x: 0, y: 0, width: source.width, height: source.height }
  const width = Math.min(source.width, source.height * ratio)
  const height = width / ratio
  return clampCrop({ x: (source.width - width) / 2, y: (source.height - height) / 2, width, height }, source)
}

export function drawCrop(start: Point, current: Point, source: Size): CropBox {
  return clampCrop({
    x: Math.min(start.x, current.x),
    y: Math.min(start.y, current.y),
    width: Math.abs(current.x - start.x),
    height: Math.abs(current.y - start.y),
  }, source)
}

export function moveCrop(box: CropBox, delta: Point, source: Size): CropBox {
  return clampCrop({ ...box, x: box.x + delta.x, y: box.y + delta.y }, source)
}

export function resizeCrop(box: CropBox, handle: CropHandle, delta: Point, source: Size): CropBox {
  const left = handle.endsWith('w') ? clamp(box.x + delta.x, 0, box.x + box.width - 1) : box.x
  const top = handle.startsWith('n') ? clamp(box.y + delta.y, 0, box.y + box.height - 1) : box.y
  const right = handle.endsWith('e')
    ? clamp(box.x + box.width + delta.x, box.x + 1, source.width)
    : box.x + box.width
  const bottom = handle.startsWith('s')
    ? clamp(box.y + box.height + delta.y, box.y + 1, source.height)
    : box.y + box.height
  return clampCrop({ x: left, y: top, width: right - left, height: bottom - top }, source)
}

export function defaultImageSettings(source: Size): ImageSettings {
  return {
    crop: presetCrop(source, 0),
    cropRatio: 'original',
    ...fitSize(source),
    rotation: 0,
    straighten: 0,
    flipHorizontal: false,
    flipVertical: false,
    brightness: 100,
    contrast: 100,
    saturation: 100,
    hue: 0,
    grayscale: 0,
    sepia: 0,
    watermark: '',
    watermarkPosition: 'bottom-right',
    watermarkColor: '#ffffff',
    format: 'webp',
    quality: 82,
    background: 'transparent',
    compress: false,
    targetKB: 250,
  }
}

function angleOf(settings: ImageSettings) {
  return (settings.rotation + settings.straighten) * Math.PI / 180
}

export function outputSize(settings: ImageSettings, maxSide = settings.format === 'ico' ? 256 : MAX_SIDE, maxHeight = maxSide): Size {
  const angle = angleOf(settings)
  const cos = Math.abs(Math.cos(angle))
  const sin = Math.abs(Math.sin(angle))
  const bounds = {
    width: Math.ceil(settings.width * cos + settings.height * sin - 1e-8),
    height: Math.ceil(settings.width * sin + settings.height * cos - 1e-8),
  }
  return fitSize(bounds, maxSide, maxHeight)
}

function canvasContext(canvas: HTMLCanvasElement, size: Size) {
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Image processing is unavailable.')
  context.imageSmoothingQuality = 'high'
  return context
}

export function paintOriginal(canvas: HTMLCanvasElement, image: ImageBitmap, size: Size) {
  canvasContext(canvas, size).drawImage(image, 0, 0, size.width, size.height)
}

function paintWatermark(context: CanvasRenderingContext2D, settings: ImageSettings, size: Size) {
  const text = settings.watermark.trim()
  if (!text) return
  const fontSize = Math.max(8, Math.round(Math.min(size.width, size.height) / 18))
  const margin = Math.max(3, Math.round(fontSize * 0.7))
  const center = settings.watermarkPosition === 'center'
  const left = settings.watermarkPosition === 'bottom-left'
  const x = center ? size.width / 2 : left ? margin : size.width - margin
  const y = center ? size.height / 2 : size.height - margin
  const maxWidth = Math.max(1, size.width - 2 * margin)
  context.font = '600 ' + fontSize + 'px system-ui, sans-serif'
  context.textAlign = center ? 'center' : left ? 'left' : 'right'
  context.textBaseline = center ? 'middle' : 'bottom'
  context.lineWidth = Math.max(1, fontSize / 12)
  context.strokeStyle = '#00000087'
  context.fillStyle = settings.watermarkColor
  context.strokeText(text, x, y, maxWidth)
  context.fillText(text, x, y, maxWidth)
}

export function paintEditedImage(canvas: HTMLCanvasElement, image: ImageBitmap, settings: ImageSettings, size: Size) {
  const context = canvasContext(canvas, size)
  const background = settings.background === 'transparent'
    ? settings.format === 'jpg' || settings.format === 'bmp' ? 'white' : null
    : settings.background
  if (background) {
    context.fillStyle = background
    context.fillRect(0, 0, size.width, size.height)
  }
  const angle = angleOf(settings)
  const cos = Math.abs(Math.cos(angle))
  const sin = Math.abs(Math.sin(angle))
  const scale = Math.min(
    size.width / (settings.width * cos + settings.height * sin),
    size.height / (settings.width * sin + settings.height * cos),
  )
  const width = settings.width * scale
  const height = settings.height * scale
  const { crop } = settings
  context.save()
  context.translate(size.width / 2, size.height / 2)
  context.rotate(angle)
  context.scale(settings.flipHorizontal ? -1 : 1, settings.flipVertical ? -1 : 1)
  context.filter = [
    'brightness(' + settings.brightness + '%)',
    'contrast(' + settings.contrast + '%)',
    'saturate(' + settings.saturation + '%)',
    'hue-rotate(' + settings.hue + 'deg)',
    'grayscale(' + settings.grayscale + '%)',
    'sepia(' + settings.sepia + '%)',
  ].join(' ')
  context.drawImage(image, crop.x, crop.y, crop.width, crop.height, -width / 2, -height / 2, width, height)
  context.restore()
  paintWatermark(context, settings, size)
}

export async function prepareImage(
  image: ImageBitmap,
  settings: ImageSettings,
  signal: AbortSignal,
): Promise<ImageExport> {
  let size = outputSize(settings)
  let quality = settings.quality
  const target = settings.compress ? Math.round(settings.targetKB * 1024) : 0
  const lossy = lossyRasterFormats.has(settings.format)
  const canvas = document.createElement('canvas')
  try {
    for (let attempt = 0; attempt < 16; attempt++) {
      signal.throwIfAborted()
      paintEditedImage(canvas, image, settings, size)
      const blob = await encodeRaster(canvas, settings.format, quality / 100)
      signal.throwIfAborted()
      if (!target || blob.size <= target) return { blob, ...size, quality }
      if (lossy && quality > 20) {
        quality = Math.max(20, quality - 16)
        continue
      }
      if (size.width === 1 && size.height === 1) break
      const scale = Math.max(0.25, Math.min(0.82, Math.sqrt(target / blob.size) * 0.93))
      size = {
        width: Math.max(1, Math.floor(size.width * scale)),
        height: Math.max(1, Math.floor(size.height * scale)),
      }
      // Recover some visual detail after reducing resolution.
      if (lossy) quality = Math.min(settings.quality, 54)
    }
    throw new Error('The selected format could not reach that target size. Try a higher limit.')
  } finally {
    canvas.width = 1
    canvas.height = 1
  }
}

export function formatImageBytes(bytes: number) {
  if (bytes < 1024) return bytes.toLocaleString() + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB'
}
