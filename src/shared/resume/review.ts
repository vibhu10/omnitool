import type { ResumeDraft, ResumeSuggestion } from '../types/resume'

const headingLines = ['summary', 'profile', 'experience', 'work experience', 'employment', 'education', 'skills',
  'technical skills', 'projects', 'certifications', 'additional information']
const stopWords = new Set(['about', 'also', 'and', 'are', 'both', 'can', 'for', 'from', 'have', 'include', 'into',
  'knowledge', 'more', 'must', 'our', 'role', 'that', 'the', 'their', 'this', 'using', 'will', 'with', 'work', 'your', 'years'])

export function draftReviewText(draft: ResumeDraft) {
  const entries = (key: 'experience' | 'education' | 'projects') => draft[key]
    .map((entry) => [entry.title, entry.organization, entry.dates, entry.details].filter((part) => part.trim()).join('\n'))
    .filter(Boolean).join('\n\n')
  const sections = [
    ['Summary', draft.summary], ['Experience', entries('experience')], ['Education', entries('education')],
    ['Projects', entries('projects')], ['Skills', draft.skills], ['Additional information', draft.additional],
  ]
  return [draft.headline, ...sections.filter(([, body]) => body.trim()).map(([heading, body]) => heading + '\n' + body)].filter(Boolean).join('\n\n')
}

export function hideContactDetails(value: string) {
  return value.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email removed]')
    .replace(/(?:https?:\/\/|www\.)[^\s<>]+/gi, '[link removed]')
    .replace(/(?<!\w)(?:\+?\d[\d ().-]{8,}\d)(?!\w)/g, (match) =>
      /^(?:19|20)\d{2}\s*[-–]\s*(?:19|20)\d{2}$/.test(match.trim()) ? match : '[number removed]')
}

export function reviewResumeLocally(resume: string, target = ''): ResumeSuggestion[] {
  const lines = resume.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  if (!lines.length) return []
  const headings = new Set(lines.map((line) => line.toLowerCase().replace(/:$/, '')))
  const words = resume.trim().split(/\s+/).length
  const tips: ResumeSuggestion[] = []
  const add = (area: string, recommendation: string) => tips.push({ area, recommendation })
  if (!['summary', 'profile'].some((heading) => headings.has(heading)))
    add('Summary', 'Add a short summary that names the role you want and two strengths you can demonstrate.')
  if (!['experience', 'work experience', 'employment', 'projects'].some((heading) => headings.has(heading)))
    add('Experience', 'Use a clear Experience or Projects heading so readers can find the work that supports your application.')
  if (!lines.some((line) => /\d+(?:[.,]\d+)?\s?(?:%|customers|users|hours|days|accounts|projects|requests)\b/i.test(line) || /\d+\s?%/.test(line)))
    add('Impact', 'Where you can verify a result, describe the work and its outcome. A count, percentage, or time saved can make the result easier to understand.')
  if (!['skills', 'technical skills'].some((heading) => headings.has(heading)))
    add('Skills', 'List the tools and skills you can demonstrate. Use conventional names so they are easy to search.')
  if (lines.some((line) => line.length > 210))
    add('Readability', 'Break long paragraphs into short points. Put the result and the action near the start of each point.')
  if (words > 850) add('Length', 'Review older or less relevant details. Keep the strongest evidence for your target role near the top.')
  if (lines.length > 10 && headingLines.filter((heading) => headings.has(heading)).length < 2)
    add('Structure', 'Use standard section names such as Experience, Education, and Skills to make the resume easier to scan.')
  const present = new Set((resume.toLowerCase().match(/[a-z][a-z0-9+#.]{2,}/g) ?? []).map((word) => word.replace(/\.$/, '')))
  const gaps = Array.from(new Set((target.toLowerCase().match(/[a-z][a-z0-9+#.]{3,}/g) ?? [])
    .map((word) => word.replace(/\.$/, '')))).filter((word) => !stopWords.has(word) && !present.has(word)).slice(0, 6)
  if (gaps.length)
    add('Target role', `Review these words from the job description: ${gaps.join(', ')}. Mention a requirement only if you can support it with your work.`)
  if (!tips.length) add('Final check', 'Confirm job titles, dates, links, and results against your own records, then review the exported PDF.')
  return tips
}
