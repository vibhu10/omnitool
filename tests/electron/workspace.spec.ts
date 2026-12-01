import { test, expect, _electron as electron } from '@playwright/test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument, PDFName } from 'pdf-lib'

test('desktop tools open and save PDFs, inspect a site, and persist workspace data', async () => {
  const testInfo = test.info()
  const directory = testInfo.outputPath('workspace')
  await mkdir(directory, { recursive: true })
  const fixture = path.join(directory, 'source.pdf')
  const destination = path.join(directory, 'edited.pdf')
  const document = await PDFDocument.create()
  document.addPage([300, 360]).drawText('Original PDF', { x: 25, y: 315 })
  const original = Buffer.from(await document.save())
  await writeFile(fixture, original)

  const server = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    response.end('<html><head><title>Fixture site</title><meta name="generator" content="WordPress 6.8"></head><body><h1>Fixture</h1></body></html>')
  })
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Test server has no port')

    const executablePath = process.env.OMNITOOL_ELECTRON_EXECUTABLE
    const env = { ...process.env, OMNITOOL_TEST_DATA: directory }
    Reflect.deleteProperty(env, 'ELECTRON_RUN_AS_NODE')
    const app = await electron.launch({
      executablePath,
      args: executablePath ? [`--workspace-dir=${directory}`] : ['.'],
      env,
    })
    try {
      const page = await app.firstWindow()
      const navigation = page.getByRole('navigation', { name: 'Primary tools' })
      const open = async (name: string) => {
        await page.getByRole('button', { name: 'All tools', exact: true }).click()
        await navigation.getByRole('button', { name }).click()
      }
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      await app.evaluate(({ dialog }, paths) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.fixture] })
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: paths.destination })
      }, { fixture, destination })

      await open('PDF Tools')
      await page.getByRole('button', { name: 'Open a PDF', exact: true }).click()
      await page.getByRole('button', { name: 'Edit text: Original PDF', exact: true }).click()
      await page.getByRole('textbox', { name: 'PDF replacement text' }).fill('Revised PDF')
      await page.getByRole('textbox', { name: 'PDF replacement text' }).press('Enter')
      await expect(page.getByRole('button', { name: 'Edit text: Revised PDF', exact: true })).toBeVisible()
      await page.getByRole('button', { name: 'Add text', exact: true }).click()
      await page.getByRole('img', { name: 'PDF page editor' }).click({ position: { x: 30, y: 85 } })
      await page.getByRole('textbox', { name: 'PDF text content' }).fill('Added by OmniTool')
      await page.getByRole('button', { name: 'Save edited PDF', exact: true }).click()
      await expect.poll(async () => readFile(destination).then(() => true, () => false)).toBe(true)
      const exported = await PDFDocument.load(await readFile(destination))
      expect(exported.getPageCount()).toBe(1)
      expect(exported.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'))).toBeDefined()
      expect(await readFile(fixture)).toEqual(original)
      await page.getByRole('button', { name: 'Library', exact: true }).click()
      const shelf = page.getByRole('button', { name: 'Open source.pdf', exact: true })
      await expect(shelf.locator('img')).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath('pdf-library.png'), animations: 'disabled' })
      await shelf.click()
      await expect(page.getByRole('button', { name: 'Edit text: Revised PDF', exact: true })).toBeVisible()

      await open('Website Inspector')
      await page.getByRole('textbox', { name: 'Website URL' }).fill(`http://127.0.0.1:${address.port}/`)
      await page.getByRole('button', { name: 'Inspect', exact: true }).click()
      await page.getByRole('tab', { name: 'Technologies', exact: true }).click()
      await expect(page.getByRole('tabpanel', { name: 'Technologies' }).getByText(/^WordPress/)).toBeVisible()
      await page.getByRole('tab', { name: 'Security', exact: true }).click()
      await expect(page.getByText('Page uses unencrypted HTTP', { exact: true })).toBeVisible()

      await open('Notes')
      await page.getByRole('button', { name: 'New note', exact: true }).click()
      await page.getByRole('textbox', { name: 'Note body' }).fill('Saved locally after navigation')
      await open('Settings')
      await page.getByRole('combobox', { name: 'Theme' }).selectOption('light')
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
      await open('Notes')
      await expect(page.getByRole('textbox', { name: 'Note body' })).toHaveValue('Saved locally after navigation')
      await expect.poll(async () => (await readFile(path.join(directory, 'workspace.json'), 'utf8')).includes('Saved locally after navigation')).toBe(true)
      expect(errors).toEqual([])
    } finally {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((window) => window.destroy())).catch(() => undefined)
      await app.close()
    }
  } finally {
    server.close()
  }
})
