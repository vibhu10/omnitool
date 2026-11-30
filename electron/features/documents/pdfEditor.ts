import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { BrowserWindow, Dialog } from 'electron'
import { PDFCheckBox, PDFDict, PDFDocument, PDFDropdown, PDFName, PDFOptionList, PDFRadioGroup, PDFTextField, degrees } from 'pdf-lib'
import type { PdfFile } from '../../../src/shared/types/desktop'
import type { PdfEditorExportRequest, PdfFormField } from '../../../src/shared/types/pdf-editor'
import type { RegisterIpc } from '../../shared/ipc'
import { idValue, recordValue, stringValue } from '../../shared/validation'

type Selection = { filePath: string; info: PdfFile }
const maxInput = 100 * 1024 * 1024
const maxLayers = 100 * 1024 * 1024

async function loadSelected(id: unknown, getSelected: (id: string) => Selection | undefined) {
  const selected = getSelected(idValue(id))
  if (!selected) throw new Error('This PDF selection has expired. Import the file again.')
  const stats = await fs.stat(selected.filePath)
  if (!stats.isFile() || stats.size > maxInput) throw new Error('Choose a PDF smaller than 100 MB.')
  const bytes = await fs.readFile(selected.filePath)
  if (bytes.byteLength > maxInput) throw new Error('Choose a PDF smaller than 100 MB.')
  return { selected, bytes }
}

export function listPdfFields(document: PDFDocument): PdfFormField[] {
  return document.getForm().getFields().flatMap((field): PdfFormField[] => {
    const shared = { name: field.getName(), readOnly: field.isReadOnly() }
    if (field instanceof PDFTextField) return [{ ...shared, type: 'text', value: field.getText() ?? '' }]
    if (field instanceof PDFCheckBox) return [{ ...shared, type: 'checkbox', value: field.isChecked() }]
    if (field instanceof PDFDropdown) return [{ ...shared, type: 'dropdown', value: field.getSelected()[0] ?? '', options: field.getOptions() }]
    if (field instanceof PDFRadioGroup) return [{ ...shared, type: 'radio', value: field.getSelected() ?? '', options: field.getOptions() }]
    if (field instanceof PDFOptionList) return [{ ...shared, type: 'option-list', value: field.getSelected(), options: field.getOptions() }]
    return []
  })
}

function finite(value: unknown, min: number, max: number, label: string) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new Error(`Invalid ${label}.`)
  return value
}

