import fs from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument, degrees } from 'pdf-lib'
import type { BrowserWindow } from 'electron'
import type { ExternalPdfSelection, PdfFile } from '../../../src/shared/types/desktop'
import { parsePageSelection } from '../../../src/features/pdf-tools/utils/pages'
import { electron } from '../../shared/runtime'
import type { RegisterIpc } from '../../shared/ipc'
import { idValue, recordValue, stringValue } from '../../shared/validation'
import { inspectWebsite } from './inspectWebsite'
import { registerPdfEditor } from './pdfEditor'

import { PdfLibrary, readPdfBytes } from './PdfLibrary'

export function registerDocuments(register: RegisterIpc, getWindow: () => BrowserWindow | null, library: PdfLibrary) {
  const files = new Map<string, { filePath: string; info: PdfFile }>()
  let external: ExternalPdfSelection = { files: [] }
  const add = async (filePaths: string[]) => {
    if (filePaths.length > 30) throw new Error('Select up to 30 PDFs at a time.')
    const opened = await library.open(filePaths)
    opened.forEach((file) => files.set(file.info.id, file))
    return opened.map((file) => file.info)
  }
  register('documents:getLibrary', () => library.list())
  register('documents:reopenPdf', async (id) => {
    const file = library.get(idValue(id))
    if (!file) throw new Error('This PDF is no longer in the library.')
    const [opened] = await add([file.filePath]).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('This PDF moved or was removed. Browse for its new location.')
      throw error
    })
    return opened
  })
  register('documents:forgetPdf', (id) => library.forget(idValue(id)))
  register('documents:readLibraryPdf', async (id) => {
    const file = library.get(idValue(id))
    if (!file || file.info.size > 16 * 1024 * 1024) throw new Error('Cover preview unavailable.')
    const { bytes } = await readPdfBytes(file.filePath)
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  })
  register('documents:takeExternalPdfs', () => {
    const next = external
    external = { files: [] }
    return next
  })
  register('documents:choosePdfs', async () => {
    const win = getWindow()
    if (!win) throw new Error('No active window.')
    const result = await electron.dialog.showOpenDialog(win, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'PDF documents', extensions: ['pdf'] }],
    })
    return result.canceled || !result.filePaths.length ? [] : add(result.filePaths)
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
    (id) => files.get(id) ?? library.get(id),
    () => Array.from(files.values(), ({ filePath }) => filePath),
    electron.dialog,
  )
  return async (filePaths: string[]) => {
    const opened: PdfFile[] = []
    let error: string | undefined
    for (const filePath of filePaths) {
      try { opened.push(...await add([filePath])) }
      catch { error = 'Could not open one of the PDFs. Check that the file still exists and is readable.' }
    }
    const combined = new Map([...external.files, ...opened].map((file) => [file.id, file]))
    external = { files: Array.from(combined.values()), error: error ?? external.error }
    getWindow()?.webContents.send('documents:externalOpened')
  }
}
