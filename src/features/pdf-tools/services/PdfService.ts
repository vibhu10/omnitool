import { desktop } from '../../../shared/services/desktop'
import type { PdfFile } from '../../../shared/types/desktop'

let files: PdfFile[] = []
const listeners = new Set<() => void>()
function publish(next: PdfFile[]) {
  files = next
  listeners.forEach((listener) => listener())
}
export const PdfService = {
  getSnapshot: () => files,
  subscribe: (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
  async add() {
    publish([...files, ...(await desktop().documents.choosePdfs())])
  },
  async remove(id: string) {
    await desktop().documents.releasePdf(id)
    publish(files.filter((file) => file.id !== id))
  },
  move(id: string, direction: -1 | 1) {
    const index = files.findIndex((file) => file.id === id)
    const next = [...files]
    if (index + direction < 0 || index + direction >= files.length) return
    ;[next[index], next[index + direction]] = [next[index + direction], next[index]]
    publish(next)
  },
}
