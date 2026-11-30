/// <reference types="vite-plugin-electron/electron-env" />

declare namespace NodeJS {
  interface ProcessEnv {
    APP_ROOT: string
    VITE_PUBLIC: string
  }
}
interface Window {
  omniTool?: {
    videoEditor: import('../src/shared/types/video-editor').VideoEditorApi
    screenRecorder: import('../src/features/screen-recorder/types/recording').ScreenRecorderApi
    workspace: import('../src/shared/types/desktop').WorkspaceApi
    documents: import('../src/shared/types/desktop').DocumentsApi
  }
  EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> }
}
