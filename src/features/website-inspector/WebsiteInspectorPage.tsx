import { useState } from 'react'
import { ArrowRight, CheckCircle2, Code2, Copy, Download, ExternalLink, Fingerprint, Gauge, Globe, Layers3, Search, Shield, ShieldAlert, Sparkles } from 'lucide-react'
import { useWorkspace } from '../../app/workspace-context'
import { desktop } from '../../shared/services/desktop'
import { IconButton, ToolHeader } from '../../shared/components/ToolUi'
import { formatBytes } from '../screen-recorder/utils/format'
import type { InspectedWebsite } from '../../shared/types/website-inspector'
import { analyzePage } from './services/inspect'
import { assessWebsite, detectTechnologies } from './services/advanced'
import './website-inspector.css'

type Tab = 'overview' | 'technologies' | 'security' | 'performance' | 'links' | 'images' | 'headers'
type Result = { page: InspectedWebsite; analysis: ReturnType<typeof analyzePage>; technologies: ReturnType<typeof detectTechnologies>; security: ReturnType<typeof assessWebsite> }

export function WebsiteInspectorPage() {
  const { run } = useWorkspace()
  const [url, setUrl] = useState('')
  const [result, setResult] = useState<Result>()
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState<Tab>('overview')
  const [exported, setExported] = useState('')
  const [query, setQuery] = useState('')
  const [showPassed, setShowPassed] = useState(false)
  const inspect = async () => {
    if (busy) return
    setBusy(true)
    setExported('')
    await run(async () => {
      const page = await desktop().documents.inspectWebsite(url)
      setResult({ page, analysis: analyzePage(page), technologies: detectTechnologies(page), security: assessWebsite(page) })
      setTab('overview')
      setQuery('')
    })
    setBusy(false)
  }
  const exportReport = () => {
    if (!result) return
    void run(async () => {
      const file = await desktop().workspace.exportText('omnitool-website-report.json', JSON.stringify({ inspectedAt: result.page.inspection?.checkedAt ?? new Date().toISOString(), url: result.page.url, status: result.page.status, elapsedMs: result.page.elapsedMs, bytes: result.page.bytes, headers: result.page.headers, inspection: result.page.inspection, ...result.analysis, technologies: result.technologies, security: result.security }, null, 2))
      if (file) setExported(`Report saved: ${file}`)
    })
  }
  const matches = (value: string) => value.toLowerCase().includes(query.trim().toLowerCase())
  const filteredTechnologies = result?.technologies.filter((item) => matches(`${item.name} ${item.category}`)) ?? []
  const filteredLinks = result?.analysis.links.filter((item) => matches(`${item.text} ${item.url}`)) ?? []
  const filteredImages = result?.analysis.images.filter((item) => matches(`${item.src ?? ''} ${item.alt ?? ''}`)) ?? []
  const filteredHeaders = Object.entries(result?.page.headers ?? {}).filter(([name, value]) => matches(`${name} ${value}`))
  return (
    <section className="tool-page website-inspector-page" aria-busy={busy}>
      <ToolHeader title="Website Inspector" detail="Understand the stack. Inspect the details. Check the signals.">
        {result && <button className="utility-button" onClick={exportReport}><Download size={16} /> Export report</button>}
      </ToolHeader>
      <form className="inspector-search advanced-inspector-search" onSubmit={(event) => { event.preventDefault(); void inspect() }}>
        <label className="filter-input"><Globe size={19} /><input aria-label="Website URL" placeholder="Enter a website, e.g. example.com" required maxLength={2048} value={url} onChange={(event) => setUrl(event.target.value)} /></label>
        <button className="utility-button primary" disabled={busy || !window.omniTool} type="submit"><Search size={17} />{busy ? 'Inspecting…' : 'Inspect'}</button>
      </form>
      <p className="inspector-scope-note"><Shield size={14} /> Reads server HTML without running the website’s scripts. No sign-in, no page execution.</p>
      {exported && <p className="success-notice" role="status">{exported}</p>}
      {busy && <div className="inspection-loading" role="status"><span className="inspection-spinner" /><div><strong>Looking beneath the surface</strong><p>Reading headers, technology fingerprints, transport, and page structure…</p></div></div>}
      {result ? <>
        <div className="inspector-result-heading"><div><span className="inspector-kicker">INSPECTION RESULTS</span><h4>{new URL(result.page.url).hostname}</h4><p className="inspected-url">{result.page.url}</p></div><span className={`inspector-http-status ${result.page.status >= 400 ? 'has-warning' : ''}`}>HTTP {result.page.status}</span></div>
        <div className="inspector-metrics">
          <button onClick={() => { setTab('technologies'); setQuery('') }}><Code2 size={19} /><strong>{result.technologies.length}</strong><span>Technologies detected</span><ArrowRight size={14} /></button>
          <button onClick={() => { setTab('security'); setQuery('') }}><ShieldAlert size={19} /><strong>{result.security.riskCounts.high + result.security.riskCounts.medium}</strong><span>Warnings to review</span><ArrowRight size={14} /></button>
          <button onClick={() => { setTab('performance'); setQuery('') }}><Gauge size={19} /><strong>{result.page.elapsedMs}<small> ms</small></strong><span>HTML response time</span><ArrowRight size={14} /></button>
          <button onClick={() => { setTab('links'); setQuery('') }}><ExternalLink size={19} /><strong>{result.analysis.links.length}</strong><span>Links in the HTML</span><ArrowRight size={14} /></button>
        </div>
        <div className="inspector-tabs" role="tablist" aria-label="Inspection results">{(['overview', 'technologies', 'security', 'performance', 'links', 'images', 'headers'] as const).map((value) => <button role="tab" key={value} aria-selected={tab === value} aria-controls={`inspection-${value}`} id={`inspection-tab-${value}`} className={tab === value ? 'is-active' : ''} onClick={() => { setTab(value); setQuery('') }}>{value[0].toUpperCase() + value.slice(1)}{value === 'technologies' && <span aria-hidden="true">{result.technologies.length}</span>}</button>)}</div>
        <div id={`inspection-${tab}`} role="tabpanel" aria-labelledby={`inspection-tab-${tab}`} className="inspector-tab-content">
          {tab === 'overview' && <>
            <div className={`inspector-safety-banner risk-${result.security.verdictLevel}`}><Shield size={24} /><div><strong>{result.security.verdict}</strong><p>{result.security.scope}</p></div><button className="utility-button" onClick={() => setTab('security')}>See checks <ArrowRight size={14} /></button></div>
            <div className="inspector-overview inspector-overview-advanced"><section className="inspector-card"><h4>Page identity</h4><dl className="metadata-list"><dt>Title</dt><dd>{result.analysis.title || 'Missing'}</dd><dt>Description</dt><dd>{result.analysis.description || 'Missing'}</dd><dt>Canonical</dt><dd>{result.analysis.canonical || 'Missing'}</dd><dt>Language</dt><dd>{result.analysis.language || 'Missing'}</dd><dt>Generator</dt><dd>{result.security.generator || 'Not declared'}</dd><dt>HTML size</dt><dd>{formatBytes(result.page.bytes)}</dd></dl></section>
              <section className="inspector-card"><div className="inspector-card-heading"><h4>Technology snapshot</h4><button onClick={() => setTab('technologies')}>View evidence <ArrowRight size={13} /></button></div>{result.technologies.length ? <div className="technology-chips">{result.technologies.slice(0, 10).map((item) => <button key={item.name} onClick={() => setTab('technologies')}><Layers3 size={14} />{item.name}{item.version && <small>{item.version}</small>}</button>)}</div> : <p className="helper-text">No recognized public fingerprints were found. A website can hide its stack or render it with JavaScript.</p>}<p className="inspector-evidence-note">Detected from public response headers and HTML. Server-side languages, databases, and hidden services may be impossible to identify.</p></section>
              <section className="inspector-card"><h4>SEO & structure checks</h4>{result.analysis.issues.length ? <ul className="inspection-issues">{result.analysis.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul> : <p className="inspector-positive"><CheckCircle2 size={16} /> No issues in the structural checks performed.</p>}</section>
              <section className="inspector-card"><h4>Heading outline</h4><div className="heading-list">{result.analysis.headings.slice(0, 80).map((heading, index) => <div key={index}><code>{heading.level}</code><span>{heading.text || '(empty heading)'}</span></div>)}{!result.analysis.headings.length && <p className="helper-text">No headings found.</p>}</div></section></div>
          </>}
          {tab === 'technologies' && <><div className="inspector-section-heading"><div><h4>What powers this website?</h4><p>Every detection includes evidence. “Medium” signals can be inferred or ambiguous.</p></div><label className="filter-input"><Search size={15} /><input aria-label="Filter technologies" placeholder="Filter by name or category" value={query} onChange={(event) => setQuery(event.target.value)} /></label></div><div className="technology-grid">{filteredTechnologies.map((technology) => <details className="technology-card" key={technology.name}><summary><span className="technology-symbol"><Code2 size={21} /></span><span><strong>{technology.name}{technology.version && <small>{technology.version}</small>}</strong><em>{technology.category}</em></span><span className={`technology-confidence confidence-${technology.confidence}`}>{technology.confidence}</span></summary><div className="technology-evidence"><span>DETECTION EVIDENCE</span>{technology.evidence.map((evidence) => <p key={evidence}>{evidence}</p>)}</div></details>)}</div>{!filteredTechnologies.length && <div className="inspector-panel-empty"><Fingerprint size={32} /><strong>{query ? 'No technologies match this filter' : 'No recognizable fingerprints found'}</strong><p>Hidden backend technologies cannot be reliably inferred from the page response.</p></div>}<p className="inspector-evidence-note">Technology identification is heuristic, not a complete dependency inventory or a vulnerability scan. Versions are shown only when exposed in a recognizable public signal.</p></>}
          {tab === 'security' && <><div className={`inspector-safety-banner risk-${result.security.verdictLevel}`}><Shield size={25} /><div><strong>{result.security.verdict}</strong><p>{result.security.scope}</p></div></div><div className="inspector-security-counts"><span><b>{result.security.riskCounts.high}</b> higher-priority</span><span><b>{result.security.riskCounts.medium}</b> configuration warnings</span><span><b>{result.security.riskCounts.passed}</b> positive checks</span><label><input type="checkbox" checked={showPassed} onChange={(event) => setShowPassed(event.target.checked)} />Show positive checks</label></div><div className="security-findings">{result.security.findings.filter((finding) => showPassed || finding.severity !== 'pass').map((finding) => <details className={`security-finding severity-${finding.severity}`} key={finding.id}><summary><span className="finding-dot" /><strong>{finding.title}</strong><span className="finding-severity">{finding.severity === 'pass' ? 'positive' : finding.severity}</span></summary><div><p>{finding.detail}</p>{finding.recommendation && <p className="finding-recommendation"><strong>What to do</strong>{finding.recommendation}</p>}</div></details>)}</div>{result.page.inspection?.tls && <section className="inspector-card tls-card"><h4>TLS certificate details</h4>{result.page.inspection.tls.available ? <dl className="metadata-list"><dt>Protocol</dt><dd>{result.page.inspection.tls.protocol ?? 'Unavailable'}</dd><dt>Issued to</dt><dd>{result.page.inspection.tls.subject ?? 'Unavailable'}</dd><dt>Issuer</dt><dd>{result.page.inspection.tls.issuer ?? 'Unavailable'}</dd><dt>Expires</dt><dd>{result.page.inspection.tls.validTo ? `${new Date(result.page.inspection.tls.validTo).toLocaleDateString()} (${result.page.inspection.tls.daysRemaining} days)` : 'Unavailable'}</dd></dl> : <p className="helper-text">Certificate metadata was not available.</p>}<p className="inspector-evidence-note">{result.page.inspection.tls.note}</p></section>}<section className="inspector-card"><h4>Redirect chain</h4><div className="redirect-chain"><p><span>START</span>{result.page.inspection?.requestedUrl ?? result.page.url}</p>{result.page.inspection?.redirects.map((hop, index) => <p key={index}><span>{hop.status} →</span>{hop.location}</p>)}{!result.page.inspection?.redirects.length && <p className="helper-text">No HTTP redirects were observed.</p>}</div></section></>}
          {tab === 'performance' && <><p className="inspector-evidence-note">These metrics describe the HTML response and its declared resources. They do not measure full browser loading, script execution, real-user performance, or Core Web Vitals.</p><div className="inspector-performance-grid">{result.security.performance.map((metric) => <article className="inspector-card" key={metric.label}><span>{metric.label}</span><strong>{metric.value}</strong><p>{metric.detail}</p></article>)}</div><section className="inspector-card"><h4>External resource hosts</h4><div className="external-hosts">{result.security.externalHosts.map((host) => <code key={host}>{host}</code>)}{!result.security.externalHosts.length && <p className="helper-text">No external resource hosts were found in the returned HTML.</p>}</div></section></>}
          {(['links', 'images', 'headers'] as Tab[]).includes(tab) && <><label className="filter-input inspector-table-filter"><Search size={15} /><input aria-label={`Filter ${tab}`} placeholder={`Search ${tab}…`} value={query} onChange={(event) => setQuery(event.target.value)} /></label><div className="data-table-wrap"><table className="data-table"><thead><tr>{tab === 'links' ? <><th>Link text</th><th>Destination</th><th /></> : tab === 'images' ? <><th>Image URL</th><th>Alt text</th></> : <><th>Header</th><th>Value</th></>}</tr></thead><tbody>{tab === 'links' && filteredLinks.slice(0, 500).map((link, index) => <tr key={index}><td>{link.text}</td><td>{link.url}</td><td><IconButton icon={Copy} label="Copy link URL" onClick={() => void run(() => desktop().workspace.copyText(link.url))} /></td></tr>)}{tab === 'images' && filteredImages.slice(0, 500).map((image, index) => <tr key={index}><td>{image.src ?? 'Embedded or lazy-loaded image'}</td><td>{image.alt === null ? 'Missing alt attribute' : image.alt || '(decorative)'}</td></tr>)}{tab === 'headers' && filteredHeaders.map(([name, value]) => <tr key={name}><td>{name}</td><td>{name.toLowerCase() === 'set-cookie' ? 'Cookie values hidden in this view. Included in the locally exported report.' : value}</td></tr>)}</tbody></table></div><p className="helper-text">{tab === 'links' ? `${Math.min(filteredLinks.length, 500)} of ${filteredLinks.length} matching links` : tab === 'images' ? `${Math.min(filteredImages.length, 500)} of ${filteredImages.length} matching images` : `${filteredHeaders.length} matching headers`}</p></>}
        </div>
      </> : !busy && <div className="inspector-welcome"><div className="inspector-welcome-mark"><Globe size={35} /><Sparkles size={15} /></div><span className="inspector-kicker">A CLEARER VIEW OF THE WEB</span><h4>Discover what’s behind a website.</h4><p>Explore technologies, inspect security signals, and get a useful technical report—all without opening the site in a browser.</p><div className="inspector-welcome-features"><div><Code2 size={22} /><strong>Technology detection</strong><span>Frameworks, CMS, hosting, libraries, analytics, and the evidence behind each match.</span></div><div><Shield size={22} /><strong>Security signals</strong><span>HTTPS, redirect destinations, mixed content, certificates, and protective headers.</span></div><div><Gauge size={22} /><strong>Practical insights</strong><span>Metadata, structure, response timing, resource hosts, and an exportable report.</span></div></div></div>}
    </section>
  )
}
