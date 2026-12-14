import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';
import type { Plan } from './types';

const round = (_k: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v);

export function encodePlan(plan: Plan): string {
  return compressToEncodedURIComponent(JSON.stringify(plan, round));
}

export function decodePlan(s: string): Plan | null {
  try {
    const json = decompressFromEncodedURIComponent(s);
    if (!json) return null;
    const p = JSON.parse(json) as Plan;
    if (!p || !Array.isArray(p.walls) || !Array.isArray(p.rooms) || !Array.isArray(p.items)) return null;
    return p;
  } catch {
    return null;
  }
}

export function shareLinks(plan: Plan) {
  const base = location.origin + location.pathname;
  const data = encodePlan(plan);
  return { edit: `${base}#plan=${data}`, view: `${base}#view=${data}`, size: data.length };
}

/** Reads #plan=… or #view=… from the current URL. */
export function readHash(): { plan: Plan; readOnly: boolean } | null {
  const m = location.hash.match(/^#(plan|view)=(.+)$/);
  if (!m) return null;
  const plan = decodePlan(m[2]);
  return plan ? { plan, readOnly: m[1] === 'view' } : null;
}
