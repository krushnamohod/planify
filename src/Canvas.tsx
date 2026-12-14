import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as RPointerEvent, DragEvent as RDragEvent } from 'react';
import type { BgImage, Item, Plan, Pt, Room, Selection, Tool, Wall } from './types';
import { PlanGraphics } from './PlanGraphics';
import { ROOM_COLORS, clamp, itemToWorld, planBounds, uid, worldToItemCentre } from './geom';
import { LIB_BY_TYPE } from './library';

export interface CanvasApi { center(): Pt; fit(): void }

interface View { x: number; y: number; s: number }

type EndRef = { id: string; end: 1 | 2 };
type Drag =
  | { m: 'pan'; sx: number; sy: number; v: View }
  | { m: 'move-item'; id: string; start: Pt; orig: Item }
  | { m: 'resize-item'; id: string; orig: Item }
  | { m: 'rotate-item'; id: string; orig: Item }
  | { m: 'move-wall'; id: string; start: Pt; orig: Wall; links: (EndRef & { p: Pt })[] }
  | { m: 'wall-end'; id: string; end: 1 | 2; links: EndRef[] }
  | { m: 'move-room'; id: string; start: Pt; orig: Room }
  | { m: 'room-vertex'; id: string; idx: number }
  | { m: 'draw-wall'; a: Pt }
  | { m: 'draw-room'; a: Pt };

interface Props {
  plan: Plan;
  bg: BgImage | null;
  showBg: boolean;
  bgOpacity: number;
  tool: Tool;
  setTool(t: Tool): void;
  readOnly: boolean;
  selection: Selection;
  setSelection(s: Selection): void;
  record(): void;
  change(p: Plan): void;
  showDims: boolean;
  snap: boolean;
  drawThickness: number;
  fitKey: number;
  apiRef: React.MutableRefObject<CanvasApi | null>;
  onDropItem(type: string, p: Pt): void;
  onDropFile(f: File): void;
}

const ACCENT = '#2563eb';
const near = (a: Pt, b: Pt, d = 2) => Math.abs(a[0] - b[0]) <= d && Math.abs(a[1] - b[1]) <= d;
const wallEnd = (w: Wall, end: 1 | 2): Pt => (end === 1 ? [w.x1, w.y1] : [w.x2, w.y2]);
const setEnd = (w: Wall, end: 1 | 2, p: Pt): Wall => (end === 1 ? { ...w, x1: p[0], y1: p[1] } : { ...w, x2: p[0], y2: p[1] });

