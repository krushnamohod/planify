/**
 * Floor-plan raster → vector detection. Pure functions, no DOM, so it runs in
 * the browser or in Node for tests.
 *
 * Pipeline:
 *  1. Greyscale + Otsu threshold → dark pixel mask
 *  2. Estimate wall thickness from cross-section run lengths
 *  3. Keep only "thick" dark pixels (removes text, furniture, dimension lines)
 *  4. Extract horizontal / vertical wall bands → centre-line wall segments
 *  5. Snap wall ends to the centre-lines of perpendicular walls
 *  6. Bridge gaps at free wall ends → doors / windows / openings
 *  7. Flood fill the closed wall mask → rooms, traced into polygons
 */
import type { Pt } from './types';

export interface RawImage { width: number; height: number; data: ArrayLike<number> }
export interface DetectOptions { thickness?: number }
export interface DWall { x1: number; y1: number; x2: number; y2: number; t: number }
export interface DOpening { x: number; y: number; width: number; t: number; horizontal: boolean; kind: 'door' | 'window' | 'opening' }
export interface DetectResult { width: number; height: number; thickness: number; walls: DWall[]; rooms: Pt[][]; openings: DOpening[] }

interface Seg { horiz: boolean; c: number; a0: number; a1: number; t: number; e0: number; e1: number; j0: boolean; j1: boolean }
interface Band { l0: number; l1: number; a0: number; a1: number; hit: boolean }

function otsu(hist: Uint32Array, total: number): number {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, max = 0, thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > max) { max = between; thr = t; }
  }
  return thr;
}

function runLengths(m: Uint8Array, W: number, H: number, horiz: boolean): Uint16Array {
  const out = new Uint16Array(W * H);
  const lines = horiz ? H : W, len = horiz ? W : H;
  for (let l = 0; l < lines; l++) {
    let s = -1;
    for (let a = 0; a <= len; a++) {
      const on = a < len && m[horiz ? l * W + a : a * W + l];
      if (on && s < 0) s = a;
      else if (!on && s >= 0) {
        const r = Math.min(a - s, 65535);
        for (let b = s; b < a; b++) out[horiz ? l * W + b : b * W + l] = r;
        s = -1;
      }
    }
  }
  return out;
}

function estimateThickness(dark: Uint8Array, hrun: Uint16Array, vrun: Uint16Array, W: number, H: number): number {
  const maxT = Math.max(8, Math.round(Math.min(W, H) / 10));
  const hist = new Float64Array(maxT + 2);
  const scan = (horiz: boolean) => {
    const lines = horiz ? H : W, len = horiz ? W : H;
    const perp = horiz ? vrun : hrun;
    for (let l = 0; l < lines; l++) {
      let s = -1;
      for (let a = 0; a <= len; a++) {
        const on = a < len && dark[horiz ? l * W + a : a * W + l];
        if (on && s < 0) s = a;
        else if (!on && s >= 0) {
          const r = a - s;
          if (r >= 3 && r <= maxT) {
            const mid = (s + a) >> 1;
            const idx = horiz ? l * W + mid : mid * W + l;
            if (perp[idx] >= 3 * r) hist[r] += r; // weight by pixel mass
          }
          s = -1;
        }
      }
    }
  };
  scan(true);
  scan(false);
  let best = 0, bestV = 0;
  for (let r = 3; r <= maxT; r++) {
    const v = hist[r] + 0.5 * (hist[r - 1] + hist[r + 1]);
    if (v > bestV) { bestV = v; best = r; }
  }
  return best || 4;
}

function extractBands(mask: Uint8Array, W: number, H: number, horiz: boolean, minLen: number, tol: number): Band[] {
  const lines = horiz ? H : W, len = horiz ? W : H;
  let open: Band[] = [];
  const done: Band[] = [];
  for (let l = 0; l <= lines; l++) {
    const runs: [number, number][] = [];
    if (l < lines) {
      let s = -1;
      for (let a = 0; a <= len; a++) {
        const on = a < len && mask[horiz ? l * W + a : a * W + l];
        if (on && s < 0) s = a;
        else if (!on && s >= 0) { if (a - s >= minLen) runs.push([s, a - 1]); s = -1; }
      }
    }
    for (const o of open) o.hit = false;
    const next: Band[] = [];
    for (const [s, e] of runs) {
      let best: Band | null = null, bd = Infinity;
      for (const o of open) {
        if (o.hit) continue;
        const d0 = Math.abs(o.a0 - s), d1 = Math.abs(o.a1 - e);
        if (d0 <= tol && d1 <= tol && d0 + d1 < bd) { bd = d0 + d1; best = o; }
      }
      if (best) {
        best.hit = true; best.l1 = l;
        best.a0 = Math.min(best.a0, s); best.a1 = Math.max(best.a1, e);
        next.push(best);
      } else next.push({ l0: l, l1: l, a0: s, a1: e, hit: true });
    }
    for (const o of open) if (!o.hit) done.push(o);
    open = next;
  }
  return done;
}

