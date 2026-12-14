/** Plan → three.js scene. Works in cm; the caller scales the group to metres. */
import * as THREE from 'three';
import type { Item, Plan, Pt } from './types';
import { itemToWorld, mix } from './geom';
import { LIB_BY_TYPE } from './library';

export const WALL_SIDE = '#f2efe9';

class Mats {
  private cache = new Map<string, THREE.Material>();
  get(color: string, opts: { opacity?: number; rough?: number } = {}): THREE.Material {
    const key = `${color}|${opts.opacity ?? 1}|${opts.rough ?? 0.8}`;
    let m = this.cache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color, roughness: opts.rough ?? 0.8, metalness: 0,
        transparent: opts.opacity !== undefined && opts.opacity < 1, opacity: opts.opacity ?? 1,
      });
      this.cache.set(key, m);
    }
    return m;
  }
}

const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 28);
const sphGeo = new THREE.SphereGeometry(1, 20, 14);

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

/** Builders work in item-local coordinates: x across, y (plan) → z (3D) depth, z up. Origin = item top-left. */
class B {
  g: THREE.Group;
  mats: Mats;
  constructor(g: THREE.Group, mats: Mats) { this.g = g; this.mats = mats; }
  box(x: number, y: number, w: number, d: number, z0: number, z1: number, color: string, opacity?: number) {
    if (w <= 0 || d <= 0 || z1 <= z0) return;
    const m = mesh(new THREE.BoxGeometry(w, z1 - z0, d), this.mats.get(color, { opacity }), opacity === undefined);
    m.position.set(x + w / 2, (z0 + z1) / 2, y + d / 2);
    this.g.add(m);
  }
  cyl(cx: number, cy: number, rx: number, ry: number, z0: number, z1: number, color: string) {
    if (z1 <= z0) return;
    const m = mesh(cylGeo, this.mats.get(color));
    m.scale.set(rx, z1 - z0, ry);
    m.position.set(cx, (z0 + z1) / 2, cy);
    this.g.add(m);
  }
  sphere(cx: number, cy: number, z: number, rx: number, rz: number, ry: number, color: string) {
    const m = mesh(sphGeo, this.mats.get(color, { rough: 0.95 }));
    m.scale.set(rx, rz, ry);
    m.position.set(cx, z, cy);
    this.g.add(m);
  }
  table(x: number, y: number, w: number, d: number, H: number, color: string, round = false) {
    if (round) {
      this.cyl(x + w / 2, y + d / 2, w / 2, d / 2, H - 4, H, color);
      this.cyl(x + w / 2, y + d / 2, 5, 5, 0, H - 4, mix(color, '#000000', 0.3));
      return;
    }
    this.box(x, y, w, d, H - 4, H, color);
    const leg = mix(color, '#000000', 0.25);
    for (const [lx, ly] of [[x + 3, y + 3], [x + w - 7, y + 3], [x + 3, y + d - 7], [x + w - 7, y + d - 7]]) this.box(lx, ly, 4, 4, 0, H - 4, leg);
  }
  /** chair with its back on the side farthest from (cx, cy) */
  chair(x: number, y: number, w: number, d: number, cx: number, cy: number, color: string) {
    const legC = mix(color, '#000000', 0.35);
    for (const [lx, ly] of [[x + 2, y + 2], [x + w - 5, y + 2], [x + 2, y + d - 5], [x + w - 5, y + d - 5]]) this.box(lx, ly, 3, 3, 0, 42, legC);
    this.box(x, y, w, d, 42, 47, color);
    const dx = x + w / 2 - cx, dy = y + d / 2 - cy;
    if (Math.abs(dx) > Math.abs(dy)) this.box(dx > 0 ? x + w - 4 : x, y, 4, d, 47, 90, color);
    else this.box(x, dy > 0 ? y + d - 4 : y, w, 4, 47, 90, color);
  }
}

const HEIGHTS: Record<string, number> = {
  counter: 90, stove: 92, fridge: 180, 'kitchen-sink': 90, toilet: 42, basin: 85, bathtub: 55,
  shower: 4, wardrobe: 210, box: 60, nightstand: 50, tv: 50, 'coffee-table': 42,
};

