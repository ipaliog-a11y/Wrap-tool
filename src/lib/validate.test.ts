import { describe, expect, it } from 'vitest'
import {
  hasPngSignature,
  resolveImageType,
  sanitizeBaseName,
  validateFileName,
  validateImage,
} from './validate'

describe('filename rules', () => {
  it('accepts Tesla filename characters and rejects others', () => {
    expect(validateFileName('my wrap_1.png')).toBe(true)
    expect(validateFileName('bad!.png')).toBe(false)
    expect(validateFileName('')).toBe(false)
  })

  it('sanitizes and caps the base name', () => {
    expect(sanitizeBaseName('Road trip!.png')).toBe('Road trip_')
    expect(sanitizeBaseName('a'.repeat(40))).toHaveLength(30)
    expect(sanitizeBaseName('???')).toBe('___')
  })
})

describe('image validation', () => {
  it('passes a square PNG in range', () => {
    const result = validateImage(1024, 1024, 200_000, 'image/png', 'wrap.png')
    expect(result.ok).toBe(true)
  })

  it('rejects JPEG and oversized files', () => {
    const jpeg = validateImage(1024, 1024, 200_000, 'image/jpeg', 'wrap.jpg')
    expect(jpeg.ok).toBe(false)
    const big = validateImage(1024, 1024, 2_000_000, 'image/png', 'wrap.png')
    expect(big.ok).toBe(false)
  })
})

describe('PNG type fallback', () => {
  it('uses the signature or .png name when the MIME type is empty', () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])
    expect(hasPngSignature(png)).toBe(true)
    expect(resolveImageType('', 'photo.bin', png)).toBe('image/png')
    expect(resolveImageType('', 'wrap.png')).toBe('image/png')
    expect(resolveImageType('image/jpeg', 'wrap.png')).toBe('image/jpeg')
  })
})
