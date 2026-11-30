import fs from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import type { BrowserWindow } from 'electron'
import type { VideoExportProgress, VideoSource } from '../../../src/shared/types/video-editor'
import type { RegisterIpc } from '../../shared/ipc'
import type { RecordingStore } from '../screen-recorder/RecordingStore'
import { idValue } from '../../shared/validation'
import { electron } from '../../shared/runtime'
import { buildVideoFilters, validateVideoEdit } from './edit'

const require = createRequire(import.meta.url)
function binaries() {
  const ffmpeg = require('ffmpeg-static') as string | null
  const ffprobe = require('@derhuerst/ffprobe-static') as string
  if (!ffmpeg || !ffprobe) throw new Error('Video export is unavailable on this operating system.')
  const unpack = (value: string) => value.replace(/app\.asar([/\\])/g, 'app.asar.unpacked$1')
  return { ffmpeg: unpack(ffmpeg), ffprobe: unpack(ffprobe) }
}

async function inspect(filePath: string, durationHint?: number) {
  const stats = await fs.stat(filePath)
  if (!stats.isFile() || stats.size > 8 * 1024 ** 3) throw new Error('Choose a video smaller than 8 GB.')
  const output = await new Promise<string>((resolve, reject) => {
    const child = spawn(binaries().ffprobe, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,duration', '-of', 'json', filePath], { windowsHide: true, shell: false })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => { child.kill(); reject(new Error('Video information could not be read in time.')) }, 30_000)
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString(); if (stdout.length > 500_000) child.kill() })
    child.stderr.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-2000) })
    child.on('error', (error) => { clearTimeout(timer); reject(error) })
    child.on('close', (code) => { clearTimeout(timer); if (code === 0) resolve(stdout); else reject(new Error(`This video could not be opened. ${stderr.slice(-250)}`)) })
  })
  const metadata = JSON.parse(output) as { format?: { duration?: string }; streams?: { codec_type?: string; width?: number; height?: number; duration?: string }[] }
  const video = metadata.streams?.find((stream) => stream.codec_type === 'video')
  const duration = Number(metadata.format?.duration ?? video?.duration) || durationHint || 0
  if (!video?.width || !video.height || !Number.isFinite(duration) || duration <= 0 || duration > 86_400)
    throw new Error('This video has no readable duration or video track. Try an MP4 or a completed OmniTool recording.')
  if (video.width > 16384 || video.height > 16384) throw new Error('This video resolution is too large to edit.')
  return { duration, width: video.width, height: video.height, hasAudio: !!metadata.streams?.some((stream) => stream.codec_type === 'audio'), size: stats.size }
}

