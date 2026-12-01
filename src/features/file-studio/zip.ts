import type { FileOutput } from './conversion'
import { cleanFileName } from '../../shared/services/file-name'

const table = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  return crc >>> 0
})

function crc32(data: Uint8Array) {
  let crc = -1
  for (const byte of data) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255]
  return (crc ^ -1) >>> 0
}

// The archive is built locally with the ZIP standard's UTF-8 and deflate fields.
export async function zipFiles(files: FileOutput[]): Promise<Blob> {
  if (!files.length || files.length > 100 || files.reduce((size, file) => size + file.blob.size, 0) > 125 * 1024 * 1024)
    throw new Error('A ZIP can contain up to 100 files and 125 MB of input.')
  const contents: BlobPart[] = []
  const central: BlobPart[] = []
  let offset = 0
  let directorySize = 0
  for (const [index, file] of files.entries()) {
    const fallback = cleanFileName(file.name).replace(/^\.+/, '').slice(0, 140) || 'file'
    const name = new TextEncoder().encode(String(index + 1).padStart(2, '0') + '-' + fallback)
    const original = new Uint8Array(await file.blob.arrayBuffer())
    const stream = new CompressionStream('deflate-raw')
    const candidate = new Uint8Array(await new Response(file.blob.stream().pipeThrough(stream)).arrayBuffer())
    const body = candidate.length < original.length ? candidate : original
    const checksum = crc32(original)
    const method = body === candidate ? 8 : 0
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, 0x800, true)
    local.setUint16(8, method, true)
    local.setUint16(12, 33, true)
    local.setUint32(14, checksum, true)
    local.setUint32(18, body.length, true)
    local.setUint32(22, original.length, true)
    local.setUint16(26, name.length, true)
    const entry = new DataView(new ArrayBuffer(46))
    entry.setUint32(0, 0x02014b50, true)
    entry.setUint16(4, 20, true)
    entry.setUint16(6, 20, true)
    entry.setUint16(8, 0x800, true)
    entry.setUint16(10, method, true)
    entry.setUint16(14, 33, true)
    entry.setUint32(16, checksum, true)
    entry.setUint32(20, body.length, true)
    entry.setUint32(24, original.length, true)
    entry.setUint16(28, name.length, true)
    entry.setUint32(42, offset, true)
    contents.push(local.buffer, name, body)
    central.push(entry.buffer, name)
    offset += 30 + name.length + body.length
    directorySize += 46 + name.length
  }
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, directorySize, true)
  end.setUint32(16, offset, true)
  return new Blob([...contents, ...central, end.buffer], { type: 'application/zip' })
}
