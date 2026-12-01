import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFDocument } from 'pdf-lib'
import type { LibraryPdf } from '../../../src/shared/types/desktop'

const maxSize = 100 * 1024 * 1024
const maxLibrarySize = 1000
const pathKey = (value: string) => process.platform === 'win32' ? value.toLowerCase() : value
type Entry = { filePath: string; info: LibraryPdf }

export async function readPdfBytes(filePath: string) {
  const handle = await fs.open(filePath, 'r')
  try {
    const stats = await handle.stat()
    if (!stats.isFile() || stats.size > maxSize) throw new Error('Each PDF must be under 100 MB.')
    const bytes = Buffer.alloc(stats.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) throw new Error('The PDF changed while it was opening. Try again.')
      offset += bytesRead
    }
    return { bytes, stats }
  } finally {
    await handle.close()
  }
}

function validEntry(value: unknown): value is Entry {
  if (!value || typeof value !== 'object') return false
  const { filePath, info } = value as Partial<Entry>
  return typeof filePath === 'string' && path.isAbsolute(filePath) &&
    path.extname(filePath).toLowerCase() === '.pdf' && !!info &&
    typeof info.id === 'string' && /^[\da-f-]{36}$/i.test(info.id) &&
    typeof info.name === 'string' && Number.isFinite(info.modifiedAt) &&
    Number.isSafeInteger(info.size) && Number.isSafeInteger(info.pageCount) &&
    typeof info.lastOpened === 'string' && Number.isFinite(Date.parse(info.lastOpened))
}

export class PdfLibrary {
  private entries = new Map<string, Entry>()
  private queue = Promise.resolve()
  private readonly file: string

  constructor(directory: string) {
    this.file = path.join(directory, 'pdf-library.json')
  }

  async load() {
    try {
      const records: unknown = JSON.parse(await fs.readFile(this.file, 'utf8'))
      if (Array.isArray(records)) {
        this.entries = new Map(records.filter(validEntry).slice(0, maxLibrarySize).map((entry) => [entry.info.id, entry]))
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error('Could not read the PDF library.', error)
    }
  }

  list() {
    return Array.from(this.entries.values(), ({ info }) => info)
      .sort((a, b) => b.lastOpened.localeCompare(a.lastOpened))
  }

  get(id: string) {
    return this.entries.get(id)
  }

  open(filePaths: string[]) {
    return this.change(async (next) => {
      const opened: Entry[] = []
      for (const requested of filePaths) {
        if (path.extname(requested).toLowerCase() !== '.pdf') throw new Error('Choose a PDF document.')
        const filePath = await fs.realpath(requested)
        // A file selected by the user must keep its PDF extension after resolving aliases.
        if (path.extname(filePath).toLowerCase() !== '.pdf') throw new Error('Choose a PDF document.')
        const existing = Array.from(next.values()).find((entry) => pathKey(entry.filePath) === pathKey(filePath))
        const { bytes, stats } = await readPdfBytes(filePath)
        let pageCount: number
        try {
          pageCount = (await PDFDocument.load(bytes)).getPageCount()
        } catch {
          throw new Error('Cannot open ' + path.basename(filePath) + '. Check whether it is protected or damaged.')
        }
        const entry = {
          filePath,
          info: {
            id: existing?.info.id ?? randomUUID(),
            name: path.basename(filePath),
            size: stats.size,
            pageCount,
            lastOpened: new Date().toISOString(),
            modifiedAt: stats.mtimeMs,
          },
        }
        next.set(entry.info.id, entry)
        if (!opened.some((item) => item.info.id === entry.info.id)) opened.push(entry)
      }
      if (next.size > maxLibrarySize) throw new Error('The library holds up to 1,000 PDFs. Remove a library entry to add more.')
      return opened
    })
  }

  forget(id: string) {
    return this.change(async (next) => { next.delete(id) })
  }

  private change<T>(update: (next: Map<string, Entry>) => Promise<T>): Promise<T> {
    const task = this.queue.then(async () => {
      const next = new Map(this.entries)
      const value = await update(next)
      const temporary = this.file + '.tmp'
      await fs.mkdir(path.dirname(this.file), { recursive: true })
      await fs.writeFile(temporary, JSON.stringify(Array.from(next.values())), 'utf8')
      await fs.rename(temporary, this.file)
      this.entries = next
      return value
    })
    this.queue = task.then(() => undefined, () => undefined)
    return task
  }
}

export function pdfPathsFromArguments(args: string[], cwd: string): string[] {
  const files = args.flatMap((argument) => {
    if (argument.startsWith('-')) return []
    try {
      const file = /^file:\/\//i.test(argument) ? fileURLToPath(argument) : path.resolve(cwd, argument)
      return path.extname(file).toLowerCase() === '.pdf' ? [file] : []
    } catch { return [] }
  })
  return Array.from(new Set(files)).slice(0, 30)
}
