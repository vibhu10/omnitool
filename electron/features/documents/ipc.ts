import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { PDFDocument, degrees } from 'pdf-lib'
import type { BrowserWindow } from 'electron'
import type { PdfFile } from '../../../src/shared/types/desktop'
import { parsePageSelection } from '../../../src/features/pdf-tools/utils/pages'
import { electron } from '../../shared/runtime'
import type { RegisterIpc } from '../../shared/ipc'
import { idValue, recordValue, stringValue } from '../../shared/validation'
import { inspectWebsite } from './inspectWebsite'
import { registerPdfEditor } from './pdfEditor'

export function registerDocuments(register: RegisterIpc, getWindow: () => BrowserWindow | null) {
  // Only PDFs explicitly selected in a native dialog can be opened by later requests.
  const files = new Map<string, { filePath: string; info: PdfFile }>()
  register('documents:choosePdfs', async () => {
    const win = getWindow()
    if (!win) throw new Error('No active window.')
    const result = await electron.dialog.showOpenDialog(win, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'PDF documents', extensions: ['pdf'] }],
    })
    if (result.canceled) return []
    if (files.size + result.filePaths.length > 30)
      throw new Error('Select up to 30 PDFs at a time.')
    const selected: { filePath: string; info: PdfFile }[] = []
    for (const filePath of result.filePaths) {
      const stats = await fs.stat(filePath)
      if (!stats.isFile() || stats.size > 100 * 1024 * 1024)
        throw new Error('Each PDF must be under 100 MB.')
      let document: PDFDocument
      try {
        document = await PDFDocument.load(await fs.readFile(filePath))
      } catch {
        throw new Error(
          `Cannot open ${path.basename(filePath)}. Encrypted or damaged PDFs are not supported.`,
        )
      }
      selected.push({
        filePath,
        info: {
          id: randomUUID(),
          name: path.basename(filePath),
          size: stats.size,
          pageCount: document.getPageCount(),
        },
      })
    }
    selected.forEach((file) => files.set(file.info.id, file))
    return selected.map((file) => file.info)
  })
  register('documents:releasePdf', (id) => {
    files.delete(idValue(id))
  })
  register('documents:exportPdf', async (value) => {
    const request = recordValue(value)
    if (
      !['merge', 'extract', 'rotate'].includes(String(request.operation)) ||
      !Array.isArray(request.fileIds) ||
      !request.fileIds.length ||
      request.fileIds.length > 30
    )
      throw new Error('Choose PDF files first.')
    if (request.operation !== 'merge' && request.fileIds.length !== 1)
      throw new Error('Select one PDF for this operation.')
    const selection = stringValue(request.pages, 'page selection', 1000)
    if (![90, 180, 270].includes(Number(request.rotation))) throw new Error('Invalid rotation.')
    const document = await PDFDocument.create()
    let totalBytes = 0
    for (const id of request.fileIds) {
      const file = files.get(idValue(id))
      if (!file) throw new Error('PDF selection has expired. Add the file again.')
      const stats = await fs.stat(file.filePath)
      if (!stats.isFile() || stats.size > 100 * 1024 * 1024)
        throw new Error('Each PDF must be under 100 MB. Add the file again after it changes.')
      totalBytes += stats.size
      if (totalBytes > 200 * 1024 * 1024) throw new Error('Combined input must be under 200 MB.')
      const source = await PDFDocument.load(await fs.readFile(file.filePath))
      const selectedPages = parsePageSelection(selection, source.getPageCount())
      const indices = request.operation === 'extract' ? selectedPages : source.getPageIndices()
      const pages = await document.copyPages(source, indices)
      pages.forEach((page, index) => {
        if (request.operation === 'rotate' && selectedPages.includes(index))
          page.setRotation(degrees((page.getRotation().angle + Number(request.rotation)) % 360))
        document.addPage(page)
      })
    }
    const win = getWindow()
    if (!win) throw new Error('No active window.')
    const result = await electron.dialog.showSaveDialog(win, {
      defaultPath: path.join(
        electron.app.getPath('documents'),
        `OmniTool-${request.operation}.pdf`,
      ),
      filters: [{ name: 'PDF document', extensions: ['pdf'] }],
    })
    if (result.canceled || !result.filePath) return null
    if (
      [...files.values()].some(
        (file) =>
          path.resolve(file.filePath).toLowerCase() ===
          path.resolve(result.filePath!).toLowerCase(),
      )
    )
      throw new Error('Choose a new file name to preserve the original PDF.')
    await fs.writeFile(result.filePath, await document.save())
    return result.filePath
  })
  register('documents:inspectWebsite', inspectWebsite)
  registerPdfEditor(
    register,
    getWindow,
    (id) => files.get(id),
    () => Array.from(files.values(), ({ filePath }) => filePath),
    electron.dialog,
  )
  return () => files.clear()
}
