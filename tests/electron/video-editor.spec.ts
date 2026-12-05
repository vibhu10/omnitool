import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'

const run = (binary: string, args: string[]) => new Promise<string>((resolve, reject) => {
  const child = spawn(binary, args, { shell: false, windowsHide: true })
  let output = ''
  let error = ''
  child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString() })
  child.stderr.on('data', (chunk: Buffer) => { error = (error + chunk.toString()).slice(-4000) })
  child.on('error', reject)
  child.on('close', (code) => code === 0 ? resolve(output) : reject(new Error(error)))
})

test('video studio edits and exports free projects, restores projects, and gates Pro exports', async () => {
  const root = path.resolve(os.tmpdir())
  const directory = await fs.mkdtemp(path.join(root, 'omnitool-video-studio-'))
  if (path.dirname(directory) !== root) throw new Error('Unexpected video test directory')
  const suffix = process.platform === 'win32' ? '.exe' : ''
  const ffmpeg = path.resolve('.cache/media/bin/ffmpeg' + suffix)
  const ffprobe = path.resolve('.cache/media/bin/ffprobe' + suffix)
  const fixture = path.join(directory, 'original.mp4')
  const image = path.join(directory, 'logo.png')
  const destination = path.join(directory, 'edited.mp4')
  const secondClip = path.join(directory, 'Second clip.mp4')
  const timelineOutput = path.join(directory, 'timeline.mp4')
  const project = path.join(directory, 'My project.omnitool-video')
  const audio = path.join(directory, 'Sound.wav')
  const audioOutput = path.join(directory, 'converted.mp3')
  const subtitle = path.join(directory, 'captions.srt')
  const subtitleOutput = path.join(directory, 'exported-captions.srt')
  await fs.writeFile(subtitle, '1\n00:00:00,100 --> 00:00:01,200\nImported subtitle\n')
  await run(ffmpeg, ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=15:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', fixture])
  await run(ffmpeg, ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=64x64', '-frames:v', '1', image])
  await run(ffmpeg, ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=200x320:r=24:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', secondClip])
  await run(ffmpeg, ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'sine=frequency=320:duration=1', audio])
  const original = await fs.readFile(fixture)
  const env = { ...process.env, OMNITOOL_TEST_DATA: directory }
  Reflect.deleteProperty(env, 'ELECTRON_RUN_AS_NODE')
  const executablePath = process.env.OMNITOOL_ELECTRON_EXECUTABLE
  const app = await electron.launch({
    executablePath,
    args: executablePath ? [`--workspace-dir=${directory}`] : ['.'],
    env,
  })
  try {
    const page = await app.firstWindow()
    await page.getByRole('heading', { name: 'Screen Recorder', exact: true }).last().waitFor()
    await app.evaluate(({ dialog }, paths) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.fixture] })
      dialog.showSaveDialog = async (_window, options?: Electron.SaveDialogOptions) => ({
        canceled: false, filePath: options?.defaultPath?.endsWith('subtitles.srt') ? paths.subtitleOutput : paths.destination,
      })
    }, { fixture, destination, subtitleOutput })
    await page.getByRole('button', { name: 'Import video to edit', exact: true }).click()
    const editor = page.getByRole('dialog', { name: 'Video editor', exact: true })
    await expect(editor).toBeVisible()
    await expect.poll(() => editor.locator('video').evaluate((element) => (element as HTMLVideoElement).videoWidth)).toBe(640)
    await editor.getByRole('spinbutton', { name: 'Clip start', exact: true }).fill('0.5')
    await editor.getByRole('spinbutton', { name: 'Clip end', exact: true }).fill('2.5')
    await editor.getByRole('button', { name: 'Text', exact: true }).click()
    await editor.getByRole('button', { name: 'Add text', exact: true }).click()
    await editor.getByRole('textbox', { name: 'Video overlay text', exact: true }).fill("Caption: 100% 'local'")
    await editor.getByLabel('Choose subtitle file', { exact: true }).setInputFiles(subtitle)
    await expect(editor.getByText('Imported 1 subtitle cues.', { exact: true })).toBeVisible()
    await editor.getByRole('button', { name: 'Export text as SRT', exact: true }).click()
    await expect(editor.getByText('Subtitles saved.', { exact: true })).toBeVisible()
    expect(await fs.readFile(subtitleOutput, 'utf8')).toContain('00:00:00,100 --> 00:00:01,200\nImported subtitle')
    await editor.getByRole('button', { name: 'Image', exact: true }).click()
    await editor.getByLabel('Choose video overlay image', { exact: true }).setInputFiles(image)
    await expect(editor.getByRole('button', { name: 'Edit image logo.png', exact: true })).toBeVisible()
    await page.screenshot({ path: 'test-results/video-studio.png', animations: 'disabled' })
    await editor.getByRole('button', { name: 'Export video', exact: true }).click()
    await expect(editor.getByText('Your video is ready', { exact: true })).toBeVisible({ timeout: 45_000 })
    const metadata = JSON.parse(await run(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', destination])) as { format: { duration: string }; streams: { codec_type: string; width?: number; height?: number }[] }
    expect(Math.abs(Number(metadata.format.duration) - 2)).toBeLessThan(0.2)
    expect(metadata.streams.find((stream) => stream.codec_type === 'video')?.width).toBe(640)
    expect(metadata.streams.some((stream) => stream.codec_type === 'audio')).toBe(true)
    expect(await fs.readFile(fixture)).toEqual(original)
    page.once('dialog', (dialog) => dialog.accept())
    await editor.getByRole('button', { name: 'Close video editor', exact: true }).click()
    await expect(editor).not.toBeVisible()

    await page.getByRole('button', { name: 'Video Studio', exact: true }).click()
    await app.evaluate(({ dialog }, paths) => {
      dialog.showOpenDialog = async (_window, options?: Electron.OpenDialogOptions) => ({ canceled: false, filePaths:
        options?.title === 'Open video project' ? [paths.project] :
        options?.title === 'Import music or voiceover' ? [paths.audio] : [paths.fixture, paths.secondClip],
      })
      dialog.showSaveDialog = async (_window, options?: Electron.SaveDialogOptions) => ({
        canceled: false, filePath: options?.title === 'Save video project' ? paths.project : paths.timelineOutput,
      })
    }, { fixture, secondClip, timelineOutput, audio, project })
    await page.getByRole('button', { name: 'Import videos', exact: true }).click()
    const timeline = page.locator('.video-timeline')
    await expect(timeline.getByRole('button')).toHaveCount(2)
    await page.getByRole('combobox', { name: 'Clip speed' }).selectOption('2')
    await page.getByRole('combobox', { name: 'Clip transition' }).selectOption('crossfade')
    await page.getByRole('button', { name: 'Import audio', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Select soundtrack Sound.wav' })).toBeVisible()
    await page.getByRole('spinbutton', { name: 'Audio timeline position' }).fill('1')
    await page.getByRole('button', { name: 'Mute video', exact: true }).click()
    await page.getByRole('button', { name: 'Save project', exact: true }).click()
    await expect(page.getByText('Project saved', { exact: true })).toBeVisible()
    expect(JSON.parse(await fs.readFile(project, 'utf8'))).toMatchObject({
      version: 1,
      edit: {
        segments: [{ speed: 2, transition: { kind: 'crossfade', duration: 0.5 } }, {}],
        soundtracks: [{ offset: 1, volume: 1 }],
        volume: 0,
      },
    })
    await page.getByRole('button', { name: 'Close video editor', exact: true }).click()
    await page.getByRole('button', { name: 'Open project', exact: true }).click()
    await expect(timeline.getByRole('button')).toHaveCount(2)
    await expect(page.getByRole('combobox', { name: 'Clip transition' })).toHaveValue('crossfade')
    await expect(timeline.getByRole('img', { name: 'Transition between clips 1 and 2' })).toBeVisible()
    await page.getByRole('button', { name: 'Select soundtrack Sound.wav' }).click()
    await expect(page.getByRole('spinbutton', { name: 'Audio timeline position' })).toHaveValue('1')
    await page.getByRole('button', { name: 'Play edited sequence', exact: true }).click()
    await expect(page.getByRole('slider', { name: 'Video playhead' })).toHaveValue('3.5', { timeout: 10_000 })
    await page.screenshot({ path: 'test-results/video-studio-project.png', animations: 'disabled' })
    await page.getByRole('button', { name: 'Export video', exact: true }).click()
    await expect(page.getByText('Your video is ready', { exact: true })).toBeVisible({ timeout: 45_000 })
    const joined = JSON.parse(await run(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', timelineOutput])) as typeof metadata
    expect(Math.abs(Number(joined.format.duration) - 3.5)).toBeLessThan(0.25)
    expect(joined.streams.filter((stream) => stream.codec_type === 'audio')).toHaveLength(1)

    await page.getByRole('button', { name: 'File Studio', exact: true }).click()
    await page.getByRole('button', { name: 'Convert', exact: true }).click()
    await page.getByLabel('Choose File Studio files').setInputFiles(audio)
    await page.getByRole('combobox', { name: 'Output format' }).selectOption('mp3')
    await page.getByRole('button', { name: 'Convert files' }).click()
    await app.evaluate(({ dialog }, paths) => {
      const previous = dialog.showSaveDialog
      dialog.showSaveDialog = async (window, options?: Electron.SaveDialogOptions) => {
        if (options?.defaultPath?.endsWith('.mp3')) return { canceled: false, filePath: paths.audio }
        return options ? previous(window as Electron.BaseWindow, options) : previous(window as Electron.SaveDialogOptions)
      }
    }, { audio: audioOutput })
    await page.getByRole('button', { name: 'Save Sound-converted.mp3', exact: true }).click()
    await expect.poll(() => fs.stat(audioOutput).then(() => true, () => false)).toBe(true)
    expect(await run(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', audioOutput])).toContain('mp3')
    await page.getByRole('button', { name: 'Video Studio', exact: true }).click()
    await expect(timeline.getByRole('button')).toHaveCount(2)
    await timeline.getByRole('button').first().click()
    await page.getByRole('button', { name: 'Effects', exact: true }).click()
    await page.getByRole('combobox', { name: 'Editable animation preset' }).selectOption('pop')
    await expect(page.getByLabel('Keyframe times').getByRole('button')).toHaveCount(3)
    await page.getByLabel('Keyframe times').getByRole('button').nth(1).click()
    await expect(page.getByRole('spinbutton', { name: 'Zoom (×)', exact: true })).toHaveValue('1.25')
    await page.getByRole('spinbutton', { name: 'Zoom (×)', exact: true }).fill('1.4')
    await expect(page.locator('[aria-label="Video editing preview"]')).toHaveCSS('transform', /matrix\(1\.4/)
    await page.getByRole('button', { name: 'Cut', exact: true }).click()
    await page.getByRole('combobox', { name: 'Clip transition' }).selectOption('slide-up')
    await page.getByRole('button', { name: 'Export video', exact: true }).click()
    await expect(page.getByText('Your video is ready', { exact: true })).toBeVisible({ timeout: 45_000 })
    await page.getByText('Speed ramp · Pro', { exact: true }).click()
    await page.getByRole('combobox', { name: 'Speed curve preset' }).selectOption('impact')
    await expect(page.getByRole('spinbutton', { name: 'One-third speed (×)', exact: true })).toHaveValue('2.8')
    await page.getByRole('button', { name: 'Image', exact: true }).click()
    const pipPicker = page.getByRole('combobox', { name: 'Add picture-in-picture' })
    await pipPicker.selectOption({ label: 'Second clip.mp4' })
    await expect(page.getByRole('button', { name: 'Edit picture-in-picture Second clip.mp4', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Save project', exact: true }).click()
    await expect(page.getByText('Project saved', { exact: true })).toBeVisible()
    expect(JSON.parse(await fs.readFile(project, 'utf8'))).toMatchObject({
      edit: { segments: [{ speedCurve: [1, 2.8, 0.35, 1], keyframes: [{}, { scale: 1.4 }, {}], transition: { kind: 'slide-up' } }, {}],
        videoLayers: [{ name: 'Second clip.mp4', width: 32 }] },
    })
    await page.getByRole('button', { name: 'Effects', exact: true }).click()
    await page.getByRole('combobox', { name: 'Clip motion' }).selectOption('zoom-in')
    await page.getByRole('combobox', { name: 'Clip color look' }).selectOption('mono')
    await expect(page.locator('[aria-label="Video editing preview"]')).toHaveCSS('filter', /saturate\(0\)/)
    await expect(page.getByText('Pro effects', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Export video', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('This edit uses OmniTool Pro')
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((window) => window.destroy())).catch(() => undefined)
    await app.close()
    await fs.rm(directory, { recursive: true, force: true })
  }
})

test('local video tools track a moving detail and save an alpha cutout', async () => {
  const root = path.resolve(os.tmpdir())
  const directory = await fs.mkdtemp(path.join(root, 'omnitool-video-assist-'))
  if (path.dirname(directory) !== root) throw new Error('Unexpected video test directory')
  const suffix = process.platform === 'win32' ? '.exe' : ''
  const ffmpeg = path.resolve('.cache/media/bin/ffmpeg' + suffix)
  const ffprobe = path.resolve('.cache/media/bin/ffprobe' + suffix)
  const input = path.join(directory, 'moving.mp4')
  const project = path.join(directory, 'Tracked.omnitool-video')
  const cutout = path.join(directory, 'Cutout.webm')
  const speech = process.env.OMNITOOL_SPEECH_TEST_SAMPLE
  await run(ffmpeg, ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'color=c=0x233244:s=320x180:r=24:d=12', '-f', 'lavfi', '-i',
    'testsrc2=s=72x56:r=24:d=12,drawgrid=w=13:h=11:t=2:c=white', ...(speech ? ['-i', speech] : []),
    '-filter_complex', '[0:v][1:v]overlay=x=56+18*t:y=54:shortest=1[video]', '-map', '[video]',
    ...(speech ? ['-map', '2:a:0', '-c:a', 'aac', '-shortest'] : ['-an']), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', input])
  const env = { ...process.env, OMNITOOL_TEST_DATA: directory }
  Reflect.deleteProperty(env, 'ELECTRON_RUN_AS_NODE')
  const executablePath = process.env.OMNITOOL_ELECTRON_EXECUTABLE
  const app = await electron.launch({ executablePath, args: executablePath ? [`--workspace-dir=${directory}`] : ['.'], env })
  try {
    const page = await app.firstWindow()
    await app.evaluate(({ dialog }, paths) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.input] })
      dialog.showSaveDialog = async (_window, options?: Electron.SaveDialogOptions) => ({ canceled: false,
        filePath: options?.title === 'Save person cutout' ? paths.cutout : paths.project })
    }, { input, project, cutout })
    await page.getByRole('button', { name: 'Import video to edit', exact: true }).click()
    const editor = page.getByRole('dialog', { name: 'Video editor', exact: true })
    await expect.poll(() => editor.getByLabel('Video editing preview').evaluate((element) => (element as HTMLVideoElement).videoWidth)).toBe(320)
    await editor.getByRole('button', { name: 'Text', exact: true }).click()
    await editor.getByRole('button', { name: 'Add text', exact: true }).click()
    await editor.getByRole('button', { name: 'Track motion', exact: true }).click()
    const trackingPoint = editor.getByRole('button', { name: 'Choose tracking point in the preview' })
    const preview = await trackingPoint.boundingBox()
    if (!preview) throw new Error('The tracking target is not visible')
    await trackingPoint.click({ position: { x: preview.width * 0.28, y: preview.height * 0.45 } })
    await expect(editor.getByRole('button', { name: 'Clear track', exact: true })).toBeVisible({ timeout: 20_000 })
    if (speech) {
      await editor.getByText('Automatic captions', { exact: true }).click()
      await editor.getByRole('button', { name: 'Generate captions', exact: true }).click()
      await expect(editor.getByText(/captions added/)).toBeVisible({ timeout: 45_000 })
    }
    await editor.getByRole('button', { name: 'Save project', exact: true }).click()
    await expect(editor.getByText('Project saved', { exact: true })).toBeVisible()
    const saved = JSON.parse(await fs.readFile(project, 'utf8')) as { edit: { overlays: { text: string; tracking?: { x: number }[] }[] } }
    const tracked = saved.edit.overlays[0].tracking!
    expect(tracked.length).toBeGreaterThan(3)
    expect(tracked.at(-1)!.x - tracked[0].x).toBeGreaterThan(4)
    if (speech) expect(saved.edit.overlays.map(({ text }) => text).join(' ')).toMatch(/Americans|country/i)
    await editor.getByRole('button', { name: 'Cutout', exact: true }).click()
    await editor.getByRole('spinbutton', { name: 'Source end (s)', exact: true }).fill('0.8')
    await editor.getByRole('button', { name: 'Remove background', exact: true }).click()
    await expect(editor.getByText('Cutout saved and added to source media.', { exact: true })).toBeVisible({ timeout: 45_000 })
    expect(await run(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream_tags=alpha_mode', '-of', 'csv=p=0', cutout])).toMatch(/1/)
    await editor.getByRole('button', { name: 'Add cutout as overlay', exact: true }).click()
    await expect(editor.getByRole('button', { name: 'Edit picture-in-picture Cutout.webm', exact: true })).toBeVisible()
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((window) => window.destroy())).catch(() => undefined)
    await app.close()
    await fs.rm(directory, { recursive: true, force: true })
  }
})
