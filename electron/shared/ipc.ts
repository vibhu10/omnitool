import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { electron } from './runtime'

export function createIpcRegistrar(
  getWindow: () => BrowserWindow | null,
  isAppUrl: (url: string) => boolean,
) {
  return (channel: string, handler: (...args: unknown[]) => unknown) => {
    electron.ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
      const win = getWindow()
      if (
        !win ||
        event.sender !== win.webContents ||
        event.senderFrame !== win.webContents.mainFrame ||
        !isAppUrl(event.senderFrame.url)
      ) {
        throw new Error('Request denied.')
      }
      return handler(...args)
    })
  }
}
export type RegisterIpc = ReturnType<typeof createIpcRegistrar>