/** Validates all edit instructions before modifying or exporting the selected document. */
export async function applyPdfEdits(input: Uint8Array, value: unknown) {
  const request = recordValue(value)
  if (!Array.isArray(request.pages) || request.pages.length < 1 || request.pages.length > 1000) throw new Error('Keep between 1 and 1,000 pages in the edited PDF.')
  const source = await PDFDocument.load(input)
  const form = source.getForm()
  const formValues = recordValue(request.formValues)
  const fields = new Map(form.getFields().map((field) => [field.getName(), field]))
  for (const [name, fieldValue] of Object.entries(formValues)) {
    const field = fields.get(name)
    if (!field) throw new Error('The PDF form has changed. Reopen the document.')
    if (field.isReadOnly()) continue
    if (field instanceof PDFTextField) field.setText(stringValue(fieldValue, 'form text', 100_000))
    else if (field instanceof PDFCheckBox) {
      if (typeof fieldValue !== 'boolean') throw new Error('Invalid checkbox value.')
      if (fieldValue) field.check()
      else field.uncheck()
    } else if (field instanceof PDFDropdown || field instanceof PDFRadioGroup || field instanceof PDFOptionList) {
      const values = fieldValue === '' ? [] : Array.isArray(fieldValue) ? fieldValue : [fieldValue]
      if (!values.every((item) => typeof item === 'string' && field.getOptions().includes(item))) throw new Error('Choose a valid form option.')
      if (field instanceof PDFRadioGroup) {
        if (values.length > 1) throw new Error('Choose one radio option.')
        if (values.length) field.select(values[0] as string)
        else field.clear()
      } else if (values.length) field.select(values as string[])
      else field.clear()
    }
  }
  if (request.flattenForms !== undefined && typeof request.flattenForms !== 'boolean') throw new Error('Invalid form flattening option.')
  const samePageOrder = request.pages.length === source.getPageCount() && request.pages.every((page, index) => recordValue(page).sourceIndex === index)
  if (fields.size && !samePageOrder && !request.flattenForms) throw new Error('This PDF contains interactive forms. Keep the original page order, or enable Flatten form fields before reorganizing its pages.')
  // Preserve the original AcroForm and widgets unless the user explicitly asks
  // to flatten. Copying reorganized pages otherwise leaves dangling field refs.
  if (fields.size && request.flattenForms) {
    form.flatten()
    for (const page of source.getPages()) {
      const annotations = page.node.Annots()
      if (!annotations) continue
      for (let index = annotations.size() - 1; index >= 0; index--) {
        const annotation = source.context.lookup(annotations.get(index))
        if (!annotation || (annotation instanceof PDFDict && annotation.get(PDFName.of('Subtype')) === PDFName.of('Widget'))) annotations.remove(index)
      }
    }
  }
  const preserveSource = samePageOrder && !request.flattenForms
  const document = preserveSource ? source : await PDFDocument.create()
  let layerBytes = 0
  for (const value of request.pages) {
    const item = recordValue(value)
    const width = finite(item.width, 1, 14_400, 'page width')
    const height = finite(item.height, 1, 14_400, 'page height')
    if (![0, 90, 180, 270].includes(Number(item.rotation))) throw new Error('Invalid page rotation.')
    const rotation = Number(item.rotation)
    let page
    if (item.sourceIndex === null) page = document.addPage([width, height])
    else {
      const sourceIndex = finite(item.sourceIndex, 0, source.getPageCount() - 1, 'source page')
      if (!Number.isInteger(sourceIndex)) throw new Error('Invalid source page.')
      if (preserveSource) page = document.getPage(sourceIndex)
      else {
        const [copied] = await document.copyPages(source, [sourceIndex])
        page = document.addPage(copied)
      }
    }
    page.setRotation(degrees(rotation))
    if (item.overlayPng !== undefined) {
      if (!(item.overlayPng instanceof ArrayBuffer) || item.overlayPng.byteLength === 0 || item.overlayPng.byteLength > 20 * 1024 * 1024) throw new Error('The annotation layer is too large.')
      layerBytes += item.overlayPng.byteLength
      if (layerBytes > maxLayers) throw new Error('Keep annotation images under 100 MB combined.')
      const image = await document.embedPng(item.overlayPng)
      const { x, y, width: w, height: h } = page.getCropBox()
      const origin = rotation === 0 ? { x, y } : rotation === 90 ? { x: x + w, y } : rotation === 180 ? { x: x + w, y: y + h } : { x, y: y + h }
      const rotated = rotation === 90 || rotation === 270
      page.drawImage(image, { ...origin, width: rotated ? h : w, height: rotated ? w : h, rotate: degrees(rotation) })
    }
  }
  document.setProducer('OmniTool PDF Editor')
  document.setCreator('OmniTool')
  return document.save()
}

export function registerPdfEditor(
  register: RegisterIpc,
  getWindow: () => BrowserWindow | null,
  getSelected: (id: string) => Selection | undefined,
  getSelectedPaths: () => string[],
  dialog: Pick<Dialog, 'showSaveDialog'>,
) {
  register('documents:readPdf', async (id) => {
    const { bytes } = await loadSelected(id, getSelected)
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  })
  register('documents:getPdfFields', async (id) => {
    const { bytes } = await loadSelected(id, getSelected)
    return listPdfFields(await PDFDocument.load(bytes))
  })
  register('documents:saveEditedPdf', async (value) => {
    const request = recordValue(value)
    const { selected, bytes } = await loadSelected(request.fileId, getSelected)
    const output = await applyPdfEdits(bytes, request as unknown as PdfEditorExportRequest)
    const win = getWindow()
    if (!win) throw new Error('No active window.')
    const result = await dialog.showSaveDialog(win, {
      title: 'Save edited PDF copy',
      defaultPath: path.join(path.dirname(selected.filePath), `${path.parse(selected.filePath).name}-edited.pdf`),
      filters: [{ name: 'PDF document', extensions: ['pdf'] }],
    })
    if (result.canceled || !result.filePath) return null
    const destination = path.resolve(result.filePath).toLowerCase()
    if (getSelectedPaths().some((filePath) => path.resolve(filePath).toLowerCase() === destination)) throw new Error('Save an edited copy under a new name to preserve the original PDF.')
    const temporary = path.join(path.dirname(result.filePath), `.omnitool-${randomUUID()}.pdf.tmp`)
    try {
      await fs.writeFile(temporary, output, { flag: 'wx' })
      await fs.rename(temporary, result.filePath)
    } finally {
      await fs.unlink(temporary).catch(() => undefined)
    }
    return result.filePath
  })
}
