import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, CheckCircle2, Download, Film, ImagePlus, LoaderCircle, Pause, Play, Plus, Redo2, RotateCw, Scissors, SlidersHorizontal, Trash2, Type, Undo2, Volume2, X } from 'lucide-react'
import type { VideoEditRequest, VideoExportResult, VideoImageOverlay, VideoSource, VideoTextOverlay } from '../../shared/types/video-editor'
import { messageOf } from '../../shared/services/desktop'
import { IconButton } from '../../shared/components/ToolUi'
import './video-editor.css'
import { videoEditorApi } from './api'
type Edit = Omit<VideoEditRequest, 'jobId' | 'sourceId'>
const time = (seconds: number) => `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toFixed(2).padStart(5, '0')}`

export function VideoEditor({ source, onClose }: { source: VideoSource; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const jobId = useRef<string>()
  const cleanupTimer = useRef<ReturnType<typeof setTimeout>>()
  const [edit, setEdit] = useState<Edit>(() => ({ segments: [{ start: 0, end: source.duration }], overlays: [], images: [], rotation: 0, crop: { x: 0, y: 0, width: 100, height: 100 }, resolution: 'original', volume: 1, format: 'mp4' }))
  const [past, setPast] = useState<Edit[]>([])
  const [future, setFuture] = useState<Edit[]>([])
  const [tab, setTab] = useState<'trim' | 'text' | 'image' | 'picture' | 'audio'>('trim')
  const [segment, setSegment] = useState(0)
  const [textId, setTextId] = useState<string>()
  const [imageId, setImageId] = useState<string>()
  const [playhead, setPlayhead] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [previewEdit, setPreviewEdit] = useState(false)
  const previewSegment = useRef(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<VideoExportResult>()
  const duration = edit.segments.reduce((total, value) => total + value.end - value.start, 0)
  const activeSegment = edit.segments[Math.min(segment, edit.segments.length - 1)]
  const selectedText = edit.overlays.find((overlay) => overlay.id === textId)
  const selectedImage = edit.images?.find((overlay) => overlay.id === imageId)
  const outputTime = useMemo(() => {
    let accumulated = 0
    for (const kept of edit.segments) {
      if (playhead >= kept.start && playhead <= kept.end) return accumulated + playhead - kept.start
      accumulated += kept.end - kept.start
    }
    return -1
  }, [playhead, edit.segments])
  const change = (next: Edit | ((current: Edit) => Edit)) => {
    // Edits are immutable; retaining snapshots shares large image strings safely.
    setPast((items) => [...items.slice(-49), edit])
    setFuture([])
    setEdit(typeof next === 'function' ? next(edit) : next)
    setResult(undefined)
    setError('')
  }
  const updateText = (patch: Partial<VideoTextOverlay>) => change({ ...edit, overlays: edit.overlays.map((overlay) => overlay.id === textId ? { ...overlay, ...patch } : overlay) })
  const updateImage = (patch: Partial<VideoImageOverlay>) => change({ ...edit, images: edit.images?.map((overlay) => overlay.id === imageId ? { ...overlay, ...patch } : overlay) })
  const addImage = async (file: File) => {
    try {
      if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 8 * 1024 * 1024) throw new Error('Choose a PNG or JPEG image under 8 MB.')
      const original = URL.createObjectURL(file)
      let dataUrl: string
      try {
        const image = new Image()
        image.src = original
        await image.decode()
        if (image.width > 8192 || image.height > 8192) throw new Error('Choose an image no larger than 8192 pixels per side.')
        const scale = Math.min(1, 2048 / image.width, 2048 / image.height)
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.width * scale))
        canvas.height = Math.max(1, Math.round(image.height * scale))
        canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
        dataUrl = canvas.toDataURL(file.type, 0.92)
      } finally { URL.revokeObjectURL(original) }
      const overlay: VideoImageOverlay = { id: crypto.randomUUID(), name: file.name, dataUrl, x: 90, y: 10, width: 20, start: 0, end: duration, opacity: 1 }
      change({ ...edit, images: [...(edit.images ?? []), overlay] })
      setImageId(overlay.id)
    } catch (failure) { setError(messageOf(failure)) }
  }
  const seek = (value: number) => {
    setPlayhead(value)
    if (video.current) video.current.currentTime = value
  }
  const close = () => {
    if (busy) return
    if (past.length && !result && !window.confirm('Close the editor without exporting your changes? The original video will be kept.')) return
    onClose()
  }
  useEffect(() => {
    clearTimeout(cleanupTimer.current)
    const element = dialog.current
    element?.showModal()
    const unsubscribe = videoEditorApi().onProgress((event) => {
      if (event.jobId === jobId.current) setProgress(event.progress)
    })
    return () => {
      unsubscribe()
      element?.close()
      cleanupTimer.current = setTimeout(() => {
        if (jobId.current) void videoEditorApi().cancelExport(jobId.current).catch(() => undefined)
        void videoEditorApi().release(source.id).catch(() => undefined)
      }, 0)
    }
  }, [source.id])
  useEffect(() => {
    const element = video.current
    if (element) { element.muted = edit.volume === 0; element.volume = Math.min(1, edit.volume) }
  }, [edit.volume])
  useEffect(() => {
    setSegment((value) => Math.min(value, edit.segments.length - 1))
    const element = video.current
    if (!element || edit.segments.some(({ start, end }) => element.currentTime >= start && element.currentTime <= end)) return
    const start = edit.segments[0].start
    setPlayhead(start)
    element.currentTime = start
  }, [edit.segments])
  useEffect(() => {
    const stopReload = (event: BeforeUnloadEvent) => {
      if (busy) { event.preventDefault(); event.returnValue = '' }
    }
    window.addEventListener('beforeunload', stopReload)
    return () => window.removeEventListener('beforeunload', stopReload)
  }, [busy])
  const exportVideo = async () => {
    setBusy(true)
    setError('')
    setResult(undefined)
    setProgress(0)
    video.current?.pause()
    jobId.current = crypto.randomUUID()
    try {
      const exported = await videoEditorApi().export({ ...edit, sourceId: source.id, jobId: jobId.current })
      if (exported) setResult(exported)
    } catch (failure) { setError(messageOf(failure)) }
    finally { setBusy(false); jobId.current = undefined }
  }
  const split = () => {
    if (!activeSegment || playhead <= activeSegment.start + 0.05 || playhead >= activeSegment.end - 0.05) { setError('Move the playhead inside the selected clip to split it.'); return }
    change({ ...edit, segments: edit.segments.flatMap((value, index) => index === segment ? [{ start: value.start, end: playhead }, { start: playhead, end: value.end }] : [value]) })
  }
  const playSequence = () => {
    if (!video.current) return
    if (playing) { video.current.pause(); setPreviewEdit(false); return }
    previewSegment.current = 0
    setPreviewEdit(true)
    video.current.currentTime = edit.segments[0].start
    void video.current.play().catch((failure) => setError(messageOf(failure)))
  }
  const onTimeUpdate = () => {
    const element = video.current
    if (!element) return
    setPlayhead(element.currentTime)
    if (!previewEdit) return
    const current = edit.segments[previewSegment.current]
    if (current && element.currentTime >= current.end - 0.035) {
      if (previewSegment.current < edit.segments.length - 1) { previewSegment.current++; element.currentTime = edit.segments[previewSegment.current].start }
      else { element.pause(); setPreviewEdit(false) }
    }
  }
  const cropped = edit.crop.x > 0 || edit.crop.y > 0 || edit.crop.width < 100 || edit.crop.height < 100
  const quarterTurn = edit.rotation === 90 || edit.rotation === 270
  return (
    <dialog className="video-editor-dialog" ref={dialog} aria-labelledby="video-editor-title" onCancel={(event) => { event.preventDefault(); close() }}>
      <div className="video-editor-header">
        <div className="video-editor-heading"><span className="video-editor-emblem"><Film size={22} /></span><div><span className="video-eyebrow">CREATIVE STUDIO</span><h2 id="video-editor-title">Video editor</h2><p title={source.name}>{source.name}</p></div></div>
        <div className="tool-actions">
          <IconButton icon={Undo2} label="Undo video edit" disabled={!past.length || busy} onClick={() => { setFuture((items) => [edit, ...items]); setEdit(past[past.length - 1]); setPast((items) => items.slice(0, -1)); setResult(undefined) }} />
          <IconButton icon={Redo2} label="Redo video edit" disabled={!future.length || busy} onClick={() => { setPast((items) => [...items, edit]); setEdit(future[0]); setFuture((items) => items.slice(1)); setResult(undefined) }} />
          <button className="utility-button primary" disabled={busy || duration < 0.05} onClick={() => void exportVideo()}><Download size={16} />{busy ? 'Exporting...' : 'Export video'}</button>
          <IconButton icon={X} label="Close video editor" disabled={busy} onClick={close} />
        </div>
      </div>
      <div className="video-editor-body">
        <div className="video-editor-main">
          <div className="video-preview-wrap">
            <div className="video-frame" style={{ aspectRatio: `${quarterTurn ? source.height : source.width}/${quarterTurn ? source.width : source.height}` }}>
              <div className="video-rotation" style={{ width: quarterTurn ? `${source.width / source.height * 100}%` : '100%', height: quarterTurn ? `${source.height / source.width * 100}%` : '100%', transform: `translate(-50%,-50%) rotate(${edit.rotation}deg)` }}>
                <video ref={video} src={source.url} playsInline preload="auto" onTimeUpdate={onTimeUpdate} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setError('This video cannot be previewed here. MP4 with H.264 or WebM is recommended.')} aria-label="Video editing preview" />
                {cropped && <div className="video-crop-guide" style={{ left: `${edit.crop.x}%`, top: `${edit.crop.y}%`, width: `${edit.crop.width}%`, height: `${edit.crop.height}%` }}><span>Keep this area</span></div>}
              </div>
              {(edit.images ?? []).filter((overlay) => outputTime >= overlay.start && outputTime <= overlay.end).map((overlay) => <button key={overlay.id} className="video-image-preview" style={{ left: `${overlay.x}%`, top: `${overlay.y}%`, width: `${overlay.width}%`, opacity: overlay.opacity, transform: `translate(-${overlay.x}%,-${overlay.y}%)` }} onClick={() => { setImageId(overlay.id); setTab('image') }} aria-label={`Edit image ${overlay.name}`}><img src={overlay.dataUrl} alt={overlay.name} /></button>)}
              {edit.overlays.filter((overlay) => outputTime >= overlay.start && outputTime <= overlay.end).map((overlay) => <button key={overlay.id} className={`video-text-preview ${overlay.background ? 'has-background' : ''}`} style={{ left: `${overlay.x}%`, top: `${overlay.y}%`, transform: `translate(-${overlay.x}%,-${overlay.y}%)`, color: overlay.color, fontSize: `max(10px, ${overlay.fontSize / (edit.resolution === '720p' ? 1280 : edit.resolution === '1080p' ? 1920 : source.width) * 100}cqw)` }} onClick={() => { setTextId(overlay.id); setTab('text') }}>{overlay.text}</button>)}
            </div>
          </div>
          <div className="video-playback"><button className="video-play-button" aria-label={playing ? 'Pause edit preview' : 'Play edited sequence'} onClick={playSequence}>{playing ? <Pause size={18} /> : <Play size={18} fill="currentColor" />}</button><strong>{time(playhead)}</strong><span>/ {time(source.duration)}</span><input type="range" aria-label="Video playhead" min={0} max={source.duration} step={0.01} value={Math.min(playhead, source.duration)} onChange={(event) => { setPreviewEdit(false); seek(Number(event.target.value)) }} /><span className="video-output-badge">Output {time(duration)}</span></div>
          <div className="video-timeline-heading"><div><span className="video-eyebrow">YOUR STORY, YOUR CUT</span><h3>Timeline</h3></div><button className="utility-button" disabled={busy || edit.segments.length >= 30} onClick={split}><Scissors size={15} />Split at playhead</button></div>
          <div className="video-timeline" aria-label="Kept video clips">{edit.segments.map((value, index) => <button key={index} aria-pressed={segment === index} onClick={() => { setSegment(index); seek(value.start) }} style={{ flexGrow: Math.max(0.2, value.end - value.start) }}><span><Film size={14} />Clip {index + 1}</span><small>{time(value.end - value.start)}</small></button>)}</div>
          <p className="video-helper">Play the edited sequence to preview your cuts. Split twice and remove the middle clip to cut out a section. Your original file stays untouched.</p>
          {busy && <div className="video-export-progress" role="status"><div><LoaderCircle size={17} className="video-spinner" /><strong>Rendering your video · {Math.round(progress * 100)}%</strong><button className="utility-button" onClick={() => jobId.current && void videoEditorApi().cancelExport(jobId.current)}>Cancel export</button></div><progress max={1} value={progress} /></div>}
          {error && <div className="error-notice" role="alert">{error}</div>}
          {result && <div className="video-export-complete" role="status"><CheckCircle2 size={22} /><div><strong>Your video is ready</strong><p>{result.path}</p></div><button className="utility-button" onClick={() => void videoEditorApi().openExport(result.id).catch((failure) => setError(messageOf(failure)))}><Play size={15} />Open video</button></div>}
        </div>
        <aside className="video-inspector">
          <div className="video-tool-tabs">{([{ id: 'trim', icon: Scissors, label: 'Cut' }, { id: 'text', icon: Type, label: 'Text' }, { id: 'image', icon: ImagePlus, label: 'Image' }, { id: 'picture', icon: SlidersHorizontal, label: 'Picture' }, { id: 'audio', icon: Volume2, label: 'Sound' }] as const).map(({ id, icon: Icon, label }) => <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={18} /><span>{label}</span></button>)}</div>
          <fieldset disabled={busy}>
            {tab === 'trim' && <><h3>Shape your story</h3><p className="video-helper">Trim, split, reorder, and remove clips.</p><label>Selected clip<select aria-label="Selected video clip" value={Math.min(segment, edit.segments.length - 1)} onChange={(event) => setSegment(Number(event.target.value))}>{edit.segments.map((_, index) => <option key={index} value={index}>Clip {index + 1}</option>)}</select></label><div className="video-field-pair"><label>Start (seconds)<input aria-label="Clip start" type="number" min={0} max={activeSegment.end - 0.05} step={0.01} value={activeSegment.start} onChange={(event) => change({ ...edit, segments: edit.segments.map((value, index) => index === segment ? { ...value, start: Math.max(0, Math.min(Number(event.target.value), value.end - 0.05)) } : value) })} /></label><label>End (seconds)<input aria-label="Clip end" type="number" min={activeSegment.start + 0.05} max={source.duration} step={0.01} value={activeSegment.end} onChange={(event) => change({ ...edit, segments: edit.segments.map((value, index) => index === segment ? { ...value, end: Math.min(source.duration, Math.max(Number(event.target.value), value.start + 0.05)) } : value) })} /></label></div><label>Trim start<input type="range" aria-label="Trim start" min={0} max={source.duration - 0.05} step={0.01} value={activeSegment.start} onChange={(event) => change({ ...edit, segments: edit.segments.map((value, index) => index === segment ? { ...value, start: Math.min(Number(event.target.value), value.end - 0.05) } : value) })} /></label><label>Trim end<input type="range" aria-label="Trim end" min={0.05} max={source.duration} step={0.01} value={activeSegment.end} onChange={(event) => change({ ...edit, segments: edit.segments.map((value, index) => index === segment ? { ...value, end: Math.max(Number(event.target.value), value.start + 0.05) } : value) })} /></label><div className="tool-actions"><IconButton icon={ArrowUp} label="Move clip earlier" disabled={segment === 0} onClick={() => { const next = [...edit.segments]; [next[segment], next[segment - 1]] = [next[segment - 1], next[segment]]; change({ ...edit, segments: next }); setSegment(segment - 1) }} /><IconButton icon={ArrowDown} label="Move clip later" disabled={segment >= edit.segments.length - 1} onClick={() => { const next = [...edit.segments]; [next[segment], next[segment + 1]] = [next[segment + 1], next[segment]]; change({ ...edit, segments: next }); setSegment(segment + 1) }} /><button className="utility-button danger" disabled={edit.segments.length === 1} onClick={() => { change({ ...edit, segments: edit.segments.filter((_, index) => index !== segment) }); setSegment(Math.max(0, segment - 1)) }}><Trash2 size={15} />Remove clip</button></div><button className="utility-button" onClick={() => change({ ...edit, segments: [...edit.segments, { start: 0, end: source.duration }] })} disabled={edit.segments.length >= 30}><Plus size={15} />Add full clip again</button></>}
            {tab === 'text' && <><h3>Say a little more</h3><p className="video-helper">Add titles, captions, or a watermark. Timing uses the edited output.</p><button className="utility-button primary" onClick={() => { const overlay: VideoTextOverlay = { id: crypto.randomUUID(), text: 'Your title', x: 50, y: 85, start: 0, end: duration, fontSize: 48, color: '#FFFFFF', background: true }; change({ ...edit, overlays: [...edit.overlays, overlay] }); setTextId(overlay.id) }} disabled={edit.overlays.length >= 30}><Plus size={15} />Add text</button>{edit.overlays.length > 0 && <label>Text layer<select aria-label="Selected text layer" value={textId ?? ''} onChange={(event) => setTextId(event.target.value)}><option value="" disabled>Select text</option>{edit.overlays.map((overlay, index) => <option key={overlay.id} value={overlay.id}>{index + 1}. {overlay.text.slice(0, 30)}</option>)}</select></label>}{selectedText && <><label>Your text<textarea aria-label="Video overlay text" maxLength={1000} value={selectedText.text} onChange={(event) => updateText({ text: event.target.value })} /></label><div className="video-field-pair"><label>Size<input aria-label="Video text size" type="number" min={8} max={200} value={selectedText.fontSize} onChange={(event) => updateText({ fontSize: Number(event.target.value) })} /></label><label>Color<input aria-label="Video text color" type="color" value={selectedText.color} onChange={(event) => updateText({ color: event.target.value })} /></label></div><label>Horizontal position<input aria-label="Video text X" type="range" min={0} max={100} value={selectedText.x} onChange={(event) => updateText({ x: Number(event.target.value) })} /></label><label>Vertical position<input aria-label="Video text Y" type="range" min={0} max={100} value={selectedText.y} onChange={(event) => updateText({ y: Number(event.target.value) })} /></label><div className="video-field-pair"><label>Show from<input aria-label="Text start time" type="number" min={0} max={duration} step={0.1} value={selectedText.start} onChange={(event) => updateText({ start: Number(event.target.value) })} /></label><label>Until<input aria-label="Text end time" type="number" min={0} max={duration} step={0.1} value={selectedText.end} onChange={(event) => updateText({ end: Number(event.target.value) })} /></label></div><label className="video-checkbox"><input type="checkbox" checked={selectedText.background} onChange={(event) => updateText({ background: event.target.checked })} />Readable background</label><button className="utility-button danger" onClick={() => { change({ ...edit, overlays: edit.overlays.filter((overlay) => overlay.id !== textId) }); setTextId(undefined) }}><Trash2 size={15} />Delete text</button></>}</>}
            {tab === 'image' && <><h3>Make it yours</h3><p className="video-helper">Add a logo, picture, or watermark. Large images are resized to keep your project responsive.</p><input ref={imageInput} type="file" accept="image/png,image/jpeg" aria-label="Choose video overlay image" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void addImage(file); event.target.value = '' }} /><button className="utility-button primary" disabled={(edit.images?.length ?? 0) >= 5} onClick={() => imageInput.current?.click()}><ImagePlus size={15} />Add image</button>{!!edit.images?.length && <label>Image layer<select aria-label="Selected video image" value={imageId ?? ''} onChange={(event) => setImageId(event.target.value)}><option value="" disabled>Select image</option>{edit.images.map((overlay) => <option key={overlay.id} value={overlay.id}>{overlay.name}</option>)}</select></label>}{selectedImage && <><label>Width · {selectedImage.width}%<input aria-label="Video image width" type="range" min={1} max={100} value={selectedImage.width} onChange={(event) => updateImage({ width: Number(event.target.value) })} /></label><label>Horizontal position<input aria-label="Video image X" type="range" min={0} max={100} value={selectedImage.x} onChange={(event) => updateImage({ x: Number(event.target.value) })} /></label><label>Vertical position<input aria-label="Video image Y" type="range" min={0} max={100} value={selectedImage.y} onChange={(event) => updateImage({ y: Number(event.target.value) })} /></label><label>Opacity · {Math.round(selectedImage.opacity * 100)}%<input aria-label="Video image opacity" type="range" min={0.05} max={1} step={0.05} value={selectedImage.opacity} onChange={(event) => updateImage({ opacity: Number(event.target.value) })} /></label><div className="video-field-pair"><label>Show from<input aria-label="Image start time" type="number" min={0} max={duration} step={0.1} value={selectedImage.start} onChange={(event) => updateImage({ start: Number(event.target.value) })} /></label><label>Until<input aria-label="Image end time" type="number" min={0} max={duration} step={0.1} value={selectedImage.end} onChange={(event) => updateImage({ end: Number(event.target.value) })} /></label></div><button className="utility-button danger" onClick={() => { change({ ...edit, images: edit.images?.filter((overlay) => overlay.id !== imageId) }); setImageId(undefined) }}><Trash2 size={15} />Delete image</button></>}</>}
            {tab === 'picture' && <><h3>Find the right frame</h3><p className="video-helper">Crop guides mark the area kept in your export.</p><button className="utility-button" onClick={() => change({ ...edit, rotation: ((edit.rotation + 90) % 360) as Edit['rotation'] })}><RotateCw size={16} />Rotate 90° · {edit.rotation}°</button><div className="video-field-pair">{(['x', 'y', 'width', 'height'] as const).map((key) => <label key={key}>{key === 'x' ? 'Left %' : key === 'y' ? 'Top %' : key === 'width' ? 'Width %' : 'Height %'}<input aria-label={`Video crop ${key}`} type="number" min={key === 'width' || key === 'height' ? 1 : 0} max={100} value={edit.crop[key]} onChange={(event) => { const crop = { ...edit.crop, [key]: Math.max(key === 'width' || key === 'height' ? 1 : 0, Math.min(100, Number(event.target.value))) }; crop.width = Math.min(crop.width, 100 - crop.x); crop.height = Math.min(crop.height, 100 - crop.y); change({ ...edit, crop }) }} /></label>)}</div><button className="utility-button" onClick={() => change({ ...edit, crop: { x: 0, y: 0, width: 100, height: 100 }, rotation: 0 })}>Reset frame</button></>}
            {tab === 'audio' && <><h3>Set the right level</h3><p className="video-helper">{source.hasAudio ? 'Adjust the original sound or export a silent video.' : 'This video does not contain an audio track.'}</p><label>Volume · {Math.round(edit.volume * 100)}%<input aria-label="Video volume" disabled={!source.hasAudio} type="range" min={0} max={2} step={0.05} value={edit.volume} onChange={(event) => change({ ...edit, volume: Number(event.target.value) })} /></label><button className="utility-button" disabled={!source.hasAudio} onClick={() => change({ ...edit, volume: edit.volume === 0 ? 1 : 0 })}>{edit.volume === 0 ? 'Restore sound' : 'Mute video'}</button></>}
            <div className="video-export-settings"><span className="video-eyebrow">EXPORT SETTINGS</span><label>Format<select aria-label="Video export format" value={edit.format} onChange={(event) => change({ ...edit, format: event.target.value as Edit['format'] })}><option value="mp4">MP4 · compatible everywhere</option><option value="webm">WebM · open format</option></select></label><label>Resolution<select aria-label="Video export resolution" value={edit.resolution} onChange={(event) => change({ ...edit, resolution: event.target.value as Edit['resolution'] })}><option value="original">Original resolution</option><option value="1080p">Fit within 1080p</option><option value="720p">Fit within 720p</option></select></label><p className="video-helper">{source.width} × {source.height} source · {time(duration)} output<br />Edits are saved as a new file.</p></div>
          </fieldset>
        </aside>
      </div>
    </dialog>
  )
}
