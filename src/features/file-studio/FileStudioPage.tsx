import { useRef, useState } from 'react'
import { Archive, FilePlus, FileText, Image, SlidersHorizontal } from 'lucide-react'
import { desktop, messageOf } from '../../shared/services/desktop'
import { fileStem } from '../../shared/services/file-name'
import { ErrorNotice, ToolHeader } from '../../shared/components/ToolUi'
import { mediaFormats, type MediaFormat } from '../../shared/types/file-studio'
import { convertData } from './data-formats'
import {
  convertPdf, dimensions, exportImage, imagesToPdf, loadImage, originalEdits, rasterPdfForSize, textToPdf,
  type FileOutput,
} from './conversion'
import { ImageEditorPanel } from './ImageEditorPanel'
import { FileResults } from './FileResults'
import { fileSize, saveOutput } from './file-output'
import { lossyRasterFormats, rasterFormats, type RasterFormat } from './raster-formats'
import { zipFiles } from './zip'
import './file-studio.css'

const modes = [
  { id: 'image', name: 'Image editor', Icon: Image },
  { id: 'convert', name: 'Convert', Icon: FileText },
  { id: 'compress', name: 'Compress', Icon: Archive },
] as const

type Mode = typeof modes[number]['id']
type DataFormat = 'txt' | 'json' | 'csv' | 'html'
type OutputFormat = RasterFormat | MediaFormat | DataFormat | 'pdf' | 'zip'
type FileKind = 'image' | 'pdf' | 'text' | 'csv' | 'json' | 'video' | 'audio' | 'other'
const titles: Record<OutputFormat, string> = {
  png: 'PNG', jpg: 'JPEG', webp: 'WebP', avif: 'AVIF', gif: 'GIF', bmp: 'BMP', tiff: 'TIFF', ico: 'ICO',
  pdf: 'PDF', txt: 'Plain text', json: 'JSON', csv: 'CSV', html: 'HTML', zip: 'ZIP archive',
  mp4: 'MP4', webm: 'WebM', mov: 'MOV', mkv: 'Matroska (MKV)', mp3: 'MP3', wav: 'WAV', m4a: 'M4A', flac: 'FLAC', ogg: 'Ogg',
}
const audioOutputs: MediaFormat[] = ['mp3', 'wav', 'm4a', 'flac', 'ogg']
const videoOutputs: MediaFormat[] = ['mp4', 'webm', 'mov', 'mkv', 'gif', ...audioOutputs, 'png', 'avif']
const isRaster = (value: OutputFormat): value is RasterFormat => rasterFormats.some((format) => format === value)

function kindOf(file: File): FileKind {
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') return 'pdf'
  if (/\.csv$/i.test(file.name)) return 'csv'
  if (/\.json$/i.test(file.name)) return 'json'
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif|avif|ico|heic|heif|tiff?|jxl|qoi|jp2)$/i.test(file.name)) return 'image'
  if (file.type.startsWith('video/') || /\.(mp4|webm|mov|mkv|avi|m4v|mpg|mpeg|mts|m2ts)$/i.test(file.name)) return 'video'
  if (file.type.startsWith('audio/') || /\.(mp3|wav|m4a|flac|ogg|opus|aac|aiff?)$/i.test(file.name)) return 'audio'
  if (file.type.startsWith('text/') || /\.(txt|md|log)$/i.test(file.name)) return 'text'
  return 'other'
}