function mergeCollinear(segs: Seg[], tol: number): Seg[] {
  segs.sort((p, q) => (p.horiz === q.horiz ? p.c - q.c || p.a0 - q.a0 : p.horiz ? -1 : 1));
  const out: Seg[] = [];
  for (const s of segs) {
    const r = out.find((o) => o.horiz === s.horiz && Math.abs(o.c - s.c) <= tol && Math.abs(o.t - s.t) <= tol * 2 && s.a0 <= o.a1 + tol && s.a1 >= o.a0 - tol);
    if (r) {
      const lr = r.a1 - r.a0, ls = s.a1 - s.a0;
      r.c = (r.c * lr + s.c * ls) / (lr + ls);
      r.t = Math.max(r.t, s.t);
      r.a0 = Math.min(r.a0, s.a0);
      r.a1 = Math.max(r.a1, s.a1);
    } else out.push({ ...s });
  }
  return out;
}

function fillRect(m: Uint8Array, W: number, H: number, x0: number, y0: number, x1: number, y1: number) {
  const ax = Math.max(0, Math.round(x0)), bx = Math.min(W, Math.round(x1));
  const ay = Math.max(0, Math.round(y0)), by = Math.min(H, Math.round(y1));
  for (let y = ay; y < by; y++) m.fill(1, y * W + ax, y * W + Math.max(ax, bx));
}

function simplifyRect(pts: Pt[], eps: number): Pt[] {
  // Douglas–Peucker on a closed ring
  if (pts.length < 4) return pts;
  const dp = (a: number, b: number, keep: Uint8Array) => {
    let max = 0, idx = -1;
    const [x1, y1] = pts[a], [x2, y2] = pts[b];
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + x2 * y1 - y2 * x1) / L;
      if (d > max) { max = d; idx = i; }
    }
    if (max > eps && idx >= 0) { keep[idx] = 1; dp(a, idx, keep); dp(idx, b, keep); }
  };
  // split the ring at the point farthest from pts[0]
  let far = 0, fd = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
    if (d > fd) { fd = d; far = i; }
  }
  const ring = [...pts, pts[0]];
  const keep = new Uint8Array(ring.length);
  keep[0] = keep[far] = keep[ring.length - 1] = 1;
  const saved = pts;
  pts = ring;
  dp(0, far, keep);
  dp(far, ring.length - 1, keep);
  pts = saved;
  return ring.filter((_, i) => keep[i] && i < ring.length - 1);
}

function removeCollinear(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (cross !== 0) out.push(b);
  }
  return out;
}

