/** Minimal AutoCAD R12 ASCII DXF writer: opens in AutoCAD, LibreCAD, DraftSight, FreeCAD, QCAD, etc. Units: cm. */
import type { Plan, Pt } from './types';
import { itemToWorld, labelPoint, polygonArea } from './geom';
import { LIB_BY_TYPE, arcPoints, ellipsePoints } from './library';

const LAYERS: [string, number][] = [
  ['WALLS', 7],
  ['ROOMS', 3],
  ['ROOM_LABELS', 2],
  ['OPENINGS', 1],
  ['FURNITURE', 5],
];

export function planToDxf(plan: Plan): string {
  const o: string[] = [];
  const g = (code: number, v: string | number) => o.push(String(code), typeof v === 'number' ? fmt(v) : v);
  const fmt = (n: number) => (Math.round(n * 1000) / 1000).toString();
  const Y = (y: number) => -y; // DXF is y-up

  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1009');
  g(9, '$INSUNITS'); g(70, 5);
  g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 1);
  g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, 0);
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, LAYERS.length);
  for (const [name, color] of LAYERS) { g(0, 'LAYER'); g(2, name); g(70, 0); g(62, color); g(6, 'CONTINUOUS'); }
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'ENTITIES');
  const poly = (layer: string, pts: Pt[], closed: boolean) => {
    if (pts.length < 2) return;
    g(0, 'POLYLINE'); g(8, layer); g(66, 1); g(70, closed ? 1 : 0); g(10, 0); g(20, 0); g(30, 0);
    for (const [x, y] of pts) { g(0, 'VERTEX'); g(8, layer); g(10, x); g(20, Y(y)); g(30, 0); }
    g(0, 'SEQEND'); g(8, layer);
  };
  const line = (layer: string, a: Pt, b: Pt) => { g(0, 'LINE'); g(8, layer); g(10, a[0]); g(20, Y(a[1])); g(30, 0); g(11, b[0]); g(21, Y(b[1])); g(31, 0); };
  const text = (layer: string, p: Pt, h: number, s: string) => {
    g(0, 'TEXT'); g(8, layer); g(10, p[0]); g(20, Y(p[1])); g(30, 0); g(40, h); g(1, s.replace(/[\r\n]/g, ' '));
    g(72, 1); g(11, p[0]); g(21, Y(p[1])); g(31, 0); g(73, 2);
  };

  for (const r of plan.rooms) {
    poly('ROOMS', r.points, true);
    const c = labelPoint(r.points);
    text('ROOM_LABELS', [c[0], c[1] - 14], 20, r.name);
    text('ROOM_LABELS', [c[0], c[1] + 14], 14, `${(polygonArea(r.points) / 10000).toFixed(2)} m2`);
  }

  for (const w of plan.walls) {
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L = Math.hypot(dx, dy) || 1;
    const ux = dx / L, uy = dy / L, nx = -uy * (w.t / 2), ny = ux * (w.t / 2);
    const ex = ux * (w.t / 2), ey = uy * (w.t / 2);
    poly('WALLS', [
      [w.x1 - ex + nx, w.y1 - ey + ny], [w.x2 + ex + nx, w.y2 + ey + ny],
      [w.x2 + ex - nx, w.y2 + ey - ny], [w.x1 - ex - nx, w.y1 - ey - ny],
    ], true);
  }

  for (const it of plan.items) {
    const def = LIB_BY_TYPE[it.type];
    if (!def) continue;
    const layer = def.cat === 'Openings' ? 'OPENINGS' : 'FURNITURE';
    const T = (p: Pt) => itemToWorld(it, p[0], p[1]);
    for (const p of def.shape(it.w, it.h)) {
      switch (p.k) {
        case 'rect': poly(layer, [[p.x, p.y], [p.x + p.w, p.y], [p.x + p.w, p.y + p.h], [p.x, p.y + p.h]].map((q) => T(q as Pt)), true); break;
        case 'circle': { const c = T([p.cx, p.cy]); g(0, 'CIRCLE'); g(8, layer); g(10, c[0]); g(20, Y(c[1])); g(30, 0); g(40, p.r); break; }
        case 'ellipse': poly(layer, ellipsePoints(p.cx, p.cy, p.rx, p.ry).map(T), true); break;
        case 'line': line(layer, T([p.x1, p.y1]), T([p.x2, p.y2])); break;
        case 'arc': poly(layer, arcPoints(p.cx, p.cy, p.r, p.a0, p.a1).map(T), false); break;
        case 'poly': poly(layer, p.pts.map(T), !!p.closed); break;
      }
    }
    if (it.label) text(layer, [it.x, it.y], 12, it.label);
  }
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return o.join('\n') + '\n';
}
