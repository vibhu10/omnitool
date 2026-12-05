import type { BrowserWindow } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { resumeDocument, validateResume } from '../../../src/shared/resume/document'
import { cleanFileName } from '../../../src/shared/services/file-name'
import { electron } from '../../shared/runtime'
import type { RegisterIpc } from '../../shared/ipc'

export function registerResumeExport(register: RegisterIpc, getWindow: () => BrowserWindow | null) {
  let exporting = false
  register('resume:exportPdf', async (input) => {
    if (exporting) throw new Error('Wait for the current resume export.')
    const draft = validateResume(input)
    if (!draft.name.trim()) throw new Error('Add your name before exporting.')
    const owner = getWindow()
    if (!owner) throw new Error('No active window.')
    exporting = true
    try {
      const name = cleanFileName(draft.name.trim()).slice(0, 100).trim() || 'OmniTool'
      const result = await electron.dialog.showSaveDialog(owner, {
        title: 'Save resume PDF', defaultPath: path.join(electron.app.getPath('downloads'), name + ' Resume.pdf'),
        filters: [{ name: 'PDF document', extensions: ['pdf'] }],
      })
      if (result.canceled || !result.filePath) return false
      const file = result.filePath.toLowerCase().endsWith('.pdf') ? result.filePath : result.filePath + '.pdf'
      const temporary = path.join(path.dirname(file), '.omnitool-resume-' + randomUUID() + '.tmp')
      const printWindow = new electron.BrowserWindow({
        show: false, width: 900, height: 1180,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
      })
      printWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      printWindow.webContents.on('will-navigate', (event) => event.preventDefault())
      try {
        const markup = 'data:text/html;base64,' + Buffer.from(resumeDocument(draft)).toString('base64')
        await printWindow.loadURL(markup)
        const pdf = await printWindow.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, generateTaggedPDF: true })
        await fs.writeFile(temporary, pdf, { flag: 'wx' })
        await fs.rename(temporary, file)
        return true
      } finally {
        if (!printWindow.isDestroyed()) printWindow.destroy()
        await fs.unlink(temporary).catch(() => undefined)
      }
    } finally { exporting = false }
  })
}
