import type { VideoCaption, VideoTextOverlay } from '../../shared/types/video-editor'

export function captionLayers(captions: VideoCaption[], fontSize: number): VideoTextOverlay[] {
  return captions.map((caption) => ({ ...caption, id: crypto.randomUUID(), x: 50, y: 87, fontSize, background: true, color: '#FFFFFF' }))
}

function seconds(value: string) {
  const match = /^(?:(\d{1,3}):)?([0-5]\d):([0-5]\d)[,.](\d{3})$/.exec(value)
  if (!match) return NaN
  return Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000
}

export function readCaptions(content: string, duration: number, capacity: number) {
  const captions: VideoCaption[] = []
  let omitted = 0
  const blocks = content.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split(/\n[\t ]*\n/)
  for (const block of blocks) {
    if (!block.trim() || /^(WEBVTT|NOTE|STYLE|REGION)(?=\s|$)/.test(block)) continue
    const lines = block.trim().split('\n')
    const timestamp = lines[0].includes('-->') ? 0 : 1
    const match = /^\s*(\S+)\s+-->\s+(\S+)(?:\s|$)/.exec(lines[timestamp] ?? '')
    const start = match ? seconds(match[1]) : NaN
    const end = match ? Math.min(duration, seconds(match[2])) : NaN
    const text = lines.slice(timestamp + 1).join('\n')
      .replace(/<\/?(?:b|i|u|c|v|ruby|rt|lang|font)(?:[.\s][^>\n]*)?>/gi, '')
      .replace(/&(?:amp|lt|gt|nbsp);/g, (entity) => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': ' ' })[entity] ?? entity)
      .trim()
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || !text || text.length > 1000 || captions.length >= capacity) {
      omitted++
      continue
    }
    captions.push({ text, start, end })
  }
  return { captions: captions.sort((left, right) => left.start - right.start), omitted }
}

function srtTime(seconds: number) {
  const ms = Math.round(seconds * 1000)
  const pad = (value: number, width = 2) => String(Math.floor(value)).padStart(width, '0')
  return `${pad(ms / 3_600_000)}:${pad(ms / 60_000 % 60)}:${pad(ms / 1000 % 60)},${pad(ms % 1000, 3)}`
}

export function writeCaptions(captions: readonly VideoCaption[], duration: number) {
  return [...captions].sort((left, right) => left.start - right.start)
    .filter((caption) => caption.text.trim() && caption.start >= 0 &&
      Math.round(Math.min(duration, caption.end) * 1000) > Math.round(caption.start * 1000))
    .map((caption, index) =>
      `${index + 1}\n${srtTime(caption.start)} --> ${srtTime(Math.min(caption.end, duration))}\n${caption.text.trim().replace(/\r\n?/g, '\n').replace(/\n[\t \n]*\n/g, '\n')}\n`,
    ).join('\n')
}
