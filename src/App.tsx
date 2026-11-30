import { useEffect, useRef, useState } from 'react'
import { DashboardLayout } from './layouts/DashboardLayout'
import { routes } from './app/routes'
import { WorkspaceProvider } from './app/WorkspaceProvider'
import { useWorkspace } from './app/workspace-context'
import { RecordingProvider } from './features/screen-recorder/RecordingContext'
import { useRecording } from './features/screen-recorder/hooks/useRecording'
import { RecordingControls } from './features/screen-recorder/components/RecordingControls'
import { RecordingTimer } from './features/screen-recorder/components/RecordingTimer'
import { ErrorNotice } from './shared/components/ToolUi'
import './App.css'
import './shared/styles/tools.css'
import './shared/styles/modern.css'
import './shared/styles/studio.css'

function Workspace() {
  const [activeRouteId, setActiveRouteId] = useState(routes[0].id)
  const initialized = useRef(false)
  const { data, error, clearError } = useWorkspace()
  const recording = useRecording()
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
    <DashboardLayout activeRouteId={activeRoute.id} routes={routes} onNavigate={setActiveRouteId}>
      <ErrorNotice message={error} onDismiss={clearError} />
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
      <ActivePage />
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
