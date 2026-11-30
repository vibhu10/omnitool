export function stringValue(value: unknown, label: string, max = 200): string {
  if (typeof value !== 'string' || value.length > max) throw new Error(`Invalid ${label}.`)
  return value
}
export function recordValue(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid request.')
  return value as Record<string, unknown>
}
export function idValue(value: unknown) {
  const id = stringValue(value, 'identifier', 80)
  if (!/^[a-zA-Z0-9-]+$/.test(id)) throw new Error('Invalid identifier.')
  return id
}
export function booleanValue(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Invalid preference.')
  return value
}
export function isMissing(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
}
