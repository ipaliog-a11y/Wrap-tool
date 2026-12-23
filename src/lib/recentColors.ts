const KEY = 'wrap-studio:recent-colors'
const MAX = 8

export function readRecentColors(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(raw)) return []
    return raw.filter((c): c is string => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c)).slice(0, MAX)
  } catch {
    return []
  }
}

export function rememberColor(color: string, previous: string[]): string[] {
  const hex = color.toLowerCase()
  if (!/^#[0-9a-f]{6}$/.test(hex)) return previous
  const next = [hex, ...previous.filter((c) => c !== hex)].slice(0, MAX)
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Session still keeps the swatches even if storage is blocked.
  }
  return next
}

export function rgbToHex(r: number, g: number, b: number): string {
  const hex = (n: number) => n.toString(16).padStart(2, '0')
  return '#' + hex(r) + hex(g) + hex(b)
}
