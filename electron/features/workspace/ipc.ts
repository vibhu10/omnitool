import fs from 'node:fs/promises'
import path from 'node:path'
import type { BrowserWindow } from 'electron'
import { electron } from '../../shared/runtime'
import type { RegisterIpc } from '../../shared/ipc'
import { stringValue } from '../../shared/validation'
import { maxBackupBytes, WorkspaceStore } from './WorkspaceStore'

export function registerWorkspace(
  register: RegisterIpc,
  store: WorkspaceStore,
  getWindow: () => BrowserWindow | null,
  notify: (title: string, body: string) => void,
) {
  let lastClipboard = ''
  register('workspace:getData', () => store.snapshot())
  register('workspace:saveNote', (value) => store.saveNote(value))
  register('workspace:deleteNote', (id) => store.deleteNote(id))
  register('workspace:saveReminder', (value) => store.saveReminder(value))
  register('workspace:deleteReminder', (id) => store.deleteReminder(id))
  register('workspace:saveColor', (value) => store.saveColor(value))
  register('workspace:deleteColor', (id) => store.deleteColor(id))
  register('workspace:updateSettings', async (value) => {
    if (!store.snapshot().settings.clipboardTracking)
      lastClipboard = await electron.clipboard.readText()
    return store.updateSettings(value)
  })
  register('workspace:deleteClipboard', (id) => store.deleteClipboard(id))
  register('workspace:clearClipboard', () => store.clearClipboard())
  register('workspace:exportBackup', async () => {
    const win = getWindow()
    if (!win) throw new Error('No active window.')
    const result = await electron.dialog.showSaveDialog(win, {
      title: 'Back up your OmniTool workspace',
      defaultPath: path.join(
        electron.app.getPath('documents'),
        `OmniTool-backup-${new Date().toISOString().slice(0, 10)}.json`,
      ),
      filters: [{ name: 'OmniTool workspace backup', extensions: ['json'] }],
    })
    if (result.canceled || !result.filePath) return null
    if (
      path.resolve(result.filePath).toLowerCase() ===
      path.resolve(store.directory, 'workspace.json').toLowerCase()
    )
      throw new Error('Choose a separate backup file to preserve your active workspace.')
    const content = JSON.stringify(await store.createBackup(), null, 2)
    if (Buffer.byteLength(content, 'utf8') > maxBackupBytes)
      throw new Error('Workspace backup exceeds the 50 MB limit. Export large notes individually.')
    await fs.writeFile(result.filePath, content, 'utf8')
    return result.filePath
  })
  register('workspace:importBackup', async () => {
    const win = getWindow()
    if (!win) throw new Error('No active window.')
    const result = await electron.dialog.showOpenDialog(win, {
      title: 'Restore an OmniTool workspace backup',
      properties: ['openFile'],
      filters: [{ name: 'OmniTool workspace backup', extensions: ['json'] }],
    })
    if (result.canceled || !result.filePaths[0]) return null
    const filePath = result.filePaths[0]
    const stats = await fs.stat(filePath)
    if (!stats.isFile() || stats.size > maxBackupBytes)
      throw new Error('Choose a workspace backup under 50 MB.')
    const content = await fs.readFile(filePath, 'utf8')
    if (Buffer.byteLength(content, 'utf8') > maxBackupBytes)
      throw new Error('Choose a workspace backup under 50 MB.')
    let backup: unknown
    try {
      backup = JSON.parse(content)
    } catch {
      throw new Error('This backup is not valid JSON. Your current workspace has been preserved.')
    }
    // Restoring clipboard history never writes its content to the system clipboard.
    lastClipboard = await electron.clipboard.readText()
    return store.restoreBackup(backup)
  })
  register('workspace:copyText', (text) =>
    electron.clipboard.writeText(stringValue(text, 'clipboard text', 1_000_000)),
  )
  register('workspace:openDataFolder', async () => {
    const error = await electron.shell.openPath(store.directory)
    if (error) throw new Error(error)
  })
  register('workspace:exportText', async (name, content) => {
    const win = getWindow()
    if (!win) throw new Error('No active window.')
    const safeName = path
      .basename(stringValue(name, 'file name', 200))
      .replace(/[<>:"/\\|?*]/g, '-')
    const text = stringValue(content, 'export content', 2_000_000)
    const result = await electron.dialog.showSaveDialog(win, {
      defaultPath: path.join(electron.app.getPath('documents'), safeName),
    })
    if (result.canceled || !result.filePath) return null
    await fs.writeFile(result.filePath, text, 'utf8')
    return result.filePath
  })

  let polling = false
  const interval = setInterval(async () => {
    if (polling) return
    polling = true
    try {
      const data = store.snapshot()
      if (data.settings.clipboardTracking) {
        const text = await electron.clipboard.readText()
        if (text !== lastClipboard && text.trim() && text.length <= 100_000)
          await store.captureClipboard(text)
        lastClipboard = text
      }
      const now = new Date()
      if (
        data.reminders.some(
          (reminder) =>
            !reminder.completed &&
            !reminder.notifiedAt &&
            Date.parse(reminder.dueAt) <= now.getTime(),
        )
      ) {
        const due = await store.takeDueReminders(now)
        due.forEach((reminder) => notify('OmniTool reminder', reminder.title))
      }
    } catch (error) {
      console.error('Workspace background task failed:', error)
    } finally {
      polling = false
    }
  }, 1000)
  return () => clearInterval(interval)
}
