import type { PdfEditorExportRequest, PdfFormField } from './pdf-editor'

export type ToolId =
  | 'resume-builder'
  | 'video-studio'
  | 'file-studio'
  | 'screen-recorder'
  | 'pdf-tools'
  | 'color-picker'
  | 'website-inspector'
  | 'notes'
  | 'clipboard'
  | 'reminders'
  | 'settings'

export interface Note {
  id: string
  title: string
  body: string
  pinned: boolean
  updatedAt: string
}
export interface ClipboardEntry {
  id: string
  text: string
  createdAt: string
}
export interface Reminder {
  id: string
  title: string
  dueAt: string
  repeat: 'none' | 'daily' | 'weekly'
  completed: boolean
  notifiedAt?: string
}
export interface SavedColor {
  id: string
  name: string
  hex: string
}
export interface AppSettings {
  notifications: boolean
  clipboardTracking: boolean
  startPage: ToolId
  theme: 'system' | 'dark' | 'light'
}
export interface WorkspaceData {
  notes: Note[]
  clipboard: ClipboardEntry[]
  reminders: Reminder[]
  colors: SavedColor[]
  settings: AppSettings
}
export interface WorkspaceBackup {
  format: 'omnitool-workspace'
  version: 1
  exportedAt: string
  data: WorkspaceData
}
export interface PdfFile {
  id: string
  name: string
  size: number
  pageCount: number
}
export interface LibraryPdf extends PdfFile {
  lastOpened: string
  modifiedAt: number
}
export interface ExternalPdfSelection {
  files: PdfFile[]
  error?: string
}
export interface DesktopToolsApi {
  colorPickerGesture: 'right-hold' | 'click'
  pickColor(): Promise<string | null>
  cancelColorPick(): Promise<void>
  onColorPicked(callback: (hex: string) => void): () => void
  onOpenToolSearch(callback: () => void): () => void
  saveFile(name: string, bytes: ArrayBuffer): Promise<boolean>
  convertMedia(input: ArrayBuffer, inputName: string, options: import('./file-studio').MediaConversionOptions): Promise<import('./file-studio').MediaConversionResult>
}
export interface PdfExportRequest {
  operation: 'merge' | 'extract' | 'rotate'
  fileIds: string[]
  pages: string
  rotation: 90 | 180 | 270
}
export interface InspectedPage {
  inspection?: import('./website-inspector').WebsiteInspectionDetails
  url: string
  status: number
  elapsedMs: number
  bytes: number
  headers: Record<string, string>
  html: string
}
export interface WorkspaceApi {
  getData(): Promise<WorkspaceData>
  onChanged(callback: (data: WorkspaceData) => void): () => void
  saveNote(note: Note): Promise<WorkspaceData>
  deleteNote(id: string): Promise<WorkspaceData>
  copyText(text: string): Promise<void>
  deleteClipboard(id: string): Promise<WorkspaceData>
  clearClipboard(): Promise<WorkspaceData>
  saveReminder(reminder: Reminder): Promise<WorkspaceData>
  deleteReminder(id: string): Promise<WorkspaceData>
  saveColor(color: SavedColor): Promise<WorkspaceData>
  deleteColor(id: string): Promise<WorkspaceData>
  updateSettings(settings: Partial<AppSettings>): Promise<WorkspaceData>
  exportBackup(): Promise<string | null>
  importBackup(): Promise<WorkspaceData | null>
  exportText(name: string, text: string): Promise<string | null>
  openDataFolder(): Promise<void>
}
export interface DocumentsApi {
  getLibrary(): Promise<LibraryPdf[]>
  reopenPdf(id: string): Promise<PdfFile>
  forgetPdf(id: string): Promise<void>
  readLibraryPdf(id: string): Promise<ArrayBuffer>
  takeExternalPdfs(): Promise<ExternalPdfSelection>
  onExternalPdfs(callback: () => void): () => void
  readPdf(id: string): Promise<ArrayBuffer>
  getPdfFields(id: string): Promise<PdfFormField[]>
  saveEditedPdf(request: PdfEditorExportRequest): Promise<string | null>
  choosePdfs(): Promise<PdfFile[]>
  releasePdf(id: string): Promise<void>
  exportPdf(request: PdfExportRequest): Promise<string | null>
  inspectWebsite(url: string): Promise<InspectedPage>
}
