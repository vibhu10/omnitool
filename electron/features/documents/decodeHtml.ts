function charsetFromContentType(contentType: string) {
  return /charset\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s;]+))/i.exec(contentType)?.slice(1)
    .find(Boolean)?.trim()
}

function metaCharset(prefix: string) {
  for (const match of prefix.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0]
    const direct = /\bcharset\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s/>'"]+))/i.exec(tag)
    const encoding = direct?.slice(1).find(Boolean)?.trim()
    if (encoding) return encoding
  }
  return /<\?xml\b[^>]*\bencoding\s*=\s*["']([^"']+)["']/i.exec(prefix)?.[1]
}

/** Decode a bounded, already downloaded HTML body without executing any page content. */
export function decodeHtml(bytes: Uint8Array, contentType: string) {
  // Byte-order marks take precedence over HTTP and document declarations.
  let encoding: string | undefined
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) encoding = 'utf-8'
  else if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le'
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be'
  const prefix = Buffer.from(bytes.subarray(0, 1024)).toString('latin1')
  const candidates = [encoding, charsetFromContentType(contentType), metaCharset(prefix), 'utf-8']
  for (const candidate of candidates) {
    if (!candidate) continue
    try {
      const decoder = new TextDecoder(candidate)
      const decoded = decoder.decode(bytes)
      // Normalize runtimes that decode the Windows-1252 label as Latin-1.
      if (decoder.encoding === 'windows-1252') {
        const replacements = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ'
        return decoded.replace(/[\u0080-\u009f]/g, (character) =>
          replacements[character.charCodeAt(0) - 0x80],
        )
      }
      return decoded
    } catch {
      // Unknown labels are ignored so a valid document declaration can still be used.
    }
  }
  return new TextDecoder().decode(bytes)
}
