import { useEffect, useRef, useState } from 'react'
import { REQUIREMENTS } from '../data/vehicles'
import {
  exportUnder1MB,
  resolveImageType,
  sanitizeBaseName,
  validateImage,
  ValidationResult,
} from '../lib/validate'
import ThreeDPreview from './ThreeDPreview'
import { Icon } from './icons'

interface Props {
  /** Flattened copy of the document, from useWrapDocument. */
  getCanvas: () => HTMLCanvasElement | null
  /** Vehicle folder id, so the 3D preview uses the right template net. */
  vehicleId?: string
  /**
   * Optional HTTPS URL of the original Tesla template PNG.
   * When omitted, the download-template link is hidden and export still works.
   */
  templateUrl?: string
}

interface PreparedExport {
  fileName: string
  validation: ValidationResult
  blob: Blob
  note: string
  width: number
  height: number
  bytes: number
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

function pngFile(blob: Blob, fileName: string): File {
  return new File([blob], fileName, { type: 'image/png' })
}

function canSharePngFile(file: File): boolean {
  try {
    return (
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    )
  } catch {
    return false
  }
}

export default function ExportPanel({
  getCanvas,
  vehicleId,
  templateUrl,
}: Props) {
  const [baseName, setBaseName] = useState('my-wrap')
  const [prepared, setPrepared] = useState<PreparedExport | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [shareAvailable, setShareAvailable] = useState(false)
  const [shareHint, setShareHint] = useState('')
  const [uploadResult, setUploadResult] = useState<ValidationResult | null>(null)
  const [uploadName, setUploadName] = useState('')
  const [previewCanvas, setPreviewCanvas] = useState<HTMLCanvasElement | null>(
    null,
  )
  const prepareGen = useRef(0)

  const openPreview = () => {
    // A flattened copy at the moment of the click: the preview keeps showing
    // the captured design even as the user keeps editing behind the modal.
    setPreviewCanvas(getCanvas())
  }

  const prepare = async (): Promise<PreparedExport | null> => {
    const gen = ++prepareGen.current
    const canvas = getCanvas()
    if (!canvas) {
      if (gen === prepareGen.current) {
        setPrepared(null)
        setShareAvailable(false)
        setError('Nothing to export yet.')
      }
      return null
    }
    // PNG at the document size, then 512 if needed to meet the 1 MB cap.
    // Never JPEG: Tesla Paint Shop requires PNG.
    const out = await exportUnder1MB(canvas)
    if (gen !== prepareGen.current) return null
    const fileName = sanitizeBaseName(baseName) + '.png'
    const result: PreparedExport = {
      fileName,
      validation: validateImage(
        out.width,
        out.height,
        out.bytes,
        out.format,
        fileName,
      ),
      blob: out.blob,
      note: out.note,
      width: out.width,
      height: out.height,
      bytes: out.bytes,
    }
    setError('')
    setPrepared(result)
    setShareAvailable(canSharePngFile(pngFile(result.blob, result.fileName)))
    return result
  }

  useEffect(() => {
    setShareHint('')
    const timer = window.setTimeout(() => {
      void prepare()
    }, 280)
    return () => {
      window.clearTimeout(timer)
      prepareGen.current += 1
    }
    // Live checks follow the wrap name and the current flattened document.
  }, [baseName, getCanvas])

  const onDownload = async () => {
    setBusy(true)
    const result = await prepare()
    setBusy(false)
    if (!result) return
    download(result.blob, result.fileName)
  }

  const onShare = async () => {
    setBusy(true)
    const result = prepared ?? (await prepare())
    setBusy(false)
    if (!result) return
    const file = pngFile(result.blob, result.fileName)
    if (!canSharePngFile(file)) {
      setShareAvailable(false)
      setShareHint('Sharing is unavailable. Use Download PNG.')
      return
    }
    try {
      await navigator.share({
        files: [file],
        title: result.fileName,
      })
      setShareHint('')
    } catch (err) {
      const aborted =
        err instanceof DOMException && err.name === 'AbortError'
      if (aborted) return
      setShareHint('Share failed. Use Download PNG.')
    }
  }

  const onUploadValidate = (file: File) => {
    setUploadResult(null)
    setUploadName(file.name)
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      void file.arrayBuffer().then((bytes) => {
        setUploadResult(
          validateImage(
            img.width,
            img.height,
            file.size,
            resolveImageType(file.type, file.name, bytes),
            file.name,
          ),
        )
        URL.revokeObjectURL(url)
      })
    }
    img.onerror = () => {
      setUploadResult({
        ok: false,
        checks: [{ label: 'Not a readable image', pass: false }],
      })
      URL.revokeObjectURL(url)
    }
    img.src = url
  }

