import type { MotionPoint } from './types/video-editor'

export function trackingOffset(points: MotionPoint[] | undefined, time: number) {
  if (!points?.length) return { x: 0, y: 0 }
  const origin = points[0]
  const index = points.findIndex((point) => point.time > time)
  if (index === 0) return { x: 0, y: 0 }
  if (index === -1) {
    const last = points[points.length - 1]
    return { x: last.x - origin.x, y: last.y - origin.y }
  }
  const start = points[index - 1]
  const end = points[index]
  const phase = (time - start.time) / (end.time - start.time)
  return { x: start.x - origin.x + (end.x - start.x) * phase, y: start.y - origin.y + (end.y - start.y) * phase }
}
