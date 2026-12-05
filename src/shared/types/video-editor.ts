export interface VideoSource {
  id: string
  name: string
  url: string
  duration: number
  width: number
  height: number
  hasAudio: boolean
  size: number
  kind?: 'video' | 'audio'
  hasAlpha?: boolean
}
export const videoTransitionOptions = [
  { kind: 'crossfade', label: 'Cross dissolve' },
  { kind: 'dip-black', label: 'Dip to black' },
  { kind: 'dip-white', label: 'Dip to white' },
  { kind: 'wipe-left', label: 'Wipe left' },
  { kind: 'wipe-right', label: 'Wipe right' },
  { kind: 'wipe-up', label: 'Wipe up' },
  { kind: 'wipe-down', label: 'Wipe down' },
  { kind: 'slide-left', label: 'Push left' },
  { kind: 'slide-right', label: 'Push right' },
  { kind: 'iris-open', label: 'Iris open' },
  { kind: 'iris-close', label: 'Iris close' },
  { kind: 'slide-up', label: 'Push up' },
  { kind: 'slide-down', label: 'Push down' },
  { kind: 'cover-left', label: 'Cover left' },
  { kind: 'cover-right', label: 'Cover right' },
  { kind: 'cover-up', label: 'Cover up' },
  { kind: 'cover-down', label: 'Cover down' },
  { kind: 'reveal-left', label: 'Reveal left' },
  { kind: 'reveal-right', label: 'Reveal right' },
  { kind: 'reveal-up', label: 'Reveal up' },
  { kind: 'reveal-down', label: 'Reveal down' },
  { kind: 'curtain-open', label: 'Curtain open' },
  { kind: 'curtain-close', label: 'Curtain close' },
  { kind: 'shutter-open', label: 'Shutter open' },
  { kind: 'shutter-close', label: 'Shutter close' },
  { kind: 'soft-left', label: 'Soft wipe left' },
  { kind: 'soft-right', label: 'Soft wipe right' },
  { kind: 'soft-up', label: 'Soft wipe up' },
  { kind: 'soft-down', label: 'Soft wipe down' },
  { kind: 'zoom-dissolve', label: 'Zoom dissolve' },
  { kind: 'blur-dissolve', label: 'Blur dissolve' },
  { kind: 'fast-dissolve', label: 'Fast dissolve' },
  { kind: 'slow-dissolve', label: 'Slow dissolve' },
] as const
export type VideoTransition = { kind: typeof videoTransitionOptions[number]['kind']; duration: number }
export function isProTransition(kind: VideoTransition['kind']) {
  return !['crossfade', 'dip-black', 'wipe-left', 'slide-up', 'soft-left'].includes(kind)
}

export function usesProVideoEffects(edit: Pick<VideoEditRequest, 'segments' | 'videoLayers'>) {
  return edit.segments.some((clip, index) => clip.motion || clip.look || clip.speedCurve || clip.effect ||
    (index < edit.segments.length - 1 && clip.transition && isProTransition(clip.transition.kind))) ||
    !!edit.videoLayers?.length
}

export const videoMotionOptions = [
  { kind: 'zoom-in', label: 'Zoom in' },
  { kind: 'zoom-out', label: 'Zoom out' },
  { kind: 'pan-left', label: 'Pan left' },
  { kind: 'pan-right', label: 'Pan right' },
  { kind: 'pan-up', label: 'Pan up' },
  { kind: 'pan-down', label: 'Pan down' },
  { kind: 'ken-burns', label: 'Ken Burns' },
] as const
export type VideoMotionKind = typeof videoMotionOptions[number]['kind']
export type VideoMotion = { kind: VideoMotionKind; scale: number; duration?: number }

export const videoLookOptions = [
  { kind: 'vivid', label: 'Vivid' },
  { kind: 'mono', label: 'Black and white' },
  { kind: 'vintage', label: 'Vintage' },
  { kind: 'muted', label: 'Muted' },
  { kind: 'bright', label: 'Bright' },
  { kind: 'dramatic', label: 'Dramatic' },
  { kind: 'matte', label: 'Matte' },
  { kind: 'high-key', label: 'High key' },
  { kind: 'low-key', label: 'Low key' },
  { kind: 'documentary', label: 'Documentary' },
] as const
export type VideoLookKind = typeof videoLookOptions[number]['kind']
export type VideoClipLook = { kind: VideoLookKind; strength: number }

export const videoEasingOptions = ['linear', 'ease-in', 'ease-out', 'ease-in-out', 'hold'] as const
export type VideoEasing = typeof videoEasingOptions[number]
export type VideoPose = { x: number; y: number; scale: number; rotation: number }
export type VideoKeyframe = VideoPose & { time: number; easing: VideoEasing }

export const videoSpeedCurves = [
  { kind: 'accelerate', label: 'Accelerate', points: [0.45, 0.7, 1.2, 2.25] },
  { kind: 'decelerate', label: 'Decelerate', points: [2.25, 1.2, 0.7, 0.45] },
  { kind: 'impact', label: 'Impact', points: [1, 2.8, 0.35, 1] },
  { kind: 'montage', label: 'Montage', points: [2.2, 0.5, 0.5, 2.2] },
  { kind: 'pulse', label: 'Pulse', points: [0.5, 2.5, 2.5, 0.5] },
] as const
export type VideoSpeedCurve = [number, number, number, number]

