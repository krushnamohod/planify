import type { Item, Plan, Pt } from './types';

export const uid = () => Math.random().toString(36).slice(2, 8);

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Local item point (origin = item's top-left before rotation) to world. */
export function itemToWorld(it: Item, lx: number, ly: number): Pt {
  const a = (it.rot * Math.PI) / 180;
  const cx = lx - it.w / 2;
  const cy = ly - it.h / 2;
  return [it.x + cx * Math.cos(a) - cy * Math.sin(a), it.y + cx * Math.sin(a) + cy * Math.cos(a)];
}

/** World point to item-centred local coordinates. */
export function worldToItemCentre(it: Item, p: Pt): Pt {
  const a = (it.rot * Math.PI) / 180;
  const dx = p[0] - it.x;
  const dy = p[1] - it.y;
  return [dx * Math.cos(a) + dy * Math.sin(a), -dx * Math.sin(a) + dy * Math.cos(a)];
}

export function polygonArea(pts: Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

export function pointInPolygon(p: Pt, pts: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A label position that lies inside the polygon (centroid, falling back to a scan). */
export function labelPoint(pts: Pt[]): Pt {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    const f = x1 * y2 - x2 * y1;
    a += f;
    cx += (x1 + x2) * f;
    cy += (y1 + y2) * f;
  }
  if (Math.abs(a) < 1e-6) return pts[0] ?? [0, 0];
  const c: Pt = [cx / (3 * a), cy / (3 * a)];
  if (pointInPolygon(c, pts)) return c;
  // scan a horizontal line through the centroid for the widest inside span
  const xs: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    if ((y1 > c[1]) !== (y2 > c[1])) xs.push(x1 + ((c[1] - y1) * (x2 - x1)) / (y2 - y1));
  }
  xs.sort((p, q) => p - q);
  let best: Pt = c, bw = -1;
  for (let i = 0; i + 1 < xs.length; i += 2) {
    if (xs[i + 1] - xs[i] > bw) { bw = xs[i + 1] - xs[i]; best = [(xs[i] + xs[i + 1]) / 2, c[1]]; }
  }
  return best;
}

export function planBounds(plan: Plan): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x: number, y: number, pad = 0) => {
    x0 = Math.min(x0, x - pad); y0 = Math.min(y0, y - pad);
    x1 = Math.max(x1, x + pad); y1 = Math.max(y1, y + pad);
  };
  for (const w of plan.walls) { add(w.x1, w.y1, w.t); add(w.x2, w.y2, w.t); }
  for (const r of plan.rooms) for (const p of r.points) add(p[0], p[1]);
  for (const it of plan.items) add(it.x, it.y, Math.max(it.w, it.h) / 2);
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function mix(hex: string, other: string, t: number): string {
  const a = hexToRgb(hex), b = hexToRgb(other);
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * t));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}

export const ROOM_COLORS = ['#fde2c4', '#d6ecd2', '#d4e4f7', '#f6d6e4', '#efe6c8', '#dcd6f2', '#cfe9ec', '#f3dcc9'];

export function emptyPlan(): Plan {
  return { version: 1, name: 'Untitled plan', walls: [], rooms: [], items: [], wallColor: '#2b2d31', bgColor: '#ffffff' };
}
