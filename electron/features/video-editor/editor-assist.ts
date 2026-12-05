import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { BrowserWindow } from 'electron'
import { maxAutoCaptionSeconds, maxMotionTrackSeconds, maxPersonCutoutSeconds, maxVideoTextLayers } from '../../../src/shared/types/video-editor'
import type { MotionPoint, VideoEditRequest, VideoExportProgress, VideoSource } from '../../../src/shared/types/video-editor'
import { readCaptions } from '../../../src/features/video-editor/captions'
import { outputDimensions, timelineDuration } from '../../../src/features/video-editor/timeline'
import { mediaBinaries } from '../../shared/media-binaries'
import { idValue, recordValue } from '../../shared/validation'
import type { RegisterIpc } from '../../shared/ipc'
import { electron } from '../../shared/runtime'
import { buildVideoFilters, validateVideoEdit } from './edit'
import { mediaInput, mediaProcess, readFrames, runMediaProcess, type LocalVideoMedia } from './media-process'
import { createMotionTracker } from './motion-tracker'
import { captionAudio, removePersonBackground } from './video-ai'

function range(input: Record<string, unknown>, duration: number, limit: number) {
  const { start, end } = input
  if (typeof start !== 'number' || !Number.isFinite(start) || typeof end !== 'number' || !Number.isFinite(end) ||
    start < 0 || end > duration + 0.001 || end - start < 0.15) throw new Error('Choose a valid range of at least 0.15 seconds.')
  if (end - start > limit + 0.001) throw new Error(`Choose a range of up to ${limit} seconds.`)
  return { start, end: Math.min(end, duration), length: Math.min(end, duration) - start }
}

function coordinate(input: unknown) {
  if (typeof input !== 'number' || !Number.isFinite(input) || input < 0 || input > 100) throw new Error('Choose a point inside the video preview.')
  return input
}

type AssistDependencies = {
  getWindow(): BrowserWindow | null
  sources: Map<string, LocalVideoMedia>
  addSource(file: string): Promise<VideoSource>
  exportInProgress(): boolean
  emit(event: VideoExportProgress): void
}

