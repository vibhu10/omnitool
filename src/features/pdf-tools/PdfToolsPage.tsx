import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Util, type PDFDocumentProxy } from 'pdfjs-dist'
import { ArrowDown, ArrowUp, Check, ChevronLeft, ChevronRight, Circle, Copy, Download, FilePlus2, FileText, Highlighter, ImagePlus, LoaderCircle, Minus, MousePointer2, PenTool, Redo2, RotateCw, Signature, Square, Trash2, Type, Undo2, ZoomIn, ZoomOut } from 'lucide-react'
import { desktop, messageOf } from '../../shared/services/desktop'
import { ConfirmDialog, ErrorNotice, IconButton, ToolHeader } from '../../shared/components/ToolUi'
import type { PdfAnnotation, PdfEditorPage, PdfEditorTool, PdfFormField, PdfRotation } from '../../shared/types/pdf-editor'
import { PdfService } from './services/PdfService'
import { openPdf } from './services/pdf-renderer'
import type { LibraryPdf } from '../../shared/types/desktop'
import { PdfLibraryShelf } from './components/PdfLibraryShelf'
import { PdfTextTargets, type TextFragment } from './components/PdfTextTargets'
import { PdfOperations } from './PdfOperations'
import { PdfSizePanel } from '../file-studio/PdfSizePanel'
import { AnnotationShape, PdfPageCanvas, PdfPageSurface } from './components/PdfPageSurface'
import { SignaturePad } from './components/SignaturePad'
import { displayedSize, renderAnnotationLayer, renderReplacedPage, rotateEditorPage } from './utils/editor'
import './pdf-editor.css'

type Snapshot = { pages: PdfEditorPage[]; formValues: Record<string, string | boolean | string[]> }
type History = { present: Snapshot; past: Snapshot[]; future: Snapshot[]; dirty: boolean }
const drafts = new Map<string, History>()
const tools: Array<{ id: PdfEditorTool; label: string; icon: typeof Type }> = [
  { id: 'select', label: 'Select & move', icon: MousePointer2 }, { id: 'text', label: 'Add text', icon: Type },
  { id: 'highlight', label: 'Highlight', icon: Highlighter }, { id: 'pen', label: 'Draw', icon: PenTool },
  { id: 'rectangle', label: 'Rectangle', icon: Square }, { id: 'ellipse', label: 'Ellipse', icon: Circle }, { id: 'line', label: 'Line', icon: Minus },
]
const empty: History = { present: { pages: [], formValues: {} }, past: [], future: [], dirty: false }
function Thumbnail({ document, page, index, active, onSelect }: { document: PDFDocumentProxy | null; page: PdfEditorPage; index: number; active: boolean; onSelect(): void }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [visible, setVisible] = useState(false)
  const size = displayedSize(page)
  useEffect(() => {
    if (!ref.current) return
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) { setVisible(true); observer.disconnect() } }, { rootMargin: '200px' })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return <button ref={ref} className={`pdf-thumbnail ${active ? 'is-active' : ''}`} type="button" aria-label={`Open page ${index + 1}`} aria-current={active ? 'page' : undefined} onClick={onSelect}>
    <span className="pdf-thumbnail-paper" style={{ width: 78, height: size.height / size.width * 78 }}>
      {visible && <><PdfPageCanvas document={document} page={page} zoom={78 / size.width} /><svg viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true">{page.annotations.map((item) => <AnnotationShape key={item.id} item={item} />)}</svg></>}
    </span><span>{index + 1}{page.annotations.length > 0 && <i aria-label="Edited page" />}</span>
  </button>
}

