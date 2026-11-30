import type { DetectedTechnology, InspectedWebsite, WebsiteFinding } from '../../../shared/types/website-inspector'

function attribute(tag: string, name: string) {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)
  return match?.slice(1).find((value) => value !== undefined) ?? ''
}

function tags(html: string, name: string) {
  return Array.from(html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi')), (match) => match[0])
}

function normalizedHeaders(input: Record<string, string>) {
  return Object.fromEntries(Object.entries(input).map(([key, value]) => [key.toLowerCase(), value]))
}

interface TechnologyRule {
  name: string
  category: string
  asset?: RegExp
  marker?: RegExp
  header?: [string, RegExp]
  version?: RegExp
}

const rules: TechnologyRule[] = [
  { name: 'Next.js', category: 'Web framework', asset: /\/_next\/(?:static|image)\b/i, marker: /(?:id\s*=\s*["']__NEXT_DATA__["']|self\.__next_f\.push)/i, header: ['x-powered-by', /next\.js/i] },
  { name: 'Nuxt', category: 'Web framework', asset: /\/_nuxt\//i, marker: /(?:__NUXT__|__NUXT_DATA__|nuxt-loading)/i },
  { name: 'Angular', category: 'Frontend framework', marker: /\bng-version\s*=\s*["'][\d.]+/i, version: /\bng-version\s*=\s*["']([\d.]+)/i },
  { name: 'SvelteKit', category: 'Web framework', asset: /\/_app\/immutable\//i, marker: /__sveltekit_[a-z0-9]+/i },
  { name: 'Gatsby', category: 'Web framework', asset: /(?:gatsby-(?:browser|ssr)|\/page-data\/)/i, marker: /\bid\s*=\s*["']___gatsby["']/i },
  { name: 'Astro', category: 'Web framework', asset: /\/_astro\//i, marker: /<(?:astro-island|astro-slot)\b/i },
  { name: 'React', category: 'Frontend library', asset: /(?:^|[/@-])react(?:-dom)?(?:[.@/-]|\.production)/i, marker: /\bdata-react(?:root|id)\s*=/i },
  { name: 'Vue.js', category: 'Frontend framework', asset: /(?:^|[/@-])vue(?:[.@/-]|\.runtime|\.global)/i, marker: /\bdata-v-[a-f0-9]{6,}\b/i },
  { name: 'WordPress', category: 'CMS', asset: /\/(?:wp-content|wp-includes)\//i, marker: /<meta\b[^>]*\bcontent\s*=\s*["']WordPress\s/i, version: /content\s*=\s*["']WordPress\s+([\d.]+)/i },
  { name: 'Shopify', category: 'Commerce', asset: /(?:cdn\.shopify\.com|\/cdn\/shop\/)/i, marker: /(?:Shopify\.shop\s*=|shopify-section)/i },
  { name: 'WooCommerce', category: 'Commerce', asset: /\/(?:woocommerce|wc-blocks)\//i, marker: /\bwoocommerce(?:-page|-no-js)\b/i },
  { name: 'Wix', category: 'Website builder', asset: /(?:wixstatic\.com|parastorage\.com)/i, marker: /<meta\b[^>]*content\s*=\s*["']Wix\.com/i },
  { name: 'Webflow', category: 'Website builder', asset: /(?:website-files\.com|webflow\.com\/)/i, marker: /\bdata-wf-(?:site|page)\s*=/i },
  { name: 'Squarespace', category: 'Website builder', asset: /(?:static\d*\.squarespace\.com|squarespace-cdn\.com)/i, marker: /\bStatic\.SQUARESPACE_CONTEXT\b/i },
  { name: 'Drupal', category: 'CMS', asset: /\/sites\/(?:default|all)\//i, marker: /(?:drupalSettings|<meta\b[^>]*content\s*=\s*["']Drupal)/i },
  { name: 'Joomla', category: 'CMS', marker: /<meta\b[^>]*content\s*=\s*["']Joomla!/i },
  { name: 'Ghost', category: 'CMS', marker: /<meta\b[^>]*content\s*=\s*["']Ghost\s/i, version: /content\s*=\s*["']Ghost\s+([\d.]+)/i },
  { name: 'Laravel', category: 'Server framework', header: ['set-cookie', /(?:^|[;,\s])laravel_session=/i] },
  { name: 'Django', category: 'Server framework', marker: /\bname\s*=\s*["']csrfmiddlewaretoken["']/i },
  { name: 'Express', category: 'Server framework', header: ['x-powered-by', /express/i] },
  { name: 'PHP', category: 'Server runtime', header: ['x-powered-by', /php(?:\/|\s|$)/i] },
  { name: 'ASP.NET', category: 'Server framework', header: ['x-powered-by', /asp\.net/i] },
  { name: 'Ruby on Rails', category: 'Server framework', marker: /<meta\b[^>]*\bcontent\s*=\s*["']authenticity_token["']/i },
  { name: 'Vercel', category: 'Hosting', header: ['x-vercel-id', /.+/] },
  { name: 'Netlify', category: 'Hosting', header: ['x-nf-request-id', /.+/] },
  { name: 'Cloudflare', category: 'CDN / edge', header: ['cf-ray', /.+/] },
  { name: 'Amazon CloudFront', category: 'CDN / edge', header: ['x-amz-cf-id', /.+/] },
  { name: 'Nginx', category: 'Web server', header: ['server', /nginx/i] },
  { name: 'Apache', category: 'Web server', header: ['server', /apache/i] },
  { name: 'Microsoft IIS', category: 'Web server', header: ['server', /microsoft-iis/i] },
  { name: 'LiteSpeed', category: 'Web server', header: ['server', /litespeed/i] },
  { name: 'jQuery', category: 'JavaScript library', asset: /jquery(?:[-.@/][\d.]*)?(?:\.min)?\.js/i, version: /jquery[-/]([\d.]+)(?:\.min)?\.js/i },
  { name: 'Bootstrap', category: 'CSS / UI', asset: /bootstrap(?:[-.@/][\d.]*)?(?:\.bundle)?(?:\.min)?\.(?:css|js)/i, version: /bootstrap[@/-]([\d.]+)/i },
  { name: 'Tailwind CSS', category: 'CSS / UI', asset: /(?:cdn\.tailwindcss\.com|tailwindcss(?:[@/.-]))/i },
  { name: 'Google Analytics', category: 'Analytics', asset: /(?:google-analytics\.com|googletagmanager\.com\/gtag\/js)/i, marker: /\bgtag\(\s*["']config["']/i },
  { name: 'Google Tag Manager', category: 'Tag management', asset: /googletagmanager\.com\/gtm\.js/i },
  { name: 'Plausible', category: 'Analytics', asset: /plausible\.io\/js\//i },
  { name: 'Matomo', category: 'Analytics', asset: /(?:matomo|piwik)(?:\.min)?\.js/i },
  { name: 'Hotjar', category: 'Analytics', asset: /(?:static\.hotjar\.com|script\.hotjar\.com)/i },
  { name: 'Google Fonts', category: 'Fonts', asset: /fonts\.(?:googleapis|gstatic)\.com/i },
  { name: 'Cloudinary', category: 'Media delivery', asset: /res\.cloudinary\.com/i },
  { name: 'jsDelivr', category: 'Asset CDN', asset: /cdn\.jsdelivr\.net/i },
  { name: 'cdnjs', category: 'Asset CDN', asset: /cdnjs\.cloudflare\.com/i },
  { name: 'Stripe', category: 'Payments', asset: /js\.stripe\.com/i },
  { name: 'reCAPTCHA', category: 'Bot protection', asset: /(?:google\.com|recaptcha\.net)\/recaptcha\//i },
]

export function detectTechnologies(page: InspectedWebsite): DetectedTechnology[] {
  const html = page.html
  const headers = normalizedHeaders(page.headers)
  const resources = [...tags(html, 'script'), ...tags(html, 'link'), ...tags(html, 'img')]
    .map((tag) => attribute(tag, 'src') || attribute(tag, 'href')).filter(Boolean)
  const technologies: DetectedTechnology[] = []
  for (const rule of rules) {
    const evidence: string[] = []
    const resource = rule.asset && resources.find((url) => rule.asset!.test(url))
    if (resource) evidence.push(`Asset: ${resource.slice(0, 220)}`)
    if (rule.header && rule.header[1].test(headers[rule.header[0]] ?? ''))
      evidence.push(`Response header ${rule.header[0]}: ${rule.header[0] === 'set-cookie' ? 'framework cookie name detected' : headers[rule.header[0]].slice(0, 160)}`)
    if (rule.marker?.test(html)) evidence.push(`HTML contains a ${rule.name}-specific marker.`)
    if (!evidence.length) continue
    const rawVersion = rule.version?.exec([html, ...resources].join('\n'))?.[1]
    technologies.push({ name: rule.name, category: rule.category, confidence: resource || (rule.header && evidence.some((item) => item.startsWith('Response header'))) ? 'high' : 'medium', evidence, version: rawVersion?.replace(/\.$/, '') })
  }
  const infer = (dependency: string, parent: string, category: string) => {
    if (technologies.some((item) => item.name === parent) && !technologies.some((item) => item.name === dependency))
      technologies.push({ name: dependency, category, confidence: 'medium', evidence: [`Inferred from detected ${parent}; a direct ${dependency} asset was not exposed.`] })
  }
  infer('React', 'Next.js', 'Frontend library')
  infer('React', 'Gatsby', 'Frontend library')
  infer('Vue.js', 'Nuxt', 'Frontend framework')
  if (/cloudflare/i.test(headers.server ?? '') && !technologies.some((item) => item.name === 'Cloudflare'))
    technologies.push({ name: 'Cloudflare', category: 'CDN / edge', confidence: 'high', evidence: [`Response header server: ${headers.server}`] })
  if (/netlify/i.test(headers.server ?? '') && !technologies.some((item) => item.name === 'Netlify'))
    technologies.push({ name: 'Netlify', category: 'Hosting', confidence: 'high', evidence: [`Response header server: ${headers.server}`] })
  return technologies.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
}

export function assessWebsite(page: InspectedWebsite) {
  const headers = normalizedHeaders(page.headers)
  const url = new URL(page.url)
  const https = url.protocol === 'https:'
  const findings: WebsiteFinding[] = []
  const add = (finding: WebsiteFinding) => findings.push(finding)
  add(https
    ? { id: 'https', title: 'Encrypted page connection', severity: 'pass', detail: 'The HTML response was fetched over HTTPS using normal certificate verification. This protects transport, not the trustworthiness of its content.' }
    : { id: 'https', title: 'Page uses unencrypted HTTP', severity: 'high', detail: 'Traffic to this page is not protected by HTTPS.', recommendation: 'Avoid entering passwords or payment details over HTTP. Prefer a working HTTPS address.' })
  const chain = page.inspection?.redirects ?? []
  const downgrade = chain.some((hop) => new URL(hop.url).protocol === 'https:' && new URL(hop.location).protocol === 'http:')
  if (downgrade) add({ id: 'downgrade', title: 'HTTPS redirect downgraded to HTTP', severity: 'high', detail: 'At least one redirect switched from encrypted to unencrypted transport.', recommendation: 'Do not submit sensitive information on the unencrypted destination.' })
  if (chain.some((hop) => new URL(hop.url).hostname !== new URL(hop.location).hostname))
    add({ id: 'redirect-host', title: 'Redirect crosses hostnames', severity: 'info', detail: 'The request reached another hostname. This is common for redirects and sign-in flows; review the destination shown in the redirect chain.' })
  const csp = headers['content-security-policy'] ?? ''
  const cspMeta = tags(page.html, 'meta').map((tag) => ({ name: attribute(tag, 'http-equiv'), content: attribute(tag, 'content') })).find((meta) => meta.name.toLowerCase() === 'content-security-policy')?.content ?? ''
  const policy = csp || cspMeta
  add(policy
    ? { id: 'csp', title: 'Content Security Policy found', severity: /'unsafe-eval'/.test(policy) ? 'medium' : 'pass', detail: csp ? 'An enforcing CSP response header is present. Its full effectiveness requires a policy and application review.' : 'A CSP meta element is present. Some directives require response headers.', recommendation: /'unsafe-eval'/.test(policy) ? 'The policy permits unsafe-eval, which weakens script restrictions. Review whether that permission is necessary.' : undefined }
    : { id: 'csp', title: 'No enforcing Content Security Policy found', severity: 'medium', detail: headers['content-security-policy-report-only'] ? 'A report-only policy was found; it reports violations without blocking them.' : 'Neither an enforcing CSP header nor a CSP meta element was found.', recommendation: 'Site owners can deploy an appropriate CSP to reduce the impact of injected content.' })
  if (https) {
    const hsts = headers['strict-transport-security'] ?? ''
    const hstsAge = /(?:^|;)\s*max-age\s*=\s*(\d+)/i.exec(hsts)?.[1]
    add(hstsAge && Number(hstsAge) > 0
      ? { id: 'hsts', title: 'HTTPS persistence policy enabled', severity: 'pass', detail: `HSTS max-age is ${hstsAge} seconds. Browsers that receive this policy prefer HTTPS for this host.` }
      : { id: 'hsts', title: 'HSTS protection is missing or disabled', severity: 'low', detail: 'No positive Strict-Transport-Security max-age was found.', recommendation: 'Site owners should consider HSTS after confirming HTTPS works across the intended hostnames.' })
  }
  const framing = /(?:^|;)\s*frame-ancestors\s+(?!\*(?:\s|;|$))[^;]+/i.test(csp) || /^(?:DENY|SAMEORIGIN)$/i.test((headers['x-frame-options'] ?? '').trim())
  add(framing
    ? { id: 'framing', title: 'Framing restrictions found', severity: 'pass', detail: 'An enforcing frame-ancestors directive or supported X-Frame-Options header was found.' }
    : { id: 'framing', title: 'No explicit framing protection found', severity: 'medium', detail: 'The response does not explicitly restrict which sites may frame it.', recommendation: 'Sensitive applications can use CSP frame-ancestors to reduce clickjacking exposure.' })
  add((headers['x-content-type-options'] ?? '').trim().toLowerCase() === 'nosniff'
    ? { id: 'nosniff', title: 'MIME sniffing protection enabled', severity: 'pass', detail: 'X-Content-Type-Options is set to nosniff.' }
    : { id: 'nosniff', title: 'MIME sniffing protection not found', severity: 'low', detail: 'X-Content-Type-Options: nosniff was not found.', recommendation: 'Serve correct content types and add nosniff where appropriate.' })
  add(headers['referrer-policy']
    ? { id: 'referrer', title: 'Referrer policy declared', severity: /(?:^|,)\s*unsafe-url\s*(?:,|$)/i.test(headers['referrer-policy']) ? 'medium' : 'pass', detail: `Referrer-Policy: ${headers['referrer-policy'].slice(0, 200)}`, recommendation: /unsafe-url/i.test(headers['referrer-policy']) ? 'Avoid a policy that exposes full referrer URLs across origins.' : undefined }
    : { id: 'referrer', title: 'No explicit referrer policy declared', severity: 'info', detail: 'Modern browsers apply their default policy; the website does not provide an explicit response header.' })
  add(headers['permissions-policy']
    ? { id: 'permissions', title: 'Browser feature policy declared', severity: 'pass', detail: 'A Permissions-Policy header was found. Individual feature permissions were not exercised.' }
    : { id: 'permissions', title: 'No explicit browser feature policy', severity: 'info', detail: 'No Permissions-Policy response header was found. This alone does not indicate an unsafe site.' })
  const resourceTags = [...tags(page.html, 'script'), ...tags(page.html, 'img'), ...tags(page.html, 'link'), ...tags(page.html, 'iframe'), ...tags(page.html, 'audio'), ...tags(page.html, 'video'), ...tags(page.html, 'source')]
  const resources = resourceTags.map((tag) => ({ tag, value: attribute(tag, 'src') || attribute(tag, 'href') })).filter((item) => item.value)
  const mixed = https ? resources.filter((item) => /^http:\/\//i.test(item.value)) : []
  add(!https
    ? { id: 'mixed', title: 'Mixed-content check applies to HTTPS pages', severity: 'info', detail: 'This page already uses unencrypted HTTP. The transport warning above applies to the entire page.' }
    : mixed.length
    ? { id: 'mixed', title: `${mixed.length} unencrypted resource reference${mixed.length === 1 ? '' : 's'}`, severity: mixed.some((item) => /^<(?:script|iframe|link)\b/i.test(item.tag)) ? 'high' : 'medium', detail: mixed.slice(0, 5).map((item) => item.value.slice(0, 180)).join('\n'), recommendation: 'Use HTTPS resource URLs. Browsers may block or upgrade mixed-content requests.' }
    : { id: 'mixed', title: 'No explicit HTTP resource references found', severity: 'pass', detail: 'No HTTP script, stylesheet, frame, image, or media URLs were found in the returned HTML. Dynamically loaded content was not checked.' })
  const forms = tags(page.html, 'form')
  const insecureForms = https ? forms.filter((tag) => /^http:\/\//i.test(attribute(tag, 'action'))) : []
  if (insecureForms.length) add({ id: 'forms', title: 'Form submits to an HTTP destination', severity: 'high', detail: `${insecureForms.length} form action URL(s) use unencrypted HTTP.`, recommendation: 'Do not submit sensitive information through an unencrypted form action.' })
  if (url.hostname.includes('xn--')) add({ id: 'international-domain', title: 'Internationalized hostname', severity: 'info', detail: 'This address uses an internationalized domain name. Such names are legitimate, but visually similar characters can be misleading. Verify the exact hostname before signing in.' })
  if (/^\[?[\d:a-f.]+\]?$/i.test(url.hostname) && (url.hostname.includes(':') || /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)))
    add({ id: 'ip-host', title: 'Address uses an IP hostname', severity: 'info', detail: 'An IP address is used instead of a normal domain. This is common for local tools and test sites; it is not a reputation judgment.' })
  if (url.hostname.length > 90 || url.hostname.split('.').length > 6) add({ id: 'long-host', title: 'Unusually long hostname', severity: 'low', detail: 'Review the actual registered domain, especially before entering credentials. Long hostnames alone do not prove phishing.' })
  const certificate = page.inspection?.tls
  if (certificate?.available && certificate.daysRemaining !== undefined && certificate.daysRemaining < 14)
    add({ id: 'certificate-expiry', title: 'TLS certificate expires soon', severity: 'low', detail: `The separately checked certificate expires in ${certificate.daysRemaining} day(s).`, recommendation: 'Site owners should confirm certificate renewal is working.' })
  if (page.status >= 400) add({ id: 'status', title: `Server returned HTTP ${page.status}`, severity: 'medium', detail: 'This may be an error page, access challenge, or blocked request rather than the intended website content.' })
  const riskCounts = { high: findings.filter((item) => item.severity === 'high').length, medium: findings.filter((item) => item.severity === 'medium').length, low: findings.filter((item) => item.severity === 'low').length, passed: findings.filter((item) => item.severity === 'pass').length }
  const externalHosts = [...new Set(resources.flatMap(({ value }) => { try { const resource = new URL(value, page.url); return ['https:', 'http:'].includes(resource.protocol) && resource.hostname !== url.hostname ? [resource.hostname] : [] } catch { return [] } }))]
  const scripts = tags(page.html, 'script')
  const externalScripts = scripts.filter((tag) => !!attribute(tag, 'src'))
  const thirdPartyScripts = externalScripts.filter((tag) => { try { return new URL(attribute(tag, 'src'), page.url).hostname !== url.hostname } catch { return false } })
  const integrityMissing = thirdPartyScripts.filter((tag) => !attribute(tag, 'integrity')).length
  const performance = [
    { label: 'Response time', value: `${page.elapsedMs} ms`, detail: 'HTML transfer only; not full page load or Core Web Vitals.' },
    { label: 'HTML size', value: `${Math.round(page.bytes / 1024)} KB`, detail: 'Decoded response bytes, excluding separate assets.' },
    { label: 'Compression', value: headers['content-encoding'] || 'Not declared', detail: 'Reported by the response Content-Encoding header.' },
    { label: 'Cache policy', value: headers['cache-control'] || 'Not declared', detail: 'Caching behavior also depends on intermediary and browser policies.' },
    { label: 'External scripts', value: String(externalScripts.length), detail: `${thirdPartyScripts.length} reference another hostname; ${integrityMissing} of those have no integrity attribute.` },
    { label: 'External hosts', value: String(externalHosts.length), detail: 'Resource hosts referenced in the server HTML.' },
  ]
  return {
    findings: findings.sort((a, b) => ['high', 'medium', 'low', 'info', 'pass'].indexOf(a.severity) - ['high', 'medium', 'low', 'info', 'pass'].indexOf(b.severity)),
    riskCounts,
    verdict: riskCounts.high ? 'Caution advised' : riskCounts.medium ? 'Review recommended' : 'No obvious warnings in these checks',
    verdictLevel: riskCounts.high ? 'high' as const : riskCounts.medium ? 'medium' as const : 'limited' as const,
    scope: 'This is a limited technical inspection, not a guarantee that a site is safe. Malware, phishing reputation, downloads, account flows, and JavaScript-rendered behavior were not scanned.',
    externalHosts,
    performance,
    generator: tags(page.html, 'meta').find((tag) => attribute(tag, 'name').toLowerCase() === 'generator') ? attribute(tags(page.html, 'meta').find((tag) => attribute(tag, 'name').toLowerCase() === 'generator')!, 'content') : undefined,
  }
}
