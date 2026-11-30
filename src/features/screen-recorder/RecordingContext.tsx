import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { RecordingContext } from './context/recording-context'
import { RecorderService, errorMessage, getRecorderApi } from './services/RecorderService'
import type {
  DesktopCaptureSource,
  RecorderCapabilities,
  RecordingContextValue,
  RecordingEntry,
  RecordingMode,
  RecordingQuality,
} from './types/recording'
import { useKeyboardShortcut } from './hooks/useKeyboardShortcut'
import { useRecordingTimer } from './hooks/useRecordingTimer'

export function RecordingProvider({ children }: { children: ReactNode }) {
  const [service] = useState(() => new RecorderService())
  const snapshot = useSyncExternalStore(service.subscribe, service.getSnapshot)
  const [sources, setSources] = useState<DesktopCaptureSource[]>([])
  const [sourceId, setSourceId] = useState<string>()
  const [mode, setMode] = useState<RecordingMode>('screen')
  const [quality, setQuality] = useState<RecordingQuality>('high')
  const [includeMicrophone, setIncludeMicrophone] = useState(false)
  const [includeSystemAudio, setIncludeSystemAudio] = useState(false)
  const [capabilities, setCapabilities] = useState<RecorderCapabilities>()
  const [recentRecordings, setRecentRecordings] = useState<RecordingEntry[]>([])
  const [loadingSources, setLoadingSources] = useState(false)
  const [error, setError] = useState<string>()
  const refreshing = useRef(false)
  const isSupported = RecorderService.isSupported()
  const filtered = sources.filter((source) =>
    mode === 'window' ? source.id.startsWith('window:') : source.id.startsWith('screen:'),
  )
  const activeSource =
    mode === 'screen'
      ? (filtered.find((source) => source.isPrimary) ?? filtered[0])
      : (filtered.find((source) => source.id === sourceId) ?? filtered[0])
  const durationMs = useRecordingTimer(snapshot.status, snapshot.startedAt, snapshot.accumulatedMs)
  const busy = !['idle', 'error'].includes(snapshot.status) || snapshot.canRetry

  const refreshSources = useCallback(async () => {
    if (!isSupported || refreshing.current) return
    refreshing.current = true
    setLoadingSources(true)
    try {
      setSources(await getRecorderApi().listSources(mode))
      setError(undefined)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      refreshing.current = false
      setLoadingSources(false)
    }
  }, [isSupported, mode])
  const refreshRecordings = useCallback(async () => {
    if (!isSupported) return
    try {
      setRecentRecordings(await getRecorderApi().getRecordings())
    } catch (error) {
      setError(errorMessage(error))
    }
  }, [isSupported])
  const startRecording = useCallback(async () => {
    if (!isSupported || loadingSources || busy) return
    setError(undefined)
    await service.start(
      {
        mode,
        quality,
        sourceId: activeSource?.id,
        includeMicrophone,
        includeSystemAudio: includeSystemAudio && !!capabilities?.systemAudio,
      },
      sources,
    )
  }, [
    activeSource?.id,
    busy,
    capabilities?.systemAudio,
    includeMicrophone,
    includeSystemAudio,
    isSupported,
    loadingSources,
    mode,
    quality,
    service,
    sources,
  ])
  const toggle = useCallback(() => {
    if (service.getSnapshot().status === 'recording' || service.getSnapshot().status === 'paused')
      service.stop()
    else void startRecording()
  }, [service, startRecording])
  useKeyboardShortcut(toggle)

  useEffect(() => {
    void refreshSources()
    void refreshRecordings()
    if (isSupported)
      void getRecorderApi()
        .getCapabilities()
        .then(setCapabilities)
        .catch((error) => setError(errorMessage(error)))
  }, [isSupported, refreshSources, refreshRecordings])
  useEffect(() => {
    if (snapshot.lastSaved) void refreshRecordings()
  }, [refreshRecordings, snapshot.lastSaved])
  useEffect(() => {
    if (!isSupported) return
    return getRecorderApi().onStopRequested(() => {
      service.stop()
      setError('Recording is being saved. Close the window again after saving finishes.')
    })
  }, [isSupported, service])

  useEffect(() => {
    const preventRecordingLoss = (event: BeforeUnloadEvent) => {
      const current = service.getSnapshot()
      if (
        ['starting', 'recording', 'paused', 'saving'].includes(current.status) ||
        current.canRetry
      ) {
        event.preventDefault()
        event.returnValue = ''
        service.stop()
        setError('Finish saving or discard the recording before reloading.')
      }
    }
    window.addEventListener('beforeunload', preventRecordingLoss)
    return () => window.removeEventListener('beforeunload', preventRecordingLoss)
  }, [service])

  const action = async (task: () => Promise<unknown>) => {
    try {
      await task()
      setError(undefined)
      return true
    } catch (error) {
      setError(errorMessage(error))
      return false
    }
  }
  const value: RecordingContextValue = {
    ...snapshot,
    error: error ?? snapshot.error,
    activeSource,
    durationMs,
    includeMicrophone,
    includeSystemAudio,
    isSupported,
    loadingSources,
    capabilities,
    mode,
    quality,
    setQuality: (value) => { if (!busy) setQuality(value) },
    recentRecordings,
    sources,
    selectSource: (source) => {
      if (!busy) setSourceId(source.id)
    },
    setMode: (value) => {
      if (!busy) {
        setMode(value)
        setSourceId(undefined)
      }
    },
    setIncludeMicrophone: (value) => {
      if (!busy) setIncludeMicrophone(value)
    },
    setIncludeSystemAudio: (value) => {
      if (!busy) setIncludeSystemAudio(value)
    },
    startRecording,
    stopRecording: service.stop,
    pauseRecording: service.pause,
    resumeRecording: service.resume,
    retrySave: service.retrySave,
    discardRecording: service.discard,
    refreshSources,
    refreshRecordings,
    openRecordingFolder: async () => {
      await action(() => getRecorderApi().openFolder())
    },
    openRecording: async (recording) => {
      await action(() => getRecorderApi().openRecording(recording.fileName))
    },
    deleteRecording: (recording) =>
      action(async () => {
        setRecentRecordings(await getRecorderApi().deleteRecording(recording.fileName))
      }),
    renameRecording: (recording, next) =>
      action(async () => {
        setRecentRecordings(await getRecorderApi().renameRecording(recording.fileName, next))
      }),
  }
  return <RecordingContext.Provider value={value}>{children}</RecordingContext.Provider>
}
