import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { DashboardLayout } from './layouts/DashboardLayout'
import { routes } from './app/routes'
import { WorkspaceProvider } from './app/WorkspaceProvider'
import { useWorkspace } from './app/workspace-context'
import { RecordingProvider } from './features/screen-recorder/RecordingContext'
import { useRecording } from './features/screen-recorder/hooks/useRecording'
import { RecordingControls } from './features/screen-recorder/components/RecordingControls'
import { RecordingTimer } from './features/screen-recorder/components/RecordingTimer'
import { ErrorNotice } from './shared/components/ToolUi'
import { messageOf } from './shared/services/desktop'
import { PdfService } from './features/pdf-tools/services/PdfService'
import { setDesktopColor } from './features/color-picker/desktop-color'
import './App.css'
import './shared/styles/tools.css'
import './shared/styles/modern.css'
import './shared/styles/studio.css'
import './shared/styles/compact.css'

const VideoWorkspace = routes.find(({ id }) => id === 'video-studio')!.component

function Workspace() {
  const [activeRouteId, setActiveRouteId] = useState(routes[0].id)
  const initialized = useRef(false)
  const opening = useRef(false)
  const { data, error, clearError } = useWorkspace()
  const [actionError, setActionError] = useState('')
  const recording = useRecording()
  const [videoOpened, setVideoOpened] = useState(false)
  const videoContainer = useRef<HTMLDivElement>(null)
  const videoActive = activeRouteId === 'video-studio'
  useEffect(() => {
    if (videoActive) setVideoOpened(true)
    else videoContainer.current?.querySelector('video')?.pause()
  }, [videoActive])
  const openPdf = useCallback(() => {
    if (!window.omniTool || opening.current) return
    opening.current = true
    setActionError('')
    void PdfService.add().then((files) => {
      if (!files.length) return
      PdfService.receive(files, files[0].id)
      setActiveRouteId('pdf-tools')
    }).catch((failure: unknown) => setActionError(messageOf(failure))).finally(() => { opening.current = false })
  }, [])
  useEffect(() => {
    const bridge = window.omniTool
    if (!bridge) return
    let active = true
    const acceptExternalPdfs = () => {
      void bridge.documents.takeExternalPdfs().then(({ files, error }) => {
        if (files.length) {
          PdfService.receive(files, files[0].id)
          initialized.current = true
          setActiveRouteId('pdf-tools')
        }
        if (error && active) setActionError(error)
      }).catch((failure: unknown) => { if (active) setActionError(messageOf(failure)) })
    }
    const unsubscribePdfs = bridge.documents.onExternalPdfs(acceptExternalPdfs)
    const unsubscribeColor = bridge.tools.onColorPicked((hex) => {
      initialized.current = true
      setDesktopColor(hex)
      setActiveRouteId('color-picker')
    })
    acceptExternalPdfs()
    return () => { active = false; unsubscribePdfs(); unsubscribeColor() }
  }, [])
  useEffect(() => {
    const preference = data?.settings.theme ?? 'system'
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const theme = preference === 'system' ? (media.matches ? 'dark' : 'light') : preference
      document.documentElement.dataset.theme = theme
      document.documentElement.style.colorScheme = theme
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [data?.settings.theme])
  useEffect(() => {
    if (data && !initialized.current) {
      initialized.current = true
      setActiveRouteId(data.settings.startPage)
    }
  }, [data])
  const activeRoute = routes.find((route) => route.id === activeRouteId) ?? routes[0]
  const ActivePage = activeRoute.component
  const recordingActive =
    ['starting', 'recording', 'paused', 'saving'].includes(recording.status) || recording.canRetry
  return (
    <DashboardLayout activeRouteId={activeRoute.id} routes={routes} onNavigate={setActiveRouteId} onOpenPdf={openPdf}>
      <ErrorNotice message={error} onDismiss={clearError} />
      <ErrorNotice message={actionError} onDismiss={() => setActionError('')} />
      {activeRoute.id !== 'screen-recorder' && recordingActive && (
        <div className="active-recording-bar">
          <button className="utility-button" onClick={() => setActiveRouteId('screen-recorder')}>
            Screen Recorder
          </button>
          <RecordingTimer
            durationMs={recording.durationMs}
            isActive={recording.status === 'recording'}
          />
          <RecordingControls />
        </div>
      )}
      <Suspense fallback={<p className="helper-text" role="status">Opening {activeRoute.label}...</p>}>
        {!videoActive && <ActivePage />}
        {(videoActive || videoOpened) && <div hidden={!videoActive} ref={videoContainer}><VideoWorkspace /></div>}
      </Suspense>
    </DashboardLayout>
  )
}
function App() {
  return (
    <WorkspaceProvider>
      <RecordingProvider>
        <Workspace />
      </RecordingProvider>
    </WorkspaceProvider>
  )
}
export default App
