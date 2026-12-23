// Design persistence in IndexedDB. Paint is stored as a full-size PNG blob and
// imported photos as image blobs, so a reload restores the same pixels the
// editor was showing. Legacy localStorage designs are copied in once; the old
// keys stay until that copy succeeds.

import { compositeToCanvas, Layer, opacityOf } from './layers'

export interface SavedPaintLayer {
  kind: 'paint'
  name: string
  visible: boolean
  opacity?: number
  x: number
  y: number
  png: Blob
}

export interface SavedImageLayer {
  kind: 'image'
  name: string
  visible: boolean
  opacity?: number
  x: number
  y: number
  scale: number
  rotation: number
  /** Photo bytes. Absent when the layer is a remote template URL. */
  blob?: Blob
  /** HTTPS template URL. Photos are never stored as blob: URLs. */
  url?: string
}

export interface SavedTextLayer {
  kind: 'text'
  name: string
  visible: boolean
  opacity?: number
  x: number
  y: number
  text: string
  color: string
  fontSize: number
  rotation: number
}

export type SavedLayer = SavedPaintLayer | SavedImageLayer | SavedTextLayer

export interface SavedDesign {
  name: string
  vehicleId: string
  vehicleName: string
  savedAt: number
  layers: SavedLayer[]
  /** Small PNG of the saved composite. Older designs may not have one. */
  thumbnail?: Blob
}

export interface DesignMeta {
  name: string
  vehicleId: string
  vehicleName: string
  savedAt: number
  thumbnail?: Blob
}

const DB_NAME = 'wrap-studio'
const DB_VERSION = 1
const STORE = 'designs'
const MAX_DESIGNS = 24
const MIGRATED_KEY = 'wrap-studio:idb-migrated'
const LEGACY_KEY_RE = /^wrap-studio:design:.+:[A-Za-z0-9_\- ]+$/

export const sanitizeDesignName = (name: string) =>
  name.replace(/[^A-Za-z0-9_\- ]/g, '_').slice(0, 30).trim() || 'design'

export const designKey = (vehicleId: string, name: string) =>
  `${vehicleId}::${sanitizeDesignName(name)}`

function isQuotaError(e: unknown): boolean {
  return (
    e instanceof DOMException &&
    (e.name === 'QuotaExceededError' ||
      e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      e.code === 22 ||
      e.code === 1014)
  )
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'))
  })
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'))
  })
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
  })
}

interface DesignRecord extends SavedDesign {
  id: string
}

async function readAll(): Promise<DesignRecord[]> {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE, 'readonly')
    const rows = await idbReq(tx.objectStore(STORE).getAll())
    await txDone(tx)
    return (rows as DesignRecord[]).filter(
      (d) =>
        d &&
        typeof d.name === 'string' &&
        typeof d.vehicleId === 'string' &&
        typeof d.savedAt === 'number' &&
        Array.isArray(d.layers),
    )
  } finally {
    db.close()
  }
}

async function putRecord(record: DesignRecord): Promise<void> {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(record)
    await txDone(tx)
  } finally {
    db.close()
  }
}

async function deleteRecord(id: string): Promise<void> {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(id)
    await txDone(tx)
  } finally {
    db.close()
  }
}

const THUMB_SIZE = 160

async function makeThumbnail(layers: Layer[], canvasSize = 1024): Promise<Blob> {
  const full = compositeToCanvas(layers, canvasSize)
  const thumb = document.createElement('canvas')
  thumb.width = THUMB_SIZE
  thumb.height = THUMB_SIZE
  thumb.getContext('2d')!.drawImage(full, 0, 0, THUMB_SIZE, THUMB_SIZE)
  return canvasToBlob(thumb)
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('png encode failed'))),
      'image/png',
    )
  })
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    if (/^https?:/i.test(url)) img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image load failed'))
    img.src = url
  })
}

async function blobFromUrl(url: string): Promise<Blob | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    return await res.blob()
  } catch {
    return null
  }
}

async function imageToBlob(img: HTMLImageElement): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth || img.width
  canvas.height = img.naturalHeight || img.height
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  return canvasToBlob(canvas)
}

async function serializeLayers(layers: Layer[]): Promise<SavedLayer[]> {
  const out: SavedLayer[] = []
  for (const layer of layers) {
    if (layer.kind === 'paint') {
      out.push({
        kind: 'paint',
        name: layer.name,
        visible: layer.visible,
        opacity: opacityOf(layer),
        x: layer.x,
        y: layer.y,
        png: await canvasToBlob(layer.canvas),
      })
      continue
    }
    if (layer.kind === 'image') {
      const src = layer.source.src
      const remote = /^https?:/i.test(src)
      let blob: Blob | undefined
      if (!remote) {
        blob = (await blobFromUrl(src)) ?? (await imageToBlob(layer.source))
      }
      out.push({
        kind: 'image',
        name: layer.name,
        visible: layer.visible,
        opacity: opacityOf(layer),
        x: layer.x,
        y: layer.y,
        scale: layer.scale,
        rotation: layer.rotation,
        ...(blob ? { blob } : { url: src }),
      })
      continue
    }
    out.push({
      kind: 'text',
      name: layer.name,
      visible: layer.visible,
      opacity: opacityOf(layer),
      x: layer.x,
      y: layer.y,
      text: layer.text,
      color: layer.color,
      fontSize: layer.fontSize,
      rotation: layer.rotation,
    })
  }
  return out
}

