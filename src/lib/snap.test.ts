import { describe, expect, it } from 'vitest'
import { floodPanel, panelEdgeTargets, snapBox, snapValue } from './snap'

describe('snap', () => {
  it('pulls a value onto the nearest target inside the threshold', () => {
    expect(snapValue(10, [0, 12, 40], 3)).toBe(12)
    expect(snapValue(10, [0, 20], 3)).toBe(10)
  })

  it('snaps a box edge without moving the other axis', () => {
    const next = snapBox(3, 40, 20, 10, [0, 50], [0, 100], 4)
    expect(next).toEqual({ x: 0, y: 40 })
  })
})

describe('panel mask', () => {
  it('floods only the connected panel and reports its edges', () => {
    const size = 4
    const mask = new Uint8Array([
      1, 1, 0, 0,
      1, 1, 0, 1,
      0, 0, 0, 1,
      0, 0, 0, 0,
    ])
    const filled = floodPanel(mask, size, 0, 0)
    expect(filled && [...filled]).toEqual([
      1, 1, 0, 0,
      1, 1, 0, 0,
      0, 0, 0, 0,
      0, 0, 0, 0,
    ])
    expect(floodPanel(mask, size, 2, 0)).toBeNull()
    const edges = panelEdgeTargets(mask, size)
    expect(edges.xs.sort((a, b) => a - b)).toEqual([0, 2, 3, 4])
    expect(edges.ys.sort((a, b) => a - b)).toEqual([0, 1, 2, 3])
  })
})
