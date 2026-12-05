import type { ResumeDraft, ResumeEntry } from '../types/resume'
import { resumePalettes, resumeTemplates, resolveResumeAppearance } from './templates'
import { resumePrintStyles } from './print-styles'

export const emptyResume: ResumeDraft = {
  name: '', headline: '', contact: '', summary: '', experience: [], education: [], projects: [], skills: '',
  additional: '', template: resumeTemplates[0].id, palette: 'ink',
}

const entryFields = { title: 150, organization: 150, dates: 80, details: 2200 } as const
export const resumeFieldLimits = { name: 150, headline: 150, contact: 420, summary: 1800, skills: 1500, additional: 1800 } as const
export const resumeEntryLimit = 12

function fields<T extends Record<string, number>>(input: Record<string, unknown>, shape: T) {
  return Object.fromEntries(Object.entries(shape).map(([key, limit]) => {
    const value = Object.hasOwn(input, key) ? input[key] : ''
    if (typeof value !== 'string' || value.length > limit) throw new Error('One resume field is too long or invalid.')
    return [key, value.replace(/\0/g, '')]
  })) as { [K in keyof T]: string }
}

export function validateResume(value: unknown): ResumeDraft {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Invalid resume draft.')
  const input = value as Record<string, unknown>
  const appearance = resolveResumeAppearance(input.template, input.palette)
  const entries = (key: string) => {
    const items = input[key]
    if (!Array.isArray(items) || items.length > resumeEntryLimit) throw new Error('Too many or invalid resume entries.')
    return items.map((item) => {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) throw new Error('Invalid resume entry.')
      return fields(item, entryFields)
    })
  }
  return { ...fields(input, resumeFieldLimits), ...appearance,
    experience: entries('experience'), education: entries('education'), projects: entries('projects') }
}

const escape = (value: string) => value.replace(/[&<>"']/g, (character) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!)

const lines = (value: string) => value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
const section = (id: string, name: string, content: string) => content ? `<section data-section="${id}"><h2>${name}</h2>${content}</section>` : ''
const paragraphs = (value: string) => lines(value).map((line) => `<p>${escape(line)}</p>`).join('')
const records = (entries: ResumeEntry[], bullets: boolean) => entries
  .filter((entry) => Object.values(entry).some((value) => value.trim()))
  .map((entry) => {
    const title = entry.title.trim()
    const organization = entry.organization.trim()
    const heading = title || organization ? `<h3>${escape(title || organization)}</h3>` : ''
    const affiliation = title && organization ? `<p class="resume-affiliation">${escape(organization)}</p>` : ''
    const dates = entry.dates.trim() ? `<p class="resume-date">${escape(entry.dates.trim())}</p>` : ''
    const details = lines(entry.details)
    const body = bullets && details.length
      ? '<ul>' + details.map((item) => '<li>' + escape(item.replace(/^[-•*]\s+/, '')) + '</li>').join('') + '</ul>'
      : paragraphs(entry.details)
    // Template layouts can move dates to a separate rail while keeping each entry together in reading order.
    const meta = heading || affiliation ? `<div class="resume-record-meta">${heading}${affiliation}</div>` : ''
    return `<div class="resume-record">${meta}${dates}${body ? `<div class="resume-record-body">${body}</div>` : ''}</div>`
  }).join('')

function entrySection(id: string, label: string, entries: ResumeEntry[], bullets: boolean) {
  const content = records(entries, bullets)
  return section(id, label, content ? `<div class="resume-records">${content}</div>` : '')
}

function documentHeader(draft: ResumeDraft, style: string) {
  const name = draft.name.trim()
  const headline = draft.headline.trim() ? `<p class="resume-headline">${escape(draft.headline.trim())}</p>` : ''
  const identity = `<div class="resume-identity"><h1>${escape(name || 'Your name')}</h1>${headline}</div>`
  const contact = lines(draft.contact)
  const verticalContact = ['editorial', 'ledger', 'columnist', 'executive'].includes(style)
  const contactMarkup = contact.length ? `<div class="resume-contact">${verticalContact
    ? contact.map((item) => `<p>${escape(item)}</p>`).join('')
    : `<p>${contact.map(escape).join(' · ')}</p>`}</div>` : ''
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => Array.from(word)[0]).join('').toLocaleUpperCase()
  const mark = style === 'profile' && initials ? `<span class="resume-initials" aria-hidden="true">${escape(initials)}</span>` : ''
  return `<header class="resume-doc-header">${mark}${identity}${contactMarkup}</header>`
}

function columns(variant: 'left' | 'right' | 'equal' | 'foot', left: string, right: string) {
  return left && right
    ? `<div class="resume-columns resume-columns-${variant}"><div>${left}</div><div>${right}</div></div>`
    : left || right
}

function documentBody(draft: ResumeDraft, format: string) {
  const summary = section('summary', 'Summary', paragraphs(draft.summary))
  const experience = entrySection('experience', 'Experience', draft.experience, true)
  const education = entrySection('education', 'Education', draft.education, false)
  const projects = entrySection('projects', 'Projects', draft.projects, true)
  const skills = section('skills', 'Skills', paragraphs(draft.skills))
  const additional = section('additional', 'Additional information', paragraphs(draft.additional))
  switch (format) {
    case 'skills-first': return skills + summary + experience + projects + education + additional
    case 'sidebar-left': return columns('left', summary + skills + education + additional, experience + projects)
    case 'sidebar-right': return summary + columns('right', experience + projects, skills + education + additional)
    case 'balanced': return summary + columns('equal', experience + education, projects + skills + additional)
    case 'timeline': return summary + experience + education + projects + skills + additional
    case 'project-first': return summary + projects + columns('right', experience, education + skills + additional)
    case 'education-first': return summary + education + columns('right', projects + experience, skills + additional)
    case 'executive-brief': return summary + experience + projects + columns('foot', education, skills + additional)
    case 'section-cards': return summary + columns('equal', skills + experience, projects + education + additional)
    default: return summary + experience + education + projects + skills + additional
  }
}

export function resumeMarkup(draft: ResumeDraft) {
  const { style, format } = resumeTemplates.find((item) => item.id === draft.template) ?? resumeTemplates[0]
  const palette = resumePalettes.find((item) => item.id === draft.palette) ?? resumePalettes[0]
  const css = `--resume-accent:${palette.accent};--resume-tint:${palette.tint};--resume-font:${style.family};--resume-size:${style.size}pt;--resume-gap:${style.gap}px`
  return `<article class="resume-sheet resume-style-${style.id} resume-format-${format.id}" style="${css}">
    ${documentHeader(draft, style.id)}<div class="resume-doc-body">${documentBody(draft, format.id)}</div>
  </article>`
}

export function resumeDocument(draft: ResumeDraft) {
  return `<!doctype html><html lang="en"><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>Resume</title><style>@page{size:A4;margin:14mm 15mm}body{margin:0;background:#fff}${resumePrintStyles}</style>
  <body>${resumeMarkup(draft)}</body></html>`
}
