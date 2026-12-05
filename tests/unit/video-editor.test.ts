import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { buildVideoFilters, validateVideoEdit } from '../../electron/features/video-editor/edit'
import { timelineDuration, timelineOffsets, transitionDuration } from '../../src/features/video-editor/timeline'
import type { VideoEditRequest, VideoSource } from '../../src/shared/types/video-editor'
import { usesProVideoEffects, videoTransitionOptions } from '../../src/shared/types/video-editor'
import { clipPlaybackAt, poseAt, sourceTimeAt } from '../../src/features/video-editor/clip-timing'

const source: VideoSource = { id: 'video-source', name: 'fixture.mp4', url: 'omni-video://source/video-source', duration: 6, width: 320, height: 180, hasAudio: true, size: 1 }
const edit: VideoEditRequest = { jobId: 'video-job', sourceId: source.id, segments: [{ start: 0, end: 1 }, { start: 3, end: 5 }], overlays: [], rotation: 0, crop: { x: 0, y: 0, width: 100, height: 100 }, resolution: 'original', volume: 0.5, format: 'mp4' }
const secondVideo: VideoSource = { ...source, id: 'second-video', name: 'square.mp4', width: 128, height: 128, hasAudio: false }
const music: VideoSource = { ...source, id: 'music', name: 'music.wav', kind: 'audio', width: 0, height: 0 }
const mixedEdit: VideoEditRequest = {
  ...edit,
  segments: [
    { start: 0, end: 1.6, transition: { kind: 'crossfade', duration: 0.4 } },
    { sourceId: secondVideo.id, start: 0, end: 1.4 },
    { start: 3, end: 4, speed: 2, transition: { kind: 'wipe-left', duration: 1 } },
  ],
  frameRate: 30,
  soundtracks: [{ id: 'track', sourceId: music.id, start: 0.2, end: 1.5, offset: 1.1, volume: 0.4, fadeIn: 0.1, fadeOut: 0.15 }],
}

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
    { ...edit, segments: [{ start: 0, end: 1, motion: { kind: 'pan-left', scale: 100 } }] },
    { ...edit, segments: [{ start: 0, end: 1, look: { kind: 'wrong', strength: 1 } }] },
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

test('speed ramps round-trip playhead positions and retain their timing when cut', () => {
  const clip = validateVideoEdit({ ...edit, segments: [{ start: 0.2, end: 5.2, speedCurve: [0.5, 1, 2, 0.8] }] }, source).segments[0]
  for (const time of [0.2, 0.56, 1, 1.75, 2.86, 3.4, 4.93, 5.2]) {
    assert.ok(Math.abs(sourceTimeAt(clip, clipPlaybackAt(clip, time).time) - time) < 1e-8)
  }
  const halves = [{ ...clip, end: 2.71 }, { ...clip, start: 2.71 }]
  assert.ok(Math.abs(timelineDuration([clip]) - timelineDuration(halves)) < 1e-8)
  assert.throws(() => validateVideoEdit({ ...edit, segments: [{ ...clip, speedCurve: [0.2, 1, 2, 3] }] }, source), /speed curve point/)
})

test('overlap and soundtrack validation share the reduced timeline duration', () => {
  const known = [secondVideo, music]
  const request = validateVideoEdit(mixedEdit, source, known)
  assert.equal(transitionDuration(request.segments, 0), 0.4)
  assert.equal(transitionDuration(request.segments, 2), 0)
  assert.deepEqual(timelineOffsets(request.segments).map((time) => Number(time.toFixed(1))), [0, 1.2, 2.6])
  assert.ok(Math.abs(timelineDuration(request.segments) - 3.1) < 0.001)
  const mixed = buildVideoFilters(request, source, [], undefined, known)
  assert.match(mixed.filter, /xfade=transition=fade:duration=0\.4:offset=1\.2/)
  assert.match(mixed.filter, /acrossfade=d=0\.4/)
  assert.match(mixed.filter, /\[2:a:0\]atrim=start=0\.2:end=1\.5/)
  assert.match(mixed.filter, /adelay=52800S:all=1/)
  assert.match(mixed.filter, /amix=inputs=2/)
  const muted = buildVideoFilters({ ...request, volume: 0 }, source, [], undefined, known)
  assert.equal(muted.audio, true)
  assert.doesNotMatch(muted.filter, /\[0:a:0\]/)
  const track = request.soundtracks![0]
  assert.throws(() => validateVideoEdit({ ...request, soundtracks: [track, track] }, source, known), /unique/)
  assert.throws(() => validateVideoEdit({ ...request, soundtracks: [{ ...track, sourceId: source.id }] }, source, known), /audio clip/)
  assert.throws(() => validateVideoEdit({ ...request, segments: [{ sourceId: music.id, start: 0, end: 1 }] }, source, known), /timeline clip/)
  assert.throws(() => validateVideoEdit({ ...request, segments: [{ start: 0, end: 1, transition: { kind: 'crossfade', duration: -1 } }] }, source, known), /transition duration/)
})

