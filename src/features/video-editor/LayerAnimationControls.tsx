import { videoLayerAnimationOptions, type VideoLayerAnimation } from '../../shared/types/video-editor'

export function LayerAnimationControls({ animation, onChange }: {
  animation: VideoLayerAnimation | undefined
  onChange: (animation: VideoLayerAnimation | undefined) => void
}) {
  const update = (patch: Partial<VideoLayerAnimation>) => {
    const next = { duration: 0.4, ...animation, ...patch }
    onChange(next.enter || next.exit ? next : undefined)
  }
  return <details className="video-control-details">
    <summary>Layer animation</summary>
    <div className="video-field-pair">
      {(['enter', 'exit'] as const).map((key) => <label key={key}>{key === 'enter' ? 'Entrance' : 'Exit'} animation
        <select value={animation?.[key] ?? ''} onChange={(event) => update({ [key]: event.target.value || undefined })}>
          <option value="">None</option>
          {videoLayerAnimationOptions.map(({ kind, label }) => <option key={kind} value={kind}>{label}</option>)}
        </select>
      </label>)}
    </div>
    {animation && <label>Animation duration (s)
      <input type="number" min={0.05} max={3} step={0.05} value={animation.duration} onChange={(event) => {
        if (event.target.value !== '') update({ duration: Math.min(3, Math.max(0.05, Number(event.target.value))) })
      }} />
    </label>}
  </details>
}
