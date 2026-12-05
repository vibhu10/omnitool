import fs from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import type { BrowserWindow } from 'electron'
import type { VideoExportProgress, VideoSource } from '../../../src/shared/types/video-editor'
import { usesProVideoEffects } from '../../../src/shared/types/video-editor'
import type { RegisterIpc } from '../../shared/ipc'
import type { RecordingStore } from '../screen-recorder/RecordingStore'
import { idValue } from '../../shared/validation'
import { electron } from '../../shared/runtime'
import { mediaBinaries } from '../../shared/media-binaries'
import { buildVideoFilters, validateVideoEdit } from './edit'
import { createVideoProjectOperations } from './project'
import { mediaInput, mediaReadOptions } from './media-process'
import { registerEditorAssist } from './editor-assist'

const videoExtensions = ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', 'mts', 'm2ts', 'mpg', 'mpeg', 'ogv']
const audioExtensions = ['wav', 'mp3', 'm4a', 'aac', 'flac', 'ogg', 'oga', 'opus', 'aiff', 'aif', 'mp4', 'webm']
const audioMimes: Record<string, string> = {
  wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac',
  flac: 'audio/flac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg',
  aiff: 'audio/aiff', aif: 'audio/aiff', mp4: 'audio/mp4', webm: 'audio/webm',
}
const maxSources = 40

async function inspect(filePath: string, durationHint?: number, kind: 'video' | 'audio' = 'video') {
  const stats = await fs.stat(filePath)
  if (!stats.isFile() || stats.size > 8 * 1024 ** 3) throw new Error('Choose a media file smaller than 8 GB.')
  const output = await new Promise<string>((resolve, reject) => {
    const child = spawn(mediaBinaries().ffprobe, ['-v', 'error', ...mediaReadOptions, '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,duration:stream_side_data=rotation:stream_tags=alpha_mode', '-of', 'json', filePath], { windowsHide: true, shell: false })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => { child.kill(); reject(new Error('Video information could not be read in time.')) }, 30_000)
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString(); if (stdout.length > 500_000) child.kill() })
    child.stderr.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-2000) })
    child.on('error', (error) => { clearTimeout(timer); reject(error) })
    child.on('close', (code) => { clearTimeout(timer); if (code === 0) resolve(stdout); else reject(new Error(`This video could not be opened. ${stderr.slice(-250)}`)) })
  })
  const metadata = JSON.parse(output) as {
    format?: { duration?: string }
    streams?: { codec_type?: string; codec_name?: string; width?: number; height?: number; duration?: string;
      side_data_list?: { rotation?: number }[]; tags?: { alpha_mode?: string; ALPHA_MODE?: string } }[]
  }
  const video = metadata.streams?.find((stream) => stream.codec_type === 'video')
  const audio = metadata.streams?.find((stream) => stream.codec_type === 'audio')
  const duration = Number(metadata.format?.duration ?? (kind === 'audio' ? audio?.duration : video?.duration)) || durationHint || 0
  if (kind === 'audio') {
    if (!audio || !Number.isFinite(duration) || duration < 0.05 || duration > 86_400)
      throw new Error('Choose an audio file with a readable track and duration.')
    return { duration, width: 0, height: 0, hasAudio: true, size: stats.size, kind }
  }
  if (!video?.width || !video.height || !Number.isFinite(duration) || duration <= 0 || duration > 86_400)
    throw new Error('This video has no readable duration or video track. Try an MP4 or a completed OmniTool recording.')
  if (video.width > 16384 || video.height > 16384) throw new Error('This video resolution is too large to edit.')
  const rotation = video.side_data_list?.find((data) => data.rotation !== undefined)?.rotation ?? 0
  const [width, height] = Math.abs(rotation) % 180 === 90 ? [video.height, video.width] : [video.width, video.height]
  const hasAlpha = video.codec_name === 'vp9' && (video.tags?.alpha_mode ?? video.tags?.ALPHA_MODE) === '1'
  return { duration, width, height, hasAudio: !!audio, size: stats.size, kind, ...(hasAlpha && { hasAlpha }) }
}

