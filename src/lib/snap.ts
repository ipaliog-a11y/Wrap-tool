/** Snap a moving value to the nearest target within a threshold. */
export function snapValue(
  value: number,
  targets: number[],
  threshold: number,
): number {
  let best = value
  let bestDist = threshold
  for (const target of targets) {
    const dist = Math.abs(target - value)
    if (dist <= bestDist) {
      best = target
      bestDist = dist
    }
  }
  return best
}

/**
 * Shift a box so one of its edges or its centre lands on a snap target.
 * X and Y snap independently. The smallest correction within the threshold wins.
 */
export function snapBox(
  x: number,
  y: number,
  w: number,
  h: number,
  targetsX: number[],
  targetsY: number[],
  threshold: number,
): { x: number; y: number } {
  const shift = (origin: number, size: number, targets: number[]) => {
    const probes = [origin, origin + size / 2, origin + size]
    let delta = 0
    let best = threshold
    for (const probe of probes) {
      const snapped = snapValue(probe, targets, threshold)
      const dist = Math.abs(snapped - probe)
      if (snapped !== probe && dist <= best) {
        delta = snapped - probe
        best = dist
      }
    }
    return origin + delta
  }
  return {
    x: shift(x, w, targetsX),
    y: shift(y, h, targetsY),
  }
}

/** Bounding-box edges of each connected wrap panel, in document pixels. */
export function panelEdgeTargets(
  mask: Uint8Array,
  size: number,
): { xs: number[]; ys: number[] } {
  const seen = new Uint8Array(mask.length)
  const xs = new Set<number>()
  const ys = new Set<number>()
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue
    let minX = size
    let minY = size
    let maxX = 0
    let maxY = 0
    const stack = [start]
    seen[start] = 1
    while (stack.length) {
      const p = stack.pop()!
      const x = p % size
      const y = (p - x) / size
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
      const neighbors = [p - 1, p + 1, p - size, p + size]
      for (const n of neighbors) {
        if (n < 0 || n >= mask.length || seen[n] || !mask[n]) continue
        const nx = n % size
        if (Math.abs(nx - x) + Math.abs((n - nx) / size - y) !== 1) continue
        seen[n] = 1
        stack.push(n)
      }
    }
    xs.add(minX)
    xs.add(maxX + 1)
    ys.add(minY)
    ys.add(maxY + 1)
  }
  return { xs: [...xs], ys: [...ys] }
}

/** Connected wrap-panel pixels that contain the click, or null. */
export function floodPanel(
  mask: Uint8Array,
  size: number,
  px: number,
  py: number,
): Uint8Array | null {
  const x0 = Math.floor(px)
  const y0 = Math.floor(py)
  if (x0 < 0 || y0 < 0 || x0 >= size || y0 >= size) return null
  const start = y0 * size + x0
  if (!mask[start]) return null
  const visited = new Uint8Array(mask.length)
  const stack = [start]
  visited[start] = 1
  while (stack.length) {
    const p = stack.pop()!
    const x = p % size
    const y = (p - x) / size
    const neighbors = [
      x > 0 ? p - 1 : -1,
      x < size - 1 ? p + 1 : -1,
      y > 0 ? p - size : -1,
      y < size - 1 ? p + size : -1,
    ]
    for (const n of neighbors) {
      if (n < 0 || visited[n] || !mask[n]) continue
      visited[n] = 1
      stack.push(n)
    }
  }
  return visited
}
