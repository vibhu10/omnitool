export function parsePageSelection(value: string, pageCount: number): number[] {
  if (!value.trim()) return Array.from({ length: pageCount }, (_, index) => index)
  const pages = new Set<number>()
  for (const part of value.split(',')) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part.trim())
    if (!match) throw new Error('Use page numbers or ranges, such as 1, 3-5.')
    const start = Number(match[1])
    const end = Number(match[2] ?? start)
    if (start < 1 || end < start || end > pageCount)
      throw new Error(`Pages must be between 1 and ${pageCount}.`)
    for (let page = start; page <= end; page++) pages.add(page - 1)
  }
  return [...pages]
}
