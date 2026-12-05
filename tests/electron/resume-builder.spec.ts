import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { PDFDocument } from 'pdf-lib'
import { emptyResume } from '../../src/shared/resume/document'

function wordFixture(text: string) {
  const name = Buffer.from('word/document.xml')
  const body = Buffer.from(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${
    text.split('\n').map((line) => '<w:p><w:r><w:t>' + line + '</w:t></w:r></w:p>').join('')
  }</w:body></w:document>`)
  const data = deflateRawSync(body)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50)
  local.writeUInt16LE(8, 8)
  local.writeUInt32LE(data.length, 18)
  local.writeUInt32LE(body.length, 22)
  local.writeUInt16LE(name.length, 26)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50)
  central.writeUInt16LE(8, 10)
  central.writeUInt32LE(data.length, 20)
  central.writeUInt32LE(body.length, 24)
  central.writeUInt16LE(name.length, 28)
  const trailer = Buffer.alloc(22)
  trailer.writeUInt32LE(0x06054b50)
  trailer.writeUInt16LE(1, 8)
  trailer.writeUInt16LE(1, 10)
  trailer.writeUInt32LE(central.length + name.length, 12)
  trailer.writeUInt32LE(local.length + name.length + data.length, 16)
  return Buffer.concat([local, name, data, central, name, trailer])
}

test('resume templates, local draft, PDF export, and Word/PDF feedback work in the desktop app', async () => {
  const root = path.resolve(os.tmpdir())
  const directory = await fs.mkdtemp(path.join(root, 'omnitool-resume-'))
  if (path.dirname(directory) !== root) throw new Error('Unexpected resume test directory.')
  const output = path.join(directory, 'resume.pdf')
  const word = path.join(directory, 'previous.docx')
  await fs.writeFile(word, wordFixture('Rhea Sen\nDesigner\nExperience\nImproved a support handoff.\nSkills\nResearch and testing'))
  const env = { ...process.env, OMNITOOL_TEST_DATA: directory }
  Reflect.deleteProperty(env, 'ELECTRON_RUN_AS_NODE')
  const executablePath = process.env.OMNITOOL_ELECTRON_EXECUTABLE
  const app = await electron.launch({ executablePath, env, args: executablePath ? [`--workspace-dir=${directory}`] : ['.'] })
  try {
    const page = await app.firstWindow()
    const openResume = async () => {
      await page.getByRole('button', { name: 'All tools', exact: true }).click()
      await page.getByRole('navigation', { name: 'Primary tools' }).getByRole('button', { name: /Resume Builder/ }).click()
      await page.getByRole('heading', { name: 'Resume Builder', exact: true }).last().waitFor()
    }
    await openResume()
    const preview = page.getByRole('complementary', { name: 'Resume preview' })
    await expect(preview.getByText('Sample preview', { exact: true })).toBeVisible()
    await expect(preview.getByRole('heading', { name: 'Jordan Mehta', exact: true })).toBeVisible()
    await expect(page.getByText('120 designs', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Use template', exact: true }).click()
    await page.getByRole('textbox', { name: 'Full name' }).fill('Nisha Sen')
    await page.getByRole('textbox', { name: 'Target title' }).fill('Product Designer')
    await page.getByRole('textbox', { name: 'Contact and links' }).fill('Pune · nisha@example.test\nPortfolio available on request')
    await page.getByRole('textbox', { name: 'Professional summary' }).fill('Designs accessible customer workflows and tests improvements with research.')
    await page.getByRole('button', { name: 'Add position' }).click()
    const experience = page.getByRole('group', { name: 'Experience 1', exact: true })
    await experience.getByRole('textbox', { name: 'Title' }).fill('Product Designer')
    await experience.getByRole('textbox', { name: 'Employer' }).fill('River Studio')
    await experience.getByRole('textbox', { name: 'Dates' }).fill('2021 – 2026')
    await experience.getByRole('textbox', { name: 'Details' }).fill('Reduced support requests by 24%.\nBuilt a reusable component library.')
    await page.getByRole('button', { name: 'Add education', exact: true }).click()
    const education = page.getByRole('group', { name: 'Education 1', exact: true })
    await education.getByRole('textbox', { name: 'Title' }).fill('Bachelor of Design')
    await education.getByRole('textbox', { name: 'School' }).fill('Central Design School')
    await page.getByRole('button', { name: 'Add project', exact: true }).click()
    const project = page.getByRole('group', { name: 'Projects 1', exact: true })
    await project.getByRole('textbox', { name: 'Title' }).fill('Library Access')
    await project.getByRole('textbox', { name: 'Details' }).fill('Prototyped a mobile booking flow.')
    await page.getByRole('textbox', { name: 'Skills', exact: true }).fill('Prototyping, Figma, usability testing')
    await page.getByRole('button', { name: 'Templates', exact: true }).click()
    const qa = path.resolve('test-results/resume-qa')
    await fs.mkdir(qa, { recursive: true })
    await page.screenshot({ path: path.join(qa, 'gallery.png'), animations: 'disabled' })
    const exportTemplate = async (label: string, pdf: string, filename: string) => {
      const template = page.getByRole('button', { name: label, exact: true })
      await template.click()
      await expect(template).toHaveAttribute('aria-pressed', 'true')
      await app.evaluate(({ dialog }, target) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: target })
      }, pdf)
      await page.getByRole('button', { name: 'Save PDF', exact: true }).click()
      await expect(page.getByText('Resume PDF saved.', { exact: true })).toBeVisible({ timeout: 15_000 })
      await fs.copyFile(pdf, path.join(qa, filename + '.pdf'))
    }
    await exportTemplate('Classic · Chronological', path.join(directory, 'classic.pdf'), 'classic')
    await exportTemplate('Executive · Left Sidebar', path.join(directory, 'sidebar.pdf'), 'sidebar')
    const sidebar = preview.locator('.resume-columns-left').first()
    await expect(sidebar.locator(':scope > div').first()).toContainText('Prototyping')
    await expect(sidebar.locator(':scope > div').last()).toContainText('River Studio')
    await exportTemplate('Folio · Section Cards', path.join(directory, 'cards.pdf'), 'cards')
    await page.getByLabel('Page layout', { exact: true }).selectOption('timeline')
    await expect(page.getByText('12 designs', { exact: true })).toBeVisible()
    await page.getByLabel('Design style', { exact: true }).selectOption('studio')
    await expect(page.getByText('1 design', { exact: true })).toBeVisible()
    await exportTemplate('Studio · Career Timeline', output, 'timeline')
    await page.getByLabel('Accent color', { exact: true }).selectOption('teal')
    await expect(page.getByRole('button', { name: 'Studio · Career Timeline', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(preview.locator('.resume-format-timeline')).toBeVisible()
    const longPdf = path.join(directory, 'long-sidebar.pdf')
    await app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: target })
    }, longPdf)
    const multiPage = await page.evaluate((draft) => window.omniTool!.resume.exportPdf(draft), {
      ...emptyResume, name: 'Jordan Rao', headline: 'Operations Lead', template: 'executive-sidebar-left',
      skills: 'Process design, project reporting, Cross-column verification',
      experience: Array.from({ length: 12 }, (_, index) => ({
        title: 'Operations position ' + (index + 1), organization: 'Sample Studio', dates: '2020 - 2024',
        details: Array.from({ length: 5 }, (_, detail) =>
          'Verified result ' + (index + 1) + '–' + (detail + 1) + '. Coordinated project reporting across teams and documented changes for the next quarter.').join('\n'),
      })),
    })
    expect(multiPage).toBe(true)
    expect((await PDFDocument.load(await fs.readFile(longPdf))).getPageCount()).toBeGreaterThan(1)
    await fs.copyFile(longPdf, path.join(qa, 'long-sidebar.pdf'))
    const decoded = await PDFDocument.load(await fs.readFile(output))
    expect(decoded.getPageCount()).toBe(1)
    expect(decoded.getPage(0).getWidth()).toBeCloseTo(595, 0)
    await page.getByLabel('Choose a resume file', { exact: true }).setInputFiles(output)
    await expect(page.getByText('Resume imported for review.', { exact: true })).toBeVisible()
    await page.getByText('View imported text').click()
    const imported = page.locator('.resume-import-text')
    await expect(imported).toContainText('Nisha Sen')
    await expect(imported).toContainText('Reduced support requests by 24%')
    await page.getByLabel('Choose a resume file', { exact: true }).setInputFiles(word)
    await expect(page.getByText('previous.docx')).toBeVisible()
    const panel = page.getByRole('region', { name: 'Local feedback' })
    await expect(panel).toContainText('Impact')
    await page.getByRole('button', { name: 'Use as draft', exact: true }).click()
    await page.getByRole('button', { name: 'Replace current draft', exact: true }).click()
    await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue('Rhea Sen')
    await page.getByRole('button', { name: 'File Studio', exact: true }).click()
    await openResume()
    await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue('Rhea Sen')
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((window) => window.destroy())).catch(() => undefined)
    await app.close().catch(() => undefined)
    await fs.rm(directory, { recursive: true, force: true })
  }
})
