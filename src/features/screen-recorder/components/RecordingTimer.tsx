import { formatDuration } from '../utils/format'

export function RecordingTimer({ durationMs, isActive }: { durationMs: number; isActive: boolean }) {
  return <span className={isActive ? 'recording-timer active' : 'recording-timer'} aria-label="Recording duration">{formatDuration(durationMs)}</span>
}
