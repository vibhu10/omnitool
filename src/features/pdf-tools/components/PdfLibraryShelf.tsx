import { useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, FileText, FolderOpen, Search, X } from 'lucide-react'
import type { LibraryPdf } from '../../../shared/types/desktop'
import { desktop, messageOf } from '../../../shared/services/desktop'
import { ErrorNotice, IconButton } from '../../../shared/components/ToolUi'
import { openPdf } from '../services/pdf-renderer'

const covers = new Map<string, string>()
let coverQueue = Promise.resolve()

function PdfCover({ file }: { file: LibraryPdf }) {
  const ref = useRef<HTMLSpanElement>(null)
  const cacheKey = file.id + '.' + file.modifiedAt
  const [cover, setCover] = useState(() => covers.get(cacheKey))
  useEffect(() => {
    const card = ref.current
    if (!card || cover || file.size > 16 * 1024 * 1024) return
    let canceled = false
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      coverQueue = coverQueue.then(async () => {
        if (canceled) return
        const cached = covers.get(cacheKey)
        if (cached) { setCover(cached); return }
        const task = openPdf(await desktop().documents.readLibraryPdf(file.id))
        try {
          const document = await task.promise
          const page = await document.getPage(1)
          const size = page.getViewport({ scale: 1 })
          const viewport = page.getViewport({ scale: Math.min(220 / size.width, 290 / size.height) })
          const canvas = window.document.createElement('canvas')
          canvas.width = Math.ceil(viewport.width)
          canvas.height = Math.ceil(viewport.height)
          await page.render({ canvas, viewport }).promise
          const image = canvas.toDataURL('image/jpeg', 0.8)
          if (covers.size >= 80) covers.delete(covers.keys().next().value!)
          covers.set(cacheKey, image)
          if (!canceled) setCover(image)
        } finally {
          await task.destroy()
        }
      }).catch(() => undefined)
    }, { rootMargin: '80px' })
    observer.observe(card)
    return () => { canceled = true; observer.disconnect() }
  }, [cacheKey, cover, file.id, file.size])
  return <span className="pdf-library-cover" ref={ref}>
    {cover ? <img src={cover} alt="" /> : <span className="pdf-cover-fallback"><FileText size={33} />PDF</span>}
  </span>
}

export function PdfLibraryShelf({ files, busy, onImport, onOpen, onForget }: {
  files: LibraryPdf[]
  busy: boolean
  onImport(): void
  onOpen(id: string): void
  onForget(id: string): Promise<void>
}) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('recent')
  const [limit, setLimit] = useState(20)
  const [error, setError] = useState('')
  const matches = useMemo(() => {
    const result = files.filter((file) => file.name.toLowerCase().includes(query.trim().toLowerCase()))
    return sort === 'title' ? result.sort((a, b) => a.name.localeCompare(b.name)) : result
  }, [files, query, sort])
  return <div className="pdf-library">
    <div className="pdf-library-hero">
      <div className="pdf-library-mark"><BookOpen size={30} /></div>
      <div><h4>PDF Library</h4><p>Open a document to read or edit it. Your recent PDFs appear here.</p></div>
      <button className="utility-button primary" type="button" disabled={busy || !window.omniTool} onClick={onImport}><FolderOpen size={17} />Open a PDF</button>
    </div>
    <ErrorNotice message={error} onDismiss={() => setError('')} />
    {files.length > 0 && <>
      <div className="pdf-library-controls">
        <label className="filter-input"><Search size={16} /><input aria-label="Search PDF library" placeholder="Search your PDFs" value={query} onChange={(event) => { setQuery(event.target.value); setLimit(20) }} /></label>
        <select aria-label="Sort PDFs" value={sort} onChange={(event) => setSort(event.target.value)}><option value="recent">Recently opened</option><option value="title">Title A–Z</option></select>
      </div>
      <div className="pdf-library-grid">
        {matches.slice(0, limit).map((file) => <article className="pdf-library-card" key={file.id}>
          <button className="pdf-library-open" type="button" disabled={busy} aria-label={'Open ' + file.name} onClick={() => onOpen(file.id)}>
            <PdfCover key={file.modifiedAt} file={file} />
            <strong title={file.name}>{file.name}</strong>
            <small>{file.pageCount} {file.pageCount === 1 ? 'page' : 'pages'}</small>
          </button>
          <IconButton icon={X} label={'Remove ' + file.name + ' from library'} onClick={() => {
            setError('')
            void onForget(file.id).catch((failure: unknown) => setError(messageOf(failure)))
          }} />
        </article>)}
      </div>
      {!matches.length && <p className="empty-copy">No PDFs match your search.</p>}
      {matches.length > limit && <button className="utility-button" type="button" onClick={() => setLimit(limit + 20)}>Show more PDFs</button>}
    </>}
  </div>
}
