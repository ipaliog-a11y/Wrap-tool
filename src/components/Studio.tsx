import { useCallback, useEffect, useRef, useState } from 'react'
import { Vehicle, VEHICLES, templateUrl } from '../data/vehicles'
import { useWrapDocument } from '../lib/useWrapDocument'
import {
  deleteDesign,
  DesignMeta,
  getDesign,
  listDesigns,
  materializeDesign,
  saveDesign,
} from '../lib/designStore'
import WrapCanvas from './WrapCanvas'
import LayersPanel from './LayersPanel'
import ExportPanel from './ExportPanel'
import { Icon } from './icons'

const CANVAS_SIZE = 1024
const AUTOSAVE_DEBOUNCE_MS = 1000
const QUOTA_NOTICE_MS = 8000

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return ''
  }
}

interface StudioProps {
  vehicle: Vehicle
  /** When set, open this saved design instead of the latest one for the vehicle. */
  openDesignName?: string | null
  onSwitchVehicle: (vehicle: Vehicle, designName: string) => void
}

export default function Studio({
  vehicle,
  openDesignName,
  onSwitchVehicle,
}: StudioProps) {
  const doc = useWrapDocument(CANVAS_SIZE)

  const [designName, setDesignName] = useState('')
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [designs, setDesigns] = useState<DesignMeta[]>([])
  const [storageError, setStorageError] = useState('')
  const [confirmNew, setConfirmNew] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)

  const docRef = useRef(doc)
  docRef.current = doc
  const nameRef = useRef(designName)
  nameRef.current = designName
  const dirty = useRef(false)
  const autosaveReady = useRef(false)
  const skipAutosaveRef = useRef(true)
  const timer = useRef<number | null>(null)
  const quotaTimer = useRef<number | null>(null)
  const objectUrls = useRef<string[]>([])
  const vehicleRef = useRef(vehicle)
  vehicleRef.current = vehicle

  const revokeUrls = () => {
    for (const url of objectUrls.current) URL.revokeObjectURL(url)
    objectUrls.current = []
  }

  const refreshDesigns = useCallback(() => {
    void listDesigns()
      .then(setDesigns)
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    refreshDesigns()
  }, [refreshDesigns])

  const flashStorageError = useCallback((msg: string) => {
    setStorageError(msg)
    if (quotaTimer.current) window.clearTimeout(quotaTimer.current)
    quotaTimer.current = window.setTimeout(
      () => setStorageError(''),
      QUOTA_NOTICE_MS,
    )
  }, [])

  const persistNow = useCallback(async () => {
    if (timer.current) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    if (!dirty.current || !autosaveReady.current) return
    const name = nameRef.current.trim()
    if (!name) return
    dirty.current = false
    const current = vehicleRef.current
    const ok = await saveDesign(
      current.id,
      current.name,
      name,
      docRef.current.layers,
      () =>
        flashStorageError(
          'Storage is full - the design could not be autosaved. Delete old designs or export the wrap.',
        ),
    )
    if (ok) setSavedAt(Date.now())
    else dirty.current = true
  }, [flashStorageError])

  const scheduleAutosave = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      timer.current = null
      void persistNow()
    }, AUTOSAVE_DEBOUNCE_MS)
  }, [persistNow])

  const markDirty = useCallback(() => {
    if (!autosaveReady.current) return
    if (!nameRef.current.trim()) return
    dirty.current = true
    scheduleAutosave()
  }, [scheduleAutosave])

  useEffect(() => {
    if (skipAutosaveRef.current) {
      skipAutosaveRef.current = false
      return
    }
    markDirty()
  }, [doc.layers, doc.contentTick, doc.paintRevision, markDirty])

  const applyDesign = useCallback(
    async (vehicleId: string, name: string, savedAtValue: number) => {
      const d = await getDesign(vehicleId, name)
      if (!d) return
      const restored = await materializeDesign(d, CANVAS_SIZE)
      revokeUrls()
      objectUrls.current = restored.objectUrls
      skipAutosaveRef.current = true
      docRef.current.loadDesign(restored.layers, null)
      setDesignName(d.name)
      setSavedAt(savedAtValue)
      autosaveReady.current = true
      dirty.current = false
    },
    [],
  )

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const list = (await listDesigns()).filter((m) => m.vehicleId === vehicle.id)
      const meta = openDesignName
        ? list.find((m) => m.name === openDesignName) ?? list[0]
        : list[0]
      if (!meta || cancelled) return
      await applyDesign(vehicle.id, meta.name, meta.savedAt)
    })()
    return () => {
      cancelled = true
      void persistNow().finally(() => revokeUrls())
    }
  }, [vehicle, openDesignName, applyDesign, persistNow])

  useEffect(() => {
    const flush = () => {
      void persistNow()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [persistNow])

  const onSaveAs = () => {
    const name = designName.trim()
    if (!name) return
    void saveDesign(
      vehicle.id,
      vehicle.name,
      name,
      doc.layers,
      () =>
        flashStorageError(
          'Storage is full - the design could not be saved. Delete old designs or export the wrap.',
        ),
    ).then((ok) => {
      if (!ok) return
      setSavedAt(Date.now())
      setDesignName(name)
      autosaveReady.current = true
      dirty.current = false
      refreshDesigns()
    })
  }

  const onNewDesign = () => {
    dirty.current = false
    autosaveReady.current = false
    if (timer.current) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    doc.clearAll()
    setDesignName('')
    setSavedAt(null)
    setConfirmNew(false)
  }

  const onLoadDesign = (m: DesignMeta) => {
    if (m.vehicleId !== vehicle.id) {
      const next = VEHICLES.find((v) => v.id === m.vehicleId)
      if (next) {
        void persistNow().then(() => onSwitchVehicle(next, m.name))
      }
      return
    }
    void persistNow().then(() => applyDesign(m.vehicleId, m.name, m.savedAt))
  }

  const onDeleteDesign = (m: DesignMeta) => {
    void deleteDesign(m.vehicleId, m.name).then(refreshDesigns)
  }

  const vehicleLabel = (v: Vehicle) =>
    v.name + (v.variant ? ' — ' + v.variant : '')

  useEffect(() => {
    if (!panelOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPanelOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [panelOpen])

  return (
    <div className={'studio' + (panelOpen ? ' panel-open' : '')}>
      {panelOpen && (
        <button
          className="panel-backdrop"
          aria-label="Close panel"
          onClick={() => setPanelOpen(false)}
        />
      )}
      <aside className={'studio-side' + (panelOpen ? ' open' : '')}>
        <div className="studio-side-head">
          <h2>Layers & export</h2>
          <button
            className="layer-btn"
            title="Close panel"
            onClick={() => setPanelOpen(false)}
          >
            <Icon name="close" />
          </button>
        </div>
        <section className="panel-section">
          <h3>My designs</h3>
          <div className="row">
            <input
              className="text-input design-name"
              type="text"
              value={designName}
              onChange={(e) => setDesignName(e.target.value)}
              maxLength={30}
              placeholder="Design name"
              aria-label="Design name"
            />
            <button
              className="tool"
              title="Save under the chosen name"
              onClick={onSaveAs}
              disabled={!designName.trim()}
            >
              <Icon name="save" />
              Save
            </button>
          </div>
          <div className="row">
            {confirmNew ? (
              <button
                className="tool danger"
                title="Start a blank design"
                onClick={onNewDesign}
              >
                Confirm new design?
              </button>
            ) : (
              <button
                className="tool"
                title="Clear the canvas and start fresh"
                onClick={() => setConfirmNew(true)}
              >
                <Icon name="new" />
                New
              </button>
            )}
            {savedAt && (
              <span className="autosaved" title="Last autosave">
                Autosaved {formatTime(savedAt)}
              </span>
            )}
          </div>
          {storageError && (
            <div className="notice notice-inline">
              {storageError}
              <button className="link" onClick={() => setStorageError('')}>
                dismiss
              </button>
            </div>
          )}
          <div className="design-list">
            {designs.map((m) => {
              const v = VEHICLES.find((x) => x.id === m.vehicleId)
              return (
                <div className="design-row" key={m.vehicleId + ':' + m.name}>
                  <button
                    className="design-name-btn"
                    title={'Load "' + m.name + '"'}
                    onClick={() => onLoadDesign(m)}
                  >
                    <span className="design-title">{m.name}</span>
                    <span className="design-meta">
                      {v ? vehicleLabel(v) : m.vehicleName || m.vehicleId}
                      {' \u00b7 '}
                      {formatTime(m.savedAt)}
                    </span>
                  </button>
                  <button
                    className="layer-btn danger"
                    title="Delete design"
                    onClick={() => onDeleteDesign(m)}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              )
            })}
            {designs.length === 0 && (
              <p className="hint">
                Nothing saved yet. Give the design a name and hit Save —
                after that, drawing autosaves.
              </p>
            )}
          </div>
        </section>
        <section className="panel-section">
          <h3>Template</h3>
          <a
            className="template-link"
            href={templateUrl(vehicle)}
            download
            target="_blank"
            rel="noreferrer"
          >
            <Icon name="download" />
            Download original template PNG
          </a>
          <p className="hint">
            The white areas on the template are the wrap-covered panels. Your
            design is exported at {CANVAS_SIZE}x{CANVAS_SIZE} as PNG.
          </p>
        </section>
        <LayersPanel doc={doc} />
        <ExportPanel getCanvas={doc.exportCanvas} vehicleId={vehicle.id} />
      </aside>
      <div className="studio-main">
        <button
          className="panel-toggle"
          title="Open layers, save and export"
          onClick={() => setPanelOpen(true)}
        >
          <Icon name="menu" />
          Layers & export
        </button>
        <WrapCanvas vehicle={vehicle} doc={doc} />
      </div>
    </div>
  )
}