export const videoEffectOptions = [
  { kind: 'soft-focus', label: 'Soft focus' },
  { kind: 'sepia', label: 'Sepia' },
  { kind: 'hue-shift', label: 'Hue shift' },
  { kind: 'negative', label: 'Negative' },
] as const
export type VideoClipEffect = { kind: typeof videoEffectOptions[number]['kind']; strength: number }

export interface VideoSegment {
  start: number
  end: number
  id?: string
  sourceId?: string
  speed?: number
  volume?: number
  fadeIn?: number
  fadeOut?: number
  transition?: VideoTransition
  motion?: VideoMotion
  look?: VideoClipLook
  keyframes?: VideoKeyframe[]
  speedCurve?: VideoSpeedCurve
  speedRange?: [number, number]
  effect?: VideoClipEffect
}
export type VideoAspectRatio = 'original' | '16:9' | '9:16' | '1:1'
export type VideoResolution = 'original' | '2160p' | '1080p' | '720p' | '480p'
export type VideoQuality = 'compact' | 'balanced' | 'high'
export type VideoFrameRate = 24 | 25 | 30 | 50 | 60
export type VideoEffects = { brightness: number; contrast: number; saturation: number }
export const maxVideoTextLayers = 240
export const maxAutoCaptionSeconds = 300
export const maxPersonCutoutSeconds = 60
export const maxMotionTrackSeconds = 10
export const maxMotionTrackPoints = 81
export interface MotionPoint { time: number; x: number; y: number }
export interface MotionTrack { points: MotionPoint[]; lost: boolean }
export interface VideoCaption { text: string; start: number; end: number }
export const videoLayerAnimationOptions = [
  { kind: 'fade', label: 'Fade' }, { kind: 'slide-up', label: 'Slide up' }, { kind: 'slide-down', label: 'Slide down' },
  { kind: 'slide-left', label: 'Slide left' }, { kind: 'slide-right', label: 'Slide right' },
] as const
type VideoLayerAnimationKind = typeof videoLayerAnimationOptions[number]['kind']
export interface VideoLayerAnimation {
  enter?: VideoLayerAnimationKind
  exit?: VideoLayerAnimationKind
  duration: number
}

export interface VideoTextOverlay {
  id: string
  text: string
  x: number
  y: number
  start: number
  end: number
  fontSize: number
  color: string
  background: boolean
  animation?: VideoLayerAnimation
  tracking?: MotionPoint[]
}
export interface VideoVisualLayer {
  id: string
  name: string
  x: number
  y: number
  width: number
  start: number
  end: number
  opacity: number
  animation?: VideoLayerAnimation
  tracking?: MotionPoint[]
}
export interface VideoImageOverlay extends VideoVisualLayer {
  dataUrl: string
}
export interface VideoPictureOverlay extends VideoVisualLayer {
  sourceId: string
  inPoint: number
}
export interface VideoSoundtrack {
  id: string
  sourceId: string
  start: number
  end: number
  offset: number
  volume: number
  fadeIn?: number
  fadeOut?: number
}
export interface VideoEditRequest {
  jobId: string
  sourceId: string
  segments: VideoSegment[]
  overlays: VideoTextOverlay[]
  images?: VideoImageOverlay[]
  videoLayers?: VideoPictureOverlay[]
  soundtracks?: VideoSoundtrack[]
  rotation: 0 | 90 | 180 | 270
  crop: { x: number; y: number; width: number; height: number }
  resolution: VideoResolution
  aspectRatio?: VideoAspectRatio
  quality?: VideoQuality
  frameRate?: VideoFrameRate
  effects?: VideoEffects
  volume: number
  format: 'mp4' | 'webm'
}
export interface VideoExportProgress {
  jobId: string
  progress: number
  status: 'encoding' | 'complete' | 'cancelled' | 'error'
  message?: string
}
export interface VideoExportResult { id: string; path: string; duration: number; size: number }
export type TimelineAnalysisRequest = { edit: VideoEditRequest; start: number; end: number }
export type TrackMotionRequest = TimelineAnalysisRequest & { x: number; y: number }
export type CutoutRequest = { jobId: string; sourceId: string; start: number; end: number; background: 'transparent' | string }
export interface VideoEditorApi {
  openRecording(fileName: string): Promise<VideoSource>
  importVideo(): Promise<VideoSource | null>
  importVideos(): Promise<VideoSource[]>
  importAudio(): Promise<VideoSource | null>
  openProject(): Promise<import('./video-project').OpenedVideoProject | null>
  saveProject(edit: import('./video-project').SavedVideoEdit): Promise<string | null>
  release(id: string): Promise<void>
  export(request: VideoEditRequest): Promise<VideoExportResult | null>
  cancelExport(jobId: string): Promise<void>
  onProgress(callback: (progress: VideoExportProgress) => void): () => void
  openExport(id: string): Promise<void>
  autoCaption(request: TimelineAnalysisRequest): Promise<VideoCaption[]>
  trackMotion(request: TrackMotionRequest): Promise<MotionTrack>
  cutout(request: CutoutRequest): Promise<VideoSource | null>
  cancelAnalysis(jobId: string): Promise<void>
}
