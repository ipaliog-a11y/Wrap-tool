import { useEffect, useState } from 'react'
import { Vehicle, vehicleImage } from '../data/vehicles'
import { deleteDesign, DesignMeta, listDesigns } from '../lib/designStore'

interface Props {
  vehicles: Vehicle[]
  onSelect: (v: Vehicle) => void
  onOpenDesign: (vehicle: Vehicle, designName: string) => void
}

function vehicleLabel(v: Vehicle): string {
  return v.name + (v.variant ? ' — ' + v.variant : '')
}

function formatSavedAt(ts: number): string {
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

function designKey(d: DesignMeta): string {
  return d.vehicleId + ':' + d.name
}

function onVehicleImgError(e: { target: EventTarget | null }) {
  ;(e.target as HTMLImageElement).style.opacity = '0.15'
}

export default function VehiclePicker({ vehicles, onSelect, onOpenDesign }: Props) {
  const [designs, setDesigns] = useState<DesignMeta[]>([])
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [thumbs, setThumbs] = useState<Record<string, string>>({})

  const refreshDesigns = () => {
    void listDesigns()
      .then(setDesigns)
      .catch(() => setDesigns([]))
  }

  useEffect(() => {
    refreshDesigns()
  }, [])

  useEffect(() => {
    const next: Record<string, string> = {}
    for (const meta of designs) {
      if (!meta.thumbnail) continue
      next[designKey(meta)] = URL.createObjectURL(meta.thumbnail)
    }
    setThumbs(next)
    return () => {
      for (const url of Object.values(next)) URL.revokeObjectURL(url)
    }
  }, [designs])

  const openDesign = (meta: DesignMeta) => {
    const vehicle = vehicles.find((v) => v.id === meta.vehicleId)
    if (vehicle) onOpenDesign(vehicle, meta.name)
  }

  const removeDesign = (meta: DesignMeta) => {
    void deleteDesign(meta.vehicleId, meta.name).then(() => {
      setConfirmDelete(null)
      refreshDesigns()
    })
  }

  return (
    <div className="gallery">
      <div className="gallery-hero">
        <h1>Your wraps</h1>
        <p>Continue a design, or start from a vehicle.</p>
      </div>

      {designs.length > 0 && (
        <ul className="gallery-designs">
          {designs.map((meta) => {
            const vehicle = vehicles.find((v) => v.id === meta.vehicleId)
            const key = designKey(meta)
            const label = vehicle
              ? vehicleLabel(vehicle)
              : meta.vehicleName || meta.vehicleId
            const confirming = confirmDelete === key
            const thumb = thumbs[key]
            return (
              <li key={key} className="gallery-design">
                <button
                  type="button"
                  className="gallery-design-open"
                  onClick={() => openDesign(meta)}
                  disabled={!vehicle}
                >
                  {(thumb || vehicle) && (
                    <img
                      className={thumb ? 'design-thumb' : undefined}
                      src={thumb || (vehicle ? vehicleImage(vehicle) : '')}
                      alt=""
                      loading="lazy"
                      onError={onVehicleImgError}
                    />
                  )}
                  <span className="gallery-design-copy">
                    <span className="gallery-design-name">{meta.name}</span>
                    <span className="gallery-design-meta">
                      {label}
                      {' · '}
                      {formatSavedAt(meta.savedAt)}
                    </span>
                  </span>
                </button>
                {confirming ? (
                  <div className="gallery-design-confirm">
                    <button
                      type="button"
                      className="gallery-design-confirm-yes"
                      onClick={() => removeDesign(meta)}
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      className="gallery-design-confirm-no"
                      onClick={() => setConfirmDelete(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="gallery-design-delete"
                    aria-label={'Delete ' + meta.name}
                    onClick={() => setConfirmDelete(key)}
                  >
                    Delete
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <div className="gallery-grid">
        {vehicles.map((v) => (
          <button
            key={v.id}
            type="button"
            className="gallery-card"
            onClick={() => onSelect(v)}
          >
            <div className="gallery-card-img">
              <img
                src={vehicleImage(v)}
                alt={v.name}
                loading="lazy"
                onError={onVehicleImgError}
              />
            </div>
            <div className="gallery-card-name">{v.name}</div>
            {v.variant && <div className="gallery-card-variant">{v.variant}</div>}
          </button>
        ))}
      </div>
    </div>
  )
}
