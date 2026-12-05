import fs from 'node:fs/promises'
import path from 'node:path'
import { electron } from '../../shared/runtime'
import { mediaBinaries } from '../../shared/media-binaries'
import { evenDimension } from '../../../src/features/video-editor/timeline'
import { mediaInput, mediaProcess, readFrames, runMediaProcess, type LocalVideoMedia } from './media-process'

const modelSize = 192
const plane = modelSize ** 2

function videoAiPath() {
  return electron.app.isPackaged ? path.join(process.resourcesPath, 'video-ai') : path.resolve('.cache/video-ai/runtime')
}

export async function captionAudio(wav: string, scratch: string, signal: AbortSignal) {
  const runtime = videoAiPath()
  const program = path.join(runtime, 'whisper-cli' + (process.platform === 'win32' ? '.exe' : ''))
  const model = path.join(runtime, 'ggml-base-q5_1.bin')
  try { await Promise.all([fs.access(program), fs.access(model)]) }
  catch { throw new Error('The local speech recognition engine is unavailable in this build.') }
  const result = path.join(scratch, 'captions')
  await runMediaProcess(program, ['--model', model, '--file', wav, '--language', 'auto', '--no-gpu', '--threads', '4',
    '--output-srt', '--output-file', result, '--max-len', '74', '--split-on-word', '--no-prints'], scratch, signal)
  return fs.readFile(result + '.srt', 'utf8')
}

function axisSamples(size: number) {
  const lower = new Uint16Array(size)
  const weight = new Float32Array(size)
  for (let position = 0; position < size; position++) {
    const value = position * (modelSize - 1) / Math.max(1, size - 1)
    lower[position] = Math.min(modelSize - 2, Math.floor(value))
    weight[position] = value - lower[position]
  }
  return { lower, weight }
}

export async function removePersonBackground(media: LocalVideoMedia, start: number, duration: number, background: string,
  output: string, scratch: string, progress: (fraction: number) => void, signal: AbortSignal) {
  const scale = Math.min(1, 1280 / Math.max(media.info.width, media.info.height))
  const width = evenDimension(media.info.width * scale)
  const height = evenDimension(media.info.height * scale)
  const rate = 24
  const transparent = background === 'transparent'
  const model = path.join(videoAiPath(), 'pphumanseg.onnx')
  const { InferenceSession, Tensor } = await import('onnxruntime-node')
  const session = await InferenceSession.create(model, { executionProviders: ['cpu'], intraOpNumThreads: 3, interOpNumThreads: 1 })
  const scope = new AbortController()
  const active = AbortSignal.any([scope.signal, signal])
  const processes: Promise<void>[] = []
  try {
    const ffmpeg = mediaBinaries().ffmpeg
    const source = ['-ss', String(start), ...mediaInput(media)]
    const decoder = mediaProcess(ffmpeg, ['-v', 'error', '-nostdin', ...source, '-an', '-t', String(duration),
      '-vf', `fps=${rate},scale=${width}:${height}:flags=bilinear,setsar=1`, '-c:v', 'rawvideo', '-threads', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'], scratch, active)
    processes.push(decoder.done)
    const encoder = mediaProcess(ffmpeg, ['-v', 'error', '-y', '-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${width}x${height}`,
      '-framerate', String(rate), '-i', 'pipe:0', ...source, '-map', '0:v:0', '-map', '1:a:0?', '-t', String(duration), '-shortest',
      '-c:v', 'libvpx-vp9', '-pix_fmt', transparent ? 'yuva420p' : 'yuv420p', '-deadline', 'good', '-cpu-used', '4', '-auto-alt-ref', '0',
      '-c:a', 'libopus', '-f', 'webm', output], scratch, active, true)
    processes.push(encoder.done)
    encoder.child.stdout.resume()
    const rgb = transparent ? [0, 0, 0] : [1, 3, 5].map((offset) => Number.parseInt(background.slice(offset, offset + 2), 16))
    const { lower: columns, weight: horizontal } = axisSamples(width)
    const { lower: rows, weight: vertical } = axisSamples(height)
    const networkInput = new Float32Array(3 * plane)
    const composite = Buffer.allocUnsafe(width * height * 4)
    const history = new Float32Array(plane)
    let index = 0
    for await (const frame of readFrames(decoder.child.stdout, width * height * 3)) {
      active.throwIfAborted()
      for (let row = 0; row < modelSize; row++) {
        const y = Math.min(height - 1, Math.floor((row + 0.5) * height / modelSize)) * width
        for (let col = 0; col < modelSize; col++) {
          const offset = (y + Math.min(width - 1, Math.floor((col + 0.5) * width / modelSize))) * 3
          const pixel = row * modelSize + col
          for (let channel = 0; channel < 3; channel++) networkInput[channel * plane + pixel] = frame[offset + channel] / 127.5 - 1
        }
      }
      const input = new Tensor('float32', networkInput, [1, 3, modelSize, modelSize])
      const outputs = await session.run({ [session.inputNames[0]]: input })
      const mask = outputs[session.outputNames[0]].data as Float32Array
      if (mask.length !== 2 * plane) throw new Error('The person segmentation model returned an invalid mask.')
      for (let pixel = 0; pixel < plane; pixel++) history[pixel] = index ? 0.82 * mask[pixel + plane] + 0.18 * history[pixel] : mask[pixel + plane]
      for (let y = 0; y < height; y++) {
        const top = rows[y] * modelSize
        const bottom = top + modelSize
        const blend = vertical[y]
        for (let x = 0; x < width; x++) {
          const column = columns[x]
          const left = history[top + column] * (1 - blend) + history[bottom + column] * blend
          const right = history[top + column + 1] * (1 - blend) + history[bottom + column + 1] * blend
          const alpha = Math.max(0, Math.min(1, (left + (right - left) * horizontal[x] - 0.24) / 0.52))
          const pixel = y * width + x
          for (let channel = 0; channel < 3; channel++) {
            const value = frame[pixel * 3 + channel]
            composite[pixel * 4 + channel] = transparent ? value : Math.round(alpha * value + (1 - alpha) * rgb[channel])
          }
          composite[pixel * 4 + 3] = transparent ? Math.round(alpha * 255) : 255
        }
      }
      await new Promise<void>((resolve, reject) => encoder.child.stdin.write(composite, (error) => error ? reject(error) : resolve()))
      progress(Math.min(0.98, ++index / (rate * duration)))
    }
    encoder.child.stdin.end()
    await Promise.all([decoder.done, encoder.done])
    if (!index) throw new Error('The selected range contained no video frames.')
  } finally {
    scope.abort()
    await Promise.allSettled(processes)
    await session.release()
  }
}
