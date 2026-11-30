import { createContext } from 'react'
import type { RecordingContextValue } from '../types/recording'

export const RecordingContext = createContext<RecordingContextValue | undefined>(undefined)
