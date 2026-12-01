import { test, expect, _electron as electron } from '@playwright/test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'

test('PDF system-open, desktop picking, shortcuts, and File Studio exports work from the new shell', async () => {
  const info = test.info()
  const directory = info.outputPath('workspace')
  await mkdir(directory, { recursive: true })
  const pdfPath = path.join(directory, 'Open with OmniTool.pdf')
  const pdf = await PDFDocument.create()
  pdf.addPage([400, 500]).drawText('Opened from the desktop', { x: 20, y: 440 })
  await writeFile(pdfPath, await pdf.save())

  const executablePath = process.env.OMNITOOL_ELECTRON_EXECUTABLE
  const env = { ...process.env, OMNITOOL_TEST_DATA: directory }
  Reflect.deleteProperty(env, 'ELECTRON_RUN_AS_NODE')
  const args = executablePath ? ['--workspace-dir=' + directory, pdfPath] : ['.', pdfPath]
  const app = await electron.launch({ executablePath, args, env })
  try {
    const page = await app.firstWindow()
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await expect(page.getByRole('button', { name: 'Edit text: Opened from the desktop' })).toBeVisible()
    await page.getByRole('button', { name: 'Library', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Open Open with OmniTool.pdf', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'PDF Size tools', exact: true }).click()
    await page.getByRole('button', { name: 'Use open PDF' }).click()
    await page.getByRole('button', { name: 'Resize pages', exact: true }).click()
    await page.getByRole('combobox', { name: 'PDF paper size' }).selectOption('A3')
    await page.getByRole('button', { name: 'Prepare PDF' }).click()
    const resizedPdf = path.join(directory, 'a3.pdf')
    await app.evaluate(({ dialog }, fileName) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: fileName })
    }, resizedPdf)
    await page.getByRole('button', { name: 'Save Open with OmniTool-resized.pdf', exact: true }).click()
    await expect.poll(async () => readFile(resizedPdf).then(() => true, () => false)).toBe(true)
    const a3 = (await PDFDocument.load(await readFile(resizedPdf))).getPage(0)
    expect(a3.getWidth()).toBeCloseTo(297 * 72 / 25.4, 1)
    expect(a3.getHeight()).toBeCloseTo(420 * 72 / 25.4, 1)

    const command = process.platform === 'darwin' ? 'Meta' : 'Control'
    await page.keyboard.press(command + '+3')
    await expect(page.getByRole('heading', { name: 'Color Picker' })).toBeVisible()
    const image = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 120
      canvas.height = 60
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#13a662'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      return canvas.toDataURL()
    })
    const png = path.join(directory, 'Sample.png')
    await writeFile(png, Buffer.from(image.split(',')[1], 'base64'))
    if (process.platform === 'win32') {
      await expect(page.getByText('Hold right-click to pick a color')).toBeVisible()
      await page.getByRole('button', { name: 'Pick from screen' }).click()
      await expect.poll(() => app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().length === 1 && BrowserWindow.getAllWindows()[0].isMinimized(),
      )).toBe(true)
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore())
      await page.getByRole('button', { name: 'Cancel picking' }).click()
      await expect(page.getByRole('button', { name: 'Pick from screen' })).toBeVisible()
    } else {
      await app.evaluate(({ desktopCapturer, nativeImage, screen }, data) => {
        desktopCapturer.getSources = async () => [{
          id: 'screen:fixture:0', name: 'Test screen', display_id: String(screen.getPrimaryDisplay().id),
          thumbnail: nativeImage.createFromDataURL(data), appIcon: nativeImage.createEmpty(),
        }]
      }, image)
      const selecting = app.waitForEvent('window')
      await page.getByRole('button', { name: 'Pick from screen' }).click()
      const overlay = await selecting
      await expect(overlay.locator('aside')).toBeVisible()
      await overlay.mouse.click(100, 100)
      await expect(page.getByRole('textbox', { name: 'Color value' })).toHaveValue('#13A662')
    }

    await page.keyboard.press(command + '+K')
    const search = page.getByRole('combobox', { name: 'Search OmniTool' })
    await expect(search).toBeFocused()
    await search.fill('compress')
    await search.press('Enter')
    await expect(page.getByRole('heading', { name: 'File Studio' })).toBeVisible()
    const fileInput = page.getByLabel('Choose File Studio files')
    await fileInput.setInputFiles(png)
    await page.getByRole('combobox', { name: 'Crop ratio' }).selectOption('square')
    await expect(page.getByRole('img', { name: 'Image preview' }).or(page.locator('canvas[aria-label="Image preview"]'))).toBeVisible()
    await page.getByRole('combobox', { name: 'Output format' }).selectOption('png')
    await page.getByRole('button', { name: 'Prepare image' }).click()
    const croppedFile = path.join(directory, 'crop.png')
    await app.evaluate(({ dialog }, fileName) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: fileName })
    }, croppedFile)
    await page.getByRole('button', { name: 'Save Sample-edited.png', exact: true }).click()
    await expect.poll(async () => (await readFile(croppedFile).catch(() => Buffer.alloc(30))).readUInt32BE(16)).toBe(60)

    await page.getByRole('button', { name: 'Convert', exact: true }).click()
    await page.getByRole('button', { name: 'Convert files' }).click()
    const converted = path.join(directory, 'converted.pdf')
    await app.evaluate(({ dialog }, fileName) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: fileName })
    }, converted)
    await page.getByRole('button', { name: 'Save Sample.pdf', exact: true }).click()
    await expect.poll(async () => readFile(converted).then(() => true, () => false)).toBe(true)
    expect((await PDFDocument.load(await readFile(converted))).getPageCount()).toBe(1)

    await page.getByRole('button', { name: 'Compress', exact: true }).click()
    await page.getByRole('combobox', { name: 'Output format' }).selectOption('zip')
    await fileInput.setInputFiles([png, pdfPath])
    await page.getByRole('button', { name: 'Compress files' }).click()
    const archived = path.join(directory, 'output.zip')
    await app.evaluate(({ dialog }, fileName) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: fileName })
    }, archived)
    await page.getByRole('button', { name: 'Save OmniTool-archive.zip', exact: true }).click()
    await expect.poll(async () => (await readFile(archived).catch(() => Buffer.alloc(30))).readUInt32LE()).toBe(0x04034b50)
    expect(errors).toEqual([])
    await page.screenshot({ path: info.outputPath('file-studio.png'), animations: 'disabled' })
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((window) => window.destroy())).catch(() => undefined)
    await app.close()
  }
})
