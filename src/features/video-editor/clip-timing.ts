import type { VideoEasing, VideoKeyframe, VideoPose, VideoSegment } from '../../shared/types/video-editor'

export const neutralPose: VideoPose = { x: 50, y: 50, scale: 1, rotation: 0 }
export const maxVideoKeyframes = 16

type SpeedSection = { start: number; end: number; offset: number; duration: number; speed: number }

export function clipSpeedSections(clip: VideoSegment): SpeedSection[] {
  const curve = clip.speedCurve
  if (!curve) {
    const speed = clip.speed ?? 1
    return [{ start: clip.start, end: clip.end, offset: 0, duration: (clip.end - clip.start) / speed, speed }]
  }
  // Approximate the curve with short constant-speed sections for pitch-preserving audio.
  const [origin, endTime] = clip.speedRange ?? [clip.start, clip.end]
  const length = endTime - origin
  const count = Math.min(12, Math.max(1, Math.floor(length / 0.16)))
  let offset = 0
  const sections: SpeedSection[] = []
  for (let index = 0; index < count; index++) {
    const phase = (index + 0.5) / count * (curve.length - 1)
    const point = Math.floor(phase)
    const speed = curve[point] + (curve[point + 1] - curve[point]) * (phase - point)
    const start = index === 0 ? clip.start : Math.max(clip.start, origin + length * index / count)
    const end = index === count - 1 ? clip.end : Math.min(clip.end, origin + length * (index + 1) / count)
    if (end - start < 1e-9) continue
    const duration = (end - start) / speed
    sections.push({ start, end, speed, offset, duration })
    offset += duration
  }
  return sections
}

export function sourceTimeAt(clip: VideoSegment, elapsed: number) {
  const sections = clipSpeedSections(clip)
  const section = sections.find((item) => elapsed < item.offset + item.duration) ?? sections.at(-1)!
  return Math.min(section.end, section.start + Math.max(0, elapsed - section.offset) * section.speed)
}

export function clipPlaybackAt(clip: VideoSegment, time: number) {
  const sections = clipSpeedSections(clip)
  const section = sections.find((item) => time < item.end) ?? sections.at(-1)!
  return {
    time: section.offset + (Math.max(section.start, Math.min(time, section.end)) - section.start) / section.speed,
    rate: section.speed,
  }
}

export function easeKeyframe(ratio: number, easing: VideoEasing) {
  switch (easing) {
    case 'ease-in': return ratio ** 2
    case 'ease-out': return 1 - (1 - ratio) ** 2
    case 'ease-in-out': return ratio ** 2 * (3 - 2 * ratio)
    case 'hold': return 0
    default: return ratio
  }
}

export function poseAt(keyframes: VideoKeyframe[], time: number): VideoPose {
  const nextIndex = keyframes.findIndex((frame) => frame.time > time)
  if (nextIndex < 0) return keyframes.at(-1) ?? neutralPose
  const next = keyframes[nextIndex]
  if (!nextIndex) return next
  const previous = keyframes[nextIndex - 1]
  const phase = easeKeyframe((time - previous.time) / (next.time - previous.time), previous.easing)
  return {
    x: previous.x + (next.x - previous.x) * phase,
    y: previous.y + (next.y - previous.y) * phase,
    scale: previous.scale + (next.scale - previous.scale) * phase,
    rotation: previous.rotation + (next.rotation - previous.rotation) * phase,
  }
}
