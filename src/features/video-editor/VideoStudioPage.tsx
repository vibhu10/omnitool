import { useEffect, useRef, useState } from 'react'
import { Film, FolderOpen, Layers2, Video } from 'lucide-react'
import type { VideoSource } from '../../shared/types/video-editor'
import type { OpenedVideoProject } from '../../shared/types/video-project'
import { messageOf } from '../../shared/services/desktop'
import { useRecording } from '../screen-recorder/hooks/useRecording'
import { VideoEditor } from './VideoEditor'
import { videoEditorApi } from './api'

export function VideoStudioPage() {
  const recorder = useRecording()
  const [project, setProject] = useState<{ sources: VideoSource[]; saved?: OpenedVideoProject }>()
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState('')
  const currentRoute = useRef(true)

  useEffect(() => {
    currentRoute.current = true
    return () => { currentRoute.current = false }
  }, [])

  const open = async (load: () => Promise<{ sources: VideoSource[]; saved?: OpenedVideoProject } | null>) => {
    setOpening(true)
    setError('')
    try {
      const next = await load()
      if (!next?.sources.length) return
      if (currentRoute.current) setProject(next)
      else next.sources.forEach((source) => { void videoEditorApi().release(source.id).catch(() => undefined) })
    } catch (failure) { if (currentRoute.current) setError(messageOf(failure)) }
    finally { if (currentRoute.current) setOpening(false) }
  }

  if (project?.sources[0]) return <VideoEditor source={project.sources[0]} initialMedia={project.sources.slice(1)}
    project={project.saved} inline onClose={() => setProject(undefined)} />

  return <section className="video-studio-project">
    <header className="video-studio-landing">
      <span className="video-editor-emblem"><Film size={23} aria-hidden="true" /></span>
      <h2>Video Studio</h2>
      <p>Build a timeline with video, titles, transitions, and audio.</p>
      <div className="tool-actions">
        <button type="button" className="utility-button primary" disabled={opening}
          onClick={() => void open(async () => ({ sources: await videoEditorApi().importVideos() }))}>
          <FolderOpen size={18} />{opening ? 'Opening media...' : 'Import videos'}
        </button>
        <button type="button" className="utility-button" disabled={opening} onClick={() => void open(async () => {
          const saved = await videoEditorApi().openProject()
          return saved && { sources: saved.sources, saved }
        })}><Layers2 size={17} /> Open project</button>
      </div>
    </header>
    {error && <p className="error-notice" role="alert">{error}</p>}
    {recorder.recentRecordings.length > 0 && <div className="video-studio-recordings">
      <h3>Edit a recording</h3>
      <div className="video-media-grid">
        {recorder.recentRecordings.slice(0, 8).map((recording) =>
          <button key={recording.id} className="video-media-item" disabled={opening} onClick={() =>
            void open(async () => ({ sources: [await videoEditorApi().openRecording(recording.fileName)] }))}>
            <Video size={17} aria-hidden="true" />
            <span><strong title={recording.name}>{recording.name}</strong><small>Open in Video Studio</small></span>
          </button>,
        )}
      </div>
    </div>}
  </section>
}

export default VideoStudioPage
