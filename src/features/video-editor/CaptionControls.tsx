import { useRef, useState } from 'react'
import { Captions, Download } from 'lucide-react'
import { maxAutoCaptionSeconds, maxVideoTextLayers, type VideoTextOverlay } from '../../shared/types/video-editor'
import { desktop, messageOf } from '../../shared/services/desktop'
import { captionLayers, readCaptions, writeCaptions } from './captions'

export function CaptionControls({ duration, overlays, onImport, fontSize, playhead, canGenerate, onGenerate }: {
  duration: number
  overlays: VideoTextOverlay[]
  onImport(clips: VideoTextOverlay[]): void
  fontSize: number
  playhead: number
  canGenerate: boolean
  onGenerate(start: number, end: number): void
}) {
  const picker = useRef<HTMLInputElement>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [range, setRange] = useState<{ start: number; end: number }>()
  const start = range?.start ?? 0
  const end = Math.min(duration, range?.end ?? maxAutoCaptionSeconds)
  const hasSpace = overlays.length < maxVideoTextLayers
  const operate = async (operation: () => Promise<void>) => {
    setBusy(true)
    setNotice('')
    setError('')
    try { await operation() }
    catch (failure) { setError(messageOf(failure)) }
    finally { setBusy(false) }
  }
  return <section className="video-soundtracks" aria-label="Subtitles">
    <h3>Subtitles</h3>
    <details className="video-control-details">
      <summary>Automatic captions</summary>
      <p className="video-helper">Transcribe up to {maxAutoCaptionSeconds} seconds of timeline audio on this device.</p>
      <button type="button" className="utility-button" disabled={playhead > duration - 0.15} onClick={() => setRange({ start: playhead, end: Math.min(duration, playhead + maxAutoCaptionSeconds) })}>Start at playhead</button>
      <div className="video-field-pair">
        <label>Caption start (s)<input type="number" min={0} max={duration} step={0.01} value={Number(start.toFixed(3))}
          onChange={(event) => { if (event.target.value !== '') setRange({ start: Number(event.target.value), end }) }} /></label>
        <label>Caption end (s)<input type="number" min={0} max={duration} step={0.01} value={Number(end.toFixed(3))}
          onChange={(event) => { if (event.target.value !== '') setRange({ start, end: Number(event.target.value) }) }} /></label>
      </div>
      <button type="button" className="utility-button primary" disabled={busy || !canGenerate || !hasSpace || start < 0 || end - start < 0.15 || end - start > maxAutoCaptionSeconds}
        onClick={() => onGenerate(start, end)}><Captions size={16} /> Generate captions</button>
      {!canGenerate && <span className="video-helper">Add or unmute a track with speech.</span>}
    </details>
    <input ref={picker} type="file" accept=".srt,.vtt" aria-label="Choose subtitle file" hidden onChange={(event) => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (!file) return
      void operate(async () => {
        if (file.size > 1024 * 1024 || !/\.(srt|vtt)$/i.test(file.name)) throw new Error('Choose an SRT or WebVTT file under 1 MB.')
        const { captions, omitted } = readCaptions(await file.text(), duration, Math.max(0, maxVideoTextLayers - overlays.length))
        if (!captions.length) throw new Error('No subtitle cues fit the available timeline.')
        onImport(captionLayers(captions, fontSize))
        setNotice(`Imported ${captions.length} subtitle cues.${omitted ? ' Skipped ' + omitted + ' cues outside the timeline, invalid, or over the limit.' : ''}`)
      })
    }} />
    <button type="button" className="utility-button" disabled={busy || !hasSpace} onClick={() => picker.current?.click()}><Captions size={16} /> Import subtitles</button>
    <button type="button" className="utility-button" disabled={busy || overlays.length === 0} onClick={() => void operate(async () => {
      const text = writeCaptions(overlays, duration)
      if (!text) throw new Error('Add timed text before exporting subtitles.')
      const bytes = new TextEncoder().encode(text)
      if (await desktop().tools.saveFile('subtitles.srt', bytes.buffer)) setNotice('Subtitles saved.')
    })}><Download size={16} /> Export text as SRT</button>
    {notice && <span className="video-helper" role="status">{notice}</span>}
    {error && <span className="error-notice" role="alert">{error}</span>}
  </section>
}
