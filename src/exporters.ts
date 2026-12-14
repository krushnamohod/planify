import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PlanGraphics } from './PlanGraphics';
import { planBounds } from './geom';
import { planToDxf } from './dxf';
import type { Plan } from './types';

export function download(data: Blob | string, filename: string, type = 'text/plain') {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const safe = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'plan';

export function planToSvg(plan: Plan, showDims = true): string {
  const b = planBounds(plan) ?? { x0: 0, y0: 0, x1: 500, y1: 500 };
  const pad = 60;
  const x = b.x0 - pad, y = b.y0 - pad, w = b.x1 - b.x0 + pad * 2, h = b.y1 - b.y0 + pad * 2;
  const inner = renderToStaticMarkup(createElement(PlanGraphics, { plan, showDims, dimFont: 16 }));
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${Math.round(w)}" height="${Math.round(h)}">
<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${plan.bgColor}"/>
${inner}
</svg>`;
}

export function exportSvg(plan: Plan) {
  download(planToSvg(plan), `${safe(plan.name)}.svg`, 'image/svg+xml');
}

export function exportDxf(plan: Plan) {
  download(planToDxf(plan), `${safe(plan.name)}.dxf`, 'application/dxf');
}

export function exportJson(plan: Plan) {
  download(JSON.stringify(plan, null, 2), `${safe(plan.name)}.planify.json`, 'application/json');
}

export async function exportPng(plan: Plan) {
  const svg = planToSvg(plan);
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('PNG render failed')); img.src = url; });
  const scale = Math.min(3, 3000 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  const blob = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/png'));
  download(blob, `${safe(plan.name)}.png`);
}
