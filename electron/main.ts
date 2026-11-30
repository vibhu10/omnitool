import type { BrowserWindow as ElectronBrowserWindow } from 'electron'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { electron } from './shared/runtime'
import { createIpcRegistrar } from './shared/ipc'
import { RecordingStore } from './features/screen-recorder/RecordingStore'
import { registerRecorder } from './features/screen-recorder/ipc'
import { WorkspaceStore } from './features/workspace/WorkspaceStore'
import { registerWorkspace } from './features/workspace/ipc'
import { registerDocuments } from './features/documents/ipc'
import { registerVideoEditor } from './features/video-editor/ipc'

const { app, BrowserWindow, Notification, globalShortcut } = electron
electron.protocol.registerSchemesAsPrivileged([
  { scheme: 'omni-video', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
])
const __dirname = path.dirname(fileURLToPath(import.meta.url))
process.env.APP_ROOT = path.join(__dirname, '..')
export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']
export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron')
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')
process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL
  ? path.join(process.env.APP_ROOT, 'public')
  : RENDERER_DIST

// An explicit workspace folder supports portable installs and isolated packaged
// smoke tests, without changing the default workspace on this machine.
const workspaceArgument = process.argv.find((value) => value.startsWith('--workspace-dir='))
const isolatedDirectory = workspaceArgument
  ? path.resolve(workspaceArgument.slice('--workspace-dir='.length))
  : !app.isPackaged ? process.env.OMNITOOL_TEST_DATA : undefined
if (isolatedDirectory) app.setPath('userData', path.join(isolatedDirectory, 'user-data'))
app.setAppUserModelId('com.omnitool.desktop')
const ownsInstance = app.requestSingleInstanceLock()
if (!ownsInstance) app.quit()
let win: ElectronBrowserWindow | null = null
let recordingStore: RecordingStore
let workspaceStore: WorkspaceStore
let disposeWorkspace: (() => void) | undefined
let disposeVideoEditor: (() => void) | undefined
let resetDocumentSelections: (() => void) | undefined
const productionUrl = pathToFileURL(path.join(RENDERER_DIST, 'index.html')).href

function isAppUrl(value: string) {
  try {
    const url = new URL(value)
    return VITE_DEV_SERVER_URL
      ? url.origin === new URL(VITE_DEV_SERVER_URL).origin
      : url.href.split('#')[0] === productionUrl
  } catch {
    return false
  }
}

function notify(title: string, body: string) {
  if (!workspaceStore.snapshot().settings.notifications || !Notification.isSupported()) return
  try {
    const notification = new Notification({ title, body })
    notification.on('click', () => {
      win?.show()
      win?.focus()
    })
    notification.show()
  } catch (error) {
    console.error('Notification unavailable:', error)
  }
}

function createWindow() {
  const current = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 720,
    minHeight: 540,
    title: 'OmniTool',
    icon: path.join(process.env.VITE_PUBLIC, 'omnitool-icon.png'),
    backgroundColor: '#131516',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
    },
  })
  win = current
  current.webContents.on('did-start-loading', () => resetDocumentSelections?.())
  current.webContents.on('render-process-gone', () => {
    void recordingStore.interrupt()
  })
  current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  current.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault()
  })
  current.webContents.session.setPermissionRequestHandler(
    (contents, permission, callback, details) => {
      callback(
        contents === current.webContents &&
          isAppUrl(details.requestingUrl) &&
          ['media', 'display-capture', 'notifications'].includes(permission),
      )
    },
  )
  current.webContents.session.setPermissionCheckHandler((contents, permission, origin) => {
    return (
      contents === current.webContents &&
      (isAppUrl(origin) || origin === 'file://') &&
      ['media', 'display-capture', 'notifications'].includes(permission)
    )
  })
  current.webContents.on('before-input-event', (event, input) => {
    if ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'r') {
      event.preventDefault()
      if (
        input.type === 'keyDown' &&
        !input.isAutoRepeat &&
        !globalShortcut.isRegistered('CommandOrControl+Shift+R')
      )
        current.webContents.send('screenRecorder:toggleShortcut')
    }
  })
  current.on('close', (event) => {
    if (recordingStore.active) {
      event.preventDefault()
      current.webContents.send('screenRecorder:stopRequested')
      current.show()
    }
  })
  current.on('closed', () => {
    if (win === current) win = null
  })
  if (VITE_DEV_SERVER_URL) void current.loadURL(VITE_DEV_SERVER_URL)
  else void current.loadFile(path.join(RENDERER_DIST, 'index.html'))
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
app.on('activate', () => {
  if (!win && recordingStore) createWindow()
})
app.on('second-instance', () => {
  win?.restore()
  win?.show()
  win?.focus()
})
app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  disposeWorkspace?.()
  disposeVideoEditor?.()
})

app
  .whenReady()
  .then(async () => {
    if (!ownsInstance) return
    const dataDirectory = isolatedDirectory ?? app.getPath('userData')
    const recordingsDirectory =
      isolatedDirectory
        ? path.join(isolatedDirectory, 'Recordings')
        : path.join(app.getPath('documents'), 'OmniTool', 'Recordings')
    recordingStore = new RecordingStore(recordingsDirectory)
    workspaceStore = new WorkspaceStore(dataDirectory, (data) => {
      if (win && !win.isDestroyed()) win.webContents.send('workspace:changed', data)
    })
    await workspaceStore.load()
    const register = createIpcRegistrar(() => win, isAppUrl)
    registerRecorder(register, recordingStore, notify)
    disposeWorkspace = registerWorkspace(register, workspaceStore, () => win, notify)
    resetDocumentSelections = registerDocuments(register, () => win)
    disposeVideoEditor = registerVideoEditor(register, () => win, recordingStore)
    createWindow()
    let lastToggle = 0
    globalShortcut.register('CommandOrControl+Shift+R', () => {
      if (Date.now() - lastToggle < 600) return
      lastToggle = Date.now()
      win?.webContents.send('screenRecorder:toggleShortcut')
    })
  })
  .catch((error) => {
    electron.dialog.showErrorBox(
      'OmniTool could not start',
      error instanceof Error ? error.message : String(error),
    )
    app.quit()
  })
