import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { PdfLibrary, pdfPathsFromArguments } from '../../electron/features/documents/PdfLibrary'

test('the local PDF shelf keeps stable entries and forgets without changing the document', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'omnitool-library-'))
  t.after(async () => {
    if (path.dirname(root) === path.resolve(os.tmpdir())) await fs.rm(root, { recursive: true, force: true })
  })
  const file = path.join(root, 'A document.pdf')
  const pdf = await PDFDocument.create()
  pdf.addPage()
  const original = Buffer.from(await pdf.save())
  await fs.writeFile(file, original)
  const library = new PdfLibrary(root)
  await library.load()
  const [[first], [second]] = await Promise.all([library.open([file]), library.open([file])])
  assert.equal(first.info.id, second.info.id)
  assert.equal(library.list().length, 1)

  const restarted = new PdfLibrary(root)
  await restarted.load()
  assert.equal(restarted.get(first.info.id)?.info.pageCount, 1)
  await restarted.forget(first.info.id)
  assert.deepEqual(restarted.list(), [])
  assert.deepEqual(await fs.readFile(file), original)
  assert.deepEqual(pdfPathsFromArguments(['--flag=other.pdf', 'A document.pdf', 'not.txt', file], root), [file])
})
