import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { BrowserWindow } from 'electron'
import type { VideoEditRequest, VideoSource } from '../../../src/shared/types/video-editor'
import type { OpenedVideoProject, SavedVideoEdit } from '../../../src/shared/types/video-project'
import { electron } from '../../shared/runtime'
import { idValue, recordValue, stringValue } from '../../shared/validation'

type Kind = 'video' | 'audio'
type SessionSource = { path: string; info: VideoSource }
type SavedSource = { id: string; kind: Kind; file: string; duration: number }
type ProjectFile = {
  format: 'omnitool-video-project'
  version: 1
  sources: SavedSource[]
  edit: SavedVideoEdit
}

const extension = 'omnitool-video'
const maxProjectBytes = 64 * 1024 * 1024
const projectFilter = { name: 'OmniTool Video Project', extensions: [extension] }

export interface VideoProjectDependencies {
  getWindow(): BrowserWindow | null
  lookupSource(id: string): SessionSource | undefined
  prepareSource(filePath: string, kind: Kind, durationHint: number): Promise<VideoSource>
  /** Check capacity and register the entire list synchronously after validation. */
  commitSources(entries: SessionSource[]): void
  validateEdit(input: unknown, primary: VideoSource, additional: VideoSource[]): VideoEditRequest
  dialogs?: Pick<typeof electron.dialog, 'showOpenDialog' | 'showSaveDialog'>
}

function localPath(value: unknown): string {
  const file = stringValue(value, 'project media location', 8192)
  const fullWindowsDrive = /^[a-z]:[\\/]/i.test(file)
  if (!file.trim() || Array.from(file).some((character) => character.charCodeAt(0) < 32) ||
      /^[\\/]{2}/.test(file) ||
      (fullWindowsDrive && process.platform !== 'win32') ||
      (/^[a-z][a-z0-9+.-]*:/i.test(file) && !fullWindowsDrive) ||
      (process.platform === 'win32' && (file.includes(':', fullWindowsDrive ? 2 : 0) ||
        (path.isAbsolute(file) && !fullWindowsDrive)))) {
    throw new Error('Video projects can reference local media files only.')
  }
  return file
}

async function existingMedia(reference: string, directory: string) {
  const absolute = localPath(path.resolve(directory, localPath(reference)))
  const file = await fs.realpath(absolute).catch(() => {
    throw new Error('Project media is missing: ' + path.basename(absolute))
  })
  localPath(file)
  const stats = await fs.stat(file)
  if (!stats.isFile() || !stats.size) throw new Error('Project media is not a readable file: ' + path.basename(file))
  return file
}

function referenceFrom(projectDirectory: string, file: string) {
  const relative = path.relative(projectDirectory, file)
  return localPath(path.isAbsolute(relative) ? relative : relative.split(path.sep).join('/'))
}

function referencedMedia(input: unknown) {
  const edit = recordValue(input)
  const references = new Map<string, Kind>()
  const primaryId = idValue(edit.sourceId)
  references.set(primaryId, 'video')
  if (!Array.isArray(edit.segments) || !edit.segments.length || edit.segments.length > 30)
    throw new Error('Keep between 1 and 30 video clips in a project.')
  for (const value of edit.segments) {
    const clip = recordValue(value)
    if (clip.sourceId !== undefined) references.set(idValue(clip.sourceId), 'video')
  }
  if (edit.videoLayers !== undefined) {
    if (!Array.isArray(edit.videoLayers) || edit.videoLayers.length > 4)
      throw new Error('Use up to 4 picture-in-picture clips.')
    for (const value of edit.videoLayers) references.set(idValue(recordValue(value).sourceId), 'video')
  }
  if (edit.soundtracks !== undefined) {
    if (!Array.isArray(edit.soundtracks) || edit.soundtracks.length > 8)
      throw new Error('Keep up to 8 soundtracks in a project.')
    for (const value of edit.soundtracks) {
      const trackId = idValue(recordValue(value).sourceId)
      if (references.get(trackId) === 'video') throw new Error('A soundtrack must reference an audio source.')
      references.set(trackId, 'audio')
    }
  }
  return { edit, primaryId, references }
}

function durationValue(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 86_400)
    throw new Error('Invalid project source duration.')
  return value
}

function mediaReferences(value: unknown, references: Map<string, Kind>) {
  if (!Array.isArray(value) || value.length !== references.size) throw new Error('The project media list is incomplete.')
  const files = new Map<string, SavedSource>()
  for (const raw of value) {
    const item = recordValue(raw)
    const id = idValue(item.id)
    const kind = references.get(id)
    if (!kind || files.has(id) || item.kind !== kind) throw new Error('The project has an invalid media reference.')
    files.set(id, { id, kind, file: localPath(item.file), duration: durationValue(item.duration) })
  }
  return files
}

async function readProject(file: string): Promise<unknown> {
  const handle = await fs.open(file, 'r')
  try {
    const stats = await handle.stat()
    if (!stats.isFile() || !stats.size || stats.size > maxProjectBytes) throw new Error('Choose a project under 64 MB.')
    const bytes = Buffer.alloc(stats.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) throw new Error('The project changed while opening. Try again.')
      offset += bytesRead
    }
    try { return JSON.parse(bytes.toString('utf8').replace(/^\ufeff/, '')) as unknown }
    catch { throw new Error('This file is not a valid OmniTool video project.') }
  } finally {
    await handle.close()
  }
}

