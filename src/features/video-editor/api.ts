import type { VideoEditorApi } from '../../shared/types/video-editor'

export function videoEditorApi(): VideoEditorApi {
  const api = (window.omniTool as { videoEditor?: VideoEditorApi } | undefined)?.videoEditor
  if (!api) throw new Error('Video editing is available in the updated OmniTool desktop app.')
  return api
}