export function registerEditorAssist(register: RegisterIpc, { getWindow, sources, addSource, exportInProgress, emit }: AssistDependencies) {
  let job: { id: string; controller: AbortController } | undefined
  const source = (id: unknown) => {
    const media = sources.get(idValue(id))
    if (!media || media.info.kind === 'audio') throw new Error('Reopen the video before using this tool.')
    return media
  }

  const analyze = async <T>(id: string, action: (scratch: string, progress: (value: number) => void, signal: AbortSignal) => Promise<T>) => {
    if (job || exportInProgress()) throw new Error('Finish or cancel the current video job first.')
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10 * 60_000)])
    job = { id, controller }
    const base = path.join(electron.app.getPath('userData'), 'video-editor')
    let scratch: string | undefined
    const progress = (value: number) => emit({ jobId: id, progress: value, status: 'encoding' })
    try {
      progress(0)
      await fs.mkdir(base, { recursive: true })
      scratch = await fs.mkdtemp(path.join(base, 'analysis-'))
      const result = await action(scratch, progress, signal)
      emit({ jobId: id, progress: 1, status: 'complete' })
      return result
    } catch (error) {
      emit({ jobId: id, progress: 0, status: controller.signal.aborted ? 'cancelled' : 'error' })
      if (controller.signal.aborted) throw new Error('Video processing cancelled.')
      if (signal.aborted) throw new Error('Video processing took too long. Choose a shorter range.')
      throw error
    } finally {
      if (scratch && path.dirname(scratch) === base) await fs.rm(scratch, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined)
      job = undefined
    }
  }

  const project = (input: Record<string, unknown>, withSound: boolean) => {
    const raw = recordValue(input.edit)
    const primary = source(raw.sourceId)
    const edit = validateVideoEdit({ ...raw, overlays: [], images: undefined, videoLayers: undefined,
      ...(withSound ? {} : { volume: 0, soundtracks: undefined }) }, primary.info, [...sources.values()].map(({ info }) => info))
    const ids = new Set(edit.segments.map((segment) => segment.sourceId ?? edit.sourceId))
    edit.soundtracks?.forEach((track) => ids.add(track.sourceId))
    ids.delete(edit.sourceId)
    return { edit, media: [primary, ...[...ids].map((id) => sources.get(id)!)] }
  }

  const graphArguments = async (edit: VideoEditRequest, media: LocalVideoMedia[], scratch: string, audioOnly: boolean, videoFilter?: string) => {
    const [primary, ...additional] = media
    const filters = buildVideoFilters(edit, primary.info, [], undefined, additional.map(({ info }) => info))
    if (audioOnly && !filters.audio) throw new Error('This timeline has no audible tracks to caption.')
    const script = path.join(scratch, 'analysis-filter.txt')
    const videoOutput = audioOnly ? ';[video]nullsink' : `;[video]${videoFilter}[analysisVideo]`
    await fs.writeFile(script, filters.filter + videoOutput, 'utf8')
    return ['-v', 'error', '-nostdin', '-y', '-filter_complex_threads', '1', ...media.flatMap(mediaInput), '-/filter_complex', script]
  }

  register('videoEditor:cancelAnalysis', (value) => {
    if (job && idValue(value) === job.id) job.controller.abort()
  })

  register('videoEditor:autoCaption', async (payload) => {
    const input = recordValue(payload)
    const { edit, media } = project(input, true)
    const { start, length } = range(input, timelineDuration(edit.segments), maxAutoCaptionSeconds)
    return analyze(edit.jobId, async (scratch, progress, signal) => {
      const wav = path.join(scratch, 'audio.wav')
      const args = await graphArguments(edit, media, scratch, true)
      await runMediaProcess(mediaBinaries().ffmpeg, [...args, '-map', '[audio]', '-ss', String(start), '-t', String(length),
        '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav], scratch, signal)
      progress(0.4)
      const srt = await captionAudio(wav, scratch, signal)
      const { captions } = readCaptions(srt, length, maxVideoTextLayers)
      return captions.map((caption) => ({ ...caption, start: start + caption.start, end: start + caption.end }))
    })
  })

  register('videoEditor:trackMotion', async (payload) => {
    const input = recordValue(payload)
    const { edit, media } = project(input, false)
    const { start, length } = range(input, timelineDuration(edit.segments), maxMotionTrackSeconds)
    const anchor = { x: coordinate(input.x), y: coordinate(input.y) }
    return analyze(edit.jobId, async (scratch, progress, signal) => {
      const rate = 8
      const size = outputDimensions(edit, media[0].info)
      const ratio = Math.min(1, 240 / Math.max(size.width, size.height))
      const width = Math.max(48, Math.round(size.width * ratio))
      const height = Math.max(48, Math.round(size.height * ratio))
      const track = createMotionTracker(width, height, anchor)
      const args = await graphArguments(edit, media, scratch, false, `fps=${rate},scale=${width}:${height}:flags=area`)
      const controller = new AbortController()
      const active = AbortSignal.any([controller.signal, signal])
      const { child, done } = mediaProcess(mediaBinaries().ffmpeg, [...args, '-map', '[analysisVideo]', '-ss', String(start), '-t', String(length),
        '-an', '-c:v', 'rawvideo', '-threads', '1', '-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1'], scratch, active)
      const points: MotionPoint[] = []
      let lost = false
      try {
        for await (const frame of readFrames(child.stdout, width * height)) {
          active.throwIfAborted()
          const point = track(frame, start + points.length / rate)
          if (!point) { lost = true; break }
          points.push(point)
          progress(Math.min(0.98, points.length / (rate * length)))
        }
        if (!lost) await done
        if (points.length < 2) throw new Error('The selected detail could not be followed. Try a clearer point or a longer range.')
        return { points, lost }
      } finally {
        controller.abort()
        await done.catch(() => undefined)
      }
    })
  })

  register('videoEditor:cutout', async (payload) => {
    const input = recordValue(payload)
    const id = idValue(input.jobId)
    const media = source(input.sourceId)
    const { start, length } = range(input, media.info.duration, maxPersonCutoutSeconds)
    const background = input.background
    if (typeof background !== 'string' || (background !== 'transparent' && !/^#[a-fA-F0-9]{6}$/.test(background)))
      throw new Error('Choose a transparent background or a solid color.')
    return analyze(id, async (scratch, progress, signal) => {
      const owner = getWindow()
      if (!owner) throw new Error('No active window.')
      const chosen = await electron.dialog.showSaveDialog(owner, { title: 'Save person cutout', defaultPath: path.join(path.dirname(media.path), `${path.parse(media.path).name}-cutout.webm`),
        filters: [{ name: 'WebM video', extensions: ['webm'] }] })
      if (chosen.canceled || !chosen.filePath) return null
      signal.throwIfAborted()
      const destination = /\.webm$/i.test(chosen.filePath) ? chosen.filePath : chosen.filePath + '.webm'
      if ([...sources.values()].some((entry) => path.resolve(entry.path).toLowerCase() === path.resolve(destination).toLowerCase()))
        throw new Error('Choose a different file name to preserve your source videos.')
      const temporary = path.join(path.dirname(destination), `.omnitool-${randomUUID()}.partial`)
      try {
        await removePersonBackground(media, start, length, background, temporary, scratch, progress, signal)
        signal.throwIfAborted()
        await fs.rename(temporary, destination)
        return await addSource(destination)
      } finally { await fs.unlink(temporary).catch(() => undefined) }
    })
  })

  return { busy: () => !!job, dispose: () => job?.controller.abort() }
}
