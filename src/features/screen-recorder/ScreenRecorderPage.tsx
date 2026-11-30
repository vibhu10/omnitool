import { ErrorNotice, ToolHeader } from '../../shared/components/ToolUi'
import { RecordingControls } from './components/RecordingControls'
import { RecordingHistory } from './components/RecordingHistory'
import { RecordingPreview } from './components/RecordingPreview'
import { RecordingTimer } from './components/RecordingTimer'
import { RecordingToolbar } from './components/RecordingToolbar'
import { useRecording } from './hooks/useRecording'

export function ScreenRecorderPage() {
  const r = useRecording()
  return (
    <section className="screen-recorder-page">
      <ToolHeader
        title="Screen Recorder"
        detail={
          r.status === 'paused'
            ? 'Recording paused'
            : r.status === 'recording'
              ? 'Recording in progress'
              : r.lastSaved
                ? 'Recording saved'
                : 'New recording'
        }
      >
        <RecordingTimer durationMs={r.durationMs} isActive={r.status === 'recording'} />
        <RecordingControls />
      </ToolHeader>
      <ErrorNotice message={r.error} />
      {r.warning && (
        <p className="warning-notice" role="status">
          {r.warning}
        </p>
      )}
      <RecordingToolbar />
      <p className="helper-text">Choose what to capture, then start recording. Audio is optional. Stop &amp; save keeps your video on this device. <kbd>Ctrl / ⌘ + Shift + R</kbd></p>
      <div className="recorder-layout">
        <RecordingPreview />
        <RecordingHistory />
      </div>
    </section>
  )
}
