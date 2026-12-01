export function cleanFileName(name: string) {
  return Array.from(name, (character) =>
    '<>:"/\\|?*'.includes(character) || character.charCodeAt(0) < 32 ? '-' : character,
  ).join('')
}

export function fileStem(name: string, fallback: string) {
  return cleanFileName(name.replace(/\.[^.]+$/, '')).slice(0, 105) || fallback
}
