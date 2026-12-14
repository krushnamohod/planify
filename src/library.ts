import type { Pt } from './types';

/** Shapes are described as primitives so the same source renders to SVG and to DXF. */
export type Fill = 'main' | 'light' | 'dark' | 'white' | 'none';
export type Prim =
  | { k: 'rect'; x: number; y: number; w: number; h: number; r?: number; f?: Fill }
  | { k: 'circle'; cx: number; cy: number; r: number; f?: Fill }
  | { k: 'ellipse'; cx: number; cy: number; rx: number; ry: number; f?: Fill }
  | { k: 'line'; x1: number; y1: number; x2: number; y2: number }
  | { k: 'arc'; cx: number; cy: number; r: number; a0: number; a1: number }
  | { k: 'poly'; pts: Pt[]; closed?: boolean; f?: Fill };

export interface ItemDef {
  type: string;
  name: string;
  cat: 'Openings' | 'Living' | 'Bedroom' | 'Kitchen' | 'Bathroom' | 'Other';
  w: number;
  h: number;
  color: string;
  square?: boolean;
  shape: (w: number, h: number) => Prim[];
}

const R = (x: number, y: number, w: number, h: number, f: Fill = 'main', r = 0): Prim => ({ k: 'rect', x, y, w, h, f, r });
const L = (x1: number, y1: number, x2: number, y2: number): Prim => ({ k: 'line', x1, y1, x2, y2 });
const C = (cx: number, cy: number, r: number, f: Fill = 'main'): Prim => ({ k: 'circle', cx, cy, r, f });

function chairsAlong(x0: number, x1: number, y: number, n: number, cw: number, ch: number): Prim[] {
  const out: Prim[] = [];
  const step = (x1 - x0) / n;
  for (let i = 0; i < n; i++) out.push(R(x0 + step * i + (step - cw) / 2, y, cw, ch, 'light', 4));
  return out;
}

