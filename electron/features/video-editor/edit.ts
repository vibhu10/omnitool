import type { VideoEditRequest, VideoSource } from '../../../src/shared/types/video-editor'

function numeric(value: unknown, min: number, max: number, label: string) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    throw new Error(`Invalid ${label}.`)
  return value
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid video edit request.')
  return value as Record<string, unknown>
}
function identifier(value: unknown) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(value)) throw new Error('Invalid video identifier.')
  return value
}

export function validateVideoEdit(input: unknown, source: VideoSource): VideoEditRequest {
  const value = object(input)
  if (!Array.isArray(value.segments) || !value.segments.length || value.segments.length > 30)
    throw new Error('Keep between 1 and 30 video segments.')
  const segments = value.segments.map((input) => {
    const segment = object(input)
    const start = numeric(segment.start, 0, source.duration, 'segment start')
    const end = numeric(segment.end, 0, source.duration + 0.05, 'segment end')
    if (end - start < 0.05) throw new Error('Each video segment must be at least 0.05 seconds long.')
    return { start, end: Math.min(end, source.duration) }
  })
  const duration = segments.reduce((total, segment) => total + segment.end - segment.start, 0)
  if (!Array.isArray(value.overlays) || value.overlays.length > 30) throw new Error('Use up to 30 text overlays.')
  const overlays = value.overlays.map((input) => {
    const overlay = object(input)
    if (typeof overlay.text !== 'string' || !overlay.text.trim() || overlay.text.length > 1000)
      throw new Error('Text overlays must contain 1–1000 characters.')
    if (typeof overlay.color !== 'string' || !/^#[a-f0-9]{6}$/i.test(overlay.color)) throw new Error('Choose a valid text color.')
    if (typeof overlay.background !== 'boolean') throw new Error('Invalid text background.')
    const start = numeric(overlay.start, 0, duration, 'text start')
    const end = numeric(overlay.end, 0, duration, 'text end')
    if (end <= start) throw new Error('Text end must be after its start.')
    return { id: identifier(overlay.id), text: overlay.text, x: numeric(overlay.x, 0, 100, 'text X position'), y: numeric(overlay.y, 0, 100, 'text Y position'), start, end, fontSize: numeric(overlay.fontSize, 8, 200, 'text size'), color: overlay.color, background: overlay.background }
  })
  let images: VideoEditRequest['images']
  if (value.images !== undefined) {
    if (!Array.isArray(value.images) || value.images.length > 5) throw new Error('Use up to 5 image overlays.')
    images = value.images.map((input) => {
      const image = object(input)
      if (typeof image.dataUrl !== 'string' || image.dataUrl.length > 12_000_000 || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(image.dataUrl)) throw new Error('Choose a PNG or JPEG image under 8 MB.')
      if (typeof image.name !== 'string' || image.name.length > 200) throw new Error('Invalid image name.')
      const start = numeric(image.start, 0, duration, 'image start')
      const end = numeric(image.end, 0, duration, 'image end')
      if (end <= start) throw new Error('Image end must be after its start.')
      return { id: identifier(image.id), name: image.name, dataUrl: image.dataUrl, x: numeric(image.x, 0, 100, 'image X'), y: numeric(image.y, 0, 100, 'image Y'), width: numeric(image.width, 1, 100, 'image width'), opacity: numeric(image.opacity, 0.01, 1, 'image opacity'), start, end }
    })
  }
  if (![0, 90, 180, 270].includes(Number(value.rotation))) throw new Error('Invalid video rotation.')
  if (!['original', '1080p', '720p'].includes(String(value.resolution))) throw new Error('Invalid export resolution.')
  if (!['mp4', 'webm'].includes(String(value.format))) throw new Error('Choose MP4 or WebM.')
  const cropInput = object(value.crop)
  const crop = { x: numeric(cropInput.x, 0, 99, 'crop X'), y: numeric(cropInput.y, 0, 99, 'crop Y'), width: numeric(cropInput.width, 1, 100, 'crop width'), height: numeric(cropInput.height, 1, 100, 'crop height') }
  if (crop.x + crop.width > 100.01 || crop.y + crop.height > 100.01) throw new Error('Crop must stay within the video frame.')
  return { jobId: identifier(value.jobId), sourceId: identifier(value.sourceId), segments, overlays, ...(images === undefined ? {} : { images }), rotation: Number(value.rotation) as VideoEditRequest['rotation'], crop, resolution: value.resolution as VideoEditRequest['resolution'], volume: numeric(value.volume, 0, 2, 'volume'), format: value.format as VideoEditRequest['format'] }
}

/** Text lives in private temporary files, never in an FFmpeg filter expression. */
export function buildVideoFilters(request: VideoEditRequest, source: VideoSource, textFiles: string[], fontFile?: string) {
  const quotePath = (value: string) => value.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "'\\''")
  const filters: string[] = []
  request.segments.forEach((segment, index) => {
    filters.push(`[0:v:0]trim=start=${segment.start}:end=${segment.end},setpts=PTS-STARTPTS[v${index}]`)
    if (source.hasAudio && request.volume > 0) filters.push(`[0:a:0]atrim=start=${segment.start}:end=${segment.end},asetpts=PTS-STARTPTS[a${index}]`)
  })
  const audio = source.hasAudio && request.volume > 0
  const joins = request.segments.map((_, index) => `[v${index}]${audio ? `[a${index}]` : ''}`).join('')
  filters.push(`${joins}concat=n=${request.segments.length}:v=1:a=${audio ? 1 : 0}[joined]${audio ? '[joinedAudio]' : ''}`)
  const video: string[] = []
  const even = (value: number) => Math.max(2, Math.floor(value / 2) * 2)
  const crop = request.crop
  if (crop.x || crop.y || crop.width < 100 || crop.height < 100)
    video.push(`crop=${even(source.width * crop.width / 100)}:${even(source.height * crop.height / 100)}:${Math.floor(source.width * crop.x / 100)}:${Math.floor(source.height * crop.y / 100)}`)
  if (request.rotation === 90) video.push('transpose=clock')
  if (request.rotation === 180) video.push('hflip,vflip')
  if (request.rotation === 270) video.push('transpose=cclock')
  if (request.resolution !== 'original') {
    const height = request.resolution === '1080p' ? 1080 : 720
    video.push(`scale=w='min(iw,${height * 16 / 9})':h='min(ih,${height})':force_original_aspect_ratio=decrease:force_divisible_by=2`)
  }
  video.push('scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1')
  filters.push(`[joined]${video.join(',')}[framed]`)
  let last = 'framed'
  let outputWidth = even(source.width * crop.width / 100)
  let outputHeight = even(source.height * crop.height / 100)
  if (request.rotation === 90 || request.rotation === 270) [outputWidth, outputHeight] = [outputHeight, outputWidth]
  if (request.resolution !== 'original') {
    const height = request.resolution === '1080p' ? 1080 : 720
    const ratio = Math.min(1, height * 16 / 9 / outputWidth, height / outputHeight)
    outputWidth = even(outputWidth * ratio)
    outputHeight = even(outputHeight * ratio)
  }
  const images = request.images ?? []
  images.forEach((image, index) => {
    filters.push(`[${index + 1}:v:0]scale=${even(outputWidth * image.width / 100)}:-1,format=rgba,colorchannelmixer=aa=${image.opacity}[image${index}]`)
    filters.push(`[${last}][image${index}]overlay=x=(main_w-overlay_w)*${image.x / 100}:y=(main_h-overlay_h)*${image.y / 100}:shortest=1:enable='between(t,${image.start},${image.end})'[imageOutput${index}]`)
    last = `imageOutput${index}`
  })
  const captions: string[] = []
  request.overlays.forEach((overlay, index) => {
    const font = fontFile ? `fontfile='${quotePath(fontFile)}':` : 'font=Sans:'
    captions.push(`drawtext=${font}textfile='${quotePath(textFiles[index])}':expansion=none:fontcolor=${overlay.color.slice(1)}:fontsize=${overlay.fontSize}:x=(w-text_w)*${overlay.x / 100}:y=(h-text_h)*${overlay.y / 100}:box=${overlay.background ? 1 : 0}:boxcolor=black@0.55:boxborderw=12:enable='between(t,${overlay.start},${overlay.end})'`)
  })
  filters.push(`[${last}]${captions.length ? captions.join(',') : 'null'}[video]`)
  if (audio) filters.push(`[joinedAudio]volume=${request.volume}[audio]`)
  return { filter: filters.join(';'), audio, duration: request.segments.reduce((total, segment) => total + segment.end - segment.start, 0) }
}
