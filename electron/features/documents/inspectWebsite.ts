import tls from 'node:tls'
import { isIP } from 'node:net'
import type { InspectedWebsite, InspectionTls } from '../../../src/shared/types/website-inspector'
import { stringValue } from '../../shared/validation'
import { decodeHtml } from './decodeHtml'

export function inspectionUrl(input: string, base?: string) {
  let url: URL
  try {
    url = new URL(base ? input : input.includes('://') ? input : `https://${input}`, base)
  } catch {
    throw new Error('Enter a valid HTTP or HTTPS website URL.')
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
    throw new Error('Enter an HTTP or HTTPS URL without credentials.')
  url.hash = ''
  return url
}

function certificateDetails(url: URL, timeoutMs: number): Promise<InspectionTls> {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  return new Promise((resolve) => {
    let complete = false
    const socket = tls.connect({
      host,
      port: url.port ? Number(url.port) : 443,
      servername: isIP(host) ? undefined : host,
      rejectUnauthorized: true,
    })
    const finish = (result: InspectionTls) => {
      if (complete) return
      complete = true
      socket.destroy()
      resolve(result)
    }
    socket.setTimeout(timeoutMs, () => finish({ available: false, note: 'Certificate metadata probe timed out. HTTPS response validation still applied to the page request.' }))
    socket.once('error', () => finish({ available: false, note: 'Certificate metadata could not be read on a separate connection. The page request used normal certificate validation.' }))
    socket.once('secureConnect', () => {
      const certificate = socket.getPeerCertificate()
      const expiration = Date.parse(certificate.valid_to)
      finish({
        available: true,
        protocol: socket.getProtocol() ?? undefined,
        issuer: String(certificate.issuer?.O ?? certificate.issuer?.CN ?? '') || undefined,
        subject: String(certificate.subject?.CN ?? '') || undefined,
        validFrom: Number.isFinite(Date.parse(certificate.valid_from)) ? new Date(certificate.valid_from).toISOString() : undefined,
        validTo: Number.isFinite(expiration) ? new Date(expiration).toISOString() : undefined,
        daysRemaining: Number.isFinite(expiration) ? Math.floor((expiration - Date.now()) / 86_400_000) : undefined,
        note: 'Certificate metadata was read through a separate verified TLS connection to the final hostname.',
      })
    })
  })
}

export async function inspectWebsite(value: unknown): Promise<InspectedWebsite> {
  const input = stringValue(value, 'URL', 2048).trim()
  let url = inspectionUrl(input)
  const requestedUrl = url.href
  const started = performance.now()
  const signal = AbortSignal.timeout(15_000)
  const redirects: NonNullable<InspectedWebsite['inspection']>['redirects'] = []
  let response: Response
  try {
    for (;;) {
      response = await fetch(url, {
        signal,
        redirect: 'manual',
        headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': 'OmniTool-Website-Inspector/2.0' },
      })
      if (![301, 302, 303, 307, 308].includes(response.status)) break
      const location = response.headers.get('location')
      await response.body?.cancel()
      if (!location) throw new Error('The website returned a redirect without a destination.')
      if (redirects.length >= 8) throw new Error('The website exceeded the eight-redirect inspection limit.')
      const next = inspectionUrl(location, url.href)
      redirects.push({ url: url.href, status: response.status, location: next.href })
      url = next
    }
    const contentType = response.headers.get('content-type') ?? ''
    if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
      await response.body?.cancel()
      throw new Error('The URL did not return an HTML page.')
    }
    const limit = 5 * 1024 * 1024
    if (Number(response.headers.get('content-length')) > limit) {
      await response.body?.cancel()
      throw new Error('Page is larger than the 5 MB inspection limit.')
    }
    const reader = response.body?.getReader()
    if (!reader) throw new Error('The server returned an empty response.')
    const chunks: Uint8Array[] = []
    let bytes = 0
    try {
      for (;;) {
        const { done, value: chunk } = await reader.read()
        if (done) break
        bytes += chunk.byteLength
        if (bytes > limit) throw new Error('Page is larger than the 5 MB inspection limit.')
        chunks.push(chunk)
      }
    } finally {
      await reader.cancel().catch(() => undefined)
    }
    const elapsedMs = Math.round(performance.now() - started)
    const remaining = 15_000 - (performance.now() - started)
    const certificate = url.protocol === 'https:' && remaining > 200
      ? await certificateDetails(url, Math.min(2500, remaining))
      : undefined
    return {
      url: url.href,
      status: response.status,
      elapsedMs,
      bytes,
      html: decodeHtml(Buffer.concat(chunks), contentType),
      headers: Object.fromEntries(response.headers.entries()),
      inspection: { requestedUrl, checkedAt: new Date().toISOString(), redirects, tls: certificate },
    }
  } catch (error) {
    if (signal.aborted) throw new Error('The website did not finish responding within 15 seconds.')
    if (error instanceof TypeError && error.message === 'fetch failed')
      throw new Error('Could not establish a trusted connection to this website. Check the address, network connection, and the website’s TLS certificate.')
    throw error
  }
}
