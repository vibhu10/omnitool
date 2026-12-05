import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Download, FileText, LayoutTemplate, ListChecks, Plus, Sparkles, Trash2, Upload } from 'lucide-react'
import { ToolHeader } from '../../shared/components/ToolUi'
import { desktop, messageOf } from '../../shared/services/desktop'
import { emptyResume, resumeEntryLimit, resumeFieldLimits, resumeMarkup, validateResume } from '../../shared/resume/document'
import { resumePrintStyles } from '../../shared/resume/print-styles'
import { resumeTemplates } from '../../shared/resume/templates'
import { draftReviewText, hideContactDetails, reviewResumeLocally } from '../../shared/resume/review'
import type { ResumeDraft, ResumeEntry, ResumeSuggestion } from '../../shared/types/resume'
import { draftFromImportedText, readResumeFile } from './import-resume'
import { ResumeTemplateGallery } from './ResumeTemplateGallery'
import { templateSample } from './template-sample'
import './resume-builder.css'

const draftKey = 'omnitool:resume-draft:1'
const blankEntry: ResumeEntry = { title: '', organization: '', dates: '', details: '' }
const tabs = [
  { id: 'write', title: 'Write', icon: FileText }, { id: 'templates', title: 'Templates', icon: LayoutTemplate },
  { id: 'review', title: 'Review', icon: ListChecks },
] as const
type Tab = typeof tabs[number]['id']

function loadDraft() {
  try {
    const saved = localStorage.getItem(draftKey)
    return saved ? validateResume(JSON.parse(saved)) : emptyResume
  } catch { return emptyResume }
}

