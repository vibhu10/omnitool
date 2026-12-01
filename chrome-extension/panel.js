const find = (selector) => document.querySelector(selector)
const hexPattern = /^#[0-9a-f]{6}$/i
const input = find('#manual')
const status = find('#status')
const swatch = find('#swatch')
const palette = find('#palette')
let hex = '#6865EE'
let colors = []
let storageReady = false
const rgb = (color) => [1, 3, 5].map((index) => parseInt(color.slice(index, index + 2), 16))

function setColor(value) {
  const valid = hexPattern.test(value)
  input.setAttribute('aria-invalid', String(!valid))
  for (const id of ['#copy-hex', '#copy-rgb', '#save']) find(id).disabled = !valid
  if (!valid) return
  hex = value.toUpperCase()
  input.value = hex
  const [red, green, blue] = rgb(hex)
  const bright = 0.2126 * red + 0.7152 * green + 0.0722 * blue > 148
  swatch.style.background = hex
  swatch.style.color = bright ? '#131725' : '#FFFFFF'
  find('#hex').textContent = hex
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    status.textContent = 'Copied ' + (text.length > 32 ? 'palette CSS' : text)
  } catch {
    status.textContent = 'Clipboard access was unavailable.'
  }
}

function renderPalette() {
  find('#empty').hidden = colors.length > 0
  find('#copy-palette').disabled = colors.length === 0
  palette.replaceChildren()
  for (const color of colors) {
    const row = document.createElement('li')
    const use = document.createElement('button')
    use.type = 'button'
    use.className = 'palette-select'
    const dot = document.createElement('span')
    dot.style.background = color
    const text = document.createElement('span')
    text.textContent = color
    use.append(dot, text)
    use.addEventListener('click', () => { setColor(color); void copy(color) })
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'remove'
    remove.textContent = '×'
    remove.setAttribute('aria-label', 'Remove ' + color)
    remove.addEventListener('click', () => { void savePalette(colors.filter((item) => item !== color)) })
    row.append(use, remove)
    palette.append(row)
  }
}

async function savePalette(next) {
  if (!storageReady) { status.textContent = 'Palette storage is starting. Try again.'; return }
  try {
    await chrome.storage.local.set({ colors: next })
    colors = next
    renderPalette()
    status.textContent = 'Palette updated.'
  } catch {
    status.textContent = 'The palette could not be saved.'
  }
}

const picker = find('#pick')
picker.disabled = !window.EyeDropper
picker.addEventListener('click', async () => {
  picker.disabled = true
  status.textContent = 'Click a color or press Esc.'
  try {
    const { sRGBHex } = await new EyeDropper().open()
    setColor(sRGBHex)
    status.textContent = 'Picked ' + hex
  } catch (error) {
    status.textContent = error.name === 'AbortError' ? 'Color sampling canceled.' : 'Screen color sampling is unavailable.'
  } finally {
    picker.disabled = false
  }
})
input.addEventListener('input', () => setColor(input.value.trim()))
find('#copy-hex').addEventListener('click', () => { void copy(hex) })
find('#copy-rgb').addEventListener('click', () => { void copy('rgb(' + rgb(hex).join(', ') + ')') })
find('#save').addEventListener('click', () => { void savePalette([hex, ...colors.filter((item) => item !== hex)].slice(0, 40)) })
find('#copy-palette').addEventListener('click', () => {
  void copy(':root {\n' + colors.map((color, index) => '  --color-' + (index + 1) + ': ' + color + ';').join('\n') + '\n}')
})
chrome.storage.local.get({ colors: [] }).then((stored) => {
  colors = Array.isArray(stored.colors) ? stored.colors.filter((color) => typeof color === 'string' && hexPattern.test(color)).slice(0, 40) : []
  storageReady = true
  renderPalette()
}).catch(() => { status.textContent = 'The palette could not be loaded.' })
setColor(hex)
renderPalette()
