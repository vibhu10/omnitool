import { useEffect, useRef, useState } from 'react'
import { FileArchive, FilePlus, FileText, Scan, SlidersHorizontal } from 'lucide-react'
import { PDFDocument } from 'pdf-lib'
import { desktop, messageOf } from '../../shared/services/desktop'
import { ErrorNotice } from '../../shared/components/ToolUi'
import { fileStem } from '../../shared/services/file-name'
import type { PdfFile } from '../../shared/types/desktop'
import { rasterPdfForSize, type FileOutput } from './conversion'
import { fileSize, saveOutput } from './file-output'
import { FileResults } from './FileResults'
import { optimizePdf, pdfInputLimit, pdfOutputLimit, resizePdfPages } from './pdf-size'
import './file-studio.css'

const options = [
  { id: 'optimize', label: 'Optimize document', Icon: FileArchive },
  { id: 'scan', label: 'Compress scans', Icon: Scan },
  { id: 'paper', label: 'Resize pages', Icon: FileText },
] as const
const paperSizes = {
  A5: [148, 210], A4: [210, 297], A3: [297, 420], Letter: [215.9, 279.4], Legal: [215.9, 355.6],
} as const
type Operation = typeof options[number]['id']
type Paper = keyof typeof paperSizes | 'Custom'

