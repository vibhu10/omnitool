import type { MotionPoint } from '../../../src/shared/types/video-editor'

const patchSize = 15
const radius = Math.floor(patchSize / 2)

function sample(frame: Uint8Array, stride: number, x: number, y: number) {
  const values = new Float32Array(patchSize ** 2)
  let sum = 0
  let index = 0
  for (let row = y - radius; row <= y + radius; row++) {
    for (let col = x - radius; col <= x + radius; col++) {
      const value = frame[row * stride + col]
      values[index++] = value
      sum += value
    }
  }
  const mean = sum / values.length
  let variance = 0
  for (let index = 0; index < values.length; index++) {
    values[index] -= mean
    variance += values[index] ** 2
  }
  return { values, variance }
}

function correlation(left: ReturnType<typeof sample>, right: ReturnType<typeof sample>) {
  if (right.variance < 1) return -1
  let product = 0
  for (let index = 0; index < left.values.length; index++) product += left.values[index] * right.values[index]
  return product / Math.sqrt(left.variance * right.variance)
}

export function createMotionTracker(width: number, height: number, anchor: { x: number; y: number }) {
  const clampX = (value: number) => Math.max(radius, Math.min(width - radius - 1, value))
  const clampY = (value: number) => Math.max(radius, Math.min(height - radius - 1, value))
  let x = clampX(Math.round(anchor.x * (width - 1) / 100))
  let y = clampY(Math.round(anchor.y * (height - 1) / 100))
  const origin = { x, y }
  const reach = Math.round(Math.min(width, height) * 0.13)
  let template: ReturnType<typeof sample> | undefined
  let previous: ReturnType<typeof sample>
  return (data: Uint8Array, time: number): MotionPoint | null => {
    if (!template) {
      template = sample(data, width, x, y)
      if (template.variance / template.values.length < 35) throw new Error('Choose a textured edge or detail for tracking.')
      previous = template
      return { ...anchor, time }
    }
    let best = { x, y, score: -1, appearance: previous }
    const consider = (col: number, row: number) => {
      const appearance = sample(data, width, col, row)
      const match = correlation(template!, appearance) * 0.45 + correlation(previous, appearance) * 0.55
      const score = match - Math.hypot(col - x, row - y) / reach * 0.07
      if (score > best.score) best = { x: col, y: row, score, appearance }
    }
    for (let row = clampY(y - reach); row <= clampY(y + reach); row += 2) {
      for (let col = clampX(x - reach); col <= clampX(x + reach); col += 2) consider(col, row)
    }
    const localX = best.x
    const localY = best.y
    for (let row = clampY(localY - 1); row <= clampY(localY + 1); row++) {
      for (let col = clampX(localX - 1); col <= clampX(localX + 1); col++) consider(col, row)
    }
    if (best.score < 0.58) return null
    x = best.x
    y = best.y
    previous = best.appearance
    return {
      time,
      x: Math.max(0, Math.min(100, anchor.x + (x - origin.x) * 100 / (width - 1))),
      y: Math.max(0, Math.min(100, anchor.y + (y - origin.y) * 100 / (height - 1))),
    }
  }
}
