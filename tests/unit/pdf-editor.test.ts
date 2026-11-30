import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PDFDocument, PDFName } from 'pdf-lib'
import { applyPdfEdits, listPdfFields } from '../../electron/features/documents/pdfEditor'

const page = (sourceIndex: number | null, rotation = 0) => ({ sourceIndex, width: 300, height: 450, rotation })

test('PDF editing preserves interactive values and widget appearances unless asked to flatten', async () => {
  const original = await PDFDocument.create()
  const sourcePage = original.addPage([300, 450])
  const name = original.getForm().createTextField('name')
  name.addToPage(sourcePage, { x: 20, y: 20, width: 180, height: 24 })
  name.setText('Original')
  const input = await original.save()
  const output = await PDFDocument.load(await applyPdfEdits(input, { pages: [page(0)], formValues: { name: 'Edited' } }))
  assert.equal(listPdfFields(output)[0].value, 'Edited')
  assert.ok(output.getForm().getTextField('name').acroField.getWidgets()[0].getAppearances()?.normal)
  assert.equal((await PDFDocument.load(input)).getForm().getTextField('name').getText(), 'Original')
  const rearranged = { pages: [page(null), page(0, 90)], formValues: { name: 'Edited' } }
  await assert.rejects(applyPdfEdits(input, rearranged), /Flatten form fields/)
  const flattened = await PDFDocument.load(await applyPdfEdits(input, { ...rearranged, flattenForms: true }))
  assert.equal(flattened.getPageCount(), 2)
  assert.equal(flattened.getPage(1).getRotation().angle, 90)
  assert.equal(flattened.getForm().getFields().length, 0)
  assert.equal(flattened.getPage(1).node.Annots()?.size() ?? 0, 0)
})

test('PDF edits add a visible image layer, duplicate pages, and reject missing page indexes', async () => {
  const original = await PDFDocument.create()
  original.addPage([300, 450])
  const input = await original.save()
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64')).buffer
  const output = await PDFDocument.load(await applyPdfEdits(input, { pages: [page(0), { ...page(0, 270), overlayPng: png }, page(null)], formValues: {} }))
  assert.equal(output.getPageCount(), 3)
  assert.equal(output.getPage(1).getRotation().angle, 270)
  assert.ok(output.getPage(1).node.Resources()?.has(PDFName.of('XObject')))
  await assert.rejects(applyPdfEdits(input, { pages: [page(4)], formValues: {} }), /source page/)
})
