import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import type { BgImage, Item, Plan, Pt, Selection, Tool } from './types';
import { Canvas, type CanvasApi } from './Canvas';
import { LIBRARY, LIB_BY_TYPE, type ItemDef } from './library';
import { PrimSvg } from './PlanGraphics';
import { ROOM_COLORS, emptyPlan, polygonArea, uid } from './geom';
import { buildPlan, loadImageFile, rasterize, sampleCanvas, type LoadedImage } from './importer';
const exporters = () => import('./exporters');
const View3D = lazy(() => import('./View3D'));
import { readHash, shareLinks } from './share';
import './App.css';

const LS_PLAN = 'planify:plan';
const LS_BG = 'planify:bg';
const ITEM_COLORS = ['#7e8fa6', '#9575cd', '#a1887f', '#66bb6a', '#ffb74d', '#e57373', '#4db6ac', '#90caf9', '#546e7a', '#f06292'];

function initialState(): { plan: Plan; bg: BgImage | null; readOnly: boolean; fromLink: boolean } {
  const h = readHash();
  if (h) return { plan: h.plan, bg: null, readOnly: h.readOnly, fromLink: true };
  try {
    const p = localStorage.getItem(LS_PLAN);
    const b = localStorage.getItem(LS_BG);
    if (p) return { plan: JSON.parse(p), bg: b ? JSON.parse(b) : null, readOnly: false, fromLink: false };
  } catch { /* ignore */ }
  return { plan: emptyPlan(), bg: null, readOnly: false, fromLink: false };
}

