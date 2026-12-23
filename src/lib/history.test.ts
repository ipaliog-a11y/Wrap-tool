import { describe, expect, it } from 'vitest'
import { trimHistory } from './useWrapDocument'

function entry(id: number) {
  return {
    selectedId: id,
    layers: [
      {
        kind: 'paint' as const,
        id,
        name: 'Paint',
        visible: true,
        x: 0,
        y: 0,
        image: { data: { byteLength: 16 } },
      },
    ],
  }
}

describe('trimHistory', () => {
  it('keeps at most 30 steps', () => {
    const entries = Array.from({ length: 35 }, (_, i) => entry(i))
    const trimmed = trimHistory(entries as never)
    expect(trimmed).toHaveLength(30)
    expect(trimmed[0].selectedId).toBe(5)
  })
})