export function registerVideoEditor(register: RegisterIpc, getWindow: () => BrowserWindow | null, recordings: RecordingStore, requirePro: () => Promise<void>) {
  const sources = new Map<string, { path: string; info: VideoSource }>()
  const exports = new Map<string, string>()
  const jobs = new Map<string, { child?: ChildProcessWithoutNullStreams; cancelled: boolean }>()
  let exportPending = false
  const emit = (progress: VideoExportProgress) => {
    const window = getWindow()
    if (window && !window.isDestroyed()) window.webContents.send('videoEditor:progress', progress)
  }
  const prepareSource = async (filePath: string, kind: 'video' | 'audio', durationHint?: number): Promise<VideoSource> => {
    const extension = path.extname(filePath).slice(1).toLowerCase()
    if (!(kind === 'audio' ? audioExtensions : videoExtensions).includes(extension))
      throw new Error('Unsupported ' + kind + ' file type: ' + extension)
    const metadata = await inspect(filePath, durationHint, kind)
    const id = randomUUID()
    return { ...metadata, id, name: path.basename(filePath), url: 'omni-video://source/' + id }
  }
  const add = async (filePath: string, durationHint?: number, kind: 'video' | 'audio' = 'video') => {
    if (sources.size >= maxSources) throw new Error('Close an open editing session to import more media.')
    const info = await prepareSource(filePath, kind, durationHint)
    if (sources.size >= maxSources) throw new Error('Close an open editing session to import more media.')
    sources.set(info.id, { path: filePath, info })
    return info
  }
  const project = createVideoProjectOperations({
    getWindow,
    lookupSource: (id) => sources.get(id),
    prepareSource,
    validateEdit: validateVideoEdit,
    commitSources: (entries) => {
      if (sources.size + entries.length > maxSources) throw new Error('Close an open editing session to load this project.')
      entries.forEach((entry) => sources.set(entry.info.id, entry))
    },
  })
  register('videoEditor:saveProject', project.saveProject)
  register('videoEditor:openProject', project.openProject)
  const assist = registerEditorAssist(register, { getWindow, sources, addSource: (file) => add(file), exportInProgress: () => exportPending, emit })
  electron.protocol.handle('omni-video', async (request) => {
    try {
      const url = new URL(request.url)
      if (url.hostname !== 'source' || !/^\/[a-zA-Z0-9-]+$/.test(url.pathname)) return new Response(null, { status: 404 })
      const source = sources.get(url.pathname.slice(1))
      if (!source || !['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 404 })
      const stats = await fs.stat(source.path)
      const extension = path.extname(source.path).slice(1).toLowerCase()
      const mime = source.info.kind === 'audio'
        ? audioMimes[extension] ?? 'application/octet-stream'
        : extension === 'webm' ? 'video/webm' : extension === 'mov' ? 'video/quicktime' : 'video/mp4'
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
  const chooseVideos = async (multiple: boolean) => {
    const window = getWindow()
    if (!window) throw new Error('No active window.')
    const result = await electron.dialog.showOpenDialog(window, {
      title: 'Import video clips',
      properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: [{ name: 'Video files', extensions: videoExtensions }],
    })
    const paths = multiple ? result.filePaths : result.filePaths.slice(0, 1)
    if (result.canceled || !paths.length) return []
    if (paths.length > 10 || paths.length + sources.size > maxSources) throw new Error('Import up to 10 source videos at a time.')
    const imported: VideoSource[] = []
    try {
      for (const filePath of paths) imported.push(await add(filePath))
      return imported
    } catch (error) {
      imported.forEach((media) => sources.delete(media.id))
      throw error
    }
  }
  register('videoEditor:importVideo', async () => (await chooseVideos(false))[0] ?? null)
  register('videoEditor:importVideos', () => chooseVideos(true))
  register('videoEditor:importAudio', async () => {
    const window = getWindow()
    if (!window) throw new Error('No active window.')
    const result = await electron.dialog.showOpenDialog(window, {
      title: 'Import music or voiceover',
      properties: ['openFile'],
      filters: [{ name: 'Audio files', extensions: audioExtensions }],
    })
    return result.canceled || !result.filePaths[0] ? null : add(result.filePaths[0], undefined, 'audio')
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
    if (!source || source.info.kind === 'audio') throw new Error('Open the video again before exporting.')
    const request = validateVideoEdit(input, source.info, [...sources.values()].map((entry) => entry.info))
    if (usesProVideoEffects(request)) await requirePro()
    const usedIds = new Set(request.segments.flatMap((segment) => segment.sourceId ? [segment.sourceId] : []))
    request.videoLayers?.forEach((layer) => usedIds.add(layer.sourceId))
    request.soundtracks?.forEach((track) => usedIds.add(track.sourceId))
    usedIds.delete(source.info.id)
    const media = [source, ...Array.from(usedIds, (id) => {
      const entry = sources.get(id)
      if (!entry) throw new Error('Reopen missing source media before exporting.')
      return entry
    })]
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
      const graph = buildVideoFilters(request, source.info, textFiles.map((file) => path.basename(file)), fontFile, media.slice(1).map((entry) => entry.info))
      const script = path.join(scratch, 'filters.txt')
      await fs.writeFile(script, graph.filter, 'utf8')
      const args = ['-hide_banner', '-nostdin', '-y', '-filter_complex_threads', '1']
      media.forEach((entry) => args.push(...mediaInput(entry)))
      imageFiles.forEach((file) => args.push('-loop', '1', '-i', file))
      args.push('-/filter_complex', script, '-map', '[video]')
      if (graph.audio) args.push('-map', '[audio]')
      else args.push('-an')
      const quality = request.quality ?? 'balanced'
      if (request.format === 'mp4') args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', { compact: '28', balanced: '21', high: '16' }[quality], '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-f', 'mp4')
      else args.push('-c:v', 'libvpx-vp9', '-deadline', 'good', '-cpu-used', '4', '-crf', { compact: '39', balanced: '31', high: '22' }[quality], '-b:v', '0', '-c:a', 'libopus', '-b:a', '128k', '-f', 'webm')
      args.push('-progress', 'pipe:1', '-nostats', temporary)
      emit({ jobId: request.jobId, progress: 0, status: 'encoding' })
      await new Promise<void>((resolve, reject) => {
        const child = spawn(mediaBinaries().ffmpeg, args, { shell: false, windowsHide: true, cwd: scratch })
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
    if (exportPending || assist.busy()) throw new Error('Finish or cancel the current video job first.')
    exportPending = true
    try { return await exportVideo(input) }
    finally { exportPending = false }
  })
  return () => {
    assist.dispose()
    jobs.forEach((job) => { job.cancelled = true; job.child?.kill() })
    sources.clear()
    electron.protocol.unhandle('omni-video')
  }
}
