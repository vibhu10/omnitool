import type { InspectedPage } from '../../../shared/types/desktop'

export function analyzePage(page: InspectedPage) {
  const doc = new DOMParser().parseFromString(page.html, 'text/html')
  const absolute = (value: string | null, base = page.url) => {
    if (!value) return undefined
    try {
      const url = new URL(value ?? '', base)
      return ['http:', 'https:'].includes(url.protocol) ? url.href : undefined
    } catch {
      return undefined
    }
  }
  const base = absolute(doc.querySelector('base[href]')?.getAttribute('href') ?? null) ?? page.url
  const links = Array.from(doc.querySelectorAll('a[href]'))
    .map((anchor) => ({
      text: anchor.textContent?.trim() || '(no link text)',
      url: absolute(anchor.getAttribute('href'), base),
    }))
    .filter((link): link is { text: string; url: string } => !!link.url)
  const images = Array.from(doc.querySelectorAll('img')).map((img) => ({
    src: absolute(img.getAttribute('src'), base),
    alt: img.getAttribute('alt'),
  }))
  const headings = Array.from(doc.querySelectorAll('h1,h2,h3,h4,h5,h6')).map((heading) => ({
    level: heading.tagName,
    text: heading.textContent?.trim() ?? '',
  }))
  const title = doc.querySelector('title')?.textContent?.trim() ?? ''
  const description = doc.querySelector('meta[name="description" i]')?.getAttribute('content') ?? ''
  const canonical = absolute(
    doc.querySelector('link[rel="canonical" i]')?.getAttribute('href') ?? null,
    base,
  )
  const issues = [
    !title && 'Page title is missing.',
    !description && 'Meta description is missing.',
    headings.filter((heading) => heading.level === 'H1').length !== 1 &&
      'The page does not have exactly one H1 heading.',
    images.some((img) => img.alt === null) &&
      `${images.filter((img) => img.alt === null).length} images have no alt attribute.`,
    !doc.documentElement.lang && 'Document language is missing.',
    page.status >= 400 && `Server returned HTTP ${page.status}.`,
  ].filter((item): item is string => !!item)
  return {
    title,
    description,
    canonical,
    language: doc.documentElement.lang,
    links,
    images,
    headings,
    issues,
  }
}
