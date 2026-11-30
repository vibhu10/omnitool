import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const folder = process.argv[2] ?? `release/${version}`
const names = (await readdir(folder)).filter((name) => /\.(exe|dmg|zip|AppImage|deb)$/.test(name)).sort()
if (names.length === 0) throw new Error(`No release packages found in ${folder}`)
const lines = []
for (const name of names) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(join(folder, name))) hash.update(chunk)
  lines.push(`${hash.digest('hex')}  ${name}`)
}
await writeFile(join(folder, 'SHA256SUMS.txt'), `${lines.join('\n')}\n`)
console.log(`Wrote checksums for ${names.length} package(s) in ${folder}`)
