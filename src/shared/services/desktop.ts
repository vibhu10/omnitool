export function desktop() {
  if (!window.omniTool) throw new Error('This action is available in the OmniTool desktop app.')
  return window.omniTool
}
export function messageOf(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    '',
  )
}