export function detectPlan(img: RawImage, opts: DetectOptions = {}): DetectResult {
  const { width: W, height: H, data } = img;
  const N = W * H;

  // 1. threshold
  const lum = new Uint8Array(N);
  const hist = new Uint32Array(256);
  for (let i = 0; i < N; i++) {
    const a = data[i * 4 + 3];
    const v = a < 128 ? 255 : Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
    lum[i] = v;
    hist[v]++;
  }
  const thr = Math.min(160, Math.max(60, otsu(hist, N)));
  const dark = new Uint8Array(N);
  for (let i = 0; i < N; i++) dark[i] = lum[i] <= thr ? 1 : 0;

  // 2. thickness
  let hrun = runLengths(dark, W, H, true);
  let vrun = runLengths(dark, W, H, false);
  const T = opts.thickness && opts.thickness > 0 ? opts.thickness : estimateThickness(dark, hrun, vrun, W, H);
  const minT = Math.max(2, Math.round(T * 0.6));

  // 3. thick mask
  const thick = new Uint8Array(N);
  for (let i = 0; i < N; i++) thick[i] = dark[i] && hrun[i] >= minT && vrun[i] >= minT ? 1 : 0;
  hrun = vrun = new Uint16Array(0); // free

  // 4. bands → segments
  const minLen = Math.max(8, Math.round(T * 2.2));
  const tol = Math.max(2, Math.round(T * 0.5));
  const maxWallT = T * 4 + 2;
  let segs: Seg[] = [];
  for (const horiz of [true, false]) {
    for (const b of extractBands(thick, W, H, horiz, minLen, tol)) {
      const t = b.l1 - b.l0 + 1, L = b.a1 - b.a0 + 1;
      if (t < minT || t > maxWallT || L < minLen || L < 1.5 * t) continue;
      segs.push({ horiz, c: (b.l0 + b.l1 + 1) / 2, a0: b.a0, a1: b.a1 + 1, t, e0: 0, e1: 0, j0: false, j1: false });
    }
  }
  segs = mergeCollinear(segs, tol);

  // 5. joins
  const jt = Math.max(2, T * 0.6);
  for (const s of segs) {
    for (const end of [0, 1] as const) {
      const e = end === 0 ? s.a0 : s.a1;
      let best: Seg | null = null, bd = Infinity;
      for (const p of segs) {
        if (p.horiz === s.horiz) continue;
        if (e >= p.c - p.t / 2 - jt && e <= p.c + p.t / 2 + jt && s.c >= p.a0 - jt && s.c <= p.a1 + jt) {
          const d = Math.abs(e - p.c);
          if (d < bd) { bd = d; best = p; }
        }
      }
      if (end === 0) { s.j0 = !!best; s.e0 = best ? best.c : s.a0 + s.t / 2; }
      else { s.j1 = !!best; s.e1 = best ? best.c : s.a1 - s.t / 2; }
    }
  }
  segs = segs.filter((s) => s.e1 - s.e0 > s.t * 0.5);

  // 6. wall mask + gap bridging
  const mask = new Uint8Array(N);
  const rasterSeg = (s: Seg) => {
    const a0 = s.e0 - s.t / 2, a1 = s.e1 + s.t / 2, c0 = s.c - s.t / 2, c1 = s.c + s.t / 2;
    if (s.horiz) fillRect(mask, W, H, a0, c0, a1, c1);
    else fillRect(mask, W, H, c0, a0, c1, a1);
  };
  segs.forEach(rasterSeg);

  const openings: DOpening[] = [];
  const maxGap = T * 11;
  const minDoor = T * 2.5;
  const at = (s: Seg, a: number, c: number) => (s.horiz ? mask[c * W + a] : mask[a * W + c]);
  const bridges: Seg[] = [];
  for (const s of segs) {
    for (const end of [0, 1] as const) {
      if (end === 0 ? s.j0 : s.j1) continue;
      const len = s.horiz ? W : H;
      const cs = [Math.round(s.c), Math.round(s.c - s.t / 4), Math.round(s.c + s.t / 4)].filter((c) => c >= 0 && c < (s.horiz ? H : W));
      const E = end === 0 ? s.e0 - s.t / 2 : s.e1 + s.t / 2;
      let hit = -1;
      for (let k = 1; k <= maxGap; k++) {
        const a = end === 0 ? Math.round(E) - k : Math.round(E) + k - 1;
        if (a < 0 || a >= len) break;
        if (cs.some((c) => at(s, a, c))) { hit = a; break; }
      }
      if (hit < 0) continue;
      const g0 = end === 0 ? hit + 1 : E;
      const g1 = end === 0 ? E : hit;
      const gap = g1 - g0;
      if (gap <= 0) continue;
      bridges.push({ ...s, e0: g0 + s.t / 2, e1: g1 - s.t / 2, a0: g0, a1: g1 });
      if (gap < minDoor) continue;
      // classify: windows have thin parallel lines inside the gap
      let darkN = 0, tot = 0;
      for (let a = Math.ceil(g0); a < Math.floor(g1); a++)
        for (let c = Math.round(s.c - s.t / 2); c < Math.round(s.c + s.t / 2); c++) {
          if (c < 0 || c >= (s.horiz ? H : W)) continue;
          tot++;
          darkN += s.horiz ? dark[c * W + a] : dark[a * W + c];
        }
      const frac = tot ? darkN / tot : 0;
      const kind: DOpening['kind'] = frac > 0.12 ? 'window' : gap <= T * 7.5 ? 'door' : 'opening';
      const mid = (g0 + g1) / 2;
      const o: DOpening = { x: s.horiz ? mid : s.c, y: s.horiz ? s.c : mid, width: gap, t: s.t, horizontal: s.horiz, kind };
      if (!openings.some((q) => Math.hypot(q.x - o.x, q.y - o.y) < T * 1.5)) openings.push(o);
    }
  }
  bridges.forEach((b) => {
    const c0 = b.c - b.t / 2, c1 = b.c + b.t / 2;
    if (b.horiz) fillRect(mask, W, H, b.a0, c0, b.a1, c1);
    else fillRect(mask, W, H, c0, b.a0, c1, b.a1);
  });

  // 7. rooms
  const lab = new Int32Array(N);
  for (let i = 0; i < N; i++) if (mask[i]) lab[i] = -1;
  const stack = new Int32Array(N);
  const comps: { area: number; border: boolean }[] = [{ area: 0, border: true }];
  for (let i = 0; i < N; i++) {
    if (lab[i] !== 0) continue;
    const id = comps.length;
    const comp = { area: 0, border: false };
    comps.push(comp);
    let sp = 0;
    stack[sp++] = i;
    lab[i] = id;
    while (sp) {
      const p = stack[--sp];
      comp.area++;
      const x = p % W, y = (p - x) / W;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) comp.border = true;
      if (x > 0 && lab[p - 1] === 0) { lab[p - 1] = id; stack[sp++] = p - 1; }
      if (x < W - 1 && lab[p + 1] === 0) { lab[p + 1] = id; stack[sp++] = p + 1; }
      if (y > 0 && lab[p - W] === 0) { lab[p - W] = id; stack[sp++] = p - W; }
      if (y < H - 1 && lab[p + W] === 0) { lab[p + W] = id; stack[sp++] = p + W; }
    }
  }
  const minArea = 20 * T * T;
  const roomIds = new Map<number, Map<number, number[]>>();
  comps.forEach((c, id) => { if (id > 0 && !c.border && c.area >= minArea) roomIds.set(id, new Map()); });
  const VW = W + 1;
  const addEdge = (m: Map<number, number[]>, a: number, b: number) => {
    const arr = m.get(a);
    if (arr) arr.push(b); else m.set(a, [b]);
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const id = lab[y * W + x];
      const m = roomIds.get(id);
      if (!m) continue;
      if (y === 0 || lab[(y - 1) * W + x] !== id) addEdge(m, y * VW + x, y * VW + x + 1);
      if (x === W - 1 || lab[y * W + x + 1] !== id) addEdge(m, y * VW + x + 1, (y + 1) * VW + x + 1);
      if (y === H - 1 || lab[(y + 1) * W + x] !== id) addEdge(m, (y + 1) * VW + x + 1, (y + 1) * VW + x);
      if (x === 0 || lab[y * W + x - 1] !== id) addEdge(m, (y + 1) * VW + x, y * VW + x);
    }
  }
  const rooms: Pt[][] = [];
  for (const m of roomIds.values()) {
    let bestLoop: Pt[] = [], bestA = 0;
    for (const [start, arr] of m) {
      while (arr.length) {
        const loop: Pt[] = [[start % VW, Math.floor(start / VW)]];
        let cur = arr.pop()!;
        let guard = 0;
        while (cur !== start && guard++ < 1e6) {
          loop.push([cur % VW, Math.floor(cur / VW)]);
          const nx = m.get(cur);
          if (!nx || !nx.length) break;
          cur = nx.pop()!;
        }
        let a = 0;
        for (let i = 0; i < loop.length; i++) {
          const p = loop[i], q = loop[(i + 1) % loop.length];
          a += p[0] * q[1] - q[0] * p[1];
        }
        if (Math.abs(a) > bestA) { bestA = Math.abs(a); bestLoop = loop; }
      }
    }
    const poly = simplifyRect(removeCollinear(bestLoop), 1.2);
    if (poly.length >= 3) rooms.push(poly);
  }

  const walls: DWall[] = segs.map((s) =>
    s.horiz ? { x1: s.e0, y1: s.c, x2: s.e1, y2: s.c, t: s.t } : { x1: s.c, y1: s.e0, x2: s.c, y2: s.e1, t: s.t },
  );
  return { width: W, height: H, thickness: T, walls, rooms, openings };
}
