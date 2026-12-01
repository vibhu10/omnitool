import { useRef, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, ImagePlus, Plus, RotateCw, Scissors, SlidersHorizontal, Sparkles, Trash2, Type, Volume2 } from 'lucide-react'
import type { VideoEditRequest, VideoImageOverlay, VideoSegment, VideoSource, VideoTextOverlay } from '../../shared/types/video-editor'
import { isProTransition, videoLookOptions, videoMotionOptions, videoTransitionOptions } from '../../shared/types/video-editor'
import { IconButton } from '../../shared/components/ToolUi'
import { defaultEffects, segmentDuration, timecode, transitionDuration } from './timeline'
import { CaptionControls } from './CaptionControls'

export type Edit = Omit<VideoEditRequest, 'jobId' | 'sourceId'>
export type VideoTab = 'trim' | 'text' | 'image' | 'picture' | 'audio' | 'motion'

const tabs = [
  { id: 'trim', icon: Scissors, label: 'Cut' },
  { id: 'text', icon: Type, label: 'Text' },
  { id: 'image', icon: ImagePlus, label: 'Image' },
  { id: 'picture', icon: SlidersHorizontal, label: 'Picture' },
  { id: 'motion', icon: Sparkles, label: 'Effects' },
  { id: 'audio', icon: Volume2, label: 'Sound' },
] as const

type InspectorProps = {
  tab: VideoTab
  setTab: (tab: VideoTab) => void
  edit: Edit
  change: (edit: Edit) => void
  selectedIndex: number
  source: VideoSource
  hasAudio: boolean
  duration: number
  selectedText: VideoTextOverlay | undefined
  selectedImage: VideoImageOverlay | undefined
  selectText: (id?: string) => void
  selectImage: (id?: string) => void
  addImage: (file: File) => Promise<void>
  selectClip: (index: number) => void
  updateClip: (patch: Partial<VideoSegment>) => void
  moveClip: (index: number, destination: number) => void
  removeClip: () => void
  duplicateClip: () => void
  busy: boolean
  soundtrackControls?: ReactNode
}