export function ResumeBuilderPage() {
  const [draft, setDraft] = useState(loadDraft)
  const [tab, setTab] = useState<Tab>(() => draft.name || draft.contact || draftReviewText(draft) ? 'write' : 'templates')
  const [imported, setImported] = useState<{ name: string; text: string }>()
  const [reviewSource, setReviewSource] = useState<'draft' | 'imported'>('draft')
  const [replace, setReplace] = useState(false)
  const [target, setTarget] = useState('')
  const [sharedText, setSharedText] = useState<string>()
  const [consent, setConsent] = useState(false)
  const [aiAvailable, setAiAvailable] = useState(false)
  const [suggestions, setSuggestions] = useState<ResumeSuggestion[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saved, setSaved] = useState(true)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    try { localStorage.setItem(draftKey, JSON.stringify(draft)); setSaved(true) }
    catch { setSaved(false) }
  }, [draft])
  useEffect(() => {
    if (tab !== 'review') return
    let alive = true
    void desktop().resume.aiAvailable().then((value) => { if (alive) setAiAvailable(value) }).catch(() => {
      if (alive) setAiAvailable(false)
    })
    return () => { alive = false }
  }, [tab])

  const work = async (action: () => Promise<void>) => {
    setBusy(true)
    setError('')
    setNotice('')
    try { await action() }
    catch (failure) { setError(messageOf(failure)) }
    finally { setBusy(false) }
  }
  const edit = (value: Partial<ResumeDraft>) => {
    setDraft((current) => ({ ...current, ...value }))
    setSharedText(undefined)
    setConsent(false)
    setSuggestions(undefined)
  }
  const chooseReviewSource = (value: 'draft' | 'imported') => {
    setReviewSource(value)
    setSharedText(undefined)
    setConsent(false)
    setSuggestions(undefined)
  }
  const importDraft = () => {
    if (!imported) return
    edit({ ...draftFromImportedText(imported.text, draft.template), palette: draft.palette })
    setReplace(false)
    setTab('write')
    setNotice('Imported text is in your draft. Review the fields and separate entries before exporting.')
  }
  const draftText = draftReviewText(draft)
  const text = reviewSource === 'imported' && imported ? imported.text : draftText
  const localTips = reviewResumeLocally(text, target)
  const redacted = sharedText ?? hideContactDetails(reviewSource === 'imported' && imported
    ? draftReviewText(draftFromImportedText(imported.text, draft.template)) : draftText).slice(0, 20_000)
  const active = resumeTemplates.find((item) => item.id === draft.template) ?? resumeTemplates[0]
  const samplePreview = tab === 'templates' && !draft.name && !draft.contact && !draftText
  const preview = samplePreview ? { ...templateSample, template: draft.template, palette: draft.palette } : draft

  return <section className="tool-page resume-builder">
    <style>{resumePrintStyles}</style>
    <ToolHeader title="Resume Builder" detail="Write, review, and export a resume">
      <button className="utility-button" type="button" disabled={busy} onClick={() => input.current?.click()}><Upload size={16} />Import resume</button>
      <button className="utility-button primary" type="button" disabled={busy || !draft.name.trim()} onClick={() => void work(async () => {
        if (await desktop().resume.exportPdf(draft)) setNotice('Resume PDF saved.')
      })}><Download size={16} />Save PDF</button>
    </ToolHeader>
    <input ref={input} type="file" accept=".pdf,.docx,.txt" aria-label="Choose a resume file" hidden onChange={(event) => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (!file) return
      void work(async () => {
        setImported({ name: file.name, text: await readResumeFile(file) })
        chooseReviewSource('imported')
        setReplace(false)
        setTab('review')
        setNotice('Resume imported for review.')
      })
    }} />
    {notice && <p className="success-notice" role="status">{notice}</p>}
    {error && <p className="error-notice" role="alert">{error}</p>}
    <div className={'resume-layout' + (tab === 'templates' ? ' is-gallery' : '')}>
      <div className="resume-work">
        <nav className="resume-tabs" aria-label="Resume workspace">
          {tabs.map(({ id, title, icon: Icon }) => <button type="button" key={id} aria-pressed={id === tab} onClick={() => setTab(id)}>
            <Icon size={16} aria-hidden="true" />{title}
          </button>)}
        </nav>
        {tab === 'write' && <div className="resume-controls">
          <div className="resume-form-grid">
            <TextField label="Full name" value={draft.name} maxLength={resumeFieldLimits.name} onChange={(name) => edit({ name })} />
            <TextField label="Target title" value={draft.headline} maxLength={resumeFieldLimits.headline} onChange={(headline) => edit({ headline })} />
          </div>
          <TextField label="Contact and links" value={draft.contact} maxLength={resumeFieldLimits.contact}
            onChange={(contact) => edit({ contact })} rows={2} placeholder="City · email · phone · portfolio" />
          <TextField label="Professional summary" value={draft.summary} maxLength={resumeFieldLimits.summary}
            onChange={(summary) => edit({ summary })} rows={3} />
          <Entries title="Experience" itemLabel="position" organizationLabel="Employer" entries={draft.experience} onChange={(experience) => edit({ experience })} />
          <Entries title="Education" itemLabel="education" organizationLabel="School" entries={draft.education} onChange={(education) => edit({ education })} />
          <Entries title="Projects" itemLabel="project" organizationLabel="Organization or link" entries={draft.projects} onChange={(projects) => edit({ projects })} />
          <TextField label="Skills" value={draft.skills} maxLength={resumeFieldLimits.skills} onChange={(skills) => edit({ skills })} rows={2} />
          <TextField label="Additional information" value={draft.additional} maxLength={resumeFieldLimits.additional}
            onChange={(additional) => edit({ additional })} rows={2} placeholder="Certifications, languages, or awards" />
          <p className="muted">{saved ? 'Draft saved on this device.' : 'Local storage is unavailable. Keep this window open until you save your PDF.'}</p>
        </div>}
        {tab === 'templates' && <ResumeTemplateGallery selected={draft.template} palette={draft.palette}
          onSelect={(template) => edit({ template })} onPalette={(palette) => edit({ palette })} />}
        {tab === 'review' && <div className="resume-controls">
          {imported && <div className="resume-import-summary">
            <div><strong>{imported.name}</strong><p className="muted">PDF, Word, and TXT imports can be reviewed or loaded into the editor.</p></div>
            <button className="utility-button" type="button" disabled={busy} onClick={() => {
              if (draft.name.trim() || draft.contact.trim() || draftText) setReplace(true)
              else importDraft()
            }}>Use as draft</button>
            {replace && <div className="tool-actions">
              <button className="utility-button danger" type="button" onClick={importDraft}>Replace current draft</button>
              <button className="utility-button" type="button" onClick={() => setReplace(false)}>Cancel</button>
            </div>}
          </div>}
          <label className="field-label">Resume to review<select value={reviewSource} onChange={(event) => chooseReviewSource(event.target.value as 'draft' | 'imported')}>
            <option value="draft">Current draft</option>
            {imported && <option value="imported">Imported resume</option>}
          </select></label>
          {reviewSource === 'imported' && imported && <details><summary>View imported text</summary><pre className="resume-import-text">{imported.text}</pre></details>}
          <TextField label="Job description (optional)" value={target} maxLength={3500} rows={3} onChange={(value) => {
            setTarget(value)
            setConsent(false)
            setSuggestions(undefined)
          }} />
          <Suggestions title="Local feedback" items={localTips} empty="Write a draft or import a resume to get feedback." />
          <div className="resume-ai">
            <h3><Sparkles size={17} /> AI review</h3>
            {aiAvailable ? <>
              <p className="muted">Pro review sends the text below and your optional job description to OpenAI. Remove private details before submitting.</p>
              <TextField label="Resume text to send" value={redacted} maxLength={20_000} rows={5}
                onChange={(value) => { setSharedText(value); setConsent(false); setSuggestions(undefined) }} />
              <label className="resume-consent"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />Send this text for AI review</label>
              <button className="utility-button primary" type="button" disabled={busy || !consent || redacted.trim().length < 40} onClick={() => void work(async () => {
                setSuggestions(await desktop().resume.review({ resume: redacted, target }))
              })}><Sparkles size={16} />Review with AI</button>
            </> : <p className="muted">AI review becomes available when OmniTool’s billing server enables it. Local feedback works offline.</p>}
          </div>
          {suggestions && <Suggestions title="AI suggestions" items={suggestions} empty="No suggestions returned." />}
        </div>}
      </div>
      <aside className="resume-preview" aria-label="Resume preview">
        <div className="resume-preview-head"><div><strong>{samplePreview ? 'Sample preview' : 'Preview'}</strong><span>{active.name}</span></div>
          {tab === 'templates' && <button className="utility-button primary" type="button" onClick={() => setTab('write')}>Use template</button>}
        </div>
        <div className="resume-paper" dangerouslySetInnerHTML={{ __html: resumeMarkup(preview) }} />
      </aside>
    </div>
  </section>
}

