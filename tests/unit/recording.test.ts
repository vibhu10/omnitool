import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { RecordingStore } from '../../electron/features/screen-recorder/RecordingStore'

async function setup(t: { after(callback: () => Promise<void>): void }) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'omnitool-recording-test-'))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  return new RecordingStore(directory)
}
test('recordings stream in order and retain duration across restart and rename', async (t) => {
  const store = await setup(t)
  const id = await store.begin()
  await Promise.all([
    store.append(id, new Uint8Array([1, 2, 3]).buffer),
    store.append(id, new Uint8Array([4, 5]).buffer),
  ])
  const entry = await store.finish(id, 12_345)
  assert.deepEqual([...(await fs.readFile(store.resolve(entry.fileName)))], [1, 2, 3, 4, 5])
  assert.equal((await new RecordingStore(store.directory).list())[0].durationMs, 12_345)
  const renamed = await store.rename(entry.fileName, 'Demo')
  assert.equal(renamed[0].name, 'Demo')
  assert.equal(renamed[0].durationMs, 12_345)
  assert.equal((await store.delete('Demo.webm')).length, 0)
})
test('storage rejects traversal, invalid names, collisions and invalid payloads', async (t) => {
  const store = await setup(t)
  for (const name of ['../other.webm', '..\\other.webm', 'clip.txt', 'C:\\clip.webm'])
    assert.throws(() => store.resolve(name))
  const id = await store.begin()
  await assert.rejects(store.begin(), /already/)
  await assert.rejects(store.append(id, 'text'), /Invalid/)
  await store.append(id, new Uint8Array([1]).buffer)
  await assert.rejects(store.finish(id, NaN), /duration/)
  const entry = await store.finish(id, 100)
  await fs.writeFile(path.join(store.directory, 'Existing.webm'), 'keep')
  await assert.rejects(store.rename(entry.fileName, 'Existing'), /already exists/)
  assert.equal(await fs.readFile(path.join(store.directory, 'Existing.webm'), 'utf8'), 'keep')
  await assert.rejects(store.rename(entry.fileName, 'CON'), /valid/)
})
test('cancellation releases the session and removes partial data', async (t) => {
  const store = await setup(t)
  const id = await store.begin()
  await store.append(id, new Uint8Array([1]).buffer)
  assert.equal((await store.list()).length, 0)
  await store.cancel(id)
  assert.equal(store.active, false)
  assert.deepEqual(await fs.readdir(store.directory), [])
  await store.cancel(await store.begin())
})

test('renderer interruption unlocks new sessions and preserves existing fragments', async (t) => {
  const store = await setup(t)
  const id = await store.begin()
  await store.append(id, new Uint8Array([1, 2]).buffer)
  await store.interrupt()
  assert.equal(store.active, false)
  assert.equal(
    (await fs.readdir(store.directory)).filter((name) => name.endsWith('.partial')).length,
    1,
  )
  await store.cancel(await store.begin())
})
