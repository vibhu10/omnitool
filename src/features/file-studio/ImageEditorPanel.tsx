import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownToLine, Crop, Download, FileImage, FilePlus, FlipHorizontal2,
  FlipVertical2, Image, Redo2, RotateCcw, RotateCw, SlidersHorizontal, Undo2,
} from 'lucide-react'
import { ErrorNotice, IconButton } from '../../shared/components/ToolUi'
import { desktop, messageOf } from '../../shared/services/desktop'
import { fileStem } from '../../shared/services/file-name'
import { loadImage } from './conversion'
import { ImageCropSelection } from './ImageCropSelection'
import {
  clampCrop, cropRatios, defaultImageSettings, fitSize, formatImageBytes,
  outputSize, paintEditedImage, paintOriginal, prepareImage, presetCrop,
  type CropBox, type CropRatio, type ImageExport, type ImageSettings,
} from './image-editor-model'
import { lossyRasterFormats, rasterFormats, type RasterFormat } from './raster-formats'
import './image-editor.css'

const ratioLabels: Record<CropRatio, string> = {
  original: 'Original',
  square: 'Square (1:1)',
  portrait: 'Portrait (4:5)',
  classic: 'Classic (4:3)',
  wide: 'Wide (16:9)',
  story: 'Story (9:16)',
  custom: 'Manual',
}

const formatLabels: Record<RasterFormat, string> = {
  png: 'PNG',
  jpg: 'JPEG',
  webp: 'WebP',
  avif: 'AVIF',
  gif: 'GIF (still frame)',
  bmp: 'BMP',
  tiff: 'TIFF',
  ico: 'ICO',
}

type History = {
  previous: ImageSettings[]
  current: ImageSettings
  future: ImageSettings[]
  last?: { setting: string; time: number }
}
type PreviewResult = {
  settings: ImageSettings
  output?: ImageExport
  error?: string
}

function createHistory(initial: ImageSettings): History {
  return { previous: [], current: initial, future: [] }
}

function RangeControl({
  label, value, onChange, min, max, suffix = '%', ariaLabel,
}: {
  label: string
  value: number
  onChange: (value: number) => void
  min: number
  max: number
  suffix?: string
  ariaLabel?: string
}) {
  return (
    <label className="file-studio-range">
      <span>{label} <output>{value}{suffix}</output></span>
      <input
        type="range" aria-label={ariaLabel ?? label} min={min} max={max} value={value}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      />
    </label>
  )
}

