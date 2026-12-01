import path from 'node:path'
import { electron } from './runtime'

export function mediaBinaries() {
  const folder = electron.app.isPackaged ? path.join(process.resourcesPath, 'media') : path.resolve('.cache', 'media', 'bin')
  const extension = process.platform === 'win32' ? '.exe' : ''
  return {
    ffmpeg: path.join(folder, 'ffmpeg' + extension),
    ffprobe: path.join(folder, 'ffprobe' + extension),
  }
}
