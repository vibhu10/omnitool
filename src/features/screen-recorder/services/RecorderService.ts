import type {
  CaptureSession,
  CaptureTransform,
  DesktopCaptureSource,
  RecorderOptions,
  RecorderSnapshot,
  ScreenRecorderApi,
} from '../types/recording'

export function getRecorderApi(): ScreenRecorderApi {
  if (!window.omniTool?.screenRecorder)
    throw new Error('Open OmniTool in the desktop app to record.')
  return window.omniTool.screenRecorder
}

export function errorMessage(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    '',
  )
}

export async function createCapture(
  options: RecorderOptions,
  sources: DesktopCaptureSource[],
): Promise<CaptureSession> {
  const source = sources.find((item) => item.id === options.sourceId)
  if (!source || (options.mode === 'window') !== source.id.startsWith('window:'))
    throw new Error('Select an available capture source.')
  const owned: MediaStream[] = []
  let audioContext: AudioContext | undefined
  const warnings: string[] = []
  const dispose = () => {
    owned.forEach((stream) => stream.getTracks().forEach((track) => track.stop()))
    if (audioContext && audioContext.state !== 'closed') void audioContext.close()
  }
  try {
    const video = {
      mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: source.id, maxFrameRate: options.quality === 'compact' ? 15 : 30 },
    } as MediaTrackConstraints
    let display: MediaStream
    try {
      display = await navigator.mediaDevices.getUserMedia({
        video,
        audio: options.includeSystemAudio
          ? ({ mandatory: { chromeMediaSource: 'desktop' } } as MediaTrackConstraints)
          : false,
      })
    } catch (error) {
      if (!options.includeSystemAudio) throw error
      display = await navigator.mediaDevices.getUserMedia({ video, audio: false })
      warnings.push('System audio was unavailable. Video capture is continuing.')
    }
    owned.push(display)
    if (options.includeSystemAudio && !display.getAudioTracks().length && !warnings.length)
      warnings.push('No system audio track was available.')
    if (options.includeMicrophone) {
      try {
        owned.push(
          await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true },
            video: false,
          }),
        )
      } catch {
        throw new Error(
          'Microphone access failed. Check system permissions or turn off the microphone.',
        )
      }
    }
    const audioStreams = owned.filter((stream) => stream.getAudioTracks().length)
    const output = new MediaStream(display.getVideoTracks())
    // MediaRecorder requires one mixed audio track, not separate microphone/system tracks.
    if (audioStreams.length > 1) {
      audioContext = new AudioContext()
      const destination = audioContext.createMediaStreamDestination()
      audioStreams.forEach((stream) =>
        audioContext!.createMediaStreamSource(stream).connect(destination),
      )
      await audioContext.resume()
      destination.stream.getAudioTracks().forEach((track) => output.addTrack(track))
      owned.push(destination.stream)
    } else audioStreams[0]?.getAudioTracks().forEach((track) => output.addTrack(track))
    return { stream: output, warnings, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}

export class RecorderService {
  private snapshot: RecorderSnapshot = { status: 'idle', accumulatedMs: 0, canRetry: false }
  private listeners = new Set<() => void>()
  private capture?: CaptureSession
  private recorder?: MediaRecorder
  private sessionId?: string
  private chunks: Blob[] = []
  private writing?: Promise<void>
  private writeFailed = false

  constructor(private transforms: CaptureTransform[] = []) {}

  static isSupported() {
    return Boolean(
      window.omniTool?.screenRecorder &&
      navigator.mediaDevices &&
      typeof MediaRecorder !== 'undefined',
    )
  }
  getSnapshot = () => this.snapshot
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  private update(change: Partial<RecorderSnapshot>) {
    this.snapshot = { ...this.snapshot, ...change }
    this.listeners.forEach((listener) => listener())
  }
  private duration() {
    return (
      this.snapshot.accumulatedMs +
      (this.snapshot.startedAt === undefined ? 0 : performance.now() - this.snapshot.startedAt)
    )
  }
  private releaseCapture() {
    this.capture?.dispose()
    this.capture = undefined
    this.recorder = undefined
    this.update({ previewStream: undefined })
  }