test('native video export cuts, combines, captions, crops and preserves audio', { timeout: 60_000 }, async (t) => {
  const suffix = process.platform === 'win32' ? '.exe' : ''
  const ffmpeg = path.resolve('.cache/media/bin/ffmpeg' + suffix)
  const ffprobe = path.resolve('.cache/media/bin/ffprobe' + suffix)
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

  const square = path.join(directory, 'square.mp4')
  const soundtrack = path.join(directory, 'tone.wav')
  await run(ffmpeg, ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=128x128:r=24:d=2', '-an', '-c:v', 'libx264', square])
  await run(ffmpeg, ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'sine=frequency=880:duration=2', soundtrack])
  const inputs = [secondVideo, music]
  const soundtrackRequest = validateVideoEdit({ ...mixedEdit, volume: 0 }, source, inputs)
  const crossfade = buildVideoFilters(soundtrackRequest, source, [], undefined, inputs)
  const mixedOutput = path.join(directory, 'transition.mp4')
  await run(ffmpeg, ['-hide_banner', '-y', '-filter_complex_threads', '1', '-i', input, '-i', square, '-i', soundtrack, '-filter_complex', crossfade.filter, '-map', '[video]', '-map', '[audio]', '-c:v', 'libx264', '-c:a', 'aac', mixedOutput])
  const mixedMetadata = JSON.parse(await run(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', mixedOutput])) as { format: { duration: string }; streams: { codec_type: string; width?: number; avg_frame_rate?: string }[] }
  assert.ok(Math.abs(Number(mixedMetadata.format.duration) - 3.1) < 0.15)
  assert.equal(mixedMetadata.streams.find((stream) => stream.codec_type === 'video')?.width, 320)
  assert.equal(mixedMetadata.streams.find((stream) => stream.codec_type === 'video')?.avg_frame_rate, '30/1')
  const pcm = path.join(directory, 'mixed.pcm')
  await run(ffmpeg, ['-hide_banner', '-y', '-i', mixedOutput, '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 's16le', pcm])
  const outputAudio = await fs.readFile(pcm)
  const peak = (start: number, end: number) => {
    let maximum = 0
    for (let i = Math.floor(start * 48000) * 2; i < Math.floor(end * 48000) * 2; i += 2)
      maximum = Math.max(maximum, Math.abs(outputAudio.readInt16LE(i)))
    return maximum
  }
  assert.ok(peak(0.2, 0.8) < 10, 'Expected silence before the offset. Peak was ' + peak(0.2, 0.8))
  assert.ok(peak(1.3, 1.6) > 100, 'The backing track contains audible samples after its offset')

  const sequence = validateVideoEdit({
    ...mixedEdit,
    segments: [
      { ...mixedEdit.segments[0], transition: { kind: 'dip-black', duration: 0.3 } },
      { ...mixedEdit.segments[1], transition: { kind: 'wipe-left', duration: 0.25 } },
      mixedEdit.segments[2],
    ],
  }, source, inputs)
  const withClipAudio = buildVideoFilters(sequence, source, [], undefined, inputs)
  await run(ffmpeg, ['-hide_banner', '-y', '-filter_complex_threads', '1', '-i', input, '-i', square, '-i', soundtrack, '-filter_complex', withClipAudio.filter, '-map', '[video]', '-map', '[audio]', '-c:v', 'libx264', '-c:a', 'aac', mixedOutput])
  const composedDuration = Number(await run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mixedOutput]))
  assert.ok(Math.abs(composedDuration - withClipAudio.duration) < 0.15)

  const creative = validateVideoEdit({
    ...edit, volume: 0, segments: [
      { start: 0, end: 1.5, motion: { kind: 'zoom-in', scale: 1.4 }, look: { kind: 'mono', strength: 1 },
        transition: { kind: 'iris-open', duration: 0.25 } },
      { sourceId: secondVideo.id, start: 0, end: 1.5, motion: { kind: 'ken-burns', scale: 1.2, duration: 1 } },
    ],
  }, source, [secondVideo])
  assert.equal(usesProVideoEffects(captioned), false)
  assert.equal(usesProVideoEffects(creative), true)
  const creativeOutput = path.join(directory, 'motion.mp4')
  const animated = buildVideoFilters(creative, source, [], undefined, [secondVideo])
  assert.match(animated.filter, /zoompan=/)
  assert.match(animated.filter, /saturation=0/)
  assert.match(animated.filter, /xfade=transition=circleopen/)
  await run(ffmpeg, ['-hide_banner', '-y', '-filter_complex_threads', '1', '-i', input, '-i', square,
    '-filter_complex', animated.filter, '-map', '[video]', '-c:v', 'libx264', creativeOutput])
  const length = Number(await run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', creativeOutput]))
  assert.ok(Math.abs(length - 2.75) < 0.15)

  const advanced = validateVideoEdit({
    ...edit, overlays: captioned.overlays.map((overlay) => ({ ...overlay, animation: { enter: 'slide-up', exit: 'fade', duration: 0.4 },
      tracking: [{ time: 0.2, x: 28, y: 50 }, { time: 0.85, x: 40, y: 47 }, { time: 1.3, x: 45, y: 50 }],
    })),
    images: imageRequest.images!.map((image) => ({ ...image, animation: { enter: 'slide-left', exit: 'slide-right', duration: 0.25 } })),
    videoLayers: [{ id: 'pip', name: secondVideo.name, sourceId: secondVideo.id, x: 92, y: 8, width: 32, opacity: 1,
      start: 0.5, end: 1.5, inPoint: 0.3, animation: { enter: 'fade', duration: 0.2 } }],
    segments: [
      { start: 0, end: 2.7, speedCurve: [0.7, 1.4, 1.1, 2], keyframes: [
        { time: 0, x: 50, y: 50, scale: 1, rotation: 0, easing: 'ease-in' },
        { time: 1.5, x: 65, y: 65, scale: 1.5, rotation: 12, easing: 'hold' },
        { time: 2.5, x: 40, y: 55, scale: 1.2, rotation: -5, easing: 'linear' },
      ], effect: { kind: 'negative', strength: 0.4 }, transition: { kind: 'curtain-open', duration: 0.3 } },
      { ...edit.segments[1], effect: { kind: 'sepia', strength: 0.5 } },
    ],
  }, source, [secondVideo])
  const frames = advanced.segments[0].keyframes!
  assert.equal(poseAt(frames, 0.75).scale, 1.125)
  assert.equal(poseAt(frames, 2).rotation, 12)
  assert.equal(poseAt(frames, 2.5).rotation, -5)
  assert.throws(() => validateVideoEdit({ ...advanced, segments: [{ ...advanced.segments[0], keyframes: [frames[0], frames[0]] }] }, source, [secondVideo]), /ordered/)
  assert.equal(usesProVideoEffects({ segments: [{ start: 0, end: 3, keyframes: frames }] }), false)
  assert.equal(usesProVideoEffects({ segments: edit.segments, videoLayers: advanced.videoLayers }), true)
  const composed = buildVideoFilters(advanced, source, [path.basename(textFile)], font, [secondVideo])
  const proOutput = path.join(directory, 'advanced.mp4')
  await run(ffmpeg, ['-hide_banner', '-y', '-filter_complex_threads', '1', '-i', input, '-i', square, '-loop', '1', '-i', logo, '-filter_complex', composed.filter,
    '-map', '[video]', '-map', '[audio]', '-c:v', 'libx264', '-c:a', 'aac', proOutput])
  const proLength = Number(await run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', proOutput]))
  assert.ok(Math.abs(proLength - composed.duration) < 0.15)
  const pixelFile = path.join(directory, 'pixel.rgb')
  await run(ffmpeg, ['-v', 'error', '-ss', '0.85', '-i', proOutput, '-vf', 'crop=2:2:260:40', '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', pixelFile])
  const [red, green, blue] = await fs.readFile(pixelFile)
  assert.ok(blue > 170 && red < 40 && green < 40, `The picture-in-picture is visible at its selected position (${[red, green, blue]})`)

  // Exercise every native transition name with the FFmpeg binary shipped in the app.
  for (const { kind } of videoTransitionOptions) {
    const request = { ...edit, volume: 0, segments: [{ start: 0, end: 0.3, transition: { kind, duration: 0.1 } }, { start: 0.35, end: 0.65 }] }
    const graph = buildVideoFilters(request, { ...source, width: 64, height: 48 }, [])
    await run(ffmpeg, ['-v', 'error', '-filter_complex_threads', '1', '-i', input, '-filter_complex', graph.filter, '-map', '[video]', '-f', 'null', '-'])
  }
})
