import { ipcRenderer, contextBridge } from 'electron'
import type { ScreenRecorderApi } from '../src/features/screen-recorder/types/recording'
import type { DesktopToolsApi, DocumentsApi, WorkspaceApi, WorkspaceData } from '../src/shared/types/desktop'
import type { VideoEditorApi, VideoExportProgress } from '../src/shared/types/video-editor'
import type { BillingApi } from '../src/shared/types/billing'
import type { ResumeApi } from '../src/shared/types/resume'

function subscribe(channel: string, callback: () => void) {
  const listener = () => callback()
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.off(channel, listener)
}

const screenRecorder: ScreenRecorderApi = {
  listSources: (mode) => ipcRenderer.invoke('screenRecorder:listSources', mode),
  getCapabilities: () => ipcRenderer.invoke('screenRecorder:getCapabilities'),
  beginRecording: () => ipcRenderer.invoke('screenRecorder:beginRecording'),
  appendRecording: (id, data) => ipcRenderer.invoke('screenRecorder:appendRecording', id, data),
  finishRecording: (id, duration) =>
    ipcRenderer.invoke('screenRecorder:finishRecording', id, duration),
  cancelRecording: (id) => ipcRenderer.invoke('screenRecorder:cancelRecording', id),
  getRecordings: () => ipcRenderer.invoke('screenRecorder:getRecordings'),
  openFolder: () => ipcRenderer.invoke('screenRecorder:openFolder'),
  openRecording: (name) => ipcRenderer.invoke('screenRecorder:openRecording', name),
  deleteRecording: (name) => ipcRenderer.invoke('screenRecorder:deleteRecording', name),
  renameRecording: (name, next) => ipcRenderer.invoke('screenRecorder:renameRecording', name, next),
  onToggleShortcut: (callback) => subscribe('screenRecorder:toggleShortcut', callback),
  onStopRequested: (callback) => subscribe('screenRecorder:stopRequested', callback),
}
const workspace: WorkspaceApi = {
  getData: () => ipcRenderer.invoke('workspace:getData'),
  onChanged: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, data: WorkspaceData) => callback(data)
    ipcRenderer.on('workspace:changed', listener)
    return () => ipcRenderer.off('workspace:changed', listener)
  },
  saveNote: (note) => ipcRenderer.invoke('workspace:saveNote', note),
  deleteNote: (id) => ipcRenderer.invoke('workspace:deleteNote', id),
  copyText: (text) => ipcRenderer.invoke('workspace:copyText', text),
  deleteClipboard: (id) => ipcRenderer.invoke('workspace:deleteClipboard', id),
  clearClipboard: () => ipcRenderer.invoke('workspace:clearClipboard'),
  saveReminder: (reminder) => ipcRenderer.invoke('workspace:saveReminder', reminder),
  deleteReminder: (id) => ipcRenderer.invoke('workspace:deleteReminder', id),
  saveColor: (color) => ipcRenderer.invoke('workspace:saveColor', color),
  deleteColor: (id) => ipcRenderer.invoke('workspace:deleteColor', id),
  updateSettings: (settings) => ipcRenderer.invoke('workspace:updateSettings', settings),
  exportBackup: () => ipcRenderer.invoke('workspace:exportBackup'),
  importBackup: () => ipcRenderer.invoke('workspace:importBackup'),
  exportText: (name, text) => ipcRenderer.invoke('workspace:exportText', name, text),
  openDataFolder: () => ipcRenderer.invoke('workspace:openDataFolder'),
}
const documents: DocumentsApi = {
  getLibrary: () => ipcRenderer.invoke('documents:getLibrary'),
  reopenPdf: (id) => ipcRenderer.invoke('documents:reopenPdf', id),
  forgetPdf: (id) => ipcRenderer.invoke('documents:forgetPdf', id),
  readLibraryPdf: (id) => ipcRenderer.invoke('documents:readLibraryPdf', id),
  takeExternalPdfs: () => ipcRenderer.invoke('documents:takeExternalPdfs'),
  onExternalPdfs: (callback) => subscribe('documents:externalOpened', callback),
  readPdf: (id) => ipcRenderer.invoke('documents:readPdf', id),
  getPdfFields: (id) => ipcRenderer.invoke('documents:getPdfFields', id),
  saveEditedPdf: (request) => ipcRenderer.invoke('documents:saveEditedPdf', request),
  choosePdfs: () => ipcRenderer.invoke('documents:choosePdfs'),
  releasePdf: (id) => ipcRenderer.invoke('documents:releasePdf', id),
  exportPdf: (request) => ipcRenderer.invoke('documents:exportPdf', request),
  inspectWebsite: (url) => ipcRenderer.invoke('documents:inspectWebsite', url),
}
const videoEditor: VideoEditorApi = {
  openRecording: (fileName) => ipcRenderer.invoke('videoEditor:openRecording', fileName),
  importVideo: () => ipcRenderer.invoke('videoEditor:importVideo'),
  importVideos: () => ipcRenderer.invoke('videoEditor:importVideos'),
  importAudio: () => ipcRenderer.invoke('videoEditor:importAudio'),
  openProject: () => ipcRenderer.invoke('videoEditor:openProject'),
  saveProject: (edit) => ipcRenderer.invoke('videoEditor:saveProject', edit),
  release: (id) => ipcRenderer.invoke('videoEditor:release', id),
  export: (request) => ipcRenderer.invoke('videoEditor:export', request),
  cancelExport: (jobId) => ipcRenderer.invoke('videoEditor:cancelExport', jobId),
  openExport: (id) => ipcRenderer.invoke('videoEditor:openExport', id),
  autoCaption: (request) => ipcRenderer.invoke('videoEditor:autoCaption', request),
  trackMotion: (request) => ipcRenderer.invoke('videoEditor:trackMotion', request),
  cutout: (request) => ipcRenderer.invoke('videoEditor:cutout', request),
  cancelAnalysis: (id) => ipcRenderer.invoke('videoEditor:cancelAnalysis', id),
  onProgress: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: VideoExportProgress) => callback(progress)
    ipcRenderer.on('videoEditor:progress', listener)
    return () => ipcRenderer.off('videoEditor:progress', listener)
  },
}
const tools: DesktopToolsApi = {
  colorPickerGesture: process.platform === 'win32' ? 'right-hold' : 'click',
  pickColor: () => ipcRenderer.invoke('tools:pickColor'),
  cancelColorPick: () => ipcRenderer.invoke('tools:cancelColorPick'),
  onColorPicked: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, hex: string) => callback(hex)
    ipcRenderer.on('tools:colorPicked', listener)
    return () => ipcRenderer.off('tools:colorPicked', listener)
  },
  onOpenToolSearch: (callback) => subscribe('tools:openSearch', callback),
  saveFile: (name, bytes) => ipcRenderer.invoke('tools:saveFile', name, bytes),
  convertMedia: (input, inputName, options) => ipcRenderer.invoke('tools:convertMedia', input, inputName, options),
}
const billing: BillingApi = {
  status: () => ipcRenderer.invoke('billing:status'),
  checkout: (provider) => ipcRenderer.invoke('billing:checkout', provider),
  portal: () => ipcRenderer.invoke('billing:portal'),
  restore: (key) => ipcRenderer.invoke('billing:restore', key),
  recoveryKey: () => ipcRenderer.invoke('billing:recoveryKey'),
}
const resume: ResumeApi = {
  exportPdf: (draft) => ipcRenderer.invoke('resume:exportPdf', draft),
  aiAvailable: () => ipcRenderer.invoke('resume:aiAvailable'),
  review: (request) => ipcRenderer.invoke('resume:review', request),
}
contextBridge.exposeInMainWorld('omniTool', { screenRecorder, workspace, documents, videoEditor, tools, billing, resume })
