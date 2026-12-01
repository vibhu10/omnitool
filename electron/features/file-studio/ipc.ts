import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { mediaFormats, type MediaConversionOptions, type MediaConversionResult, type MediaFormat } from '../../../src/shared/types/file-studio'
import { electron } from '../../shared/runtime'
import { mediaBinaries } from '../../shared/media-binaries'
import type { RegisterIpc } from '../../shared/ipc'
import { recordValue, stringValue } from '../../shared/validation'

const fileLimit = 125 * 1024 * 1024
const sourceFormats: Record<string, string> = {
  mp4: 'mov', mov: 'mov', m4v: 'mov', m4a: 'mov', '3gp': 'mov', webm: 'matroska', mkv: 'matroska',
  avi: 'avi', wmv: 'asf', wma: 'asf', mpg: 'mpeg', mpeg: 'mpeg', m2ts: 'mpegts', mts: 'mpegts',
  ts: 'mpegts', flv: 'flv', mp3: 'mp3', wav: 'wav', flac: 'flac', ogg: 'ogg', oga: 'ogg',
  opus: 'ogg', aac: 'aac', aiff: 'aiff', aif: 'aiff',
  png: 'png_pipe', jpg: 'jpeg_pipe', jpeg: 'jpeg_pipe', bmp: 'bmp_pipe', gif: 'gif',
  webp: 'webp_pipe', tif: 'tiff_pipe', tiff: 'tiff_pipe', avif: 'mov',
  heic: 'mov', heif: 'mov', jxl: 'jpegxl_pipe', jp2: 'j2k_pipe', ico: 'ico', qoi: 'qoi_pipe',
}
const imageInputs = new Set([
  'png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp', 'tif', 'tiff', 'avif', 'heic', 'heif', 'jxl', 'jp2', 'ico', 'qoi',
])
const audioOutputs: Partial<Record<MediaFormat, string>> = {
  mp3: 'libmp3lame', wav: 'pcm_s16le', m4a: 'aac', flac: 'flac', ogg: 'libvorbis',
}
const mimes: Record<MediaFormat, string> = {
  mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska',
  gif: 'image/gif', avif: 'image/avif', png: 'image/png',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg',
}

function integerOption(value: unknown, min: number, max: number, label: string) {
  if (!Number.isInteger(value) || Number(value) < min || Number(value) > max)
    throw new Error('Invalid ' + label + '.')
  return Number(value)
}

function convertOptions(value: unknown): MediaConversionOptions {
  const options = recordValue(value)
  const format = options.format as MediaFormat
  if (!mediaFormats.includes(format)) throw new Error('Choose a supported output format.')
  if (typeof options.quality !== 'number' || !Number.isFinite(options.quality) || options.quality < 0 || options.quality > 1)
    throw new Error('Choose a quality between 0 and 100.')
  return {
    format, quality: options.quality, maxSide: integerOption(options.maxSide, 2, 8192, 'maximum dimension'),
    frameRate: options.frameRate == null ? undefined : integerOption(options.frameRate, 1, 60, 'frame rate'),
  }
}

function outputArguments(options: MediaConversionOptions, imageInput: boolean) {
  const { format, quality, maxSide, frameRate } = options
  const audio = audioOutputs[format]
  const bitrate = Math.round((48 + quality * 272) / 8) * 8 + 'k'
  if (audio) return [
    '-map', '0:a:0', '-vn', '-c:a', audio,
    ...(format === 'wav' || format === 'flac' ? [] : ['-b:a', bitrate]),
  ]

  const still = format === 'avif' || format === 'png' || format === 'gif'
  const scale = "scale=w='min(" + maxSide + ",iw)':h='min(" + maxSide + ",ih)':force_original_aspect_ratio=decrease" +
    (still ? '' : ':force_divisible_by=2')
  if (format === 'png') return ['-map', '0:v:0', '-vf', scale, '-frames:v', '1', '-c:v', 'png', '-threads:v', '1', '-f', 'image2', '-update', '1']
  if (format === 'avif') {
    return [
      '-filter_complex', '[0:v:0]' + scale + ',format=rgba,split[colorinput][maskinput];' +
        '[colorinput]format=yuv444p[color];[maskinput]alphaextract[mask]',
      '-map', '[color]', '-map', '[mask]', '-frames:v:0', '1', '-frames:v:1', '1',
      '-c:v', 'libaom-av1', '-still-picture', '1', '-cpu-used', '6', '-threads:v', '2',
      '-b:v', '0', '-crf:v:0', String(Math.round(60 - quality * 49)), '-crf:v:1', '0',
    ]
  }
  if (format === 'gif') {
    const filters = (imageInput ? '' : 'fps=' + (frameRate ?? 12) + ',') + scale
    return [
      '-filter_complex', '[0:v:0]' + filters + ',split[a][b];[a]palettegen[p];[b][p]paletteuse[v]',
      '-map', '[v]', ...(imageInput ? ['-frames:v', '1'] : ['-t', '60']), '-loop', '0',
    ]
  }
  const frameFilter = frameRate ? ',fps=' + frameRate : ''
  const codec = format === 'webm' ? [
    '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', String(Math.round(58 - quality * 42)),
    '-deadline', 'good', '-cpu-used', '4', '-c:a', 'libopus',
  ] : [
    '-c:v', 'libx264', '-crf', String(Math.round(43 - quality * 26)), '-preset', 'fast', '-c:a', 'aac',
    ...(format === 'mp4' || format === 'mov' ? ['-movflags', '+faststart'] : []),
  ]
  return [
    '-map', '0:v:0', '-map', '0:a:0?', '-vf', scale + frameFilter, '-pix_fmt', 'yuv420p',
    ...codec, '-threads:v', '3', '-b:a', bitrate,
  ]
}

