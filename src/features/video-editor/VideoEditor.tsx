import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { CheckCircle2, Crosshair, Download, Film, FolderOpen, LoaderCircle, Music2, Pause, Play, Plus, Redo2, Save, Scissors, Undo2, X } from 'lucide-react'
import type { MotionPoint, VideoClipEffect, VideoExportResult, VideoImageOverlay, VideoPictureOverlay, VideoSegment, VideoSoundtrack, VideoSource, VideoVisualLayer } from '../../shared/types/video-editor'
import type { OpenedVideoProject } from '../../shared/types/video-project'
import { messageOf } from '../../shared/services/desktop'
import { IconButton } from '../../shared/components/ToolUi'
import { VideoInspector, type Edit, type VideoTab } from './VideoInspector'
import { clipAtTime, clipLookEffects, clipMotionTransform, fadeDuration, outputDimensions, previewOpacity, segmentDuration, timecode, timelineDuration, timelineOffsets, transitionDuration, transitionPreview } from './timeline'
import { maxMotionTrackSeconds, maxVideoTextLayers, usesProVideoEffects } from '../../shared/types/video-editor'
import { videoEditorApi } from './api'
import { StudioTimeline } from './StudioTimeline'
import { SoundtrackControls, SoundtrackPlayer } from './SoundtrackControls'
import { clipPlaybackAt, sourceTimeAt } from './clip-timing'
import { layerAnimationAt } from './layer-animation'
import { VideoLayerPlayer } from './VideoLayerPlayer'
import { CutoutControls } from './CutoutControls'
import { captionLayers } from './captions'
import { trackingOffset } from '../../shared/motion-path'
import './video-editor.css'

function clipFrom(source: VideoSource): VideoSegment {
  return { id: crypto.randomUUID(), sourceId: source.id, start: 0, end: source.duration }
}

function fileSize(value: number) {
  return (value / 1024 ** (value >= 1024 ** 3 ? 3 : 2)).toFixed(1) + (value >= 1024 ** 3 ? ' GB' : ' MB')
}

function previewFilter(effects: ReturnType<typeof clipLookEffects>, effect?: VideoClipEffect) {
  const color = `brightness(${1 + effects.brightness}) contrast(${effects.contrast}) saturate(${effects.saturation})`
  if (!effect) return color
  const filter = {
    'soft-focus': `blur(${effect.strength * 4}px)`, sepia: `sepia(${effect.strength})`,
    'hue-shift': `hue-rotate(${effect.strength * 180}deg)`, negative: `invert(${effect.strength})`,
  }[effect.kind]
  return `${color} ${filter}`
}

function previewTransform(clip: VideoSegment, elapsed: number) {
  const pose = clipMotionTransform(clip, elapsed)
  return `translate(${pose.x}%, ${pose.y}%) rotate(${pose.rotation}deg) scale(${pose.scale})`
}

function trimLayers<T extends { start: number; end: number }>(layers: T[], duration: number) {
  return layers.map((layer) => ({ ...layer, end: Math.min(layer.end, duration) })).filter((layer) => layer.end > layer.start)
}

function visualLayerStyle(layer: VideoVisualLayer, playhead: number) {
  const animation = layerAnimationAt(layer, playhead)
  const tracking = trackingOffset(layer.tracking, playhead)
  return {
    left: (layer.x + tracking.x + 100 * animation.x) + '%', top: (layer.y + tracking.y + 100 * animation.y) + '%', width: layer.width + '%',
    opacity: layer.opacity * animation.opacity, pointerEvents: animation.opacity === 0 ? 'none' as const : undefined,
    transform: `translate(${-layer.x}%, ${-layer.y}%)`,
  }
}

async function readOverlay(file: File) {
  if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 8 * 1024 ** 2)
    throw new Error('Choose a PNG or JPEG image under 8 MB.')
  const original = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = original
    await image.decode()
    if (image.width > 8192 || image.height > 8192) throw new Error('Choose an image no larger than 8192 pixels per side.')
    const scale = Math.min(1, 2048 / image.width, 2048 / image.height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('The image could not be prepared.')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL(file.type, 0.92)
  } finally {
    URL.revokeObjectURL(original)
  }
}

type EditorProps = { source: VideoSource; initialMedia?: VideoSource[]; project?: OpenedVideoProject; inline?: boolean; onClose: () => void }
type Seek = { id: string; time: number; play: boolean }
type LayerTarget = { kind: 'text' | 'image' | 'video'; id: string }
type Analysis = 'captions' | 'track' | 'cutout'

