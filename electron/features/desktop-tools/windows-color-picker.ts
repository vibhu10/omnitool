import { spawn } from 'node:child_process'
import path from 'node:path'
import { electron } from '../../shared/runtime'

export function pickWindowsColor(signal: AbortSignal): Promise<string | null> {
  if (signal.aborted) return Promise.resolve(null)
  const directory = electron.app.isPackaged
    ? path.join(process.resourcesPath, 'native')
    : path.join(process.env.APP_ROOT, '.cache', 'native')
  const executable = path.join(directory, 'OmniTool.ColorPicker.exe')

  return new Promise((resolve, reject) => {
    const child = spawn(executable, [], {
      windowsHide: true,
      shell: false,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    let output = ''
    const abort = () => { child.kill() }
    signal.addEventListener('abort', abort, { once: true })
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (value: string) => {
      output += value
      if (output.length > 32) child.kill()
    })
    child.once('error', () => {
      signal.removeEventListener('abort', abort)
      if (signal.aborted) resolve(null)
      else reject(new Error('Windows screen sampling could not start. Reinstall OmniTool or rebuild the desktop tools.'))
    })
    child.once('close', (code) => {
      signal.removeEventListener('abort', abort)
      if (signal.aborted) {
        resolve(null)
      } else if (code !== 0) {
        reject(new Error('Could not sample this pixel. Try a visible app window.'))
      } else {
        const color = output.trim()
        if (!color || /^#[0-9A-F]{6}$/.test(color)) resolve(color || null)
        else reject(new Error('Windows returned an invalid color.'))
      }
    })
  })
}
