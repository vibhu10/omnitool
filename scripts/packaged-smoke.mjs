import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { _electron as electron, expect } from '@playwright/test'

const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const release = path.resolve(`release/${version}`)
const executablePath = path.resolve(process.argv[2] ?? path.join(release, 'win-unpacked', 'OmniTool.exe'))
const scratch = path.resolve('.cache', 'packaged-smoke')
await mkdir(scratch, { recursive: true })
const directory = await mkdtemp(path.join(scratch, 'workspace-'))
const temporary = path.join(scratch, 'temp')
await mkdir(temporary, { recursive: true })
const env = { ...process.env, TEMP: temporary, TMP: temporary }
Reflect.deleteProperty(env, 'ELECTRON_RUN_AS_NODE')
let app
try {
  app = await electron.launch({ executablePath, args: [`--workspace-dir=${directory}`], env })
  const page = await app.firstWindow()
  await page.setViewportSize({ width: 1440, height: 1000 })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.getByRole('heading', { name: 'Screen Recorder', exact: true }).last().waitFor()
  const metadata = await app.evaluate(({ app, BrowserWindow }) => {
    const preferences = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences()
    return { version: app.getVersion(), packaged: app.isPackaged, userData: app.getPath('userData'), sandbox: preferences.sandbox, isolated: preferences.contextIsolation, node: preferences.nodeIntegration }
  })
  assert.equal(metadata.version, version)
  assert.equal(metadata.packaged, true)
  assert.equal(metadata.userData, path.join(directory, 'user-data'))
  assert.equal(metadata.sandbox, true)
  assert.equal(metadata.isolated, true)
  assert.equal(metadata.node, false)
  assert.deepEqual(await page.evaluate(() => ({ bridge: !!window.omniTool, require: typeof window.require, ipc: typeof window.ipcRenderer })), { bridge: true, require: 'undefined', ipc: 'undefined' })
  const labels = ['Screen Recorder', 'PDF Tools', 'Color Picker', 'Website Inspector', 'Notes', 'Clipboard', 'Reminders', 'Settings', 'File Studio', 'Video Studio', 'Resume Builder']
  const navigation = page.getByRole('navigation', { name: 'Primary tools' })
  const toolMenu = page.getByRole('button', { name: 'All tools', exact: true })
  await toolMenu.click()
  assert.equal(await navigation.getByRole('button').count(), labels.length)
  await page.getByRole('button', { name: 'Close tool menu' }).click()
  for (const label of labels) {
    await toolMenu.click()
    await navigation.getByRole('button', { name: new RegExp(label) }).click()
    await page.getByRole('heading', { name: label, exact: true }).last().waitFor()
  }
  await toolMenu.click()
  await navigation.getByRole('button', { name: /Screen Recorder/ }).click()
  await page.keyboard.press('F1')
  const shortcuts = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(shortcuts).toBeVisible()
  await shortcuts.getByRole('button', { name: 'Close shortcuts' }).click()
  await expect(shortcuts).not.toBeVisible()
  const screenCount = await page.evaluate(async () => (await window.omniTool.screenRecorder.listSources('screen')).length)
  assert.ok(screenCount >= 1, 'The packaged app must list at least one screen')
  const capabilities = await page.evaluate(() => window.omniTool.screenRecorder.getCapabilities())
  await expect(page.getByRole('button', { name: 'Start recording', exact: true })).toBeEnabled({ timeout: 30_000 })
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => {
    window.scrollTo(0, 0)
    for (const element of document.querySelectorAll('*')) {
      if (element instanceof HTMLElement && (element.scrollTop || element.scrollLeft)) element.scrollTo(0, 0)
    }
  })
  await page.screenshot({ path: path.join(release, 'OmniTool-Windows-preview.png'), fullPage: true, animations: 'disabled', mask: [page.locator('.preview-stage img')] })
  assert.deepEqual(errors, [])
  await writeFile(path.join(release, 'packaged-smoke.json'), JSON.stringify({ passed: true, checkedAt: new Date().toISOString(), version, executablePath, tools: labels.length, keyboardHelp: true, screenCount, capabilities, sandbox: true, contextIsolation: true, nodeIntegration: false }, null, 2) + '\n')
  console.log(`Packaged OmniTool ${version}: ${labels.length} tools, ${screenCount} screen(s), sandbox and preload verified.`)
} finally {
  if (app) {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((window) => window.destroy())).catch(() => undefined)
    await app.close().catch(() => undefined)
  }
  // Delete only this invocation's new, verified temporary workspace.
  if (path.dirname(directory) !== scratch || !path.basename(directory).startsWith('workspace-')) throw new Error('Refusing unexpected temporary workspace path')
  await rm(directory, { recursive: true, force: true })
}
