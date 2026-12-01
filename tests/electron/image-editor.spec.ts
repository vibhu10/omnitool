import { test, expect, _electron as electron } from '@playwright/test'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

test('image editor crops manually and saves the exact live compression preview', async () => {
  const directory = test.info().outputPath('workspace')
  await mkdir(directory, { recursive: true })
  const executablePath = process.env.OMNITOOL_ELECTRON_EXECUTABLE
  const env = { ...process.env, OMNITOOL_TEST_DATA: directory }
  Reflect.deleteProperty(env, 'ELECTRON_RUN_AS_NODE')
  const args = executablePath ? ['--workspace-dir=' + directory] : ['.']
  const app = await electron.launch({ executablePath, args, env })

  try {
    const page = await app.firstWindow()
    const command = process.platform === 'darwin' ? 'Meta' : 'Control'
    await page.keyboard.press(command + '+K')
    const search = page.getByRole('combobox', { name: 'Search OmniTool' })
    await search.fill('File Studio')
    await search.press('Enter')
    await expect(page.getByRole('heading', { name: 'File Studio' })).toBeVisible()

    const photo = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 480
      const ctx = canvas.getContext('2d')!
      const pixels = ctx.createImageData(canvas.width, canvas.height)
      let state = 7
      for (let index = 0; index < pixels.data.length; index += 4) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        pixels.data[index] = state >>> 24
        pixels.data[index + 1] = (state >>> 16) & 255
        pixels.data[index + 2] = (state >>> 8) & 255
        pixels.data[index + 3] = 255
      }
      ctx.putImageData(pixels, 0, 0)
      return canvas.toDataURL()
    })
    const source = path.join(directory, 'Photo.png')
    await writeFile(source, Buffer.from(photo.split(',')[1], 'base64'))
    await page.getByLabel('Choose File Studio files').setInputFiles(source)
    await page.getByRole('button', { name: 'Manual crop' }).click()

    const crop = page.locator('.image-crop-selection')
    await crop.scrollIntoViewIfNeeded()
    const area = await crop.boundingBox()
    if (!area) throw new Error('Manual crop selection did not render.')
    await page.keyboard.down('Shift')
    await page.mouse.move(area.x + area.width * 0.25, area.y + area.height * 0.25)
    await page.mouse.down()
    await page.mouse.move(area.x + area.width * 0.75, area.y + area.height * 0.75, { steps: 7 })
    await page.mouse.up()
    await page.keyboard.up('Shift')
    const cropWidth = Number(await page.getByRole('spinbutton', { name: 'Crop width' }).inputValue())
    expect(cropWidth).toBeGreaterThan(315)
    expect(cropWidth).toBeLessThan(325)
    await page.getByRole('button', { name: 'Apply crop' }).click()
    const imageWidth = page.getByRole('spinbutton', { name: 'Image width' })
    await expect(imageWidth).toHaveValue(String(cropWidth))
    await page.getByRole('button', { name: 'Undo image edit' }).click()
    await expect(imageWidth).toHaveValue('640')
    await page.getByRole('button', { name: 'Redo image edit' }).click()
    await expect(imageWidth).toHaveValue(String(cropWidth))

    await page.getByRole('combobox', { name: 'Output format' }).selectOption('jpg')
    const quality = page.getByRole('slider', { name: 'Output quality' })
    const estimate = page.getByLabel('Output image size')
    await quality.press('End')
    await expect(estimate).toBeVisible()
    const highest = Number(await estimate.getAttribute('data-bytes'))
    await quality.press('Home')
    await expect.poll(async () => Number(await estimate.getAttribute('data-bytes'))).toBeLessThan(highest)
    await quality.press('End')
    await page.getByRole('checkbox', { name: 'Compress to target size' }).check()
    await page.getByRole('spinbutton', { name: 'Target size in KB' }).fill('7')
    await page.getByRole('button', { name: 'Prepare image' }).click()
    const estimated = Number(await estimate.getAttribute('data-bytes'))
    expect(estimated).toBeGreaterThan(0)
    expect(estimated).toBeLessThanOrEqual(7 * 1024)

    const destination = path.join(directory, 'compressed.jpg')
    await app.evaluate(({ dialog }, name) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: name })
    }, destination)
    await page.getByRole('button', { name: 'Save Photo-edited.jpg' }).click()
    await expect.poll(async () => (await stat(destination).catch(() => undefined))?.size).toBe(estimated)
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((window) => window.destroy())).catch(() => undefined)
    await app.close()
  }
})
