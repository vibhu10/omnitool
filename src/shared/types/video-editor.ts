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
] as const
export type VideoTransition = { kind: typeof videoTransitionOptions[number]['kind']; duration: number }
export function isProTransition(kind: VideoTransition['kind']) {
  return kind !== 'crossfade' && kind !== 'dip-black' && kind !== 'wipe-left'
}

export function usesProVideoEffects(edit: Pick<VideoEditRequest, 'segments'>) {
  return edit.segments.some((clip, index) => clip.motion || clip.look ||
    (index < edit.segments.length - 1 && clip.transition && isProTransition(clip.transition.kind)))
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
] as const
export type VideoLookKind = typeof videoLookOptions[number]['kind']
export type VideoClipLook = { kind: VideoLookKind; strength: number }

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
}
export type VideoAspectRatio = 'original' | '16:9' | '9:16' | '1:1'
export type VideoResolution = 'original' | '2160p' | '1080p' | '720p' | '480p'
export type VideoQuality = 'compact' | 'balanced' | 'high'
export type VideoFrameRate = 24 | 25 | 30 | 50 | 60
export type VideoEffects = { brightness: number; contrast: number; saturation: number }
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
}
export interface VideoImageOverlay {
  id: string
  name: string
  dataUrl: string
  x: number
  y: number
  width: number
  start: number
  end: number
  opacity: number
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
}