export function PdfSizePanel({ currentPdf }: { currentPdf?: PdfFile }) {
  const [file, setFile] = useState<File>()
  const [info, setInfo] = useState<{ pages: number; width: number; height: number }>()
  const [operation, setOperation] = useState<Operation>('optimize')
  const [quality, setQuality] = useState(68)
  const [maxSide, setMaxSide] = useState(1200)
  const [target, setTarget] = useState(0)
  const [paper, setPaper] = useState<Paper>('A4')
  const [width, setWidth] = useState(210)
  const [height, setHeight] = useState(297)
  const [margin, setMargin] = useState(5)
  const [orientation, setOrientation] = useState(true)
  const [result, setResult] = useState<FileOutput>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')
  const [busy, setBusy] = useState(false)
  const chooser = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setInfo(undefined)
    if (!file) return
    let active = true
    void file.arrayBuffer().then((bytes) => PDFDocument.load(bytes, { updateMetadata: false })).then((pdf) => {
      const first = pdf.getPages()[0]
      if (!active || !first) return
      const crop = first.getCropBox()
      const sideways = first.getRotation().angle % 180 !== 0
      setInfo({
        pages: pdf.getPageCount(),
        width: (sideways ? crop.height : crop.width) * 25.4 / 72,
        height: (sideways ? crop.width : crop.height) * 25.4 / 72,
      })
    }).catch(() => { if (active) setError('Could not read this PDF. Use a valid, unlocked document.') })
    return () => { active = false }
  }, [file])

  const resetResult = () => { setResult(undefined); setNotice(''); setError('') }
  const select = (next?: File) => {
    if (!next) return
    resetResult()
    if (!/\.pdf$/i.test(next.name) || !next.size || next.size > pdfInputLimit) {
      setError('Choose a PDF up to 100 MB.')
      return
    }
    setFile(next)
  }
  const loadOpenPdf = async () => {
    if (!currentPdf) return
    setBusy(true)
    setProgress('Opening PDF…')
    try {
      const bytes = await desktop().documents.readPdf(currentPdf.id)
      select(new File([bytes], currentPdf.name, { type: 'application/pdf' }))
    } catch (failure) { setError(messageOf(failure)) }
    finally { setBusy(false); setProgress('') }
  }
  const prepare = async () => {
    if (!file || !info || busy) return
    setBusy(true)
    setProgress('Preparing PDF…')
    resetResult()
    try {
      let output: FileOutput
      if (operation === 'scan') {
        output = await rasterPdfForSize(file, quality / 100, maxSide, target * 1024, setProgress)
      } else {
        const base = fileStem(file.name, 'document')
        const bytes = new Uint8Array(await file.arrayBuffer())
        const converted = operation === 'paper'
          ? await resizePdfPages(bytes, { widthMM: width, heightMM: height, marginMM: margin, matchOrientation: orientation })
          : await optimizePdf(bytes)
        if (converted.byteLength > pdfOutputLimit) throw new Error('Keep the output under 125 MB.')
        output = {
          name: base + (operation === 'paper' ? '-resized.pdf' : '-optimized.pdf'),
          blob: new Blob([new Uint8Array(converted)], { type: 'application/pdf' }),
        }
      }
      setResult(output)
      if (operation === 'scan' && target && output.blob.size > target * 1024) {
        setNotice('The smallest result is ' + fileSize(output.blob.size) + '. Try a lower starting resolution or a larger target.')
      } else if (operation === 'optimize' && output.blob.size >= file.size) {
        setNotice('This PDF is already compact. Compress scans for a smaller image-based copy.')
      } else {
        setNotice(fileSize(file.size) + ' original → ' + fileSize(output.blob.size) + ' output')
      }
    } catch (failure) { setError(messageOf(failure)) }
    finally { setBusy(false); setProgress('') }
  }
  const save = async () => {
    if (!result) return
    setBusy(true)
    try {
      if (await saveOutput(result)) setNotice('Saved ' + result.name)
    } catch (failure) { setError(messageOf(failure)) }
    finally { setBusy(false) }
  }

  return <div className="file-studio-layout pdf-size-layout">
    <div className="file-studio-stage">
      <div className="file-studio-drop">
        <span className="file-studio-mark"><FilePlus size={25} /></span>
        <div><strong>{file ? file.name : 'Choose a PDF'}</strong>
          <p>{file && fileSize(file.size)}
            {info && ' • ' + info.pages + (info.pages === 1 ? ' page' : ' pages') + ' • First page ' +
              info.width.toFixed(1) + ' × ' + info.height.toFixed(1) + ' mm'}</p>
        </div>
        <div className="pdf-size-actions">
          <button type="button" className="utility-button" disabled={busy} onClick={() => chooser.current?.click()}>
            {file ? 'Choose another PDF' : 'Browse PDFs'}
          </button>
          {currentPdf && currentPdf.name !== file?.name && <button type="button" className="utility-button" disabled={busy} onClick={() => void loadOpenPdf()}>
            Use open PDF
          </button>}
        </div>
        <input ref={chooser} type="file" hidden aria-label="Choose PDF to resize or compress" accept=".pdf,application/pdf"
          onChange={(event) => { select(event.target.files?.[0]); event.target.value = '' }} />
      </div>
      <ErrorNotice message={error} onDismiss={() => setError('')} />
      {busy && progress && <p className="helper-text" role="status">{progress}</p>}
      {notice && <p className="success-notice" role="status">{notice}</p>}
      {result && <FileResults results={[result]} saving={busy} onSave={() => void save()} />}
    </div>
    <fieldset className="file-studio-options" disabled={busy}>
      <legend><SlidersHorizontal size={17} />PDF size settings</legend>
      <div className="pdf-size-modes" aria-label="PDF size operation">
        {options.map(({ id, label, Icon }) => <button key={id} type="button" className="utility-button" aria-pressed={operation === id}
          onClick={() => { setOperation(id); resetResult() }}><Icon size={16} />{label}</button>)}
      </div>
      {operation === 'optimize' && <p className="helper-text">Repack the PDF structure while keeping selectable text, forms, and links.</p>}
      {operation === 'scan' && <>
        <p className="helper-text">Save each page as an image at the chosen quality. Text selection, links, and forms are flattened.</p>
        <label className="file-studio-range"><span>Image quality <output>{quality}%</output></span>
          <input type="range" min="20" max="100" value={quality} onChange={(event) => { setQuality(Number(event.target.value)); resetResult() }} />
        </label>
        <label>Page resolution<select value={maxSide} onChange={(event) => { setMaxSide(Number(event.target.value)); resetResult() }}>
          <option value={800}>Compact · 800 px</option><option value={1200}>Balanced · 1,200 px</option>
          <option value={1800}>Detailed · 1,800 px</option><option value={2400}>High · 2,400 px</option>
          <option value={3600}>Print · 3,600 px</option>
        </select></label>
        <label>Target size (KB)<input type="number" min="0" max="128000" value={target}
          onChange={(event) => { setTarget(Math.min(128000, Math.max(0, Number(event.target.value)))); resetResult() }} />
          <small>Use 0 for no target. A target can lower quality and resolution.</small>
        </label>
      </>}
      {operation === 'paper' && <>
        <p className="helper-text">Change physical paper size and margins while keeping text and graphics sharp. Links and interactive fields are removed.</p>
        <label>Paper size<select aria-label="PDF paper size" value={paper} onChange={(event) => {
          const selected = event.target.value as Paper
          setPaper(selected)
          if (selected !== 'Custom') { setWidth(paperSizes[selected][0]); setHeight(paperSizes[selected][1]) }
          resetResult()
        }}>{Object.keys(paperSizes).map((name) => <option key={name}>{name}</option>)}<option>Custom</option></select></label>
        {paper === 'Custom' && <div className="file-studio-pair">
          <label>Width (mm)<input aria-label="PDF width" type="number" min="10" max="2000" value={width}
            onChange={(event) => { setWidth(Number(event.target.value)); resetResult() }} /></label>
          <label>Height (mm)<input aria-label="PDF height" type="number" min="10" max="2000" value={height}
            onChange={(event) => { setHeight(Number(event.target.value)); resetResult() }} /></label>
        </div>}
        <label>Margin (mm)<input type="number" min="0" max="400" value={margin} onChange={(event) => { setMargin(Number(event.target.value)); resetResult() }} /></label>
        <label className="toggle-row"><input type="checkbox" checked={orientation} onChange={(event) => { setOrientation(event.target.checked); resetResult() }} />Match each page’s orientation</label>
      </>}
      <button type="button" className="utility-button primary" disabled={!info || busy} onClick={() => void prepare()}>
        {busy ? 'Working…' : 'Prepare PDF'}
      </button>
    </fieldset>
  </div>
}