  const sanitized = sanitizeBaseName(baseName)
  const overLimit = Boolean(prepared && prepared.bytes > REQUIREMENTS.maxBytes)

  return (
    <section className="panel-section export-panel">
      <h3>Export</h3>
      <label className="field">
        <span>Wrap name</span>
        <input
          value={baseName}
          onChange={(e) => setBaseName(e.target.value)}
          maxLength={REQUIREMENTS.fileNameMaxLength}
          placeholder="my-wrap"
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      {sanitized !== baseName.trim() && (
        <p className="warn">Name will be sanitized to "{sanitized}"</p>
      )}
      {prepared && (
        <p className="hint export-meta">
          {prepared.fileName} · {prepared.width} × {prepared.height} ·{' '}
          {Math.round(prepared.bytes / 1024)} KB
        </p>
      )}
      <div className="export-actions">
        <button
          className="btn secondary export-action"
          type="button"
          onClick={openPreview}
          title="Spin the design on a 3D car"
        >
          <Icon name="cube" />
          3D Preview
        </button>
        <button
          className="btn primary export-action"
          type="button"
          onClick={() => void onDownload()}
          disabled={busy}
        >
          <Icon name="download" />
          Download PNG
        </button>
        {shareAvailable && (
          <button
            className="btn secondary export-action"
            type="button"
            onClick={() => void onShare()}
            disabled={busy}
          >
            Share
          </button>
        )}
      </div>
      {shareHint && <p className="warn">{shareHint}</p>}
      {error && (
        <div className="checks">
          <div className="check-line fail">
            <span className="dot" />
            {error}
          </div>
        </div>
      )}
      {prepared && (
        <div className="checks">
          <p className="hint">{prepared.note}</p>
          {prepared.validation.checks.map((c, i) => (
            <div key={i} className={'check-line ' + (c.pass ? 'pass' : 'fail')}>
              <span className="dot" />
              {c.label}
            </div>
          ))}
          {overLimit && (
            <p className="warn">
              The 512 PNG is still over 1 MB. Export stays PNG because Tesla
              requires PNG.
            </p>
          )}
          {!prepared.validation.ok && !overLimit && (
            <p className="warn">
              This file does not meet Tesla’s requirements and may be rejected
              by the Paint Shop.
            </p>
          )}
        </div>
      )}
      {templateUrl ? (
        <a
          className="template-link export-template-link"
          href={templateUrl}
          download
          target="_blank"
          rel="noreferrer"
        >
          <Icon name="download" />
          Download original template PNG
        </a>
      ) : null}
      <hr />
      <h3>Check an existing PNG</h3>
      <p className="hint">Validate a wrap you made in another tool.</p>
      <label className="btn secondary file-btn export-action">
        <Icon name="fileSearch" />
        Choose PNG to validate
        <input
          type="file"
          accept="image/png,.png"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) onUploadValidate(f)
            e.target.value = ''
          }}
        />
      </label>
      {uploadResult && (
        <div className="checks">
          <div className={'upload-status ' + (uploadResult.ok ? 'pass' : 'fail')}>
            {uploadName}:{' '}
            {uploadResult.ok
              ? 'Ready for your Tesla'
              : 'Does not meet requirements'}
          </div>
          {uploadResult.checks.map((c, i) => (
            <div key={i} className={'check-line ' + (c.pass ? 'pass' : 'fail')}>
              <span className="dot" />
              {c.label}
            </div>
          ))}
        </div>
      )}
      <hr />
      <h3>Transfer to your vehicle</h3>
      <ol className="steps">
        <li>Mobile app (v4.59.0+): Creations &gt; Wrap &gt; Upload</li>
        <li>
          USB: put PNGs in a folder named <code>Wraps</code> (exFAT/FAT32)
        </li>
        <li>In car: Toybox &gt; Paint Shop &gt; Wraps tab</li>
      </ol>
      {previewCanvas && (
        <ThreeDPreview
          canvas={previewCanvas}
          vehicleId={vehicleId}
          onClose={() => setPreviewCanvas(null)}
        />
      )}
    </section>
  )
}
