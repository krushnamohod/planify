import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Plan } from './types';
import { planBounds } from './geom';
import { buildPlanGroup, disposeGroup } from './scene3d';

interface Ctx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  sun: THREE.DirectionalLight;
  content: THREE.Group | null;
}

export default function View3D({ plan }: { plan: Plan }) {
  const wrap = useRef<HTMLDivElement>(null);
  const ctx = useRef<Ctx | null>(null);
  const fitted = useRef(false);
  const [wallH, setWallH] = useState(260);

  // one-time setup
  useEffect(() => {
    const el = wrap.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#e9eef4');
    const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 500);
    camera.position.set(10, 12, 14);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.minDistance = 0.5;
    controls.maxDistance = 200;

    scene.add(new THREE.HemisphereLight('#ffffff', '#b8b2a7', 1.6));
    const sun = new THREE.DirectionalLight('#fff6e8', 2.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    scene.add(sun, sun.target);

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: '#dfe3e8', roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    ctx.current = { renderer, scene, camera, controls, sun, content: null };

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let raf = 0;
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      if (ctx.current?.content) disposeGroup(ctx.current.content);
      ground.geometry.dispose();
      (ground.material as THREE.Material).dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      ctx.current = null;
    };
  }, []);

  const resetView = () => {
    const c = ctx.current;
    if (!c) return;
    const b = planBounds(plan) ?? { x0: -300, y0: -300, x1: 300, y1: 300 };
    const cx = (b.x0 + b.x1) / 200, cz = (b.y0 + b.y1) / 200;
    const size = Math.max(4, (b.x1 - b.x0) / 100, (b.y1 - b.y0) / 100);
    c.controls.target.set(cx, 0, cz);
    c.camera.position.set(cx + size * 0.35, size * 0.95, cz + size * 0.95);
    c.controls.update();
  };

  // (re)build scene content whenever the plan or wall height changes
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    if (c.content) { c.scene.remove(c.content); disposeGroup(c.content); }
    const g = buildPlanGroup(plan, wallH);
    g.scale.setScalar(0.01); // cm → m
    c.scene.add(g);
    c.content = g;

    const b = planBounds(plan) ?? { x0: -300, y0: -300, x1: 300, y1: 300 };
    const cx = (b.x0 + b.x1) / 200, cz = (b.y0 + b.y1) / 200;
    const size = Math.max(4, (b.x1 - b.x0) / 100, (b.y1 - b.y0) / 100);
    c.sun.position.set(cx + size * 0.4, size * 1.2, cz + size * 0.6);
    c.sun.target.position.set(cx, 0, cz);
    const sc = c.sun.shadow.camera;
    sc.left = sc.bottom = -size * 0.9;
    sc.right = sc.top = size * 0.9;
    sc.near = 0.1;
    sc.far = size * 4;
    sc.updateProjectionMatrix();
    if (!fitted.current) { fitted.current = true; resetView(); }
  }, [plan, wallH]);

  const saveImage = () => {
    const c = ctx.current;
    if (!c) return;
    c.renderer.render(c.scene, c.camera);
    const a = document.createElement('a');
    a.href = c.renderer.domElement.toDataURL('image/png');
    a.download = `${plan.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'plan'}-3d.png`;
    a.click();
  };

  return (
    <div className="view3d">
      <div className="view3d-canvas" ref={wrap} />
      <div className="view3d-bar">
        <label>
          Wall height
          <input type="range" min={20} max={300} step={10} value={wallH} onChange={(e) => setWallH(Number(e.target.value))} />
          <span>{(wallH / 100).toFixed(1)} m</span>
        </label>
        <button onClick={() => setWallH(wallH > 120 ? 100 : 260)}>{wallH > 120 ? 'Cutaway' : 'Full height'}</button>
        <button onClick={resetView}>Reset view</button>
        <button onClick={saveImage}>Save image</button>
      </div>
      <div className="view3d-hint">Drag to orbit · Right-drag to pan · Scroll to zoom</div>
    </div>
  );
}
