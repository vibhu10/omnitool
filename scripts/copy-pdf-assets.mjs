import { cp, mkdir } from 'node:fs/promises'
import path from 'node:path'

const destination = path.resolve('public', 'pdfjs')
await mkdir(destination, { recursive: true })
await cp(path.resolve('build/icon.png'), path.resolve('public/omnitool-icon.png'))
for (const name of ['cmaps', 'standard_fonts', 'wasm']) {
  await cp(path.resolve('node_modules', 'pdfjs-dist', name), path.join(destination, name), { recursive: true })
}
console.log('Prepared local PDF fonts, character maps, and decoders.')