export function PdfToolsPage() {
  const files = useSyncExternalStore(PdfService.subscribe, PdfService.getSnapshot)
  const external = useSyncExternalStore(PdfService.subscribe, PdfService.getRequest)
  const [mode, setMode] = useState<'library' | 'editor' | 'organize' | 'size'>(external ? 'editor' : 'library')
  const [library, setLibrary] = useState<LibraryPdf[]>([])
  const [fileId, setFileId] = useState(external?.fileId ?? '')
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [fields, setFields] = useState<PdfFormField[]>([])
  const [history, setHistory] = useState<History>(empty)
  const [pageIndex, setPageIndex] = useState(0)
  const [zoom, setZoom] = useState(0.85)
  const [readingView, setReadingView] = useState(false)
  const scrollArea = useRef<HTMLDivElement>(null)
  const [tool, setTool] = useState<PdfEditorTool>('select')
  const [color, setColor] = useState('#172033')
  const [selectedId, setSelectedId] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [signature, setSignature] = useState(false)
  const [deletingPage, setDeletingPage] = useState(false)
  const [flattenForms, setFlattenForms] = useState(false)
  const [textEditing, setTextEditing] = useState(true)
  const [textFragments, setTextFragments] = useState<TextFragment[]>([])
  const imageInput = useRef<HTMLInputElement>(null)
  const historyRef = useRef(history)
  historyRef.current = history
  const currentFile = files.find((file) => file.id === fileId) ?? files[0]
  const page = history.present.pages[Math.min(pageIndex, history.present.pages.length - 1)]
  const selected = page?.annotations.find((item) => item.id === selectedId)
  const refreshLibrary = useCallback(async () => {
    if (window.omniTool) setLibrary(await desktop().documents.getLibrary())
  }, [])
  useEffect(() => {
    if (mode === 'library') void refreshLibrary().catch((failure: unknown) => setError(messageOf(failure)))
  }, [mode, refreshLibrary])
  useEffect(() => {
    if (external) { setFileId(external.fileId); setMode('editor') }
  }, [external])

  const updateHistory = useCallback((next: History) => {
    historyRef.current = next
    setHistory(next)
    if (currentFile) drafts.set(currentFile.id, next)
  }, [currentFile])
  const commit = useCallback((next: Snapshot, previous?: Snapshot) => {
    const current = historyRef.current
    updateHistory({ present: next, past: [...current.past, previous ?? current.present].slice(-50), future: [], dirty: true })
    setSaved('')
  }, [updateHistory])
  const commitPages = (pages: PdfEditorPage[], base?: PdfEditorPage[]) => commit({ ...historyRef.current.present, pages }, base ? { ...historyRef.current.present, pages: base } : undefined)
  const updateAnnotation = (patch: Partial<PdfAnnotation>) => {
    if (!selected || !page) return
    commitPages(history.present.pages.map((entry) => entry.id === page.id ? { ...entry, annotations: entry.annotations.map((item) => item.id === selected.id ? { ...item, ...patch } : item) } : entry))
  }
  const removeSelected = useCallback(() => {
    const current = historyRef.current
    if (!selectedId || !current.present.pages[pageIndex]) return
    commit({ ...current.present, pages: current.present.pages.map((entry, index) => index === pageIndex ? { ...entry, annotations: entry.annotations.filter((item) => item.id !== selectedId) } : entry) })
    setSelectedId(undefined)
  }, [commit, pageIndex, selectedId])
  const undo = useCallback(() => {
    const current = historyRef.current
    const previous = current.past[current.past.length - 1]
    if (!previous) return
    updateHistory({ present: previous, past: current.past.slice(0, -1), future: [current.present, ...current.future], dirty: true })
    setSelectedId(undefined)
  }, [updateHistory])
  const redo = useCallback(() => {
    const current = historyRef.current
    const next = current.future[0]
    if (!next) return
    updateHistory({ present: next, past: [...current.past, current.present], future: current.future.slice(1), dirty: true })
    setSelectedId(undefined)
  }, [updateHistory])
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => { if ([...drafts.values()].some((draft) => draft.dirty)) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', unload)
    return () => window.removeEventListener('beforeunload', unload)
  }, [])
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (mode !== 'editor' || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement || document.querySelector('dialog[open]')) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo() }
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); removeSelected() }
      if (event.key === 'Escape') { setTool('select'); setSelectedId(undefined) }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [mode, redo, removeSelected, undo])
  useEffect(() => {
    const id = currentFile?.id
    if (!id || mode !== 'editor') { setPdf(null); setHistory(empty); setFields([]); return }
    let canceled = false
    let document: PDFDocumentProxy | undefined
    setLoading(true); setError(''); setSaved(''); setSelectedId(undefined); setPageIndex(0); setTextEditing(true)
    void Promise.all([desktop().documents.readPdf(id), desktop().documents.getPdfFields(id)]).then(async ([bytes, formFields]) => {
      const task = openPdf(bytes)
      document = await task.promise
      if (canceled) { await document.destroy(); return }
      const cached = drafts.get(id)
      let state = cached
      if (!state) {
        const pages: PdfEditorPage[] = []
        for (let index = 0; index < document.numPages; index++) {
          const source = await document.getPage(index + 1)
          const view = source.getViewport({ scale: 1, rotation: 0 })
          pages.push({ id: crypto.randomUUID(), sourceIndex: index, width: view.width, height: view.height, rotation: ((source.rotate % 360 + 360) % 360) as PdfRotation, annotations: [] })
        }
        state = { present: { pages, formValues: Object.fromEntries(formFields.map((field) => [field.name, field.value])) }, past: [], future: [], dirty: false }
        drafts.set(id, state)
      }
      if (!canceled) { setPdf(document); setHistory(state); historyRef.current = state; setFields(formFields); setLoading(false) }
    }).catch((value: unknown) => { if (!canceled) { setError(messageOf(value)); setLoading(false); setPdf(null) } })
    return () => { canceled = true; if (document) void document.destroy() }
  }, [currentFile?.id, mode])
  useEffect(() => { if (pageIndex >= history.present.pages.length) setPageIndex(Math.max(0, history.present.pages.length - 1)) }, [history.present.pages.length, pageIndex])
  useEffect(() => {
    setTextFragments([])
    const sourceIndex = page?.sourceIndex
    const rotation = page?.rotation
    if (!textEditing || !pdf || sourceIndex == null || rotation === undefined) return
    let canceled = false
    void pdf.getPage(sourceIndex + 1).then(async (source) => {
      const viewport = source.getViewport({ scale: 1, rotation })
      const content = await source.getTextContent()
      const fragments: TextFragment[] = []
      for (const [key, item] of content.items.entries()) {
        if (fragments.length >= 3000) break
        if (!('str' in item) || !item.str.trim() || !item.width) continue
        const matrix = Util.transform(viewport.transform, item.transform)
        const angle = Math.atan2(matrix[1], matrix[0])
        const rotation = ((Math.round(angle / (Math.PI / 2)) * 90 + 360) % 360) as PdfRotation
        // Skewed or arbitrarily rotated fragments cannot be replaced accurately
        // by a rectangular text tool, so retain them in the original page.
        if (Math.abs(angle - Math.round(angle / (Math.PI / 2)) * (Math.PI / 2)) > 0.04) continue
        const height = Math.hypot(matrix[2], matrix[3])
        const ascent = height * (content.styles[item.fontName]?.ascent ?? 0.85)
        const left = matrix[4] + ascent * Math.sin(angle)
        const top = matrix[5] - ascent * Math.cos(angle)
        const width = item.width * viewport.scale
        const corners = [[left, top], [left + Math.cos(angle) * width, top + Math.sin(angle) * width], [left - Math.sin(angle) * height, top + Math.cos(angle) * height], [left + Math.cos(angle) * width - Math.sin(angle) * height, top + Math.sin(angle) * width + Math.cos(angle) * height]]
        const x = Math.min(...corners.map((point) => point[0])); const y = Math.min(...corners.map((point) => point[1]))
        fragments.push({ key, text: item.str, x, y, width: Math.max(8, Math.max(...corners.map((point) => point[0])) - x), height: Math.max(8, Math.max(...corners.map((point) => point[1])) - y), fontSize: height, rotation })
      }
      if (!canceled) setTextFragments(fragments)
    }).catch((value: unknown) => { if (!canceled) setError(messageOf(value)) })
    return () => { canceled = true }
  }, [pdf, page?.sourceIndex, page?.rotation, textEditing])

  const openFiles = async (id?: string) => {
    setBusy(true)
    setError('')
    try {
      const [opened] = id ? [await PdfService.reopen(id)] : await PdfService.add()
      if (opened) { setFileId(opened.id); setMode('editor') }
    } catch (error) { setError(messageOf(error)) }
    finally { setBusy(false) }
  }
  const forgetPdf = async (id: string) => {
    await desktop().documents.forgetPdf(id)
    await refreshLibrary()
  }
  const replaceText = (fragment: TextFragment, text: string) => {
    if (!page) return
    const previous = page.annotations.find((item) => item.replacementKey === fragment.key)
    const fontSize = text.length > fragment.text.length
      ? Math.max(5, fragment.fontSize * fragment.text.length / text.length)
      : fragment.fontSize
    const item: PdfAnnotation = {
      id: previous?.id ?? crypto.randomUUID(), type: 'text', replacement: true, replacementKey: fragment.key,
      x: fragment.x, y: fragment.y, width: fragment.width, height: fragment.height,
      rotation: fragment.rotation, fontSize, text, color: previous?.color ?? '#172033',
      fill: previous?.fill ?? '#ffffff', opacity: 1, strokeWidth: 1,
    }
    const annotations = page.annotations.filter((annotation) => annotation.id !== item.id)
    commitPages(history.present.pages.map((entry) => entry.id === page.id ? { ...entry, annotations: [...annotations, item] } : entry))
    setSelectedId(item.id)
  }
  const save = async () => {
    if (!currentFile || !page || busy) return
    setBusy(true); setError(''); setSaved('')
    try {
      const pages = []
      for (const entry of historyRef.current.present.pages) {
        if (entry.annotations.some((item) => item.replacement)) {
          if (!pdf) throw new Error('Reopen the PDF before saving text replacements.')
          const size = displayedSize(entry)
          pages.push({ sourceIndex: null, width: size.width, height: size.height, rotation: 0 as PdfRotation, overlayPng: await renderReplacedPage(pdf, entry, historyRef.current.present.formValues) })
        } else pages.push({ sourceIndex: entry.sourceIndex, width: entry.width, height: entry.height, rotation: entry.rotation, overlayPng: await renderAnnotationLayer(entry) })
      }
      const path = await desktop().documents.saveEditedPdf({ fileId: currentFile.id, pages, formValues: historyRef.current.present.formValues, flattenForms })
      if (path) { setSaved(`Edited copy saved: ${path}`); updateHistory({ ...historyRef.current, dirty: false }) }
    } catch (value) { setError(messageOf(value)) }
    finally { setBusy(false) }
  }
  const addImage = async (data: string, type: 'image' | 'signature') => {
    if (!page) return
    const image = new Image()
    image.src = data
    await image.decode()
    const size = displayedSize(page)
    const width = Math.min(type === 'signature' ? 230 : 260, size.width * 0.55)
    const height = Math.min(width * image.naturalHeight / image.naturalWidth, size.height * 0.6)
    const item: PdfAnnotation = { id: crypto.randomUUID(), type, image: data, x: (size.width - width) / 2, y: (size.height - height) / 2, width, height, color, fill: 'transparent', strokeWidth: 2, opacity: 1 }
    commitPages(history.present.pages.map((entry) => entry.id === page.id ? { ...entry, annotations: [...entry.annotations, item] } : entry))
    setSelectedId(item.id); setTool('select')
  }
  const changePage = (index: number) => { setPageIndex(index); setSelectedId(undefined); setTool('select') }
  const organizePage = (action: 'rotate' | 'duplicate' | 'blank' | 'up' | 'down' | 'delete') => {
    if (!page) return
    const pages = [...history.present.pages]
    if (action === 'rotate') pages[pageIndex] = rotateEditorPage(page)
    if (action === 'duplicate') { pages.splice(pageIndex + 1, 0, { ...page, id: crypto.randomUUID(), annotations: page.annotations.map((item) => ({ ...item, id: crypto.randomUUID() })) }); setPageIndex(pageIndex + 1) }
    if (action === 'blank') { pages.splice(pageIndex + 1, 0, { id: crypto.randomUUID(), sourceIndex: null, width: 595, height: 842, rotation: 0, annotations: [] }); setPageIndex(pageIndex + 1) }
    if (action === 'delete') pages.splice(pageIndex, 1)
    if (action === 'up' && pageIndex > 0) { [pages[pageIndex - 1], pages[pageIndex]] = [pages[pageIndex], pages[pageIndex - 1]]; setPageIndex(pageIndex - 1) }
    if (action === 'down' && pageIndex < pages.length - 1) { [pages[pageIndex + 1], pages[pageIndex]] = [pages[pageIndex], pages[pageIndex + 1]]; setPageIndex(pageIndex + 1) }
    commitPages(pages); setSelectedId(undefined)
  }
  return <section className={'tool-page pdf-studio' + (readingView ? ' is-reading' : '')}>
    <ToolHeader title="PDF Tools" detail="Open, create, annotate, and organize your documents">
      <button className="utility-button" type="button" disabled={busy || !window.omniTool} onClick={() => void openFiles()}><FilePlus2 size={17} />Add PDFs</button>
      {mode === 'editor' && <button className="utility-button primary" type="button" disabled={busy || loading || !page} onClick={() => void save()}>{busy ? <LoaderCircle size={17} className="is-spinning" /> : <Download size={17} />}{busy ? 'Saving copy...' : 'Save edited PDF'}</button>}
    </ToolHeader>
    <div className="pdf-studio-tabs"><div className="segmented" aria-label="PDF workspace">
      <button type="button" aria-pressed={mode === 'library'} onClick={() => setMode('library')}>Library</button>
      <button type="button" aria-pressed={mode === 'editor'} disabled={!currentFile} onClick={() => setMode('editor')}>Reader & editor</button>
      <button type="button" aria-pressed={mode === 'organize'} onClick={() => setMode('organize')}>Merge & extract</button>
      <button type="button" aria-pressed={mode === 'size'} onClick={() => setMode('size')}>PDF Size tools</button>
    </div>{mode === 'editor' && currentFile && <span className="pdf-draft-status">{history.dirty ? <><span />Unsaved edits</> : <><Check size={14} />Original preserved</>}</span>}</div>
    <ErrorNotice message={error} onDismiss={() => setError('')} />
    {saved && <p className="success-notice" role="status">{saved}</p>}
    {mode === 'size' ? <PdfSizePanel currentPdf={currentFile} /> : mode === 'organize' ? <PdfOperations /> : (mode === 'library' || !currentFile) ?
      <PdfLibraryShelf files={library} busy={busy} onImport={() => void openFiles()} onOpen={(id) => void openFiles(id)} onForget={forgetPdf} />
      : <>
        <div className="pdf-document-bar"><label>Document<select aria-label="PDF document" value={currentFile?.id ?? ''} disabled={busy || loading} onChange={(event) => setFileId(event.target.value)}>{files.map((file) => <option key={file.id} value={file.id}>{file.name}</option>)}</select></label><span>{history.present.pages.length} pages</span><div className="pdf-zoom"><button className="utility-button" type="button" aria-pressed={readingView} onClick={() => {
          setReadingView(!readingView)
          if (!readingView) { setTool('select'); setTextEditing(true) }
        }}>Reading view</button><IconButton icon={ZoomOut} label="Zoom out PDF" disabled={zoom <= 0.25} onClick={() => setZoom((value) => Math.max(0.25, value - 0.1))} /><output>{Math.round(zoom * 100)}%</output><IconButton icon={ZoomIn} label="Zoom in PDF" disabled={zoom >= 2.5} onClick={() => setZoom((value) => Math.min(2.5, value + 0.1))} /><button className="utility-button" type="button" onClick={() => {
          if (!page || !scrollArea.current) return
          const style = getComputedStyle(scrollArea.current)
          const usable = scrollArea.current.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
          setZoom(Math.max(0.25, Math.min(2.5, (usable - 8) / displayedSize(page).width)))
        }}>Fit width</button></div></div>
        <div className="pdf-tool-ribbon" role="toolbar" aria-label="PDF editing tools">
          {tools.map(({ id, label, icon: Icon }) => <button type="button" key={id} className={tool === id ? 'is-active' : ''} disabled={!page || loading || busy} aria-pressed={tool === id} onClick={() => { setTool(id); if (id !== 'select') { setSelectedId(undefined); setTextEditing(false) } }}><Icon size={17} /><span>{label}</span></button>)}
          <button type="button" className={textEditing ? 'is-active' : ''} aria-pressed={textEditing} disabled={!page || page.sourceIndex === null || loading || busy} onClick={() => { setTextEditing((value) => !value); setSelectedId(undefined); setTool('select') }}><Type size={17} /><span>Edit text</span></button>
          <button type="button" disabled={!page || loading || busy} onClick={() => imageInput.current?.click()}><ImagePlus size={17} /><span>Add image</span></button><button type="button" disabled={!page || loading || busy} onClick={() => setSignature(true)}><Signature size={17} /><span>Signature</span></button>
          <span className="pdf-ribbon-divider" /><IconButton icon={Undo2} label="Undo PDF edit" disabled={!history.past.length || busy} onClick={undo} /><IconButton icon={Redo2} label="Redo PDF edit" disabled={!history.future.length || busy} onClick={redo} />
          <input ref={imageInput} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => {
            const file = event.target.files?.[0]; event.target.value = ''; if (!file) return
            if (file.size > 8 * 1024 * 1024) { setError('Choose an image smaller than 8 MB.'); return }
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { setError('Choose a PNG, JPEG, or WebP image.'); return }
            const reader = new FileReader(); reader.onload = () => { void addImage(String(reader.result), 'image').catch((value: unknown) => setError(messageOf(value))) }; reader.readAsDataURL(file)
          }} />
        </div>
        {loading ? <div className="pdf-editor-loading" role="status"><LoaderCircle className="is-spinning" size={25} /><span>Opening your document...</span></div> : page && <div className="pdf-editor-workspace">
          <aside className="pdf-pages-panel"><div className="pdf-panel-heading"><strong>Pages</strong><span>{history.present.pages.length}</span></div><div className="pdf-thumbnails">{history.present.pages.map((entry, index) => <Thumbnail key={entry.id} document={pdf} page={entry} index={index} active={index === pageIndex} onSelect={() => changePage(index)} />)}</div><div className="pdf-page-actions"><IconButton icon={RotateCw} label="Rotate current page" onClick={() => organizePage('rotate')} /><IconButton icon={Copy} label="Duplicate current page" onClick={() => organizePage('duplicate')} /><IconButton icon={FilePlus2} label="Insert blank page" onClick={() => organizePage('blank')} /><IconButton icon={ArrowUp} label="Move current page up" disabled={pageIndex === 0} onClick={() => organizePage('up')} /><IconButton icon={ArrowDown} label="Move current page down" disabled={pageIndex === history.present.pages.length - 1} onClick={() => organizePage('down')} /><IconButton icon={Trash2} label="Delete current page" disabled={history.present.pages.length < 2} onClick={() => setDeletingPage(true)} /></div></aside>
          <main className="pdf-page-stage"><div className="pdf-page-navigation"><IconButton icon={ChevronLeft} label="Previous PDF page" disabled={pageIndex === 0} onClick={() => changePage(pageIndex - 1)} /><span>Page {pageIndex + 1} of {history.present.pages.length}</span><IconButton icon={ChevronRight} label="Next PDF page" disabled={pageIndex >= history.present.pages.length - 1} onClick={() => changePage(pageIndex + 1)} /></div><div className="pdf-paper-scroll" ref={scrollArea}><div className="pdf-direct-stage"><PdfPageSurface document={pdf} pages={history.present.pages} pageIndex={Math.min(pageIndex, history.present.pages.length - 1)} zoom={zoom} tool={tool} color={color} selectedId={selectedId} onSelect={setSelectedId} onPreview={(pages) => updateHistory({ ...historyRef.current, present: { ...historyRef.current.present, pages } })} onCommit={(pages, base) => { commitPages(pages, base); setTool('select') }} onEditText={() => { setTool('select'); requestAnimationFrame(() => document.getElementById('pdf-text-content')?.focus()) }} />
            {textEditing && tool === 'select' && <PdfTextTargets key={page.id + '.' + page.rotation} fragments={textFragments.map((fragment) => {
              const edit = page.annotations.find((annotation) => annotation.replacementKey === fragment.key)
              return edit ? { ...fragment, text: edit.text ?? fragment.text } : fragment
            })} zoom={zoom} pageWidth={displayedSize(page).width * zoom} pageHeight={displayedSize(page).height * zoom} onReplace={replaceText} />}
            </div></div><p className="pdf-stage-hint">{textEditing ? (textFragments.length ? 'Click text on the page to edit it.' : 'This page has no editable text. You can still add text and annotations.') : tool === 'select' ? 'Select an object to move or resize it. Delete removes the selected object.' : tool === 'text' ? 'Click on the page to add text. Edit its content in the properties panel.' : 'Drag on the page to draw. Use Select & move to adjust your work.'}</p></main>
          <aside className="pdf-properties-panel"><div className="pdf-panel-heading"><strong>{selected ? 'Object properties' : 'Document tools'}</strong></div>
            {selected ? <div className="pdf-properties">
              <span className="pdf-object-type">{selected.type}</span>
              {selected.type === 'text' && <><label>Text<textarea id="pdf-text-content" aria-label="PDF text content" value={selected.text ?? ''} maxLength={4000} onChange={(event) => updateAnnotation({ text: event.target.value })} /></label><label>Font size<input type="number" aria-label="PDF font size" min={6} max={144} value={selected.fontSize ?? 18} onChange={(event) => updateAnnotation({ fontSize: Math.min(144, Math.max(6, Number(event.target.value))) })} /></label></>}
              {selected.replacement && <><label>Background color<input type="color" aria-label="PDF replacement background" value={selected.fill === 'transparent' ? '#ffffff' : selected.fill} onChange={(event) => updateAnnotation({ fill: event.target.value })} /></label><small className="helper-text">This page will be flattened when saving. Its original text will no longer be searchable in the edited copy.</small></>}
              {!['image', 'signature'].includes(selected.type) && <label>Color<input type="color" aria-label="PDF object color" value={selected.color} onChange={(event) => { setColor(event.target.value); updateAnnotation({ color: event.target.value, ...(selected.type === 'highlight' ? { fill: event.target.value } : {}) }) }} /></label>}
              {['rectangle', 'ellipse'].includes(selected.type) && <label className="toggle-row"><input type="checkbox" checked={selected.fill !== 'transparent'} onChange={(event) => updateAnnotation({ fill: event.target.checked ? selected.color : 'transparent' })} />Fill shape</label>}
              {!['text', 'image', 'signature', 'highlight'].includes(selected.type) && <label>Stroke width<input aria-label="PDF stroke width" type="range" min={1} max={15} value={selected.strokeWidth} onChange={(event) => updateAnnotation({ strokeWidth: Number(event.target.value) })} /></label>}
              <label>Opacity <span>{Math.round(selected.opacity * 100)}%</span><input type="range" min={10} max={100} aria-label="PDF object opacity" value={selected.opacity * 100} onChange={(event) => updateAnnotation({ opacity: Number(event.target.value) / 100 })} /></label>
              <div className="pdf-dimensions"><label>Width<input aria-label="PDF object width" type="number" min={8} max={displayedSize(page).width} value={Math.round(selected.width)} onChange={(event) => updateAnnotation({ width: Math.max(8, Math.min(displayedSize(page).width - selected.x, Number(event.target.value))) })} /></label><label>Height<input aria-label="PDF object height" type="number" min={8} max={displayedSize(page).height} value={Math.round(selected.height)} onChange={(event) => updateAnnotation({ height: Math.max(8, Math.min(displayedSize(page).height - selected.y, Number(event.target.value))) })} /></label></div>
              <button className="utility-button danger" type="button" onClick={removeSelected}><Trash2 size={16} />Delete object</button>
            </div> : <div className="pdf-properties pdf-properties-empty"><MousePointer2 size={27} /><p>Select text, a drawing, or an image to edit its properties.</p><label>Drawing color<input type="color" aria-label="PDF drawing color" value={color} onChange={(event) => setColor(event.target.value)} /></label><div className="pdf-mini-tip"><strong>Your original stays intact</strong><p>Added content is saved into a new PDF copy. Existing page text remains selectable.</p></div></div>}
            {!!fields.length && <details className="pdf-form-fields"><summary>Fill form fields <span>{fields.length}</span></summary><p>Values are applied when saving. Fields remain interactive unless you choose to flatten them.</p><label className="toggle-row"><input type="checkbox" aria-label="Flatten PDF form fields" checked={flattenForms} onChange={(event) => setFlattenForms(event.target.checked)} />Flatten form fields</label><small>Flattening is required if you reorganize or replace text on pages in a PDF with forms.</small>{fields.map((field) => <label key={field.name}>{field.name}{field.type === 'checkbox' ? <input aria-label={`Form field ${field.name}`} type="checkbox" disabled={field.readOnly} checked={Boolean(history.present.formValues[field.name])} onChange={(event) => commit({ ...history.present, formValues: { ...history.present.formValues, [field.name]: event.target.checked } })} /> : field.options ? <select aria-label={`Form field ${field.name}`} disabled={field.readOnly} value={String(history.present.formValues[field.name] ?? '')} onChange={(event) => commit({ ...history.present, formValues: { ...history.present.formValues, [field.name]: event.target.value } })}><option value="">Not selected</option>{field.options.map((option) => <option key={option}>{option}</option>)}</select> : <input aria-label={`Form field ${field.name}`} disabled={field.readOnly} value={String(history.present.formValues[field.name] ?? '')} maxLength={100_000} onChange={(event) => commit({ ...history.present, formValues: { ...history.present.formValues, [field.name]: event.target.value } })} />}</label>)}</details>}
          </aside>
        </div>}
        <footer className="pdf-editor-footnote"><span><FileText size={14} />{currentFile?.name}</span><span>Add content, annotate, sign, fill forms, and organize pages. Existing text replacement flattens only the edited page; OCR is not included.</span></footer>
      </>}
    {signature && <SignaturePad onCancel={() => setSignature(false)} onUse={(data) => { void addImage(data, 'signature').then(() => setSignature(false)).catch((value: unknown) => setError(messageOf(value))) }} />}
    {deletingPage && <ConfirmDialog title="Delete this PDF page?" confirmLabel="Delete page" onCancel={() => setDeletingPage(false)} onConfirm={() => { organizePage('delete'); setDeletingPage(false) }}>Page {pageIndex + 1} and its added objects will be removed from the edited copy. Undo can restore it before you close the editor.</ConfirmDialog>}
  </section>
}