interface LegacyLayer {
  name?: string
  visible?: boolean
  x?: number
  y?: number
  png?: string
  url?: string
  scale?: number
  rotation?: number
  text?: string
  color?: string
  fontSize?: number
}

async function legacyLayer(sl: LegacyLayer): Promise<SavedLayer | null> {
  const name = typeof sl.name === 'string' ? sl.name : 'Layer'
  const visible = sl.visible !== false
  const x = typeof sl.x === 'number' ? sl.x : 0
  const y = typeof sl.y === 'number' ? sl.y : 0
  if (typeof sl.png === 'string') {
    const blob = sl.png ? await blobFromUrl(sl.png) : null
    if (!blob) return null
    return { kind: 'paint', name, visible, x, y, png: blob }
  }
  if (typeof sl.url === 'string') {
    const remote = /^https?:/i.test(sl.url)
    if (remote) {
      return {
        kind: 'image',
        name,
        visible,
        x,
        y,
        scale: typeof sl.scale === 'number' ? sl.scale : 1,
        rotation: typeof sl.rotation === 'number' ? sl.rotation : 0,
        url: sl.url,
      }
    }
    const blob = await blobFromUrl(sl.url)
    if (!blob) return null
    return {
      kind: 'image',
      name,
      visible,
      x,
      y,
      scale: typeof sl.scale === 'number' ? sl.scale : 1,
      rotation: typeof sl.rotation === 'number' ? sl.rotation : 0,
      blob,
    }
  }
  if (typeof sl.text === 'string') {
    return {
      kind: 'text',
      name,
      visible,
      x,
      y,
      text: sl.text,
      color: typeof sl.color === 'string' ? sl.color : '#111111',
      fontSize: typeof sl.fontSize === 'number' ? sl.fontSize : 48,
      rotation: typeof sl.rotation === 'number' ? sl.rotation : 0,
    }
  }
  return null
}

async function migrateLegacy(): Promise<void> {
  try {
    if (localStorage.getItem(MIGRATED_KEY) === '1') return
  } catch {
    return
  }
  const keys: string[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key && LEGACY_KEY_RE.test(key)) keys.push(key)
    }
  } catch {
    return
  }
  let copied = true
  for (const key of keys) {
    try {
      const raw = JSON.parse(localStorage.getItem(key) ?? 'null')
      if (!raw || typeof raw.name !== 'string' || !Array.isArray(raw.layers)) continue
      const idx = key.lastIndexOf(':')
      const vehicleId = key.slice('wrap-studio:design:'.length, idx)
      const layers: SavedLayer[] = []
      for (const sl of raw.layers as LegacyLayer[]) {
        const converted = await legacyLayer(sl)
        if (converted) layers.push(converted)
      }
      const record: DesignRecord = {
        id: designKey(vehicleId, raw.name),
        name: raw.name,
        vehicleId,
        vehicleName: typeof raw.vehicleName === 'string' ? raw.vehicleName : '',
        savedAt: typeof raw.savedAt === 'number' ? raw.savedAt : Date.now(),
        layers,
      }
      await putRecord(record)
    } catch {
      copied = false
    }
  }
  if (!copied) return
  try {
    localStorage.setItem(MIGRATED_KEY, '1')
  } catch {
    // Migration can run again next time; legacy keys are still present.
  }
}

let migratePromise: Promise<void> | null = null
function ensureMigrated(): Promise<void> {
  if (!migratePromise) migratePromise = migrateLegacy().catch(() => undefined)
  return migratePromise
}

async function enforceCap(keepId: string): Promise<void> {
  const rows = await readAll()
  if (rows.length <= MAX_DESIGNS) return
  const ordered = rows
    .filter((r) => r.id !== keepId)
    .sort((a, b) => a.savedAt - b.savedAt)
  let extra = rows.length - MAX_DESIGNS
  for (const row of ordered) {
    if (extra <= 0) break
    await deleteRecord(row.id)
    extra--
  }
}

export async function listDesigns(): Promise<DesignMeta[]> {
  try {
    await ensureMigrated()
    const rows = await readAll()
    return rows
      .map((d) => ({
        name: d.name,
        vehicleId: d.vehicleId,
        vehicleName: d.vehicleName || '',
        savedAt: d.savedAt,
        ...(d.thumbnail ? { thumbnail: d.thumbnail } : {}),
      }))
      .sort((a, b) => b.savedAt - a.savedAt)
  } catch {
    return []
  }
}

