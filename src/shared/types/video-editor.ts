export interface VideoSource {
  id: string
  name: string
  url: string
  duration: number
  width: number
  height: number
  hasAudio: boolean
  size: number
}
export interface VideoSegment { start: number; end: number }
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
export interface VideoEditRequest {
  jobId: string
  sourceId: string
  segments: VideoSegment[]
  overlays: VideoTextOverlay[]
  images?: VideoImageOverlay[]
  rotation: 0 | 90 | 180 | 270
  crop: { x: number; y: number; width: number; height: number }
  resolution: 'original' | '1080p' | '720p'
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
  release(id: string): Promise<void>
  export(request: VideoEditRequest): Promise<VideoExportResult | null>
  cancelExport(jobId: string): Promise<void>
  onProgress(callback: (progress: VideoExportProgress) => void): () => void
  openExport(id: string): Promise<void>
}
