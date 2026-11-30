export type RecordingMode = 'screen' | 'window' | 'monitor'
export type RecordingQuality = 'compact' | 'balanced' | 'high'
export type RecorderStatus = 'idle' | 'starting' | 'recording' | 'paused' | 'saving' | 'error'

export interface DesktopCaptureSource {
  id: string
  name: string
  thumbnail: string
  displayId: string
  isPrimary: boolean
}
export interface RecordingEntry {
  id: string
  name: string
  fileName: string
  size: number
  createdAt: string
  durationMs?: number
}
export interface RecorderCapabilities {
  systemAudio: boolean
  globalShortcut: boolean
}
export interface ScreenRecorderApi {
  listSources(mode?: RecordingMode): Promise<DesktopCaptureSource[]>
  getCapabilities(): Promise<RecorderCapabilities>
  beginRecording(): Promise<string>
  appendRecording(id: string, data: ArrayBuffer): Promise<void>
  finishRecording(id: string, durationMs: number): Promise<RecordingEntry>
  cancelRecording(id: string): Promise<void>
  getRecordings(): Promise<RecordingEntry[]>
  openFolder(): Promise<void>
  openRecording(fileName: string): Promise<void>
  deleteRecording(fileName: string): Promise<RecordingEntry[]>
  renameRecording(fileName: string, nextName: string): Promise<RecordingEntry[]>
  onToggleShortcut(callback: () => void): () => void
  onStopRequested(callback: () => void): () => void
}
export interface RecorderOptions {
  quality?: RecordingQuality
  includeMicrophone: boolean
  includeSystemAudio: boolean
  mode: RecordingMode
  sourceId?: string
}
// Compositors may replace the video track for webcam or annotation rendering.
export interface CaptureSession {
  stream: MediaStream
  warnings: string[]
  dispose(): void
}
export type CaptureTransform = (session: CaptureSession) => Promise<CaptureSession>
export interface RecorderSnapshot {
  status: RecorderStatus
  previewStream?: MediaStream
  startedAt?: number
  accumulatedMs: number
  error?: string
  warning?: string
  canRetry: boolean
  lastSaved?: RecordingEntry
}
export interface RecordingContextValue extends RecorderSnapshot {
  quality: RecordingQuality
  setQuality(quality: RecordingQuality): void
  activeSource?: DesktopCaptureSource
  durationMs: number
  includeMicrophone: boolean
  includeSystemAudio: boolean
  isSupported: boolean
  loadingSources: boolean
  capabilities?: RecorderCapabilities
  mode: RecordingMode
  recentRecordings: RecordingEntry[]
  sources: DesktopCaptureSource[]
  selectSource(source: DesktopCaptureSource): void
  setIncludeMicrophone(enabled: boolean): void
  setIncludeSystemAudio(enabled: boolean): void
  setMode(mode: RecordingMode): void
  startRecording(): Promise<void>
  pauseRecording(): void
  resumeRecording(): void
  stopRecording(): void
  retrySave(): Promise<void>
  discardRecording(): Promise<void>
  refreshSources(): Promise<void>
  refreshRecordings(): Promise<void>
  openRecordingFolder(): Promise<void>
  openRecording(recording: RecordingEntry): Promise<void>
  deleteRecording(recording: RecordingEntry): Promise<boolean>
  renameRecording(recording: RecordingEntry, nextName: string): Promise<boolean>
}