function nearestWallT(plan: Plan, p: Pt): number {
  let best = 12, bd = 40;
  for (const w of plan.walls) {
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - w.x1) * dx + (p[1] - w.y1) * dy) / L2));
    const d = Math.hypot(p[0] - (w.x1 + t * dx), p[1] - (w.y1 + t * dy));
    if (d < bd) { bd = d; best = w.t; }
  }
  return best;
}

function buildItem(b: B, it: Item, plan: Plan, wallH: number) {
  const { w, h, color } = it;
  const light = mix(color, '#ffffff', 0.55), dark = mix(color, '#000000', 0.35);
  const def = LIB_BY_TYPE[it.type];
  const wallC = WALL_SIDE;
  const doorH = Math.min(210, wallH);
  switch (it.type) {
    case 'door': {
      const t = nearestWallT(plan, itemToWorld(it, w / 2, 0));
      b.box(0, 0, 4, w, 0, doorH, color);
      b.box(0, -t / 2, w, t, doorH, wallH, wallC);
      return;
    }
    case 'double-door': {
      const t = nearestWallT(plan, itemToWorld(it, w / 2, 0));
      const leaf = Math.min(h, w / 2);
      b.box(0, 0, 4, leaf, 0, doorH, color);
      b.box(w - 4, 0, 4, leaf, 0, doorH, color);
      b.box(0, -t / 2, w, t, doorH, wallH, wallC);
      return;
    }
    case 'window': {
      const t = Math.max(h, nearestWallT(plan, itemToWorld(it, w / 2, h / 2)));
      const y0 = h / 2 - t / 2;
      const sill = Math.min(90, wallH), top = Math.min(210, wallH);
      b.box(0, y0, w, t, 0, sill, wallC);
      b.box(0, y0, w, t, top, wallH, wallC);
      b.box(0, h / 2 - 1, w, 2, sill, top, '#9fd3ff', 0.35);
      b.box(0, h / 2 - 3, 4, 6, sill, top, '#ffffff');
      b.box(w - 4, h / 2 - 3, 4, 6, sill, top, '#ffffff');
      b.box(w / 2 - 2, h / 2 - 3, 4, 6, sill, top, '#ffffff');
      return;
    }
    case 'sofa':
    case 'armchair': {
      const arm = Math.min(18, w * 0.2);
      b.box(0, 0, w, h, 0, 40, color);
      b.box(0, 0, w, 20, 40, 82, color);
      b.box(0, 0, arm, h, 40, 62, color);
      b.box(w - arm, 0, arm, h, 40, 62, color);
      if (it.type === 'sofa') {
        b.box(arm, 20, (w - 2 * arm) / 2 - 1, h - 22, 40, 50, light);
        b.box(w / 2 + 1, 20, (w - 2 * arm) / 2 - 1, h - 22, 40, 50, light);
      } else b.box(arm, 20, w - 2 * arm, h - 22, 40, 50, light);
      return;
    }
    case 'bed-double':
    case 'bed-single': {
      b.box(0, 0, w, h, 0, 30, '#b39c86');
      b.box(0, 0, w, 6, 0, 105, '#8d7660');
      b.box(3, 6, w - 6, h - 9, 30, 52, '#fafafa');
      b.box(1, h * 0.3, w - 2, h * 0.7 - 1, 30, 55, color);
      if (it.type === 'bed-double') {
        b.box(10, 12, w / 2 - 15, 38, 52, 62, light);
        b.box(w / 2 + 5, 12, w / 2 - 15, 38, 52, 62, light);
      } else b.box(10, 12, w - 20, 38, 52, 62, light);
      return;
    }
    case 'dining-table':
    case 'round-table': {
      for (const p of def.shape(w, h)) {
        if (p.k === 'rect' && p.f === 'light') b.chair(p.x, p.y, p.w, p.h, w / 2, h / 2, light);
        else if (p.k === 'rect') b.table(p.x, p.y, p.w, p.h, 75, color);
        else if (p.k === 'circle') b.table(p.cx - p.r, p.cy - p.r, p.r * 2, p.r * 2, 75, color, true);
      }
      return;
    }
    case 'desk':
      b.table(0, 0, w, 60, 75, color);
      b.cyl(w / 2, h - 24, 22, 22, 40, 47, light);
      b.cyl(w / 2, h - 24, 3, 3, 0, 40, dark);
      return;
    case 'coffee-table':
      b.table(0, 0, w, h, 42, color);
      return;
    case 'plant':
      b.cyl(w / 2, h / 2, w * 0.28, h * 0.28, 0, 35, '#a1887f');
      b.sphere(w / 2, h / 2, 75, w * 0.48, 45, h * 0.48, color);
      return;
    case 'rug':
      b.box(0, 0, w, h, 0, 1, light);
      return;
    case 'column':
      b.box(0, 0, w, h, 0, wallH, color);
      return;
    case 'tv':
      b.box(0, 0, w, h, 0, 50, light);
      b.box(w * 0.1, h * 0.45, w * 0.8, 4, 58, 58 + w * 0.8 * 0.56, '#1c1f24');
      b.box(w / 2 - 10, h * 0.4, 20, 8, 50, 58, '#1c1f24');
      return;
    case 'stairs': {
      const n = Math.max(2, Math.floor(h / 28));
      const step = h / n;
      for (let i = 0; i < n; i++) b.box(0, h - (i + 1) * step, w, step, 0, ((i + 1) * wallH) / n, i % 2 ? light : color);
      return;
    }
  }
  // generic: extrude each filled primitive, stacking details slightly higher
  const H = HEIGHTS[it.type] ?? 60;
  const prims = (def?.shape(w, h) ?? [{ k: 'rect' as const, x: 0, y: 0, w, h, f: 'main' as const }]).filter((p) => 'f' in p && p.f !== 'none');
  prims.forEach((p, i) => {
    const top = H + i * 1.5;
    const f = 'f' in p ? p.f : 'main';
    const c = f === 'light' ? light : f === 'dark' ? dark : f === 'white' ? '#fafafa' : color;
    if (p.k === 'rect') b.box(p.x, p.y, p.w, p.h, 0, top, c);
    else if (p.k === 'circle') b.cyl(p.cx, p.cy, p.r, p.r, 0, top, c);
    else if (p.k === 'ellipse') b.cyl(p.cx, p.cy, p.rx, p.ry, 0, top, c);
  });
}

