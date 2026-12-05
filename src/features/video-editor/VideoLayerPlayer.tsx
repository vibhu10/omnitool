import { useEffect, useRef } from 'react'
import type { VideoPictureOverlay } from '../../shared/types/video-editor'

export function VideoLayerPlayer({ layer, url, time, playing }: {
  layer: VideoPictureOverlay
  url: string
  time: number
  playing: boolean
}) {
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const element = video.current
    if (!element) return
    const sync = () => {
      const position = Math.min(element.duration, layer.inPoint + Math.max(0, time - layer.start))
      if (Math.abs(element.currentTime - position) > (playing ? 0.12 : 0.015)) element.currentTime = position
      if (!playing) element.pause()
      else if (element.paused) void element.play().catch(() => undefined)
    }
    if (element.readyState >= 1) sync()
    else element.addEventListener('loadedmetadata', sync, { once: true })
    return () => element.removeEventListener('loadedmetadata', sync)
  }, [layer.inPoint, layer.start, time, playing, url])
  return <video ref={video} muted playsInline preload="auto" src={url} aria-hidden="true" />
}
