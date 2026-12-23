import { useCallback, useEffect, useRef, useState } from 'react'
import { Vehicle, templateUrl } from '../data/vehicles'
import { useWrapDocument } from '../lib/useWrapDocument'
import { getDesign, materializeDesign, saveDesign } from '../lib/designStore'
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
  /** When set, open this saved design. When null, start a blank design. */
  openDesignName?: string | null
  onSwitchVehicle: (vehicle: Vehicle, designName: string) => void
  onBack?: () => void
}

type Sheet = 'layers' | 'export' | null

export default function Studio({
  vehicle,
  openDesignName,
  onSwitchVehicle,
  onBack,
}: StudioProps) {
  const doc = useWrapDocument(CANVAS_SIZE)

  const [designName, setDesignName] = useState('')
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [storageError, setStorageError] = useState('')
  const [confirmNew, setConfirmNew] = useState(false)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [viewOpen, setViewOpen] = useState(false)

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
      if (!openDesignName) {
        autosaveReady.current = false
        dirty.current = false
        return
      }
      const d = await getDesign(vehicle.id, openDesignName)
      if (!d || cancelled) return
      await applyDesign(vehicle.id, d.name, d.savedAt)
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
    setViewOpen(false)
  }

  const handleBack = () => {
    void persistNow().then(() => {
      if (onBack) onBack()
    })
  }

  const vehicleLabel =
    vehicle.name + (vehicle.variant ? ' — ' + vehicle.variant : '')

  useEffect(() => {
    if (!sheet && !viewOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSheet(null)
        setViewOpen(false)
        setConfirmNew(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sheet, viewOpen])

  const closeSheet = () => setSheet(null)

  return (
    <div
      className={
        'studio editor-shell' + (sheet ? ' sheet-open inspecting' : '')
      }
    >
      <header className="editor-top">
        <button
          type="button"
          className="editor-icon-btn"
          aria-label="Back"
          title="Back"
          onClick={handleBack}
        >
          ←
        </button>
        <div className="editor-title">
          <strong>{designName.trim() || 'Untitled wrap'}</strong>
          <span>
            {vehicleLabel}
            {savedAt ? ' · Autosaved ' + formatTime(savedAt) : ''}
          </span>
        </div>
        <button
          type="button"
          className="editor-icon-btn"
          aria-label="Undo"
          title="Undo"
          disabled={!doc.canUndo}
          onClick={doc.undo}
        >
          <Icon name="undo" />
        </button>
        <button
          type="button"
          className="editor-icon-btn"
          aria-label="Redo"
          title="Redo"
          disabled={!doc.canRedo}
          onClick={doc.redo}
        >
          <Icon name="redo" />
        </button>
        <button
          type="button"
          className="editor-icon-btn"
          aria-label="View options"
          title="View"
          aria-expanded={viewOpen}
          onClick={() => {
            setViewOpen((o) => !o)
            setSheet(null)
          }}
        >
          <Icon name="menu" />
        </button>
        <button
          type="button"
          className="editor-export-btn"
          onClick={() => {
            setSheet('export')
            setViewOpen(false)
          }}
        >
          Export
        </button>
      </header>
      {storageError && (
        <div className="notice editor-notice">
          {storageError}
          <button className="link" onClick={() => setStorageError('')}>
            dismiss
          </button>
        </div>
      )}
      <div className="editor-body">
        <div className="canvas-col">
          <WrapCanvas
            vehicle={vehicle}
            doc={doc}
            onOpenLayers={() => {
              setSheet('layers')
              setViewOpen(false)
            }}
            viewOpen={viewOpen}
            onCloseView={() => {
              setViewOpen(false)
              setConfirmNew(false)
            }}
            designName={designName}
            onDesignNameChange={setDesignName}
            onSaveAs={onSaveAs}
            confirmNew={confirmNew}
            onRequestNew={() => setConfirmNew(true)}
            onConfirmNew={onNewDesign}
            savedAt={savedAt}
            formatSavedAt={formatTime}
          />
        </div>
        {sheet && (
          <button
            type="button"
            className="sheet-backdrop open"
            aria-label="Close panel"
            onClick={closeSheet}
          />
        )}
        <aside
          className={'editor-sheet' + (sheet === 'layers' ? ' open' : '')}
          aria-hidden={sheet !== 'layers'}
          aria-label="Layers"
        >
          <div className="sheet-handle" />
          <div className="sheet-head">
            <h3>Layers</h3>
            <button
              type="button"
              className="editor-icon-btn sheet-close"
              aria-label="Close layers"
              onClick={closeSheet}
            >
              <Icon name="close" />
            </button>
          </div>
          <LayersPanel doc={doc} />
        </aside>
        <aside
          className={'editor-sheet' + (sheet === 'export' ? ' open' : '')}
          aria-hidden={sheet !== 'export'}
          aria-label="Export"
        >
          <div className="sheet-handle" />
          <div className="sheet-head">
            <h3>Export</h3>
            <button
              type="button"
              className="editor-icon-btn sheet-close"
              aria-label="Close export"
              onClick={closeSheet}
            >
              <Icon name="close" />
            </button>
          </div>
          <ExportPanel getCanvas={doc.exportCanvas} vehicleId={vehicle.id} />
          <section className="panel-section">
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
          </section>
        </aside>
      </div>
    </div>
  )
}
