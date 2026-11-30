import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Note, WorkspaceData } from '../shared/types/desktop'
import { desktop, messageOf } from '../shared/services/desktop'
import { WorkspaceContext } from './workspace-context'

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<WorkspaceData>()
  const [error, setError] = useState<string>()
  const [savingNotes, setSavingNotes] = useState(false)
  const drafts = useRef(new Map<string, Note>())
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const flushing = useRef<Promise<boolean>>()
  const merge = useCallback((next: WorkspaceData) => {
    const notes = next.notes.map((note) => drafts.current.get(note.id) ?? note)
    setData({ ...next, notes })
  }, [])
  useEffect(() => {
    if (!window.omniTool) {
      setError('Open the OmniTool desktop app to access local tools.')
      return
    }
    const unsubscribe = desktop().workspace.onChanged(merge)
    void desktop()
      .workspace.getData()
      .then(merge)
      .catch((error) => setError(messageOf(error)))
    return unsubscribe
  }, [merge])
  const run = useCallback(async (task: () => Promise<unknown>) => {
    try {
      await task()
      setError(undefined)
      return true
    } catch (error) {
      setError(messageOf(error))
      return false
    }
  }, [])
  const flushNotes = useCallback(async () => {
    if (flushing.current) return flushing.current
    if (!drafts.current.size) return true
    flushing.current = (async () => {
      try {
        // Edits arriving during a save remain queued until their own write succeeds.
        while (drafts.current.size) {
          for (const [id, note] of drafts.current) {
            await desktop().workspace.saveNote(note)
            if (drafts.current.get(id) === note) drafts.current.delete(id)
          }
        }
        setError(undefined)
        return true
      } catch (error) {
        setError(messageOf(error))
        return false
      } finally {
        setSavingNotes(drafts.current.size > 0)
        flushing.current = undefined
      }
    })()
    return flushing.current
  }, [])
  const editNote = useCallback(
    (note: Note) => {
      const updated = { ...note, updatedAt: new Date().toISOString() }
      drafts.current.set(note.id, updated)
      setSavingNotes(true)
      setData((current) =>
        current
          ? { ...current, notes: current.notes.map((item) => (item.id === note.id ? updated : item)) }
          : current,
      )
      clearTimeout(timer.current)
      timer.current = setTimeout(() => void flushNotes(), 450)
    },
    [flushNotes],
  )
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (drafts.current.size) {
        event.preventDefault()
        event.returnValue = ''
        void flushNotes()
      }
    }
    window.addEventListener('beforeunload', unload)
    return () => {
      window.removeEventListener('beforeunload', unload)
      clearTimeout(timer.current)
    }
  }, [flushNotes])
  return (
    <WorkspaceContext.Provider
      value={{
        data,
        error,
        savingNotes,
        editNote,
        flushNotes,
        run,
        clearError: () => setError(undefined),
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  )
}