  async start(options: RecorderOptions, sources: DesktopCaptureSource[]) {
    if (!['idle', 'error'].includes(this.snapshot.status) || this.sessionId) return
    this.update({
      status: 'starting',
      error: undefined,
      warning: undefined,
      lastSaved: undefined,
      accumulatedMs: 0,
      canRetry: false,
    })
    try {
      this.sessionId = await getRecorderApi().beginRecording()
      this.capture = await createCapture(options, sources)
      for (const transform of this.transforms) this.capture = await transform(this.capture)
      const mimeType = [
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9,opus',
        'video/webm',
      ].find((type) => MediaRecorder.isTypeSupported(type))
      if (!mimeType) throw new Error('This system does not support WebM recording.')
      const recorder = new MediaRecorder(this.capture.stream, {
        mimeType,
        videoBitsPerSecond: options.quality === 'compact' ? 1_500_000 : options.quality === 'balanced' ? 3_000_000 : 6_000_000,
      })
      this.recorder = recorder
      this.chunks = []
      this.writeFailed = false
      recorder.ondataavailable = (event) => {
        if (event.data.size) {
          this.chunks.push(event.data)
          void this.flush()
        }
      }
      recorder.onerror = () => {
        this.update({ warning: 'Capture ended unexpectedly. Saving the video captured so far.' })
        this.stop()
      }
      recorder.onstop = () => {
        this.update({ accumulatedMs: this.duration(), startedAt: undefined, status: 'saving' })
        this.releaseCapture()
        void this.finish()
      }
      this.capture.stream
        .getVideoTracks()
        .forEach((track) => track.addEventListener('ended', () => this.stop(), { once: true }))
      recorder.start(1000)
      this.update({
        status: 'recording',
        startedAt: performance.now(),
        previewStream: this.capture.stream,
        warning: this.capture.warnings.join(' ') || undefined,
      })
    } catch (error) {
      this.releaseCapture()
      if (this.sessionId) {
        try {
          await getRecorderApi().cancelRecording(this.sessionId)
          this.sessionId = undefined
        } catch {
          this.update({ canRetry: true })
        }
      }
      this.update({ status: 'error', error: errorMessage(error) })
    }
  }

  pause = () => {
    if (this.recorder?.state !== 'recording' || this.snapshot.status !== 'recording') return
    this.recorder.pause()
    this.update({ accumulatedMs: this.duration(), startedAt: undefined, status: 'paused' })
  }
  resume = () => {
    if (this.recorder?.state !== 'paused' || this.snapshot.status !== 'paused') return
    this.recorder.resume()
    this.update({ startedAt: performance.now(), status: 'recording' })
  }
  stop = () => {
    if (!this.recorder || this.recorder.state === 'inactive' || this.snapshot.status === 'saving')
      return
    this.update({ accumulatedMs: this.duration(), startedAt: undefined, status: 'saving' })
    this.recorder.stop()
  }

  private flush(): Promise<void> {
    if (this.writing) return this.writing
    if (this.writeFailed) return Promise.resolve()
    this.writing = (async () => {
      while (this.chunks.length && this.sessionId) {
        await getRecorderApi().appendRecording(this.sessionId, await this.chunks[0].arrayBuffer())
        this.chunks.shift()
      }
    })()
      .catch((error) => {
        this.writeFailed = true
        this.update({ error: errorMessage(error), canRetry: true })
        this.stop()
      })
      .finally(() => {
        this.writing = undefined
      })
    return this.writing
  }

  private async finish() {
    await this.flush()
    if (this.writeFailed) {
      this.update({ status: 'error', canRetry: true })
      return
    }
    try {
      if (!this.sessionId) throw new Error('Recording session is unavailable.')
      const entry = await getRecorderApi().finishRecording(
        this.sessionId,
        this.snapshot.accumulatedMs,
      )
      this.sessionId = undefined
      this.update({ status: 'idle', canRetry: false, error: undefined, lastSaved: entry })
    } catch (error) {
      this.update({ status: 'error', canRetry: true, error: errorMessage(error) })
    }
  }

  retrySave = async () => {
    if (!this.snapshot.canRetry || this.snapshot.status !== 'error') return
    this.writeFailed = false
    this.update({ status: 'saving', error: undefined })
    await this.finish()
  }
  discard = async () => {
    if (!this.snapshot.canRetry || this.snapshot.status !== 'error') return
    this.update({ status: 'saving' })
    try {
      if (this.sessionId) await getRecorderApi().cancelRecording(this.sessionId)
      this.sessionId = undefined
      this.chunks = []
      this.update({ status: 'idle', canRetry: false, accumulatedMs: 0, error: undefined })
    } catch (error) {
      this.update({ status: 'error', error: errorMessage(error) })
    }
  }
}
