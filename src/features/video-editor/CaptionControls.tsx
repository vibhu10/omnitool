import { useRef, useState } from 'react'
import { Captions, Download } from 'lucide-react'
import type { VideoTextOverlay } from '../../shared/types/video-editor'
import { desktop, messageOf } from '../../shared/services/desktop'
import { readCaptions, writeCaptions } from './captions'

export function CaptionControls({ duration, overlays, onImport, fontSize }: {
  duration: number
  overlays: VideoTextOverlay[]
  onImport(clips: VideoTextOverlay[]): void
  fontSize: number
}) {
  const picker = useRef<HTMLInputElement>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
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
    <p className="video-helper">Import SRT or WebVTT as editable text layers. The timeline supports up to 30 text layers.</p>
    <input ref={picker} type="file" accept=".srt,.vtt" aria-label="Choose subtitle file" hidden onChange={(event) => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (!file) return
      void operate(async () => {
        if (file.size > 1024 * 1024 || !/\.(srt|vtt)$/i.test(file.name)) throw new Error('Choose an SRT or WebVTT file under 1 MB.')
        const { captions, omitted } = readCaptions(await file.text(), duration, Math.max(0, 30 - overlays.length))
        if (!captions.length) throw new Error('No subtitle cues fit the available timeline.')
        onImport(captions.map((caption) => ({
          ...caption, id: crypto.randomUUID(), x: 50, y: 87, fontSize, background: true, color: '#FFFFFF',
        })))
        setNotice(`Imported ${captions.length} subtitle cues.${omitted ? ' Skipped ' + omitted + ' cues outside the timeline, invalid, or over the limit.' : ''}`)
      })
    }} />
    <button type="button" className="utility-button" disabled={busy || overlays.length >= 30} onClick={() => picker.current?.click()}><Captions size={16} /> Import subtitles</button>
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