export function VideoEditor({ source, initialMedia = [], project, inline = false, onClose }: EditorProps) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const transitionVideo = useRef<HTMLVideoElement>(null)
  const jobId = useRef<string>()
  const analysisId = useRef<string>()
  const trackingPoint = useRef<HTMLButtonElement>(null)
  const cleanup = useRef<ReturnType<typeof setTimeout>>()
  const mounted = useRef(false)
  const ownedMedia = useRef([source, ...initialMedia])
  const pendingSeek = useRef<Seek>()
  const reachedEnd = useRef(false)
  const [media, setMedia] = useState(ownedMedia.current)
  const [edit, setEdit] = useState<Edit>(() => project ? {
    ...project.edit, segments: project.edit.segments.map((clip) => ({ ...clip, id: clip.id ?? crypto.randomUUID() })),
  } : ({
    segments: ownedMedia.current.filter((item) => item.kind !== 'audio').map(clipFrom), overlays: [], images: [],
    rotation: 0, crop: { x: 0, y: 0, width: 100, height: 100 },
    resolution: 'original', volume: 1, format: 'mp4',
  }))
  const [projectName, setProjectName] = useState(project?.name)
  const [saveNotice, setSaveNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const savedEdit = useRef(edit)
  const [soundtrackId, setSoundtrackId] = useState<string>()
  const [past, setPast] = useState<Edit[]>([])
  const [future, setFuture] = useState<Edit[]>([])
  const [tab, setTab] = useState<VideoTab>('trim')
  const [selectedId, setSelectedId] = useState(edit.segments[0].id!)
  const [previewId, setPreviewId] = useState(edit.segments[0].id!)
  const [playhead, setPlayhead] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [textId, setTextId] = useState<string>()
  const [imageId, setImageId] = useState<string>()
  const [error, setError] = useState('')
  const [importing, setImporting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [rendering, setRendering] = useState(false)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<VideoExportResult>()
  const [analysis, setAnalysis] = useState<Analysis>()
  const [target, setTarget] = useState<LayerTarget>()
  const [cutoutResult, setCutoutResult] = useState<VideoSource>()

  const disabled = busy || importing || saving || !!analysis
  const tracks = edit.soundtracks ?? []
  const videos = media.filter((item) => item.kind !== 'audio')
  const dirty = edit !== savedEdit.current
  const mediaById = useMemo(() => new Map(media.map((item) => [item.id, item])), [media])
  const offsets = useMemo(() => timelineOffsets(edit.segments), [edit.segments])
  const duration = timelineDuration(edit.segments)
  const selectedIndex = Math.max(0, edit.segments.findIndex((clip) => clip.id === selectedId))
  const selectedClip = edit.segments[selectedIndex]
  const selectedSource = mediaById.get(selectedClip.sourceId ?? source.id) ?? source
  const previewIndex = Math.max(0, edit.segments.findIndex((clip) => clip.id === previewId))
  const previewClip = edit.segments[previewIndex]
  const previewSource = mediaById.get(previewClip.sourceId ?? source.id) ?? source
  const nextClip = edit.segments[previewIndex + 1]
  const nextSource = nextClip && (mediaById.get(nextClip.sourceId ?? source.id) ?? source)
  const overlap = transitionDuration(edit.segments, previewIndex)
  const transitionElapsed = playhead - (offsets[previewIndex + 1] ?? duration)
  const blend = overlap > 0 ? Math.max(0, Math.min(1, transitionElapsed / overlap)) : 0
  const transition = transitionPreview(overlap > 0 ? previewClip.transition?.kind : undefined, blend)
  const elapsed = playhead - offsets[previewIndex]
  const pictureOpacity = previewOpacity(previewClip, sourceTimeAt(previewClip, elapsed))
  const selectedText = edit.overlays.find((overlay) => overlay.id === textId)
  const selectedImage = edit.images?.find((overlay) => overlay.id === imageId)
  const selectedPicture = edit.videoLayers?.find((layer) => layer.id === imageId)
  const dimensions = outputDimensions(edit, source)
  const previewHeight = inline ? 'clamp(140px, 32vh, 360px)' : '420px'
  const proEffects = usesProVideoEffects(edit)
  const cropped = edit.crop.width < 100 || edit.crop.height < 100
  const quarterTurn = edit.rotation === 90 || edit.rotation === 270
  const hasAudio = edit.segments.some((clip) => mediaById.get(clip.sourceId ?? source.id)?.hasAudio)
  const canCaption = (edit.volume > 0 && edit.segments.some((clip) => (clip.volume ?? 1) > 0 && mediaById.get(clip.sourceId ?? source.id)?.hasAudio)) || tracks.some((track) => track.volume > 0 && track.offset < duration)
  const captionFontSize = Math.max(16, Math.min(120, Math.round(dimensions.height * 0.045)))

  const applySeek = useCallback((element: HTMLVideoElement) => {
    const request = pendingSeek.current
    if (!request || request.id !== element.dataset.clip || element.readyState < 1) return
    pendingSeek.current = undefined
    element.currentTime = Math.min(element.duration || request.time, request.time)
    if (request.play) void element.play().catch((failure: unknown) => {
      if (element === video.current && !(failure instanceof DOMException && failure.name === 'AbortError')) setError(messageOf(failure))
    })
    else element.pause()
  }, [])

  const seekClip = useCallback((index: number, inputTime: number, play = false) => {
    const clip = edit.segments[index]
    if (!clip) return
    reachedEnd.current = false
    const time = Math.max(clip.start, Math.min(clip.end, inputTime))
    setPreviewId(clip.id!)
    setPlayhead(offsets[index] + clipPlaybackAt(clip, time).time)
    pendingSeek.current = { id: clip.id!, time, play }
    const element = video.current
    if (element) applySeek(element)
  }, [applySeek, edit.segments, offsets])

  useEffect(() => {
    clearTimeout(cleanup.current)
    mounted.current = true
    const element = dialog.current
    element?.showModal()
    const unsubscribe = videoEditorApi().onProgress((event) => {
      if (event.jobId === jobId.current) {
        setRendering(event.status === 'encoding')
        setProgress(event.progress)
      }
      if (event.jobId === analysisId.current) setProgress(event.progress)
    })
    return () => {
      mounted.current = false
      unsubscribe()
      element?.close()
      cleanup.current = setTimeout(() => {
        if (jobId.current) void videoEditorApi().cancelExport(jobId.current).catch(() => undefined)
        if (analysisId.current) void videoEditorApi().cancelAnalysis(analysisId.current).catch(() => undefined)
        for (const item of ownedMedia.current) void videoEditorApi().release(item.id).catch(() => undefined)
      }, 0)
    }
  }, [])

  useEffect(() => { if (target) trackingPoint.current?.focus() }, [target])

  useEffect(() => {
    const element = video.current
    if (!element) return
    if (pendingSeek.current?.id === previewClip.id) { applySeek(element); return }
    const position = element.dataset.clip === previewClip.id && element.currentTime >= previewClip.start && element.currentTime <= previewClip.end
      ? element.currentTime : previewClip.start
    seekClip(previewIndex, position)
  }, [applySeek, previewClip, previewIndex, seekClip])

  useEffect(() => {
    const element = video.current
    if (!element) return
    element.playbackRate = clipPlaybackAt(previewClip, element.currentTime).rate
    element.volume = Math.min(1, (previewClip.volume ?? 1) * edit.volume)
  }, [previewClip, edit.volume])

  useEffect(() => {
    const element = transitionVideo.current
    if (!element || !nextClip || overlap <= 0 || transitionElapsed < 0 || transitionElapsed > overlap) {
      element?.pause()
      return
    }
    const synchronize = () => {
      const position = sourceTimeAt(nextClip, transitionElapsed)
      if (Math.abs(element.currentTime - position) > 0.14) element.currentTime = position
      element.playbackRate = clipPlaybackAt(nextClip, position).rate
      element.volume = Math.min(1, (nextClip.volume ?? 1) * edit.volume * blend)
      if (playing && element.paused) void element.play().catch(() => undefined)
      if (!playing) element.pause()
    }
    if (element.readyState >= 1) synchronize()
    else element.addEventListener('loadedmetadata', synchronize, { once: true })
    return () => element.removeEventListener('loadedmetadata', synchronize)
  }, [nextClip, overlap, transitionElapsed, blend, edit.volume, playing])

  useEffect(() => {
    const stopReload = (event: BeforeUnloadEvent) => {
      if (busy || analysis || dirty) { event.preventDefault(); event.returnValue = '' }
    }
    window.addEventListener('beforeunload', stopReload)
    return () => window.removeEventListener('beforeunload', stopReload)
  }, [busy, analysis, dirty])

  const seekOutput = (time: number, play = false) => {
    const transition = edit.segments.findIndex((clip, index) => transitionDuration(edit.segments, index) > 0 &&
      time >= offsets[index + 1] && time < offsets[index] + segmentDuration(clip))
    if (transition >= 0) {
      const clip = edit.segments[transition]
      seekClip(transition, sourceTimeAt(clip, time - offsets[transition]), play)
      return
    }
    const point = clipAtTime(edit.segments, time)
    if (point) seekClip(point.index, point.sourceTime, play)
  }

  const onTimeUpdate = (element: HTMLVideoElement) => {
    if (element !== video.current || pendingSeek.current || reachedEnd.current) return
    const position = element.currentTime
    const { time: elapsed, rate } = clipPlaybackAt(previewClip, position)
    if (element.playbackRate !== rate) element.playbackRate = rate
    setPlayhead(offsets[previewIndex] + Math.min(segmentDuration(previewClip), elapsed))
    const fadeIn = fadeDuration(previewClip, previewClip.fadeIn)
    const fadeOut = fadeDuration(previewClip, previewClip.fadeOut)
    const audioGain = Math.max(0, Math.min(1, fadeIn ? elapsed / fadeIn : 1, fadeOut ? (segmentDuration(previewClip) - elapsed) / fadeOut : 1))
    const crossfade = overlap > 0 ? Math.max(0, Math.min(1, (offsets[previewIndex] + elapsed - offsets[previewIndex + 1]) / overlap)) : 0
    element.volume = Math.min(1, (previewClip.volume ?? 1) * edit.volume * audioGain * (1 - crossfade))
    if (!element.paused && position >= previewClip.end - 0.015) advance()
  }

  const syncPreview = useRef(onTimeUpdate)
  useEffect(() => { syncPreview.current = onTimeUpdate })
  useEffect(() => {
    if (!playing) return
    let frame = 0
    const sync = () => {
      const element = video.current
      if (element && !element.paused) syncPreview.current(element)
      frame = requestAnimationFrame(sync)
    }
    frame = requestAnimationFrame(sync)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  const advance = () => {
    const next = edit.segments[previewIndex + 1]
    if (next) seekClip(previewIndex + 1, sourceTimeAt(next, overlap), true)
    else {
      reachedEnd.current = true
      video.current?.pause()
      setPlaying(false)
      setPlayhead(duration)
    }
  }

  const togglePlay = () => {
    if (playing) video.current?.pause()
    else seekOutput(playhead >= duration - 0.015 ? 0 : playhead, true)
  }

  const change = (next: Edit) => {
    setPast((items) => [...items.slice(-49), edit])
    setFuture([])
    setEdit(next)
    setResult(undefined)
    setSaveNotice('')
    setError('')
    setTarget(undefined)
  }
  const selectClip = (index: number) => {
    const clip = edit.segments[index]
    if (!clip) return
    setSelectedId(clip.id!)
    seekClip(index, clip.start)
  }
  const patchClip = (position: number, patch: Partial<VideoSegment>) => change({
    ...edit, segments: edit.segments.map((clip, index) => index === position ? { ...clip, ...patch } : clip),
  })
  const updateClip = (patch: Partial<VideoSegment>) => patchClip(selectedIndex, patch)
  const updateTrack = (id: string, patch: Partial<VideoSoundtrack>) => change({
    ...edit, soundtracks: tracks.map((track) => track.id === id ? { ...track, ...patch } : track),
  })
  const selectTrack = (id: string) => { setSoundtrackId(id); setTab('audio') }
  const moveClip = (index: number, destination: number) => {
    if (index === destination || destination < 0 || destination >= edit.segments.length) return
    const segments = [...edit.segments]
    const [clip] = segments.splice(index, 1)
    segments.splice(destination, 0, clip)
    setSelectedId(clip.id!)
    change({ ...edit, segments })
  }
  const removeClip = () => {
    if (edit.segments.length === 1) return
    const segments = edit.segments.filter((_, index) => index !== selectedIndex)
    setSelectedId(segments[Math.min(selectedIndex, segments.length - 1)].id!)
    change({ ...edit, segments })
  }
  const addToTimeline = (item: VideoSource) => {
    if (edit.segments.length >= 30) return
    const clip = clipFrom(item)
    change({ ...edit, segments: [...edit.segments, clip] })
    setSelectedId(clip.id!)
  }
  const duplicateClip = () => {
    const clip = { ...selectedClip, id: crypto.randomUUID(), transition: undefined }
    const segments = [...edit.segments]
    segments.splice(selectedIndex + 1, 0, clip)
    change({ ...edit, segments })
    setSelectedId(clip.id)
  }
  const split = () => {
    const point = clipAtTime(edit.segments, playhead)
    if (!point || edit.segments.length >= 30) return
    const clip = edit.segments[point.index]
    if (point.sourceTime <= clip.start + 0.05 || point.sourceTime >= clip.end - 0.05) {
      setError('Move the playhead farther inside a clip to split it.')
      return
    }
    const right = { ...clip, id: crypto.randomUUID(), start: point.sourceTime, fadeIn: 0 }
    const segments = [...edit.segments]
    segments.splice(point.index, 1, { ...clip, end: point.sourceTime, fadeOut: 0, transition: undefined }, right)
    setSelectedId(right.id)
    change({ ...edit, segments })
  }
  const undo = () => {
    const previous = past.at(-1)
    if (!previous) return
    setFuture([edit, ...future])
    setPast(past.slice(0, -1))
    setEdit(previous)
    setResult(undefined)
  }
  const redo = () => {
    const next = future[0]
    if (!next) return
    setPast([...past, edit])
    setFuture(future.slice(1))
    setEdit(next)
    setResult(undefined)
  }
  const addImage = async (file: File) => {
    try {
      const dataUrl = await readOverlay(file)
      if (!mounted.current) return
      const image: VideoImageOverlay = { id: crypto.randomUUID(), name: file.name.slice(0, 200), dataUrl, x: 90, y: 10, width: 20, start: 0, end: duration, opacity: 1 }
      change({ ...edit, images: [...(edit.images ?? []), image] })
      setImageId(image.id)
    } catch (failure) { setError(messageOf(failure)) }
  }
  const addVideoLayer = (item: VideoSource) => {
    if ((edit.videoLayers?.length ?? 0) >= 4) return
    const start = Math.max(0, Math.min(playhead, duration - 0.05))
    const layer: VideoPictureOverlay = {
      id: crypto.randomUUID(), name: item.name.slice(0, 200), sourceId: item.id, inPoint: 0,
      x: 92, y: 8, width: 32, start, end: Math.min(duration, start + item.duration), opacity: 1,
    }
    change({ ...edit, videoLayers: [...(edit.videoLayers ?? []), layer] })
    setImageId(layer.id)
    setTab('image')
  }
  const importVideos = async () => {
    setImporting(true)
    setError('')
    video.current?.pause()
    try {
      const imported = await videoEditorApi().importVideos()
      if (!mounted.current) {
        for (const item of imported) void videoEditorApi().release(item.id).catch(() => undefined)
        return
      }
      ownedMedia.current = [...ownedMedia.current, ...imported]
      setMedia(ownedMedia.current)
    } catch (failure) { if (mounted.current) setError(messageOf(failure)) }
    finally { if (mounted.current) setImporting(false) }
  }
  const importAudio = async () => {
    if (disabled || tracks.length >= 8) return
    setImporting(true)
    setError('')
    video.current?.pause()
    try {
      const api = videoEditorApi()
      const audio = await api.importAudio()
      if (!audio) return
      if (!mounted.current) { await api.release(audio.id); return }
      ownedMedia.current = [...ownedMedia.current, audio]
      setMedia(ownedMedia.current)
      const track = { id: crypto.randomUUID(), sourceId: audio.id, start: 0, end: audio.duration,
        offset: Math.max(0, Math.min(playhead, duration - 0.05)), volume: 1 }
      change({ ...edit, soundtracks: [...tracks, track] })
      selectTrack(track.id)
    } catch (failure) { if (mounted.current) setError(messageOf(failure)) }
    finally { if (mounted.current) setImporting(false) }
  }
  const serializeEdit = () => ({ ...edit, sourceId: source.id,
    overlays: trimLayers(edit.overlays, duration), images: trimLayers(edit.images ?? [], duration),
    ...(edit.videoLayers?.length && { videoLayers: trimLayers(edit.videoLayers, duration) }),
  })
  const runAnalysis = async (mode: Analysis, action: (id: string) => Promise<void>) => {
    if (disabled || analysisId.current) return
    const id = crypto.randomUUID()
    analysisId.current = id
    setAnalysis(mode)
    setTarget(undefined)
    setProgress(0)
    setSaveNotice('')
    setError('')
    video.current?.pause()
    try { await action(id) }
    catch (failure) { if (mounted.current) setError(messageOf(failure)) }
    finally {
      analysisId.current = undefined
      if (mounted.current) setAnalysis(undefined)
    }
  }

  const generateCaptions = (start: number, end: number) => void runAnalysis('captions', async (jobId) => {
    const captions = await videoEditorApi().autoCaption({ edit: { ...serializeEdit(), jobId }, start, end })
    if (!mounted.current) return
    if (!captions.length) throw new Error('No speech was found in this range.')
    const layers = captionLayers(captions.slice(0, maxVideoTextLayers - edit.overlays.length), captionFontSize)
    if (!layers.length) throw new Error('Remove a text layer before adding captions.')
    change({ ...edit, overlays: [...edit.overlays, ...layers] })
    setTextId(layers[0].id)
    seekOutput(layers[0].start)
    setSaveNotice(`${layers.length} captions added. Select a cue to review or edit it.`)
  })

  const layerFor = ({ kind, id }: LayerTarget) => {
    const layers = kind === 'text' ? edit.overlays : kind === 'image' ? edit.images : edit.videoLayers
    return layers?.find((layer) => layer.id === id)
  }
  const chooseTrackingPoint = (kind: LayerTarget['kind'], id: string) => {
    if (target?.id === id) { setTarget(undefined); return }
    const layer = layerFor({ kind, id })
    if (!layer) return
    const end = Math.min(layer.end, duration)
    if (end - layer.start < 0.25) { setError('Give this layer at least a quarter second to track.'); return }
    seekOutput(playhead >= layer.start && playhead <= end - 0.25 ? playhead : layer.start)
    setTarget({ kind, id })
  }
  const assignPath = (target: LayerTarget, tracking: MotionPoint[]) => {
    const next = <T extends { id: string; tracking?: MotionPoint[] }>(layers: T[]) => layers.map((layer) => layer.id === target.id ? { ...layer, tracking } : layer)
    if (target.kind === 'text') change({ ...edit, overlays: next(edit.overlays) })
    else if (target.kind === 'image') change({ ...edit, images: next(edit.images ?? []) })
    else change({ ...edit, videoLayers: next(edit.videoLayers ?? []) })
  }
  const trackFrom = (x: number, y: number) => {
    if (!target) return
    const layer = layerFor(target)
    if (!layer) { setTarget(undefined); return }
    const start = Math.max(layer.start, playhead)
    const end = Math.min(layer.end, duration, start + maxMotionTrackSeconds)
    void runAnalysis('track', async (jobId) => {
      const track = await videoEditorApi().trackMotion({ edit: { ...serializeEdit(), jobId }, start, end, x, y })
      if (!mounted.current) return
      assignPath(target, track.points)
      setSaveNotice(track.lost ? `Detail lost at ${timecode(track.points.at(-1)!.time)}. The layer holds its last tracked position.` : 'Motion path applied to the selected layer.')
    })
  }

  const createCutout = (start: number, end: number, background: string) => void runAnalysis('cutout', async (jobId) => {
    const item = await videoEditorApi().cutout({ jobId, sourceId: selectedSource.id, start, end, background })
    if (!item) return
    if (!mounted.current) { await videoEditorApi().release(item.id); return }
    ownedMedia.current = [...ownedMedia.current, item]
    setMedia(ownedMedia.current)
    setCutoutResult(item)
    setSaveNotice('Cutout saved and added to source media.')
  })
  const saveProject = async () => {
    if (disabled) return
    setSaving(true)
    setError('')
    setSaveNotice('')
    video.current?.pause()
    try {
      const filename = await videoEditorApi().saveProject(serializeEdit())
      if (filename && mounted.current) {
        savedEdit.current = edit
        setProjectName(filename.split(/[\\/]/).at(-1)?.replace(/\.omnitool-video$/i, ''))
        setSaveNotice('Project saved')
      }
    } catch (failure) { if (mounted.current) setError(messageOf(failure)) }
    finally { if (mounted.current) setSaving(false) }
  }
  const exportVideo = async () => {
    if (disabled) return
    setBusy(true)
    setRendering(false)
    setError('')
    setResult(undefined)
    setProgress(0)
    video.current?.pause()
    jobId.current = crypto.randomUUID()
    try {
      const exported = await videoEditorApi().export({
        ...serializeEdit(), jobId: jobId.current,
      })
      if (exported && mounted.current) setResult(exported)
    } catch (failure) { if (mounted.current) setError(messageOf(failure)) }
    finally { setBusy(false); setRendering(false); jobId.current = undefined }
  }
  const close = () => {
    if (disabled) return
    if (dirty && !window.confirm('Close this project without saving your edits?')) return
    onClose()
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const element = event.target as HTMLElement
    if (event.key === 'Escape' && target) { event.preventDefault(); setTarget(undefined); return }
    if (!disabled && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      void saveProject()
      return
    }
    if (disabled || element.closest('input, textarea, select, button, [contenteditable]')) return
    if (event.code === 'Space') { event.preventDefault(); togglePlay() }
    if (event.key === 'b' && !event.ctrlKey && !event.metaKey) split()
    if (event.key === 'Delete') removeClip()
    if (event.key.toLowerCase() === 'z' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      if (event.shiftKey) redo()
      else undo()
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      seekOutput(Math.max(0, Math.min(duration, playhead + (event.key === 'ArrowLeft' ? -1 : 1) / (edit.frameRate ?? 30))))
    }
  }

  const content = <>
    <header className="video-editor-header">
      <div className="video-editor-heading"><span className="video-editor-emblem"><Film size={22} /></span><div>
        <h2 id={titleId}>{inline ? 'Video Studio' : 'Video editor'}</h2>
        <p title={projectName ?? source.name}>{projectName ?? source.name} · {dimensions.width} × {dimensions.height}{dirty && ' · Unsaved edits'}</p>
      </div></div>
      <div className="tool-actions">
        <IconButton icon={Undo2} label="Undo video edit" disabled={!past.length || disabled} onClick={undo} />
        <IconButton icon={Redo2} label="Redo video edit" disabled={!future.length || disabled} onClick={redo} />
        <button className="utility-button" disabled={disabled} onClick={() => void saveProject()}><Save size={16} />{saving ? 'Saving…' : 'Save project'}</button>
        <button className="utility-button primary" disabled={disabled || duration < 0.05} onClick={() => void exportVideo()}><Download size={16} />{busy ? 'Exporting...' : 'Export video'}</button>
        {proEffects && <span className="video-export-pro" title="This timeline uses effects that require Pro for export.">Pro effects</span>}
        <IconButton icon={X} label="Close video editor" disabled={disabled} onClick={close} />
      </div>
    </header>
    <div className="video-editor-body">
      <div className="video-editor-main">
        {analysis && <div className="video-processing" role="status">
          <LoaderCircle size={17} className="video-spinner" />
          <strong>{analysis === 'captions' ? (progress < 0.4 ? 'Preparing timeline audio' : 'Transcribing speech') : analysis === 'track' ? 'Tracking motion' : 'Removing background'}</strong>
          <progress aria-label="Video processing progress" max={1} value={analysis === 'captions' ? undefined : progress} />
          <button type="button" className="utility-button" onClick={() => {
            if (analysisId.current) void videoEditorApi().cancelAnalysis(analysisId.current).catch((error) => setError(messageOf(error)))
          }}>Cancel</button>
        </div>}
        {target && <p className="video-track-instruction" role="status">Click a distinct detail in the preview to track the next {maxMotionTrackSeconds} seconds.</p>}
        <div className="video-preview-wrap">
          <div className="video-frame" style={{
            aspectRatio: dimensions.width + ' / ' + dimensions.height,
            maxWidth: 'calc(' + previewHeight + ' * ' + (dimensions.width / dimensions.height) + ')',
            backgroundColor: blend > 0 ? transition.backgroundColor : undefined,
          }}>
            <div className="video-rotation" style={{
              inset: '50% auto auto 50%',
              width: quarterTurn ? (dimensions.height / dimensions.width * 100) + '%' : '100%',
              height: quarterTurn ? (dimensions.width / dimensions.height * 100) + '%' : '100%',
              transform: 'translate(-50%, -50%) rotate(' + edit.rotation + 'deg)',
            }}>
              <div className="video-preview-layer" style={{
                opacity: pictureOpacity * transition.outgoingOpacity, translate: transition.outgoingTranslate,
                filter: transition.outgoingBlur ? `blur(${transition.outgoingBlur}px)` : undefined,
              }}><video
                key={previewClip.id} ref={video} data-clip={previewClip.id} src={previewSource.url}
                playsInline preload="auto" aria-label="Video editing preview"
                onLoadedMetadata={(event) => applySeek(event.currentTarget)}
                onTimeUpdate={(event) => { if (event.currentTarget.paused) onTimeUpdate(event.currentTarget) }}
                onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
                onEnded={advance}
                onError={() => setError('This source cannot be previewed. MP4 with H.264 and WebM work best for playback.')}
                style={{
                  filter: previewFilter(clipLookEffects(edit.effects, previewClip.look), previewClip.effect),
                  transform: previewTransform(previewClip, elapsed),
                }}
              /></div>
              {nextClip && nextSource && overlap > 0 && <div className="video-preview-layer video-transition-preview" style={{
                  opacity: transition.incomingOpacity * previewOpacity(nextClip, sourceTimeAt(nextClip, transitionElapsed)),
                  clipPath: transition.incomingClipPath,
                  maskImage: transition.incomingMaskImage,
                  translate: transition.incomingTranslate,
                  scale: transition.incomingScale,
                  filter: transition.incomingBlur ? `blur(${transition.incomingBlur}px)` : undefined,
                }}><video key={'transition-' + nextClip.id} ref={transitionVideo} src={nextSource.url}
                  preload="auto" playsInline aria-hidden="true" style={{
                    filter: previewFilter(clipLookEffects(edit.effects, nextClip.look), nextClip.effect),
                    transform: previewTransform(nextClip, transitionElapsed),
                  }} /></div>}
              {cropped && <div className="video-crop-guide" aria-label="Export crop guide" style={{
                left: edit.crop.x + '%', top: edit.crop.y + '%', width: edit.crop.width + '%', height: edit.crop.height + '%',
              }} />}
            </div>
            {(edit.images ?? []).filter((overlay) => playhead >= overlay.start && playhead <= overlay.end).map((overlay) =>
              <button key={overlay.id} disabled={disabled} className="video-image-preview"
                aria-label={'Edit image ' + overlay.name}
                onClick={() => { setImageId(overlay.id); setTab('image') }}
                style={visualLayerStyle(overlay, playhead)}>
                <img src={overlay.dataUrl} alt={overlay.name} />
              </button>,
            )}
            {(edit.videoLayers ?? []).filter((layer) => playhead >= layer.start && playhead < layer.end).map((layer) => {
              const item = mediaById.get(layer.sourceId)
              if (!item) return null
              return <button key={layer.id} disabled={disabled} className="video-image-preview" aria-label={'Edit picture-in-picture ' + layer.name}
                onClick={() => { setImageId(layer.id); setTab('image') }} style={visualLayerStyle(layer, playhead)}>
                <VideoLayerPlayer layer={layer} url={item.url} time={playhead} playing={playing} />
              </button>
            })}
            {edit.overlays.filter((overlay) => playhead >= overlay.start && playhead <= overlay.end).map((overlay) => {
              const animation = layerAnimationAt(overlay, playhead)
              const tracking = trackingOffset(overlay.tracking, playhead)
              return <button key={overlay.id} disabled={disabled} className={'video-text-preview' + (overlay.background ? ' has-background' : '')}
                onClick={() => { setTextId(overlay.id); setTab('text') }}
                style={{ left: (overlay.x + tracking.x + 100 * animation.x) + '%', top: (overlay.y + tracking.y + 100 * animation.y) + '%', color: overlay.color,
                  opacity: animation.opacity, pointerEvents: animation.opacity === 0 ? 'none' : undefined,
                  transform: 'translate(' + -overlay.x + '%,' + -overlay.y + '%)',
                  fontSize: 'max(10px, ' + (overlay.fontSize / dimensions.width * 100) + 'cqw)' }}>
                {overlay.text}
              </button>
            })}
            {target && <button ref={trackingPoint} type="button" className="video-track-point" aria-label="Choose tracking point in the preview"
              onClick={(event) => {
                const rect = (event.currentTarget.parentElement?.querySelector('.video-crop-guide') ?? event.currentTarget).getBoundingClientRect()
                if (!event.detail) { trackFrom(50, 50); return }
                const x = (event.clientX - rect.left) / rect.width
                const y = (event.clientY - rect.top) / rect.height
                if (x >= 0 && x <= 1 && y >= 0 && y <= 1) trackFrom(100 * x, 100 * y)
              }}><Crosshair size={22} aria-hidden="true" /></button>}
          </div>
        </div>
        <div className="video-playback">
          <button className="video-play-button" disabled={disabled || !!target} aria-label={playing ? 'Pause edit preview' : 'Play edited sequence'} onClick={togglePlay}>
            {playing ? <Pause size={18} /> : <Play size={18} fill="currentColor" />}
          </button>
          <strong>{timecode(playhead)}</strong><span>/ {timecode(duration)}</span>
          <input type="range" aria-label="Video playhead" disabled={disabled} min={0} max={duration} step={0.01}
            value={Math.min(playhead, duration)} onChange={(event) => seekOutput(Number(event.target.value))} />
        </div>
        {tracks.map((track) => {
          const audio = mediaById.get(track.sourceId)
          return audio && <SoundtrackPlayer key={track.id} track={track} url={audio.url} outputTime={playhead} duration={duration} playing={playing} />
        })}
        <section className="video-track-workspace" aria-label="Timeline and media">
          <div className="video-timeline-heading">
            <h3>Timeline</h3>
            <button className="utility-button" disabled={disabled || edit.segments.length >= 30} onClick={split}><Scissors size={15} />Split at playhead</button>
          </div>
          <StudioTimeline clips={edit.segments.map((segment) => ({ segment, source: mediaById.get(segment.sourceId ?? source.id) ?? source }))}
            offsets={offsets} duration={duration} playhead={playhead} frameRate={edit.frameRate} disabled={disabled}
            selectedIndex={selectedIndex} previewIndex={previewIndex} selectedOverlayId={tab === 'text' ? textId : imageId}
            overlays={[
              ...edit.overlays.map((item) => ({ ...item, kind: 'text' as const, label: item.text })),
              ...(edit.images ?? []).map((item) => ({ ...item, kind: 'image' as const, label: item.name })),
              ...(edit.videoLayers ?? []).map((item) => ({ ...item, kind: 'video' as const, label: item.name })),
            ]}
            soundtracks={tracks.map((track) => ({ ...track, name: mediaById.get(track.sourceId)?.name ?? 'Audio clip' }))}
            selectedSoundtrackId={soundtrackId} onSelectSoundtrack={selectTrack}
            onMoveSoundtrack={(id, offset) => updateTrack(id, { offset: Math.max(0, Math.min(duration - 0.05, offset)) })}
            onSeek={seekOutput} onSelectClip={selectClip} onMoveClip={moveClip} onTrimClip={patchClip}
            onSelectAudio={(index) => { selectClip(index); setTab('audio') }}
            onMuteClip={(index) => patchClip(index, { volume: edit.segments[index].volume === 0 ? 1 : 0 })}
            onSelectOverlay={(id, type) => {
              if (type === 'text') setTextId(id)
              else setImageId(id)
              setTab(type === 'text' ? 'text' : 'image')
              const layers = type === 'text' ? edit.overlays : type === 'image' ? edit.images : edit.videoLayers
              const overlay = layers?.find((item) => item.id === id)
              if (overlay) seekOutput(overlay.start)
            }} />
          <div className="video-timeline-heading video-media-heading">
            <h3>Source media</h3>
            <div className="tool-actions">
              <button className="utility-button" disabled={disabled || tracks.length >= 8} onClick={() => void importAudio()}><Music2 size={15} />Import audio</button>
              <button className="utility-button" disabled={disabled || videos.length >= 10} onClick={() => void importVideos()}><FolderOpen size={15} />{importing ? 'Importing...' : 'Import videos'}</button>
            </div>
          </div>
          <div className="video-media-grid">{videos.map((item) =>
            <button key={item.id} className="video-media-item" disabled={disabled || edit.segments.length >= 30}
              aria-label={'Add ' + item.name + ' to timeline'} onClick={() => addToTimeline(item)}>
              <Film size={17} aria-hidden="true" />
              <span><strong title={item.name}>{item.name}</strong><small>{timecode(item.duration)} · {item.width} × {item.height}</small></span>
              <Plus size={16} aria-hidden="true" />
            </button>,
          )}</div>
        </section>
        {busy && <div className="video-export-progress" role="status"><div>
          <LoaderCircle size={17} className="video-spinner" />
          <strong>{rendering ? 'Rendering ' + Math.round(progress * 100) + '%' : 'Preparing export'}</strong>
          {rendering && <button className="utility-button" onClick={() => {
            if (jobId.current) void videoEditorApi().cancelExport(jobId.current).catch((failure: unknown) => setError(messageOf(failure)))
          }}>Cancel export</button>}
        </div><progress max={1} value={progress} /></div>}
        {saveNotice && <div className="video-project-notice" role="status"><CheckCircle2 size={17} />{saveNotice}</div>}
        {error && <div className="error-notice" role="alert">{error}</div>}
        {result && <div className="video-export-complete" role="status"><CheckCircle2 size={22} /><div>
          <strong>Your video is ready</strong><p>{timecode(result.duration)} · {fileSize(result.size)} · {result.path}</p>
        </div><button className="utility-button" onClick={() => void videoEditorApi().openExport(result.id).catch((failure: unknown) => setError(messageOf(failure)))}><Play size={15} />Open video</button></div>}
      </div>
      <VideoInspector tab={tab} setTab={(value) => { setTarget(undefined); setTab(value) }} edit={edit} change={change} selectedIndex={selectedIndex}
        source={selectedSource} hasAudio={hasAudio} duration={duration} selectedText={selectedText} selectedImage={selectedImage}
        playhead={playhead} canCaption={canCaption} captionFontSize={captionFontSize} onGenerateCaptions={generateCaptions}
        onTrackMotion={chooseTrackingPoint} trackingId={target?.id}
        cutoutControls={<CutoutControls key={selectedClip.id} clip={selectedClip} source={selectedSource} produced={cutoutResult}
          onCreate={createCutout} onOverlay={(item) => addVideoLayer(item)} />}
        videos={videos} selectedPicture={selectedPicture} addVideoLayer={addVideoLayer}
        clipTime={sourceTimeAt(selectedClip, playhead - offsets[selectedIndex])}
        seekSelectedClip={(time) => seekClip(selectedIndex, time)}
        previewTransition={() => seekOutput(Math.max(offsets[selectedIndex], offsets[selectedIndex + 1] - 0.25), true)}
        selectText={setTextId} selectImage={setImageId} addImage={addImage} selectClip={selectClip} updateClip={updateClip}
        moveClip={moveClip} removeClip={removeClip} duplicateClip={duplicateClip} busy={disabled}
        soundtrackControls={<SoundtrackControls tracks={tracks} sources={mediaById} selectedId={soundtrackId}
          duration={duration} disabled={disabled} onImport={() => void importAudio()} onSelect={selectTrack}
          onChange={updateTrack} onRemove={(id) => change({ ...edit, soundtracks: tracks.filter((track) => track.id !== id) })} />} />
    </div>
  </>
  if (inline) return <section className="video-editor-inline" aria-labelledby={titleId} tabIndex={0} onKeyDown={onKeyDown}>{content}</section>
  return <dialog className="video-editor-dialog" ref={dialog} tabIndex={0} aria-labelledby={titleId}
    onKeyDown={onKeyDown} onCancel={(event) => { event.preventDefault(); close() }}>{content}</dialog>
}