export default function App() {
  const [init] = useState(initialState);
  const [plan, setPlan] = useState<Plan>(init.plan);
  const [bg, setBg] = useState<BgImage | null>(init.bg);
  const [readOnly, setReadOnly] = useState(init.readOnly);
  const [showBg, setShowBg] = useState(true);
  const [bgOpacity, setBgOpacity] = useState(0.3);
  const [tool, setTool] = useState<Tool>('select');
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const [selection, setSelection] = useState<Selection>(null);
  const [showDims, setShowDims] = useState(false);
  const [snap, setSnap] = useState(true);
  const [drawThickness, setDrawThickness] = useState(12);
  const [fitKey, setFitKey] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [wallCm, setWallCm] = useState(15);
  const [thicknessPx, setThicknessPx] = useState(0);
  const [detectInfo, setDetectInfo] = useState<string | null>(null);
  const [histLen, setHistLen] = useState({ past: 0, future: 0 });

  const planRef = useRef(plan); planRef.current = plan;
  const past = useRef<Plan[]>([]);
  const future = useRef<Plan[]>([]);
  const lastImage = useRef<{ img: LoadedImage; name: string } | null>(null);
  const canvasApi = useRef<CanvasApi | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const jsonInput = useRef<HTMLInputElement>(null);

  const flash = useCallback((m: string) => { setToast(m); window.clearTimeout((flash as unknown as { t: number }).t); (flash as unknown as { t: number }).t = window.setTimeout(() => setToast(null), 3500); }, []);

  const syncHist = () => setHistLen({ past: past.current.length, future: future.current.length });
  const record = useCallback(() => {
    past.current.push(planRef.current);
    if (past.current.length > 200) past.current.shift();
    future.current = [];
    syncHist();
  }, []);
  const apply = useCallback((fn: (p: Plan) => Plan) => { record(); setPlan(fn(planRef.current)); }, [record]);
  const undo = useCallback(() => {
    const p = past.current.pop();
    if (!p) return;
    future.current.push(planRef.current);
    setPlan(p);
    syncHist();
  }, []);
  const redo = useCallback(() => {
    const p = future.current.pop();
    if (!p) return;
    past.current.push(planRef.current);
    setPlan(p);
    syncHist();
  }, []);

  // links: an edit link becomes a local copy; a view link stays read-only
  useEffect(() => {
    if (init.fromLink && !init.readOnly) history.replaceState(null, '', location.pathname);
    if (init.fromLink) flash(init.readOnly ? 'Viewing a shared plan' : 'Shared plan loaded: edits stay on your device');
    setFitKey((k) => k + 1);
  }, []);

  // autosave
  useEffect(() => {
    if (readOnly) return;
    const t = setTimeout(() => {
      try { localStorage.setItem(LS_PLAN, JSON.stringify(plan)); } catch { /* quota */ }
    }, 300);
    return () => clearTimeout(t);
  }, [plan, readOnly]);
  useEffect(() => {
    if (readOnly) return;
    try { if (bg) localStorage.setItem(LS_BG, JSON.stringify(bg)); else localStorage.removeItem(LS_BG); } catch { /* image too large for storage */ }
  }, [bg, readOnly]);

  const deleteSelection = useCallback(() => {
    if (!selection) return;
    apply((p) => ({
      ...p,
      items: selection.kind === 'item' ? p.items.filter((x) => x.id !== selection.id) : p.items,
      walls: selection.kind === 'wall' ? p.walls.filter((x) => x.id !== selection.id) : p.walls,
      rooms: selection.kind === 'room' ? p.rooms.filter((x) => x.id !== selection.id) : p.rooms,
    }));
    setSelection(null);
  }, [selection, apply]);

  const duplicate = useCallback(() => {
    if (selection?.kind !== 'item') return;
    const it = planRef.current.items.find((x) => x.id === selection.id);
    if (!it) return;
    const copy = { ...it, id: uid(), x: it.x + 30, y: it.y + 30 };
    apply((p) => ({ ...p, items: [...p.items, copy] }));
    setSelection({ kind: 'item', id: copy.id });
  }, [selection, apply]);

  const updateItem = (id: string, patch: Partial<Item>, rec = true) => {
    const fn = (p: Plan) => ({ ...p, items: p.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
    if (rec) apply(fn); else setPlan(fn(planRef.current));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (readOnly) return; e.shiftKey ? redo() : undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); if (!readOnly) redo(); return; }
      if (readOnly) return;
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelection(); return; }
      if (e.key === 'Escape') { setSelection(null); setTool('select'); return; }
      if (mod) return;
      if (e.key === '1' || e.key === 'v') setTool('select');
      if (e.key === '2' || e.key === 'w') setTool('wall');
      if (e.key === '3' || e.key === 'b') setTool('room');
      if (e.key === 'r' && selection?.kind === 'item') {
        const it = planRef.current.items.find((x) => x.id === selection.id);
        if (it) updateItem(it.id, { rot: (it.rot + 90) % 360 });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------- import ----------
  const runDetection = (img: LoadedImage, name: string, px = thicknessPx, cm = wallCm) => {
    setBusy(true);
    setTimeout(() => {
      try {
        const r = buildPlan(img, { wallCm: cm, thicknessPx: px }, name);
        record();
        setPlan(r.plan);
        setBg(r.bg);
        setShowBg(true);
        setSelection(null);
        const doors = r.res.openings.filter((o) => o.kind === 'door').length;
        const wins = r.res.openings.filter((o) => o.kind === 'window').length;
        setDetectInfo(`Found ${r.plan.walls.length} walls, ${r.plan.rooms.length} rooms, ${doors} doors, ${wins} windows. Walls in the drawing are about ${r.res.thickness}px thick.`);
        if (r.plan.walls.length < 3) flash('Few walls found. Set the wall thickness in px under "Detection settings" and run detection again.');
        else flash(`Plan converted: ${r.plan.rooms.length} rooms, ${r.plan.walls.length} walls`);
        setFitKey((k) => k + 1);
      } catch (err) {
        flash('Detection failed: ' + (err as Error).message);
      } finally {
        setBusy(false);
      }
    }, 30);
  };

  const importFile = async (f: File) => {
    if (f.name.endsWith('.json')) return importJson(f);
    if (!f.type.startsWith('image/')) { flash('Upload an image (PNG, JPG or WebP). To use a PDF, export the page as an image first.'); return; }
    try {
      const img = rasterize(await loadImageFile(f));
      const name = f.name.replace(/\.[^.]+$/, '');
      lastImage.current = { img, name };
      runDetection(img, name);
    } catch (err) { flash((err as Error).message); }
  };

  const importJson = async (f: File) => {
    try {
      const p = JSON.parse(await f.text()) as Plan;
      if (!Array.isArray(p.walls)) throw new Error('not a plan');
      record(); setPlan(p); setBg(null); setFitKey((k) => k + 1);
      flash('Plan loaded');
    } catch { flash('That file is not a Planify plan (.json)'); }
  };

  const loadSample = () => {
    const img = rasterize(sampleCanvas());
    lastImage.current = { img, name: 'Sample apartment' };
    runDetection(img, 'Sample apartment', 0, 15);
  };

  const addItem = (type: string, at?: Pt) => {
    const def = LIB_BY_TYPE[type];
    const p = at ?? canvasApi.current?.center() ?? [0, 0];
    const it: Item = { id: uid(), type, x: Math.round(p[0] / 5) * 5, y: Math.round(p[1] / 5) * 5, w: def.w, h: def.h, rot: 0, color: def.color };
    apply((pl) => ({ ...pl, items: [...pl.items, it] }));
    setSelection({ kind: 'item', id: it.id });
    setTool('select');
  };

  const newPlan = () => {
    if (!confirm('Start a new empty plan? You can undo this.')) return;
    record(); setPlan(emptyPlan()); setBg(null); setSelection(null); setDetectInfo(null); lastImage.current = null;
  };

  const editCopy = () => {
    setReadOnly(false);
    history.replaceState(null, '', location.pathname);
    flash('You are editing your own copy now');
  };

  const isEmpty = plan.walls.length === 0 && plan.rooms.length === 0 && plan.items.length === 0;
  const totalArea = plan.rooms.reduce((a, r) => a + polygonArea(r.points), 0) / 10000;

  return (
    <div className={'app' + (readOnly ? ' readonly' : '')}>
      <header className="topbar">
        <div className="brand"><Logo /> Planify</div>
        {readOnly ? (
          <div className="plan-name ro">{plan.name}</div>
        ) : (
          <input className="plan-name" value={plan.name} onChange={(e) => setPlan({ ...plan, name: e.target.value })} onFocus={record} aria-label="Plan name" />
        )}
        {!readOnly && (
          <div className="group">
            <button className="icon" onClick={undo} disabled={!histLen.past} title="Undo (Ctrl+Z)">↶</button>
            <button className="icon" onClick={redo} disabled={!histLen.future} title="Redo (Ctrl+Shift+Z)">↷</button>
          </div>
        )}
        <div className="seg" role="tablist" aria-label="View mode">
          <button role="tab" aria-selected={mode === '2d'} className={mode === '2d' ? 'on' : ''} onClick={() => setMode('2d')}>2D</button>
          <button role="tab" aria-selected={mode === '3d'} className={mode === '3d' ? 'on' : ''} onClick={() => { setSelection(null); setMode('3d'); }} disabled={isEmpty}>3D</button>
        </div>
        <div className="spacer" />
        {readOnly && <button className="primary" onClick={editCopy}>Edit a copy</button>}
        <div className="menu-wrap">
          <button onClick={() => setExportOpen((o) => !o)} disabled={isEmpty}>Export ▾</button>
          {exportOpen && (
            <div className="menu" onMouseLeave={() => setExportOpen(false)}>
              <button onClick={() => { exporters().then((m) => m.exportDxf(plan)); setExportOpen(false); }}><b>DXF</b><span>AutoCAD, LibreCAD, FreeCAD…</span></button>
              <button onClick={() => { exporters().then((m) => m.exportSvg(plan)); setExportOpen(false); }}><b>SVG</b><span>Vector, for Illustrator, Figma, browsers</span></button>
              <button onClick={() => { exporters().then((m) => m.exportPng(plan)).catch((e) => flash(e.message)); setExportOpen(false); }}><b>PNG</b><span>High-resolution image</span></button>
              <button onClick={() => { exporters().then((m) => m.exportJson(plan)); setExportOpen(false); }}><b>Planify JSON</b><span>Open again in Planify later</span></button>
            </div>
          )}
        </div>
        {!readOnly && <button className="primary" onClick={() => setShareOpen(true)} disabled={isEmpty}>Share</button>}
      </header>

      <div className="main">
        {!readOnly && (
          <aside className="panel left">
            <section>
              <h3>Import</h3>
              <button className="primary wide" onClick={() => fileInput.current?.click()}>Upload floor plan image</button>
              <input ref={fileInput} type="file" accept="image/*,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = ''; }} />
              <button className="wide" onClick={loadSample}>Try a sample plan</button>
              <p className="hint">JPG, PNG or WebP. You can also drop an image onto the canvas. Walls, rooms, doors and windows are detected automatically.</p>
              <details>
                <summary>Detection settings</summary>
                <label className="row">Real wall thickness <span><input type="number" min={5} max={60} value={wallCm} onChange={(e) => setWallCm(Number(e.target.value) || 15)} /> cm</span></label>
                <label className="row">Wall thickness in image <span><input type="number" min={0} max={80} value={thicknessPx} onChange={(e) => setThicknessPx(Math.max(0, Number(e.target.value) || 0))} /> px</span></label>
                <p className="hint">Leave px at 0 to detect it automatically. The real thickness sets the scale of the plan.</p>
                <button className="wide" disabled={!lastImage.current} onClick={() => lastImage.current && runDetection(lastImage.current.img, lastImage.current.name)}>Run detection again</button>
              </details>
              {detectInfo && <p className="info">{detectInfo}</p>}
              {bg && (
                <div className="bg-ctl">
                  <label className="check"><input type="checkbox" checked={showBg} onChange={(e) => setShowBg(e.target.checked)} /> Show original image</label>
                  {showBg && <input type="range" min={0.05} max={1} step={0.05} value={bgOpacity} onChange={(e) => setBgOpacity(Number(e.target.value))} aria-label="Image opacity" />}
                  <button className="link" onClick={() => setBg(null)}>Remove image</button>
                </div>
              )}
            </section>

            <section>
              <h3>Tools</h3>
              <div className="tools">
                <ToolBtn t="select" cur={tool} set={setTool} label="Select" k="1" icon="⬚" />
                <ToolBtn t="wall" cur={tool} set={setTool} label="Wall" k="2" icon="▬" />
                <ToolBtn t="room" cur={tool} set={setTool} label="Room" k="3" icon="▣" />
              </div>
              {tool === 'wall' && (
                <label className="row">New wall thickness <span><input type="number" min={5} max={60} value={drawThickness} onChange={(e) => setDrawThickness(Number(e.target.value) || 12)} /> cm</span></label>
              )}
              <label className="check"><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Snap to 5 cm grid</label>
              <label className="check"><input type="checkbox" checked={showDims} onChange={(e) => setShowDims(e.target.checked)} /> Show wall lengths</label>
              <p className="hint">Drag empty space or hold Space to pan. Scroll to zoom. Hold Shift to draw walls at any angle.</p>
            </section>

            <section className="lib">
              <h3>Objects</h3>
              {(['Openings', 'Living', 'Bedroom', 'Kitchen', 'Bathroom', 'Other'] as const).map((cat) => (
                <div key={cat}>
                  <h4>{cat}</h4>
                  <div className="lib-grid">
                    {LIBRARY.filter((d) => d.cat === cat).map((d) => (
                      <button
                        key={d.type}
                        className="lib-item"
                        draggable
                        onDragStart={(e) => { e.dataTransfer.setData('application/x-planify', d.type); e.dataTransfer.effectAllowed = 'copy'; }}
                        onClick={() => addItem(d.type)}
                        title={`${d.name} (${d.w}×${d.h} cm), click or drag onto the plan`}
                      >
                        <MiniShape def={d} />
                        <span>{d.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          </aside>
        )}

        <div className="stage">
          {mode === '3d' ? (
            <Suspense fallback={<div className="busy"><div className="spinner" /> Loading 3D view…</div>}>
              <View3D plan={plan} />
            </Suspense>
          ) : (
          <Canvas
            plan={plan}
            bg={bg}
            showBg={showBg}
            bgOpacity={bgOpacity}
            tool={tool}
            setTool={setTool}
            readOnly={readOnly}
            selection={selection}
            setSelection={setSelection}
            record={record}
            change={setPlan}
            showDims={showDims}
            snap={snap}
            drawThickness={drawThickness}
            fitKey={fitKey}
            apiRef={canvasApi}
            onDropItem={(t, p) => addItem(t, p)}
            onDropFile={importFile}
          />
          )}
          {mode === '2d' && isEmpty && !busy && !bg && !readOnly && (
            <div className="empty">
              <h2>Turn a floor plan into an editable 2D model</h2>
              <p>Upload a photo or scan of a home or flat plan. Planify finds the walls, rooms, doors and windows, so you can move furniture, change colours, export to CAD and share a link.</p>
              <div className="empty-actions">
                <button className="primary" onClick={() => fileInput.current?.click()}>Upload floor plan</button>
                <button onClick={loadSample}>Try a sample</button>
                <button onClick={() => setTool('wall')}>Draw from scratch</button>
              </div>
            </div>
          )}
          {busy && <div className="busy"><div className="spinner" /> Detecting walls and rooms…</div>}
          {toast && <div className="toast">{toast}</div>}
          {readOnly && <div className="ro-badge">View only · {plan.rooms.length} rooms · {totalArea.toFixed(1)} m²</div>}
        </div>

        {!readOnly && (
          <aside className="panel right">
            <Properties
              plan={plan}
              selection={selection}
              setPlan={setPlan}
              apply={apply}
              record={record}
              updateItem={updateItem}
              onDelete={deleteSelection}
              onDuplicate={duplicate}
              totalArea={totalArea}
              onNew={newPlan}
              onLoadJson={() => jsonInput.current?.click()}
              flash={flash}
            />
            <input ref={jsonInput} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ''; }} />
          </aside>
        )}
      </div>

      {shareOpen && <ShareModal plan={plan} hasBg={!!bg} onClose={() => setShareOpen(false)} />}
    </div>
  );
}

function Logo() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square">
      <path d="M3 3h18v18H3z" /><path d="M12 3v7M12 14v7M3 12h5M16 12h5" />
    </svg>
  );
}

function ToolBtn({ t, cur, set, label, k, icon }: { t: Tool; cur: Tool; set(t: Tool): void; label: string; k: string; icon: string }) {
  return (
    <button className={'tool' + (cur === t ? ' active' : '')} onClick={() => set(t)} title={`${label} (${k})`}>
      <span className="ti">{icon}</span>{label}
    </button>
  );
}

function MiniShape({ def }: { def: ItemDef }) {
  const pad = Math.max(def.w, def.h) * 0.06;
  return (
    <svg viewBox={`${-pad} ${-pad} ${def.w + pad * 2} ${def.h + pad * 2}`} width="44" height="36" preserveAspectRatio="xMidYMid meet">
      {def.shape(def.w, def.h).map((p, i) => <PrimSvg key={i} p={p} color={def.color} sw={Math.max(def.w, def.h) / 50} />)}
    </svg>
  );
}

function Swatches({ colors, value, onPick }: { colors: string[]; value: string; onPick(c: string): void }) {
  return (
    <div className="swatches">
      {colors.map((c) => (
        <button key={c} className={'sw' + (c.toLowerCase() === value.toLowerCase() ? ' on' : '')} style={{ background: c }} onClick={() => onPick(c)} aria-label={c} />
      ))}
      <label className="sw custom" title="Custom colour">
        <input type="color" value={value} onChange={(e) => onPick(e.target.value)} />
      </label>
    </div>
  );
}

function Num({ label, value, onChange, unit, step = 1, min }: { label: string; value: number; onChange(v: number): void; unit?: string; step?: number; min?: number }) {
  const [txt, setTxt] = useState(String(Math.round(value * 10) / 10));
  useEffect(() => setTxt(String(Math.round(value * 10) / 10)), [value]);
  const commit = () => { const v = Number(txt); if (Number.isFinite(v) && (min === undefined || v >= min)) onChange(v); else setTxt(String(Math.round(value * 10) / 10)); };
  return (
    <label className="row">
      {label}
      <span>
        <input type="number" step={step} value={txt} onChange={(e) => setTxt(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
        {unit}
      </span>
    </label>
  );
}

interface PropsP {
  plan: Plan;
  selection: Selection;
  setPlan(p: Plan): void;
  apply(fn: (p: Plan) => Plan): void;
  record(): void;
  updateItem(id: string, patch: Partial<Item>, rec?: boolean): void;
  onDelete(): void;
  onDuplicate(): void;
  totalArea: number;
  onNew(): void;
  onLoadJson(): void;
  flash(m: string): void;
}

function Properties({ plan, selection, apply, record, setPlan, updateItem, onDelete, onDuplicate, totalArea, onNew, onLoadJson, flash }: PropsP) {
  if (selection?.kind === 'item') {
    const it = plan.items.find((x) => x.id === selection.id);
    if (!it) return null;
    const def = LIB_BY_TYPE[it.type];
    return (
      <section>
        <h3>{def?.name ?? 'Object'}</h3>
        <label className="row">Label <input className="text" value={it.label ?? ''} placeholder="optional" onFocus={record} onChange={(e) => updateItem(it.id, { label: e.target.value }, false)} /></label>
        <h4>Colour</h4>
        <Swatches colors={ITEM_COLORS} value={it.color} onPick={(c) => updateItem(it.id, { color: c })} />
        <h4>Size</h4>
        <Num label="Width" unit="cm" value={it.w} min={5} onChange={(v) => updateItem(it.id, def?.square ? { w: v, h: v } : { w: v })} />
        {!def?.square && <Num label="Depth" unit="cm" value={it.h} min={5} onChange={(v) => updateItem(it.id, { h: v })} />}
        <Num label="Rotation" unit="°" value={it.rot} onChange={(v) => updateItem(it.id, { rot: ((v % 360) + 360) % 360 })} />
        <div className="btn-row">
          <button onClick={() => updateItem(it.id, { rot: (it.rot + 90) % 360 })} title="R">Rotate 90°</button>
          <button onClick={onDuplicate} title="Ctrl+D">Duplicate</button>
        </div>
        <button className="danger wide" onClick={onDelete}>Delete</button>
      </section>
    );
  }
  if (selection?.kind === 'wall') {
    const w = plan.walls.find((x) => x.id === selection.id);
    if (!w) return null;
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    const setLen = (v: number) => {
      if (v <= 0 || len === 0) return;
      const k = v / len;
      apply((p) => ({ ...p, walls: p.walls.map((x) => (x.id === w.id ? { ...x, x2: w.x1 + (w.x2 - w.x1) * k, y2: w.y1 + (w.y2 - w.y1) * k } : x)) }));
    };
    const calibrate = () => {
      const v = prompt('Real length of this wall in cm (the whole plan is rescaled to match):', String(Math.round(len)));
      const real = Number(v);
      if (!v || !Number.isFinite(real) || real <= 0) return;
      const k = real / len;
      apply((p) => ({
        ...p,
        walls: p.walls.map((x) => ({ ...x, x1: x.x1 * k, y1: x.y1 * k, x2: x.x2 * k, y2: x.y2 * k, t: x.t * k })),
        rooms: p.rooms.map((r) => ({ ...r, points: r.points.map(([x, y]) => [x * k, y * k] as Pt) })),
        items: p.items.map((i) => ({ ...i, x: i.x * k, y: i.y * k, ...(LIB_BY_TYPE[i.type]?.cat === 'Openings' ? { w: i.w * k, h: i.h * k } : {}) })),
      }));
      flash(`Plan rescaled by ×${k.toFixed(3)}`);
    };
    return (
      <section>
        <h3>Wall</h3>
        <Num label="Length" unit="cm" value={len} min={1} onChange={setLen} />
        <Num label="Thickness" unit="cm" value={w.t} min={1} onChange={(v) => apply((p) => ({ ...p, walls: p.walls.map((x) => (x.id === w.id ? { ...x, t: v } : x)) }))} />
        <h4>Colour</h4>
        <Swatches colors={['#2b2d31', '#5d4037', '#455a64', '#8d6e63', '#9e9e9e', '#b71c1c']} value={w.color || plan.wallColor} onPick={(c) => apply((p) => ({ ...p, walls: p.walls.map((x) => (x.id === w.id ? { ...x, color: c } : x)) }))} />
        <button className="wide" onClick={calibrate}>Set real length to scale the plan…</button>
        <p className="hint">Drag the round handles to move the ends. Joined walls move together.</p>
        <button className="danger wide" onClick={onDelete}>Delete wall</button>
      </section>
    );
  }
  if (selection?.kind === 'room') {
    const r = plan.rooms.find((x) => x.id === selection.id);
    if (!r) return null;
    const upd = (patch: Partial<typeof r>, rec = true) => {
      const fn = (p: Plan) => ({ ...p, rooms: p.rooms.map((x) => (x.id === r.id ? { ...x, ...patch } : x)) });
      if (rec) apply(fn); else setPlan(fn(plan));
    };
    return (
      <section>
        <h3>Room</h3>
        <label className="row">Name <input className="text" value={r.name} onFocus={record} onChange={(e) => upd({ name: e.target.value }, false)} /></label>
        <div className="chips">
          {['Living room', 'Bedroom', 'Kitchen', 'Bathroom', 'Dining', 'Hall', 'Balcony', 'Study', 'Storage'].map((n) => (
            <button key={n} className="chip" onClick={() => upd({ name: n })}>{n}</button>
          ))}
        </div>
        <h4>Floor colour</h4>
        <Swatches colors={ROOM_COLORS} value={r.color} onPick={(c) => upd({ color: c })} />
        <p className="stat"><b>{(polygonArea(r.points) / 10000).toFixed(2)} m²</b> · {(polygonArea(r.points) / 929.03).toFixed(0)} sq ft</p>
        <p className="hint">Drag the round handles to reshape the room.</p>
        <button className="danger wide" onClick={onDelete}>Delete room</button>
      </section>
    );
  }
  return (
    <section>
      <h3>Plan</h3>
      <div className="stats">
        <div><b>{plan.rooms.length}</b><span>rooms</span></div>
        <div><b>{totalArea.toFixed(1)}</b><span>m²</span></div>
        <div><b>{plan.walls.length}</b><span>walls</span></div>
        <div><b>{plan.items.length}</b><span>objects</span></div>
      </div>
      <h4>Wall colour</h4>
      <Swatches colors={['#2b2d31', '#5d4037', '#455a64', '#8d6e63', '#9e9e9e']} value={plan.wallColor} onPick={(c) => apply((p) => ({ ...p, wallColor: c, walls: p.walls.map((w) => ({ ...w, color: undefined })) }))} />
      <h4>Background</h4>
      <Swatches colors={['#ffffff', '#f7f5f0', '#eef2f7', '#f1f8f4']} value={plan.bgColor} onPick={(c) => apply((p) => ({ ...p, bgColor: c }))} />
      <p className="hint">Click a wall, room or object to edit it. Delete removes it, R rotates it, Ctrl+D duplicates it.</p>
      <div className="btn-row">
        <button onClick={onLoadJson}>Open .json</button>
        <button onClick={onNew}>New plan</button>
      </div>
    </section>
  );
}

function ShareModal({ plan, hasBg, onClose }: { plan: Plan; hasBg: boolean; onClose(): void }) {
  const links = shareLinks(plan);
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (k: string, v: string) => {
    try { await navigator.clipboard.writeText(v); setCopied(k); setTimeout(() => setCopied(null), 1500); } catch { prompt('Copy this link:', v); }
  };
  return (
    <div className="modal-bg" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <h2>Share “{plan.name}”</h2>
        <p className="hint">The plan is stored inside the link, so anyone with the link can open it without an account.{hasBg ? ' The original uploaded image is not included.' : ''}</p>
        <label>View-only link</label>
        <div className="link-row">
          <input readOnly value={links.view} onFocus={(e) => e.target.select()} />
          <button className="primary" onClick={() => copy('view', links.view)}>{copied === 'view' ? 'Copied ✓' : 'Copy'}</button>
        </div>
        <label>Editable copy link</label>
        <div className="link-row">
          <input readOnly value={links.edit} onFocus={(e) => e.target.select()} />
          <button onClick={() => copy('edit', links.edit)}>{copied === 'edit' ? 'Copied ✓' : 'Copy'}</button>
        </div>
        <p className="hint">Recipients of the editable link get their own copy. Your plan does not change. Link size: {(links.size / 1024).toFixed(1)} KB.</p>
        <p className="hint">To send a CAD model, use <b>Export → DXF</b>.</p>
        <div className="btn-row end"><button onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}
