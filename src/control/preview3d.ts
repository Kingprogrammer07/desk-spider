import * as THREE from 'three';
import { getSpeciesSpec } from '../shared/species';
import type { PetProfile } from '../shared/types';
import { GlbSpiderRig, loadCachedGlb } from '../engine/glbSpiderRig';
import type { SpiderRigLike } from '../engine/spiderModel';
import { CALM_FPS, FramePacer } from '../shared/framePacing';

export class PreviewStudio {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private rig: SpiderRigLike | null = null;
  private currentSig = '';
  private yaw = -0.45;
  private dragging = false;
  private movedDist = 0;
  private lastX = 0;
  private animId = 0;
  private time = 0;
  private happyBurstUntil = 0;
  private baseMat: THREE.MeshStandardMaterial | null = null;
  private ringMat: THREE.MeshBasicMaterial | null = null;
  /** A slow turntable: 30 fps looks the same and costs half (or 1/8 on a 240 Hz screen). */
  private readonly pacer = new FramePacer();

  constructor(container: HTMLElement) {
    const w = Math.max(280, container.clientWidth || 360);
    const h = Math.max(220, container.clientHeight || 260);

    this.camera = new THREE.PerspectiveCamera(36, w / h, 1, 800);
    this.camera.position.set(0, -105, 86);
    this.camera.up.set(0, 0, 1);
    this.camera.lookAt(0, 0, 6);

    this.renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    const hemi = new THREE.HemisphereLight(0xf8fafc, 0x1e293b, 1.35);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfffbeb, 2.4);
    key.position.set(60, -80, 140);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -90;
    key.shadow.camera.right = 90;
    key.shadow.camera.top = 90;
    key.shadow.camera.bottom = -90;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x10b981, 0.75);
    rim.position.set(-80, 75, 45);
    this.scene.add(rim);

    // Subtle terrarium stone pedestal + soft shadow receiver
    const baseGeo = new THREE.CircleGeometry(68, 48);
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x151921,
      roughness: 0.9,
      metalness: 0.08,
    });
    this.baseMat = baseMat;
    const baseDisc = new THREE.Mesh(baseGeo, baseMat);
    baseDisc.receiveShadow = true;
    baseDisc.position.set(0, 0, -0.5);
    this.scene.add(baseDisc);

    const ringGeo = new THREE.RingGeometry(67, 68.5, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x2a313c,
      side: THREE.DoubleSide,
    });
    this.ringMat = ringMat;
    this.refreshPalette();
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(0, 0, -0.3);
    this.scene.add(ring);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.movedDist = 0;
      this.lastX = e.clientX;
      dom.setPointerCapture(e.pointerId);
    });
    dom.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      this.movedDist += Math.abs(dx);
      this.lastX = e.clientX;
      this.yaw += dx * 0.012;
    });
    dom.addEventListener('pointerup', (e) => {
      this.dragging = false;
      dom.releasePointerCapture(e.pointerId);
      if (this.movedDist < 5) {
        this.happyBurstUntil = this.time + 2.2;
      }
    });

    const ro = new ResizeObserver(() => {
      const nw = Math.max(240, container.clientWidth);
      const nh = Math.max(200, container.clientHeight);
      this.camera.aspect = nw / nh;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(nw, nh);
    });
    ro.observe(container);

    this.loop(performance.now());
    void loadCachedGlb('/models/black_widow.glb');
    void loadCachedGlb('/models/jumping.glb');
    void loadCachedGlb('/models/wolf.glb');
  }

  setPet(pet: PetProfile): void {
    const sig = `${pet.species}:${pet.tintHex}`;
    if (sig !== this.currentSig) {
      this.currentSig = sig;
      if (this.rig) {
        this.scene.remove(this.rig.root);
        this.rig.dispose();
      }
      const spec = getSpeciesSpec(pet.species);
      this.rig = new GlbSpiderRig(spec, { x: 0, y: 0, z: 0 }, 0, pet.tintHex);
      this.scene.add(this.rig.root);
    }
    this.rig?.setGrowthScale(Math.min(1.55, Math.max(0.75, pet.scale)));
  }

  /** Pedestal colours follow the Terrarium theme (CSS tokens --pedestal, --pedestal-ring). */
  refreshPalette(): void {
    const css = getComputedStyle(document.documentElement);
    const read = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
    this.baseMat?.color.set(read('--pedestal', '#151921'));
    this.ringMat?.color.set(read('--pedestal-ring', '#2a313c'));
  }

  private loop = (nowMs: number): void => {
    this.animId = requestAnimationFrame(this.loop);
    // The Terrarium is usually hidden in the tray: draw nothing nobody can see.
    if (document.hidden) return;
    const step = this.pacer.tick(nowMs, CALM_FPS);
    if (step === null) return;
    // Real time, so the turntable spins at the same speed on any refresh rate.
    const dt = Math.min(0.1, step);
    this.time += dt;
    if (!this.dragging) {
      this.yaw += 0.22 * dt;
    }

    if (this.rig) {
      const angle = this.yaw - Math.PI * 0.5;
      const pos = { x: 0, y: 0, z: 0 };
      this.rig.scheduler.resetAllFeet(pos, angle);
      const isHappy = this.time < this.happyBurstUntil;
      this.rig.syncVisual(pos, angle, 0, 0, this.time, {
        happyDance: isHappy,
        grooming: !isHappy && Math.sin(this.time * 0.45) > 0.72,
        speed: !isHappy && Math.sin(this.time * 0.45) < -0.55 ? 75 : 0,
        headTiltRad: Math.sin(this.time * 1.4) * 0.12,
        fullness: 0.35,
      });
    }

    this.renderer.render(this.scene, this.camera);
  };

  /**
   * PNG portrait of the spider as currently posed in the studio. Renders a fresh frame
   * and reads it back in the same task, so no preserveDrawingBuffer is needed.
   */
  capturePng(): Promise<Uint8Array> {
    this.renderer.render(this.scene, this.camera);
    return new Promise((resolve, reject) => {
      this.renderer.domElement.toBlob((blob) => {
        if (!blob) {
          reject(new Error('canvas_capture_failed'));
          return;
        }
        blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
      }, 'image/png');
    });
  }

  dispose(): void {
    cancelAnimationFrame(this.animId);
    this.rig?.dispose();
    this.renderer.dispose();
  }
}
