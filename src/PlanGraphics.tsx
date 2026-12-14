import type { Item, Plan } from './types';
import { LIB_BY_TYPE, type Fill, type Prim } from './library';
import { labelPoint, mix, polygonArea } from './geom';

const STROKE = '#37474f';

function fillOf(f: Fill | undefined, color: string): string {
  switch (f) {
    case 'light': return mix(color, '#ffffff', 0.55);
    case 'dark': return mix(color, '#000000', 0.35);
    case 'white': return '#ffffff';
    case 'none': return 'none';
    default: return color;
  }
}

export function PrimSvg({ p, color, sw = 1.2 }: { p: Prim; color: string; sw?: number }) {
  switch (p.k) {
    case 'rect':
      return <rect x={p.x} y={p.y} width={Math.max(0, p.w)} height={Math.max(0, p.h)} rx={p.r || 0} fill={fillOf(p.f, color)} stroke={STROKE} strokeWidth={sw} />;
    case 'circle':
      return <circle cx={p.cx} cy={p.cy} r={p.r} fill={fillOf(p.f, color)} stroke={STROKE} strokeWidth={sw} />;
    case 'ellipse':
      return <ellipse cx={p.cx} cy={p.cy} rx={p.rx} ry={p.ry} fill={fillOf(p.f, color)} stroke={STROKE} strokeWidth={sw} />;
    case 'line':
      return <line x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} stroke={STROKE} strokeWidth={sw} />;
    case 'arc': {
      const r = (a: number) => (a * Math.PI) / 180;
      const sx = p.cx + p.r * Math.cos(r(p.a0)), sy = p.cy + p.r * Math.sin(r(p.a0));
      const ex = p.cx + p.r * Math.cos(r(p.a1)), ey = p.cy + p.r * Math.sin(r(p.a1));
      const large = Math.abs(p.a1 - p.a0) > 180 ? 1 : 0;
      return <path d={`M${sx} ${sy} A${p.r} ${p.r} 0 ${large} 1 ${ex} ${ey}`} fill="none" stroke={STROKE} strokeWidth={sw * 0.8} strokeDasharray="4 3" />;
    }
    case 'poly':
      return p.closed
        ? <polygon points={p.pts.map((q) => q.join(',')).join(' ')} fill={fillOf(p.f, color)} stroke={STROKE} strokeWidth={sw} />
        : <polyline points={p.pts.map((q) => q.join(',')).join(' ')} fill="none" stroke={STROKE} strokeWidth={sw} />;
  }
}

export function ItemSvg({ it }: { it: Item }) {
  const def = LIB_BY_TYPE[it.type];
  if (!def) return null;
  return (
    <g transform={`translate(${it.x} ${it.y}) rotate(${it.rot}) translate(${-it.w / 2} ${-it.h / 2})`} data-kind="item" data-id={it.id} style={{ cursor: 'move' }}>
      <rect width={it.w} height={it.h} fill="transparent" />
      {def.shape(it.w, it.h).map((p, i) => <PrimSvg key={i} p={p} color={it.color} />)}
      {it.label && (
        <text x={it.w / 2} y={it.h / 2} fontSize={12} textAnchor="middle" dominantBaseline="middle" fill="#263238" style={{ pointerEvents: 'none' }}>{it.label}</text>
      )}
    </g>
  );
}

export function PlanGraphics({ plan, showDims, dimFont = 14 }: { plan: Plan; showDims?: boolean; dimFont?: number }) {
  const openings = plan.items.filter((i) => LIB_BY_TYPE[i.type]?.cat === 'Openings');
  const furniture = plan.items.filter((i) => LIB_BY_TYPE[i.type]?.cat !== 'Openings');
  return (
    <g fontFamily="Inter, system-ui, sans-serif">
      <g>
        {plan.rooms.map((r) => (
          <polygon key={r.id} points={r.points.map((p) => p.join(',')).join(' ')} fill={r.color} data-kind="room" data-id={r.id} />
        ))}
      </g>
      <g>{furniture.map((it) => <ItemSvg key={it.id} it={it} />)}</g>
      <g>
        {plan.walls.map((w) => (
          <line key={w.id} x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke={w.color || plan.wallColor} strokeWidth={w.t} strokeLinecap="square" data-kind="wall" data-id={w.id} />
        ))}
      </g>
      <g>{openings.map((it) => <ItemSvg key={it.id} it={it} />)}</g>
      <g style={{ pointerEvents: 'none' }}>
        {plan.rooms.map((r) => {
          const [cx, cy] = labelPoint(r.points);
          return (
            <g key={r.id}>
              <text x={cx} y={cy - 6} fontSize={22} fontWeight={600} textAnchor="middle" fill="#263238">{r.name}</text>
              <text x={cx} y={cy + 18} fontSize={15} textAnchor="middle" fill="#546e7a">{(polygonArea(r.points) / 10000).toFixed(1)} m²</text>
            </g>
          );
        })}
        {showDims && plan.walls.map((w) => {
          const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
          if (L < 20) return null;
          const nx = -(w.y2 - w.y1) / L, ny = (w.x2 - w.x1) / L;
          const off = w.t / 2 + dimFont;
          const mx = (w.x1 + w.x2) / 2 + nx * off, my = (w.y1 + w.y2) / 2 + ny * off;
          let ang = (Math.atan2(w.y2 - w.y1, w.x2 - w.x1) * 180) / Math.PI;
          if (ang > 90 || ang <= -90) ang += 180;
          return (
            <text key={w.id} x={mx} y={my} fontSize={dimFont} textAnchor="middle" dominantBaseline="middle" fill="#d84315" transform={`rotate(${ang} ${mx} ${my})`}>
              {(L / 100).toFixed(2)} m
            </text>
          );
        })}
      </g>
    </g>
  );
}
