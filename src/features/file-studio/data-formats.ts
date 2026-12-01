import { fileStem } from '../../shared/services/file-name'
import type { FileOutput } from './conversion'

const maxTableCells = 1_000_000

export function csvToJson(source: string) {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoting = false
  let closedQuote = false
  let total = 0
  const text = source.replace(/^\ufeff/, '')
  const pushCell = () => {
    if (++total > maxTableCells) throw new Error('The table has too many cells.')
    row.push(cell)
    cell = ''
    closedQuote = false
  }
  for (let index = 0; index < text.length; index++) {
    const character = text[index]
    if (quoting) {
      if (character !== '"') cell += character
      else if (text[index + 1] === '"') { cell += '"'; index++ }
      else { quoting = false; closedQuote = true }
    } else if (character === ',') pushCell()
    else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index++
      pushCell()
      rows.push(row)
      row = []
    } else if (character === '"' && !cell && !closedQuote) quoting = true
    else if (closedQuote || character === '"') throw new Error('The CSV contains a malformed quoted cell.')
    else cell += character
  }
  if (quoting) throw new Error('Close the final quoted CSV cell.')
  if (cell || row.length || closedQuote) {
    pushCell()
    rows.push(row)
  }
  const [headers, ...records] = rows
  if (!headers?.length || headers.some((header) => !header.trim()) || new Set(headers).size !== headers.length)
    throw new Error('The CSV needs a header row with unique, non-empty column names.')
  return records.map((values, index) => {
    if (values.length !== headers.length) throw new Error('CSV row ' + (index + 2) + ' has a different number of columns.')
    return Object.fromEntries(headers.map((key, column) => [key, values[column]]))
  })
}

const cellValue = (value: unknown) => value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value)
const printCell = (value: string) => /[,\r\n"]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value

export function jsonToCsv(source: string) {
  let data: unknown
  try { data = JSON.parse(source.replace(/^\ufeff/, '')) }
  catch { throw new Error('The JSON could not be read. Check the syntax and try again.') }
  if (!Array.isArray(data) || !data.length || !data.every((row) => row && typeof row === 'object' && !Array.isArray(row)))
    throw new Error('Choose a JSON array of objects to convert to CSV.')
  const rows = data as Record<string, unknown>[]
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))]
  if (!headers.length || headers.some((header) => !header.trim()) || headers.length * rows.length > maxTableCells)
    throw new Error('Choose a smaller table with non-empty column names.')
  return [headers.map(printCell).join(','), ...rows.map((row) =>
    headers.map((header) => printCell(cellValue(Object.hasOwn(row, header) ? row[header] : undefined))).join(','),
  )].join('\r\n') + '\r\n'
}

export async function convertData(file: File, format: 'csv' | 'json' | 'txt' | 'html'): Promise<FileOutput> {
  if (file.size > 10 * 1024 * 1024) throw new Error('Choose a text or table file under 10 MB.')
  const source = await file.text()
  const base = fileStem(file.name, 'document')
  if (format === 'txt') return { name: base + '.txt', blob: new Blob([source], { type: 'text/plain;charset=utf-8' }) }
  if (format === 'csv') return { name: base + '.csv', blob: new Blob([jsonToCsv(source)], { type: 'text/csv;charset=utf-8' }) }
  if (format === 'json') {
    const out = JSON.stringify(csvToJson(source), null, 2)
    return { name: base + '.json', blob: new Blob([out], { type: 'application/json' }) }
  }
  const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const html = '<!doctype html><meta charset="utf-8"><title>' + escape(base) +
    '</title><style>body{font:1rem system-ui;max-width:75ch;padding:2rem;margin:auto}pre{white-space:pre-wrap}</style><pre>' +
    escape(source) + '</pre>'
  return { name: base + '.html', blob: new Blob([html], { type: 'text/html;charset=utf-8' }) }
}
