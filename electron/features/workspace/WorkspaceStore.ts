import fs from 'node:fs/promises'
import { billingKeyPattern } from '../../../src/shared/types/billing'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type {
  AppSettings,
  Note,
  Reminder,
  SavedColor,
  ToolId,
  WorkspaceBackup,
  WorkspaceData,
} from '../../../src/shared/types/desktop'
import { booleanValue, idValue, isMissing, recordValue, stringValue } from '../../shared/validation'

export const defaultSettings: AppSettings = {
  notifications: true,
  clipboardTracking: false,
  startPage: 'screen-recorder',
  theme: 'system',
}
export const maxBackupBytes = 50 * 1024 * 1024
const toolIds: ToolId[] = [
  'resume-builder',
  'video-studio',
  'file-studio',
  'screen-recorder',
  'pdf-tools',
  'color-picker',
  'website-inspector',
  'notes',
  'clipboard',
  'reminders',
  'settings',
]

function settingsPatchValue(input: unknown): Partial<AppSettings> {
  const data = recordValue(input)
  const settings: Partial<AppSettings> = {}
  for (const key of Object.keys(data)) {
    if (!['notifications', 'clipboardTracking', 'startPage', 'theme'].includes(key))
      throw new Error('Invalid preference.')
  }
  if ('notifications' in data) settings.notifications = booleanValue(data.notifications)
  if ('clipboardTracking' in data) settings.clipboardTracking = booleanValue(data.clipboardTracking)
  if ('startPage' in data) {
    if (!toolIds.includes(data.startPage as ToolId)) throw new Error('Invalid start page.')
    settings.startPage = data.startPage as ToolId
  }
  if ('theme' in data) {
    if (!['system', 'dark', 'light'].includes(String(data.theme)))
      throw new Error('Invalid theme preference.')
    settings.theme = data.theme as AppSettings['theme']
  }
  return settings
}

function settingsValue(input: unknown): AppSettings {
  const data = recordValue(input)
  if (!['notifications', 'clipboardTracking', 'startPage'].every((key) => key in data))
    throw new Error('Invalid workspace preferences.')
  return { ...defaultSettings, ...settingsPatchValue(data) }
}

function dateValue(input: unknown) {
  const date = stringValue(input, 'date', 40)
  if (!Number.isFinite(Date.parse(date))) throw new Error('Invalid date.')
  return new Date(date).toISOString()
}

function noteValue(input: unknown): Note {
  const data = recordValue(input)
  return {
    id: idValue(data.id),
    title: stringValue(data.title, 'note title', 200),
    body: stringValue(data.body, 'note', 1_000_000),
    pinned: booleanValue(data.pinned),
    updatedAt: new Date().toISOString(),
  }
}

function reminderValue(input: unknown): Reminder {
  const data = recordValue(input)
  const title = stringValue(data.title, 'reminder title', 200).trim()
  const dueAt = stringValue(data.dueAt, 'reminder date')
  if (
    !title ||
    !Number.isFinite(Date.parse(dueAt)) ||
    !['none', 'daily', 'weekly'].includes(String(data.repeat))
  )
    throw new Error('Enter a title and valid reminder date.')
  return {
    id: idValue(data.id),
    title,
    dueAt: new Date(dueAt).toISOString(),
    repeat: data.repeat as Reminder['repeat'],
    completed: booleanValue(data.completed),
  }
}

function colorValue(input: unknown): SavedColor {
  const data = recordValue(input)
  const hex = stringValue(data.hex, 'color', 7)
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error('Enter a six-digit HEX color.')
  return {
    id: idValue(data.id),
    name: stringValue(data.name, 'color name', 80),
    hex: hex.toUpperCase(),
  }
}

function collectionValue<T extends { id: string }>(
  input: unknown,
  parse: (value: unknown) => T,
  max = Number.MAX_SAFE_INTEGER,
): T[] {
  if (!Array.isArray(input) || input.length > max) throw new Error('Invalid workspace collection.')
  const values = input.map(parse)
  if (new Set(values.map((value) => value.id)).size !== values.length)
    throw new Error('Workspace contains duplicate identifiers.')
  return values
}

function workspaceValue(input: unknown): WorkspaceData {
  const data = recordValue(input)
  return {
    notes: collectionValue(data.notes, (value) => ({
      ...noteValue(value),
      updatedAt: dateValue(recordValue(value).updatedAt),
    })),
    clipboard: collectionValue(
      data.clipboard,
      (value) => {
        const entry = recordValue(value)
        return {
          id: idValue(entry.id),
          text: stringValue(entry.text, 'clipboard text', 100_000),
          createdAt: dateValue(entry.createdAt),
        }
      },
      100,
    ),
    reminders: collectionValue(data.reminders, (value) => {
      const entry = recordValue(value)
      return {
        ...reminderValue(entry),
        ...(entry.notifiedAt === undefined ? {} : { notifiedAt: dateValue(entry.notifiedAt) }),
      }
    }),
    colors: collectionValue(data.colors, colorValue),
    settings: settingsValue(data.settings),
  }
}

