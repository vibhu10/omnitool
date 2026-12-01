import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

const version = '9.1'
const cache = path.resolve('.cache', 'media')
const destination = path.join(cache, 'bin')
const windows = process.platform === 'win32'
const suffix = windows ? '.exe' : ''
const programs = ['ffmpeg' + suffix, 'ffprobe' + suffix]
await mkdir(destination, { recursive: true })

let source = process.env.OMNITOOL_MEDIA_BIN_DIR
if (windows && process.arch === 'x64' && !source) {
  const archive = path.join(cache, 'ffmpeg-' + version + '-essentials.7z')
  const archiveHash = '835b9a733445ba7a56a37a26cf7bde84e2f3ce7da2a8ec984276bb2abb1b922c'
  let bytes
  try { bytes = await readFile(archive) }
  catch (error) {
    if (error.code !== 'ENOENT') throw error
    const url = 'https://github.com/GyanD/codexffmpeg/releases/download/' + version + '/ffmpeg-' + version + '-essentials_build.7z'
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000) })
    if (!response.ok) throw new Error('Could not obtain the pinned FFmpeg Windows release.')
    bytes = Buffer.from(await response.arrayBuffer())
    if (createHash('sha256').update(bytes).digest('hex') !== archiveHash) throw new Error('The FFmpeg archive checksum did not match.')
    await writeFile(archive, bytes)
  }
  if (createHash('sha256').update(bytes).digest('hex') !== archiveHash) throw new Error('The FFmpeg archive checksum did not match.')
  const folder = 'ffmpeg-' + version + '-essentials_build'
  const extract = spawnSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'),
    ['-xf', archive, '-C', cache, ...programs.map((program) => folder + '/bin/' + program), folder + '/LICENSE'],
    { stdio: 'inherit', windowsHide: true })
  if (extract.error || extract.status !== 0) throw new Error('Could not extract the verified FFmpeg archive.')
  source = path.join(cache, folder, 'bin')
  await copyFile(path.join(cache, folder, 'LICENSE'), path.join(destination, 'LICENSE'))
} else {
  if (!source) throw new Error('Set OMNITOOL_MEDIA_BIN_DIR to native FFmpeg and FFprobe 9.1 or later, with their LICENSE file.')
  source = path.resolve(source)
  await copyFile(path.join(source, 'LICENSE'), path.join(destination, 'LICENSE'))
}

for (const program of programs) {
  const from = path.join(source, program)
  if (!(await stat(from)).isFile()) throw new Error('Missing native ' + program + '.')
  const result = spawnSync(from, ['-version'], { encoding: 'utf8', windowsHide: true })
  const match = /^(?:ffmpeg|ffprobe) version (\d+)\.(\d+)/.exec(result.stdout ?? '')
  if (result.error || result.status !== 0 || !match || Number(match[1]) < 9 || (Number(match[1]) === 9 && Number(match[2]) < 1))
    throw new Error('Provide native FFmpeg and FFprobe 9.1 or later.')
  const to = path.join(destination, program)
  if (from !== to) await copyFile(from, to)
}
console.log('Prepared native FFmpeg and FFprobe.')
