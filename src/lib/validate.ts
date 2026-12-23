import { REQUIREMENTS } from '../data/vehicles'

export interface ValidationCheck {
  label: string
  pass: boolean
}
export interface ValidationResult {
  ok: boolean
  checks: ValidationCheck[]
}

// Strip the PNG extension so the filename pattern is judged on the base name.
const EXTENSION_RE = /\.(png|jpe?g)$/i

export function validateFileName(name: string): boolean {
  const base = name.replace(EXTENSION_RE, '')
  return (
    base.length > 0 &&
    base.length <= REQUIREMENTS.fileNameMaxLength &&
    REQUIREMENTS.fileNamePattern.test(base)
  )
}

export function sanitizeBaseName(name: string): string {
  const base = name
    .replace(EXTENSION_RE, '')
    .replace(/[^A-Za-z0-9_\- ]/g, '_')
    .slice(0, REQUIREMENTS.fileNameMaxLength)
    .trim()
  return base || 'wrap'
}

export function sanitizeFileName(name: string): string {
  return sanitizeBaseName(name) + '.png'
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** True when the bytes start with the PNG file signature. */
export function hasPngSignature(bytes: ArrayBuffer | Uint8Array): boolean {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (view.length < PNG_SIGNATURE.length) return false
  return PNG_SIGNATURE.every((b, i) => view[i] === b)
}

/**
 * Browsers sometimes report an empty MIME type. Treat the file as PNG when
 * the type is missing and the name or signature says so.
 */
export function resolveImageType(
  type: string,
  fileName: string,
  bytes?: ArrayBuffer | Uint8Array,
): string {
  if (type) return type
  if (bytes && hasPngSignature(bytes)) return 'image/png'
  if (/\.png$/i.test(fileName)) return 'image/png'
  return type
}

export function validateImage(
  width: number,
  height: number,
  bytes: number,
  type: string,
  fileName: string,
): ValidationResult {
  const square = width === height
  const inRange =
    width >= REQUIREMENTS.minSize &&
    width <= REQUIREMENTS.maxSize &&
    height >= REQUIREMENTS.minSize &&
    height <= REQUIREMENTS.maxSize
  const checks: ValidationCheck[] = [
    {
      label: 'Format is PNG (got ' + (type || 'unknown') + ')',
      pass: type === REQUIREMENTS.format,
    },
    { label: 'Square image (' + width + 'x' + height + ')', pass: square },
    {
      label:
        'Resolution ' + REQUIREMENTS.minSize + '-' + REQUIREMENTS.maxSize + 'px',
      pass: square && inRange,
    },
    {
      label: 'File size <= 1 MB (' + (bytes / 1024).toFixed(0) + ' KB)',
      pass: bytes <= REQUIREMENTS.maxBytes,
    },
    {
      label: 'Filename valid (letters/numbers/space/- _, max 30)',
      pass: validateFileName(fileName),
    },
  ]
  return { ok: checks.every((c) => c.pass), checks }
}

export interface ExportResult {
  blob: Blob
  width: number
  height: number
  format: string
  bytes: number
  note: string
}

function scaledCanvas(
  src: HTMLCanvasElement,
  size: number,
  whiteBg: boolean,
): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const x = c.getContext('2d')!
  if (whiteBg) {
    x.fillStyle = '#ffffff'
    x.fillRect(0, 0, size, size)
  }
  x.drawImage(src, 0, 0, size, size)
  return c
}

function toBlob(c: HTMLCanvasElement, type: string, q?: number): Promise<Blob> {
  return new Promise((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), type, q),
  )
}

// Tesla requires PNG. Try the document size, then 512, and never emit JPEG.
export async function exportUnder1MB(
  canvas: HTMLCanvasElement,
): Promise<ExportResult> {
  const max = REQUIREMENTS.maxBytes
  const png = await toBlob(canvas, 'image/png')
  if (png.size <= max)
    return {
      blob: png,
      width: canvas.width,
      height: canvas.height,
      format: 'image/png',
      bytes: png.size,
      note:
        canvas.width +
        'x' +
        canvas.height +
        ' PNG (' +
        Math.round(png.size / 1024) +
        ' KB)',
    }
  const png512 = await toBlob(scaledCanvas(canvas, 512, false), 'image/png')
  return {
    blob: png512,
    width: 512,
    height: 512,
    format: 'image/png',
    bytes: png512.size,
    note:
      '512x512 PNG (' +
      Math.round(png512.size / 1024) +
      ' KB' +
      (png512.size <= max ? '' : ', OVER 1 MB') +
      ')',
  }
}
