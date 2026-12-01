import type {
  VideoAspectRatio, VideoEditRequest, VideoEffects, VideoFrameRate, VideoQuality, VideoResolution,
  VideoSegment, VideoSoundtrack, VideoSource, VideoTransition,
} from '../../../src/shared/types/video-editor'
import { videoLookOptions, videoMotionOptions, videoTransitionOptions } from '../../../src/shared/types/video-editor'
import { clipLookEffects, clipMotionDuration, clipMotionPath, evenDimension, fadeDuration, outputDimensions, segmentDuration, timelineDuration, timelineOffsets, transitionDuration } from '../../../src/features/video-editor/timeline'

const transitionFilters: Record<VideoTransition['kind'], string> = {
  crossfade: 'fade',
  'dip-black': 'fadeblack',
  'wipe-left': 'wipeleft',
  'dip-white': 'fadewhite',
  'wipe-right': 'wiperight',
  'wipe-up': 'wipeup',
  'wipe-down': 'wipedown',
  'slide-left': 'slideleft',
  'slide-right': 'slideright',
  'iris-open': 'circleopen',
  'iris-close': 'circleclose',
}
const audioFormatFilter = 'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo'

function numeric(value: unknown, min: number, max: number, label: string) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    throw new Error('Invalid ' + label + '.')
  return value
}

function optionalNumber(value: unknown, min: number, max: number, label: string) {
  return value === undefined ? undefined : numeric(value, min, max, label)
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid video edit request.')
  return value as Record<string, unknown>
}

function identifier(value: unknown) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(value)) throw new Error('Invalid video identifier.')
  return value
}

function choice<T extends string | number>(value: unknown, values: readonly T[], label: string) {
  if (!values.includes(value as T)) throw new Error('Invalid ' + label + '.')
  return value as T
}

