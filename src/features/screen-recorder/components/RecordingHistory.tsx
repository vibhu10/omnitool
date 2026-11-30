import { useState } from 'react'
import { Check, FolderOpen, Pencil, Play, RefreshCw, Trash2, X, Film, Scissors, FileVideo } from 'lucide-react'
import { ConfirmDialog, ErrorNotice, IconButton } from '../../../shared/components/ToolUi'
import { useRecording } from '../hooks/useRecording'
import type { RecordingEntry } from '../types/recording'
import { formatBytes, formatDuration, formatRecordingDate } from '../utils/format'
import { VideoEditor } from '../../video-editor/VideoEditor'
import { videoEditorApi } from '../../video-editor/api'
import type { VideoSource } from '../../../shared/types/video-editor'
import { messageOf } from '../../../shared/services/desktop'

export function RecordingHistory() {
  const r = useRecording()
  const [rename, setRename] = useState<{ fileName: string; value: string }>()
  const [remove, setRemove] = useState<RecordingEntry>()
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [opening, setOpening] = useState(false)
  const [editor, setEditor] = useState<VideoSource>()
  const [editorError, setEditorError] = useState('')
  const openEditor = async (fileName?: string) => {
    setOpening(true)
    setEditorError('')
    try {
      const source = fileName ? await videoEditorApi().openRecording(fileName) : await videoEditorApi().importVideo()
      if (source) setEditor(source)
    } catch (error) { setEditorError(messageOf(error)) }
    finally { setOpening(false) }
  }
  const recordings = r.recentRecordings.filter((entry) => entry.name.toLowerCase().includes(query.toLowerCase()))
  const save = async (entry: RecordingEntry) => {
    if (!rename?.value.trim() || busy) return
    setBusy(true)
    if (await r.renameRecording(entry, rename.value.trim())) setRename(undefined)
    setBusy(false)
  }
  return (
    <section className="recording-history">
      <div className="history-header">
        <h4>
          Recent recordings <span className="muted">{r.recentRecordings.length}</span>
        </h4>
        <div className="tool-actions">
          <IconButton icon={FileVideo} label={opening ? 'Opening video...' : 'Import video to edit'} disabled={!r.isSupported || opening} onClick={() => void openEditor()} />
          <IconButton
            icon={RefreshCw}
            label="Refresh recordings"
            disabled={!r.isSupported}
            onClick={() => void r.refreshRecordings()}
          />
          <IconButton
            icon={FolderOpen}
            label="Open recording folder"
            disabled={!r.isSupported}
            onClick={() => void r.openRecordingFolder()}
          />
        </div>
      </div>
      <ErrorNotice message={editorError} onDismiss={() => setEditorError('')} />
      {!!r.recentRecordings.length && <input className="recordings-search" type="search" aria-label="Search recordings" placeholder="Find a recording..." value={query} onChange={(event) => setQuery(event.target.value)} />}
      {!r.recentRecordings.length ? (
        <div className="history-empty">
          <Film size={30} />
          <span>No recordings yet</span>
          <button className="utility-button" disabled={!r.isSupported || opening} onClick={() => void openEditor()}><FileVideo size={16} />Import a video to edit</button>
        </div>
      ) : (
        <div className="history-list">
          {!recordings.length && <p className="empty-copy">No recordings match your search.</p>}
          {recordings.map((entry) => (
            <article className="history-item" key={entry.id}>
              <div className="history-main">
                {rename?.fileName === entry.fileName ? (
                  <input
                    aria-label="Recording name"
                    maxLength={120}
                    autoFocus
                    value={rename.value}
                    onChange={(event) =>
                      setRename({ fileName: entry.fileName, value: event.target.value })
                    }
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void save(entry)
                      if (event.key === 'Escape') setRename(undefined)
                    }}
                  />
                ) : (
                  <strong title={entry.name}>{entry.name}</strong>
                )}
                <span>
                  {formatRecordingDate(entry.createdAt)} / {formatBytes(entry.size)}
                  {entry.durationMs !== undefined ? ` / ${formatDuration(entry.durationMs)}` : ''}
                </span>
              </div>
              <div className="history-actions">
                <IconButton icon={Scissors} label={`Edit ${entry.name}`} disabled={opening || busy} onClick={() => void openEditor(entry.fileName)} />
                <IconButton
                  icon={Play}
                  label={`Play ${entry.name}`}
                  onClick={() => void r.openRecording(entry)}
                />
                {rename?.fileName === entry.fileName ? (
                  <>
                    <IconButton
                      icon={Check}
                      label="Save recording name"
                      disabled={busy}
                      onClick={() => void save(entry)}
                    />
                    <IconButton
                      icon={X}
                      label="Cancel rename"
                      onClick={() => setRename(undefined)}
                    />
                  </>
                ) : (
                  <IconButton
                    icon={Pencil}
                    label={`Rename ${entry.name}`}
                    onClick={() => setRename({ fileName: entry.fileName, value: entry.name })}
                  />
                )}
                <IconButton
                  icon={Trash2}
                  label={`Delete ${entry.name}`}
                  onClick={() => setRemove(entry)}
                />
              </div>
            </article>
          ))}
        </div>
      )}
      {editor && <VideoEditor source={editor} onClose={() => setEditor(undefined)} />}
      {remove && (
        <ConfirmDialog
          title="Delete recording?"
          busy={busy}
          onCancel={() => setRemove(undefined)}
          onConfirm={() => {
            setBusy(true)
            void r.deleteRecording(remove).then((ok) => {
              if (ok) setRemove(undefined)
              setBusy(false)
            })
          }}
        >
          {remove.name} will be permanently deleted.
        </ConfirmDialog>
      )}
    </section>
  )
}