export function registerVideoEditor(register: RegisterIpc, getWindow: () => BrowserWindow | null, recordings: RecordingStore) {
  const sources = new Map<string, { path: string; info: VideoSource }>()
  const exports = new Map<string, string>()
  const jobs = new Map<string, { child?: ChildProcessWithoutNullStreams; cancelled: boolean }>()
  let exportPending = false
  const emit = (progress: VideoExportProgress) => {
    const window = getWindow()
    if (window && !window.isDestroyed()) window.webContents.send('videoEditor:progress', progress)
  }
  const add = async (filePath: string, durationHint?: number) => {
    if (sources.size >= 10) throw new Error('Close another video before opening a new one.')
    const metadata = await inspect(filePath, durationHint)
    const id = randomUUID()
    const info: VideoSource = { ...metadata, id, name: path.basename(filePath), url: `omni-video://source/${id}` }
    sources.set(id, { path: filePath, info })
    return info
  }
  electron.protocol.handle('omni-video', async (request) => {
    try {
      const url = new URL(request.url)
      if (url.hostname !== 'source' || !/^\/[a-zA-Z0-9-]+$/.test(url.pathname)) return new Response(null, { status: 404 })
      const source = sources.get(url.pathname.slice(1))
      if (!source || !['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 404 })
      const stats = await fs.stat(source.path)
      const mime = source.path.toLowerCase().endsWith('.webm') ? 'video/webm' : source.path.toLowerCase().endsWith('.mov') ? 'video/quicktime' : 'video/mp4'
      const headers: Record<string, string> = { 'content-type': mime, 'accept-ranges': 'bytes', 'cache-control': 'no-store' }
      let start = 0
      let end = stats.size - 1
      const range = request.headers.get('range')
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range)
        if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${stats.size}` } })
        if (!match[1]) start = Math.max(0, stats.size - Number(match[2]))
        else { start = Number(match[1]); if (match[2]) end = Math.min(end, Number(match[2])) }
        if (start > end || start >= stats.size) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${stats.size}` } })
        headers['content-range'] = `bytes ${start}-${end}/${stats.size}`
      }
      headers['content-length'] = String(end - start + 1)
      const body = request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(source.path, { start, end })) as ReadableStream<Uint8Array>
      return new Response(body, { status: range ? 206 : 200, headers })
    } catch { return new Response(null, { status: 404 }) }
  })
  register('videoEditor:openRecording', async (value) => {
    const filePath = await recordings.existing(value)
    let duration: number | undefined
    try {
      const metadata = JSON.parse(await fs.readFile(`${filePath}.json`, 'utf8')) as { durationMs?: number }
      if (typeof metadata.durationMs === 'number') duration = metadata.durationMs / 1000
    } catch { /* Imported recordings may include their own duration. */ }
    return add(filePath, duration)
  })
  register('videoEditor:importVideo', async () => {
    const window = getWindow()
    if (!window) throw new Error('No active window.')
    const result = await electron.dialog.showOpenDialog(window, { title: 'Open a video to edit', properties: ['openFile'], filters: [{ name: 'Video files', extensions: ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v'] }] })
    return result.canceled || !result.filePaths[0] ? null : add(result.filePaths[0])
  })
  register('videoEditor:release', (value) => { sources.delete(idValue(value)) })
  register('videoEditor:cancelExport', (value) => {
    const job = jobs.get(idValue(value))
    if (job) { job.cancelled = true; job.child?.kill() }
  })
  register('videoEditor:openExport', async (value) => {
    const destination = exports.get(idValue(value))
    if (!destination) throw new Error('This export is no longer available.')
    const error = await electron.shell.openPath(destination)
    if (error) throw new Error(error)
  })
  const exportVideo = async (input: unknown) => {
    if (jobs.size) throw new Error('Finish or cancel the current export first.')
    if (!input || typeof input !== 'object') throw new Error('Invalid video edit.')
    const source = sources.get(idValue((input as { sourceId?: unknown }).sourceId))
    if (!source) throw new Error('Open the video again before exporting.')
    const request = validateVideoEdit(input, source.info)
    const window = getWindow()
    if (!window) throw new Error('No active window.')
    const chosen = await electron.dialog.showSaveDialog(window, { title: 'Export edited video', defaultPath: path.join(path.dirname(source.path), `${path.parse(source.path).name}-edited.${request.format}`), filters: [{ name: request.format === 'mp4' ? 'MP4 video' : 'WebM video', extensions: [request.format] }] })
    if (chosen.canceled || !chosen.filePath) return null
    const destination = path.extname(chosen.filePath).toLowerCase() === `.${request.format}` ? chosen.filePath : `${chosen.filePath}.${request.format}`
    if ([...sources.values()].some((entry) => path.resolve(entry.path).toLowerCase() === path.resolve(destination).toLowerCase())) throw new Error('Choose a new file name to preserve the original video.')
    const temporary = path.join(path.dirname(destination), `.${path.basename(destination)}.${randomUUID()}.partial`)
    const scratchRoot = path.join(electron.app.getPath('userData'), 'video-editor')
    await fs.mkdir(scratchRoot, { recursive: true })
    const scratch = await fs.mkdtemp(path.join(scratchRoot, 'export-'))
    const job: { child?: ChildProcessWithoutNullStreams; cancelled: boolean } = { cancelled: false }
    jobs.set(request.jobId, job)
    try {
      const textFiles = await Promise.all(request.overlays.map(async (overlay, index) => {
        const name = path.join(scratch, `text-${index}.txt`)
        await fs.writeFile(name, overlay.text, 'utf8')
        return name
      }))
      const imageFiles = await Promise.all((request.images ?? []).map(async (image, index) => {
        const data = Buffer.from(image.dataUrl.slice(image.dataUrl.indexOf(',') + 1), 'base64')
        if (data.length > 8 * 1024 * 1024) throw new Error('Choose an image under 8 MB.')
        const decoded = electron.nativeImage.createFromBuffer(data)
        const dimensions = decoded.getSize()
        if (decoded.isEmpty() || dimensions.width > 8192 || dimensions.height > 8192) throw new Error('Choose a PNG or JPEG image no larger than 8192 pixels per side.')
        const file = path.join(scratch, `image-${index}.png`)
        await fs.writeFile(file, decoded.toPNG())
        return file
      }))
      const fontCandidates = process.platform === 'win32' ? [path.join(process.env.WINDIR ?? 'C:\\Windows', 'Fonts', 'arial.ttf')] : process.platform === 'darwin' ? ['/System/Library/Fonts/Supplemental/Arial.ttf', '/Library/Fonts/Arial.ttf'] : ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf']
      let fontFile: string | undefined
      for (const name of fontCandidates) { try { await fs.access(name); fontFile = name; break } catch { /* Try another installed font. */ } }
      const graph = buildVideoFilters(request, source.info, textFiles.map((file) => path.basename(file)), fontFile)
      const args = ['-hide_banner', '-nostdin', '-y', '-i', source.path]
      imageFiles.forEach((file) => args.push('-loop', '1', '-i', file))
      args.push('-filter_complex', graph.filter, '-map', '[video]')
      if (graph.audio) args.push('-map', '[audio]')
      else args.push('-an')
      if (request.format === 'mp4') args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-f', 'mp4')
      else args.push('-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '4', '-crf', '31', '-b:v', '0', '-c:a', 'libopus', '-b:a', '128k', '-f', 'webm')
      args.push('-progress', 'pipe:1', '-nostats', temporary)
      emit({ jobId: request.jobId, progress: 0, status: 'encoding' })
      await new Promise<void>((resolve, reject) => {
        const child = spawn(binaries().ffmpeg, args, { shell: false, windowsHide: true, cwd: scratch })
        job.child = child
        if (job.cancelled) child.kill()
        let stderr = ''
        let progressBuffer = ''
        child.stdout.on('data', (chunk: Buffer) => {
          progressBuffer += chunk.toString()
          const lines = progressBuffer.split(/\r?\n/)
          progressBuffer = lines.pop() ?? ''
          for (const line of lines) {
            const match = /^out_time_us=(\d+)$/.exec(line)
            if (match) emit({ jobId: request.jobId, progress: Math.min(0.99, Number(match[1]) / 1_000_000 / graph.duration), status: 'encoding' })
          }
        })
        child.stderr.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-4000) })
        child.on('error', reject)
        child.on('close', (code) => {
          if (job.cancelled) reject(new Error('Video export cancelled.'))
          else if (code !== 0) reject(new Error(`Video export failed. ${stderr.split(/\r?\n/).filter(Boolean).slice(-3).join(' ').slice(-500)}`))
          else resolve()
        })
      })
      if (job.cancelled) throw new Error('Video export cancelled.')
      const stats = await fs.stat(temporary)
      if (!stats.size) throw new Error('The video export was empty. Try exporting again.')
      await fs.rename(temporary, destination)
      const id = randomUUID()
      exports.set(id, destination)
      if (exports.size > 50) exports.delete(exports.keys().next().value!)
      emit({ jobId: request.jobId, progress: 1, status: 'complete' })
      return { id, path: destination, duration: graph.duration, size: stats.size }
    } catch (error) {
      emit({ jobId: request.jobId, progress: 0, status: job.cancelled ? 'cancelled' : 'error', message: error instanceof Error ? error.message : 'Video export failed.' })
      throw error
    } finally {
      jobs.delete(request.jobId)
      await fs.unlink(temporary).catch(() => undefined)
      // This directory was freshly allocated by this export under our own data.
      if (path.dirname(scratch) === scratchRoot) await fs.rm(scratch, { recursive: true, force: true }).catch(() => undefined)
    }
  }
  register('videoEditor:export', async (input) => {
    if (exportPending) throw new Error('Finish or cancel the current export first.')
    exportPending = true
    try { return await exportVideo(input) }
    finally { exportPending = false }
  })
  return () => {
    jobs.forEach((job) => { job.cancelled = true; job.child?.kill() })
    sources.clear()
    electron.protocol.unhandle('omni-video')
  }
}