function backupValue(input: unknown): WorkspaceData {
  const backup = recordValue(input)
  if (backup.format !== 'omnitool-workspace' || backup.version !== 1)
    throw new Error('Choose an OmniTool workspace backup with a supported version.')
  dateValue(backup.exportedAt)
  return workspaceValue(backup.data)
}

function upsert<T extends { id: string }>(items: T[], item: T) {
  const index = items.findIndex((existing) => existing.id === item.id)
  if (index === -1) items.unshift(item)
  else items[index] = item
}

export class WorkspaceStore {
  private data: WorkspaceData = {
    notes: [],
    clipboard: [],
    reminders: [],
    colors: [],
    settings: { ...defaultSettings },
  }
  private queue: Promise<unknown> = Promise.resolve()
  constructor(
    readonly directory: string,
    private changed: (data: WorkspaceData) => void = () => undefined,
  ) {}

  async load() {
    await fs.mkdir(this.directory, { recursive: true })
    try {
      this.data = workspaceValue(
        JSON.parse(await fs.readFile(path.join(this.directory, 'workspace.json'), 'utf8')),
      )
    } catch (error) {
      if (!isMissing(error))
        throw new Error('Could not load workspace.json. Your existing data has been preserved.', {
          cause: error,
        })
    }
  }

  snapshot() {
    return structuredClone(this.data)
  }

  async createBackup(): Promise<WorkspaceBackup> {
    await this.queue
    return {
      format: 'omnitool-workspace',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: this.snapshot(),
    }
  }

  restoreBackup(input: unknown) {
    const restored = backupValue(input)
    return this.mutate((data) => Object.assign(data, restored))
  }

  private mutate(change: (draft: WorkspaceData) => void) {
    const task = this.queue.then(async () => {
      const next = this.snapshot()
      change(next)
      const destination = path.join(this.directory, 'workspace.json')
      const temporary = `${destination}.tmp`
      await fs.writeFile(temporary, JSON.stringify(next, null, 2), 'utf8')
      await fs.rename(temporary, destination)
      this.data = next
      this.changed(this.snapshot())
      return this.snapshot()
    })
    this.queue = task.catch(() => undefined)
    return task
  }

  saveNote(input: unknown) {
    const note = noteValue(input)
    return this.mutate((data) => upsert(data.notes, note))
  }
  deleteNote(input: unknown) {
    const id = idValue(input)
    return this.mutate((data) => {
      data.notes = data.notes.filter((note) => note.id !== id)
    })
  }
  saveReminder(input: unknown) {
    const reminder = reminderValue(input)
    return this.mutate((data) => {
      const existing = data.reminders.find((item) => item.id === reminder.id)
      const scheduleUnchanged =
        existing?.dueAt === reminder.dueAt && existing.repeat === reminder.repeat
      const reactivated = existing?.completed && !reminder.completed
      if (scheduleUnchanged && !reactivated && existing.notifiedAt)
        reminder.notifiedAt = existing.notifiedAt
      upsert(data.reminders, reminder)
    })
  }
  deleteReminder(input: unknown) {
    const id = idValue(input)
    return this.mutate((data) => {
      data.reminders = data.reminders.filter((reminder) => reminder.id !== id)
    })
  }
  saveColor(input: unknown) {
    const color = colorValue(input)
    return this.mutate((data) => upsert(data.colors, color))
  }
  deleteColor(input: unknown) {
    const id = idValue(input)
    return this.mutate((data) => {
      data.colors = data.colors.filter((color) => color.id !== id)
    })
  }
  updateSettings(input: unknown) {
    const settings = settingsPatchValue(input)
    return this.mutate((data) => {
      data.settings = { ...data.settings, ...settings }
    })
  }
  deleteClipboard(input: unknown) {
    const id = idValue(input)
    return this.mutate((data) => {
      data.clipboard = data.clipboard.filter((entry) => entry.id !== id)
    })
  }
  clearClipboard() {
    return this.mutate((data) => {
      data.clipboard = []
    })
  }

  captureClipboard(text: string) {
    return this.mutate((data) => {
      if (!data.settings.clipboardTracking || !text.trim() || text.length > 100_000 || billingKeyPattern.test(text.trim())) return
      data.clipboard = [
        { id: randomUUID(), text, createdAt: new Date().toISOString() },
        ...data.clipboard.filter((entry) => entry.text !== text),
      ].slice(0, 100)
    })
  }

  takeDueReminders(now: Date) {
    const due: Reminder[] = []
    return this.mutate((data) => {
      for (const reminder of data.reminders) {
        if (reminder.completed || reminder.notifiedAt || Date.parse(reminder.dueAt) > now.getTime())
          continue
        due.push({ ...reminder })
        if (reminder.repeat === 'none') reminder.notifiedAt = now.toISOString()
        else {
          const next = new Date(reminder.dueAt)
          const days = reminder.repeat === 'daily' ? 1 : 7
          // Calendar increments retain the local time across daylight-saving changes.
          // Skip missed intervals in one step before the final calendar adjustment.
          const missed = Math.max(1, Math.floor((now.getTime() - next.getTime()) / (days * 86_400_000)))
          next.setDate(next.getDate() + missed * days)
          while (next <= now) next.setDate(next.getDate() + days)
          reminder.dueAt = next.toISOString()
        }
      }
    }).then(() => due)
  }
}
