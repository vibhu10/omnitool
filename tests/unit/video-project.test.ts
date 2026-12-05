import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BrowserWindow } from 'electron'
import {
  createVideoProjectOperations, type VideoProjectDependencies,
} from '../../electron/features/video-editor/project'
import { validateVideoEdit } from '../../electron/features/video-editor/edit'
import type { VideoSource } from '../../src/shared/types/video-editor'
import type { SavedVideoEdit } from '../../src/shared/types/video-project'

const edit: SavedVideoEdit = {
  sourceId: 'first', rotation: 0, resolution: '1080p', format: 'mp4', volume: 1,
  crop: { x: 0, y: 0, width: 100, height: 100 }, overlays: [],
  segments: [
    { id: 'intro', start: 0, end: 4, transition: { kind: 'crossfade', duration: 0.3 } },
    { id: 'outro', sourceId: 'second', start: 1, end: 7 },
  ],
  soundtracks: [{ id: 'music', sourceId: 'audio', start: 0, end: 5, offset: 1, volume: 0.6, fadeIn: 0.2 }],
}

type ProjectFile = {
  format: string
  version: number
  edit: SavedVideoEdit & { jobId?: string }
  sources: { id: string; file: string }[]
}

async function fixture(context: TestContext) {
  const base = path.resolve(os.tmpdir())
  const directory = await fs.mkdtemp(path.join(base, 'omnitool-project-'))
  context.after(async () => {
    if (path.dirname(directory) === base && path.basename(directory).startsWith('omnitool-project-'))
      await fs.rm(directory, { recursive: true, force: true })
  })
  const name = path.join(directory, 'Weekend cut')
  const projectPath = name + '.omnitool-video'
  const media = [
    { id: 'first', file: 'first.mp4', kind: 'video' },
    { id: 'second', file: 'second.webm', kind: 'video' },
    { id: 'audio', file: 'music.wav', kind: 'audio' },
  ] as const
  const sourceInfo = (id: string, file: string, kind: 'video' | 'audio'): VideoSource => ({
    id, name: path.basename(file), kind, duration: 10, size: 1, hasAudio: true, url: 'omni-video://source/' + id,
    width: kind === 'audio' ? 0 : 1280, height: kind === 'audio' ? 0 : 720,
  })
  const sources = new Map<string, { path: string; info: VideoSource }>()
  for (const entry of media) {
    const file = path.join(directory, entry.file)
    await fs.writeFile(file, 'source fixture')
    sources.set(entry.id, { path: file, info: sourceInfo(entry.id, file, entry.kind) })
  }
  const probes: string[] = []
  const committed: Parameters<VideoProjectDependencies['commitSources']>[0][] = []
  const dialogs = {
    showSaveDialog: async () => ({ canceled: false, filePath: name }),
    showOpenDialog: async () => ({ canceled: false, filePaths: [projectPath] }),
  }
  const operations = createVideoProjectOperations({
    getWindow: () => ({ isDestroyed: () => false } as BrowserWindow),
    lookupSource: (id) => sources.get(id),
    prepareSource: async (file, kind) => {
      probes.push(file)
      return sourceInfo('reopened-' + probes.length, file, kind)
    },
    commitSources: (entries) => { committed.push(entries) },
    validateEdit: validateVideoEdit,
    dialogs,
  })
  const read = async () => JSON.parse(await fs.readFile(projectPath, 'utf8')) as ProjectFile
  const write = (value: ProjectFile) => fs.writeFile(projectPath, JSON.stringify(value), 'utf8')
  return { directory, projectPath, operations, read, write, probes, committed }
}

test('video projects overwrite atomically and reopen transitions and soundtracks with remapped sources', async (context) => {
  const { directory, projectPath, operations, read, committed } = await fixture(context)
  assert.equal(await operations.saveProject(edit), projectPath)
  assert.equal(await operations.saveProject({ ...edit, frameRate: 60 }), projectPath)
  const saved = await read()
  assert.equal(saved.format, 'omnitool-video-project')
  assert.equal(saved.version, 1)
  assert.equal(saved.edit.jobId, undefined)
  assert.deepEqual(saved.sources.map(({ file }) => file), ['first.mp4', 'second.webm', 'music.wav'])
  assert.equal((await fs.readdir(directory)).some((file) => file.endsWith('.tmp')), false)

  const opened = await operations.openProject()
  assert.ok(opened)
  assert.equal(opened.name, 'Weekend cut')
  assert.equal(opened.edit.frameRate, 60)
  assert.equal(opened.edit.sourceId, opened.sources[0].id)
  assert.equal(opened.edit.segments[1].sourceId, opened.sources[1].id)
  assert.equal(opened.edit.soundtracks?.[0].sourceId, opened.sources[2].id)
  assert.equal(opened.sources[2].kind, 'audio')
  assert.deepEqual(opened.edit.segments[0].transition, edit.segments[0].transition)
  assert.deepEqual(opened.edit.soundtracks?.[0], { ...edit.soundtracks?.[0], sourceId: opened.sources[2].id })
  assert.deepEqual(committed.map((batch) => batch.map(({ info }) => info.id)), [opened.sources.map(({ id }) => id)])
})

test('picture-in-picture media and source-time animation survive reopening a project', async (context) => {
  const { operations } = await fixture(context)
  const segments: SavedVideoEdit['segments'] = [{
    start: 0, end: 4, speedCurve: [1, 2, 2, 0.75], speedRange: [0, 6],
    keyframes: [{ time: 2, x: 55, y: 45, scale: 1.5, rotation: 5, easing: 'hold' }],
  }]
  const videoLayers: NonNullable<SavedVideoEdit['videoLayers']> = [{
    id: 'photo', sourceId: 'second', name: 'Overlay', start: 0.1, end: 1, x: 80, y: 20, width: 30, opacity: 0.8,
    inPoint: 1, animation: { enter: 'slide-left', exit: 'fade', duration: 0.2 },
  }]
  await operations.saveProject({ ...edit, segments, videoLayers })
  const opened = await operations.openProject()
  assert.ok(opened)
  assert.deepEqual(opened.edit.segments, segments)
  assert.deepEqual(opened.edit.videoLayers, [{ ...videoLayers[0], sourceId: opened.sources[1].id }])
  assert.equal(opened.sources[1].name, 'second.webm')
})

test('video projects reject remote or device paths and missing local media before probing', async (context) => {
  const { operations, read, write, probes, committed } = await fixture(context)
  await operations.saveProject(edit)
  const saved = await read()
  for (const file of ['https://example.invalid/first.mp4', '\\\\host\\media\\first.mp4', '\\\\.\\C:\\first.mp4']) {
    const invalid = structuredClone(saved)
    invalid.sources[0].file = file
    await write(invalid)
    await assert.rejects(operations.openProject, /local media files only/)
  }
  const missing = structuredClone(saved)
  missing.sources[2].file = 'not-found.wav'
  await write(missing)
  await assert.rejects(operations.openProject, /Project media is missing/)
  assert.equal(probes.length, 0)
  assert.equal(committed.length, 0)
})

test('video projects do not register staged media if the restored edit is invalid', async (context) => {
  const { operations, read, write, probes, committed } = await fixture(context)
  await operations.saveProject(edit)
  const invalid = await read()
  invalid.edit.segments[0].end = 20
  await write(invalid)
  await assert.rejects(operations.openProject, /Invalid clip end/)
  assert.equal(probes.length, 3)
  assert.equal(committed.length, 0)
})
