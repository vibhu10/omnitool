export const mediaFormats = [
  'mp4', 'webm', 'mov', 'mkv', 'gif', 'mp3', 'wav', 'm4a', 'flac', 'ogg', 'avif', 'png',
] as const

export type MediaFormat = typeof mediaFormats[number]

export interface MediaConversionOptions {
  format: MediaFormat
  quality: number
  maxSide: number
  frameRate?: number
}

export interface MediaConversionResult {
  bytes: ArrayBuffer
  mime: string
}
