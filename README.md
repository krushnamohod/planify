# Planify

Upload an image of a home or flat floor plan. Planify turns it into an editable 2D plan that you can share as a link or export to CAD.

## Run

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in dist/, deployable to any static host
```

## Features

- **Auto-convert:** walls, rooms, doors and windows are detected from a JPG, PNG or WebP image, entirely in the browser (`src/detect.ts`).
- **Edit:** move, resize and rotate objects. Drag walls and wall ends (joined walls follow). Reshape rooms, draw new walls and rooms, and change wall, room and object colours. Undo and redo are available.
- **Object library:** 27 items (doors, windows, sofa, beds, kitchen, bathroom, stairs…), at real-world sizes in cm.
- **Scale:** set the real wall thickness before detection, or select any wall and use "Set real length" to rescale the plan.
- **Share:** the whole plan is compressed into the URL (`#view=` for read-only, `#plan=` for an editable copy). No backend is needed.
- **Export:** DXF (AutoCAD R12, cm, layered), SVG, PNG and JSON.
- **Autosave:** plans are saved to localStorage.

## Code map

| File | Purpose |
|---|---|
| `src/detect.ts` | Image → walls, openings and room polygons (pure TypeScript, testable in Node) |
| `src/importer.ts` | Image loading, conversion to plan coordinates in cm, sample plan |
| `src/Canvas.tsx` | Interactive SVG editor (pan, zoom, select, drag, draw) |
| `src/PlanGraphics.tsx` | Shared renderer used by the editor and the exporters |
| `src/library.ts` | Furniture defined as primitives, so it renders to both SVG and DXF |
| `src/dxf.ts`, `src/exporters.ts` | CAD and image export |
| `src/share.ts` | Encoding plans into link URLs |

## Known limits

Detection works best on clean, black-wall, axis-aligned plans. Walls drawn as two thin outline lines, hatched walls, and diagonal or curved walls are not detected yet. Draw those with the Wall tool. PDFs must be converted to an image first.
