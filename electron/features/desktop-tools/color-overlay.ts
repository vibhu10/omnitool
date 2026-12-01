import type { BrowserWindow } from 'electron'
import { electron } from '../../shared/runtime'

const pickerPage = 'data:text/html;charset=utf-8,' + encodeURIComponent(
  '<!doctype html><meta charset=utf-8><meta http-equiv=Content-Security-Policy content="default-src \'none\';img-src data:;style-src \'unsafe-inline\'">' +
  '<title>OmniTool color picker</title><style>body{margin:0;overflow:hidden;background:#111;cursor:crosshair;color:white;font:14px system-ui}img{position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none}aside{position:fixed;left:0;top:0;box-sizing:border-box;display:flex;align-items:center;gap:8px;padding:8px 12px;background:#151927;color:white;border:1px solid #ffffff38;border-radius:9px;box-shadow:0 3px 16px #0006;pointer-events:none}i{width:16px;height:16px;border:1px solid white;border-radius:5px}</style>',
)

// Runs only inside the dedicated sandboxed overlay, on a local screenshot.
async function sampleScreen(url: string) {
  const image = new Image()
  image.src = url
  await image.decode()
  document.body.append(image)
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.drawImage(image, 0, 0)
  const tooltip = document.createElement('aside')
  const swatch = document.createElement('i')
  const label = document.createElement('span')
  label.textContent = 'Click a pixel · Esc cancels'
  tooltip.append(swatch, label)
  document.body.append(tooltip)
  tooltip.style.transform = 'translate(14px, 14px)'
  const hexAt = (event: PointerEvent) => {
    const x = Math.min(canvas.width - 1, Math.max(0, Math.floor(event.clientX * canvas.width / innerWidth)))
    const y = Math.min(canvas.height - 1, Math.max(0, Math.floor(event.clientY * canvas.height / innerHeight)))
    const { data } = context.getImageData(x, y, 1, 1)
    return '#' + [data[0], data[1], data[2]].map((value) => value.toString(16).padStart(2, '0')).join('').toUpperCase()
  }
  return new Promise<string | null>((resolve) => {
    addEventListener('pointermove', (event) => {
      const hex = hexAt(event)
      const left = Math.min(event.clientX + 18, innerWidth - tooltip.offsetWidth - 8)
      const top = Math.min(event.clientY + 18, innerHeight - tooltip.offsetHeight - 8)
      tooltip.style.transform = 'translate(' + left + 'px,' + top + 'px)'
      swatch.style.background = hex
      label.textContent = hex + ' · Esc cancels'
    })
    addEventListener('pointerdown', (event) => resolve(event.button === 0 ? hexAt(event) : null), { once: true })
    addEventListener('keydown', (event) => { if (event.key === 'Escape') resolve(null) })
    addEventListener('contextmenu', (event) => event.preventDefault())
  })
}

export async function pickOverlayColor(signal: AbortSignal) {
  const overlays: BrowserWindow[] = []
  let timeout: ReturnType<typeof setTimeout> | undefined
  let cancel: (() => void) | undefined
  try {
    const displays = electron.screen.getAllDisplays()
    const size = {
      width: Math.min(4096, Math.max(...displays.map((display) => Math.round(display.size.width * display.scaleFactor)))),
      height: Math.min(4096, Math.max(...displays.map((display) => Math.round(display.size.height * display.scaleFactor)))),
    }
    const sources = await electron.desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size })
    if (signal.aborted) return null
    const targets = displays.flatMap((display) => {
      const source = sources.find((entry) => entry.display_id === String(display.id)) ??
        (displays.length === 1 && sources.length === 1 ? sources[0] : undefined)
      return source && !source.thumbnail.isEmpty() ? [{ display, source }] : []
    })
    if (!targets.length) throw new Error('Screen sampling is unavailable. Check your screen recording permission.')
    const picks = targets.map(async ({ display, source }) => {
      const overlay = new electron.BrowserWindow({
        ...display.bounds,
        frame: false, alwaysOnTop: true, skipTaskbar: true, show: false,
        resizable: false, hasShadow: false, backgroundColor: '#111111',
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
      })
      overlays.push(overlay)
      overlay.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      overlay.webContents.on('will-navigate', (event) => event.preventDefault())
      await overlay.loadURL(pickerPage)
      const javascript = '(' + sampleScreen.toString() + ')(' + JSON.stringify(source.thumbnail.toDataURL()) + ')'
      const result: Promise<string | null> = overlay.webContents.executeJavaScript(javascript, true)
      return { overlay, result }
    })
    const loaded = await Promise.all(picks)
    const color = Promise.race([
      ...loaded.map(({ result }) => result),
      new Promise<null>((resolve) => {
        cancel = () => resolve(null)
        timeout = setTimeout(cancel, 90000)
        if (signal.aborted) cancel()
        else signal.addEventListener('abort', cancel, { once: true })
      }),
    ])
    if (signal.aborted) return await color
    loaded.forEach(({ overlay }) => overlay.showInactive())
    const cursorDisplay = electron.screen.getDisplayNearestPoint(electron.screen.getCursorScreenPoint())
    const active = targets.findIndex(({ display }) => display.id === cursorDisplay.id)
    loaded[Math.max(0, active)].overlay.show()
    return await color
  } finally {
    clearTimeout(timeout)
    if (cancel) signal.removeEventListener('abort', cancel)
    overlays.forEach((overlay) => { if (!overlay.isDestroyed()) overlay.destroy() })
  }
}
