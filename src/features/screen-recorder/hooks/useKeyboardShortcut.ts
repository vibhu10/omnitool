import { useEffect } from 'react'

export function useKeyboardShortcut(onToggle: () => void) {
  useEffect(() => {
    const removeElectronShortcut = window.omniTool?.screenRecorder?.onToggleShortcut?.(onToggle)

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        !window.omniTool &&
        !event.repeat &&
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === 'r'
      ) {
        event.preventDefault()
        onToggle()
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => {
      removeElectronShortcut?.()
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [onToggle])
}
