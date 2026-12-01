export type PdfRotation = 0 | 90 | 180 | 270
export type PdfEditorTool = 'select' | 'text' | 'highlight' | 'rectangle' | 'ellipse' | 'line' | 'pen' | 'image' | 'signature'
export interface PdfAnnotation {
  id: string
  type: Exclude<PdfEditorTool, 'select'>
  x: number
  y: number
  width: number
  height: number
  color: string
  fill: string
  strokeWidth: number
  opacity: number
  rotation?: PdfRotation
  replacement?: boolean
  replacementKey?: number
  text?: string
  fontSize?: number
  image?: string
  points?: Array<{ x: number; y: number }>
}
export interface PdfEditorPage {
  id: string
  sourceIndex: number | null
  width: number
  height: number
  rotation: PdfRotation
  annotations: PdfAnnotation[]
}
export interface PdfFormField {
  name: string
  type: 'text' | 'checkbox' | 'dropdown' | 'radio' | 'option-list'
  value: string | boolean | string[]
  options?: string[]
  readOnly: boolean
}
export interface PdfEditorExportRequest {
  fileId: string
  pages: Array<{
    sourceIndex: number | null
    width: number
    height: number
    rotation: PdfRotation
    overlayPng?: ArrayBuffer
  }>
  formValues: Record<string, string | boolean | string[]>
  flattenForms?: boolean
}
