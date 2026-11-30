import { Circle, Pause, Play, RotateCcw, Square, Trash2 } from 'lucide-react'
import { IconButton } from '../../../shared/components/ToolUi'
import { useRecording } from '../hooks/useRecording'

export function RecordingControls() {
  const recorder = useRecording()
  const { activeSource, canRetry, isSupported, loadingSources, status } = recorder
  return (
    <div className="tool-actions">
      {canRetry ? (
        <>
          <button className="utility-button primary" onClick={() => void recorder.retrySave()} disabled={status === 'saving'}>
            <RotateCcw size={15} />
            Retry save
          </button>
          <IconButton
            icon={Trash2}
            label="Discard unsaved recording"
            disabled={status === 'saving'}
            onClick={() => {
              if (window.confirm('Discard the unsaved recording?')) void recorder.discardRecording()
            }}
          />
        </>
      ) : status === 'recording' || status === 'paused' ? (
        <>
          <IconButton
            icon={status === 'paused' ? Play : Pause}
            label={status === 'paused' ? 'Resume recording' : 'Pause recording'}
            onClick={status === 'paused' ? recorder.resumeRecording : recorder.pauseRecording}
          />
          <button className="utility-button danger" onClick={recorder.stopRecording}>
            <Square size={15} fill="currentColor" />
            Stop & save
          </button>
        </>
      ) : (
        <button
          className="utility-button record"
          disabled={
            !isSupported ||
            !activeSource ||
            loadingSources ||
            status === 'starting' ||
            status === 'saving'
          }
          onClick={() => void recorder.startRecording()}
        >
          <Circle size={15} fill="currentColor" />
          {status === 'starting'
            ? 'Starting...'
            : status === 'saving'
              ? 'Saving...'
              : 'Start recording'}
        </button>
      )}
    </div>
  )
}
