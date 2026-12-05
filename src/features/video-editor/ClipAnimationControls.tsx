import { Diamond, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { videoEasingOptions } from '../../shared/types/video-editor'
import type { VideoKeyframe, VideoSegment } from '../../shared/types/video-editor'
import { maxVideoKeyframes, neutralPose, poseAt } from './clip-timing'
import { timecode } from './timeline'

const easingLabels = { linear: 'Linear', 'ease-in': 'Ease in', 'ease-out': 'Ease out', 'ease-in-out': 'Ease in and out', hold: 'Hold' }

const fields = [
  { field: 'x', label: 'Horizontal position', min: 0, max: 100, step: 1 },
  { field: 'y', label: 'Vertical position', min: 0, max: 100, step: 1 },
  { field: 'scale', label: 'Zoom (×)', min: 1, max: 4, step: 0.01 },
  { field: 'rotation', label: 'Rotation (°)', min: -360, max: 360, step: 1 },
] as const

export function ClipAnimationControls({ clip, time, onSeek, onChange }: {
  clip: VideoSegment
  time: number
  onSeek(time: number): void
  onChange(patch: Partial<VideoSegment>): void
}) {
  const [selectedTime, setSelectedTime] = useState<number>()
  const frames = clip.keyframes ?? []
  const selected = frames.find((frame) => frame.time === selectedTime)
  const existing = frames.find((frame) => Math.abs(frame.time - time) < 0.001)
  const select = (time: number) => { setSelectedTime(time); onSeek(time) }
  const add = () => {
    if (existing) { select(existing.time); return }
    const frame: VideoKeyframe = { ...poseAt(frames, time), time, easing: 'ease-in-out' }
    onChange({ keyframes: [...frames, frame].sort((a, b) => a.time - b.time), motion: undefined })
    select(time)
  }
  const patch = (change: Partial<VideoKeyframe>) => {
    onChange({ keyframes: frames.map((frame) => frame === selected ? { ...frame, ...change } : frame) })
    if (selected) onSeek(selected.time)
  }

  const applyPreset = (name: string) => {
    if (!name) return
    const middle = clip.start + (clip.end - clip.start) * 0.55
    const first = { ...neutralPose, time: clip.start, easing: 'ease-in-out' } as const
    const end = { ...first, time: clip.end }
    const center = { ...first, time: middle }
    const animation = name === 'pop' ? [first, { ...center, scale: 1.25 }, end]
      : name === 'drop' ? [{ ...first, y: 6, rotation: -10 }, { ...center, y: 55 }, end]
        : [{ ...first, x: 90, scale: 1.1 }, { ...end, x: 50, scale: 1.14 }]
    onChange({ keyframes: animation, motion: undefined })
    select(animation[0].time)
  }

  return <section className="video-soundtracks video-animation" aria-label="Clip keyframes">
    <h3><Diamond size={15} /> Keyframe animation</h3>
    <p className="video-helper">Move the playhead to set a pose. Easing controls how this pose moves to the next one.</p>
    <label>Editable animation preset
      <select aria-label="Editable animation preset" value="" onChange={(event) => applyPreset(event.target.value)}>
        <option value="">Choose a starting animation</option>
        <option value="pop">Zoom pulse</option><option value="drop">Drop and settle</option><option value="slide">Glide in</option>
      </select>
    </label>
    <button type="button" className="utility-button" disabled={frames.length >= maxVideoKeyframes && !existing} onClick={add}>
      <Plus size={15} /> {existing ? 'Select keyframe' : 'Add keyframe'} at {timecode(time - clip.start)}
    </button>
    {!!frames.length && <div className="video-keyframe-list" aria-label="Keyframe times">
      {frames.map((frame) => <button key={frame.time} type="button" className="utility-button" aria-pressed={frame === selected}
        disabled={frame.time < clip.start || frame.time > clip.end} onClick={() => select(frame.time)}><Diamond size={11} />{timecode(frame.time - clip.start)}</button>)}
    </div>}
    {selected && <>
      <div className="video-field-pair">
        {fields.map(({ field, label, min, max, step }) => <label key={field}>{label}
          <input type="number" min={min} max={max} step={step} value={Number(selected[field].toFixed(3))} onChange={(event) => {
            if (event.target.value !== '') patch({ [field]: Math.max(min, Math.min(max, Number(event.target.value))) })
          }} />
        </label>)}
      </div>
      <label>Easing to next keyframe
        <select value={selected.easing} onChange={(event) => patch({ easing: event.target.value as VideoKeyframe['easing'] })}>
          {videoEasingOptions.map((easing) => <option key={easing} value={easing}>{easingLabels[easing]}</option>)}
        </select>
      </label>
      <button type="button" className="utility-button danger" onClick={() => {
        const keyframes = frames.filter((frame) => frame !== selected)
        onChange({ keyframes: keyframes.length ? keyframes : undefined })
        setSelectedTime(undefined)
      }}><Trash2 size={15} /> Delete selected keyframe</button>
    </>}
    {!!frames.length && <button type="button" className="utility-button" onClick={() => {
      onChange({ keyframes: undefined })
      setSelectedTime(undefined)
    }}>Clear keyframes</button>}
  </section>
}
