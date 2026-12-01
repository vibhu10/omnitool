import type { VideoEditRequest, VideoSource } from './video-editor'

export type SavedVideoEdit = Omit<VideoEditRequest, 'jobId'>

export interface OpenedVideoProject {
  edit: SavedVideoEdit
  sources: VideoSource[]
  name: string
}