function TextField({ label, value, onChange, maxLength, rows, placeholder }: {
  label: string; value: string; onChange(value: string): void; maxLength: number; rows?: number; placeholder?: string
}) {
  return <label className="field-label">{label}{rows
    ? <textarea rows={rows} value={value} maxLength={maxLength} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    : <input value={value} maxLength={maxLength} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />}</label>
}

function Entries({ title, itemLabel, organizationLabel, entries, onChange }: {
  title: string; itemLabel: string; organizationLabel: string; entries: ResumeEntry[]; onChange(entries: ResumeEntry[]): void
}) {
  const change = (index: number, patch: Partial<ResumeEntry>) => onChange(entries.map((entry, position) => position === index ? { ...entry, ...patch } : entry))
  return <section className="resume-entries" aria-label={title}>
    <div className="resume-entry-head"><h3>{title}</h3>
      <button className="utility-button" type="button" disabled={entries.length === resumeEntryLimit}
        onClick={() => onChange([...entries, { ...blankEntry }])}><Plus size={15} />Add {itemLabel}</button>
    </div>
    {entries.map((entry, index) => <fieldset key={index} className="resume-entry-form">
      <legend>{title} {index + 1}</legend>
      <div className="resume-form-grid">
        <TextField label="Title" value={entry.title} maxLength={150} onChange={(value) => change(index, { title: value })} />
        <TextField label={organizationLabel} value={entry.organization} maxLength={150} onChange={(value) => change(index, { organization: value })} />
      </div>
      <TextField label="Dates" value={entry.dates} maxLength={80} onChange={(value) => change(index, { dates: value })} />
      <TextField label="Details" value={entry.details} maxLength={2200} rows={3} onChange={(value) => change(index, { details: value })}
        placeholder="Put each result or detail on its own line" />
      <button className="utility-button danger" type="button" aria-label={'Remove ' + itemLabel + ' ' + (index + 1)}
        onClick={() => onChange(entries.filter((_, position) => position !== index))}><Trash2 size={15} />Remove</button>
    </fieldset>)}
  </section>
}

function Suggestions({ title, items, empty }: { title: string; items: ResumeSuggestion[]; empty: ReactNode }) {
  return <section className="resume-suggestions" aria-label={title}><h3>{title}</h3>
    {items.length > 0 ? <ul>{items.map((item, index) => <li key={index}><strong>{item.area}</strong><p>{item.recommendation}</p></li>)}</ul>
      : <p className="muted">{empty}</p>}
  </section>
}
