import { useEffect, useRef } from 'react'
import { Monitor } from 'lucide-react'
import { useRecording } from '../hooks/useRecording'

export function RecordingPreview() {
  const { activeSource, previewStream, status, isSupported, quality } = useRecording()
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const video = ref.current
    if (!video) return
    video.srcObject = previewStream ?? null
    if (previewStream) void video.play().catch(() => undefined)
    return () => {
      video.srcObject = null
    }
  }, [previewStream])
  return (
    <section className="recording-preview">
      <div className="preview-stage">
        {previewStream ? (
          <video autoPlay muted playsInline ref={ref} aria-label="Live recording preview" />
        ) : activeSource?.thumbnail ? (
          <img src={activeSource.thumbnail} alt={activeSource.name} />
        ) : (
          <div className="preview-placeholder">
            <Monitor size={44} />
            <strong>{isSupported ? 'No capture source' : 'Desktop capture'}</strong>
          </div>
        )}
        <div className="preview-badge">
          <span
            className={status === 'recording' ? 'recording-dot is-recording' : 'recording-dot'}
          />
          <span>
            {status === 'recording'
              ? 'Recording'
              : status === 'paused'
                ? 'Paused'
                : 'Source preview'}
          </span>
        </div>
      </div>
      <div className="preview-caption">
        <span>{activeSource?.name ?? 'No source selected'}</span>
        <span>WebM / up to {quality === 'compact' ? 15 : 30} fps</span>
      </div>
    </section>
  )
}
