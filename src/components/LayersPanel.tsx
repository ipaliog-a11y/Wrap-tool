import { useEffect, useState } from 'react'
import { opacityOf } from '../lib/layers'
import { WrapDocument } from '../lib/useWrapDocument'
import { Icon } from './icons'

export default function LayersPanel({ doc }: { doc: WrapDocument }) {
  // Topmost layer first, which is how a stack reads.
  const rows = [...doc.layers].reverse()
  const paintCount = doc.layers.filter((l) => l.kind === 'paint').length
  const [rename, setRename] = useState('')
  const selectedLayer = doc.layers.find((l) => l.id === doc.selectedId)

  useEffect(() => {
    setRename(selectedLayer?.name ?? '')
  }, [doc.selectedId, selectedLayer?.name])

  return (
    <section className="panel-section">
      <button className="btn secondary add-layer" onClick={doc.addPaintLayer}>
        <Icon name="plus" />
        Add paint layer
      </button>
      <div className="layer-list">
        {rows.map((layer) => {
          const index = doc.layers.indexOf(layer)
          const selected = doc.selectedId === layer.id
          return (
            <div
              key={layer.id}
              className={'layer-block' + (selected ? ' active' : '')}
            >
              <div className={'layer-row' + (selected ? ' active' : '')}>
                <button
                  className="layer-eye"
                  title={layer.visible ? 'Hide layer' : 'Show layer'}
                  aria-pressed={layer.visible}
                  onClick={() => doc.toggleVisible(layer.id)}
                >
                  <Icon name={layer.visible ? 'eye' : 'eyeOff'} />
                </button>
                <button
                  className="layer-name"
                  title="Select layer"
                  onClick={() => doc.select(layer.id)}
                >
                  <span className="layer-name-text">{layer.name}</span>
                </button>
                {layer.id === doc.activePaintLayer.id && (
                  <span className="layer-tag" title="Brush target">
                    brush
                  </span>
                )}
                <button
                  className="layer-btn"
                  title="Move up"
                  disabled={index === doc.layers.length - 1}
                  onClick={() => doc.moveInStack(layer.id, 1)}
                >
                  <Icon name="up" />
                </button>
                <button
                  className="layer-btn"
                  title="Move down"
                  disabled={index === 0}
                  onClick={() => doc.moveInStack(layer.id, -1)}
                >
                  <Icon name="down" />
                </button>
                <button
                  className="layer-btn danger"
                  title={
                    layer.kind === 'paint' && paintCount <= 1
                      ? 'The last paint layer cannot be deleted'
                      : 'Delete layer'
                  }
                  disabled={layer.kind === 'paint' && paintCount <= 1}
                  onClick={() => doc.removeLayer(layer.id)}
                >
                  <Icon name="trash" />
                </button>
              </div>
              {selected && (
                <div className="layer-edit">
                  <input
                    className="text-input"
                    type="text"
                    value={rename}
                    maxLength={30}
                    aria-label="Layer name"
                    onFocus={() => {
                      doc.snapshot()
                      setRename(layer.name)
                    }}
                    onChange={(e) => {
                      setRename(e.target.value)
                      doc.renameLayer(layer.id, e.target.value)
                    }}
                  />
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={() => doc.duplicateLayer(layer.id)}
                  >
                    Duplicate
                  </button>
                  <label className="slider-label">
                    Opacity
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(opacityOf(layer) * 100)}
                      onPointerDown={() => doc.snapshot()}
                      onChange={(e) =>
                        doc.updateLayer(layer.id, {
                          opacity: +e.target.value / 100,
                        })
                      }
                    />
                    <span className="slider-value">
                      {Math.round(opacityOf(layer) * 100)}
                    </span>
                  </label>
                </div>
              )}
            </div>
          )
        })}
      </div>
      <p className="hint">
        Brush, eraser and fill draw on the layer tagged <em>brush</em> — select
        a paint layer to switch target. Use the Move tool to drag, scale and
        rotate any layer. Layers snap to guides and panel edges while you move
        them.
      </p>
    </section>
  )
}
