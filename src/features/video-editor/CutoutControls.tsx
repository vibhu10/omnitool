import { Scan } from 'lucide-react'
import { useState } from 'react'
import { maxPersonCutoutSeconds } from '../../shared/types/video-editor'
import type { VideoSegment, VideoSource } from '../../shared/types/video-editor'

export function CutoutControls({ clip, source, produced, onCreate, onOverlay }: {
  clip: VideoSegment
  source: VideoSource
  produced: VideoSource | undefined
  onCreate(start: number, end: number, background: string): void
  onOverlay(source: VideoSource): void
}) {
  const [start, setStart] = useState(clip.start)
  const [end, setEnd] = useState(Math.min(clip.end, clip.start + maxPersonCutoutSeconds))
  const [transparent, setTransparent] = useState(true)
  const [color, setColor] = useState('#1E293B')
  return <section className="video-assist-controls" aria-label="Person cutout">
    <h3>Person cutout</h3>
    <p className="video-helper">Separate people from their background on this device. Save the result as a new video.</p>
    <p className="video-cutout-source" title={source.name}>{source.name}</p>
    <div className="video-field-pair">
      <label>Source start (s)<input type="number" min={0} max={source.duration} step={0.01} value={Number(start.toFixed(3))}
        onChange={(event) => { if (event.target.value !== '') setStart(Number(event.target.value)) }} /></label>
      <label>Source end (s)<input type="number" min={0} max={source.duration} step={0.01} value={Number(end.toFixed(3))}
        onChange={(event) => { if (event.target.value !== '') setEnd(Number(event.target.value)) }} /></label>
    </div>
    <span className="video-helper">Up to {maxPersonCutoutSeconds} seconds per cutout.</span>
    <label>Background<select value={transparent ? 'transparent' : 'solid'} onChange={(event) => setTransparent(event.target.value === 'transparent')}>
      <option value="transparent">Transparent</option><option value="solid">Solid color</option>
    </select></label>
    {!transparent && <label>Background color<input type="color" value={color} onChange={(event) => setColor(event.target.value)} /></label>}
    <button type="button" className="utility-button primary" disabled={start < 0 || end > source.duration || end - start < 0.15 || end - start > maxPersonCutoutSeconds}
      onClick={() => onCreate(start, end, transparent ? 'transparent' : color)}><Scan size={16} /> Remove background</button>
    {produced && <div className="video-cutout-result">
      <strong>{produced.name}</strong>
      <button type="button" className="utility-button" onClick={() => onOverlay(produced)}>Add cutout as overlay</button>
    </div>}
  </section>
}
