# Tesla Wrap Studio

Design custom wraps for your Tesla's Paint Shop 3D visualization directly in the browser. Pick your vehicle, create your artwork on top of Tesla's official wrap template, validate it against Tesla's requirements in real time, and export a ready-to-transfer file — no Photoshop required.

**Use it live:** [ipaliog-a11y.github.io/Wrap-tool](https://ipaliog-a11y.github.io/Wrap-tool/)

### Install on Android
Open the live site in **Chrome**. After a visit, Chrome will offer **Install app** (or tap **⋮ → Add to Home screen / Install app**). It then launches full-screen like a native app — no Play Store needed. iPhone: Safari → Share → Add to Home Screen.

Built as a companion to Tesla's official [`teslamotors/custom-wraps`](https://github.com/teslamotors/custom-wraps) template repository. Templates and vehicle images are fetched from that repo at runtime, so nothing is bundled and assets stay up to date. After the first successful fetch, the installed app keeps those images for offline use. Saved designs show a thumbnail of the wrap on the home screen.

---

## Features

### Gallery
The home screen lists saved designs, then all 12 Tesla vehicle/variant templates from the official repo, each shown with its vehicle image. Continue a saved design, or start a blank wrap from a vehicle:

- Cybertruck
- Model 3
- Model 3 (2024+) — Standard & Premium, and Performance
- Model Y
- Model Y (2025+) — Standard, Premium, and Performance
- Model Y L
- Model S (2021+)
- Model S (2025+) Plaid
- Model X (2021+)

### Design editor
A canvas-based editor laid over your vehicle's official `template.png`:

- **Layers** — every imported image and every piece of text becomes its own layer. Select, reorder, hide, duplicate, rename, set opacity, and delete them from the Layers sheet, or from the right panel on a wide landscape screen. Brush, eraser and fill draw on the paint layer tagged brush.
- **Move** — drag any layer with the Move tool. This is **non-destructive**: content dragged past the edge is hidden, not cropped, and comes back if you drag it in again.
- **Resize** — drag the corner handles of a selected image or text layer, or use the Scale slider. Always uniform, so photos never distort.
- **Brush** and **Eraser** with adjustable color, size, gradients and patterns
- **Flood fill** — Panel fill paints only the template panel you click. Region fill still paints a matching colour area, with a colour tolerance so antialiased edges don't leave a halo
- **Eyedropper** and recent colours, so a wrap can reuse a colour already on the canvas
- **Text** placement with custom color and size. Select a text layer to change the words, size, and colour
- **Snap** — moving a layer snaps its edges and centre to the canvas, the guides, and the template panel edges
- **Icons / stickers** — drop emoji as layers
- **Add image** — import any photo; it is **cover-fitted** to the square without distortion, then free to move and resize
- **Import template** — add the official template as a layer to trace over
- **Dim non-wrap areas** toggle — shades the parts of the square the wrap doesn't cover, so your colours read at full strength exactly where they'll show on the car
- **Template lines** toggle — draws the official panel outlines over the artwork. The lines stay out of the exported PNG
- **Grid guides** toggle for alignment
- **Undo / Redo** — up to 30 steps covering every edit, capped at 64 MB of history
- **Zoom / Pan** for detail work, including pinch zoom and two-finger pan; panning is clamped so the artwork can't be lost off-screen
- **Autosave** — after the first Save, edits including brush strokes persist in the browser (IndexedDB). Paint is stored at full document size, and imported photos are stored as image data rather than temporary blob URLs.

### Validation & export
- **Live validation** against Tesla's exact requirements: PNG format, square 512×512–1024×1024 px, ≤ 1 MB, and filename rules (letters/numbers/spaces/`-`/`_`, ≤ 30 chars, auto-sanitized)
- **PNG export** — export tries a 1024² PNG, then a 512² PNG, to meet Tesla's 1 MB cap. JPEG is not offered, because the Paint Shop requires PNG. If even the 512² PNG is over 1 MB, the file is still PNG and the export check reports that it is over the limit.
- **Export PNG** — one square PNG per wrap, which is what every vehicle template in the official repo expects
- **3D preview** — spin the design on a simplified body shaped for the sedan, Model Y, Model S, Model X, or Cybertruck
- **Share** — on phones that can share a file, send the PNG from the Export sheet. Download stays available.
- **Check an existing PNG** — validate a wrap you made in another tool (Photoshop, Figma, etc.)

---

## Getting started

### Prerequisites
- [Node.js](https://nodejs.org/) 18 or newer

### Install & run

```bash
git clone https://github.com/ipaliog-a11y/Wrap-tool.git
cd Wrap-tool
npm install
npm run dev
```

Open http://localhost:5173 in your browser.

### Production build

```bash
npm run typecheck  # tsc --noEmit
npm test           # unit tests for validation, history, and design keys
npm run build      # typecheck, then output to dist/
npm run preview    # preview the production build
```

GitHub Pages deploys `dist/` from `main` via `.github/workflows/pages.yml`.

---

## How to use your wrap on the car

Once you've exported a valid wrap PNG:

1. **Mobile app** (Tesla app v4.59.0 or later): Creations → Wrap → Upload
2. **USB drive**: format as exFAT / FAT32 (Windows) / MS-DOS FAT (Mac) / ext3 / ext4 (NTFS is not supported), create a folder named `Wraps` at the root, and place your PNG(s) inside. Make sure the drive has no map or firmware update files.
3. **In the car**: Toybox → Paint Shop → Wraps tab → select your wrap

You can have up to 10 wraps from the mobile app and up to 10 from a USB drive.

---

## How it works

| Piece | Detail |
|---|---|
| **Templates** | Fetched at runtime from `teslamotors/custom-wraps` (`<folder>/template.png` and `<folder>/vehicle_image.png`) over HTTPS with CORS — nothing bundled |
| **Document** | An ordered list of layers, each with its own position: one raster Paint layer plus an image or text layer per import. Nothing is rasterised on contact, which is what makes Move non-destructive and Resize possible |
| **Rendering** | `compositeLayers` in `src/lib/layers.ts` is the single definition of what the wrap looks like — both the on-screen preview and the exporter call it, so they cannot drift apart |
| **Opacity** | White is painted beneath every composite rather than living in a layer, so erasing reveals white instead of transparency and the export can never carry alpha |
| **History** | Image and text layers are immutable and stored by reference; paint pixels are shared between entries until a paint operation changes them, so move/resize/reorder entries are effectively free |
| **Cover-fit** | Importing a photo scales by `max(size/imgW, size/imgH)` and centers, so artwork fills the square with no distortion. The template uses `min(...)` instead — it must stay whole, and the Cybertruck template is 1024×768 rather than square |
| **Non-wrap mask** | Wrap panels are opaque near-white. `buildNonWrapMask` punches only those pixels out of a full-square scrim, so dark grid lines and outlines stay shaded |
| **Compression** | `exportUnder1MB` writes a PNG at the document size, then a 512² PNG if needed to meet the 1 MB cap |
| **Export** | `canvas.toBlob`, flattened onto white so the wrap never carries alpha |
| **Validation** | Client-side checks mirror Tesla's README (format, dimensions, size, filename) |

---

## Tech stack

- **React 18** + **TypeScript** + **Vite**
- **HTML5 Canvas** for the editor (no drawing library)
- **three.js** for the 3D preview
- No backend — fully client-side; designs persist in IndexedDB

## Project structure

```
├── index.html
├── package.json
├── vite.config.ts
├── tsconfig.json
└── src/
    ├── main.tsx                 # entry + global error surface
    ├── App.tsx                  # vehicle picker / studio swap
    ├── styles.css               # Tesla-inspired dark theme
    ├── data/
    │   └── vehicles.ts          # vehicle/template config + Tesla requirements
    ├── lib/
    │   ├── layers.ts            # layer model, compositing, bounds, hit testing
    │   ├── useWrapDocument.ts   # layers + selection + undo history + export
    │   ├── designStore.ts       # IndexedDB persistence and design thumbnails
    │   ├── snap.ts              # snap targets and per-panel fill
    │   ├── wrapMaps.ts          # measured 3D preview panel maps
    │   ├── paintStyle.ts        # solid / gradient / pattern brushes
    │   └── validate.ts          # validation + exportUnder1MB compression
    └── components/
        ├── VehiclePicker.tsx    # vehicle grid
        ├── Studio.tsx           # layout, document owner, template download
        ├── WrapCanvas.tsx       # the canvas editor
        ├── LayersPanel.tsx      # layer list: select, reorder, hide, duplicate, rename, opacity, delete
        ├── IconPicker.tsx       # sticker drawer
        ├── ThreeDPreview.tsx    # three.js wrap preview
        └── ExportPanel.tsx      # validation + export + existing-PNG checker
```

---

## Notes & disclaimer

- This is an **unofficial fan tool** and is not affiliated with or endorsed by Tesla, Inc.
- Wraps personalize only the **3D vehicle visualization** in the Paint Shop — they do not change your car's physical appearance.
- PNG is the required format for the Paint Shop. Export stays PNG even when the artwork has to drop to 512² to meet the 1 MB limit.
- "Tesla", "Model 3", "Model Y", "Model S", "Model X", and "Cybertruck" are trademarks of Tesla, Inc.