function outputChoices(kind: FileKind, compress: boolean, fileCount: number): OutputFormat[] {
  switch (kind) {
    case 'image': return compress ? ['webp', 'jpg', 'avif', 'png', 'zip'] : ['pdf', ...rasterFormats]
    case 'pdf': return compress ? ['pdf', 'zip'] : fileCount === 1 ? ['png', 'jpg', 'webp', 'avif', 'txt'] : []
    case 'text': return compress ? ['zip'] : ['pdf', 'txt', 'html']
    case 'csv': return compress ? ['zip'] : ['json', 'pdf', 'txt', 'html']
    case 'json': return compress ? ['zip'] : ['csv', 'pdf', 'txt', 'html']
    case 'video': return window.omniTool ? (compress ? ['mp4', 'webm', 'zip'] : videoOutputs) : compress ? ['zip'] : []
    case 'audio': return window.omniTool ? (compress ? ['mp3', 'm4a', 'ogg', 'zip'] : audioOutputs) : compress ? ['zip'] : []
    default: return compress ? ['zip'] : []
  }
}

export function FileStudioPage() {
  const [mode, setMode] = useState<Mode>('image')
  const [files, setFiles] = useState<File[]>([])
  const [imageFile, setImageFile] = useState<File>()
  const [format, setFormat] = useState<OutputFormat>('pdf')
  const [quality, setQuality] = useState(82)
  const [maxSide, setMaxSide] = useState(1200)
  const [target, setTarget] = useState(0)
  const [paper, setPaper] = useState<'a4' | 'letter'>('a4')
  const [frameRate, setFrameRate] = useState(0)
  const [results, setResults] = useState<FileOutput[]>([])
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [progress, setProgress] = useState('')
  const input = useRef<HTMLInputElement>(null)

  const kinds = new Set(files.map(kindOf))
  const kind = kinds.size === 1 ? kinds.values().next().value ?? 'other' : 'other'
  const compress = mode === 'compress'
  const choices = outputChoices(kind, compress, files.length)
  const output = choices.includes(format) ? format : choices[0]
  const originalSize = files.reduce((size, file) => size + file.size, 0)
  const resultSize = results.reduce((size, file) => size + file.blob.size, 0)
  const dimensionsMatter = kind === 'image' || kind === 'pdf' || kind === 'video'
  const canChooseQuality = output && output !== 'zip' && output !== 'txt' && (
    kind === 'video' || kind === 'audio' || output === 'pdf' || lossyRasterFormats.has(output as RasterFormat)
  )

  const reset = () => { setResults([]); setError(''); setNotice('') }
  const switchMode = (next: Mode) => {
    setMode(next)
    setFormat(next === 'compress' ? 'webp' : 'pdf')
    reset()
    if (next === 'image' && files.length === 1 && kind === 'image') setImageFile(files[0])
  }
  const choose = (list: FileList | null) => {
    const selected = Array.from(list ?? [])
    if (!selected.length) return
    reset()
    if (selected.length > 30 || selected.some((file) => !file.size) || selected.reduce((size, file) => size + file.size, 0) > 125 * 1024 ** 2) {
      setError('Choose up to 30 non-empty files with 125 MB of input in total.')
      return
    }
    setFiles(selected)
    if (selected.length === 1 && kindOf(selected[0]) === 'image') setImageFile(selected[0])
  }

  const processFile = async (file: File, targetFormat: OutputFormat): Promise<FileOutput[]> => {
    const q = quality / 100
    const original = kindOf(file)
    if (original === 'pdf') {
      return targetFormat === 'pdf' ? [await rasterPdfForSize(file, q, maxSide || 1200, target * 1024, setProgress)]
        : await convertPdf(file, targetFormat as RasterFormat | 'txt', q, maxSide, setProgress)
    }
    if (original === 'image' && isRaster(targetFormat)) {
      const image = await loadImage(file)
      try {
        const dimensionsForOutput = maxSide ? dimensions(image.width, image.height, maxSide) : dimensions(image.width, image.height, 8192)
        const { blob } = await exportImage(image, { ...originalEdits(image), ...dimensionsForOutput }, targetFormat, q, compress ? target * 1024 : 0)
        return [{ name: fileStem(file.name, 'image') + (compress ? '-compressed.' : '-converted.') + targetFormat, blob }]
      } finally { image.close() }
    }
    if ((original === 'video' || original === 'audio') && mediaFormats.some((format) => targetFormat === format)) {
      const converted = await desktop().tools.convertMedia(await file.arrayBuffer(), file.name, {
        format: targetFormat as MediaFormat, quality: q, maxSide: maxSide || 8192, frameRate: frameRate || undefined,
      })
      return [{ name: fileStem(file.name, 'media') + (compress ? '-compressed.' : '-converted.') + targetFormat,
        blob: new Blob([converted.bytes], { type: converted.mime }) }]
    }
    if (original === 'text' || original === 'csv' || original === 'json') {
      return [targetFormat === 'pdf' ? await textToPdf(file) : await convertData(file, targetFormat as DataFormat)]
    }
    throw new Error('Choose a supported conversion for ' + file.name + '.')
  }

  const run = async () => {
    if (!files.length || !output || busy) return
    setBusy(true)
    reset()
    setProgress('Preparing files...')
    try {
      const converted: FileOutput[] = []
      if (output === 'zip') {
        converted.push({ name: 'OmniTool-archive.zip', blob: await zipFiles(files.map((file) => ({ name: file.name, blob: file }))) })
      } else if (kind === 'image' && output === 'pdf') {
        converted.push(await imagesToPdf(files, { quality: quality / 100, maxSide: maxSide || 2400, paper }))
      } else {
        let bytes = 0
        for (const [index, file] of files.entries()) {
          setProgress('Processing file ' + (index + 1) + ' of ' + files.length)
          const next = await processFile(file, output)
          bytes += next.reduce((total, file) => total + file.blob.size, 0)
          if (bytes > 125 * 1024 ** 2 || converted.length + next.length > 100) {
            throw new Error('Keep the batch under 100 outputs and 125 MB. Try smaller dimensions or fewer files.')
          }
          converted.push(...next)
        }
      }
      setResults(converted)
      if (compress) {
        const bytes = converted.reduce((total, file) => total + file.blob.size, 0)
        if (target && output === 'pdf' && converted.some((file) => file.blob.size > target * 1024))
          setNotice('At least one PDF reached its smallest result above the target. Try a larger target or a lower starting resolution.')
        else if (bytes < originalSize) setNotice(fileSize(originalSize - bytes) + ' saved')
        else setNotice('The output is ' + fileSize(bytes) + '. Lower the quality or dimensions to try a smaller file.')
      }
    } catch (failure) { setError(messageOf(failure)) }
    finally { setBusy(false); setProgress('') }
  }

  const save = async (item?: FileOutput) => {
    setSaving(true)
    setError('')
    try {
      const output = item ?? { name: 'OmniTool-exports.zip', blob: await zipFiles(results) }
      if (await saveOutput(output)) setNotice('Saved ' + output.name)
    } catch (failure) { setError(messageOf(failure)) }
    finally { setSaving(false) }
  }

  return <section className="tool-page file-studio-page">
    <ToolHeader title="File Studio" detail="Edit images, convert files, and adjust output size." />
    <div className="segmented" aria-label="File Studio tools">
      {modes.map(({ id, name, Icon }) => <button key={id} type="button" aria-pressed={mode === id} disabled={busy || saving} onClick={() => switchMode(id)}><Icon size={16} />{name}</button>)}
    </div>
    {mode === 'image' ? <ImageEditorPanel initialFile={imageFile} onFileChange={(file) => { setImageFile(file); setFiles([file]) }} /> :
      <div className="file-studio-layout">
        <div className="file-studio-stage">
          <div className={'file-studio-drop' + (dragging ? ' is-dragging' : '')}
            onDragOver={(event) => { event.preventDefault(); if (!busy && !saving) setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => { event.preventDefault(); setDragging(false); if (!busy && !saving) choose(event.dataTransfer.files) }}>
            <span className="file-studio-mark"><FilePlus size={25} /></span>
            <div><strong>{files.length === 1 ? files[0].name : files.length ? files.length + ' files selected' : 'Drop files here'}</strong>
              <p>{files.length ? fileSize(originalSize) + ' original' : 'Images, PDFs, text, CSV, JSON, audio, and video'}</p></div>
            <button type="button" className="utility-button" disabled={busy || saving} onClick={() => input.current?.click()}>{files.length ? 'Change files' : 'Choose files'}</button>
            <input type="file" hidden aria-label="Choose File Studio files" ref={input} multiple
              onChange={(event) => { choose(event.target.files); event.target.value = '' }} />
          </div>
          <ErrorNotice message={error} onDismiss={() => setError('')} />
          {progress && <p className="helper-text" role="status">{progress}</p>}
          <FileResults results={results} saving={saving} onSave={(item) => void save(item)} />
          {results.length > 0 && <p className="helper-text">{fileSize(originalSize)} original → {fileSize(resultSize)} output</p>}
          {notice && <p className="success-notice" role="status">{notice}</p>}
        </div>
        <fieldset className="file-studio-options" disabled={busy || saving}>
          <legend><SlidersHorizontal size={17} />Export settings</legend>
          {choices.length > 0 && <label>Output format<select aria-label="Output format" value={output}
            onChange={(event) => { setFormat(event.target.value as OutputFormat); reset() }}>
            {choices.map((value) => <option key={value} value={value}>{titles[value]}</option>)}</select></label>}
          {files.length > 0 && !choices.length && <p className="helper-text">Choose compatible files of one type. Use Compress for a ZIP archive of mixed files.</p>}
          {canChooseQuality && <label className="file-studio-range"><span>Quality <output>{quality}%</output></span>
            <input type="range" aria-label="Output quality" min={20} max={100} value={quality}
              onChange={(event) => { setQuality(Number(event.target.value)); reset() }} /></label>}
          {dimensionsMatter && output && output !== 'zip' && output !== 'txt' && (kind !== 'video' || !audioOutputs.some((item) => item === output)) &&
            <label>Longest edge<select aria-label="Output resolution" value={maxSide}
              onChange={(event) => { setMaxSide(Number(event.target.value)); reset() }}>
              <option value={0}>Keep source size</option><option value={800}>800 px</option><option value={1200}>1,200 px</option>
              <option value={1800}>1,800 px</option><option value={2400}>2,400 px</option><option value={3600}>3,600 px</option>
            </select></label>}
          {kind === 'video' && output && videoOutputs.slice(0, 5).some((format) => output === format) && <label>Frame rate
            <select aria-label="Conversion frame rate" value={frameRate} onChange={(event) => { setFrameRate(Number(event.target.value)); reset() }}>
              <option value={0}>Source frame rate</option><option value={24}>24 FPS</option><option value={30}>30 FPS</option><option value={60}>60 FPS</option>
            </select></label>}
          {kind === 'image' && output === 'pdf' && <label>Paper size<select aria-label="Output paper size" value={paper}
            onChange={(event) => { setPaper(event.target.value as 'a4' | 'letter'); reset() }}><option value="a4">A4</option><option value="letter">Letter</option></select></label>}
          {compress && (kind === 'image' || kind === 'pdf') && output !== 'zip' &&
            <label>Target size (KB)<input type="number" aria-label="Target size in KB" min={0} max={128000} value={target}
              onChange={(event) => { setTarget(Math.min(128000, Math.max(0, Number(event.target.value)))); reset() }} />
              <small>0 uses the selected quality. A target can reduce resolution.</small></label>}
          {compress && kind === 'pdf' && output === 'pdf' && <p className="helper-text">This creates a raster PDF. Use PDF Size tools to optimize while preserving text and links.</p>}
          <button type="button" className="utility-button primary" disabled={!files.length || !output} onClick={() => void run()}>
            {busy ? 'Processing...' : compress ? 'Compress files' : 'Convert files'}
          </button>
        </fieldset>
      </div>}
  </section>
}