async function writeProject(destination: string, project: ProjectFile) {
  const json = JSON.stringify(project)
  if (Buffer.byteLength(json) > maxProjectBytes) throw new Error('Keep the project under 64 MB. Try smaller image overlays.')
  const temporary = path.join(path.dirname(destination), '.omnitool-video-' + randomUUID() + '.tmp')
  const handle = await fs.open(temporary, 'wx')
  try {
    try {
      await handle.writeFile(json, 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    await fs.rename(temporary, destination)
  } finally {
    await fs.unlink(temporary).catch(() => undefined)
  }
}

export function createVideoProjectOperations({
  getWindow, lookupSource, prepareSource, commitSources, validateEdit, dialogs,
}: VideoProjectDependencies) {
  const dialog = () => dialogs ?? electron.dialog
  const window = () => {
    const owner = getWindow()
    if (!owner || owner.isDestroyed()) throw new Error('No active window.')
    return owner
  }
  const withoutJob = ({ jobId, ...edit }: VideoEditRequest): SavedVideoEdit => {
    idValue(jobId)
    return edit
  }

  const saveProject = async (input: unknown): Promise<string | null> => {
    const { edit, references } = referencedMedia(input)
    const referenced = Array.from(references, ([id, kind]) => {
      const source = lookupSource(id)
      if (!source || (source.info.kind ?? 'video') !== kind)
        throw new Error('Open all media used in this project before saving.')
      return { ...source, id, kind }
    })
    const [primary, ...additional] = referenced
    const safeEdit = withoutJob(validateEdit(
      { ...edit, jobId: randomUUID() }, primary.info, additional.map((entry) => entry.info),
    ))
    const selected = await dialog().showSaveDialog(window(), {
      title: 'Save video project',
      defaultPath: path.join(path.dirname(primary.path), path.parse(primary.path).name + '.' + extension),
      filters: [projectFilter],
    })
    if (selected.canceled || !selected.filePath) return null
    const destination = selected.filePath.toLowerCase().endsWith('.' + extension)
      ? selected.filePath : selected.filePath + '.' + extension
    const directory = path.dirname(destination)
    const sources: SavedSource[] = []
    for (const source of referenced) {
      const file = await existingMedia(source.path, directory)
      sources.push({ id: source.id, kind: source.kind, file: referenceFrom(directory, file), duration: durationValue(source.info.duration) })
    }
    await writeProject(destination, { format: 'omnitool-video-project', version: 1, sources, edit: safeEdit })
    return destination
  }

  const openProject = async (): Promise<OpenedVideoProject | null> => {
    const selected = await dialog().showOpenDialog(window(), {
      title: 'Open video project',
      properties: ['openFile'],
      filters: [projectFilter],
    })
    const projectPath = selected.filePaths[0]
    if (selected.canceled || !projectPath) return null
    const project = recordValue(await readProject(projectPath))
    if (project.format !== 'omnitool-video-project' || project.version !== 1)
      throw new Error('This video project format or version is unsupported.')
    const { edit, primaryId, references } = referencedMedia(project.edit)
    const sources = mediaReferences(project.sources, references)
    const directory = path.dirname(projectPath)
    const pathEntries = new Map<string, string>()
    // Resolve all paths before probing, then stage the sources without registering them.
    for (const id of references.keys()) pathEntries.set(id, await existingMedia(sources.get(id)!.file, directory))
    const remappedIds = new Map<string, string>()
    const newIds = new Set<string>()
    const entries: SessionSource[] = []
    for (const [oldId, kind] of references) {
      const source = sources.get(oldId)!
      const file = pathEntries.get(oldId)!
      const info = await prepareSource(file, kind, source.duration)
      if ((info.kind ?? 'video') !== kind || newIds.has(info.id)) throw new Error('A project media file could not be opened.')
      newIds.add(info.id)
      remappedIds.set(oldId, idValue(info.id))
      entries.push({ path: file, info })
    }
    const remap = (value: unknown) => {
      const id = remappedIds.get(idValue(value))
      if (!id) throw new Error('The project references unavailable media.')
      return id
    }
    const segments = (edit.segments as unknown[]).map((value) => {
      const clip = recordValue(value)
      return clip.sourceId === undefined ? clip : { ...clip, sourceId: remap(clip.sourceId) }
    })
    const soundtracks = Array.isArray(edit.soundtracks) ? edit.soundtracks.map((value) => {
      const track = recordValue(value)
      return { ...track, sourceId: remap(track.sourceId) }
    }) : undefined
    const videoLayers = Array.isArray(edit.videoLayers) ? edit.videoLayers.map((value) => {
      const layer = recordValue(value)
      return { ...layer, sourceId: remap(layer.sourceId) }
    }) : undefined
    const [primary, ...additional] = entries
    const safeEdit = withoutJob(validateEdit({
      ...edit, jobId: randomUUID(), sourceId: remap(primaryId), segments,
      ...(soundtracks === undefined ? {} : { soundtracks }),
      ...(videoLayers === undefined ? {} : { videoLayers }),
    }, primary.info, additional.map((entry) => entry.info)))
    commitSources(entries)
    return { edit: safeEdit, sources: entries.map((entry) => entry.info), name: path.parse(projectPath).name }
  }

  return { saveProject, openProject }
}
