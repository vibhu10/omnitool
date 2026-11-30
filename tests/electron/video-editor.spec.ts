import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'

const require = createRequire(import.meta.url)
const run = (binary: string, args: string[]) => new Promise<string>((resolve, reject) => {
  const child = spawn(binary, args, { shell: false, windowsHide: true })
  let output = ''
  let error = ''
  child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString() })
  child.stderr.on('data', (chunk: Buffer) => { error = (error + chunk.toString()).slice(-4000) })
  child.on('error', reject)
  child.on('close', (code) => code === 0 ? resolve(output) : reject(new Error(error)))
})

test('video studio previews an imported clip, trims, adds text and an image, then exports a new MP4', async () => {
  const root = path.resolve(os.tmpdir())
  const directory = await fs.mkdtemp(path.join(root, 'omnitool-video-studio-'))
  if (path.dirname(directory) !== root) throw new Error('Unexpected video test directory')
  const ffmpeg = require('ffmpeg-static') as string
  const ffprobe = require('@derhuerst/ffprobe-static') as string
  const fixture = path.join(directory, 'original.mp4')
  const image = path.join(directory, 'logo.png')
  const destination = path.join(directory, 'edited.mp4')
  await run(ffmpeg, ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=15:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', fixture])
  await run(ffmpeg, ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=64x64', '-frames:v', '1', image])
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
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: paths.destination })
    }, { fixture, destination })
    await page.getByRole('button', { name: 'Import video to edit', exact: true }).click()
    const editor = page.getByRole('dialog', { name: 'Video editor', exact: true })
    await expect(editor).toBeVisible()
    await expect.poll(() => editor.locator('video').evaluate((element) => (element as HTMLVideoElement).videoWidth)).toBe(640)
    await editor.getByRole('spinbutton', { name: 'Clip start', exact: true }).fill('0.5')
    await editor.getByRole('spinbutton', { name: 'Clip end', exact: true }).fill('2.5')
    await editor.getByRole('button', { name: 'Text', exact: true }).click()
    await editor.getByRole('button', { name: 'Add text', exact: true }).click()
    await editor.getByRole('textbox', { name: 'Video overlay text', exact: true }).fill("Caption: 100% 'local'")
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
    await editor.getByRole('button', { name: 'Close video editor', exact: true }).click()
    await expect(editor).not.toBeVisible()
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((window) => window.destroy())).catch(() => undefined)
    await app.close()
    await fs.rm(directory, { recursive: true, force: true })
  }
})
