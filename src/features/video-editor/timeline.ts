import type { VideoClipLook, VideoEditRequest, VideoEffects, VideoLookKind, VideoMotion, VideoMotionKind, VideoSegment, VideoSource, VideoTransition } from '../../shared/types/video-editor'

export const defaultEffects = { brightness: 0, contrast: 1, saturation: 1 }

const looks: Record<VideoLookKind, VideoEffects> = {
  vivid: { brightness: 0.018, contrast: 1.13, saturation: 1.45 },
  mono: { brightness: 0, contrast: 1.08, saturation: 0 },
  vintage: { brightness: 0.077, contrast: 0.86, saturation: 0.64 },
  muted: { brightness: 0.01, contrast: 0.94, saturation: 0.48 },
  bright: { brightness: 0.09, contrast: 1.07, saturation: 1.12 },
  dramatic: { brightness: -0.04, contrast: 1.36, saturation: 0.91 },
}

export function clipLookEffects(base: VideoEffects | undefined, look: VideoClipLook | undefined) {
  const global = base ?? defaultEffects
  if (!look) return global
  const preset = looks[look.kind]
  return {
    brightness: global.brightness + preset.brightness * look.strength,
    contrast: global.contrast * (1 + (preset.contrast - 1) * look.strength),
    saturation: global.saturation * (1 + (preset.saturation - 1) * look.strength),
  }
}

type MotionPoint = [x: number, y: number, zoomFactor: number]
const motionPaths: Record<VideoMotionKind, [MotionPoint, MotionPoint]> = {
  'zoom-in': [[0.5, 0.5, 0], [0.5, 0.5, 1]],
  'zoom-out': [[0.5, 0.5, 1], [0.5, 0.5, 0]],
  'pan-left': [[0.9, 0.5, 1], [0.1, 0.5, 1]],
  'pan-right': [[0.1, 0.5, 1], [0.9, 0.5, 1]],
  'pan-up': [[0.5, 0.9, 1], [0.5, 0.1, 1]],
  'pan-down': [[0.5, 0.1, 1], [0.5, 0.9, 1]],
  'ken-burns': [[0.18, 0.68, 0.2], [0.82, 0.32, 1]],
}

export function clipMotionPath(motion: VideoMotion) {
  const [start, end] = motionPaths[motion.kind]
  const pose = ([x, y, zoom]: MotionPoint) => ({ x, y, scale: 1 + zoom * (motion.scale - 1) })
  return { start: pose(start), end: pose(end) }
}

export function clipMotionDuration(segment: VideoSegment) {
  const duration = segmentDuration(segment)
  return Math.min(duration, segment.motion?.duration ?? duration)
}

/** Convert the same viewport used by the native exporter to CSS translation in frame percentages. */
export function clipMotionTransform(segment: VideoSegment, elapsedOutputSeconds: number) {
  if (!segment.motion) return { x: 0, y: 0, scale: 1 }
  const { start, end } = clipMotionPath(segment.motion)
  const ratio = Math.min(1, Math.max(0, elapsedOutputSeconds / clipMotionDuration(segment)))
  const progress = ratio * ratio * (3 - 2 * ratio)
  const scale = start.scale + (end.scale - start.scale) * progress
  const position = (from: number, to: number) => (0.5 - (from + (to - from) * progress)) * (scale - 1) * 100
  return { x: position(start.x, end.x), y: position(start.y, end.y), scale }
}

type TransitionPreview = {
  outgoingOpacity: number
  incomingOpacity: number
  incomingClipPath?: string
  incomingMaskImage?: string
  incomingTranslate?: string
  outgoingTranslate?: string
  backgroundColor?: string
}

