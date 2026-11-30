import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { RecordingEntry } from '../../../src/features/screen-recorder/types/recording'
import { idValue, isMissing, stringValue } from '../../shared/validation'

interface PendingRecording {
  fileName: string
  bytes: number
}

export class RecordingStore {
  private sessions = new Map<string, PendingRecording>()
  private queue: Promise<unknown> = Promise.resolve()

  constructor(readonly directory: string) {}
  get active() {
    return this.sessions.size > 0
  }

  interrupt() {
    // Renderer crashes lose in-memory chunks; retain disk fragments for recovery.
    return this.serial(async () => {
      this.sessions.clear()
    })
  }

  private serial<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task)
    this.queue = next.catch(() => undefined)
    return next
  }

  async ensureDirectory() {
    await fs.mkdir(this.directory, { recursive: true })
  }

  resolve(fileName: unknown) {
    const name = stringValue(fileName, 'recording name', 180)
    if (
      !name ||
      path.basename(name) !== name ||
      /[<>:"/\\|?*]/.test(name) ||
      !name.endsWith('.webm')
    ) {
      throw new Error('Invalid recording name.')
    }
    const resolved = path.resolve(this.directory, name)
    if (path.dirname(resolved) !== path.resolve(this.directory))
      throw new Error('Invalid recording path.')
    return resolved
  }

  async existing(fileName: unknown) {
    const filePath = this.resolve(fileName)
    const stats = await fs.lstat(filePath)
    if (!stats.isFile() || stats.isSymbolicLink())
      throw new Error('Recording is not a regular file.')
    return filePath
  }

  begin() {
    return this.serial(async () => {
      if (this.active) throw new Error('A recording is already in progress.')
      await this.ensureDirectory()
      const id = randomUUID()
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const fileName = `Recording-${stamp}-${id.slice(0, 8)}.webm`
      await fs.writeFile(`${this.resolve(fileName)}.partial`, new Uint8Array(), { flag: 'wx' })
      this.sessions.set(id, { fileName, bytes: 0 })
      return id
    })
  }

  append(id: unknown, data: unknown) {
    return this.serial(async () => {
      const session = this.sessions.get(idValue(id))
      if (!session) throw new Error('Recording session has expired.')
      if (
        !(data instanceof ArrayBuffer) ||
        data.byteLength === 0 ||
        data.byteLength > 64 * 1024 * 1024
      ) {
        throw new Error('Invalid recording data.')
      }
      // Retry from the last committed byte, including after a partial filesystem write.
      const handle = await fs.open(`${this.resolve(session.fileName)}.partial`, 'r+')
      try {
        await handle.truncate(session.bytes)
        const buffer = Buffer.from(data)
        let offset = 0
        while (offset < buffer.length) {
          const result = await handle.write(
            buffer,
            offset,
            buffer.length - offset,
            session.bytes + offset,
          )
          if (!result.bytesWritten) throw new Error('Could not write recording data.')
          offset += result.bytesWritten
        }
        session.bytes += buffer.length
      } finally {
        await handle.close()
      }
    })
  }

  finish(id: unknown, duration: unknown) {
    return this.serial(async () => {
      const sessionId = idValue(id)
      const session = this.sessions.get(sessionId)
      if (!session || !session.bytes) throw new Error('No recording data was captured.')
      if (typeof duration !== 'number' || !Number.isFinite(duration) || duration < 0)
        throw new Error('Invalid recording duration.')
      const filePath = this.resolve(session.fileName)
      await fs.writeFile(`${filePath}.json`, JSON.stringify({ durationMs: duration }))
      // A hard link refuses to overwrite a recording that appeared externally.
      await fs.link(`${filePath}.partial`, filePath)
      await fs.unlink(`${filePath}.partial`).catch(() => undefined)
      this.sessions.delete(sessionId)
      return this.entry(session.fileName)
    })
  }

  cancel(id: unknown) {
    return this.serial(async () => {
      const sessionId = idValue(id)
      const session = this.sessions.get(sessionId)
      if (!session) return
      await fs.unlink(`${this.resolve(session.fileName)}.partial`).catch((error) => {
        if (!isMissing(error)) throw error
      })
      await fs.unlink(`${this.resolve(session.fileName)}.json`).catch((error) => {
        if (!isMissing(error)) throw error
      })
      this.sessions.delete(sessionId)
    })
  }

  private async entry(fileName: string): Promise<RecordingEntry> {
    const filePath = await this.existing(fileName)
    const stats = await fs.stat(filePath)
    let durationMs: number | undefined
    try {
      const metadata: unknown = JSON.parse(await fs.readFile(`${filePath}.json`, 'utf8'))
      const duration = (metadata as { durationMs?: unknown })?.durationMs
      if (typeof duration === 'number' && Number.isFinite(duration) && duration >= 0)
        durationMs = duration
    } catch {
      /* Imported recordings may not have duration metadata. */
    }
    return {
      id: fileName,
      fileName,
      name: path.parse(fileName).name,
      size: stats.size,
      createdAt: stats.birthtime.toISOString(),
      durationMs,
    }
  }

  async list() {
    await this.ensureDirectory()
    const entries = await Promise.all(
      (await fs.readdir(this.directory))
        .filter((name) => name.endsWith('.webm'))
        .map((name) => this.entry(name).catch(() => null)),
    )
    return entries
      .filter((entry): entry is RecordingEntry => entry !== null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  rename(fileName: unknown, nextName: unknown) {
    return this.serial(async () => {
      const current = await this.existing(fileName)
      const name = stringValue(nextName, 'recording name', 120)
        .trim()
        .replace(/\.webm$/i, '')
      if (
        !name ||
        name.endsWith('.') ||
        /[<>:"/\\|?*]/.test(name) ||
        Array.from(name).some((char) => char.charCodeAt(0) < 32) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
      ) {
        throw new Error('Choose a valid file name without special characters.')
      }
      const next = this.resolve(`${name}.webm`)
      if (current.toLowerCase() === next.toLowerCase()) return this.list()
      try {
        await fs.link(current, next)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST')
          throw new Error('A recording with that name already exists.')
        throw error
      }
      try {
        await fs.copyFile(`${current}.json`, `${next}.json`).catch((error) => {
          if (!isMissing(error)) throw error
        })
        await fs.unlink(current)
      } catch (error) {
        await fs.unlink(next)
        throw error
      }
      await fs.unlink(`${current}.json`).catch(() => undefined)
      return this.list()
    })
  }

  delete(fileName: unknown) {
    return this.serial(async () => {
      const filePath = await this.existing(fileName)
      await fs.unlink(filePath)
      await fs.unlink(`${filePath}.json`).catch(() => undefined)
      return this.list()
    })
  }
}
