import { execFile } from 'node:child_process'
import { mkdir, rename, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

if (process.platform === 'win32') {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const source = path.join(root, 'native', 'windows', 'ColorPicker.cs')
  const directory = path.join(root, '.cache', 'native')
  const output = path.join(directory, 'OmniTool.ColorPicker.exe')
  const previous = await stat(output).catch(() => null)
  if (!previous || previous.mtimeMs < (await stat(source)).mtimeMs) {
    const system = process.env.SystemRoot ?? 'C:\\Windows'
    const candidates = ['Framework64', 'Framework'].map((framework) =>
      path.join(system, 'Microsoft.NET', framework, 'v4.0.30319', 'csc.exe'),
    )
    const available = await Promise.all(candidates.map((candidate) => stat(candidate).then(() => true, () => false)))
    const compiler = candidates[available.indexOf(true)]
    if (!compiler) throw new Error('Building the Windows picker requires the .NET Framework C# compiler.')
    await mkdir(directory, { recursive: true })
    const temporary = path.join(directory, 'OmniTool.ColorPicker-' + process.pid + '.exe')
    try {
      await promisify(execFile)(compiler, ['/nologo', '/target:winexe', '/optimize+', '/out:' + temporary, source], {
        windowsHide: true,
      })
      await rename(temporary, output)
      console.log('Built the Windows desktop color picker.')
    } catch (error) {
      if (error.stdout) console.error(error.stdout)
      throw error
    } finally {
      await unlink(temporary).catch(() => undefined)
    }
  }
}
