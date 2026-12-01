import { desktop } from '../../shared/services/desktop'
import type { FileOutput } from './conversion'

export const fileSize = (bytes: number) => {
  if (bytes >= 1024 ** 2) return (bytes / 1024 ** 2).toFixed(1) + ' MB'
  if (bytes >= 1024) return (bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0) + ' KB'
  return bytes + ' B'
}

export async function saveOutput(output: FileOutput) {
  if (window.omniTool) return desktop().tools.saveFile(output.name, await output.blob.arrayBuffer())
  const url = URL.createObjectURL(output.blob)
  const link = document.createElement('a')
  link.href = url
  link.download = output.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return true
}
