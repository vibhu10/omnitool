import { useRef, useState } from 'react'
import { Bell, Check, Clock, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useWorkspace } from '../../app/workspace-context'
import { desktop } from '../../shared/services/desktop'
import { ConfirmDialog, IconButton, ToolHeader } from '../../shared/components/ToolUi'
import type { Reminder } from '../../shared/types/desktop'

function localDate(value: string) {
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
function newReminder(): Reminder {
  return {
    id: crypto.randomUUID(),
    title: '',
    dueAt: new Date(Date.now() + 3_600_000).toISOString(),
    repeat: 'none',
    completed: false,
  }
}
export function RemindersPage() {
  const { data, run } = useWorkspace()
  const [draft, setDraft] = useState<Reminder>(() => newReminder())
  const editingOriginal = useRef<Reminder>()
  const [tab, setTab] = useState<'active' | 'completed'>('active')
  const [remove, setRemove] = useState<Reminder>()
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const reminders = (data?.reminders ?? [])
    .filter((reminder) => reminder.completed === (tab === 'completed'))
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
  const isEditing = data?.reminders.some((reminder) => reminder.id === draft.id)
  const save = async () => {
    setBusy(true)
    // A recurring reminder may advance while its editor is open. Keep that
    // schedule if the user edited only its title or another unrelated field.
    const latest = data?.reminders.find((item) => item.id === draft.id)
    const original = editingOriginal.current
    const request = latest && original ? {
      ...draft,
      dueAt: draft.dueAt === original.dueAt ? latest.dueAt : draft.dueAt,
      repeat: draft.repeat === original.repeat ? latest.repeat : draft.repeat,
      completed: draft.completed === original.completed ? latest.completed : draft.completed,
    } : draft
    if (await run(() => desktop().workspace.saveReminder(request))) {
      setDraft(newReminder())
      editingOriginal.current = undefined
    }
    setBusy(false)
  }
  return (
    <section className="tool-page">
      <ToolHeader title="Reminders" detail="Desktop notifications while OmniTool is running">
        <div className="segmented">
          <button aria-pressed={tab === 'active'} onClick={() => setTab('active')}>
            Active
          </button>
          <button aria-pressed={tab === 'completed'} onClick={() => setTab('completed')}>
            Completed
          </button>
        </div>
      </ToolHeader>
      <form
        className="reminder-form"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <label>
          Reminder
          <input
            aria-label="Reminder title"
            required
            maxLength={200}
            placeholder="Reminder title"
            value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
          />
        </label>
        <label>
          Due date
          <input
            aria-label="Reminder date"
            required
            type="datetime-local"
            value={localDate(draft.dueAt)}
            onChange={(event) => {
              const date = new Date(event.target.value)
              if (Number.isFinite(date.getTime()))
                setDraft({ ...draft, dueAt: date.toISOString() })
            }}
          />
        </label>
        <label>
          Repeat
          <select
            aria-label="Repeat reminder"
            value={draft.repeat}
            onChange={(event) =>
              setDraft({ ...draft, repeat: event.target.value as Reminder['repeat'] })
            }
          >
            <option value="none">Does not repeat</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
          </select>
        </label>
        <button className="utility-button primary" disabled={busy || !data} type="submit">
          {isEditing ? <Check size={17} /> : <Plus size={17} />}
          {isEditing ? 'Save reminder' : 'Add reminder'}
        </button>
        {isEditing && (
          <IconButton
            icon={X}
            label="Cancel editing reminder"
            onClick={() => { setDraft(newReminder()); editingOriginal.current = undefined }}
          />
        )}
      </form>
      <div className="reminder-list">
        {reminders.map((reminder) => (
          <article className="reminder-row" key={reminder.id}>
            <IconButton
              icon={reminder.completed ? Check : Bell}
              label={reminder.completed ? 'Mark reminder active' : 'Complete reminder'}
              onClick={() =>
                void run(() =>
                  desktop().workspace.saveReminder({ ...reminder, completed: !reminder.completed }),
                )
              }
            />
            <div>
              <strong>{reminder.title}</strong>
              <span
                className={
                  Date.parse(reminder.dueAt) < Date.now() && !reminder.completed
                    ? 'overdue'
                    : 'muted'
                }
              >
                {new Date(reminder.dueAt).toLocaleString()}
                {reminder.repeat !== 'none' && ` / ${reminder.repeat}`}
                {reminder.notifiedAt && ' / Notified'}
              </span>
            </div>
            <div className="tool-actions">
              {!reminder.completed && (
                <IconButton
                  icon={Clock}
                  label="Snooze reminder for 5 minutes"
                  onClick={() =>
                    void run(() =>
                      desktop().workspace.saveReminder({
                        ...reminder,
                        dueAt: new Date(Date.now() + 300_000).toISOString(),
                        notifiedAt: undefined,
                      }),
                    )
                  }
                />
              )}
              <IconButton
                icon={Pencil}
                label="Edit reminder"
                onClick={() => { editingOriginal.current = reminder; setDraft({ ...reminder }) }}
              />
              <IconButton
                icon={Trash2}
                label="Delete reminder"
                onClick={() => setRemove(reminder)}
              />
            </div>
          </article>
        ))}
      </div>
      {!reminders.length && (
        <div className="tool-empty">
          <Bell size={36} />
          <span>No {tab} reminders</span>
        </div>
      )}
      {remove && (
        <ConfirmDialog
          title="Delete reminder?"
          busy={deleting}
          onCancel={() => setRemove(undefined)}
          onConfirm={() => {
            setDeleting(true)
            void run(() => desktop().workspace.deleteReminder(remove.id)).then((ok) => {
              if (ok) setRemove(undefined)
              setDeleting(false)
            })
          }}
        >
          {remove.title} will be deleted.
        </ConfirmDialog>
      )}
    </section>
  )
}
