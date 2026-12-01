import { useEffect, useState } from 'react'
import { colord } from 'colord'
import { Copy, Download, Mouse, Pipette, Plus, Trash2, X } from 'lucide-react'
import { useWorkspace } from '../../app/workspace-context'
import { desktop, messageOf } from '../../shared/services/desktop'
import { ErrorNotice, IconButton, ToolHeader } from '../../shared/components/ToolUi'
import { setDesktopColor, useDesktopColor } from './desktop-color'

export function ColorPickerPage() {
  const { data, run } = useWorkspace()
  const pickedColor = useDesktopColor()
  const [input, setInput] = useState(pickedColor)
  useEffect(() => { setInput(pickedColor) }, [pickedColor])
  const [name, setName] = useState('')
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState<string>()
  const [copied, setCopied] = useState<string>()
  const windowsPicker = window.omniTool?.tools.colorPickerGesture === 'right-hold'
  const color = colord(input)
  const valid = color.isValid()
  const hex = valid ? color.toHex().toUpperCase() : '#000000'
  const formats = [
    ['HEX', hex],
    ['RGB', color.toRgbString()],
    ['HSL', color.toHslString()],
  ]
  const pick = async () => {
    if (!window.omniTool?.tools && !window.EyeDropper) {
      setError('Screen color sampling is unavailable on this system.')
      return
    }
    setPicking(true)
    setError(undefined)
    try {
      const result = window.omniTool?.tools
        ? await desktop().tools.pickColor()
        : (await new window.EyeDropper!().open()).sRGBHex
      if (result) {
        setDesktopColor(result)
        setInput(result.toUpperCase())
        setCopied(undefined)
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError'))
        setError(messageOf(error))
    } finally {
      setPicking(false)
    }
  }
  return (
    <section className="tool-page">
      <ToolHeader title="Color Picker" detail={`${data?.colors.length ?? 0} saved colors`}>
        {picking && window.omniTool ? <button
          type="button"
          className="utility-button"
          onClick={() => void desktop().tools.cancelColorPick().catch((failure: unknown) => setError(messageOf(failure)))}
        ><X size={17} />Cancel picking</button> : <button
          className="utility-button primary"
          disabled={picking || (!window.omniTool?.tools && !window.EyeDropper)}
          onClick={() => void pick()}
        >
          <Pipette size={17} />
          {picking ? 'Sampling...' : 'Pick from screen'}
        </button>}
      </ToolHeader>
      <div className="color-picker-guide">
        <Mouse size={20} aria-hidden="true" />
        <div>
          <strong>{windowsPicker ? 'Hold right-click to pick a color' : 'Click a pixel to pick a color'}</strong>
          <p>{windowsPicker
            ? 'OmniTool minimizes while you use your desktop. Hold the right mouse button over the pixel for about half a second.'
            : 'Choose a pixel from the screen picker. Press Esc to cancel.'}</p>
          <p className="helper-text">Use Ctrl / ⌘ + Shift + C from any app to start or cancel a pick.</p>
        </div>
      </div>
      <ErrorNotice message={error} onDismiss={() => setError(undefined)} />
      <div className="color-workspace">
        <div
          className="color-preview"
          style={{ backgroundColor: hex, color: color.isDark() ? '#ffffff' : '#131516' }}
        >
          <strong>{valid ? hex : 'Invalid color'}</strong>
          <input
            aria-label="Choose color"
            type="color"
            value={hex.toLowerCase()}
            onChange={(event) => setInput(event.target.value.toUpperCase())}
          />
        </div>
        <div className="color-values">
          <label>
            Color value
            <input
              aria-label="Color value"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              aria-invalid={!valid}
            />
          </label>
          {formats.map(([label, value]) => (
            <div className="color-format" key={label}>
              <span>{label}</span>
              <code>{valid ? value : '-'}</code>
              <IconButton
                icon={Copy}
                label={`Copy ${label}`}
                disabled={!valid}
                onClick={() =>
                  void run(() => desktop().workspace.copyText(value)).then((ok) => {
                    if (ok) setCopied(label)
                  })
                }
              />
            </div>
          ))}
          <div className="palette-save">
            <input
              aria-label="Color name"
              placeholder="Color name"
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <button
              className="utility-button primary"
              disabled={!valid || !data}
              onClick={() =>
                void run(() =>
                  desktop().workspace.saveColor({
                    id: crypto.randomUUID(),
                    name: name.trim() || hex,
                    hex,
                  }),
                ).then((ok) => {
                  if (ok) setName('')
                })
              }
            >
              <Plus size={17} />
              Save color
            </button>
          </div>
          <span className="muted" role="status">
            {copied ? `${copied} copied` : valid ? 'sRGB' : 'Enter a valid HEX, RGB, or HSL color.'}
          </span>
        </div>
      </div>
      <ToolHeader title="Saved palette">
        <IconButton
          icon={Download}
          label="Export palette as CSS"
          disabled={!data?.colors.length}
          onClick={() =>
            void run(() =>
              desktop().workspace.exportText(
                'omnitool-palette.css',
                `:root {\n${data?.colors.map((color, index) => `  --color-${index + 1}: ${color.hex};`).join('\n')}\n}\n`,
              ),
            )
          }
        />
      </ToolHeader>
      <div className="palette-grid">
        {data?.colors.map((color) => (
          <article className="palette-item" key={color.id}>
            <button
              className="palette-swatch"
              aria-label={`Select ${color.name}`}
              style={{ backgroundColor: color.hex }}
              onClick={() => setInput(color.hex)}
            />
            <div>
              <strong title={color.name}>{color.name}</strong>
              <code>{color.hex}</code>
            </div>
            <div className="tool-actions">
              <IconButton
                icon={Copy}
                label={`Copy ${color.hex}`}
                onClick={() => void run(() => desktop().workspace.copyText(color.hex))}
              />
              <IconButton
                icon={Trash2}
                label={`Delete color ${color.name}`}
                onClick={() => void run(() => desktop().workspace.deleteColor(color.id))}
              />
            </div>
          </article>
        ))}
      </div>
      {!data?.colors.length && <p className="empty-copy">No saved colors</p>}
    </section>
  )
}
