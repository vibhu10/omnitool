import { desktop } from '../../../shared/services/desktop'
import type { PdfFile } from '../../../shared/types/desktop'

let files: PdfFile[] = []
let request: { fileId: string } | undefined
const listeners = new Set<() => void>()
function publish(next: PdfFile[]) {
  files = next
  listeners.forEach((listener) => listener())
}
export const PdfService = {
  getSnapshot: () => files,
  getRequest: () => request,
  subscribe: (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
  async add() {
    const opened = await desktop().documents.choosePdfs()
    this.receive(opened)
    return opened
  },
  async reopen(id: string) {
    const file = await desktop().documents.reopenPdf(id)
    this.receive([file])
    return file
  },
  receive(opened: PdfFile[], selectedId?: string) {
    if (!opened.length) return
    if (selectedId) request = { fileId: selectedId }
    publish(Array.from(new Map([...files, ...opened].map((file) => [file.id, file])).values()))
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
