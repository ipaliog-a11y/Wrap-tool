import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Vehicle, templateUrl } from '../data/vehicles'
import {
  Bounds,
  buildNonWrapMask,
  buildPanelMask,
  buildTemplateLines,
  compositeLayers,
  compositeToCanvas,
  isResizable,
  layerBounds,
  hitTest,
  rotatePoint,
  rotationOf,
  toLocalPoint,
} from '../lib/layers'
import { readRecentColors, rememberColor, rgbToHex } from '../lib/recentColors'
import { floodPanel, panelEdgeTargets, snapBox, snapValue } from '../lib/snap'
import {
  PaintStyle,
  PATTERN_OPTIONS,
  DEFAULT_PAINT_STYLE,
  paintStyleFor,
  swatchDataUrl,
} from '../lib/paintStyle'
import { WrapDocument } from '../lib/useWrapDocument'
import { Icon, IconName } from './icons'
import IconPicker from './IconPicker'

export type Tool = 'brush' | 'eraser' | 'fill' | 'pick' | 'text' | 'move' | 'pan'
type FillMode = 'region' | 'panel'

// Size of the on-screen canvas in device pixels. The document (canvasSize) is
// fitted into it, so display pixels and document pixels are never 1:1.
const DISPLAY_SIZE = 900

// Flood fill matches within this per-channel distance, so antialiased strokes
// don't leave a halo of near-miss pixels behind.
const FILL_TOLERANCE = 32

// Corner grab targets, in device pixels.
const HANDLE_PX = 12
// How far above the top edge the rotate handle floats, in device pixels.
const ROTATE_OFFSET_PX = 28

const TAU = Math.PI * 2
const rotateVector = (v: { x: number; y: number }, a: number) =>
  rotatePoint(v, { x: 0, y: 0 }, a)

type TemplateStatus = 'loading' | 'ready' | 'error'

interface Props {
  vehicle: Vehicle
  doc: WrapDocument
  onOpenLayers: () => void
  viewOpen: boolean
  onCloseView: () => void
  designName: string
  onDesignNameChange: (name: string) => void
  onSaveAs: () => void
  confirmNew: boolean
  onRequestNew: () => void
  onConfirmNew: () => void
  savedAt: number | null
  formatSavedAt: (ts: number) => string
}

// Keep the artwork inside the viewport: centred while it fits, and never
// draggable past its own edges once zoomed in.
function clampOffset(
  o: { x: number; y: number },
  zoom: number,
): { x: number; y: number } {
  const artPx = DISPLAY_SIZE * zoom
  if (artPx <= DISPLAY_SIZE) {
    const centred = (DISPLAY_SIZE - artPx) / 2
    return { x: centred, y: centred }
  }
  const min = DISPLAY_SIZE - artPx
  return {
    x: Math.min(0, Math.max(min, o.x)),
    y: Math.min(0, Math.max(min, o.y)),
  }
}

/** Corners in a fixed order: top-left, top-right, bottom-left, bottom-right. */
const cornersOf = (b: Bounds) => [
  { x: b.x, y: b.y },
  { x: b.x + b.w, y: b.y },
  { x: b.x, y: b.y + b.h },
  { x: b.x + b.w, y: b.y + b.h },
]
const centreOf = (b: Bounds) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
/** Rotate grip, in the layer's unrotated frame. */
const rotateGripOf = (b: Bounds, viewScale: number) => ({
  x: b.x + b.w / 2,
  y: b.y - ROTATE_OFFSET_PX / viewScale,
})

const NEXT_STYLE: Record<PaintStyle['kind'], PaintStyle['kind']> = {
  solid: 'gradient',
  gradient: 'pattern',
  pattern: 'solid',
}
const STYLE_LABEL: Record<PaintStyle['kind'], string> = {
  solid: 'Solid',
  gradient: 'Gradient',
  pattern: 'Pattern',
}