export async function getDesign(
  vehicleId: string,
  name: string,
): Promise<SavedDesign | null> {
  try {
    await ensureMigrated()
    const db = await openDb()
    try {
      const tx = db.transaction(STORE, 'readonly')
      const row = (await idbReq(
        tx.objectStore(STORE).get(designKey(vehicleId, name)),
      )) as DesignRecord | undefined
      await txDone(tx)
      if (!row) return null
      return {
        name: row.name,
        vehicleId: row.vehicleId,
        vehicleName: row.vehicleName,
        savedAt: row.savedAt,
        layers: row.layers,
        ...(row.thumbnail ? { thumbnail: row.thumbnail } : {}),
      }
    } finally {
      db.close()
    }
  } catch {
    return null
  }
}

export async function saveDesign(
  vehicleId: string,
  vehicleName: string,
  name: string,
  layers: Layer[],
  onQuota?: () => void,
): Promise<boolean> {
  try {
    await ensureMigrated()
    const record: DesignRecord = {
      id: designKey(vehicleId, name),
      name,
      vehicleId,
      vehicleName,
      savedAt: Date.now(),
      layers: await serializeLayers(layers),
      thumbnail: await makeThumbnail(layers),
    }
    try {
      await putRecord(record)
    } catch (e) {
      if (!isQuotaError(e)) {
        onQuota?.()
        return false
      }
      onQuota?.()
      await enforceCap(record.id)
      // Drop one extra oldest design, then retry once.
      const rows = (await readAll())
        .filter((r) => r.id !== record.id)
        .sort((a, b) => a.savedAt - b.savedAt)
      if (rows[0]) await deleteRecord(rows[0].id)
      await putRecord(record)
    }
    await enforceCap(record.id)
    return true
  } catch (e) {
    if (isQuotaError(e)) onQuota?.()
    else onQuota?.()
    return false
  }
}

export async function deleteDesign(vehicleId: string, name: string): Promise<void> {
  try {
    await ensureMigrated()
    await deleteRecord(designKey(vehicleId, name))
  } catch {
    // ignore
  }
  // Drop the matching legacy copy so a later migration cannot revive it.
  try {
    localStorage.removeItem(
      `wrap-studio:design:${vehicleId}:${sanitizeDesignName(name)}`,
    )
  } catch {
    // ignore
  }
}

const CANVAS_SIZE = 1024

export interface MaterializedDesign {
  layers: Layer[]
  objectUrls: string[]
}

/**
 * Decode a stored design into live layers. Object URLs created here must be
 * revoked by the caller when the design is replaced.
 */
export async function materializeDesign(
  design: SavedDesign,
  canvasSize = CANVAS_SIZE,
): Promise<MaterializedDesign> {
  const layers: Layer[] = []
  const objectUrls: string[] = []
  let nextId = 1
  for (const sl of design.layers) {
    if (sl.kind === 'paint') {
      const id = nextId++
      const canvas = document.createElement('canvas')
      canvas.width = canvasSize
      canvas.height = canvasSize
      const url = URL.createObjectURL(sl.png)
      objectUrls.push(url)
      try {
        const img = await loadImage(url)
        const ctx = canvas.getContext('2d')!
        ctx.imageSmoothingEnabled = img.width !== canvasSize || img.height !== canvasSize
        // Snapshot of the paint bitmap, not document space.
        ctx.drawImage(img, 0, 0, canvasSize, canvasSize)
      } catch {
        // Empty paint layer rather than aborting the whole restore.
      }
      layers.push({
        kind: 'paint',
        id,
        name: sl.name,
        visible: sl.visible,
        opacity: opacityOf(sl),
        x: sl.x,
        y: sl.y,
        canvas,
      })
      continue
    }
    if (sl.kind === 'image') {
      const id = nextId++
      let url = sl.url ?? ''
      if (sl.blob) {
        url = URL.createObjectURL(sl.blob)
        objectUrls.push(url)
      }
      if (!url) continue
      try {
        const source = await loadImage(url)
        layers.push({
          kind: 'image',
          id,
          name: sl.name,
          visible: sl.visible,
          opacity: opacityOf(sl),
          x: sl.x,
          y: sl.y,
          scale: sl.scale,
          rotation: sl.rotation,
          source,
          naturalW: source.naturalWidth || source.width,
          naturalH: source.naturalHeight || source.height,
        })
      } catch {
        // Unreadable image layers are dropped.
      }
      continue
    }
    const id = nextId++
    layers.push({
      kind: 'text',
      id,
      name: sl.name,
      visible: sl.visible,
      opacity: opacityOf(sl),
      x: sl.x,
      y: sl.y,
      text: sl.text,
      color: sl.color,
      fontSize: sl.fontSize,
      rotation: sl.rotation,
    })
  }
  return { layers, objectUrls }
}
