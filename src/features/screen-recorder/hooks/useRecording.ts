import { useContext } from 'react'
import { RecordingContext } from '../context/recording-context'

export function useRecording() {
  const recording = useContext(RecordingContext)
  if (!recording) throw new Error('The recording provider is unavailable.')
  return recording
}