export function transitionPreview(kind: VideoTransition['kind'] | undefined, progress: number): TransitionPreview {
  const blend = Math.max(0, Math.min(1, progress))
  const reveal = 100 * blend
  const remaining = 100 - reveal
  const base = { outgoingOpacity: 1, incomingOpacity: blend > 0 ? 1 : 0 }
  switch (kind) {
    case 'dip-black':
    case 'dip-white':
      return {
        outgoingOpacity: Math.max(0, 1 - blend * 2),
        incomingOpacity: Math.max(0, blend * 2 - 1),
        backgroundColor: kind === 'dip-white' ? '#fff' : '#000',
      }
    case 'wipe-left':
      return { ...base, incomingClipPath: `inset(0 0 0 ${remaining}%)` }
    case 'wipe-right':
      return { ...base, incomingClipPath: `inset(0 ${remaining}% 0 0)` }
    case 'wipe-up':
      return { ...base, incomingClipPath: `inset(${remaining}% 0 0 0)` }
    case 'wipe-down':
      return { ...base, incomingClipPath: `inset(0 0 ${remaining}% 0)` }
    case 'slide-left':
      return { ...base, incomingTranslate: `${remaining}% 0`, outgoingTranslate: `${-reveal}% 0` }
    case 'slide-right':
      return { ...base, incomingTranslate: `${-remaining}% 0`, outgoingTranslate: `${reveal}% 0` }
    case 'iris-open':
      return { ...base, incomingMaskImage: `radial-gradient(circle farthest-corner, #000 ${300 * blend - 150}%, transparent ${300 * blend - 50}%)` }
    case 'iris-close':
      return { ...base, incomingMaskImage: `radial-gradient(circle farthest-corner, transparent ${150 - 300 * blend}%, #000 ${250 - 300 * blend}%)` }
    default:
      return { ...base, incomingOpacity: kind === 'crossfade' ? blend : 0 }
  }
}

export function segmentDuration(segment: VideoSegment) {
  return (segment.end - segment.start) / (segment.speed ?? 1)
}

export function timelineDuration(segments: VideoSegment[]) {
  return segments.reduce((duration, segment, index) => duration + segmentDuration(segment) - transitionDuration(segments, index), 0)
}

export function transitionDuration(segments: VideoSegment[], index: number) {
  const clip = segments[index]
  const next = segments[index + 1]
  return clip?.transition && next
    ? Math.min(clip.transition.duration, segmentDuration(clip) / 2, segmentDuration(next) / 2)
    : 0
}

export function timelineOffsets(segments: VideoSegment[]) {
  let offset = 0
  return segments.map((clip, index) => {
    const start = offset
    offset += segmentDuration(clip) - transitionDuration(segments, index)
    return start
  })
}

export function clipAtTime(segments: VideoSegment[], time: number) {
  const position = Math.max(0, time)
  const offsets = timelineOffsets(segments)
  for (let index = segments.length - 1; index >= 0; index--) {
    if (position < offsets[index]) continue
    const clip = segments[index]
    const elapsed = Math.min(segmentDuration(clip), position - offsets[index])
    return { index, sourceTime: clip.start + elapsed * (clip.speed ?? 1) }
  }
  return undefined
}

export function fadeDuration(segment: VideoSegment, fade: number | undefined) {
  return Math.min(fade ?? 0, segmentDuration(segment) / 2)
}

export function previewOpacity(segment: VideoSegment, sourceTime: number) {
  const duration = segmentDuration(segment)
  const elapsed = (sourceTime - segment.start) / (segment.speed ?? 1)
  const fadeIn = fadeDuration(segment, segment.fadeIn)
  const fadeOut = fadeDuration(segment, segment.fadeOut)
  return Math.max(0, Math.min(1, fadeIn ? elapsed / fadeIn : 1, fadeOut ? (duration - elapsed) / fadeOut : 1))
}

export function timecode(seconds: number) {
  const centiseconds = Math.round(Math.max(0, seconds) * 100)
  const minutes = Math.floor(centiseconds / 6000)
  const remainder = (centiseconds % 6000) / 100
  return String(minutes).padStart(2, '0') + ':' + remainder.toFixed(2).padStart(5, '0')
}

export function evenDimension(value: number) {
  return Math.max(2, Math.floor(value / 2) * 2)
}

const aspectRatios = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1 }
const resolutionHeights = { '2160p': 2160, '1080p': 1080, '720p': 720, '480p': 480 }

export function outputDimensions(edit: Pick<VideoEditRequest, 'aspectRatio' | 'crop' | 'rotation' | 'resolution'>, source: VideoSource) {
  let width = evenDimension(source.width * edit.crop.width / 100)
  let height = evenDimension(source.height * edit.crop.height / 100)
  if (edit.rotation === 90 || edit.rotation === 270) [width, height] = [height, width]
  if (edit.aspectRatio && edit.aspectRatio !== 'original') {
    const aspect = aspectRatios[edit.aspectRatio]
    const longSide = Math.max(width, height)
    width = evenDimension(aspect >= 1 ? longSide : longSide * aspect)
    height = evenDimension(aspect <= 1 ? longSide : longSide / aspect)
  }
  if (edit.resolution !== 'original') {
    const limit = resolutionHeights[edit.resolution]
    const portrait = height > width
    const scale = Math.min(1, (portrait ? limit : limit * 16 / 9) / width, (portrait ? limit * 16 / 9 : limit) / height)
    width = evenDimension(width * scale)
    height = evenDimension(height * scale)
  }
  return { width, height }
}
