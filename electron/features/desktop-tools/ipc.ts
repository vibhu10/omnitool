import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { BrowserWindow } from 'electron'
import { electron } from '../../shared/runtime'
import type { RegisterIpc } from '../../shared/ipc'
import { stringValue } from '../../shared/validation'
import { cleanFileName } from '../../../src/shared/services/file-name'
import { pickOverlayColor } from './color-overlay'
import { pickWindowsColor } from './windows-color-picker'

export function registerDesktopTools(register: RegisterIpc, getWindow: () => BrowserWindow | null) {
  let active: AbortController | undefined
  const cancel = () => { active?.abort() }
  const pickColor = async (fromApp: boolean) => {
    if (active) return null
    const session = new AbortController()
    active = session
    const window = getWindow()
    const minimize = !!(window && !window.isMinimized() && (fromApp || window.isFocused()))
    try {
      if (minimize && window) {
        window.minimize()
        await new Promise((resolve) => setTimeout(resolve, 180))
      }
      if (session.signal.aborted) return null
      return await (process.platform === 'win32' ? pickWindowsColor(session.signal) : pickOverlayColor(session.signal))
    } finally {
      active = undefined
      if (fromApp && minimize && window && !window.isDestroyed()) window.restore()
    }
  }
  register('tools:cancelColorPick', cancel)
  register('tools:pickColor', () => pickColor(true))
  register('tools:saveFile', async (name, bytes) => {
    const window = getWindow()
    if (!window) throw new Error('No active window.')
    const filename = stringValue(name, 'output name', 160)
    if (!filename.trim() || cleanFileName(filename) !== filename || filename === '.' || filename === '..') throw new Error('Choose a valid file name.')
    if (!(bytes instanceof ArrayBuffer) || !bytes.byteLength || bytes.byteLength > 150 * 1024 * 1024)
      throw new Error('Keep the exported file under 150 MB.')
    const chosen = await electron.dialog.showSaveDialog(window, {
      defaultPath: path.join(electron.app.getPath('downloads'), filename),
    })
    if (chosen.canceled || !chosen.filePath) return false
    const temporary = path.join(path.dirname(chosen.filePath), '.omnitool-' + randomUUID() + '.tmp')
    try {
      await fs.writeFile(temporary, new Uint8Array(bytes), { flag: 'wx' })
      await fs.rename(temporary, chosen.filePath)
    } finally {
      await fs.unlink(temporary).catch(() => undefined)
    }
    return true
  })
  const pickGlobalColor = async () => {
    if (active) { cancel(); return }
    const previous = getWindow()
    const wasFocused = previous?.isFocused()
    try {
      const hex = await pickColor(false)
      const window = getWindow()
      if (!window || window.isDestroyed()) return
      if (!hex) {
        if (wasFocused && window.isMinimized()) window.restore()
        return
      }
      if (window.isMinimized()) window.restore()
      window.show()
      window.webContents.send('tools:colorPicked', hex)
    } catch (error) {
      if (wasFocused && previous && !previous.isDestroyed() && previous.isMinimized()) previous.restore()
      console.error('Global color sampling failed.', error)
    }
  }
  return { pickGlobalColor, cancel }
}