export function registerFileStudio(register: RegisterIpc) {
  let active: ChildProcess | undefined
  let pending = 0
  let queue = Promise.resolve()
  electron.app.on('before-quit', () => active?.kill())

  register('tools:convertMedia', (input, inputName, rawOptions) => {
    if (!(input instanceof ArrayBuffer) || !input.byteLength || input.byteLength > fileLimit)
      throw new Error('Choose a file up to 125 MB.')
    const extension = path.extname(stringValue(inputName, 'source name', 350)).slice(1).toLowerCase()
    const demuxer = Object.hasOwn(sourceFormats, extension) ? sourceFormats[extension] : undefined
    if (!demuxer) throw new Error('Choose a supported audio, video, or image file.')
    const options = convertOptions(rawOptions)
    if (pending >= 3) throw new Error('Wait for the current conversions to finish.')
    pending++
    const result = queue.then(async (): Promise<MediaConversionResult> => {
      const executable = mediaBinaries().ffmpeg
      const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'omnitool-convert-'))
      const source = path.join(folder, 'input.' + extension)
      const destination = path.join(folder, 'output.' + options.format)
      try {
        await fs.writeFile(source, new Uint8Array(input))
        const args = [
          '-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-protocol_whitelist', 'file,pipe',
          '-f', demuxer, '-threads', '3', '-i', source, '-map_metadata', '-1', '-map_chapters', '-1',
          '-filter_threads', '2', '-filter_complex_threads', '2',
          ...outputArguments(options, imageInputs.has(extension)), '-fs', String(fileLimit + 1024 * 1024), destination,
        ]
        await new Promise<void>((resolve, reject) => {
          const child = spawn(executable, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], shell: false })
          active = child
          let errorOutput = ''
          let timedOut = false
          const timer = setTimeout(() => { timedOut = true; child.kill() }, 10 * 60_000)
          child.stderr.on('data', (chunk: Buffer) => { errorOutput = (errorOutput + chunk.toString()).slice(-2400) })
          child.once('error', (error) => { clearTimeout(timer); reject(error) })
          child.once('close', (code) => {
            clearTimeout(timer)
            if (code === 0 && !timedOut) resolve()
            else {
              // Prevent internal temporary path information appearing in user copy.
              if (errorOutput) console.warn('OmniTool media converter:', errorOutput)
              reject(new Error(timedOut ? 'Conversion timed out. Try a shorter media file.' : 'Could not convert this file. Check that it has a compatible image, audio, or video stream.'))
            }
          })
        })
        const info = await fs.stat(destination)
        if (!info.size || info.size > fileLimit) throw new Error('Keep the output under 125 MB. Try a lower resolution or quality.')
        const data = await fs.readFile(destination)
        return { bytes: Uint8Array.from(data).buffer, mime: mimes[options.format] }
      } finally {
        active = undefined
        await Promise.allSettled([fs.unlink(source), fs.unlink(destination)])
        await fs.rmdir(folder).catch(() => undefined)
      }
    })
    queue = result.then(() => undefined, () => undefined)
    return result.finally(() => { pending-- })
  })
}