export function VideoInspector({
  tab, setTab, edit, change, selectedIndex, source, hasAudio, duration, selectedText, selectedImage,
  selectText, selectImage, addImage, selectClip, updateClip, moveClip, removeClip, duplicateClip, busy, soundtrackControls,
}: InspectorProps) {
  const imageInput = useRef<HTMLInputElement>(null)
  const clip = edit.segments[selectedIndex]
  const effects = edit.effects ?? defaultEffects
  const updateText = (patch: Partial<VideoTextOverlay>) => change({
    ...edit, overlays: edit.overlays.map((overlay) => overlay.id === selectedText?.id ? { ...overlay, ...patch } : overlay),
  })
  const updateImage = (patch: Partial<VideoImageOverlay>) => change({
    ...edit, images: edit.images?.map((overlay) => overlay.id === selectedImage?.id ? { ...overlay, ...patch } : overlay),
  })
  const addText = () => {
    const id = crypto.randomUUID()
    change({ ...edit, overlays: [...edit.overlays, { id, text: 'Your title', x: 50, y: 85, start: 0, end: duration, fontSize: 48, color: '#FFFFFF', background: true }] })
    selectText(id)
  }
  const cropChanged = (key: keyof Edit['crop'], value: number) => {
    if (!Number.isFinite(value)) return
    const crop = { ...edit.crop, [key]: key === 'x' || key === 'y' ? Math.max(0, Math.min(99, value)) : Math.max(1, Math.min(100, value)) }
    crop.width = Math.min(crop.width, 100 - crop.x)
    crop.height = Math.min(crop.height, 100 - crop.y)
    change({ ...edit, crop })
  }
  return (
    <aside className="video-inspector" aria-label="Video editing controls">
      <div className="video-tool-tabs">
        {tabs.map(({ id, icon: Icon, label }) =>
          <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={18} /><span>{label}</span></button>,
        )}
      </div>
      <fieldset disabled={busy}>
        {tab === 'trim' && <>
          <h3>Clip controls</h3>
          <label>Selected clip
            <select aria-label="Selected video clip" value={selectedIndex} onChange={(event) => selectClip(Number(event.target.value))}>
              {edit.segments.map((item, index) => <option key={item.id ?? index} value={index}>Clip {index + 1}</option>)}
            </select>
          </label>
          <div className="video-field-pair">
            <NumberField label="Clip start" min={0} max={clip.end - 0.05} step={0.01} value={clip.start} set={(start) => updateClip({ start })} />
            <NumberField label="Clip end" min={clip.start + 0.05} max={source.duration} step={0.01} value={clip.end} set={(end) => updateClip({ end })} />
          </div>
          <label>Speed
            <select aria-label="Clip speed" value={clip.speed ?? 1} onChange={(event) => updateClip({ speed: Number(event.target.value) })}>
              {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((speed) => <option key={speed} value={speed}>{speed}×</option>)}
            </select>
          </label>
          <div className="video-field-pair">
            <NumberField label="Fade in (s)" min={0} max={4} step={0.1} value={clip.fadeIn ?? 0} set={(fadeIn) => updateClip({ fadeIn })} />
            <NumberField label="Fade out (s)" min={0} max={4} step={0.1} value={clip.fadeOut ?? 0} set={(fadeOut) => updateClip({ fadeOut })} />
          </div>
          {selectedIndex < edit.segments.length - 1 && <>
            <label>Transition to next clip
              <select aria-label="Clip transition" value={clip.transition?.kind ?? ''} onChange={(event) => {
                const kind = event.target.value as NonNullable<VideoSegment['transition']>['kind'] | ''
                updateClip({ transition: kind ? { kind, duration: clip.transition?.duration ?? 0.5 } : undefined })
              }}>
                <option value="">Cut</option>
                {videoTransitionOptions.map(({ kind, label }) =>
                  <option key={kind} value={kind}>{label}{isProTransition(kind) ? ' · Pro' : ''}</option>)}
              </select>
            </label>
            {clip.transition && <NumberField label="Transition duration (s)" min={0.05} max={4} step={0.05}
              value={transitionDuration(edit.segments, selectedIndex)}
              set={(duration) => updateClip({ transition: { kind: clip.transition!.kind, duration } })} />}
          </>}
          <div className="tool-actions video-clip-actions">
            <IconButton icon={ArrowLeft} label="Move clip earlier" disabled={selectedIndex === 0} onClick={() => moveClip(selectedIndex, selectedIndex - 1)} />
            <IconButton icon={ArrowRight} label="Move clip later" disabled={selectedIndex === edit.segments.length - 1} onClick={() => moveClip(selectedIndex, selectedIndex + 1)} />
            <button className="utility-button" onClick={duplicateClip} disabled={edit.segments.length >= 30}><Plus size={15} />Duplicate</button>
            <IconButton icon={Trash2} label="Remove clip" disabled={edit.segments.length === 1} onClick={removeClip} />
          </div>
        </>}
        {tab === 'motion' && <>
          <h3>Clip effects</h3>
          <p className="video-helper">Preview effects here. Exporting with these effects requires Pro.</p>
          <label>Selected clip
            <select aria-label="Effects clip" value={selectedIndex} onChange={(event) => selectClip(Number(event.target.value))}>
              {edit.segments.map((item, index) => <option key={item.id ?? index} value={index}>Clip {index + 1}</option>)}
            </select>
          </label>
          <label>Motion preset
            <select aria-label="Clip motion" value={clip.motion?.kind ?? ''} onChange={(event) => {
              const kind = event.target.value as NonNullable<VideoSegment['motion']>['kind'] | ''
              updateClip({ motion: kind ? { kind, scale: clip.motion?.scale ?? 1.25, duration: clip.motion?.duration } : undefined })
            }}><option value="">None</option>{videoMotionOptions.map(({ kind, label }) => <option key={kind} value={kind}>{label}</option>)}</select>
          </label>
          {clip.motion && <>
            <Slider label="Motion scale" min={1.05} max={2} step={0.05} value={clip.motion.scale}
              set={(scale) => updateClip({ motion: { ...clip.motion!, scale } })} />
            <label className="video-checkbox"><input type="checkbox" checked={clip.motion.duration === undefined} onChange={(event) =>
              updateClip({ motion: { ...clip.motion!, duration: event.target.checked ? undefined : Math.max(0.05, segmentDuration(clip) / 2) } })
            } />Animate for the full clip</label>
            {clip.motion.duration !== undefined && <NumberField label="Motion duration (s)" min={0.05} max={Math.max(0.05, segmentDuration(clip))} step={0.05}
              value={Math.min(clip.motion.duration, segmentDuration(clip))} set={(duration) => updateClip({ motion: { ...clip.motion!, duration } })} />}
          </>}
          <label>Color look
            <select aria-label="Clip color look" value={clip.look?.kind ?? ''} onChange={(event) => {
              const kind = event.target.value as NonNullable<VideoSegment['look']>['kind'] | ''
              updateClip({ look: kind ? { kind, strength: clip.look?.strength ?? 1 } : undefined })
            }}><option value="">None</option>{videoLookOptions.map(({ kind, label }) => <option key={kind} value={kind}>{label}</option>)}</select>
          </label>
          {clip.look && <Slider label="Look strength" min={0} max={1} step={0.05} value={clip.look.strength}
            set={(strength) => updateClip({ look: { ...clip.look!, strength } })} />}
        </>}
        {tab === 'text' && <>
          <h3>Text layers</h3>
          <button className="utility-button primary" onClick={addText} disabled={edit.overlays.length >= 30}><Plus size={15} />Add text</button>
          {!!edit.overlays.length && <label>Text layer
            <select aria-label="Selected text layer" value={selectedText?.id ?? ''} onChange={(event) => selectText(event.target.value)}>
              <option value="" disabled>Select text</option>
              {edit.overlays.map((overlay, index) => <option key={overlay.id} value={overlay.id}>{index + 1}. {overlay.text.slice(0, 30)}</option>)}
            </select>
          </label>}
          {selectedText && <>
            <label>Your text<textarea aria-label="Video overlay text" maxLength={1000} value={selectedText.text} onChange={(event) => updateText({ text: event.target.value })} /></label>
            <div className="video-field-pair">
              <NumberField label="Text size" min={8} max={200} value={selectedText.fontSize} set={(fontSize) => updateText({ fontSize })} />
              <label>Color<input aria-label="Video text color" type="color" value={selectedText.color} onChange={(event) => updateText({ color: event.target.value })} /></label>
            </div>
            <Slider label="Horizontal position" min={0} max={100} value={selectedText.x} set={(x) => updateText({ x })} />
            <Slider label="Vertical position" min={0} max={100} value={selectedText.y} set={(y) => updateText({ y })} />
            <div className="video-field-pair">
              <NumberField label="Text start time" min={0} max={duration} step={0.01} value={selectedText.start} set={(start) => updateText({ start })} />
              <NumberField label="Text end time" min={0} max={duration} step={0.01} value={selectedText.end} set={(end) => updateText({ end })} />
            </div>
            <label className="video-checkbox"><input type="checkbox" checked={selectedText.background} onChange={(event) => updateText({ background: event.target.checked })} />Readable background</label>
            <button className="utility-button danger" onClick={() => { change({ ...edit, overlays: edit.overlays.filter((item) => item.id !== selectedText.id) }); selectText() }}><Trash2 size={15} />Delete text</button>
          </>}
          <CaptionControls duration={duration} overlays={edit.overlays} fontSize={Math.max(16, Math.min(120, Math.round(source.height * 0.045)))}
            onImport={(captions) => {
              change({ ...edit, overlays: [...edit.overlays, ...captions] })
              selectText(captions[0].id)
            }} />
        </>}
        {tab === 'image' && <>
          <h3>Image layers</h3>
          <input ref={imageInput} type="file" accept="image/png,image/jpeg" aria-label="Choose video overlay image" hidden onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void addImage(file)
            event.target.value = ''
          }} />
          <button className="utility-button primary" disabled={(edit.images?.length ?? 0) >= 5} onClick={() => imageInput.current?.click()}><ImagePlus size={15} />Add image</button>
          {!!edit.images?.length && <label>Image layer
            <select aria-label="Selected video image" value={selectedImage?.id ?? ''} onChange={(event) => selectImage(event.target.value)}>
              <option value="" disabled>Select image</option>
              {edit.images.map((overlay) => <option key={overlay.id} value={overlay.id}>{overlay.name}</option>)}
            </select>
          </label>}
          {selectedImage && <>
            <Slider label="Image width" min={1} max={100} value={selectedImage.width} set={(width) => updateImage({ width })} />
            <Slider label="Horizontal position" min={0} max={100} value={selectedImage.x} set={(x) => updateImage({ x })} />
            <Slider label="Vertical position" min={0} max={100} value={selectedImage.y} set={(y) => updateImage({ y })} />
            <Slider label="Image opacity" min={0.01} max={1} step={0.01} value={selectedImage.opacity} set={(opacity) => updateImage({ opacity })} />
            <div className="video-field-pair">
              <NumberField label="Image start time" min={0} max={duration} step={0.01} value={selectedImage.start} set={(start) => updateImage({ start })} />
              <NumberField label="Image end time" min={0} max={duration} step={0.01} value={selectedImage.end} set={(end) => updateImage({ end })} />
            </div>
            <button className="utility-button danger" onClick={() => { change({ ...edit, images: edit.images?.filter((item) => item.id !== selectedImage.id) }); selectImage() }}><Trash2 size={15} />Delete image</button>
          </>}
        </>}
        {tab === 'picture' && <>
          <h3>Framing and color</h3>
          <button className="utility-button" onClick={() => change({ ...edit, rotation: ((edit.rotation + 90) % 360) as Edit['rotation'] })}><RotateCw size={16} />Rotate 90° · {edit.rotation}°</button>
          <div className="video-field-pair">
            <NumberField label="Crop left (%)" min={0} max={99} value={edit.crop.x} set={(value) => cropChanged('x', value)} />
            <NumberField label="Crop top (%)" min={0} max={99} value={edit.crop.y} set={(value) => cropChanged('y', value)} />
            <NumberField label="Crop width (%)" min={1} max={100 - edit.crop.x} value={edit.crop.width} set={(value) => cropChanged('width', value)} />
            <NumberField label="Crop height (%)" min={1} max={100 - edit.crop.y} value={edit.crop.height} set={(value) => cropChanged('height', value)} />
          </div>
          <Slider label="Brightness" min={-0.5} max={0.5} step={0.01} value={effects.brightness} set={(brightness) => change({ ...edit, effects: { ...effects, brightness } })} />
          <Slider label="Contrast" min={0.5} max={2} step={0.01} value={effects.contrast} set={(contrast) => change({ ...edit, effects: { ...effects, contrast } })} />
          <Slider label="Saturation" min={0} max={2} step={0.01} value={effects.saturation} set={(saturation) => change({ ...edit, effects: { ...effects, saturation } })} />
          <div className="tool-actions">
            <button className="utility-button" onClick={() => change({ ...edit, effects: { ...effects, saturation: 0 } })}>Black and white</button>
            <button className="utility-button" onClick={() => change({ ...edit, crop: { x: 0, y: 0, width: 100, height: 100 }, rotation: 0, effects: defaultEffects })}>Reset picture</button>
          </div>
        </>}
        {tab === 'audio' && <>
          <h3>Audio levels</h3>
          <Slider label="Clip volume" min={0} max={2} step={0.05} value={clip.volume ?? 1} disabled={!source.hasAudio} set={(volume) => updateClip({ volume })} />
          <Slider label="Video volume" min={0} max={2} step={0.05} value={edit.volume} disabled={!hasAudio} set={(volume) => change({ ...edit, volume })} />
          <button className="utility-button" disabled={!hasAudio} onClick={() => change({ ...edit, volume: edit.volume === 0 ? 1 : 0 })}>{edit.volume === 0 ? 'Restore sound' : 'Mute video'}</button>
          {soundtrackControls}
        </>}
        <div className="video-export-settings">
          <h3>Export settings</h3>
          <div className="video-field-pair">
            <label>Format<select aria-label="Video export format" value={edit.format} onChange={(event) => change({ ...edit, format: event.target.value as Edit['format'] })}>
              <option value="mp4">MP4</option><option value="webm">WebM</option>
            </select></label>
            <label>Quality<select value={edit.quality ?? 'balanced'} onChange={(event) => change({ ...edit, quality: event.target.value as Edit['quality'] })}>
              <option value="compact">Compact</option><option value="balanced">Balanced</option><option value="high">High</option>
            </select></label>
          </div>
          <label>Resolution<select aria-label="Video export resolution" value={edit.resolution} onChange={(event) => change({ ...edit, resolution: event.target.value as Edit['resolution'] })}>
            <option value="original">Original resolution</option><option value="2160p">Up to 4K</option><option value="1080p">Up to 1080p</option>
            <option value="720p">Up to 720p</option><option value="480p">Up to 480p</option>
          </select></label>
          <div className="video-field-pair">
            <label>Canvas<select value={edit.aspectRatio ?? 'original'} onChange={(event) => change({ ...edit, aspectRatio: event.target.value as Edit['aspectRatio'] })}>
              <option value="original">Original</option><option value="16:9">Wide 16:9</option><option value="9:16">Vertical 9:16</option><option value="1:1">Square 1:1</option>
            </select></label>
            <label>Frame rate<select value={edit.frameRate ?? ''} onChange={(event) => change({ ...edit, frameRate: event.target.value ? Number(event.target.value) as Edit['frameRate'] : undefined })}>
              <option value="">Auto</option>{[24, 25, 30, 50, 60].map((rate) => <option key={rate} value={rate}>{rate} fps</option>)}
            </select></label>
          </div>
          <p className="video-helper">{timecode(duration)} output</p>
        </div>
      </fieldset>
    </aside>
  )
}

function NumberField({ label, min, max, step = 1, value, set }: {
  label: string; min: number; max: number; step?: number; value: number; set: (value: number) => void
}) {
  return <label>{label}<input aria-label={label} type="number" min={min} max={Math.max(min, max)} step={step} value={Number(value.toFixed(3))} onChange={(event) => {
    if (event.target.value !== '') set(Math.max(min, Math.min(max, Number(event.target.value))))
  }} /></label>
}

function Slider({ label, min, max, step = 1, value, set, disabled }: {
  label: string; min: number; max: number; step?: number; value: number; set: (value: number) => void; disabled?: boolean
}) {
  return <label>{label} · {value}<input aria-label={label} type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(event) => set(Number(event.target.value))} /></label>
}
