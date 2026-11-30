import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { buildVideoFilters, validateVideoEdit } from '../../electron/features/video-editor/edit'
import type { VideoEditRequest, VideoSource } from '../../src/shared/types/video-editor'

const source: VideoSource = { id: 'video-source', name: 'fixture.mp4', url: 'omni-video://source/video-source', duration: 6, width: 320, height: 180, hasAudio: true, size: 1 }
const edit: VideoEditRequest = { jobId: 'video-job', sourceId: source.id, segments: [{ start: 0, end: 1 }, { start: 3, end: 5 }], overlays: [], rotation: 0, crop: { x: 0, y: 0, width: 100, height: 100 }, resolution: 'original', volume: 0.5, format: 'mp4' }

test('video editing validates timeline, crop, text and identifiers before encoding', () => {
  assert.deepEqual(validateVideoEdit(edit, source), edit)
  const bad = [
    { ...edit, sourceId: '../other' },
    { ...edit, jobId: 'job;rm' },
    { ...edit, segments: [] },
    { ...edit, segments: [{ start: 2, end: 1 }] },
    { ...edit, segments: [{ start: 0, end: Infinity }] },
    { ...edit, segments: [{ start: 0, end: 99 }] },
    { ...edit, crop: { x: 90, y: 0, width: 20, height: 100 } },
    { ...edit, volume: 5 },
    { ...edit, rotation: 13 },
    { ...edit, overlays: [{ id: 'text', text: 'Hello', x: 50, y: 50, start: 0, end: 4, fontSize: 32, color: 'red', background: true }] },
  ]
  for (const request of bad) assert.throws(() => validateVideoEdit(request, source))
})

test('cut and muted exports include only selected ranges and omit an audio map', () => {
  const output = buildVideoFilters({ ...edit, volume: 0 }, source, [])
  assert.equal(output.duration, 3)
  assert.equal(output.audio, false)
  assert.match(output.filter, /trim=start=0:end=1/)
  assert.match(output.filter, /trim=start=3:end=5/)
  assert.doesNotMatch(output.filter, /atrim|joinedAudio|volume=/)
})

test('native video export cuts, combines, captions, crops and preserves audio', { timeout: 60_000 }, async (t) => {
  const require = createRequire(import.meta.url)
  const ffmpeg = require('ffmpeg-static') as string
  const ffprobe = require('@derhuerst/ffprobe-static') as string
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "omnitool-video-edit-test-'s-"))
  t.after(async () => {
    if (path.dirname(directory) !== path.resolve(os.tmpdir())) throw new Error('Unexpected temporary directory')
    await fs.rm(directory, { recursive: true, force: true })
  })
  const run = (binary: string, args: string[]) => new Promise<string>((resolve, reject) => {
    const child = spawn(binary, args, { shell: false, windowsHide: true, cwd: directory })
    let output = ''
    let error = ''
    child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString() })
    child.stderr.on('data', (chunk: Buffer) => { error = (error + chunk.toString()).slice(-4000) })
    child.on('error', reject)
    child.on('close', (code) => code === 0 ? resolve(output) : reject(new Error(error)))
  })
  const input = path.join(directory, 'fixture.mp4')
  const output = path.join(directory, 'edited.mp4')
  await run(ffmpeg, ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=15:duration=6', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', input])
  const textFile = path.join(directory, 'caption.txt')
  await fs.writeFile(textFile, "Edited: 100% 'safe' [caption]", 'utf8')
  const captioned = validateVideoEdit({ ...edit, crop: { x: 10, y: 10, width: 80, height: 80 }, overlays: [{ id: 'caption', text: "Edited: 100% 'safe' [caption]", x: 50, y: 50, start: 0, end: 3, fontSize: 20, color: '#FFFFFF', background: true }] }, source)
  const fontCandidates = process.platform === 'win32' ? [path.join(process.env.WINDIR ?? 'C:\\Windows', 'Fonts', 'arial.ttf')] : process.platform === 'darwin' ? ['/System/Library/Fonts/Supplemental/Arial.ttf'] : ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf']
  let font: string | undefined
  for (const value of fontCandidates) { try { await fs.access(value); font = value; break } catch { /* Fontconfig fallback when no platform font exists. */ } }
  const graph = buildVideoFilters(captioned, source, [path.basename(textFile)], font)
  await run(ffmpeg, ['-hide_banner', '-y', '-i', input, '-filter_complex', graph.filter, '-map', '[video]', '-map', '[audio]', '-c:v', 'libx264', '-c:a', 'aac', output])
  const metadata = JSON.parse(await run(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', output])) as { format: { duration: string }; streams: { codec_type: string; width?: number; height?: number }[] }
  assert.ok(Math.abs(Number(metadata.format.duration) - 3) < 0.2)
  const video = metadata.streams.find((stream) => stream.codec_type === 'video')!
  assert.equal(video.width, 256)
  assert.equal(video.height, 144)
  assert.ok(metadata.streams.some((stream) => stream.codec_type === 'audio'))
  assert.ok((await fs.stat(input)).size > 0, 'Original video remains intact')
  const logo = path.join(directory, 'logo.png')
  await run(ffmpeg, ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'color=c=green:s=64x64', '-frames:v', '1', logo])
  const imageRequest = validateVideoEdit({ ...edit, volume: 0, images: [{ id: 'image-1', name: 'logo.png', dataUrl: `data:image/png;base64,${(await fs.readFile(logo)).toString('base64')}`, x: 50, y: 50, width: 20, start: 0, end: 3, opacity: 0.8 }] }, source)
  const imageGraph = buildVideoFilters(imageRequest, source, [])
  const imageOutput = path.join(directory, 'watermarked.webm')
  await run(ffmpeg, ['-hide_banner', '-y', '-i', input, '-loop', '1', '-i', logo, '-filter_complex', imageGraph.filter, '-map', '[video]', '-an', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', imageOutput])
  const imageMetadata = JSON.parse(await run(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', imageOutput])) as { format: { duration: string }; streams: { codec_type: string }[] }
  assert.ok(Math.abs(Number(imageMetadata.format.duration) - 3) < 0.2)
  assert.equal(imageMetadata.streams.some((stream) => stream.codec_type === 'audio'), false)
})
