import { useEffect, useRef } from 'react'
import { Music2, Plus, Trash2, Volume2, VolumeX } from 'lucide-react'
import type { VideoSoundtrack, VideoSource } from '../../shared/types/video-editor'
import { IconButton } from '../../shared/components/ToolUi'
import { timecode } from './timeline'

type SoundtrackControlsProps = {
  tracks: VideoSoundtrack[]
  sources: ReadonlyMap<string, VideoSource>
  selectedId?: string
  duration: number
  disabled: boolean
  onImport(): void
  onSelect(id: string): void
  onChange(id: string, patch: Partial<VideoSoundtrack>): void
  onRemove(id: string): void
}

type RangeProps = { label: string; value: number; min: number; max: number; change(value: number): void }

function TimeField({ label, value, min, max, change }: RangeProps) {
  return <label>{label}<input type="number" aria-label={label} min={min} max={max} value={Math.round(value * 100) / 100}
    step={0.01} onChange={(event) => {
      const next = event.target.valueAsNumber
      if (Number.isFinite(next)) change(Math.max(min, Math.min(max, next)))
    }} /></label>
}

export function SoundtrackControls({ tracks, sources, selectedId, duration, disabled,
  onImport, onSelect, onChange, onRemove }: SoundtrackControlsProps) {
  const selected = tracks.find((track) => track.id === selectedId) ?? tracks[0]
  const media = selected ? sources.get(selected.sourceId) : undefined
  return <section className="video-soundtracks" aria-label="Music and voiceover">
    <div className="video-soundtracks-head"><Music2 size={18} /><h4>Music &amp; voiceover</h4></div>
    <button className="utility-button" type="button" disabled={disabled || tracks.length >= 8} onClick={onImport}>
      <Plus size={16} /> Add audio
    </button>
    {tracks.length > 0 && <label>Audio clip
      <select aria-label="Selected audio clip" value={selected?.id ?? ''} onChange={(event) => onSelect(event.target.value)}>
        {tracks.map((track, index) => <option key={track.id} value={track.id}>{index + 1}. {sources.get(track.sourceId)?.name ?? 'Audio clip'}</option>)}
      </select>
    </label>}
    {selected && media && <>
      <div className="video-field-pair">
        <TimeField label="Audio timeline position" value={selected.offset} min={0} max={Math.max(0, duration - 0.05)}
          change={(offset) => onChange(selected.id, { offset })} />
        <TimeField label="Audio source in" value={selected.start} min={0} max={Math.max(0, selected.end - 0.05)}
          change={(start) => onChange(selected.id, { start })} />
        <TimeField label="Audio source out" value={selected.end} min={selected.start + 0.05} max={media.duration}
          change={(end) => onChange(selected.id, { end })} />
        <TimeField label="Audio fade in" value={selected.fadeIn ?? 0} min={0} max={10}
          change={(fadeIn) => onChange(selected.id, { fadeIn })} />
        <TimeField label="Audio fade out" value={selected.fadeOut ?? 0} min={0} max={10}
          change={(fadeOut) => onChange(selected.id, { fadeOut })} />
      </div>
      <label>Audio level <output>{Math.round(selected.volume * 100)}%</output>
        <input type="range" aria-label="Audio track volume" min={0} max={2} step={0.01} value={selected.volume}
          onChange={(event) => onChange(selected.id, { volume: Number(event.target.value) })} />
      </label>
      <div className="tool-actions">
        <IconButton icon={selected.volume === 0 ? Volume2 : VolumeX} label={selected.volume === 0 ? 'Unmute soundtrack' : 'Mute soundtrack'}
          onClick={() => onChange(selected.id, { volume: selected.volume > 0 ? 0 : 1 })} />
        <button className="utility-button" type="button" onClick={() => onRemove(selected.id)}><Trash2 size={15} /> Remove audio clip</button>
      </div>
      <p className="video-helper">{timecode(Math.max(0, Math.min(selected.end - selected.start, duration - selected.offset)))} on the timeline</p>
    </>}
  </section>
}

export function SoundtrackPlayer({ track, url, outputTime, duration, playing }: {
  track: VideoSoundtrack; url: string; outputTime: number; duration: number; playing: boolean
}) {
  const audio = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const player = audio.current
    if (!player) return
    const elapsed = outputTime - track.offset
    const length = Math.min(track.end - track.start, duration - track.offset)
    if (elapsed < 0 || elapsed >= length || !playing || track.volume === 0) {
      player.pause()
      return
    }
    const synchronize = () => {
      const time = track.start + elapsed
      if (Math.abs(player.currentTime - time) > 0.18) player.currentTime = time
      const fadeIn = Math.min(track.fadeIn ?? 0, length / 2)
      const fadeOut = Math.min(track.fadeOut ?? 0, length / 2)
      const gain = Math.min(1, fadeIn ? elapsed / fadeIn : 1, fadeOut ? (length - elapsed) / fadeOut : 1)
      player.volume = Math.min(1, Math.max(0, track.volume * gain))
      if (player.paused) void player.play().catch(() => undefined)
    }
    if (player.readyState >= 1) synchronize()
    else player.addEventListener('loadedmetadata', synchronize, { once: true })
    return () => player.removeEventListener('loadedmetadata', synchronize)
  }, [track, outputTime, playing, duration, url])
  return <audio ref={audio} src={url} preload="metadata" hidden />
}