export function buildPlanGroup(plan: Plan, wallH: number): THREE.Group {
  const root = new THREE.Group();
  const mats = new Mats();

  for (const r of plan.rooms) {
    if (r.points.length < 3) continue;
    const shape = new THREE.Shape(r.points.map(([x, y]) => new THREE.Vector2(x, -y)));
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    const m = mesh(geo, new THREE.MeshStandardMaterial({ color: r.color, roughness: 0.9, side: THREE.DoubleSide }), false);
    m.position.y = 0.6;
    root.add(m);
  }

  for (const w of plan.walls) {
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L = Math.hypot(dx, dy);
    if (L < 0.5 && w.t < 0.5) continue;
    const side = mats.get(w.color || WALL_SIDE, { rough: 0.95 });
    const top = mats.get(w.color || plan.wallColor);
    const m = mesh(new THREE.BoxGeometry(L + w.t, wallH, w.t), [side, side, top, side, side, side]);
    m.position.set((w.x1 + w.x2) / 2, wallH / 2, (w.y1 + w.y2) / 2);
    m.rotation.y = -Math.atan2(dy, dx);
    root.add(m);
  }

  for (const it of plan.items) {
    const outer = new THREE.Group();
    const inner = new THREE.Group();
    inner.position.set(-it.w / 2, 0, -it.h / 2);
    buildItem(new B(inner, mats), it, plan, wallH);
    outer.add(inner);
    outer.position.set(it.x, 0, it.y);
    outer.rotation.y = (-it.rot * Math.PI) / 180;
    root.add(outer);
  }
  return root;
}

export function disposeGroup(g: THREE.Object3D) {
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      if (o.geometry !== cylGeo && o.geometry !== sphGeo) o.geometry.dispose();
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: THREE.Material) => m.dispose());
    }
  });
}