function useEncodedPreview(image: ImageBitmap, settings: ImageSettings, paused: boolean) {
  const [result, setResult] = useState<PreviewResult>()
  const queue = useRef(Promise.resolve())

  useEffect(() => {
    if (paused || result?.settings === settings) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(() => {
      queue.current = queue.current.then(async () => {
        if (signal.aborted) return
        try {
          const output = await prepareImage(image, settings, signal)
          if (!signal.aborted) setResult({ settings, output })
        } catch (failure) {
          if (!signal.aborted) setResult({ settings, error: messageOf(failure) })
        }
      })
    }, 260)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [image, settings, paused, result?.settings])

  return result?.settings === settings ? result : undefined
}

function ImageWorkspace({ file, image }: { file: File; image: ImageBitmap }) {
  const [history, setHistory] = useState(() => createHistory(defaultImageSettings(image)))
  const [locked, setLocked] = useState(true)
  const [manual, setManual] = useState<CropBox>()
  const [showOriginal, setShowOriginal] = useState(false)
  const [preparedSettings, setPreparedSettings] = useState<ImageSettings>()
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [saveError, setSaveError] = useState('')
  const previewCanvas = useRef<HTMLCanvasElement>(null)
  const settings = history.current
  const cropping = !!manual
  const preview = useEncodedPreview(image, settings, cropping)
  const output = preview?.output
  const exportName = fileStem(file.name, 'image') + '-edited.' + settings.format
  const displayed = fitSize(cropping || showOriginal ? image : output ?? outputSize(settings), 900, 545)
  const availableFormats = rasterFormats.filter((format) =>
    (format !== 'avif' && format !== 'gif') || !!window.omniTool?.tools.convertMedia,
  )

  useEffect(() => {
    const canvas = previewCanvas.current
    if (!canvas) return
    const size = { width: displayed.width, height: displayed.height }
    if (cropping || showOriginal) paintOriginal(canvas, image, size)
    else paintEditedImage(canvas, image, settings, size)
  }, [image, settings, cropping, showOriginal, displayed.width, displayed.height])

  const update = (patch: Partial<ImageSettings>, group?: string) => {
    const time = performance.now()
    setHistory((state) => {
      if (Object.entries(patch).every(([key, value]) => state.current[key as keyof ImageSettings] === value)) return state
      const coalesced = group && state.last?.setting === group && time - state.last.time < 450
      return {
        previous: coalesced ? state.previous : [...state.previous.slice(-59), state.current],
        current: { ...state.current, ...patch },
        future: [],
        last: group ? { setting: group, time } : undefined,
      }
    })
    setPreparedSettings(undefined)
    setNotice('')
    setSaveError('')
  }

  const step = (direction: 'undo' | 'redo') => {
    setManual(undefined)
    setPreparedSettings(undefined)
    setNotice('')
    setSaveError('')
    setHistory(({ previous, current, future }) => {
      if (direction === 'undo' && previous.length) return {
        previous: previous.slice(0, -1), current: previous[previous.length - 1], future: [current, ...future],
      }
      if (direction === 'redo' && future.length) return {
        previous: [...previous, current], current: future[0], future: future.slice(1),
      }
      return { previous, current, future }
    })
  }

  const pickRatio = (ratio: CropRatio) => {
    setShowOriginal(false)
    if (ratio === 'custom') {
      setManual(settings.crop)
      return
    }
    setManual(undefined)
    const crop = presetCrop(image, cropRatios[ratio])
    update({ crop, cropRatio: ratio, ...fitSize(crop) })
  }

  const applyCrop = () => {
    if (!manual) return
    update({ crop: manual, cropRatio: 'custom', ...fitSize(manual) })
    setManual(undefined)
  }

  const changeCropMeasurement = (key: keyof CropBox, value: number) => {
    if (!Number.isFinite(value)) return
    setManual((crop) => crop && clampCrop({ ...crop, [key]: value }, image))
  }

  const resize = (axis: 'width' | 'height', raw: number) => {
    if (!Number.isFinite(raw)) return
    const value = Math.max(1, Math.min(8192, Math.round(raw)))
    if (!locked) {
      update(fitSize({ width: settings.width, height: settings.height, [axis]: value }), 'dimensions')
      return
    }
    const ratio = settings.crop.width / settings.crop.height
    update(fitSize(axis === 'width' ? { width: value, height: value / ratio } : { width: value * ratio, height: value }), 'dimensions')
  }

  const save = async () => {
    if (!output || saving) return
    setSaving(true)
    setNotice('')
    setSaveError('')
    try {
      if (window.omniTool) {
        if (await desktop().tools.saveFile(exportName, await output.blob.arrayBuffer())) setNotice('Saved ' + exportName)
      } else {
        const url = URL.createObjectURL(output.blob)
        const link = document.createElement('a')
        link.href = url
        link.download = exportName
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
        setNotice('Downloaded ' + exportName)
      }
    } catch (failure) { setSaveError(messageOf(failure)) }
    finally { setSaving(false) }
  }

  const difference = output ? Math.round((1 - output.blob.size / Math.max(1, file.size)) * 100) : 0
  const changeText = difference > 0 ? difference + '% smaller' : difference < 0 ? -difference + '% larger' : 'Same size'
  const dimensions = output ?? outputSize(settings)

  return (
    <div className="image-editor-layout">
      <div className="image-editor-stage">
        <div className="image-editor-toolbar">
          <div className="tool-actions">
            <IconButton icon={Undo2} label="Undo image edit" disabled={!history.previous.length || !!manual} onClick={() => step('undo')} />
            <IconButton icon={Redo2} label="Redo image edit" disabled={!history.future.length || !!manual} onClick={() => step('redo')} />
            <button type="button" className="utility-button" disabled={!!manual} onClick={() => {
              setShowOriginal(false)
              update(defaultImageSettings(image))
            }}><RotateCcw size={16} />Reset image</button>
          </div>
          <div className="tool-actions">
            <button
              type="button" className="utility-button" disabled={!!manual}
              aria-pressed={showOriginal} onClick={() => setShowOriginal((value) => !value)}
            ><Image size={16} />{showOriginal ? 'Show edited' : 'Show original'}</button>
            <button type="button" className="utility-button" aria-pressed={!!manual} onClick={() => {
              setShowOriginal(false)
              setManual(manual ? undefined : settings.crop)
            }}><Crop size={16} />{manual ? 'Cancel crop' : 'Manual crop'}</button>
          </div>
        </div>
        <figure className="image-editor-preview">
          <div className="image-editor-surface" style={{ width: displayed.width }}>
            <canvas ref={previewCanvas} role="img" aria-label="Image preview" />
            {manual && <ImageCropSelection source={image} box={manual} onChange={setManual} />}
          </div>
          {manual ? (
            <figcaption>Drag the corners to resize or drag inside to move. Hold Shift and drag to draw a new crop.</figcaption>
          ) : <figcaption>{showOriginal ? 'Original image' : 'Edited preview'}</figcaption>}
        </figure>
        <dl className="image-editor-size-summary">
          <div><dt>Original</dt><dd>{image.width} × {image.height} px</dd><dd>{formatImageBytes(file.size)}</dd></div>
          <div>
            <dt>Output</dt>
            <dd>{dimensions.width} × {dimensions.height} px</dd>
            <dd aria-live="polite">
              {manual ? 'Apply crop to update' : output ? (
                <><span aria-label="Output image size" data-bytes={output.blob.size}>{formatImageBytes(output.blob.size)}</span>
                  <span className="image-size-change"> · {changeText}</span></>
              ) : preview?.error ? 'Unavailable' : 'Calculating file size…'}
            </dd>
          </div>
        </dl>
        <ErrorNotice message={preview?.error || saveError} onDismiss={saveError ? () => setSaveError('') : undefined} />
        {preparedSettings === settings && output && (
          <article className="file-output">
            <FileImage size={18} aria-hidden="true" />
            <span><strong>{exportName}</strong><small>{formatImageBytes(output.blob.size)}</small></span>
            <button
              className="utility-button primary" type="button" disabled={saving || !!manual}
              aria-label={'Save ' + exportName} onClick={() => void save()}
            ><Download size={15} />{saving ? 'Saving…' : 'Save'}</button>
          </article>
        )}
        {notice && <p className="success-notice" role="status">{notice}</p>}
      </div>
      <div className="image-editor-inspector">
        <fieldset className="file-studio-options">
          <legend><Crop size={17} />Crop & transform</legend>
          <label>Crop ratio
            <select aria-label="Crop ratio" value={manual ? 'custom' : settings.cropRatio} onChange={(event) => pickRatio(event.currentTarget.value as CropRatio)}>
              {Object.entries(ratioLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          {manual ? (
            <>
              <div className="file-studio-pair">
                {(['x', 'y', 'width', 'height'] as const).map((key) => (
                  <label key={key}>Crop {key}
                    <input
                      type="number" min={key === 'x' || key === 'y' ? 0 : 1}
                      max={key === 'x' || key === 'width' ? image.width : image.height} value={manual[key]}
                      onChange={(event) => changeCropMeasurement(key, event.currentTarget.valueAsNumber)}
                    />
                  </label>
                ))}
              </div>
              <button type="button" className="utility-button primary" onClick={applyCrop}>Apply crop</button>
            </>
          ) : (
            <>
              {settings.cropRatio === 'custom' && <button type="button" className="utility-button" onClick={() => { setShowOriginal(false); setManual(settings.crop) }}>Edit crop</button>}
              <div className="tool-actions">
                <IconButton icon={RotateCcw} label="Rotate image left" onClick={() => update({ rotation: (settings.rotation + 270) % 360 })} />
                <IconButton icon={RotateCw} label="Rotate image right" onClick={() => update({ rotation: (settings.rotation + 90) % 360 })} />
                <IconButton icon={FlipHorizontal2} label="Flip horizontally" aria-pressed={settings.flipHorizontal} onClick={() => update({ flipHorizontal: !settings.flipHorizontal })} />
                <IconButton icon={FlipVertical2} label="Flip vertically" aria-pressed={settings.flipVertical} onClick={() => update({ flipVertical: !settings.flipVertical })} />
              </div>
              <RangeControl label="Straighten" value={settings.straighten} min={-45} max={45} suffix="°" onChange={(straighten) => update({ straighten }, 'straighten')} />
            </>
          )}
        </fieldset>
        <details className="image-editor-adjustments">
          <summary><SlidersHorizontal size={16} aria-hidden="true" />Adjustments</summary>
          <fieldset className="file-studio-options" disabled={!!manual}>
            <legend className="image-editor-sr-only">Adjustments</legend>
            {([
              ['brightness', 'Brightness', 0, 200, '%'], ['contrast', 'Contrast', 0, 200, '%'],
              ['saturation', 'Saturation', 0, 200, '%'], ['hue', 'Hue', -180, 180, '°'],
              ['grayscale', 'Grayscale', 0, 100, '%'], ['sepia', 'Sepia', 0, 100, '%'],
            ] as const).map(([key, label, min, max, suffix]) => (
              <RangeControl
                key={key} label={label} min={min} max={max} suffix={suffix} value={settings[key]}
                onChange={(value) => update({ [key]: value }, key)}
              />
            ))}
            <label>Text watermark<input type="text" maxLength={120} value={settings.watermark} onChange={(event) => update({ watermark: event.currentTarget.value }, 'watermark')} /></label>
            {settings.watermark && (
              <div className="file-studio-pair">
                <label>Position<select value={settings.watermarkPosition} onChange={(event) => update({ watermarkPosition: event.currentTarget.value as ImageSettings['watermarkPosition'] })}>
                  <option value="bottom-right">Bottom right</option><option value="bottom-left">Bottom left</option><option value="center">Center</option>
                </select></label>
                <label>Color<input type="color" value={settings.watermarkColor} onChange={(event) => update({ watermarkColor: event.currentTarget.value }, 'watermark color')} /></label>
              </div>
            )}
          </fieldset>
        </details>
        <fieldset className="file-studio-options" disabled={saving || !!manual}>
          <legend><ArrowDownToLine size={17} />Export</legend>
          <label>Output format
            <select aria-label="Output format" value={settings.format} onChange={(event) => update({ format: event.currentTarget.value as RasterFormat })}>
              {availableFormats.map((format) => <option key={format} value={format}>{formatLabels[format]}</option>)}
            </select>
          </label>
          <div className="file-studio-pair">
            <label>Width (px)<input type="number" aria-label="Image width" min={1} max={8192} value={settings.width} onChange={(event) => resize('width', event.currentTarget.valueAsNumber)} /></label>
            <label>Height (px)<input type="number" aria-label="Image height" min={1} max={8192} value={settings.height} onChange={(event) => resize('height', event.currentTarget.valueAsNumber)} /></label>
          </div>
          <label className="toggle-row"><input type="checkbox" checked={locked} onChange={(event) => setLocked(event.currentTarget.checked)} />Lock aspect ratio</label>
          {settings.format === 'ico' && <small>ICO exports fit within 256 × 256 pixels.</small>}
          <label>Background<select value={settings.background} onChange={(event) => update({ background: event.currentTarget.value as ImageSettings['background'] })}>
            <option value="transparent">{settings.format === 'jpg' || settings.format === 'bmp' ? 'White (automatic)' : 'Transparent'}</option>
            <option value="white">White</option><option value="black">Black</option>
          </select></label>
          {lossyRasterFormats.has(settings.format) && (
            <RangeControl label="Quality" ariaLabel="Output quality" value={settings.quality} min={1} max={100} onChange={(quality) => update({ quality }, 'quality')} />
          )}
          <label className="toggle-row">
            <input type="checkbox" checked={settings.compress} onChange={(event) => update({ compress: event.currentTarget.checked })} />
            Compress to target size
          </label>
          {settings.compress && (
            <>
              <label>Target size (KB)
                <input type="number" aria-label="Target size in KB" min={1} max={131072} value={settings.targetKB}
                  onChange={(event) => { const value = event.currentTarget.valueAsNumber; if (Number.isFinite(value)) update({ targetKB: Math.max(1, Math.min(131072, value)) }, 'target size') }} />
              </label>
              <small>Compression may lower quality or resolution to meet your limit.</small>
            </>
          )}
          <button type="button" className="utility-button primary" disabled={!output} onClick={() => setPreparedSettings(settings)}>Prepare image</button>
        </fieldset>
      </div>
    </div>
  )
}

export function ImageEditorPanel({ initialFile, onFileChange }: {
  initialFile?: File
  onFileChange?: (file: File) => void
}) {
  const [file, setFile] = useState(initialFile)
  const [loaded, setLoaded] = useState<{ file: File; image: ImageBitmap; key: number }>()
  const [loadError, setLoadError] = useState('')
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const generation = useRef(0)

  useEffect(() => { if (initialFile) setFile(initialFile) }, [initialFile])

  useEffect(() => {
    if (!file) return
    let disposed = false
    let image: ImageBitmap | undefined
    const key = ++generation.current
    setLoadError('')
    void loadImage(file).then((next) => {
      if (disposed) { next.close(); return }
      image = next
      setLoaded({ file, image, key })
    }).catch((failure: unknown) => {
      if (!disposed) setLoadError(messageOf(failure))
    })
    return () => { disposed = true; image?.close() }
  }, [file])

  const select = (files: FileList | null) => {
    if (!files?.length) return
    if (files.length !== 1) { setLoadError('Choose one image to edit.'); return }
    const selected = files[0]
    setFile(selected)
    onFileChange?.(selected)
  }

  return (
    <section className="image-editor-panel" aria-label="Image editor">
      <div className={'file-studio-drop' + (dragging ? ' is-dragging' : '')}
        onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); select(event.dataTransfer.files) }}>
        <span className="file-studio-mark"><FilePlus size={25} aria-hidden="true" /></span>
        <div><strong>{file?.name ?? 'Drop an image here'}</strong><p>{file ? formatImageBytes(file.size) : 'Open a photo or web image to edit and export.'}</p></div>
        <button type="button" className="utility-button" onClick={() => input.current?.click()}>{file ? 'Change image' : 'Choose image'}</button>
        <input type="file" hidden aria-label="Choose File Studio files" ref={input} accept="image/*,.heic,.heif,.tif,.tiff"
          onChange={(event) => { select(event.currentTarget.files); event.currentTarget.value = '' }} />
      </div>
      <ErrorNotice message={loadError} />
      {loaded && loaded.file === file ? <ImageWorkspace key={loaded.key} file={file} image={loaded.image} />
        : file && !loadError ? <p role="status" className="muted">Opening image…</p> : null}
    </section>
  )
}