export default function WrapCanvas({
  vehicle,
  doc,
  onOpenLayers,
  viewOpen,
  onCloseView,
  designName,
  onDesignNameChange,
  onSaveAs,
  confirmNew,
  onRequestNew,
  onConfirmNew,
  savedAt,
  formatSavedAt,
}: Props) {
  const canvasSize = doc.canvasSize
  const displayRef = useRef<HTMLCanvasElement>(null)
  const templateImgRef = useRef<HTMLImageElement | null>(null)
  // Prebuilt scrim over the non-wrap area; rebuilt only when the template changes.
  const maskRef = useRef<HTMLCanvasElement | null>(null)
  const linesRef = useRef<HTMLCanvasElement | null>(null)
  const panelMaskRef = useRef<Uint8Array | null>(null)
  const panelEdgesRef = useRef<{ xs: number[]; ys: number[] }>({ xs: [], ys: [] })

  const [tool, setTool] = useState<Tool>('brush')
  const [paintStyle, setPaintStyle] = useState<PaintStyle>(DEFAULT_PAINT_STYLE)
  const [brushSize, setBrushSize] = useState(12)
  const [mirror, setMirror] = useState(false)
  const [dimNonWrap, setDimNonWrap] = useState(true)
  const [showLines, setShowLines] = useState(true)
  const [fillMode, setFillMode] = useState<FillMode>('panel')
  const [showGuides, setShowGuides] = useState(true)
  const [recentColors, setRecentColors] = useState<string[]>(() => readRecentColors())
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [templateStatus, setTemplateStatus] = useState<TemplateStatus>('loading')
  const [textValue, setTextValue] = useState('')
  const [notice, setNotice] = useState('')
  const [iconsOpen, setIconsOpen] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)

  const drawing = useRef(false)
  const panning = useRef(false)
  const panStart = useRef({ x: 0, y: 0, ox: 0, oy: 0 })
  const lastPoint = useRef<{ x: number; y: number } | null>(null)
  const pendingDraw = useRef<{
    p: { x: number; y: number }
    erase: boolean
  } | null>(null)
  const pendingFill = useRef<{ x: number; y: number } | null>(null)
  const pendingText = useRef<{ x: number; y: number } | null>(null)
  const gestureCommitted = useRef(false)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{
    dist: number
    midX: number
    midY: number
    zoom: number
    offset: { x: number; y: number }
  } | null>(null)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const offsetRef = useRef(offset)
  offsetRef.current = offset
  const dragStart = useRef<{
    x: number
    y: number
    layerId: number
    lx: number
    ly: number
  } | null>(null)
  const resizeStart = useRef<{
    layerId: number
    /** Document-space position of the anchor corner, held fixed. */
    fixed: { x: number; y: number }
    /** Which quadrant the anchor sits in, relative to the centre. */
    sign: { x: number; y: number }
    bounds: Bounds
    rotation: number
    scale0: number
    fontSize0: number
  } | null>(null)
  const rotateStart = useRef<{
    layerId: number
    centre: { x: number; y: number }
    pointerAngle: number
    rotation0: number
  } | null>(null)

  // Device pixels per document pixel. Inverted by toCanvasCoords().
  const viewScale = (DISPLAY_SIZE / canvasSize) * zoom

  const selected = doc.selected
  const selectedBounds =
    selected && selected.visible ? layerBounds(selected, canvasSize) : null

  useEffect(() => {
    setOffset((o) => {
      const next = clampOffset(o, zoom)
      return next.x === o.x && next.y === o.y ? o : next
    })
  }, [zoom])

  useEffect(() => {
    setTemplateStatus('loading')
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      templateImgRef.current = img
      maskRef.current = buildNonWrapMask(img, canvasSize)
      linesRef.current = buildTemplateLines(img, canvasSize)
      const panelMask = buildPanelMask(img, canvasSize)
      panelMaskRef.current = panelMask
      panelEdgesRef.current = panelEdgeTargets(panelMask, canvasSize)
      setTemplateStatus('ready')
    }
    img.onerror = () => {
      templateImgRef.current = null
      maskRef.current = null
      linesRef.current = null
      panelMaskRef.current = null
      panelEdgesRef.current = { xs: [], ys: [] }
      setTemplateStatus('error')
    }
    img.src = templateUrl(vehicle)
  }, [vehicle, canvasSize])

  const render = useCallback(() => {
    const display = displayRef.current
    if (!display) return
    const ctx = display.getContext('2d')!

    ctx.save()
    ctx.clearRect(0, 0, display.width, display.height)
    const s = 16
    for (let y = 0; y < display.height / s; y++) {
      for (let x = 0; x < display.width / s; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#1a1b1e' : '#141518'
        ctx.fillRect(x * s, y * s, s, s)
      }
    }

    // Below here, 1 unit == 1 document pixel - the same space the exporter
    // works in, so the preview cannot drift from the exported file.
    ctx.translate(offset.x, offset.y)
    ctx.scale(viewScale, viewScale)
    const size = canvasSize
    ctx.imageSmoothingEnabled = true

    compositeLayers(ctx, doc.layers, size)

    // Shade what the wrap does not cover, rather than washing out what it
    // does. Paint reads at full strength exactly where it will show on the car.
    if (dimNonWrap && maskRef.current) {
      ctx.drawImage(maskRef.current, 0, 0)
    }

    // Panel outlines sit above the artwork and the dim scrim. Export never
    // calls this preview path, so the lines stay out of the PNG.
    if (showLines && linesRef.current) {
      ctx.drawImage(linesRef.current, 0, 0)
    }

    if (showGuides) {
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'
      ctx.lineWidth = 1 / viewScale
      for (let i = 1; i < 4; i++) {
        ctx.beginPath()
        ctx.moveTo((size / 4) * i, 0)
        ctx.lineTo((size / 4) * i, size)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(0, (size / 4) * i)
        ctx.lineTo(size, (size / 4) * i)
        ctx.stroke()
      }
      ctx.strokeStyle = 'rgba(62,106,255,0.5)'
      ctx.strokeRect(0, 0, size, size)
    }

    // Selection chrome is preview-only: the exporter calls compositeLayers
    // directly and never sees any of this.
    if (selectedBounds && selected) {
      const b = selectedBounds
      const rot = rotationOf(selected)
      const c = centreOf(b)
      ctx.save()
      if (rot) {
        ctx.translate(c.x, c.y)
        ctx.rotate(rot)
        ctx.translate(-c.x, -c.y)
      }
      ctx.strokeStyle = 'rgba(62,106,255,0.95)'
      ctx.lineWidth = 1.5 / viewScale
      ctx.setLineDash([6 / viewScale, 4 / viewScale])
      ctx.strokeRect(b.x, b.y, b.w, b.h)
      ctx.setLineDash([])
      if (isResizable(selected)) {
        const hs = HANDLE_PX / viewScale
        ctx.fillStyle = '#3e6aff'
        for (const corner of cornersOf(b)) {
          ctx.fillRect(corner.x - hs / 2, corner.y - hs / 2, hs, hs)
        }
        const grip = rotateGripOf(b, viewScale)
        ctx.beginPath()
        ctx.moveTo(c.x, b.y)
        ctx.lineTo(grip.x, grip.y)
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(grip.x, grip.y, hs * 0.55, 0, TAU)
        ctx.fill()
      }
      ctx.restore()
    }
    ctx.restore()
  }, [
    canvasSize,
    doc.layers,
    offset,
    selected,
    selectedBounds,
    showGuides,
    showLines,
    dimNonWrap,
    templateStatus,
    viewScale,
  ])

  useEffect(() => {
    render()
  })

  useEffect(() => {
    if (doc.selected?.kind === 'text') setTextValue(doc.selected.text)
  }, [doc.selectedId])

  const toCanvasCoords = (e: React.PointerEvent) => {
    const display = displayRef.current!
    const rect = display.getBoundingClientRect()
    const scaleX = display.width / rect.width
    const scaleY = display.height / rect.height
    const px = (e.clientX - rect.left) * scaleX
    const py = (e.clientY - rect.top) * scaleY
    // Exact inverse of the transform applied in render().
    return {
      x: (px - offset.x) / viewScale,
      y: (py - offset.y) / viewScale,
    }
  }

  const drawSegment = (
    from: { x: number; y: number },
    to: { x: number; y: number },
    erase: boolean,
  ) => {
    const layer = doc.activePaintLayer
    const ctx = doc.getPaintContext()
    ctx.save()
    // Document coordinates -> this layer's own bitmap.
    ctx.translate(-layer.x, -layer.y)
    // A true erase, not white paint: it cuts through to the layer below, and
    // ultimately to the white base that every composite starts with.
    ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over'
    if (!erase) ctx.strokeStyle = paintStyleFor(paintStyle, ctx)
    ctx.lineWidth = brushSize
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(from.x, from.y)
    ctx.lineTo(to.x, to.y)
    ctx.stroke()
    // Mirror across the vertical centreline, in the same composite mode (so a
    // mirrored erase cuts out the mirrored stroke). The style is rebuilt for
    // the mirrored pass so the stroke samples the gradient/pattern at its own
    // mirrored position.
    if (mirror) {
      const mw = doc.canvasSize
      if (!erase) ctx.strokeStyle = paintStyleFor(paintStyle, ctx)
      ctx.beginPath()
      ctx.moveTo(mw - from.x, from.y)
      ctx.lineTo(mw - to.x, to.y)
      ctx.stroke()
    }
    ctx.restore()
    doc.notePaint()
  }

  /**
   * Scanline flood fill of one region. The region is decided from the
   * flattened composite - what the user actually sees - and the result is
   * stamped into the paint layer. Seeding one neighbour per contiguous run
   * keeps the stack holding spans rather than pixels.
   */
  const stampVisited = (visited: Uint8Array) => {
    const w = canvasSize
    const h = canvasSize
    // Stamp the mask into the paint layer, translated into its local space.
    // The fill style is built in this layer's space so gradients/patterns are
    // anchored to the canvas and never drift with panning or zooming.
    const layer = doc.activePaintLayer
    const ctx = doc.getPaintContext()
    const lw = layer.canvas.width
    const lh = layer.canvas.height
    const fillStyle = paintStyleFor(paintStyle, ctx)
    const ox = Math.round(layer.x)
    const oy = Math.round(layer.y)
    const stamp = document.createElement('canvas')
    stamp.width = w
    stamp.height = h
    const sctx = stamp.getContext('2d')!
    // Region mask: opaque where the fill applies.
    const mask = sctx.createImageData(w, h)
    for (let p = 0; p < w * h; p++) {
      if (!visited[p]) continue
      mask.data[p * 4 + 3] = 255
    }
    sctx.putImageData(mask, 0, 0)
    const tmp = document.createElement('canvas')
    tmp.width = w
    tmp.height = h
    const tctx = tmp.getContext('2d')!
    tctx.fillStyle = fillStyle
    tctx.fillRect(0, 0, w, h)
    tctx.globalCompositeOperation = 'destination-in'
    tctx.drawImage(stamp, 0, 0)
    // Copy only the stamped pixels into the layer.
    const target = ctx.getImageData(0, 0, lw, lh)
    const td = target.data
    const src = tctx.getImageData(0, 0, w, h).data
    for (let p = 0; p < w * h; p++) {
      if (!visited[p]) continue
      const dx = p % w
      const dy = (p - dx) / w
      const lx = dx - ox
      const ly = dy - oy
      if (lx < 0 || ly < 0 || lx >= lw || ly >= lh) continue
      const i = (ly * lw + lx) * 4
      const si = p * 4
      td[i] = src[si]
      td[i + 1] = src[si + 1]
      td[i + 2] = src[si + 2]
      td[i + 3] = 255
    }
    ctx.putImageData(target, 0, 0)
    doc.notePaint()
  }

  const fillRegion = (px: number, py: number) => {
    const w = canvasSize
    const h = canvasSize
    const x0 = Math.floor(px)
    const y0 = Math.floor(py)
    if (x0 < 0 || y0 < 0 || x0 >= w || y0 >= h) return

    if (fillMode === 'panel') {
      const mask = panelMaskRef.current
      if (!mask) {
        setNotice('Panel fill needs the vehicle template.')
        return
      }
      const panel = floodPanel(mask, w, x0, y0)
      if (!panel) {
        setNotice('Click a white panel on the template to fill that panel.')
        return
      }
      setNotice('')
      stampVisited(panel)
      return
    }

    const flat = compositeToCanvas(doc.layers, canvasSize)
    const data = flat.getContext('2d')!.getImageData(0, 0, w, h).data
    const start = (y0 * w + x0) * 4
    const sr = data[start]
    const sg = data[start + 1]
    const sb = data[start + 2]
    const sa = data[start + 3]

    // Compare the seed against the style's base colour (gradients/patterns
    // are multi-toned; their first colour is the best single stand-in).
    const fc = parseInt(paintStyle.color.slice(1), 16)
    const fr = (fc >> 16) & 255
    const fg = (fc >> 8) & 255
    const fb = fc & 255
    if (
      Math.abs(sr - fr) <= FILL_TOLERANCE &&
      Math.abs(sg - fg) <= FILL_TOLERANCE &&
      Math.abs(sb - fb) <= FILL_TOLERANCE &&
      sa === 255
    )
      return

    const visited = new Uint8Array(w * h)
    const matches = (p: number) => {
      if (visited[p]) return false
      const i = p * 4
      return (
        Math.abs(data[i] - sr) <= FILL_TOLERANCE &&
        Math.abs(data[i + 1] - sg) <= FILL_TOLERANCE &&
        Math.abs(data[i + 2] - sb) <= FILL_TOLERANCE &&
        Math.abs(data[i + 3] - sa) <= FILL_TOLERANCE
      )
    }

    const stack: number[] = [y0 * w + x0]
    while (stack.length) {
      const p = stack.pop()!
      if (!matches(p)) continue
      const cy = Math.floor(p / w)
      const rowStart = cy * w
      let left = p - rowStart
      let right = left
      while (left > 0 && matches(rowStart + left - 1)) left--
      while (right < w - 1 && matches(rowStart + right + 1)) right++
      for (let cx = left; cx <= right; cx++) visited[rowStart + cx] = 1
      for (const ny of [cy - 1, cy + 1]) {
        if (ny < 0 || ny >= h) continue
        const nRow = ny * w
        let inRun = false
        for (let cx = left; cx <= right; cx++) {
          if (matches(nRow + cx)) {
            if (!inRun) {
              stack.push(nRow + cx)
              inRun = true
            }
          } else {
            inRun = false
          }
        }
      }
    }

    stampVisited(visited)
  }

  const floodFill = (px: number, py: number) => {
    fillRegion(px, py)
    if (mirror) fillRegion(canvasSize - px, py)
  }

  const rememberPaintColor = (color: string) => {
    setRecentColors((prev) => rememberColor(color, prev))
  }

  const pickColor = (px: number, py: number) => {
    const x = Math.floor(px)
    const y = Math.floor(py)
    if (x < 0 || y < 0 || x >= canvasSize || y >= canvasSize) return
    const flat = compositeToCanvas(doc.layers, canvasSize)
    const data = flat.getContext('2d')!.getImageData(x, y, 1, 1).data
    const color = rgbToHex(data[0], data[1], data[2])
    setPaintStyle((s) => ({ ...s, color }))
    rememberPaintColor(color)
    setTool('brush')
  }

  const snapTargets = () => {
    const size = canvasSize
    const xs = [0, size / 2, size]
    const ys = [0, size / 2, size]
    if (showGuides) {
      for (let i = 1; i < 4; i++) {
        xs.push((size / 4) * i)
        ys.push((size / 4) * i)
      }
    }
    xs.push(...panelEdgesRef.current.xs)
    ys.push(...panelEdgesRef.current.ys)
    return { xs, ys, threshold: 8 / viewScale }
  }

  const canvasPoint = (clientX: number, clientY: number) => {
    const display = displayRef.current!
    const rect = display.getBoundingClientRect()
    const scaleX = display.width / rect.width
    const scaleY = display.height / rect.height
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    }
  }

  const zoomAt = (
    px: number,
    py: number,
    oldZoom: number,
    nextZoom: number,
    oldOffset: { x: number; y: number },
  ) => {
    const oldScale = (DISPLAY_SIZE / canvasSize) * oldZoom
    const newScale = (DISPLAY_SIZE / canvasSize) * nextZoom
    const dx = (px - oldOffset.x) / oldScale
    const dy = (py - oldOffset.y) / oldScale
    return {
      x: px - dx * newScale,
      y: py - dy * newScale,
    }
  }

  const endGesture = () => {
    drawing.current = false
    lastPoint.current = null
    panning.current = false
    dragStart.current = null
    resizeStart.current = null
    rotateStart.current = null
    pendingDraw.current = null
    pendingFill.current = null
    pendingText.current = null
    gestureCommitted.current = false
  }

  const beginPinch = () => {
    const pts = [...pointers.current.values()]
    if (pts.length < 2) return
    const a = pts[0]
    const b = pts[1]
    const pa = canvasPoint(a.x, a.y)
    const pb = canvasPoint(b.x, b.y)
    pinch.current = {
      dist: Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1,
      midX: (pa.x + pb.x) / 2,
      midY: (pa.y + pb.y) / 2,
      zoom: zoomRef.current,
      offset: { ...offsetRef.current },
    }
    if (gestureCommitted.current) {
      doc.undo()
    }
    endGesture()
  }

  const updatePinch = () => {
    const start = pinch.current
    if (!start) return
    const pts = [...pointers.current.values()]
    if (pts.length < 2) return
    const a = pts[0]
    const b = pts[1]
    const pa = canvasPoint(a.x, a.y)
    const pb = canvasPoint(b.x, b.y)
    const dist = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1
    const midX = (pa.x + pb.x) / 2
    const midY = (pa.y + pb.y) / 2
    const nextZoom = Math.min(6, Math.max(0.25, start.zoom * (dist / start.dist)))
    const zoomed = zoomAt(start.midX, start.midY, start.zoom, nextZoom, start.offset)
    const next = clampOffset(
      {
        x: zoomed.x + (midX - start.midX),
        y: zoomed.y + (midY - start.midY),
      },
      nextZoom,
    )
    setZoom(nextZoom)
    setOffset(next)
  }

  const onPointerDown = (e: React.PointerEvent) => {
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size >= 2) {
      beginPinch()
      return
    }
    if (pinch.current) return
    if (tool === 'pan') {
      panning.current = true
      panStart.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }
      return
    }
    const p = toCanvasCoords(e)

    if (tool === 'pick') {
      pickColor(p.x, p.y)
      return
    }

    if (tool === 'move') {
      // Handles on the current selection win over re-selecting. They are
      // compared in the layer's own frame, so they stay grabbable when rotated.
      if (selected && isResizable(selected) && selectedBounds) {
        const b = selectedBounds
        const rot = rotationOf(selected)
        const centre = centreOf(b)
        const local = toLocalPoint(p, selected, canvasSize)
        const grab = HANDLE_PX / viewScale

        const grip = rotateGripOf(b, viewScale)
        if (Math.hypot(local.x - grip.x, local.y - grip.y) <= grab) {
          rotateStart.current = {
            layerId: selected.id,
            centre,
            pointerAngle: Math.atan2(p.y - centre.y, p.x - centre.x),
            rotation0: rot,
          }
          return
        }

        const corners = cornersOf(b)
        const index = corners.findIndex(
          (c) =>
            Math.abs(local.x - c.x) <= grab && Math.abs(local.y - c.y) <= grab,
        )
        if (index >= 0) {
          const anchor = corners[3 - index]
          resizeStart.current = {
            layerId: selected.id,
            // Held fixed in document space, so the anchor corner does not
            // drift even when the layer is rotated.
            fixed: rotatePoint(anchor, centre, rot),
            sign: {
              x: Math.sign(anchor.x - centre.x) || -1,
              y: Math.sign(anchor.y - centre.y) || -1,
            },
            bounds: b,
            rotation: rot,
            scale0: selected.kind === 'image' ? selected.scale : 1,
            fontSize0: selected.kind === 'text' ? selected.fontSize : 1,
          }
          return
        }
      }
      const hit = hitTest(doc.layers, p, canvasSize)
      if (!hit) {
        doc.select(null)
        return
      }
      if (hit.id !== doc.selectedId) doc.select(hit.id)
      dragStart.current = {
        x: p.x,
        y: p.y,
        layerId: hit.id,
        lx: hit.x,
        ly: hit.y,
      }
      return
    }

    if (tool === 'brush' || tool === 'eraser') {
      pendingDraw.current = { p, erase: tool === 'eraser' }
    } else if (tool === 'fill') {
      const hit = hitTest(doc.layers, p, canvasSize)
      if (hit && hit.kind !== 'paint') {
        setNotice(
          'Fill paints the Paint layer. Hide or move the image or text above it, then fill again.',
        )
        return
      }
      if (fillMode === 'panel') {
        const mask = panelMaskRef.current
        if (!mask) {
          setNotice('Panel fill needs the vehicle template.')
          return
        }
        if (!floodPanel(mask, canvasSize, p.x, p.y)) {
          setNotice('Click a white panel on the template to fill that panel.')
          return
        }
        setNotice('')
      }
      pendingFill.current = p
    } else if (tool === 'text') {
      const value = textValue.trim()
      if (!value) {
        setNotice('Type the text in the toolbar first, then click the canvas.')
        return
      }
      setNotice('')
      pendingText.current = p
    }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) {
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    }
    if (pointers.current.size >= 2) {
      if (!pinch.current) beginPinch()
      updatePinch()
      return
    }
    if (panning.current) {
      const display = displayRef.current!
      const rect = display.getBoundingClientRect()
      const scale = display.width / rect.width
      setOffset(
        clampOffset(
          {
            x: panStart.current.ox + (e.clientX - panStart.current.x) * scale,
            y: panStart.current.oy + (e.clientY - panStart.current.y) * scale,
          },
          zoom,
        ),
      )
      return
    }

    if (rotateStart.current) {
      if (!gestureCommitted.current) {
        doc.snapshot()
        gestureCommitted.current = true
      }
      const r = rotateStart.current
      const p = toCanvasCoords(e)
      const angle = Math.atan2(p.y - r.centre.y, p.x - r.centre.x)
      doc.updateLayer(r.layerId, {
        rotation: r.rotation0 + (angle - r.pointerAngle),
      })
      return
    }

    if (resizeStart.current) {
      if (!gestureCommitted.current) {
        doc.snapshot()
        gestureCommitted.current = true
      }
      // Uniform scale about the opposite corner. The pointer offset is taken
      // back into the layer's frame so this behaves the same at any rotation.
      const r = resizeStart.current
      let p = toCanvasCoords(e)
      if (Math.abs(r.rotation) < 0.01) {
        const targets = snapTargets()
        p = {
          x: snapValue(p.x, targets.xs, targets.threshold),
          y: snapValue(p.y, targets.ys, targets.threshold),
        }
      }
      const v = rotateVector(
        { x: p.x - r.fixed.x, y: p.y - r.fixed.y },
        -r.rotation,
      )
      const minFactor = 8 / Math.max(r.bounds.w, r.bounds.h)
      const f = Math.max(
        minFactor,
        Math.min(20, Math.max(Math.abs(v.x) / r.bounds.w, Math.abs(v.y) / r.bounds.h)),
      )
      const w = r.bounds.w * f
      const h = r.bounds.h * f
      // Place the new centre so the anchor corner lands back on `fixed`.
      const offsetFromCentre = rotateVector(
        { x: (r.sign.x * w) / 2, y: (r.sign.y * h) / 2 },
        r.rotation,
      )
      const centre = {
        x: r.fixed.x - offsetFromCentre.x,
        y: r.fixed.y - offsetFromCentre.y,
      }
      const layer = doc.layers.find((l) => l.id === r.layerId)
      if (!layer) return
      doc.updateLayer(r.layerId, {
        x: centre.x - w / 2,
        y: centre.y - h / 2,
        ...(layer.kind === 'image'
          ? { scale: r.scale0 * f }
          : { fontSize: r.fontSize0 * f }),
      })
      return
    }

    if (dragStart.current) {
      if (!gestureCommitted.current) {
        doc.snapshot()
        gestureCommitted.current = true
      }
      const d = dragStart.current
      const p = toCanvasCoords(e)
      const layer = doc.layers.find((l) => l.id === d.layerId)
      if (!layer) return
      const nx = d.lx + (p.x - d.x)
      const ny = d.ly + (p.y - d.y)
      const bounds = layerBounds({ ...layer, x: nx, y: ny }, canvasSize)
      const targets = snapTargets()
      const snapped = snapBox(
        bounds.x,
        bounds.y,
        bounds.w,
        bounds.h,
        targets.xs,
        targets.ys,
        targets.threshold,
      )
      doc.updateLayer(d.layerId, {
        x: nx + (snapped.x - bounds.x),
        y: ny + (snapped.y - bounds.y),
      })
      return
    }

    if (pendingDraw.current && !drawing.current) {
      doc.snapshot()
      gestureCommitted.current = true
      drawing.current = true
      lastPoint.current = pendingDraw.current.p
      drawSegment(
        pendingDraw.current.p,
        { x: pendingDraw.current.p.x + 0.01, y: pendingDraw.current.p.y },
        pendingDraw.current.erase,
      )
      pendingDraw.current = null
    }

    if (!drawing.current || !lastPoint.current) return
    const p = toCanvasCoords(e)
    drawSegment(lastPoint.current, p, tool === 'eraser')
    lastPoint.current = p
    render()
  }

  const finishTapActions = () => {
    if (pendingDraw.current) {
      const pending = pendingDraw.current
      pendingDraw.current = null
      doc.snapshot()
      drawSegment(
        pending.p,
        { x: pending.p.x + 0.01, y: pending.p.y },
        pending.erase,
      )
      render()
    }
    if (pendingFill.current) {
      const p = pendingFill.current
      pendingFill.current = null
      doc.snapshot()
      floodFill(p.x, p.y)
      render()
    }
    if (pendingText.current) {
      const p = pendingText.current
      pendingText.current = null
      const value = textValue.trim()
      if (value) {
        doc.addTextLayer(value, p.x, p.y, paintStyle.color, brushSize * 3)
      }
    }
  }

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
    if (pointers.current.size === 0) {
      finishTapActions()
      endGesture()
    }
  }

  const addImage = (file: File) => {
    const img = new Image()
    img.onload = () => {
      // The object URL is intentionally not revoked: the layer keeps this
      // element and the browser may need to re-decode it on later draws.
      doc.addImageLayer(img, file.name)
    }
    img.onerror = () => {
      URL.revokeObjectURL(img.src)
      setNotice('That file could not be read as an image.')
    }
    img.src = URL.createObjectURL(file)
  }

  const importTemplate = () => {
    const img = templateImgRef.current
    if (!img) return
    // Contain, not cover: the Cybertruck template is 1024x768 and covering
    // would crop it.
    doc.addImageLayer(img, 'Template', 'contain')
  }

  const cyclePaintStyle = () =>
    setPaintStyle((s) => {
      const kind = NEXT_STYLE[s.kind]
      if (kind === 'gradient')
        return { ...s, kind, color2: s.color2 || '#111827' }
      if (kind === 'pattern') return { ...s, kind }
      return { ...s, kind }
    })

  const swatchUrl = useMemo(() => swatchDataUrl(paintStyle), [paintStyle])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      if (typing) return
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) doc.redo()
        else doc.undo()
        return
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        doc.redo()
        return
      }
      if (mod || e.altKey) return
      const key = e.key.toLowerCase()
      const next: Record<string, Tool> = {
        b: 'brush',
        e: 'eraser',
        g: 'fill',
        i: 'pick',
        t: 'text',
        v: 'move',
        h: 'pan',
      }
      const toolKey = next[key]
      if (!toolKey) return
      e.preventDefault()
      setTool(toolKey)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [doc])

  // Size as a share of the wrap, which reads the same for images and text.
  const sizePct = selectedBounds ? (selectedBounds.w / canvasSize) * 100 : 100
  const rotationDeg = selected
    ? Math.round((((rotationOf(selected) % TAU) + TAU) % TAU) * (180 / Math.PI)) %
      360
    : 0
  const applySizePct = (pct: number) => {
    if (!selected || !isResizable(selected) || !selectedBounds) return
    const f = ((pct / 100) * canvasSize) / selectedBounds.w
    if (!isFinite(f) || f <= 0) return
    doc.updateLayer(
      selected.id,
      selected.kind === 'image'
        ? { scale: selected.scale * f }
        : { fontSize: selected.fontSize * f },
    )
  }

  const tools: [Tool, string, string, IconName][] = [
    ['brush', 'Brush', 'Paint on the Paint layer', 'brush'],
    ['eraser', 'Eraser', 'Erase on the Paint layer', 'eraser'],
    ['fill', 'Fill', 'Fill a template panel, or a matching colour region', 'fill'],
    ['pick', 'Pick', 'Sample a colour from the canvas', 'dropper'],
    ['text', 'Text', 'Place text, or edit the selected text layer', 'text'],
    ['move', 'Move', 'Select, drag and resize a layer', 'move'],
  ]

  const showPaintOpts =
    tool === 'brush' || tool === 'eraser' || tool === 'fill' || tool === 'pick'
  const editingText =
    selected?.kind === 'text' && (tool === 'text' || tool === 'move')

  return (
    <div className="editor">
      {notice && (
        <div className="notice">
          {notice}
          <button className="link" onClick={() => setNotice('')}>
            dismiss
          </button>
        </div>
      )}
      <div className="canvas-wrap">
        <canvas
          ref={displayRef}
          width={DISPLAY_SIZE}
          height={DISPLAY_SIZE}
          className={'wrap-canvas tool-' + tool}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={(e) => {
            pointers.current.delete(e.pointerId)
            if (pointers.current.size < 2) pinch.current = null
            if (pointers.current.size === 0) {
              if (gestureCommitted.current) doc.undo()
              endGesture()
            }
          }}
        />
        {templateStatus === 'loading' && (
          <div className="canvas-loading">Loading template...</div>
        )}
        {templateStatus === 'error' && (
          <div className="canvas-loading canvas-error">
            Template could not be loaded from raw.githubusercontent.com. You can
            still design and export a wrap, but the overlay and Import template
            are unavailable.
          </div>
        )}
        <div
          id="icon-drawer"
          className="icon-drawer-anchor"
          aria-hidden={!iconsOpen}
        >
          <IconPicker
            doc={doc}
            open={iconsOpen}
            onClose={() => setIconsOpen(false)}
          />
        </div>
      </div>
      {viewOpen && (
        <button
          type="button"
          className="view-menu-backdrop"
          aria-label="Close view options"
          onClick={onCloseView}
        />
      )}
      {viewOpen && (
        <div className="view-menu" role="dialog" aria-label="View options">
          <h3>View</h3>
          <label
            className="check"
            title="Shade the parts of the square that the wrap does not cover"
          >
            <input
              type="checkbox"
              checked={dimNonWrap && templateStatus === 'ready'}
              disabled={templateStatus !== 'ready'}
              onChange={(e) => setDimNonWrap(e.target.checked)}
            />
            Dim non-wrap areas
          </label>
          <label
            className="check"
            title="Draw the official panel outlines over the artwork"
          >
            <input
              type="checkbox"
              checked={showLines && templateStatus === 'ready'}
              disabled={templateStatus !== 'ready'}
              onChange={(e) => setShowLines(e.target.checked)}
            />
            Template lines
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={showGuides}
              onChange={(e) => setShowGuides(e.target.checked)}
            />
            Guides
          </label>
          <label
            className="check"
            title="Mirror brush and fill across the vertical centreline"
          >
            <input
              type="checkbox"
              checked={mirror}
              onChange={(e) => setMirror(e.target.checked)}
            />
            <Icon name="mirror" />
            Mirror
          </label>
          <button
            type="button"
            className={'tool' + (tool === 'pan' ? ' active' : '')}
            title="Drag the view"
            onClick={() => {
              setTool('pan')
              onCloseView()
            }}
          >
            <Icon name="pan" />
            Pan
          </button>
          <button
            type="button"
            className={'tool' + (iconsOpen ? ' active' : '')}
            title="Toggle the stickers drawer"
            aria-expanded={iconsOpen}
            aria-controls="icon-drawer"
            onClick={() => setIconsOpen((o) => !o)}
          >
            <Icon name="smiley" />
            Stickers / icons
          </button>
          <label className="tool file-tool">
            <Icon name="image" />
            Add image
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) addImage(f)
                e.target.value = ''
                onCloseView()
              }}
            />
          </label>
          <button
            type="button"
            className="tool"
            onClick={() => {
              importTemplate()
              onCloseView()
            }}
            disabled={templateStatus !== 'ready'}
          >
            <Icon name="template" />
            Import template
          </button>
          <a
            className="template-link"
            href={templateUrl(vehicle)}
            download
            target="_blank"
            rel="noreferrer"
          >
            <Icon name="download" />
            Download original template
          </a>
          <div className="zoom-row">
            <button
              type="button"
              className="tool icon-only"
              title="Zoom in"
              onClick={() => setZoom((z) => Math.min(6, z * 1.25))}
            >
              <Icon name="zoomIn" />
            </button>
            <button
              type="button"
              className="tool icon-only"
              title="Zoom out"
              onClick={() => setZoom((z) => Math.max(0.25, z / 1.25))}
            >
              <Icon name="zoomOut" />
            </button>
            <button
              type="button"
              className="tool"
              title="Reset zoom"
              onClick={() => {
                setZoom(1)
                setOffset({ x: 0, y: 0 })
              }}
            >
              {Math.round(zoom * 100)}%
            </button>
          </div>
          <div className="row">
            <input
              className="text-input design-name"
              type="text"
              value={designName}
              onChange={(e) => onDesignNameChange(e.target.value)}
              maxLength={30}
              placeholder="Design name"
              aria-label="Design name"
            />
            <button
              type="button"
              className="tool"
              title="Save under the chosen name"
              onClick={onSaveAs}
              disabled={!designName.trim()}
            >
              <Icon name="save" />
              Save
            </button>
          </div>
          {savedAt && (
            <span className="autosaved" title="Last autosave">
              Autosaved {formatSavedAt(savedAt)}
            </span>
          )}
          {confirmNew ? (
            <button
              type="button"
              className="tool danger"
              title="Start a blank design"
              onClick={onConfirmNew}
            >
              Confirm new design?
            </button>
          ) : (
            <button
              type="button"
              className="tool"
              title="Clear the canvas and start fresh"
              onClick={onRequestNew}
            >
              <Icon name="new" />
              New
            </button>
          )}
          <button
            type="button"
            className="tool danger"
            onClick={() => {
              if (!confirmClear) {
                setConfirmClear(true)
                return
              }
              setConfirmClear(false)
              doc.clearAll()
              onCloseView()
            }}
          >
            <Icon name="trash" />
            {confirmClear ? 'Confirm clear?' : 'Clear'}
          </button>
        </div>
      )}
      <div className="editor-dock">
        <div className="editor-opts">
          {showPaintOpts && (
            <>
              <input
                type="color"
                value={paintStyle.color}
                onChange={(e) => {
                  const color = e.target.value
                  setPaintStyle((s) => ({ ...s, color }))
                  rememberPaintColor(color)
                }}
                title="Color"
                aria-label="Color"
              />
              {recentColors.length > 0 && (
                <div className="recent-colors" aria-label="Recent colors">
                  {recentColors.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className={
                        'recent-swatch' +
                        (paintStyle.color.toLowerCase() === color ? ' active' : '')
                      }
                      style={{ background: color }}
                      title={color}
                      aria-label={'Use ' + color}
                      onClick={() => {
                        setPaintStyle((s) => ({ ...s, color }))
                        rememberPaintColor(color)
                      }}
                    />
                  ))}
                </div>
              )}
              {tool === 'fill' && (
                <>
                  <button
                    type="button"
                    className={'tool' + (fillMode === 'panel' ? ' active' : '')}
                    title="Fill only the template panel you click"
                    onClick={() => setFillMode('panel')}
                  >
                    Panel
                  </button>
                  <button
                    type="button"
                    className={'tool' + (fillMode === 'region' ? ' active' : '')}
                    title="Fill the matching colour region you can see"
                    onClick={() => setFillMode('region')}
                  >
                    Region
                  </button>
                </>
              )}
              {paintStyle.kind === 'gradient' && (
                <input
                  type="color"
                  value={paintStyle.color2}
                  onChange={(e) =>
                    setPaintStyle((s) => ({ ...s, color2: e.target.value }))
                  }
                  title="Gradient end color"
                />
              )}
              {paintStyle.kind === 'pattern' && (
                <select
                  className="style-select"
                  value={paintStyle.pattern}
                  onChange={(e) =>
                    setPaintStyle((s) => ({
                      ...s,
                      pattern: e.target.value as PaintStyle['pattern'],
                    }))
                  }
                  title="Pattern"
                >
                  {PATTERN_OPTIONS.map((o) => (
                    <option key={o.kind} value={o.kind}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}
              {paintStyle.kind === 'gradient' && (
                <label className="slider-label" title="Gradient angle">
                  Angle
                  <input
                    className="num-input"
                    type="number"
                    min={0}
                    max={359}
                    value={paintStyle.angle}
                    onChange={(e) =>
                      setPaintStyle((s) => ({
                        ...s,
                        angle: Math.max(0, Math.min(359, +e.target.value || 0)),
                      }))
                    }
                  />
                </label>
              )}
              <button
                className={
                  'tool style-btn' +
                  (paintStyle.kind !== 'solid' ? ' active' : '')
                }
                onClick={cyclePaintStyle}
                title={
                  'Paint style: ' +
                  STYLE_LABEL[paintStyle.kind] +
                  ' (click to change)'
                }
              >
                <img className="style-swatch" src={swatchUrl} alt="" />
                {STYLE_LABEL[paintStyle.kind]}
              </button>
              {tool !== 'fill' && (
                <label className="slider-label">
                  Size
                  <input
                    type="range"
                    min={2}
                    max={60}
                    value={brushSize}
                    onChange={(e) => setBrushSize(+e.target.value)}
                  />
                  <span className="slider-value">{brushSize}</span>
                </label>
              )}
            </>
          )}
          {tool === 'text' && !editingText && (
            <input
              className="text-input"
              type="text"
              value={textValue}
              onChange={(e) => setTextValue(e.target.value)}
              placeholder="Type text, then click the canvas"
              aria-label="Text to place"
            />
          )}
          {editingText && selected?.kind === 'text' && (
            <>
              <input
                className="text-input"
                type="text"
                value={selected.text}
                aria-label="Edit text"
                onFocus={() => doc.snapshot()}
                onChange={(e) => {
                  const text = e.target.value
                  doc.updateLayer(selected.id, {
                    text,
                    name: text.length > 18 ? text.slice(0, 18) + '...' : text || 'Text',
                  })
                }}
              />
              <input
                type="color"
                value={selected.color}
                title="Text color"
                aria-label="Text color"
                onPointerDown={() => doc.snapshot()}
                onChange={(e) =>
                  doc.updateLayer(selected.id, { color: e.target.value })
                }
              />
              <label className="slider-label">
                Size
                <input
                  type="range"
                  min={12}
                  max={160}
                  value={Math.round(selected.fontSize)}
                  onPointerDown={() => doc.snapshot()}
                  onChange={(e) =>
                    doc.updateLayer(selected.id, { fontSize: +e.target.value })
                  }
                />
                <span className="slider-value">{Math.round(selected.fontSize)}</span>
              </label>
            </>
          )}
          {tool === 'move' && isResizable(selected) && (
            <>
              <label className="slider-label">
                Scale
                <input
                  type="range"
                  min={5}
                  max={400}
                  step={1}
                  value={Math.round(sizePct)}
                  onPointerDown={() => doc.snapshot()}
                  onChange={(e) => applySizePct(+e.target.value)}
                />
                <span className="slider-value">{Math.round(sizePct)}%</span>
              </label>
              <label className="slider-label">
                Rotate
                <input
                  type="range"
                  min={0}
                  max={359}
                  step={1}
                  value={rotationDeg}
                  onPointerDown={() => doc.snapshot()}
                  onChange={(e) =>
                    selected &&
                    doc.updateLayer(selected.id, {
                      rotation: (+e.target.value * Math.PI) / 180,
                    })
                  }
                />
                <span className="slider-value">{rotationDeg}&deg;</span>
              </label>
            </>
          )}
          {tool === 'pan' && (
            <span className="hint">Drag to pan the view</span>
          )}
          {tool === 'move' && !isResizable(selected) && (
            <span className="hint">Select a layer to move, scale or rotate</span>
          )}
        </div>
        <div className="editor-tools">
          {tools.map(([t, label, title, icon]) => (
            <button
              key={t}
              className={'tool' + (tool === t ? ' active' : '')}
              title={title}
              onClick={() => setTool(t)}
            >
              <Icon name={icon} />
              {label}
            </button>
          ))}
          <button
            className="tool"
            title="Open layers"
            onClick={onOpenLayers}
          >
            <Icon name="menu" />
            Layers
          </button>
        </div>
      </div>
    </div>
  )
}
