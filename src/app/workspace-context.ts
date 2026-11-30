import { createContext, useContext } from 'react'
import type { Note, WorkspaceData } from '../shared/types/desktop'

export interface WorkspaceContextValue {
  data?: WorkspaceData
  error?: string
  savingNotes: boolean
  editNote(note: Note): void
  flushNotes(): Promise<boolean>
  run(task: () => Promise<unknown>): Promise<boolean>
  clearError(): void
}
export const WorkspaceContext = createContext<WorkspaceContextValue | undefined>(undefined)
export function useWorkspace() {
  const value = useContext(WorkspaceContext)
  if (!value) throw new Error('WorkspaceProvider is required.')
  return value
}
