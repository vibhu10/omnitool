import { emptyResume } from '../../shared/resume/document'
import type { ResumeDraft, ResumeEntry } from '../../shared/types/resume'
import { openPdf } from '../pdf-tools/services/pdf-renderer'

const maxFile = 8 * 1024 * 1024
const maxText = 25_000
const maxXml = 2 * 1024 * 1024

async function wordText(bytes: ArrayBuffer) {
  const zip = new DataView(bytes)
  const u16 = (offset: number) => zip.getUint16(offset, true)
  const u32 = (offset: number) => zip.getUint32(offset, true)
  const decode = new TextDecoder('utf-8', { fatal: true })
  const firstTrailer = Math.max(0, zip.byteLength - 65_557)
  let trailer = zip.byteLength - 22
  while (trailer >= firstTrailer && (u32(trailer) !== 0x06054b50 || trailer + 22 + u16(trailer + 20) !== zip.byteLength)) trailer--
  if (trailer < firstTrailer || u16(trailer + 4) || u16(trailer + 6)) throw new Error('Choose an unprotected DOCX file.')
  const count = u16(trailer + 10)
  let offset = u32(trailer + 16)
  if (count > 2000) throw new Error('This Word file has too many entries.')
  for (let index = 0; index < count; index++) {
    if (offset + 46 > trailer || u32(offset) !== 0x02014b50) throw new Error('This Word file is damaged.')
    const nameLength = u16(offset + 28)
    const next = offset + 46 + nameLength + u16(offset + 30) + u16(offset + 32)
    if (next > trailer) throw new Error('This Word file is damaged.')
    const name = decode.decode(new Uint8Array(bytes, offset + 46, nameLength))
    if (name === 'word/document.xml') {
      const size = u32(offset + 20)
      const total = u32(offset + 24)
      const method = u16(offset + 10)
      const local = u32(offset + 42)
      if (u16(offset + 8) & 1 || total > maxXml || ![0, 8].includes(method) ||
          local + 30 > offset || u32(local) !== 0x04034b50) throw new Error('Choose a smaller, unprotected Word file.')
      const start = local + 30 + u16(local + 26) + u16(local + 28)
      if (start + size > offset) throw new Error('This Word file is damaged.')
      const payload = bytes.slice(start, start + size)
      const chunks: Uint8Array[] = []
      if (method === 0) {
        if (payload.byteLength !== total) throw new Error('This Word file is damaged.')
        chunks.push(new Uint8Array(payload))
      } else {
        const stream = new Blob([payload]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
        let length = 0
        try {
          for (;;) {
            const result = await stream.read()
            if (result.done) break
            length += result.value.byteLength
            if (length > total || length > maxXml) throw new Error('The Word document exceeds the text import limit.')
            chunks.push(result.value)
          }
        } finally { await stream.cancel().catch(() => undefined) }
        if (length !== total) throw new Error('This Word file is damaged.')
      }
      const xml = chunks.map((chunk, chunkIndex) => decode.decode(chunk, { stream: chunkIndex < chunks.length - 1 })).join('')
      if (/<!ENTITY|<!DOCTYPE/i.test(xml)) throw new Error('This Word document uses unsupported XML.')
      const parsed = new DOMParser().parseFromString(xml, 'application/xml')
      if (parsed.querySelector('parsererror')) throw new Error('This Word document could not be read.')
      return Array.from(parsed.getElementsByTagNameNS('*', 'p'))
        .map((paragraph) => Array.from(paragraph.getElementsByTagNameNS('*', 't')).map((node) => node.textContent ?? '').join(''))
        .join('\n')
    }
    offset = next
  }
  throw new Error('This Word file contains no document text.')
}

export async function readResumeFile(file: File) {
  if (!file.size || file.size > maxFile) throw new Error('Choose a resume smaller than 8 MB.')
  const extension = file.name.split('.').at(-1)?.toLowerCase()
  let text: string
  if (extension === 'txt') text = await file.text()
  else if (extension === 'docx') text = await wordText(await file.arrayBuffer())
  else if (extension === 'pdf') {
    const task = openPdf(await file.arrayBuffer())
    try {
      const document = await task.promise
      if (document.numPages > 12) throw new Error('Choose a resume PDF with 12 pages or fewer.')
      const pages: string[] = []
      let length = 0
      for (let index = 1; index <= document.numPages; index++) {
        const content = await (await document.getPage(index)).getTextContent()
        const page = content.items.map((item) => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('')
        length += page.trim().length
        if (length > maxText) throw new Error('Keep the resume text under 25,000 characters.')
        pages.push(page)
      }
      text = pages.join('\n')
    } finally { await task.destroy() }
  } else throw new Error('Choose a PDF, DOCX, or TXT resume.')
  const clean = text.replace(/\r\n?/g, '\n').replace(/\0/g, '').trim()
  if (!clean) throw new Error('No selectable text was found. For a scanned resume, paste text after running OCR.')
  if (clean.length > maxText) throw new Error('Keep the resume text under 25,000 characters.')
  return clean
}

const sections = new Map<string, 'summary' | 'experience' | 'education' | 'projects' | 'skills' | 'additional'>([
  ['summary', 'summary'], ['profile', 'summary'], ['professional summary', 'summary'], ['experience', 'experience'],
  ['professional experience', 'experience'], ['work experience', 'experience'], ['employment', 'experience'],
  ['education', 'education'], ['skills', 'skills'], ['technical skills', 'skills'], ['projects', 'projects'],
  ['certifications', 'additional'], ['additional information', 'additional'],
])

export function draftFromImportedText(text: string, template: string): ResumeDraft {
  const draft: ResumeDraft = { ...emptyResume, template }
  const buckets = new Map<string, string[]>()
  let current = 'header'
  for (const value of text.split('\n')) {
    const line = value.trim()
    const section = sections.get(line.toLowerCase().replace(/:$/, ''))
    if (section) current = section
    else if (line) {
      const bucket = buckets.get(current) ?? []
      bucket.push(line)
      buckets.set(current, bucket)
    }
  }
  const header = buckets.get('header') ?? []
  const names = header.filter((line) => !/[@]|https?:|www\.|\d{5,}/i.test(line))
  draft.name = (names[0] ?? '').slice(0, 150)
  draft.headline = (names[1] ?? '').slice(0, 150)
  draft.contact = header.filter((line) => /[@]|https?:|www\.|\d{5,}/i.test(line)).join('\n').slice(0, 420)
  if (buckets.size === 1 && header.length > 2) draft.additional = header.slice(2).join('\n').slice(0, 1800)
  for (const section of ['summary', 'skills', 'additional'] as const) {
    const content = buckets.get(section)
    if (content) draft[section] = content.join('\n').slice(0, section === 'skills' ? 1500 : 1800)
  }
  for (const section of ['experience', 'education', 'projects'] as const) {
    const content = buckets.get(section)
    if (!content?.length) continue
    const entries: ResumeEntry[] = []
    let details = ''
    for (const line of content) {
      if (details.length + line.length + 1 > 2100 && details && entries.length < 11) {
        entries.push({ title: '', organization: '', dates: '', details })
        details = ''
      }
      details += (details ? '\n' : '') + line.slice(0, 2100)
    }
    entries.push({ title: '', organization: '', dates: '', details: details.slice(0, 2200) })
    draft[section] = entries
  }
  return draft
}
