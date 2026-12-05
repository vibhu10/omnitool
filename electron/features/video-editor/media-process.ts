import { spawn } from 'node:child_process'
import type { VideoSource } from '../../../src/shared/types/video-editor'

const mediaDemuxers = 'mov,matroska,webm,avi,mpegts,mpeg,mpegvideo,ogg,wav,mp3,aac,flac,aiff'
export const mediaReadOptions = ['-protocol_whitelist', 'file,pipe', '-format_whitelist', mediaDemuxers]
export type LocalVideoMedia = { path: string; info: VideoSource }

export function mediaInput(media: LocalVideoMedia) {
  return [...mediaReadOptions, ...(media.info.hasAlpha ? ['-c:v', 'libvpx-vp9'] : []), '-i', media.path]
}

export function mediaProcess(program: string, args: string[], cwd: string, signal: AbortSignal, pipeInput = false) {
  signal.throwIfAborted()
  const child = spawn(program, args, { cwd, signal, windowsHide: true, shell: false })
  let stderr = ''
  child.stderr.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-2400) })
  child.stdin.on('error', () => { /* Writes and process completion report failure to the caller. */ })
  if (!pipeInput) child.stdin.end()
  const done = new Promise<void>((resolve, reject) => {
    let failure: Error | undefined
    child.once('error', (error) => { failure = error })
    child.once('close', (code) => {
      if (signal.aborted) reject(signal.reason)
      else if (failure) reject(failure)
      else if (code === 0) resolve()
      else reject(new Error(stderr.trim().split(/\r?\n/).slice(-4).join(' ').slice(-900) || 'The media process stopped unexpectedly.'))
    })
  })
  void done.catch(() => undefined)
  return { child, done }
}

export async function runMediaProcess(program: string, args: string[], cwd: string, signal: AbortSignal) {
  const { child, done } = mediaProcess(program, args, cwd, signal)
  child.stdout.resume()
  await done
}

export async function* readFrames(stream: AsyncIterable<Buffer>, frameBytes: number) {
  const frame = Buffer.allocUnsafe(frameBytes)
  let used = 0
  for await (const chunk of stream) {
    let position = 0
    while (position < chunk.length) {
      const copied = chunk.copy(frame, used, position, position + frameBytes - used)
      used += copied
      position += copied
      if (used === frameBytes) {
        yield frame
        used = 0
      }
    }
  }
  if (used) throw new Error('A decoded video frame was incomplete.')
}
