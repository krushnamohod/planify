import { detectPlan, type DetectResult } from './detect';
import { ROOM_COLORS, emptyPlan, uid } from './geom';
import { LIB_BY_TYPE } from './library';
import type { BgImage, Item, Plan } from './types';

export interface LoadedImage { data: ImageData; url: string }

const MAX_DIM = 1600;

export function loadImageFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read this image. Use a PNG, JPG or WebP file.'));
    img.src = url;
  });
}

/** Downscale onto a white canvas and grab the pixels. */
export function rasterize(src: HTMLImageElement | HTMLCanvasElement): LoadedImage {
  const sw = src instanceof HTMLImageElement ? src.naturalWidth : src.width;
  const sh = src instanceof HTMLImageElement ? src.naturalHeight : src.height;
  const k = Math.min(1, MAX_DIM / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.round(sw * k);
  c.height = Math.round(sh * k);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return { data: ctx.getImageData(0, 0, c.width, c.height), url: c.toDataURL('image/jpeg', 0.85) };
}

export interface ImportResult { plan: Plan; bg: BgImage; res: DetectResult; cmPerPx: number }

export function buildPlan(img: LoadedImage, opts: { wallCm: number; thicknessPx: number }, name: string): ImportResult {
  const res = detectPlan(img.data, { thickness: opts.thicknessPx || undefined });
  const k = opts.wallCm / res.thickness;
  const plan = emptyPlan();
  plan.name = name;
  plan.walls = res.walls.map((w) => ({ id: uid(), x1: w.x1 * k, y1: w.y1 * k, x2: w.x2 * k, y2: w.y2 * k, t: w.t * k }));
  plan.rooms = res.rooms
    .map((pts) => pts.map(([x, y]) => [x * k, y * k] as [number, number]))
    .map((points, i) => ({ id: uid(), name: `Room ${i + 1}`, points, color: ROOM_COLORS[i % ROOM_COLORS.length] }));
  const items: Item[] = [];
  for (const o of res.openings) {
    const width = o.width * k;
    if (o.kind === 'door') {
      const d = LIB_BY_TYPE.door;
      items.push(o.horizontal
        ? { id: uid(), type: 'door', x: o.x * k, y: o.y * k + width / 2, w: width, h: width, rot: 0, color: d.color }
        : { id: uid(), type: 'door', x: o.x * k - width / 2, y: o.y * k, w: width, h: width, rot: 90, color: d.color });
    } else if (o.kind === 'window') {
      items.push({ id: uid(), type: 'window', x: o.x * k, y: o.y * k, w: width, h: o.t * k, rot: o.horizontal ? 0 : 90, color: LIB_BY_TYPE.window.color });
    }
  }
  plan.items = items;
  return { plan, bg: { url: img.url, w: img.data.width * k, h: img.data.height * k }, res, cmPerPx: k };
}

/** Draws a demo apartment plan (walls, doors, windows, labels, furniture lines) like a scanned drawing. */
export function sampleCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 1200; c.height = 800;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, 1200, 800);
  g.strokeStyle = '#111'; g.lineCap = 'square';
  const wall = (x1: number, y1: number, x2: number, y2: number, t: number) => {
    g.lineWidth = t; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  };
  wall(100, 100, 1100, 100, 14); wall(1100, 100, 1100, 700, 14); wall(1100, 700, 100, 700, 14); wall(100, 700, 100, 100, 14);
  wall(520, 100, 520, 700, 9); wall(520, 400, 1100, 400, 9); wall(800, 100, 800, 400, 9);
  wall(850, 400, 850, 700, 9); wall(850, 560, 1100, 560, 9);
  g.fillStyle = '#fff';
  const gaps: [number, number, number, number][] = [[512, 520, 16, 70], [512, 250, 16, 60], [1000, 392, 60, 16], [842, 450, 16, 60], [842, 610, 16, 55], [250, 690, 70, 20]];
  for (const [x, y, w, h] of gaps) g.fillRect(x, y, w, h);
  // door swings
  g.lineWidth = 1.5; g.strokeStyle = '#555'; g.lineCap = 'butt';
  const swing = (hx: number, hy: number, r: number, a0: number, a1: number, leaf: number) => {
    g.beginPath(); g.arc(hx, hy, r, a0, a1); g.stroke();
    g.beginPath(); g.moveTo(hx, hy); g.lineTo(hx + r * Math.cos(leaf), hy + r * Math.sin(leaf)); g.stroke();
  };
  swing(250, 700, 70, -Math.PI / 2, 0, -Math.PI / 2);
  swing(520, 250, 60, Math.PI / 2, Math.PI, Math.PI);
  // windows
  const win = (x0: number, x1: number, yc: number, vertical = false) => {
    g.fillStyle = '#fff';
    if (vertical) g.fillRect(yc - 8, x0, 16, x1 - x0); else g.fillRect(x0, yc - 8, x1 - x0, 16);
    g.fillStyle = '#222';
    for (const o of [-7, 0, 6]) vertical ? g.fillRect(yc + o, x0, 1.5, x1 - x0) : g.fillRect(x0, yc + o, x1 - x0, 1.5);
  };
  win(200, 350, 100); win(600, 720, 100); win(900, 1000, 100); win(450, 560, 100, true); win(200, 300, 1100, true);
  // labels + furniture outlines
  g.fillStyle = '#222'; g.font = '22px sans-serif';
  g.fillText('LIVING', 260, 380); g.fillText('BED 1', 620, 230); g.fillText('BED 2', 920, 230);
  g.fillText('KITCHEN', 640, 560); g.fillText('BATH', 940, 490); g.fillText('STORE', 935, 640);
  g.strokeStyle = '#444'; g.lineWidth = 1.5;
  g.strokeRect(150, 430, 220, 70); g.strokeRect(600, 120, 110, 140); g.strokeRect(880, 120, 140, 160); g.strokeRect(540, 640, 280, 45);
  return c;
}
