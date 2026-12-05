import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, chmod, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const cache = path.resolve('.cache/video-ai')
const runtime = path.join(cache, 'runtime')
const whisperVersion = 'v1.8.4'
const { dependencies } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const onnxVersion = dependencies['onnxruntime-node']
const windows = process.platform === 'win32'
await mkdir(runtime, { recursive: true })

async function obtain(name, url, sha256) {
  const file = path.join(cache, name)
  let bytes
  try { bytes = await readFile(file) }
  catch (error) {
    if (error.code !== 'ENOENT') throw error
    const response = await fetch(url, { signal: AbortSignal.timeout(180_000) })
    if (!response.ok) throw new Error(`Could not download ${name} (HTTP ${response.status}).`)
    bytes = Buffer.from(await response.arrayBuffer())
    if (sha256 && digest(bytes) !== sha256) throw new Error(`${name} did not match its upstream checksum.`)
    await writeFile(file, bytes)
  }
  if (sha256 && digest(bytes) !== sha256) throw new Error(`The cached ${name} did not match its upstream checksum.`)
  return file
}

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

const files = [
  ['ggml-base-q5_1.bin', 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin', '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898'],
  ['pphumanseg.onnx', 'https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/human_segmentation_pphumanseg/human_segmentation_pphumanseg_2023mar.onnx', '552d8a984054e59b5d773d24b9b12022b22046ceb2bbc4c9aaeaceb36a9ddf24'],
  ['WHISPER-LICENSE.txt', `https://raw.githubusercontent.com/ggml-org/whisper.cpp/${whisperVersion}/LICENSE`],
  ['PPHUMANSEG-LICENSE.txt', 'https://raw.githubusercontent.com/opencv/opencv_zoo/main/models/human_segmentation_pphumanseg/LICENSE'],
  ['ONNXRUNTIME-LICENSE.txt', `https://cdn.jsdelivr.net/gh/microsoft/onnxruntime@v${onnxVersion}/LICENSE`],
  ['ONNXRUNTIME-NOTICES.txt', `https://cdn.jsdelivr.net/gh/microsoft/onnxruntime@v${onnxVersion}/ThirdPartyNotices.txt`],
]
await Promise.all(files.map(async ([name, url, hash]) => {
  const cachedName = name.startsWith('ONNXRUNTIME-') ? `${onnxVersion}-${name}` : name
  await copyFile(await obtain(cachedName, url, hash), path.join(runtime, name))
}))

if (windows && process.arch === 'x64' && !process.env.OMNITOOL_WHISPER_CLI) {
  const archive = await obtain(`whisper-${whisperVersion}.zip`,
    `https://github.com/ggml-org/whisper.cpp/releases/download/${whisperVersion}/whisper-bin-x64.zip`,
    '74f973345cb52ef5ba3ec9e7e7af8e48cc8c71722d1528603b80588a11f82e3e')
  const names = ['whisper-cli.exe', 'whisper.dll', 'ggml-base.dll', 'ggml-cpu.dll', 'ggml.dll']
  const tar = path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'tar.exe')
  const extract = spawnSync(tar, ['-xf', archive, '-C', cache, ...names.map((name) => 'Release/' + name)], { stdio: 'inherit', windowsHide: true })
  if (extract.error || extract.status !== 0) throw new Error('Could not unpack the verified whisper.cpp binary.')
  await Promise.all(names.map((name) => copyFile(path.join(cache, 'Release', name), path.join(runtime, name))))
} else if (process.env.OMNITOOL_WHISPER_CLI) {
  const executable = path.join(runtime, windows ? 'whisper-cli.exe' : 'whisper-cli')
  await copyFile(path.resolve(process.env.OMNITOOL_WHISPER_CLI), executable)
  if (!windows) await chmod(executable, 0o755)
} else {
  const executable = path.join(runtime, windows ? 'whisper-cli.exe' : 'whisper-cli')
  await access(executable).catch(() => {
    throw new Error('Set OMNITOOL_WHISPER_CLI to a native whisper.cpp CLI built with BUILD_SHARED_LIBS=OFF.')
  })
}
console.log('Prepared local speech recognition and human segmentation.')
