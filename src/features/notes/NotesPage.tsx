import { useEffect, useState } from 'react'
import { Download, FileText, Pin, Plus, Save, Search, Trash2 } from 'lucide-react'
import { useWorkspace } from '../../app/workspace-context'
import { desktop } from '../../shared/services/desktop'
import { ConfirmDialog, IconButton, ToolHeader } from '../../shared/components/ToolUi'
import type { Note } from '../../shared/types/desktop'

export function NotesPage() {
  const { data, savingNotes, editNote, flushNotes, run } = useWorkspace()
  const [selectedId, setSelectedId] = useState<string>()
  const [query, setQuery] = useState('')
  const [remove, setRemove] = useState<Note>()
  const [busy, setBusy] = useState(false)
  const notes = [...(data?.notes ?? [])].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt),
  )
  const filtered = notes.filter((note) =>
    (note.title + ' ' + note.body).toLowerCase().includes(query.toLowerCase()),
  )
  const selected = filtered.find((note) => note.id === selectedId) ?? filtered[0]
  useEffect(() => {
    const saveShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void flushNotes()
      }
    }
    window.addEventListener('keydown', saveShortcut)
    return () => window.removeEventListener('keydown', saveShortcut)
  }, [flushNotes])
  const create = async () => {
    const note: Note = {
      id: crypto.randomUUID(),
      title: 'Untitled note',
      body: '',
      pinned: false,
      updatedAt: new Date().toISOString(),
    }
    if (await run(() => desktop().workspace.saveNote(note))) {
      setSelectedId(note.id)
      setQuery('')
    }
  }
  return (
    <section className="tool-page">
      <ToolHeader title="Notes" detail={`${notes.length} notes`}>
        <button className="utility-button primary" disabled={!data} onClick={() => void create()}>
          <Plus size={17} />
          New note
        </button>
      </ToolHeader>
      <div className="notes-layout">
        <aside className="notes-list">
          <label className="filter-input">
            <Search size={16} />
            <input
              aria-label="Search notes"
              placeholder="Search notes"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          {filtered.map((note) => (
            <button
              className={`note-row ${note.id === selected?.id ? 'is-selected' : ''}`}
              key={note.id}
              onClick={() => setSelectedId(note.id)}
            >
              <strong>
                {note.pinned && <Pin size={13} />}
                {note.title || 'Untitled note'}
              </strong>
              <span>{note.body.slice(0, 90) || 'Empty note'}</span>
              <time>{new Date(note.updatedAt).toLocaleDateString()}</time>
            </button>
          ))}
          {!filtered.length && (
            <p className="empty-copy">{query ? 'No matching notes' : 'No notes yet'}</p>
          )}
        </aside>
        {selected ? (
          <div className="note-editor">
            <div className="editor-toolbar">
              <span className="muted" role="status">
                {savingNotes ? 'Unsaved changes' : 'Saved locally'}
              </span>
              <div className="tool-actions">
                <IconButton
                  icon={Pin}
                  label={selected.pinned ? 'Unpin note' : 'Pin note'}
                  aria-pressed={selected.pinned}
                  onClick={() => editNote({ ...selected, pinned: !selected.pinned })}
                />
                <IconButton icon={Save} label="Save note" onClick={() => void flushNotes()} />
                <IconButton
                  icon={Download}
                  label="Export note"
                  onClick={() =>
                    void run(() =>
                      desktop().workspace.exportText(
                        `${selected.title || 'note'}.md`,
                        `# ${selected.title}\n\n${selected.body}`,
                      ),
                    )
                  }
                />
                <IconButton icon={Trash2} label="Delete note" onClick={() => setRemove(selected)} />
              </div>
            </div>
            <input
              className="note-title"
              aria-label="Note title"
              maxLength={200}
              value={selected.title}
              onChange={(event) => editNote({ ...selected, title: event.target.value })}
            />
            <textarea
              className="note-body"
              aria-label="Note body"
              placeholder="Start writing..."
              maxLength={1_000_000}
              value={selected.body}
              onChange={(event) => editNote({ ...selected, body: event.target.value })}
            />
            <footer className="editor-footer">
              <span>
                {selected.body.trim() ? selected.body.trim().split(/\s+/).length : 0} words
              </span>
              <span>{selected.body.length} characters</span>
            </footer>
          </div>
        ) : (
          <div className="tool-empty">
            <FileText size={36} />
            <span>No note selected</span>
          </div>
        )}
      </div>
      {remove && (
        <ConfirmDialog
          title="Delete note?"
          busy={busy}
          onCancel={() => setRemove(undefined)}
          onConfirm={() => {
            setBusy(true)
            void flushNotes()
              .then((saved) =>
                saved ? run(() => desktop().workspace.deleteNote(remove.id)) : false,
              )
              .then((ok) => {
                if (ok) setRemove(undefined)
                setBusy(false)
              })
          }}
        >
          {remove.title || 'Untitled note'} will be permanently deleted.
        </ConfirmDialog>
      )}
    </section>
  )
}
