import { useSyncExternalStore } from 'react'

let pickedColor = '#38BDF8'
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function setDesktopColor(hex: string) {
  if (!/^#[\da-f]{6}$/i.test(hex)) return
  pickedColor = hex.toUpperCase()
  listeners.forEach((listener) => listener())
}

export function useDesktopColor() {
  return useSyncExternalStore(subscribe, () => pickedColor)
}