export function Canvas(props: Props) {
  const { plan, bg, showBg, bgOpacity, tool, readOnly, selection, setSelection, record, change, snap } = props;
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 40, y: 40, s: 0.6 });
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [preview, setPreview] = useState<{ kind: 'wall' | 'room'; a: Pt; b: Pt } | null>(null);
  const [panning, setPanning] = useState(false);
  const drag = useRef<(Drag & { recorded?: boolean }) | null>(null);
  const space = useRef(false);
  const viewRef = useRef(view); viewRef.current = view;
  const planRef = useRef(plan); planRef.current = plan;
  const sizeRef = useRef(size); sizeRef.current = size;

  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const fit = useCallback(() => {
    const b = planBounds(planRef.current) ?? (bg ? { x0: 0, y0: 0, x1: bg.w, y1: bg.h } : null);
    const { w, h } = sizeRef.current;
    if (!b) { setView({ x: w / 2 - 300, y: h / 2 - 200, s: 0.6 }); return; }
    const bw = Math.max(100, b.x1 - b.x0), bh = Math.max(100, b.y1 - b.y0);
    const s = clamp(Math.min((w - 80) / bw, (h - 80) / bh), 0.05, 8);
    setView({ s, x: (w - bw * s) / 2 - b.x0 * s, y: (h - bh * s) / 2 - b.y0 * s });
  }, [bg]);

  useEffect(() => { fit(); }, [props.fitKey]);

  props.apiRef.current = {
    fit,
    center: () => [(size.w / 2 - view.x) / view.s, (size.h / 2 - view.y) / view.s],
  };

  // wheel zoom (needs a non-passive listener)
  useEffect(() => {
    const el = svgRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const v = viewRef.current;
      const s = clamp(v.s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), 0.05, 8);
      setView({ s, x: mx - ((mx - v.x) * s) / v.s, y: my - ((my - v.y) * s) / v.s });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    const typing = (e: KeyboardEvent) => (e.target as HTMLElement).closest?.('input,textarea,select');
    const dn = (e: KeyboardEvent) => { if (e.code === 'Space' && !typing(e)) { space.current = true; e.preventDefault(); } };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') space.current = false; };
    window.addEventListener('keydown', dn);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', dn); window.removeEventListener('keyup', up); };
  }, []);

  const toWorld = (cx: number, cy: number): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    return [(cx - r.left - v.x) / v.s, (cy - r.top - v.y) / v.s];
  };
  const grid = (v: number) => (snap ? Math.round(v / 5) * 5 : v);
  const snapPoint = (p: Pt, exclude?: string): Pt => {
    const r = 12 / viewRef.current.s;
    let best: Pt | null = null, bd = r;
    for (const w of planRef.current.walls) {
      if (w.id === exclude) continue;
      for (const q of [wallEnd(w, 1), wallEnd(w, 2)]) {
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d < bd) { bd = d; best = q; }
      }
    }
    return best ?? [grid(p[0]), grid(p[1])];
  };
  const linksAt = (p: Pt, exceptId: string): EndRef[] =>
    planRef.current.walls.flatMap((w) => (w.id === exceptId ? [] : ([1, 2] as const).filter((e) => near(wallEnd(w, e), p)).map((end) => ({ id: w.id, end }))));

  const mutate = (fn: (p: Plan) => Plan) => {
    const d = drag.current;
    if (d && !d.recorded) { record(); d.recorded = true; }
    change(fn(planRef.current));
  };

  const onDown = (e: RPointerEvent<SVGSVGElement>) => {
    if (e.button === 2) return;
    const p = toWorld(e.clientX, e.clientY);
    svgRef.current!.setPointerCapture(e.pointerId);
    const startPan = () => { drag.current = { m: 'pan', sx: e.clientX, sy: e.clientY, v: viewRef.current }; setPanning(true); };
    if (e.button === 1 || space.current || readOnly) return startPan();

    if (tool === 'wall') {
      const a = snapPoint(p);
      drag.current = { m: 'draw-wall', a };
      setPreview({ kind: 'wall', a, b: a });
      return;
    }
    if (tool === 'room') {
      const a: Pt = [grid(p[0]), grid(p[1])];
      drag.current = { m: 'draw-room', a };
      setPreview({ kind: 'room', a, b: a });
      return;
    }

    const tgt = (e.target as Element).closest('[data-kind]');
    const kind = tgt?.getAttribute('data-kind');
    const id = tgt?.getAttribute('data-id') ?? '';
    const P = planRef.current;
    if (kind === 'handle') {
      const [h, arg] = (tgt!.getAttribute('data-handle') ?? '').split(':');
      if (h === 'wall-end') {
        const w = P.walls.find((x) => x.id === id)!;
        const end = Number(arg) as 1 | 2;
        drag.current = { m: 'wall-end', id, end, links: linksAt(wallEnd(w, end), id) };
      } else if (h === 'resize') drag.current = { m: 'resize-item', id, orig: P.items.find((x) => x.id === id)! };
      else if (h === 'rotate') drag.current = { m: 'rotate-item', id, orig: P.items.find((x) => x.id === id)! };
      else if (h === 'vertex') drag.current = { m: 'room-vertex', id, idx: Number(arg) };
      return;
    }
    if (kind === 'item') {
      setSelection({ kind: 'item', id });
      drag.current = { m: 'move-item', id, start: p, orig: P.items.find((x) => x.id === id)! };
    } else if (kind === 'wall') {
      setSelection({ kind: 'wall', id });
      const w = P.walls.find((x) => x.id === id)!;
      const links = [...linksAt(wallEnd(w, 1), id), ...linksAt(wallEnd(w, 2), id)].map((l) => ({ ...l, p: wallEnd(P.walls.find((x) => x.id === l.id)!, l.end) }));
      drag.current = { m: 'move-wall', id, start: p, orig: w, links };
    } else if (kind === 'room') {
      setSelection({ kind: 'room', id });
      drag.current = { m: 'move-room', id, start: p, orig: P.rooms.find((x) => x.id === id)! };
    } else {
      setSelection(null);
      startPan();
    }
  };

  const onMove = (e: RPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const p = toWorld(e.clientX, e.clientY);
    switch (d.m) {
      case 'pan':
        setView({ ...d.v, x: d.v.x + e.clientX - d.sx, y: d.v.y + e.clientY - d.sy });
        break;
      case 'move-item': {
        const x = grid(d.orig.x + p[0] - d.start[0]), y = grid(d.orig.y + p[1] - d.start[1]);
        mutate((P) => ({ ...P, items: P.items.map((it) => (it.id === d.id ? { ...it, x, y } : it)) }));
        break;
      }
      case 'resize-item': {
        const o = d.orig;
        const [lx, ly] = worldToItemCentre(o, p);
        const fx = -o.w / 2, fy = -o.h / 2;
        let w = Math.max(10, grid(lx - fx)), h = Math.max(10, grid(ly - fy));
        if (LIB_BY_TYPE[o.type]?.square) h = w = Math.max(w, h);
        const a = (o.rot * Math.PI) / 180;
        const cx = fx + w / 2, cy = fy + h / 2;
        const x = o.x + cx * Math.cos(a) - cy * Math.sin(a), y = o.y + cx * Math.sin(a) + cy * Math.cos(a);
        mutate((P) => ({ ...P, items: P.items.map((it) => (it.id === d.id ? { ...it, w, h, x, y } : it)) }));
        break;
      }
      case 'rotate-item': {
        let ang = (Math.atan2(p[1] - d.orig.y, p[0] - d.orig.x) * 180) / Math.PI + 90;
        if (!e.shiftKey) ang = Math.round(ang / 15) * 15;
        ang = ((ang % 360) + 360) % 360;
        mutate((P) => ({ ...P, items: P.items.map((it) => (it.id === d.id ? { ...it, rot: ang } : it)) }));
        break;
      }
      case 'move-wall': {
        const o = d.orig;
        const L = Math.hypot(o.x2 - o.x1, o.y2 - o.y1) || 1;
        const nx = -(o.y2 - o.y1) / L, ny = (o.x2 - o.x1) / L;
        let dist = (p[0] - d.start[0]) * nx + (p[1] - d.start[1]) * ny;
        if (Math.abs(nx) > Math.abs(ny)) dist = (grid(o.x1 + nx * dist) - o.x1) / nx;
        else dist = (grid(o.y1 + ny * dist) - o.y1) / ny;
        const dx = nx * dist, dy = ny * dist;
        mutate((P) => ({
          ...P,
          walls: P.walls.map((w) => {
            if (w.id === d.id) return { ...w, x1: o.x1 + dx, y1: o.y1 + dy, x2: o.x2 + dx, y2: o.y2 + dy };
            let r = w;
            for (const l of d.links) if (l.id === w.id) r = setEnd(r, l.end, [l.p[0] + dx, l.p[1] + dy]);
            return r;
          }),
        }));
        break;
      }
      case 'wall-end': {
        const w0 = planRef.current.walls.find((x) => x.id === d.id)!;
        const other = wallEnd(w0, d.end === 1 ? 2 : 1);
        let q = snapPoint(p, d.id);
        if (!e.shiftKey && !planRef.current.walls.some((w) => w.id !== d.id && (near(wallEnd(w, 1), q, 0.01) || near(wallEnd(w, 2), q, 0.01)))) {
          if (Math.abs(q[0] - other[0]) > Math.abs(q[1] - other[1])) q = [q[0], other[1]]; else q = [other[0], q[1]];
        }
        mutate((P) => ({
          ...P,
          walls: P.walls.map((w) => {
            if (w.id === d.id) return setEnd(w, d.end, q);
            let r = w;
            for (const l of d.links) if (l.id === w.id) r = setEnd(r, l.end, q);
            return r;
          }),
        }));
        break;
      }
      case 'move-room': {
        const dx = grid(p[0] - d.start[0]), dy = grid(p[1] - d.start[1]);
        mutate((P) => ({ ...P, rooms: P.rooms.map((r) => (r.id === d.id ? { ...r, points: d.orig.points.map(([x, y]) => [x + dx, y + dy] as Pt) } : r)) }));
        break;
      }
      case 'room-vertex': {
        const q: Pt = [grid(p[0]), grid(p[1])];
        mutate((P) => ({ ...P, rooms: P.rooms.map((r) => (r.id === d.id ? { ...r, points: r.points.map((v, i) => (i === d.idx ? q : v)) } : r)) }));
        break;
      }
      case 'draw-wall': {
        let b = p;
        if (!e.shiftKey) b = Math.abs(p[0] - d.a[0]) > Math.abs(p[1] - d.a[1]) ? [p[0], d.a[1]] : [d.a[0], p[1]];
        const s = snapPoint(b);
        const ortho = e.shiftKey || Math.abs(s[0] - d.a[0]) < 0.5 || Math.abs(s[1] - d.a[1]) < 0.5;
        b = ortho ? s : [grid(b[0]), grid(b[1])];
        setPreview({ kind: 'wall', a: d.a, b });
        break;
      }
      case 'draw-room':
        setPreview({ kind: 'room', a: d.a, b: [grid(p[0]), grid(p[1])] });
        break;
    }
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    setPanning(false);
    if (!d || !preview) { setPreview(null); return; }
    const { a, b } = preview;
    setPreview(null);
    if (d.m === 'draw-wall' && Math.hypot(b[0] - a[0], b[1] - a[1]) > 10) {
      record();
      const w: Wall = { id: uid(), x1: a[0], y1: a[1], x2: b[0], y2: b[1], t: props.drawThickness };
      change({ ...planRef.current, walls: [...planRef.current.walls, w] });
    } else if (d.m === 'draw-room' && Math.abs(b[0] - a[0]) > 30 && Math.abs(b[1] - a[1]) > 30) {
      record();
      const P = planRef.current;
      const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
      const r: Room = { id: uid(), name: `Room ${P.rooms.length + 1}`, color: ROOM_COLORS[P.rooms.length % ROOM_COLORS.length], points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] };
      change({ ...P, rooms: [...P.rooms, r] });
      props.setTool('select');
      setSelection({ kind: 'room', id: r.id });
    }
  };

  const onDragOver = (e: RDragEvent) => { e.preventDefault(); };
  const onDrop = (e: RDragEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const type = e.dataTransfer.getData('application/x-planify');
    if (type) props.onDropItem(type, toWorld(e.clientX, e.clientY));
    else if (e.dataTransfer.files[0]) props.onDropFile(e.dataTransfer.files[0]);
  };

  const s = view.s;
  const hr = 6 / s, sw = 1.5 / s;
  const handle = (key: string, p: Pt, id: string, h: string, shape: 'circle' | 'square' = 'square') =>
    shape === 'circle'
      ? <circle key={key} cx={p[0]} cy={p[1]} r={hr} fill="#fff" stroke={ACCENT} strokeWidth={sw * 1.3} data-kind="handle" data-id={id} data-handle={h} style={{ cursor: 'grab' }} />
      : <rect key={key} x={p[0] - hr} y={p[1] - hr} width={hr * 2} height={hr * 2} fill="#fff" stroke={ACCENT} strokeWidth={sw * 1.3} data-kind="handle" data-id={id} data-handle={h} style={{ cursor: 'nwse-resize' }} />;

  let overlay: React.ReactNode = null;
  if (selection && !readOnly) {
    if (selection.kind === 'item') {
      const it = plan.items.find((x) => x.id === selection.id);
      if (it) {
        const rotP = itemToWorld(it, it.w / 2, -28 / s);
        const top = itemToWorld(it, it.w / 2, 0);
        overlay = (
          <g>
            <g transform={`translate(${it.x} ${it.y}) rotate(${it.rot})`}>
              <rect x={-it.w / 2} y={-it.h / 2} width={it.w} height={it.h} fill="none" stroke={ACCENT} strokeWidth={sw} strokeDasharray={`${4 / s} ${3 / s}`} pointerEvents="none" />
            </g>
            <line x1={top[0]} y1={top[1]} x2={rotP[0]} y2={rotP[1]} stroke={ACCENT} strokeWidth={sw} pointerEvents="none" />
            {handle('rot', rotP, it.id, 'rotate', 'circle')}
            {handle('rs', itemToWorld(it, it.w, it.h), it.id, 'resize')}
          </g>
        );
      }
    } else if (selection.kind === 'wall') {
      const w = plan.walls.find((x) => x.id === selection.id);
      if (w) {
        overlay = (
          <g>
            <line x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke={ACCENT} strokeWidth={Math.max(sw * 2, w.t * 0.35)} strokeOpacity={0.55} strokeLinecap="square" pointerEvents="none" />
            {handle('e1', [w.x1, w.y1], w.id, 'wall-end:1', 'circle')}
            {handle('e2', [w.x2, w.y2], w.id, 'wall-end:2', 'circle')}
          </g>
        );
      }
    } else {
      const r = plan.rooms.find((x) => x.id === selection.id);
      if (r) {
        overlay = (
          <g>
            <polygon points={r.points.map((p) => p.join(',')).join(' ')} fill="none" stroke={ACCENT} strokeWidth={sw * 1.5} strokeDasharray={`${6 / s} ${4 / s}`} pointerEvents="none" />
            {r.points.map((p, i) => handle('v' + i, p, r.id, `vertex:${i}`, 'circle'))}
          </g>
        );
      }
    }
  }

  const cursor = panning ? 'grabbing' : tool !== 'select' && !readOnly ? 'crosshair' : 'default';
  const wx = -view.x / s, wy = -view.y / s, ww = size.w / s, wh = size.h / s;
  const minor = s > 0.35 ? 10 : 50;

  return (
    <div className="canvas" ref={wrapRef} onDragOver={onDragOver} onDrop={onDrop}>
      <svg ref={svgRef} width={size.w} height={size.h} style={{ cursor, background: plan.bgColor }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onContextMenu={(e) => e.preventDefault()}>
        <defs>
          <pattern id="g-minor" width={minor} height={minor} patternUnits="userSpaceOnUse">
            <path d={`M${minor} 0H0V${minor}`} fill="none" stroke="#000" strokeOpacity={0.05} strokeWidth={1 / s} />
          </pattern>
          <pattern id="g-major" width={100} height={100} patternUnits="userSpaceOnUse">
            <rect width={100} height={100} fill="url(#g-minor)" />
            <path d="M100 0H0V100" fill="none" stroke="#000" strokeOpacity={0.1} strokeWidth={1 / s} />
          </pattern>
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${s})`}>
          <rect x={wx} y={wy} width={ww} height={wh} fill="url(#g-major)" />
          {bg && showBg && <image href={bg.url} x={0} y={0} width={bg.w} height={bg.h} opacity={bgOpacity} preserveAspectRatio="none" style={{ pointerEvents: 'none' }} />}
          <PlanGraphics plan={plan} showDims={props.showDims} dimFont={Math.max(8, 12 / s)} />
          {overlay}
          {preview?.kind === 'wall' && (
            <g pointerEvents="none">
              <line x1={preview.a[0]} y1={preview.a[1]} x2={preview.b[0]} y2={preview.b[1]} stroke={ACCENT} strokeOpacity={0.6} strokeWidth={props.drawThickness} strokeLinecap="square" />
              <text x={(preview.a[0] + preview.b[0]) / 2} y={(preview.a[1] + preview.b[1]) / 2 - props.drawThickness - 6 / s} fontSize={13 / s} textAnchor="middle" fill={ACCENT} fontWeight={600}>
                {(Math.hypot(preview.b[0] - preview.a[0], preview.b[1] - preview.a[1]) / 100).toFixed(2)} m
              </text>
            </g>
          )}
          {preview?.kind === 'room' && (
            <g pointerEvents="none">
              <rect x={Math.min(preview.a[0], preview.b[0])} y={Math.min(preview.a[1], preview.b[1])} width={Math.abs(preview.b[0] - preview.a[0])} height={Math.abs(preview.b[1] - preview.a[1])} fill={ACCENT} fillOpacity={0.12} stroke={ACCENT} strokeWidth={sw} />
              <text x={(preview.a[0] + preview.b[0]) / 2} y={(preview.a[1] + preview.b[1]) / 2} fontSize={13 / s} textAnchor="middle" fill={ACCENT} fontWeight={600}>
                {(Math.abs(preview.b[0] - preview.a[0]) / 100).toFixed(2)} × {(Math.abs(preview.b[1] - preview.a[1]) / 100).toFixed(2)} m
              </text>
            </g>
          )}
        </g>
      </svg>
      <div className="zoom">
        <button onClick={() => setView((v) => ({ s: clamp(v.s / 1.25, 0.05, 8), x: size.w / 2 - ((size.w / 2 - v.x) / 1.25), y: size.h / 2 - ((size.h / 2 - v.y) / 1.25) }))} title="Zoom out">−</button>
        <span>{Math.round(s * 100)}%</span>
        <button onClick={() => setView((v) => ({ s: clamp(v.s * 1.25, 0.05, 8), x: size.w / 2 - (size.w / 2 - v.x) * 1.25, y: size.h / 2 - (size.h / 2 - v.y) * 1.25 }))} title="Zoom in">+</button>
        <button onClick={fit} title="Fit to screen">⤢</button>
      </div>
    </div>
  );
}
