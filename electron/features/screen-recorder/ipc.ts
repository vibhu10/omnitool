import { electron } from '../../shared/runtime'
import type { RegisterIpc } from '../../shared/ipc'
import { RecordingStore } from './RecordingStore'

export function registerRecorder(
  register: RegisterIpc,
  store: RecordingStore,
  notify: (title: string, body: string) => void,
) {
  register('screenRecorder:listSources', async (mode) => {
    if (mode !== undefined && !['screen', 'monitor', 'window'].includes(String(mode)))
      throw new Error('Invalid capture mode.')
    const primary = String(electron.screen.getPrimaryDisplay().id)
    const sources = await electron.desktopCapturer.getSources({
      // PipeWire returns a window source when both types are requested. Ask for
      // the chosen mode so the system picker and our selector stay consistent.
      types: mode === 'window' ? ['window'] : mode ? ['screen'] : ['screen', 'window'],
      thumbnailSize: { width: 640, height: 360 },
    })
    return sources.map((source) => ({
      id: source.id,
      name: source.name,
      displayId: source.display_id,
      thumbnail: source.thumbnail.toDataURL(),
      isPrimary: source.id.startsWith('screen:') && source.display_id === primary,
    }))
  })
  register('screenRecorder:getCapabilities', () => ({
    systemAudio: process.platform === 'win32',
    globalShortcut: electron.globalShortcut.isRegistered('CommandOrControl+Shift+R'),
  }))
  register('screenRecorder:beginRecording', () => store.begin())
  register('screenRecorder:appendRecording', (id, data) => store.append(id, data))
  register('screenRecorder:finishRecording', async (id, duration) => {
    const entry = await store.finish(id, duration)
    notify('Recording saved', `${entry.name} saved to Documents/OmniTool/Recordings.`)
    return entry
  })
  register('screenRecorder:cancelRecording', (id) => store.cancel(id))
  register('screenRecorder:getRecordings', () => store.list())
  register('screenRecorder:deleteRecording', (name) => store.delete(name))
  register('screenRecorder:renameRecording', (name, next) => store.rename(name, next))
  register('screenRecorder:openRecording', async (name) => {
    const error = await electron.shell.openPath(await store.existing(name))
    if (error) throw new Error(error)
  })
  register('screenRecorder:openFolder', async () => {
    await store.ensureDirectory()
    const error = await electron.shell.openPath(store.directory)
    if (error) throw new Error(error)
  })
}