export const LIBRARY: ItemDef[] = [
  {
    type: 'door', name: 'Door', cat: 'Openings', w: 90, h: 90, color: '#8d6e63', square: true,
    shape: (w) => [{ k: 'arc', cx: 0, cy: 0, r: w, a0: 0, a1: 90 }, R(0, 0, 4, w, 'main')],
  },
  {
    type: 'double-door', name: 'Double door', cat: 'Openings', w: 140, h: 70, color: '#8d6e63',
    shape: (w, h) => [
      { k: 'arc', cx: 0, cy: 0, r: w / 2, a0: 0, a1: 90 },
      { k: 'arc', cx: w, cy: 0, r: w / 2, a0: 90, a1: 180 },
      R(0, 0, 4, Math.min(h, w / 2)), R(w - 4, 0, 4, Math.min(h, w / 2)),
    ],
  },
  {
    type: 'window', name: 'Window', cat: 'Openings', w: 120, h: 15, color: '#64b5f6',
    shape: (w, h) => [R(0, 0, w, h, 'white'), L(0, h / 2, w, h / 2), R(0, h * 0.3, w, h * 0.4, 'light')],
  },
  {
    type: 'sofa', name: 'Sofa', cat: 'Living', w: 210, h: 90, color: '#7e8fa6',
    shape: (w, h) => [R(0, 0, w, h, 'main', 6), R(18, 22, w - 36, h - 26, 'light', 4), L(w / 2, 22, w / 2, h - 4)],
  },
  {
    type: 'armchair', name: 'Armchair', cat: 'Living', w: 85, h: 85, color: '#7e8fa6',
    shape: (w, h) => [R(0, 0, w, h, 'main', 8), R(16, 20, w - 32, h - 24, 'light', 5)],
  },
  {
    type: 'coffee-table', name: 'Coffee table', cat: 'Living', w: 110, h: 60, color: '#a1887f',
    shape: (w, h) => [R(0, 0, w, h, 'main', 4), R(6, 6, w - 12, h - 12, 'light', 3)],
  },
  {
    type: 'tv', name: 'TV unit', cat: 'Living', w: 160, h: 45, color: '#546e7a',
    shape: (w, h) => [R(0, 0, w, h, 'light'), R(w * 0.1, h * 0.55, w * 0.8, 6, 'dark')],
  },
  {
    type: 'rug', name: 'Rug', cat: 'Living', w: 200, h: 140, color: '#e0b48a',
    shape: (w, h) => [R(0, 0, w, h, 'light'), R(10, 10, w - 20, h - 20, 'none')],
  },
  {
    type: 'plant', name: 'Plant', cat: 'Living', w: 50, h: 50, color: '#66bb6a',
    shape: (w, h) => [{ k: 'ellipse', cx: w / 2, cy: h / 2, rx: w / 2, ry: h / 2, f: 'light' }, { k: 'ellipse', cx: w / 2, cy: h / 2, rx: w / 4, ry: h / 4, f: 'main' }],
  },
  {
    type: 'dining-table', name: 'Dining table', cat: 'Living', w: 180, h: 170, color: '#a1887f',
    shape: (w, h) => [
      ...chairsAlong(w * 0.08, w * 0.92, 0, 3, 42, h * 0.22),
      ...chairsAlong(w * 0.08, w * 0.92, h - h * 0.22, 3, 42, h * 0.22),
      R(0, h * 0.18, w, h * 0.64, 'main', 4),
    ],
  },
  {
    type: 'round-table', name: 'Round table', cat: 'Living', w: 140, h: 140, color: '#a1887f', square: true,
    shape: (w) => [
      R(w / 2 - 21, 0, 42, 30, 'light', 4), R(w / 2 - 21, w - 30, 42, 30, 'light', 4),
      R(0, w / 2 - 21, 30, 42, 'light', 4), R(w - 30, w / 2 - 21, 30, 42, 'light', 4),
      C(w / 2, w / 2, w * 0.36),
    ],
  },
  {
    type: 'bed-double', name: 'Double bed', cat: 'Bedroom', w: 160, h: 205, color: '#9575cd',
    shape: (w, h) => [R(0, 0, w, h, 'white', 4), R(8, 8, w / 2 - 12, 40, 'light', 6), R(w / 2 + 4, 8, w / 2 - 12, 40, 'light', 6), R(0, h * 0.3, w, h * 0.7, 'main', 4)],
  },
  {
    type: 'bed-single', name: 'Single bed', cat: 'Bedroom', w: 90, h: 200, color: '#9575cd',
    shape: (w, h) => [R(0, 0, w, h, 'white', 4), R(8, 8, w - 16, 38, 'light', 6), R(0, h * 0.3, w, h * 0.7, 'main', 4)],
  },
  {
    type: 'nightstand', name: 'Nightstand', cat: 'Bedroom', w: 45, h: 40, color: '#a1887f',
    shape: (w, h) => [R(0, 0, w, h, 'main', 3), C(w / 2, h / 2, Math.min(w, h) * 0.2, 'light')],
  },
  {
    type: 'wardrobe', name: 'Wardrobe', cat: 'Bedroom', w: 150, h: 60, color: '#bcaaa4',
    shape: (w, h) => [R(0, 0, w, h, 'main'), L(w / 2, 0, w / 2, h), L(4, h / 2, w - 4, h / 2)],
  },
  {
    type: 'desk', name: 'Desk + chair', cat: 'Bedroom', w: 120, h: 105, color: '#90a4ae',
    shape: (w, h) => [C(w / 2, h - 24, 22, 'light'), R(0, 0, w, 60, 'main', 3)],
  },
  {
    type: 'counter', name: 'Counter', cat: 'Kitchen', w: 240, h: 60, color: '#b0bec5',
    shape: (w, h) => [R(0, 0, w, h, 'light'), L(0, h - 6, w, h - 6)],
  },
  {
    type: 'stove', name: 'Stove', cat: 'Kitchen', w: 60, h: 60, color: '#455a64',
    shape: (w, h) => [R(0, 0, w, h, 'light'), C(w * 0.3, h * 0.3, w * 0.13), C(w * 0.7, h * 0.3, w * 0.13), C(w * 0.3, h * 0.7, w * 0.13), C(w * 0.7, h * 0.7, w * 0.13)],
  },
  {
    type: 'fridge', name: 'Fridge', cat: 'Kitchen', w: 70, h: 70, color: '#90a4ae',
    shape: (w, h) => [R(0, 0, w, h, 'main', 3), R(5, 5, w - 10, h - 16, 'light', 2)],
  },
  {
    type: 'kitchen-sink', name: 'Kitchen sink', cat: 'Kitchen', w: 80, h: 60, color: '#90a4ae',
    shape: (w, h) => [R(0, 0, w, h, 'light'), R(8, 8, w - 16, h - 16, 'white', 6), C(w / 2, h / 2, 3, 'dark')],
  },
  {
    type: 'toilet', name: 'Toilet', cat: 'Bathroom', w: 40, h: 70, color: '#90caf9',
    shape: (w, h) => [R(0, 0, w, h * 0.27, 'light', 3), { k: 'ellipse', cx: w / 2, cy: h * 0.6, rx: w / 2 - 1, ry: h * 0.38, f: 'white' }, { k: 'ellipse', cx: w / 2, cy: h * 0.62, rx: w / 3, ry: h * 0.26, f: 'light' }],
  },
  {
    type: 'basin', name: 'Wash basin', cat: 'Bathroom', w: 60, h: 45, color: '#90caf9',
    shape: (w, h) => [R(0, 0, w, h, 'white', 4), { k: 'ellipse', cx: w / 2, cy: h * 0.55, rx: w * 0.35, ry: h * 0.32, f: 'light' }],
  },
  {
    type: 'bathtub', name: 'Bathtub', cat: 'Bathroom', w: 170, h: 80, color: '#90caf9',
    shape: (w, h) => [R(0, 0, w, h, 'white', 6), R(8, 8, w - 16, h - 16, 'light', h * 0.35), C(w - 22, h / 2, 3, 'dark')],
  },
  {
    type: 'shower', name: 'Shower', cat: 'Bathroom', w: 90, h: 90, color: '#90caf9',
    shape: (w, h) => [R(0, 0, w, h, 'light'), L(0, 0, w, h), L(w, 0, 0, h), C(w / 2, h / 2, 4, 'dark')],
  },
  {
    type: 'stairs', name: 'Stairs', cat: 'Other', w: 100, h: 280, color: '#bdbdbd',
    shape: (w, h) => {
      const out: Prim[] = [R(0, 0, w, h, 'light')];
      for (let y = 28; y < h; y += 28) out.push(L(0, y, w, y));
      out.push(L(w / 2, h - 10, w / 2, 20), L(w / 2, 20, w / 2 - 12, 40), L(w / 2, 20, w / 2 + 12, 40));
      return out;
    },
  },
  {
    type: 'column', name: 'Column', cat: 'Other', w: 30, h: 30, color: '#424242',
    shape: (w, h) => [R(0, 0, w, h, 'main')],
  },
  {
    type: 'box', name: 'Generic box', cat: 'Other', w: 100, h: 60, color: '#ffb74d',
    shape: (w, h) => [R(0, 0, w, h, 'main', 4)],
  },
];

export const LIB_BY_TYPE: Record<string, ItemDef> = Object.fromEntries(LIBRARY.map((d) => [d.type, d]));

/** Sample an arc as a polyline (degrees, screen coordinates: y down). */
export function arcPoints(cx: number, cy: number, r: number, a0: number, a1: number, n = 24): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

export function ellipsePoints(cx: number, cy: number, rx: number, ry: number, n = 32): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return pts;
}
