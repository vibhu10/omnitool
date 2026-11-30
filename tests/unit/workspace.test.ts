import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { WorkspaceStore, defaultSettings } from '../../electron/features/workspace/WorkspaceStore'
import { parsePageSelection } from '../../src/features/pdf-tools/utils/pages'
import { decodeHtml } from '../../electron/features/documents/decodeHtml'

async function setup(t: { after(callback: () => Promise<void>): void }) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'omnitool-workspace-test-'))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  const store = new WorkspaceStore(directory)
  await store.load()
  return store
}
test('concurrent workspace edits and preferences persist without losing changes', async (t) => {
  const store = await setup(t)
  await Promise.all([
    store.saveNote({ id: 'note-1', title: 'Test', body: 'Body', pinned: true }),
    store.saveColor({ id: 'color-1', name: 'Mint', hex: '#72d8bc' }),
    store.updateSettings({ ...defaultSettings, startPage: 'notes' }),
  ])
  const restarted = new WorkspaceStore(store.directory)
  await restarted.load()
  assert.equal(restarted.snapshot().notes[0].body, 'Body')
  assert.equal(restarted.snapshot().colors[0].hex, '#72D8BC')
  assert.equal(restarted.snapshot().settings.startPage, 'notes')
  assert.throws(() => store.saveColor({ id: 'bad', hex: 'red', name: 'bad' }))
})
test('clipboard is opt-in, deduplicated and bounded', async (t) => {
  const store = await setup(t)
  await store.captureClipboard('Do not save')
  assert.equal(store.snapshot().clipboard.length, 0)
  await store.updateSettings({ ...defaultSettings, clipboardTracking: true })
  for (let i = 0; i < 105; i++) await store.captureClipboard(String(i))
  await store.captureClipboard('104')
  assert.equal(store.snapshot().clipboard.length, 100)
  assert.equal(store.snapshot().clipboard[0].text, '104')
  await store.clearClipboard()
  assert.equal(store.snapshot().clipboard.length, 0)
})
test('reminders notify once and recurring reminders advance beyond missed dates', async (t) => {
  const store = await setup(t)
  const now = new Date('2026-09-10T10:00:00Z')
  await store.saveReminder({
    id: 'once',
    title: 'Once',
    dueAt: '2026-09-09T10:00:00Z',
    repeat: 'none',
    completed: false,
  })
  await store.saveReminder({
    id: 'daily',
    title: 'Daily',
    dueAt: '2026-09-08T10:00:00Z',
    repeat: 'daily',
    completed: false,
  })
  assert.equal((await store.takeDueReminders(now)).length, 2)
  assert.equal((await store.takeDueReminders(now)).length, 0)
  assert.ok(
    Date.parse(store.snapshot().reminders.find((item) => item.id === 'daily')!.dueAt) >
      now.getTime(),
  )
  await store.saveReminder({
    id: 'old', title: 'Long missed', dueAt: '0001-01-01T10:00:00Z', repeat: 'weekly', completed: false,
  })
  assert.equal((await store.takeDueReminders(now)).length, 1)
  assert.ok(Date.parse(store.snapshot().reminders.find((item) => item.id === 'old')!.dueAt) > now.getTime())
})
test('malformed workspace data is preserved rather than reset', async (t) => {
  const store = await setup(t)
  const file = path.join(store.directory, 'workspace.json')
  await fs.writeFile(file, '{broken')
  await assert.rejects(new WorkspaceStore(store.directory).load(), /preserved/)
  assert.equal(await fs.readFile(file, 'utf8'), '{broken')
})
test('concurrent partial preferences merge without reverting unrelated changes', async (t) => {
  const store = await setup(t)
  await Promise.all([
    store.updateSettings({ notifications: false }),
    store.updateSettings({ startPage: 'notes' }),
    store.updateSettings({ theme: 'dark' }),
  ])
  assert.deepEqual(store.snapshot().settings, {
    ...defaultSettings, notifications: false, startPage: 'notes', theme: 'dark',
  })
  assert.throws(() => store.updateSettings({ theme: 'invalid' }), /theme/)
  assert.throws(() => store.updateSettings({ notifications: 'false' }), /preference/)
  const restarted = new WorkspaceStore(store.directory)
  await restarted.load()
  assert.deepEqual(restarted.snapshot().settings, store.snapshot().settings)
})
test('legacy workspaces receive the system theme without losing preferences', async (t) => {
  const store = await setup(t)
  const data = { ...store.snapshot(), settings: {} }
  data.settings = { notifications: false, clipboardTracking: true, startPage: 'notes' }
  await fs.writeFile(path.join(store.directory, 'workspace.json'), JSON.stringify(data))
  await store.load()
  assert.deepEqual(store.snapshot().settings, {
    notifications: false, clipboardTracking: true, startPage: 'notes', theme: 'system',
  })
})
test('editing or completing a fired reminder preserves its notification state', async (t) => {
  const store = await setup(t)
  const now = new Date('2026-09-10T10:00:00Z')
  await store.saveReminder({
    id: 'once', title: 'Original', dueAt: now.toISOString(), repeat: 'none', completed: false,
  })
  await store.takeDueReminders(now)
  await store.saveReminder({ ...store.snapshot().reminders[0], title: 'Edited' })
  assert.equal(store.snapshot().reminders[0].notifiedAt, now.toISOString())
  assert.equal((await store.takeDueReminders(now)).length, 0)
  await store.saveReminder({ ...store.snapshot().reminders[0], completed: true })
  assert.equal(store.snapshot().reminders[0].notifiedAt, now.toISOString())
  await store.saveReminder({ ...store.snapshot().reminders[0], completed: false })
  assert.equal((await store.takeDueReminders(now)).length, 1)
  await store.saveReminder({
    ...store.snapshot().reminders[0], dueAt: '2026-09-10T11:00:00Z',
  })
  assert.equal(store.snapshot().reminders[0].notifiedAt, undefined)
  assert.equal((await store.takeDueReminders(now)).length, 0)
  assert.equal((await store.takeDueReminders(new Date('2026-09-10T11:00:00Z'))).length, 1)
})
test('backup includes queued edits and restores the entire workspace durably', async (t) => {
  const store = await setup(t)
  const save = store.saveNote({ id: 'backup-note', title: 'Backup', body: 'Keep me', pinned: true })
  const backup = await store.createBackup()
  await save
  assert.equal(backup.version, 1)
  assert.equal(backup.data.notes[0].body, 'Keep me')
  await store.updateSettings({ theme: 'dark', clipboardTracking: true })
  await store.captureClipboard('New clipboard')
  await store.saveColor({ id: 'new-color', name: 'New', hex: '#123456' })
  await store.restoreBackup(JSON.parse(JSON.stringify(backup)))
  assert.deepEqual(store.snapshot(), backup.data)
  const restarted = new WorkspaceStore(store.directory)
  await restarted.load()
  assert.deepEqual(restarted.snapshot(), backup.data)
})
test('invalid or unsupported backups leave the current workspace untouched', async (t) => {
  const store = await setup(t)
  await store.saveNote({ id: 'keep-note', title: 'Keep', body: 'Existing data', pinned: false })
  const before = store.snapshot()
  const diskBefore = await fs.readFile(path.join(store.directory, 'workspace.json'), 'utf8')
  const backup = await store.createBackup()
  const invalidBackups = [
    {},
    { ...backup, version: 2 },
    { ...backup, exportedAt: 'invalid' },
    { ...backup, data: { ...backup.data, notes: [backup.data.notes[0], backup.data.notes[0]] } },
    { ...backup, data: { ...backup.data, notes: [{ ...backup.data.notes[0], updatedAt: 'bad' }] } },
    { ...backup, data: { ...backup.data, clipboard: 'not an array' } },
    { ...backup, data: { ...backup.data, settings: { ...defaultSettings, theme: 'invalid' } } },
  ]
  for (const invalid of invalidBackups) assert.throws(() => store.restoreBackup(invalid))
  assert.deepEqual(store.snapshot(), before)
  assert.equal(await fs.readFile(path.join(store.directory, 'workspace.json'), 'utf8'), diskBefore)
})
test('restore write failures preserve both the active snapshot and saved file', async (t) => {
  const store = await setup(t)
  const backup = await store.createBackup()
  await store.saveNote({ id: 'keep-note', title: 'Keep', body: 'Existing data', pinned: false })
  const before = store.snapshot()
  const diskBefore = await fs.readFile(path.join(store.directory, 'workspace.json'), 'utf8')
  await fs.mkdir(path.join(store.directory, 'workspace.json.tmp'))
  await assert.rejects(store.restoreBackup(backup))
  assert.deepEqual(store.snapshot(), before)
  assert.equal(await fs.readFile(path.join(store.directory, 'workspace.json'), 'utf8'), diskBefore)
})
test('HTML decoding respects response charset, document declarations and byte-order marks', () => {
  const latin = Buffer.concat([Buffer.from('<title>caf'), Buffer.from([0xe9]), Buffer.from('</title>')])
  assert.equal(decodeHtml(latin, 'text/html; charset=windows-1252'), '<title>café</title>')
  const declared = Buffer.concat([Buffer.from('<meta charset="windows-1252"><p>caf'), Buffer.from([0xe9])])
  assert.ok(decodeHtml(declared, 'text/html').endsWith('café'))
  assert.ok(decodeHtml(declared, 'text/html; charset=not-real').endsWith('café'))
  const httpEquiv = Buffer.concat([
    Buffer.from('<meta http-equiv="Content-Type" content="text/html; charset=windows-1252"><p>'),
    Buffer.from([0x80]),
  ])
  assert.ok(decodeHtml(httpEquiv, 'text/html').endsWith('€'))
  const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('<title>日本語</title>')])
  assert.equal(decodeHtml(bom, 'text/html; charset=windows-1252'), '<title>日本語</title>')
  assert.equal(decodeHtml(Buffer.from('<title>日本語</title>'), 'text/html'), '<title>日本語</title>')
})
test('PDF page ranges support ordering and reject invalid or out-of-range input', () => {
  assert.deepEqual(parsePageSelection('3,1-2,2', 4), [2, 0, 1])
  assert.deepEqual(parsePageSelection('', 3), [0, 1, 2])
  for (const input of ['0', '4', '3-1', 'one', '1,,2', '1-999999999'])
    assert.throws(() => parsePageSelection(input, 3))
})
