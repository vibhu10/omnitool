import { AppWindow, Monitor, Mic, Volume2, RefreshCw, MonitorCheck } from 'lucide-react'
import { IconButton } from '../../../shared/components/ToolUi'
import { useRecording } from '../hooks/useRecording'
import type { RecordingMode, RecordingQuality } from '../types/recording'

const modes = [
  { label: 'Entire screen', value: 'screen', icon: Monitor },
  { label: 'Window', value: 'window', icon: AppWindow },
  { label: 'Monitor', value: 'monitor', icon: MonitorCheck },
] as const

export function RecordingToolbar() {
  const r = useRecording()
  const disabled = !['idle', 'error'].includes(r.status) || r.canRetry || r.loadingSources
  const filtered = r.sources.filter((source) =>
    r.mode === 'window' ? source.id.startsWith('window:') : source.id.startsWith('screen:'),
  )
  return (
    <section className="recorder-toolbar">
      <div className="segmented" aria-label="Recording mode">
        {modes.map(({ label, value, icon: Icon }) => (
          <button
            key={value}
            aria-pressed={r.mode === value}
            disabled={disabled}
            onClick={() => r.setMode(value as RecordingMode)}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>
      <div className="recorder-source-field">
        <select
          aria-label="Capture source"
          disabled={disabled || r.mode === 'screen' || r.loadingSources}
          value={r.activeSource?.id ?? ''}
          onChange={(event) => {
            const source = filtered.find((item) => item.id === event.target.value)
            if (source) r.selectSource(source)
          }}
        >
          {!filtered.length && (
            <option value="">
              {r.loadingSources ? 'Loading sources...' : 'No sources available'}
            </option>
          )}
          {filtered.map((source) => (
            <option key={source.id} value={source.id}>
              {source.name}
            </option>
          ))}
        </select>
        <IconButton
          icon={RefreshCw}
          label="Refresh capture sources"
          disabled={disabled || r.loadingSources || !r.isSupported}
          onClick={() => void r.refreshSources()}
        />
      </div>
      <div className="audio-options">
        <select aria-label="Recording quality" title="Balance file size and video detail" disabled={disabled} value={r.quality} onChange={(event) => r.setQuality(event.target.value as RecordingQuality)}>
          <option value="high">High quality · 30 fps</option>
          <option value="balanced">Balanced · 30 fps</option>
          <option value="compact">Small file · 15 fps</option>
        </select>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={r.includeMicrophone}
            disabled={disabled}
            onChange={(event) => r.setIncludeMicrophone(event.target.checked)}
          />
          <Mic size={16} />
          Microphone
        </label>
        <label
          className="toggle-row"
          title={
            r.capabilities?.systemAudio
              ? 'All system output, including other apps'
              : 'System audio is available on Windows in this build'
          }
        >
          <input
            type="checkbox"
            checked={r.includeSystemAudio}
            disabled={disabled || !r.capabilities?.systemAudio}
            onChange={(event) => r.setIncludeSystemAudio(event.target.checked)}
          />
          <Volume2 size={16} />
          System audio
        </label>
      </div>
    </section>
  )
}
