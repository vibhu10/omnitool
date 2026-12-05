import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyResume, resumeMarkup, validateResume } from '../../src/shared/resume/document'
import { resumeFormats, resumePalettes, resumeStyles, resumeTemplates } from '../../src/shared/resume/templates'

const draft = {
  ...emptyResume,
  name: 'Ada Singh',
  headline: 'Software Engineer',
  contact: 'ada@example.test\nNew Delhi',
  summary: 'Builds accessible developer tools.',
  experience: [{ title: 'Developer', organization: 'Sample Studio', dates: '2024 - Present', details: 'Documented a shared library.' }],
  education: [{ title: 'BSc Computer Science', organization: 'Example University', dates: '2020 - 2024', details: '' }],
  skills: 'TypeScript, Accessibility',
}

test('resume colors are separate from template structure and every template renders complete content', () => {
  assert.equal(resumeStyles.length, 12)
  assert.equal(resumeFormats.length, 10)
  assert.equal(new Set(resumeTemplates.map((item) => item.id)).size, 120)
  const output = resumeTemplates.map(({ id }) => resumeMarkup({ ...draft, template: id }))
  assert.equal(new Set(output).size, 120)
  for (const markup of output) {
    assert.match(markup, /Ada Singh/)
    assert.match(markup, /ada@example.test/)
    assert.match(markup, /Sample Studio/)
    assert.match(markup, /Example University/)
    assert.match(markup, /TypeScript, Accessibility/)
  }
  const plain = resumeMarkup(draft)
  const sameDesignWithColor = resumeMarkup({ ...draft, palette: resumePalettes[2].id })
  const noColor = (html: string) => html.replace(/--resume-(?:accent|tint):#[a-f\d]+;/g, '')
  assert.notEqual(plain, sameDesignWithColor)
  assert.equal(noColor(plain), noColor(sameDesignWithColor))
  const sidebar = resumeMarkup({ ...draft, template: 'classic-sidebar-left' })
  assert.match(sidebar, /resume-columns-left/)
  assert.ok(sidebar.indexOf('TypeScript, Accessibility') < sidebar.indexOf('Sample Studio'))
  assert.ok(plain.indexOf('Sample Studio') < plain.indexOf('TypeScript, Accessibility'))
})

test('older colored resume templates keep their content and accent when opened', () => {
  const migration = validateResume({ ...draft, palette: undefined, template: 'portfolio-teal' })
  assert.equal(migration.template, 'folio-chronological')
  assert.equal(migration.palette, 'teal')
  assert.equal(migration.name, draft.name)
  assert.deepEqual(migration.experience, draft.experience)
  assert.deepEqual(validateResume(migration), migration)
  assert.throws(() => validateResume({ ...migration, palette: 'fake-color' }), /resume color/)
})
