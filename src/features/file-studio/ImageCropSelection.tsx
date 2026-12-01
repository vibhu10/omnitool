import { useRef, type PointerEvent } from 'react'
import {
  drawCrop, moveCrop, percent, resizeCrop,
  type CropBox, type CropHandle, type Point, type Size,
} from './image-editor-model'

type Gesture = { id: number; kind: 'draw' | 'move' | CropHandle; start: Point; box: CropBox }

export function ImageCropSelection({ source, box, onChange }: {
  source: Size
  box: CropBox
  onChange: (box: CropBox) => void
}) {
  const gesture = useRef<Gesture>()
  const locate = (event: PointerEvent<HTMLDivElement>): Point => {
    const bounds = event.currentTarget.getBoundingClientRect()
    const horizontal = (event.clientX - bounds.left) / bounds.width
    const vertical = (event.clientY - bounds.top) / bounds.height
    return {
      x: Math.max(0, Math.min(source.width, horizontal * source.width)),
      y: Math.max(0, Math.min(source.height, vertical * source.height)),
    }
  }

  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0) return
    const hit = (event.target as HTMLElement).closest<HTMLElement>('[data-crop-action]')
    const kind = event.shiftKey ? 'draw' : (hit?.dataset.cropAction ?? 'draw') as Gesture['kind']
    gesture.current = { id: event.pointerId, kind, start: locate(event), box }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
  }

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const active = gesture.current
    if (!active || active.id !== event.pointerId) return
    const point = locate(event)
    const delta = { x: point.x - active.start.x, y: point.y - active.start.y }
    if (active.kind === 'draw') {
      if (Math.abs(delta.x) < 1 && Math.abs(delta.y) < 1) return
      onChange(drawCrop(active.start, point, source))
    } else if (active.kind === 'move') onChange(moveCrop(active.box, delta, source))
    else onChange(resizeCrop(active.box, active.kind, delta, source))
  }

  return (
    <div
      className="image-crop-selection"
      aria-hidden="true"
      onPointerDown={start}
      onPointerMove={drag}
      onPointerUp={() => { gesture.current = undefined }}
      onPointerCancel={() => {
        if (gesture.current) onChange(gesture.current.box)
        gesture.current = undefined
      }}
      onLostPointerCapture={() => { gesture.current = undefined }}
    >
      <div
        className="image-crop-box" data-crop-action="move"
        style={{
          left: percent(box.x, source.width) + '%',
          top: percent(box.y, source.height) + '%',
          width: percent(box.width, source.width) + '%',
          height: percent(box.height, source.height) + '%',
        }}
      >
        <span className="image-crop-grid" />
        {(['nw', 'ne', 'sw', 'se'] as const).map((handle) => (
          <span key={handle} className={'image-crop-handle image-crop-' + handle} data-crop-action={handle} />
        ))}
      </div>
    </div>
  )
}
