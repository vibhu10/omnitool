export const resumeStyles = [
  { id: 'classic', name: 'Classic', family: 'Arial, sans-serif', size: 10.2, gap: 13 },
  { id: 'editorial', name: 'Editorial', family: 'Georgia, serif', size: 10.5, gap: 15 },
  { id: 'executive', name: 'Executive', family: 'Arial, sans-serif', size: 10.2, gap: 14 },
  { id: 'minimal', name: 'Minimal', family: 'Arial, sans-serif', size: 10, gap: 16 },
  { id: 'ledger', name: 'Ledger', family: 'Arial, sans-serif', size: 9.9, gap: 11 },
  { id: 'studio', name: 'Studio', family: 'Arial, sans-serif', size: 10.4, gap: 15 },
  { id: 'academic', name: 'Academic', family: 'Georgia, serif', size: 10.8, gap: 14 },
  { id: 'technical', name: 'Technical', family: 'Arial, sans-serif', size: 10, gap: 12 },
  { id: 'profile', name: 'Profile', family: 'Arial, sans-serif', size: 10.3, gap: 16 },
  { id: 'folio', name: 'Folio', family: 'Georgia, serif', size: 10.7, gap: 16 },
  { id: 'columnist', name: 'Columnist', family: 'Georgia, serif', size: 10.4, gap: 13 },
  { id: 'modern', name: 'Modern', family: 'Arial, sans-serif', size: 10.2, gap: 13 },
] as const

export const resumeFormats = [
  { id: 'chronological', name: 'Chronological', summary: 'Single column · Experience first' },
  { id: 'skills-first', name: 'Skills First', summary: 'Full-width skills band · Single column' },
  { id: 'sidebar-left', name: 'Left Sidebar', summary: 'Profile and skills left · Experience right' },
  { id: 'sidebar-right', name: 'Right Sidebar', summary: 'Experience left · Skills and education right' },
  { id: 'balanced', name: 'Balanced Columns', summary: 'Full-width introduction · Two equal columns' },
  { id: 'timeline', name: 'Career Timeline', summary: 'Single column · Dates in a separate rail' },
  { id: 'project-first', name: 'Project First', summary: 'Project cards · Experience and credentials below' },
  { id: 'education-first', name: 'Education First', summary: 'Education lead · Experience and skills below' },
  { id: 'executive-brief', name: 'Career Brief', summary: 'Open work history · Skills and education at the foot' },
  { id: 'section-cards', name: 'Section Cards', summary: 'Summary panel · Separate section cards' },
] as const

export const resumePalettes = [
  { id: 'ink', name: 'Ink', accent: '#26374f', tint: '#ebeff5' }, { id: 'ocean', name: 'Ocean', accent: '#165078', tint: '#e6f2f9' },
  { id: 'forest', name: 'Forest', accent: '#245747', tint: '#e7f2ee' }, { id: 'plum', name: 'Plum', accent: '#713e69', tint: '#f6edf4' },
  { id: 'clay', name: 'Clay', accent: '#8c442c', tint: '#faefe8' }, { id: 'slate', name: 'Slate', accent: '#494f59', tint: '#edf0f3' },
  { id: 'teal', name: 'Teal', accent: '#176063', tint: '#e7f4f3' }, { id: 'navy', name: 'Navy', accent: '#183769', tint: '#ebf0f9' },
  { id: 'berry', name: 'Berry', accent: '#852e4d', tint: '#f9edf2' }, { id: 'olive', name: 'Olive', accent: '#515821', tint: '#f1f1e4' },
] as const

// Lead with different page structures and headers so the first gallery page is a useful comparison.
export const resumeTemplates = resumeFormats.flatMap((_, row) => resumeStyles.map((style, column) => {
  const format = resumeFormats[(row + column) % resumeFormats.length]
  return { id: style.id + '-' + format.id, name: style.name + ' · ' + format.name, style, format }
}))

const legacyStyles = new Map([
  ['essential', 'classic'], ['editorial', 'editorial'], ['centered', 'minimal'], ['executive', 'executive'],
  ['concise', 'ledger'], ['technical', 'technical'], ['portfolio', 'folio'], ['academic', 'academic'],
  ['profile', 'profile'], ['studio', 'studio'], ['practical', 'modern'], ['graduate', 'minimal'],
])

export function resolveResumeAppearance(template: unknown, palette: unknown) {
  const match = resumeTemplates.find((item) => item.id === template)
  if (match) {
    if (palette !== undefined && !resumePalettes.some((item) => item.id === palette)) throw new Error('Choose a resume color.')
    return { template: match.id, palette: typeof palette === 'string' ? palette : 'ink' }
  }
  if (typeof template === 'string') {
    const [previous, color, extra] = template.split('-')
    const style = legacyStyles.get(previous)
    if (style && !extra && resumePalettes.some((item) => item.id === color)) {
      const format = previous === 'academic' || previous === 'graduate' ? 'education-first' : 'chronological'
      return { template: style + '-' + format, palette: color }
    }
  }
  throw new Error('Choose a resume template.')
}
