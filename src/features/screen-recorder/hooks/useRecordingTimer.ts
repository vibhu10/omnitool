import { useEffect, useState } from 'react'
import type { RecorderStatus } from '../types/recording'

export function useRecordingTimer(status: RecorderStatus, startedAt: number | undefined, accumulatedMs: number) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (status !== 'recording') return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 200)
    return () => window.clearInterval(timer)
  }, [status, startedAt])
  return accumulatedMs + (status === 'recording' && startedAt !== undefined ? Math.max(0, now - startedAt) : 0)
}
