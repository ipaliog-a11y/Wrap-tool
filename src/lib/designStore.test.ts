import { describe, expect, it } from 'vitest'
import { designKey, sanitizeDesignName } from './designStore'

describe('design names', () => {
  it('sanitizes names the same way storage keys do', () => {
    expect(sanitizeDesignName('My Wrap!')).toBe('My Wrap_')
    expect(sanitizeDesignName('')).toBe('design')
    expect(designKey('model3', 'My Wrap!')).toBe('model3::My Wrap_')
  })
})
