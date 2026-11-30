import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { InspectedWebsite } from '../../src/shared/types/website-inspector'
import { assessWebsite, detectTechnologies } from '../../src/features/website-inspector/services/advanced'
import { inspectWebsite, inspectionUrl } from '../../electron/features/documents/inspectWebsite'

function page(overrides: Partial<InspectedWebsite> = {}): InspectedWebsite {
  return { url: 'https://example.com/', status: 200, elapsedMs: 120, bytes: 2048, headers: {}, html: '<!doctype html><html lang="en"><title>Example</title></html>', ...overrides }
}

test('technology detection includes explicit evidence and distinguishes inferred dependencies', () => {
  const detected = detectTechnologies(page({ headers: { 'X-Vercel-ID': 'iad1::test', 'Server': 'nginx' }, html: '<script src="/_next/static/chunks/app.js"></script><script src="https://cdn.example.com/jquery-3.7.1.min.js"></script><meta name="generator" content="WordPress 6.8.1"><link href="/wp-content/theme/style.css">' }))
  assert.equal(detected.find((item) => item.name === 'Next.js')?.confidence, 'high')
  assert.equal(detected.find((item) => item.name === 'React')?.confidence, 'medium')
  assert.ok(detected.find((item) => item.name === 'React')?.evidence[0].includes('Inferred'))
  assert.equal(detected.find((item) => item.name === 'WordPress')?.version, '6.8.1')
  assert.equal(detected.find((item) => item.name === 'jQuery')?.version, '3.7.1')
  assert.ok(detected.some((item) => item.name === 'Vercel'))
  assert.ok(detected.some((item) => item.name === 'Nginx'))
})

test('ordinary words and common CSS classes are not enough to claim a technology', () => {
  assert.deepEqual(detectTechnologies(page({ html: '<main class="container flex text-xl"><p>I react to PHP, Vue, Django, and Rails news.</p></main>' })), [])
})

test('HTTPS mixed resources, insecure forms and redirects generate concrete warnings', () => {
  const result = assessWebsite(page({ html: '<script src="http://cdn.example.com/code.js"></script><form action="http://example.com/pay"></form>', inspection: { requestedUrl: 'https://start.example/', checkedAt: '2026-11-29T00:00:00Z', redirects: [{ url: 'https://start.example/', status: 302, location: 'http://middle.example/' }, { url: 'http://middle.example/', status: 301, location: 'https://example.com/' }] } }))
  for (const id of ['mixed', 'forms', 'downgrade']) assert.equal(result.findings.find((finding) => finding.id === id)?.severity, 'high')
  assert.equal(result.verdict, 'Caution advised')
  assert.ok(result.scope.includes('not a guarantee'))
  assert.ok(result.scope.includes('reputation'))
})

test('security headers are assessed without declaring that a website is safe', () => {
  const result = assessWebsite(page({ headers: { 'content-security-policy': "default-src 'self'; frame-ancestors 'none'", 'strict-transport-security': 'max-age=31536000; includeSubDomains', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'permissions-policy': 'camera=(), microphone=()' } }))
  assert.equal(result.riskCounts.high, 0)
  assert.equal(result.riskCounts.medium, 0)
  assert.equal(result.verdict, 'No obvious warnings in these checks')
  assert.equal(result.findings.find((item) => item.id === 'hsts')?.severity, 'pass')
  assert.ok(result.scope.includes('Malware'))
})

test('report-only CSP and disabled HSTS are not counted as enforcing protections', () => {
  const result = assessWebsite(page({ headers: { 'content-security-policy-report-only': "default-src 'self'", 'strict-transport-security': 'max-age=0' } }))
  assert.equal(result.findings.find((item) => item.id === 'csp')?.severity, 'medium')
  assert.equal(result.findings.find((item) => item.id === 'hsts')?.severity, 'low')
})

test('resource host analysis does not fetch external references and separates response timing', () => {
  const result = assessWebsite(page({ html: '<script src="https://cdn.example.net/code.js"></script><script data-src="http://inactive.example/file.js"></script><img src="data:image/png;base64,a">', headers: { 'content-encoding': 'br', 'cache-control': 'public,max-age=3600' } }))
  assert.deepEqual(result.externalHosts, ['cdn.example.net'])
  assert.equal(result.findings.find((item) => item.id === 'mixed')?.severity, 'pass')
  assert.equal(result.performance.find((item) => item.label === 'Compression')?.value, 'br')
})

test('inspection URLs reject credentials and non-web protocols including redirects', () => {
  for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'https://name:password@example.com']) assert.throws(() => inspectionUrl(url))
  assert.equal(inspectionUrl('/next', 'https://example.com/start').href, 'https://example.com/next')
})

test('bounded inspection records redirects, decodes HTML and rejects non-HTML/redirect loops', async (t) => {
  const server = createServer((request, response) => {
    if (request.url === '/redirect') { response.writeHead(302, { location: '/page' }); response.end(); return }
    if (request.url === '/loop') { response.writeHead(302, { location: '/loop' }); response.end(); return }
    if (request.url === '/text') { response.writeHead(200, { 'content-type': 'application/json' }); response.end('{}'); return }
    response.writeHead(200, { 'content-type': 'text/html; charset=windows-1252', 'x-powered-by': 'Express' })
    response.end(Buffer.concat([Buffer.from('<title>caf'), Buffer.from([0xe9]), Buffer.from('</title>')]))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())))
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  const inspected = await inspectWebsite(`${base}/redirect`)
  assert.equal(inspected.url, `${base}/page`)
  assert.equal(inspected.inspection?.redirects.length, 1)
  assert.equal(inspected.html, '<title>café</title>')
  assert.equal(inspected.headers['x-powered-by'], 'Express')
  await assert.rejects(inspectWebsite(`${base}/text`), /HTML/)
  await assert.rejects(inspectWebsite(`${base}/loop`), /redirect/)
})
