import { _electron as electron } from '@playwright/test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const root = path.resolve('.')
const scratch = path.join(root, '.cache', 'brand-render')
await mkdir(scratch, { recursive: true })
const svg = await readFile(path.join(root, 'public', 'omnitool.svg'), 'utf8')
await writeFile(path.join(root, 'build', 'icon.svg'), svg)
const main = path.join(scratch, 'main.cjs')
await writeFile(main, `const {app,BrowserWindow}=require('electron');app.setPath('userData',${JSON.stringify(path.join(scratch, 'profile'))});app.whenReady().then(()=>{new BrowserWindow({width:1024,height:1024,show:false,webPreferences:{sandbox:true}}).loadURL('about:blank')});`)
const env = { ...process.env, TEMP: path.join(root, '.cache', 'temp'), TMP: path.join(root, '.cache', 'temp') }
delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: [main], env })
try {
  const page = await app.firstWindow()
  await page.setViewportSize({ width: 1024, height: 1024 })
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:1024px;height:1024px}</style>${svg}`)
  await page.locator('svg').screenshot({ path: path.join(root, 'build', 'icon.png'), omitBackground: true })
} finally {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((window) => window.destroy())).catch(() => undefined)
  await app.close()
}
console.log('Rendered the shared vector brand to build/icon.png.')
