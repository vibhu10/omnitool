import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { resumeMarkup } from '../../shared/resume/document'
import { resumeFormats, resumePalettes, resumeStyles, resumeTemplates } from '../../shared/resume/templates'
import { templateSample } from './template-sample'

const pageSize = 12

export function ResumeTemplateGallery({ selected, palette, onSelect, onPalette }: {
  selected: string
  palette: string
  onSelect(template: string): void
  onPalette(color: string): void
}) {
  const [format, setFormat] = useState('')
  const [style, setStyle] = useState('')
  const [page, setPage] = useState(0)
  const shown = resumeTemplates.filter((item) => (!format || item.format.id === format) && (!style || item.style.id === style))
  const pages = Math.max(1, Math.ceil(shown.length / pageSize))
  const activePalette = resumePalettes.find((item) => item.id === palette) ?? resumePalettes[0]
  return <div className="resume-controls resume-gallery">
    <div className="resume-gallery-filters">
      <label className="field-label">Page layout<select aria-label="Page layout" value={format} onChange={(event) => { setFormat(event.target.value); setPage(0) }}>
        <option value="">All layouts</option>
        {resumeFormats.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label className="field-label">Design style<select aria-label="Design style" value={style} onChange={(event) => { setStyle(event.target.value); setPage(0) }}>
        <option value="">All styles</option>
        {resumeStyles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label className="field-label">Accent color
        <span className="resume-palette-picker">
          <span className="resume-swatch" style={{ backgroundColor: activePalette.accent }} aria-hidden="true" />
          <select aria-label="Accent color" value={palette} onChange={(event) => onPalette(event.target.value)}>
            {resumePalettes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </span>
      </label>
    </div>
    <p className="muted" aria-live="polite">{shown.length} {shown.length === 1 ? 'design' : 'designs'}</p>
    <div className="resume-template-grid" aria-label="Resume templates">
      {shown.slice(page * pageSize, (page + 1) * pageSize).map((template) => <button type="button" className="resume-template"
        key={template.id} aria-label={template.name} aria-pressed={selected === template.id}
        title={template.format.summary} onClick={() => onSelect(template.id)}>
        <span className="resume-thumb" aria-hidden="true">
          <span className="resume-thumb-page"
            dangerouslySetInnerHTML={{ __html: resumeMarkup({ ...templateSample, template: template.id, palette }) }} />
        </span>
        <span className="resume-template-label"><strong>{template.style.name}</strong><span>{template.format.name}</span></span>
      </button>)}
    </div>
    {pages > 1 && <nav className="resume-gallery-pages" aria-label="Template pages">
      <button className="utility-button" type="button" disabled={page === 0} onClick={() => setPage(page - 1)}
        aria-label="Previous templates"><ChevronLeft size={16} />Previous</button>
      <span aria-live="polite">{page + 1} / {pages}</span>
      <button className="utility-button" type="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}
        aria-label="Next templates">Next<ChevronRight size={16} /></button>
    </nav>}
  </div>
}
