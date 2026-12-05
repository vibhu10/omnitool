import type { VideoLayerAnimation } from '../../shared/types/video-editor'

type Layer = { start: number; end: number; animation?: VideoLayerAnimation }
type LayerPhase = { start: number; end: number; x: number; y: number; entering: boolean }

export function layerPhases(layer: Layer): LayerPhase[] {
  const animation = layer.animation
  if (!animation) return []
  const { start, end } = layer
  const duration = Math.min((end - start) / (animation.enter && animation.exit ? 2 : 1), animation.duration)
  if (duration <= 0) return []
  const motion = { fade: [0, 0], 'slide-up': [0, 0.16], 'slide-down': [0, -0.16], 'slide-left': [0.16, 0], 'slide-right': [-0.16, 0] }
  const phases: LayerPhase[] = []
  if (animation.enter) {
    const [x, y] = motion[animation.enter]
    phases.push({ start, end: start + duration, x, y, entering: true })
  }
  if (animation.exit) {
    const [x, y] = motion[animation.exit]
    phases.push({ start: end - duration, end, x: -x, y: -y, entering: false })
  }
  return phases
}

export function layerAnimationAt(layer: Layer, time: number) {
  let x = 0
  let y = 0
  let opacity = 1
  for (const phase of layerPhases(layer)) {
    const distance = phase.entering ? phase.end - time : time - phase.start
    const progress = Math.max(0, Math.min(1, distance / (phase.end - phase.start)))
    x += phase.x * progress
    y += phase.y * progress
    opacity *= 1 - progress
  }
  return { x, y, opacity }
}
