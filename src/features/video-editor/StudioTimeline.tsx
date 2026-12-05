import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { AudioLines, Blend, Diamond, Film, Image, Layers, Minus, Plus, Type, Volume2, VolumeX } from 'lucide-react'
import type { VideoSegment, VideoSource } from '../../shared/types/video-editor'
import { segmentDuration, timecode } from './timeline'
import { clipPlaybackAt } from './clip-timing'
import './studio-timeline.css'

type Clip = { segment: VideoSegment; source: VideoSource }
type Overlay = { id: string; kind: 'text' | 'image' | 'video'; label: string; start: number; end: number }
const overlayIcons = { text: Type, image: Image, video: Film }
type Soundtrack = { id: string; name: string; start: number; end: number; offset: number; volume: number }
type Range = { start: number; end: number }
type Trim = { index: number; edge: 'start' | 'end'; x: number; range: Range; secondsPerPixel: number }

export type StudioTimelineProps = {
  clips: readonly Clip[]
  offsets?: readonly number[]
  duration?: number
  overlays?: readonly Overlay[]
  soundtracks?: readonly Soundtrack[]
  selectedIndex: number
  previewIndex?: number
  selectedOverlayId?: string
  selectedSoundtrackId?: string
  playhead: number
  frameRate?: number
  disabled?: boolean
  onSeek: (time: number) => void
  onSelectClip: (index: number) => void
  onMoveClip: (index: number, destination: number) => void
  onTrimClip: (index: number, range: Range) => void
  onSelectAudio: (index: number) => void
  onMuteClip: (index: number) => void
  onSelectOverlay: (id: string, kind: Overlay['kind']) => void
  onSelectSoundtrack?: (id: string) => void
  onMoveSoundtrack?: (id: string, offset: number) => void
}

const labelWidth = 82
const zoomFactors = [1, 2, 4, 8, 16]

function clamp(value: number, lower: number, upper: number) {
  return Math.max(lower, Math.min(upper, value))
}

function rulerTicks(duration: number, width: number) {
  const target = duration / Math.max(1, Math.floor(width / 76))
  const unit = 10 ** Math.floor(Math.log10(Math.max(target, 0.01)))
  const factor = [1, 2, 5, 10].find((value) => value * unit >= target) ?? 10
  const step = factor * unit
  const ticks = Array.from({ length: Math.floor(duration / step) + 1 }, (_, index) => index * step)
  return [...ticks.filter((tick) => (1 - tick / duration) * width >= 110), duration]
}

function placeOverlays(overlays: readonly Overlay[], duration: number) {
  const layerEnds: number[] = []
  const items = [...overlays].sort((a, b) => a.start - b.start).flatMap((item) => {
    const start = clamp(item.start, 0, duration)
    const end = clamp(item.end, start, duration)
    if (end <= start) return []
    const row = layerEnds.findIndex((layerEnd) => layerEnd <= start)
    const layer = row === -1 ? layerEnds.length : row
    layerEnds[layer] = end
    return [{ ...item, start, end, layer }]
  })
  return { items, rows: layerEnds.length }
}