export function validateVideoEdit(input: unknown, source: VideoSource, additional: VideoSource[] = []): VideoEditRequest {
  const value = object(input)
  const sourceId = identifier(value.sourceId)
  if (sourceId !== source.id || source.kind === 'audio') throw new Error('The primary video source does not match the project.')
  if (!Array.isArray(value.segments) || !value.segments.length || value.segments.length > 30)
    throw new Error('Keep between 1 and 30 video clips.')
  const sources = new Map([source, ...additional].map((media) => [media.id, media]))
  const segments: VideoSegment[] = value.segments.map((input) => {
    const segment = object(input)
    const mediaId = segment.sourceId === undefined ? undefined : identifier(segment.sourceId)
    const media = sources.get(mediaId ?? sourceId)
    if (!media || media.kind === 'audio') throw new Error('A timeline clip references a video that is no longer open.')
    const start = numeric(segment.start, 0, media.duration, 'clip start')
    const end = Math.min(numeric(segment.end, 0, media.duration + 0.05, 'clip end'), media.duration)
    if (end - start < 0.05 - 0.000001) throw new Error('Each clip must keep at least 0.05 seconds of source video.')
    const speed = optionalNumber(segment.speed, 0.25, 4, 'clip speed')
    const volume = optionalNumber(segment.volume, 0, 2, 'clip volume')
    const fadeIn = optionalNumber(segment.fadeIn, 0, 4, 'clip fade in')
    const fadeOut = optionalNumber(segment.fadeOut, 0, 4, 'clip fade out')
    let transition: VideoTransition | undefined
    if (segment.transition !== undefined) {
      const candidate = object(segment.transition)
      transition = {
        kind: choice(candidate.kind, videoTransitionOptions.map(({ kind }) => kind), 'transition'),
        duration: numeric(candidate.duration, 0.05, 4, 'transition duration'),
      }
    }
    const motion = segment.motion === undefined ? undefined : object(segment.motion)
    const look = segment.look === undefined ? undefined : object(segment.look)
    return {
      start, end,
      ...(segment.id === undefined ? {} : { id: identifier(segment.id) }),
      ...(mediaId === undefined ? {} : { sourceId: mediaId }),
      ...(speed === undefined ? {} : { speed }),
      ...(volume === undefined ? {} : { volume }),
      ...(fadeIn === undefined ? {} : { fadeIn }),
      ...(fadeOut === undefined ? {} : { fadeOut }),
      ...(transition === undefined ? {} : { transition }),
      ...(motion && { motion: {
        kind: choice(motion.kind, videoMotionOptions.map(({ kind }) => kind), 'motion preset'),
        scale: numeric(motion.scale, 1.05, 2, 'motion scale'),
        duration: optionalNumber(motion.duration, 0.05, 86_400, 'motion duration'),
      } }),
      ...(look && { look: {
        kind: choice(look.kind, videoLookOptions.map(({ kind }) => kind), 'clip look'),
        strength: numeric(look.strength, 0, 1, 'look strength'),
      } }),
    }
  })
  const duration = timelineDuration(segments)
  if (duration > 86_400) throw new Error('Keep the edited timeline under 24 hours.')
  let soundtracks: VideoSoundtrack[] | undefined
  if (value.soundtracks !== undefined) {
    if (!Array.isArray(value.soundtracks) || value.soundtracks.length > 8) throw new Error('Use up to 8 audio clips.')
    const trackIds = new Set<string>()
    soundtracks = value.soundtracks.map((input) => {
      const track = object(input)
      const id = identifier(track.id)
      if (trackIds.has(id)) throw new Error('Audio clip identifiers must be unique.')
      trackIds.add(id)
      const mediaId = identifier(track.sourceId)
      const media = sources.get(mediaId)
      if (!media || media.kind !== 'audio' || !media.hasAudio) throw new Error('An audio clip references a track that is no longer open.')
      const start = numeric(track.start, 0, media.duration, 'audio in point')
      const end = Math.min(numeric(track.end, 0, media.duration + 0.05, 'audio out point'), media.duration)
      const offset = numeric(track.offset, 0, 86_400, 'audio timeline offset')
      if (end - start < 0.01) throw new Error('Each audio clip must keep at least 0.01 seconds of source audio.')
      const fadeIn = optionalNumber(track.fadeIn, 0, 10, 'audio fade in')
      const fadeOut = optionalNumber(track.fadeOut, 0, 10, 'audio fade out')
      return {
        id, sourceId: mediaId, start, end, offset, volume: numeric(track.volume, 0, 2, 'audio volume'),
        ...(fadeIn === undefined ? {} : { fadeIn }),
        ...(fadeOut === undefined ? {} : { fadeOut }),
      }
    })
  }
  if (!Array.isArray(value.overlays) || value.overlays.length > 30) throw new Error('Use up to 30 text overlays.')
  const overlays = value.overlays.map((input) => {
    const overlay = object(input)
    if (typeof overlay.text !== 'string' || !overlay.text.trim() || overlay.text.length > 1000)
      throw new Error('Text overlays must contain 1–1000 characters.')
    if (typeof overlay.color !== 'string' || !/^#[a-f0-9]{6}$/i.test(overlay.color)) throw new Error('Choose a valid text color.')
    if (typeof overlay.background !== 'boolean') throw new Error('Invalid text background.')
    const start = numeric(overlay.start, 0, duration, 'text start')
    const end = numeric(overlay.end, 0, duration, 'text end')
    if (end <= start) throw new Error('Text end must be after its start.')
    return {
      id: identifier(overlay.id), text: overlay.text, start, end,
      x: numeric(overlay.x, 0, 100, 'text X position'), y: numeric(overlay.y, 0, 100, 'text Y position'),
      fontSize: numeric(overlay.fontSize, 8, 200, 'text size'), color: overlay.color, background: overlay.background,
    }
  })
  let images: VideoEditRequest['images']
  if (value.images !== undefined) {
    if (!Array.isArray(value.images) || value.images.length > 5) throw new Error('Use up to 5 image overlays.')
    images = value.images.map((input) => {
      const image = object(input)
      if (typeof image.dataUrl !== 'string' || image.dataUrl.length > 12_000_000 || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(image.dataUrl))
        throw new Error('Choose a PNG or JPEG image under 8 MB.')
      if (typeof image.name !== 'string' || image.name.length > 200) throw new Error('Invalid image name.')
      const start = numeric(image.start, 0, duration, 'image start')
      const end = numeric(image.end, 0, duration, 'image end')
      if (end <= start) throw new Error('Image end must be after its start.')
      return {
        id: identifier(image.id), name: image.name, dataUrl: image.dataUrl, start, end,
        x: numeric(image.x, 0, 100, 'image X'), y: numeric(image.y, 0, 100, 'image Y'),
        width: numeric(image.width, 1, 100, 'image width'), opacity: numeric(image.opacity, 0.01, 1, 'image opacity'),
      }
    })
  }
  const rotation = choice(Number(value.rotation), [0, 90, 180, 270] as const, 'video rotation')
  const resolution = choice<VideoResolution>(value.resolution, ['original', '2160p', '1080p', '720p', '480p'], 'export resolution')
  const format = choice(value.format, ['mp4', 'webm'] as const, 'video format')
  const cropInput = object(value.crop)
  const crop = {
    x: numeric(cropInput.x, 0, 99, 'crop X'), y: numeric(cropInput.y, 0, 99, 'crop Y'),
    width: numeric(cropInput.width, 1, 100, 'crop width'), height: numeric(cropInput.height, 1, 100, 'crop height'),
  }
  if (crop.x + crop.width > 100.01 || crop.y + crop.height > 100.01) throw new Error('Crop must stay within the video frame.')
  let effects: VideoEffects | undefined
  if (value.effects !== undefined) {
    const input = object(value.effects)
    effects = {
      brightness: numeric(input.brightness, -0.5, 0.5, 'brightness'),
      contrast: numeric(input.contrast, 0.5, 2, 'contrast'),
      saturation: numeric(input.saturation, 0, 2, 'saturation'),
    }
  }
  return {
    jobId: identifier(value.jobId), sourceId, segments, overlays, rotation, crop, resolution, format,
    volume: numeric(value.volume, 0, 2, 'volume'),
    ...(images === undefined ? {} : { images }),
    ...(soundtracks === undefined ? {} : { soundtracks }),
    ...(effects === undefined ? {} : { effects }),
    ...(value.aspectRatio === undefined ? {} : { aspectRatio: choice<VideoAspectRatio>(value.aspectRatio, ['original', '16:9', '9:16', '1:1'], 'aspect ratio') }),
    ...(value.frameRate === undefined ? {} : { frameRate: choice<VideoFrameRate>(value.frameRate, [24, 25, 30, 50, 60], 'frame rate') }),
    ...(value.quality === undefined ? {} : { quality: choice<VideoQuality>(value.quality, ['compact', 'balanced', 'high'], 'quality') }),
  }
}

function speedFilters(speed: number) {
  if (speed === 1) return []
  if (speed > 2 || speed < 0.5) return [`atempo=${Math.sqrt(speed)}`, `atempo=${Math.sqrt(speed)}`]
  return [`atempo=${speed}`]
}

function decimal(value: number) {
  return Number(value.toFixed(6))
}

function motionFilter(segment: VideoSegment, width: number, height: number, rate: number) {
  const { start, end } = clipMotionPath(segment.motion!)
  const phase = `min(on/${Math.max(1, Math.round(clipMotionDuration(segment) * rate) - 1)},1)`
  const easing = `(${phase}*${phase}*(3-2*${phase}))`
  const pose = (from: number, to: number) => `${decimal(from)}+(${decimal(to - from)})*${easing}`
  return `zoompan=z='${pose(start.scale, end.scale)}':x='(iw-iw/zoom)*(${pose(start.x, end.x)})':y='(ih-ih/zoom)*(${pose(start.y, end.y)})':d=1:s=${width}x${height}:fps=${rate}`
}

function joinTimeline(filters: string[], segments: VideoSegment[], withAudio: boolean, transitionRate?: number) {
  if (transitionRate === undefined) {
    const joins = segments.map((_, index) => `[v${index}]${withAudio ? `[a${index}]` : ''}`).join('')
    filters.push(`${joins}concat=n=${segments.length}:v=1:a=${withAudio ? 1 : 0}[joined]${withAudio ? '[joinedAudio]' : ''}`)
    return { video: 'joined', audio: withAudio ? 'joinedAudio' : undefined }
  }
  const offsets = timelineOffsets(segments)
  let video = 'v0'
  let audio = 'a0'
  for (let index = 1; index < segments.length; index++) {
    const overlap = transitionDuration(segments, index - 1)
    const transition = segments[index - 1].transition
    const picture = overlap && transition
      ? `xfade=transition=${transitionFilters[transition.kind]}:duration=${decimal(overlap)}:offset=${decimal(offsets[index])}`
      : 'concat=n=2:v=1:a=0'
    const nextVideo = `combinedVideo${index}`
    filters.push(`[${video}][v${index}]${picture},fps=${transitionRate},setpts=PTS-STARTPTS[${nextVideo}]`)
    video = nextVideo
    if (withAudio) {
      const nextAudio = `combinedAudio${index}`
      const sound = overlap ? `acrossfade=d=${decimal(overlap)}:c1=tri:c2=tri` : 'concat=n=2:v=0:a=1'
      filters.push(`[${audio}][a${index}]${sound}[${nextAudio}]`)
      audio = nextAudio
    }
  }
  return { video, audio: withAudio ? audio : undefined }
}

function addSoundtrackMix(
  filters: string[], tracks: VideoSoundtrack[], sourceIndexes: Map<string, number>, duration: number,
  clipAudio: string | undefined, volume: number,
) {
  const audioInputs: string[] = []
  if (clipAudio) {
    filters.push(`[${clipAudio}]volume=${volume}[clipMix]`)
    audioInputs.push('[clipMix]')
  }
  for (const [index, track] of tracks.entries()) {
    const length = Math.min(track.end - track.start, duration - track.offset)
    if (track.volume === 0 || length <= 0.001) continue
    const input = sourceIndexes.get(track.sourceId)
    if (input === undefined) throw new Error('An audio clip references a missing input.')
    const fadeIn = Math.min(track.fadeIn ?? 0, length / 2)
    const fadeOut = Math.min(track.fadeOut ?? 0, length / 2)
    const mix = [
      `[${input}:a:0]atrim=start=${decimal(track.start)}:end=${decimal(track.start + length)}`,
      'asetpts=PTS-STARTPTS', audioFormatFilter, `volume=${track.volume}`,
    ]
    if (fadeIn) mix.push(`afade=t=in:st=0:d=${decimal(fadeIn)}`)
    if (fadeOut) mix.push(`afade=t=out:st=${decimal(length - fadeOut)}:d=${decimal(fadeOut)}`)
    if (track.offset) mix.push(`adelay=${Math.round(track.offset * 48000)}S:all=1`)
    // Rewrite timestamps from sample counts so padding and trimming keep the inserted silence.
    mix.push('asetpts=N/SR/TB')
    filters.push(`${mix.join(',')}[soundtrack${index}]`)
    audioInputs.push(`[soundtrack${index}]`)
  }
  if (!audioInputs.length) return false
  const mix = audioInputs.length > 1 ? `amix=inputs=${audioInputs.length}:duration=longest:normalize=0` : 'anull'
  filters.push(`${audioInputs.join('')}${mix},apad=whole_dur=${decimal(duration)},atrim=duration=${decimal(duration)},alimiter=limit=0.98:level=0:latency=1[audio]`)
  return true
}

/** Text lives in private temporary files. Only validated settings and generated paths enter the graph. */
export function buildVideoFilters(request: VideoEditRequest, source: VideoSource, textFiles: string[], fontFile?: string, additional: VideoSource[] = []) {
  const quotePath = (value: string) => value.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "'\\''")
  const filters: string[] = []
  const inputSources = [source, ...additional]
  const sourceIndexes = new Map(inputSources.map((media, index) => [media.id, index]))
  const clips = request.segments.map((segment) => {
    const input = sourceIndexes.get(segment.sourceId ?? source.id)
    if (input === undefined || inputSources[input].kind === 'audio') throw new Error('A timeline clip references a missing video input.')
    return { segment, input, hasAudio: inputSources[input].hasAudio && (segment.volume ?? 1) > 0 }
  })
  const { width, height } = outputDimensions(request, source)
  const crop = request.crop
  const hasTransitions = request.segments.some((_, index) => transitionDuration(request.segments, index) > 0)
  const hasAdditionalVideo = additional.some((media) => media.kind !== 'audio')
  const frameRate = request.frameRate ?? (hasTransitions || hasAdditionalVideo || request.segments.some((clip) => clip.motion) ? 30 : undefined)
  const withClipAudio = request.volume > 0 && clips.some((clip) => clip.hasAudio)
  clips.forEach(({ segment, input, hasAudio }, index) => {
    const duration = segmentDuration(segment)
    const speed = segment.speed ?? 1
    const fadeIn = fadeDuration(segment, segment.fadeIn)
    const fadeOut = fadeDuration(segment, segment.fadeOut)
    const video = [`trim=start=${decimal(segment.start)}:end=${decimal(segment.end)}`, `setpts=(PTS-STARTPTS)/${speed}`]
    if (crop.x || crop.y || crop.width < 100 || crop.height < 100) {
      video.push(`crop=w='max(2,trunc(iw*${crop.width / 100}/2)*2)':h='max(2,trunc(ih*${crop.height / 100}/2)*2)':x=iw*${crop.x / 100}:y=ih*${crop.y / 100}`)
    }
    if (request.rotation === 90) video.push('transpose=clock')
    if (request.rotation === 180) video.push('hflip', 'vflip')
    if (request.rotation === 270) video.push('transpose=cclock')
    if (request.effects || segment.look) {
      const effects = clipLookEffects(request.effects, segment.look)
      video.push(`eq=brightness=${effects.brightness}:contrast=${effects.contrast}:saturation=${effects.saturation}`)
    }
    video.push(`scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
      `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`)
    if (frameRate) video.push(`fps=${frameRate}`)
    if (segment.motion && frameRate) video.push(motionFilter(segment, width, height, frameRate))
    video.push('setsar=1', hasTransitions ? 'format=yuv444p' : 'format=yuv420p')
    if (fadeIn) video.push(`fade=t=in:st=0:d=${decimal(fadeIn)}`)
    if (fadeOut) video.push(`fade=t=out:st=${decimal(duration - fadeOut)}:d=${decimal(fadeOut)}`)
    filters.push(`[${input}:v:0]${video.join(',')}[v${index}]`)
    if (!withClipAudio) return
    const sound = hasAudio
      ? [
        `[${input}:a:0]atrim=start=${decimal(segment.start)}:end=${decimal(segment.end)}`, 'asetpts=PTS-STARTPTS',
        ...speedFilters(speed), audioFormatFilter,
        `volume=${segment.volume ?? 1}`, `apad=whole_dur=${decimal(duration)}`,
      ]
      : ['anullsrc=channel_layout=stereo:sample_rate=48000', 'aformat=sample_fmts=fltp']
    sound.push(`atrim=duration=${decimal(duration)}`, 'asetpts=PTS-STARTPTS')
    if (fadeIn) sound.push(`afade=t=in:st=0:d=${decimal(fadeIn)}`)
    if (fadeOut) sound.push(`afade=t=out:st=${decimal(duration - fadeOut)}:d=${decimal(fadeOut)}`)
    filters.push(`${sound.join(',')}[a${index}]`)
  })
  const joined = joinTimeline(filters, request.segments, withClipAudio, hasTransitions ? frameRate : undefined)
  let last = joined.video
  if (hasTransitions) {
    filters.push(`[${last}]format=yuv420p[transitionVideo]`)
    last = 'transitionVideo'
  }
  const images = request.images ?? []
  images.forEach((image, index) => {
    filters.push(`[${index + inputSources.length}:v:0]scale=${evenDimension(width * image.width / 100)}:-1,format=rgba,colorchannelmixer=aa=${image.opacity}[image${index}]`)
    filters.push(`[${last}][image${index}]overlay=x=(main_w-overlay_w)*${image.x / 100}:y=(main_h-overlay_h)*${image.y / 100}:shortest=1:enable='between(t,${image.start},${image.end})'[imageOutput${index}]`)
    last = `imageOutput${index}`
  })
  const captions = request.overlays.map((overlay, index) => {
    const font = fontFile ? `fontfile='${quotePath(fontFile)}':` : 'font=Sans:'
    return `drawtext=${font}textfile='${quotePath(textFiles[index])}':expansion=none:fontcolor=${overlay.color.slice(1)}:fontsize=${overlay.fontSize}:x=(w-text_w)*${overlay.x / 100}:y=(h-text_h)*${overlay.y / 100}:box=${overlay.background ? 1 : 0}:boxcolor=black@0.55:boxborderw=12:enable='between(t,${overlay.start},${overlay.end})'`
  })
  filters.push(`[${last}]${captions.length ? captions.join(',') : 'null'}[video]`)
  const duration = timelineDuration(request.segments)
  let audio = withClipAudio
  if (request.soundtracks?.length) {
    audio = addSoundtrackMix(filters, request.soundtracks, sourceIndexes, duration, joined.audio, request.volume)
  } else if (joined.audio) {
    filters.push(`[${joined.audio}]volume=${request.volume}[audio]`)
  }
  return { filter: filters.join(';'), audio, duration }
}