export function StudioTimeline({
  clips, offsets, duration, overlays = [], soundtracks = [], selectedIndex, previewIndex,
  selectedOverlayId, selectedSoundtrackId, playhead, frameRate = 30, disabled = false,
  onSeek, onSelectClip, onMoveClip, onTrimClip, onSelectAudio, onMuteClip, onSelectOverlay,
  onSelectSoundtrack, onMoveSoundtrack,
}: StudioTimelineProps) {
  const scroll = useRef<HTMLDivElement>(null)
  const dragIndex = useRef<number>()
  const trim = useRef<Trim>()
  const soundtrackDrag = useRef<{ id: string; x: number; offset: number }>()
  const [trimDraft, setTrimDraft] = useState<Range>()
  const [viewport, setViewport] = useState(640)
  const [zoom, setZoom] = useState(0)

  let calculatedDuration = 0
  const positions = clips.map(({ segment }, index) => {
    const start = offsets?.[index] ?? calculatedDuration
    const end = start + segmentDuration(segment)
    calculatedDuration = Math.max(calculatedDuration, end)
    return { start, end }
  })
  const total = Math.max(0.01, duration ?? calculatedDuration)
  const scaleWidth = Math.min(24_000, Math.max(320, viewport - labelWidth) * zoomFactors[zoom])
  const currentTime = clamp(playhead, 0, total)
  const marker = currentTime / total * scaleWidth
  const layerLayout = placeOverlays(overlays, total)
  const showSoundtracks = !!soundtracks.length
  const soundtrackHeight = Math.max(39, soundtracks.length * 30 + 9)

  useEffect(() => {
    const node = scroll.current
    if (!node) return
    const observer = new ResizeObserver(() => setViewport(node.clientWidth))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const node = scroll.current
    if (!node || zoom === 0) return
    const available = Math.max(1, viewport - labelWidth)
    if (marker < node.scrollLeft || marker >= node.scrollLeft + available) node.scrollLeft = Math.max(0, marker - available / 2)
  }, [marker, viewport, zoom])

  const span = (start: number, end: number) => ({
    left: (start / total * 100) + '%',
    width: ((end - start) / total * 100) + '%',
  })

  const seekAt = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    onSeek(clamp((event.clientX - bounds.left) / bounds.width, 0, 1) * total)
  }

  const seekWithKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    const step = event.shiftKey ? 1 : 1 / frameRate
    let next: number | undefined
    if (event.key === 'ArrowLeft') next = currentTime - step
    if (event.key === 'ArrowRight') next = currentTime + step
    if (event.key === 'Home') next = 0
    if (event.key === 'End') next = total
    if (next === undefined) return
    event.stopPropagation()
    event.preventDefault()
    onSeek(clamp(next, 0, total))
  }

  const trimmedRange = (index: number, edge: Trim['edge'], range: Range, delta: number): Range => {
    const source = clips[index].source
    const shortest = Math.min(0.05, source.duration)
    const next = Math.round((range[edge] + delta) * 1000) / 1000
    return edge === 'start'
      ? { start: clamp(next, 0, Math.max(0, range.end - shortest)), end: range.end }
      : { start: range.start, end: clamp(next, range.start + shortest, source.duration) }
  }

  const trimHandle = (index: number, edge: Trim['edge'], audio = false) => {
    const { segment, source } = clips[index]
    const range = { start: segment.start, end: segment.end }
    const shortest = Math.min(0.05, source.duration)
    const commit = (before: Range, next: Range) => {
      if (next.start !== before.start || next.end !== before.end) onTrimClip(index, next)
    }
    const label = 'Trim ' + (audio ? 'audio ' : '') + edge + ' for clip ' + (index + 1)
    return <span
      className={'studio-trim-handle is-' + edge} role="slider"
      tabIndex={disabled ? -1 : 0} title={label}
      aria-label={label} aria-disabled={disabled}
      aria-valuemin={edge === 'start' ? 0 : range.start + shortest}
      aria-valuemax={edge === 'start' ? range.end - shortest : source.duration}
      aria-valuenow={range[edge]} aria-valuetext={timecode(range[edge])}
      onPointerDown={(event) => {
        if (disabled || event.button !== 0) return
        event.preventDefault()
        event.currentTarget.focus()
        event.currentTarget.setPointerCapture(event.pointerId)
        trim.current = { index, edge, range, x: event.clientX, secondsPerPixel: total / scaleWidth * clipPlaybackAt(segment, range[edge]).rate }
      }}
      onPointerMove={(event) => {
        const active = trim.current
        if (!active || !event.currentTarget.hasPointerCapture(event.pointerId)) return
        setTrimDraft(trimmedRange(active.index, active.edge, active.range, (event.clientX - active.x) * active.secondsPerPixel))
      }}
      onPointerUp={(event) => {
        const active = trim.current
        if (active && event.clientX !== active.x)
          commit(active.range, trimmedRange(active.index, active.edge, active.range, (event.clientX - active.x) * active.secondsPerPixel))
        trim.current = undefined
        setTrimDraft(undefined)
      }}
      onLostPointerCapture={() => { trim.current = undefined; setTrimDraft(undefined) }}
      onKeyDown={(event) => {
        if (disabled || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
        event.preventDefault()
        event.stopPropagation()
        const delta = (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 1 : 1 / frameRate)
        commit(range, trimmedRange(index, edge, range, delta))
      }}
    />
  }

  return <div className="studio-timeline">
    <div className="studio-timeline-tools">
      <span className="studio-timeline-position">{timecode(currentTime)} / {timecode(total)}</span>
      {trimDraft && <span className="studio-timeline-trim" role="status">{timecode(trimDraft.start)} – {timecode(trimDraft.end)}</span>}
      <div className="studio-timeline-zoom" aria-label="Timeline zoom">
        <button type="button" className="icon-button" aria-label="Zoom out timeline" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}><Minus size={15} /></button>
        <button type="button" className="utility-button" onClick={() => { setZoom(0); if (scroll.current) scroll.current.scrollLeft = 0 }}>{zoom === 0 ? 'Fit' : zoomFactors[zoom] + '×'}</button>
        <button type="button" className="icon-button" aria-label="Zoom in timeline" disabled={zoom === zoomFactors.length - 1} onClick={() => setZoom(zoom + 1)}><Plus size={15} /></button>
      </div>
    </div>
    <div className="studio-timeline-scroll" ref={scroll}>
      <div className="studio-track-grid" style={{ gridTemplateColumns: labelWidth + 'px ' + scaleWidth + 'px' }}>
        <span className="studio-lane-label">Time</span>
        <div
          className="studio-time-ruler" role="slider" tabIndex={disabled ? -1 : 0}
          aria-label="Timeline position" aria-disabled={disabled} aria-valuemin={0} aria-valuemax={total}
          aria-valuenow={currentTime} aria-valuetext={timecode(currentTime)}
          onKeyDown={seekWithKeys}
          onPointerDown={(event) => {
            if (disabled || event.button !== 0) return
            event.currentTarget.focus()
            event.currentTarget.setPointerCapture(event.pointerId)
            seekAt(event)
          }}
          onPointerMove={(event) => { if (!disabled && event.currentTarget.hasPointerCapture(event.pointerId)) seekAt(event) }}
        >
          {rulerTicks(total, scaleWidth).map((tick) => (
            <span key={tick} className={'studio-time-tick' + (tick === total ? ' is-end' : '')}
              style={{ left: tick / total * 100 + '%' }}>{timecode(tick)}</span>
          ))}
        </div>
        <span className="studio-lane-label">Video</span>
        <div className="video-timeline studio-track-lane studio-video-lane" aria-label="Kept video clips">
          {clips.map(({ segment, source }, index) => <div
            key={segment.id ?? index}
            className={'studio-track-clip' + (selectedIndex === index ? ' is-selected' : '') + (previewIndex === index ? ' is-previewing' : '')}
            style={span(positions[index].start, positions[index].end)}
          >
            <button
              type="button" disabled={disabled} aria-pressed={selectedIndex === index} draggable={!disabled}
              style={{ marginLeft: Math.max(0, ((positions[index - 1]?.end ?? 0) - positions[index].start) / total * scaleWidth) }}
              aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
              title={'Clip ' + (index + 1) + ' · ' + source.name} onClick={() => onSelectClip(index)}
              onDragStart={(event) => { dragIndex.current = index; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', String(index)) }}
              onDragEnd={() => { dragIndex.current = undefined }}
              onDragOver={(event) => { if (dragIndex.current !== undefined) event.preventDefault() }}
              onDrop={(event) => {
                event.preventDefault()
                if (!disabled && dragIndex.current !== undefined) onMoveClip(dragIndex.current, index)
                dragIndex.current = undefined
              }}
              onKeyDown={(event) => {
                if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
                event.preventDefault()
                event.stopPropagation()
                onMoveClip(index, index + (event.key === 'ArrowLeft' ? -1 : 1))
              }}
            ><Film size={14} aria-hidden="true" /><strong>{index + 1}. {source.name}</strong><small>{timecode(segmentDuration(segment))}</small></button>
            {segment.keyframes?.filter(({ time }) => time >= segment.start && time <= segment.end).map(({ time }) => (
              <Diamond key={time} size={11} className="studio-keyframe-marker" aria-hidden="true"
                style={{ left: (clipPlaybackAt(segment, time).time / segmentDuration(segment) * 100) + '%' }} />
            ))}
            {trimHandle(index, 'start')}
            {trimHandle(index, 'end')}
          </div>)}
          {clips.map(({ segment }, index) => {
            const start = positions[index + 1]?.start
            const end = positions[index].end
            if (!segment.transition || start === undefined || start >= end) return null
            return <span key={segment.id ?? index} className="studio-transition" style={span(start, end)}
              role="img" aria-label={'Transition between clips ' + (index + 1) + ' and ' + (index + 2)}><Blend size={13} /></span>
          })}
        </div>
        <span className="studio-lane-label" title="Linked clip audio">Clip audio</span>
        <div className="studio-track-lane studio-audio-lane" aria-label="Linked clip audio">
          {clips.map(({ segment, source }, index) => {
            if (!source.hasAudio) return null
            const muted = segment.volume === 0
            return <div key={segment.id ?? index} className={'studio-track-audio' + (muted ? ' is-muted' : '')}
              style={span(positions[index].start, positions[index].end)}>
              <button type="button" aria-label={'Select audio for clip ' + (index + 1)} disabled={disabled} onClick={() => onSelectAudio(index)}>
                <AudioLines size={14} aria-hidden="true" /><span>{muted ? 'Muted' : Math.round((segment.volume ?? 1) * 100) + '%'}</span>
              </button>
              <button type="button" className="studio-track-mute" disabled={disabled} aria-pressed={muted}
                aria-label={(muted ? 'Unmute' : 'Mute') + ' clip ' + (index + 1)} onClick={() => onMuteClip(index)}>
                {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
              {trimHandle(index, 'start', true)}{trimHandle(index, 'end', true)}
            </div>
          })}
        </div>
        {showSoundtracks && <>
          <span className="studio-lane-label">Soundtracks</span>
          <div className="studio-track-lane studio-soundtrack-lane" aria-label="Soundtracks" style={{ minHeight: soundtrackHeight }}
            onDragOver={(event) => {
              if (disabled || !soundtrackDrag.current) return
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
            }}
            onDrop={(event) => {
              const active = soundtrackDrag.current
              soundtrackDrag.current = undefined
              if (!active || disabled) return
              event.preventDefault()
              const offset = clamp(active.offset + (event.clientX - active.x) / scaleWidth * total, 0, Math.max(0, total - 0.05))
              onMoveSoundtrack?.(active.id, offset)
            }}
          >
            {soundtracks.map((item, index) => {
              const start = clamp(item.offset, 0, total)
              const end = clamp(item.offset + item.end - item.start, start, total)
              if (end <= start) return null
              return <button
                key={item.id} type="button" className="studio-track-overlay is-soundtrack"
                aria-pressed={selectedSoundtrackId === item.id} disabled={disabled} draggable={!!onMoveSoundtrack && !disabled}
                aria-label={'Select soundtrack ' + item.name}
                style={{ ...span(start, end), top: 4 + index * 30 }}
                onClick={() => onSelectSoundtrack?.(item.id)}
                onDragStart={(event) => {
                  soundtrackDrag.current = { id: item.id, x: event.clientX, offset: item.offset }
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('text/plain', item.name)
                }}
                onDragEnd={() => { soundtrackDrag.current = undefined }}
              ><AudioLines size={13} aria-hidden="true" /><span>{item.name}</span><small>{Math.round(item.volume * 100)}%</small></button>
            })}
          </div>
        </>}
        <span className="studio-lane-label">Overlays</span>
        <div className="studio-track-lane studio-overlay-lane" aria-label="Timeline overlays" style={{ minHeight: Math.max(36, layerLayout.rows * 28 + 8) }}>
          {layerLayout.items.map((item) => {
            const Icon = overlayIcons[item.kind]
            return <button
            key={item.kind + item.id} type="button" className={'studio-track-overlay is-' + item.kind}
            disabled={disabled} aria-pressed={selectedOverlayId === item.id} onClick={() => onSelectOverlay(item.id, item.kind)}
            title={item.label} style={{ ...span(item.start, item.end), top: 4 + item.layer * 28 }}
          ><Icon size={13} aria-hidden="true" /><span>{item.label}</span></button>
          })}
          {!layerLayout.items.length && <div className="studio-track-empty"><Layers size={13} aria-hidden="true" />Text and images appear here</div>}
        </div>
        <span className="studio-playhead" aria-hidden="true" style={{ left: labelWidth + Math.min(scaleWidth - 2, marker) }} />
      </div>
    </div>
    <p className="studio-timeline-help">Drag clip edges to trim linked video and audio. Use arrow keys on the ruler to step frames.</p>
  </div>
}
