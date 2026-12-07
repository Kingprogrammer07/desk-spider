import * as THREE from 'three';
import type { SpeciesSpec } from '../shared/types';

export interface ChitinTextureSet {
  abdomenMap: THREE.Texture;
  carapaceMap: THREE.Texture;
  legMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  bumpMap: THREE.Texture;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context unavailable');
  }
  return [canvas, ctx];
}

function seededNoise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function scatterOrganicMottle(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: () => number,
  count: number,
  colors: string[],
  maxRadius: number,
): void {
  for (let i = 0; i < count; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 1.2 + rng() * maxRadius;
    ctx.fillStyle = colors[Math.floor(rng() * colors.length)];
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.5 + rng() * 0.9), rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function createChitinTextures(
  spec: SpeciesSpec,
  tintHex?: string,
): ChitinTextureSet {
  const size = 512;
  const rng = seededNoise(
    spec.id === 'jumping' ? 101 : spec.id === 'wolf' ? 202 : 303,
  );
  const accent = tintHex || spec.accentColorHex;

  // 1. Abdomen texture (high-res organic dorsal patterns + mottling)
  const [abdCanvas, abdCtx] = makeCanvas(size);
  const grad = abdCtx.createRadialGradient(
    size * 0.5,
    size * 0.45,
    size * 0.04,
    size * 0.5,
    size * 0.5,
    size * 0.56,
  );
  grad.addColorStop(0, spec.baseColorHex);
  grad.addColorStop(0.7, spec.baseColorHex);
  grad.addColorStop(1, '#070709');
  abdCtx.fillStyle = grad;
  abdCtx.fillRect(0, 0, size, size);

  if (spec.id === 'jumping') {
    scatterOrganicMottle(
      abdCtx,
      size,
      rng,
      420,
      ['rgba(154,107,62,0.18)', 'rgba(28,22,19,0.38)', 'rgba(84,56,34,0.22)'],
      14,
    );
    // Natural dorsal chevron band & paired pale cream-russet spots of Phidippus regius
    abdCtx.fillStyle = 'rgba(203, 183, 153, 0.85)';
    abdCtx.beginPath();
    abdCtx.ellipse(size * 0.5, size * 0.34, size * 0.11, size * 0.055, 0, 0, Math.PI * 2);
    abdCtx.fill();

    abdCtx.fillStyle = accent;
    abdCtx.beginPath();
    abdCtx.ellipse(size * 0.38, size * 0.55, size * 0.048, size * 0.036, -0.35, 0, Math.PI * 2);
    abdCtx.ellipse(size * 0.62, size * 0.55, size * 0.048, size * 0.036, 0.35, 0, Math.PI * 2);
    abdCtx.ellipse(size * 0.41, size * 0.68, size * 0.035, size * 0.024, -0.25, 0, Math.PI * 2);
    abdCtx.ellipse(size * 0.59, size * 0.68, size * 0.035, size * 0.024, 0.25, 0, Math.PI * 2);
    abdCtx.fill();
  } else if (spec.id === 'wolf') {
    scatterOrganicMottle(
      abdCtx,
      size,
      rng,
      650,
      ['rgba(156,131,99,0.24)', 'rgba(32,24,17,0.36)', 'rgba(110,85,58,0.28)'],
      12,
    );
    // Cardiac mark & mottled chevrons
    abdCtx.fillStyle = 'rgba(180, 156, 122, 0.65)';
    abdCtx.beginPath();
    abdCtx.ellipse(size * 0.5, size * 0.38, size * 0.055, size * 0.22, 0, 0, Math.PI * 2);
    abdCtx.fill();
    for (let i = 0; i < 6; i++) {
      const y = size * (0.24 + i * 0.095);
      abdCtx.strokeStyle = i % 2 === 0 ? 'rgba(26,19,13,0.75)' : 'rgba(168,144,112,0.55)';
      abdCtx.lineWidth = 10;
      abdCtx.beginPath();
      abdCtx.moveTo(size * 0.2, y + 18);
      abdCtx.lineTo(size * 0.5, y - 8);
      abdCtx.lineTo(size * 0.8, y + 18);
      abdCtx.stroke();
    }
  } else {
    // Black Widow wet obsidian + crisp crimson hourglass
    abdCtx.fillStyle = '#050608';
    abdCtx.fillRect(0, 0, size, size);
    const sheen = abdCtx.createRadialGradient(
      size * 0.42,
      size * 0.36,
      8,
      size * 0.5,
      size * 0.5,
      size * 0.52,
    );
    sheen.addColorStop(0, 'rgba(255,255,255,0.06)');
    sheen.addColorStop(1, 'rgba(0,0,0,0)');
    abdCtx.fillStyle = sheen;
    abdCtx.fillRect(0, 0, size, size);

    abdCtx.fillStyle = accent;
    abdCtx.beginPath();
    abdCtx.moveTo(size * 0.42, size * 0.37);
    abdCtx.lineTo(size * 0.58, size * 0.37);
    abdCtx.lineTo(size * 0.5, size * 0.5);
    abdCtx.closePath();
    abdCtx.fill();
    abdCtx.beginPath();
    abdCtx.moveTo(size * 0.5, size * 0.49);
    abdCtx.lineTo(size * 0.59, size * 0.63);
    abdCtx.lineTo(size * 0.41, size * 0.63);
    abdCtx.closePath();
    abdCtx.fill();
  }

  // Fine hair-follicle stipples
  for (let i = 0; i < 2400; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const a = 0.03 + rng() * 0.09;
    abdCtx.fillStyle = rng() > 0.45 ? `rgba(0,0,0,${a * 1.5})` : `rgba(255,245,230,${a * 0.7})`;
    abdCtx.fillRect(x, y, 1.5, 1.5);
  }

  // 2. Carapace texture
  const [carCanvas, carCtx] = makeCanvas(size);
  carCtx.fillStyle = spec.baseColorHex;
  carCtx.fillRect(0, 0, size, size);
  if (spec.id === 'wolf') {
    scatterOrganicMottle(
      carCtx,
      size,
      rng,
      400,
      ['rgba(156,131,99,0.2)', 'rgba(24,18,12,0.35)'],
      11,
    );
    carCtx.fillStyle = 'rgba(182,158,124,0.72)';
    carCtx.fillRect(size * 0.455, size * 0.06, size * 0.09, size * 0.88);
    carCtx.fillStyle = 'rgba(165,142,112,0.42)';
    carCtx.fillRect(size * 0.16, size * 0.08, size * 0.07, size * 0.84);
    carCtx.fillRect(size * 0.77, size * 0.08, size * 0.07, size * 0.84);
  } else if (spec.id === 'jumping') {
    scatterOrganicMottle(
      carCtx,
      size,
      rng,
      360,
      ['rgba(120,84,48,0.18)', 'rgba(12,11,13,0.42)'],
      10,
    );
    // Subtle lighter eyebrow / lateral cheek scale stripe
    carCtx.fillStyle = 'rgba(203,183,153,0.28)';
    carCtx.fillRect(0, size * 0.42, size, size * 0.14);
  }
  for (let i = 0; i < 1600; i++) {
    carCtx.fillStyle = `rgba(0,0,0,${0.04 + rng() * 0.08})`;
    carCtx.fillRect(rng() * size, rng() * size, 1.5, 1.5);
  }

  // 3. Natural banded chitin leg texture (annulated rings along V axis)
  const [legCanvas, legCtx] = makeCanvas(256);
  legCtx.fillStyle = spec.baseColorHex;
  legCtx.fillRect(0, 0, 256, 256);
  if (spec.id !== 'black_widow') {
    const bands =
      spec.id === 'jumping'
        ? [
            [0.0, '#121012'],
            [0.24, '#3a2a1d'],
            [0.44, spec.secondaryColorHex],
            [0.64, '#241b14'],
            [0.82, spec.secondaryColorHex],
            [1.0, '#0f0e10'],
          ]
        : [
            [0.0, '#231b14'],
            [0.25, '#6d5740'],
            [0.48, '#2d231a'],
            [0.72, '#8b7255'],
            [1.0, '#1e1711'],
          ];
    const lGrad = legCtx.createLinearGradient(0, 0, 0, 256);
    for (const [stop, col] of bands as Array<[number, string]>) {
      lGrad.addColorStop(stop, col);
    }
    legCtx.fillStyle = lGrad;
    legCtx.fillRect(0, 0, 256, 256);
    scatterOrganicMottle(
      legCtx,
      256,
      rng,
      260,
      ['rgba(0,0,0,0.22)', 'rgba(210,185,150,0.12)'],
      6,
    );
  }

  // 4. Roughness & Bump maps
  const [roughCanvas, roughCtx] = makeCanvas(size);
  const [bumpCanvas, bumpCtx] = makeCanvas(size);
  const baseVal = Math.round(spec.chitinRoughness * 255);
  roughCtx.fillStyle = `rgb(${baseVal},${baseVal},${baseVal})`;
  roughCtx.fillRect(0, 0, size, size);
  bumpCtx.fillStyle = 'rgb(128,128,128)';
  bumpCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 3600; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const delta = Math.round((rng() - 0.5) * 60);
    const rv = Math.max(10, Math.min(248, baseVal + delta));
    const bv = Math.max(30, Math.min(230, 128 + delta * 2));
    roughCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    roughCtx.fillRect(x, y, 2, 2);
    bumpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bumpCtx.fillRect(x, y, 2, 2);
  }

  const abdomenMap = new THREE.CanvasTexture(abdCanvas);
  abdomenMap.colorSpace = THREE.SRGBColorSpace;
  const carapaceMap = new THREE.CanvasTexture(carCanvas);
  carapaceMap.colorSpace = THREE.SRGBColorSpace;
  const legMap = new THREE.CanvasTexture(legCanvas);
  legMap.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);

  return { abdomenMap, carapaceMap, legMap, roughnessMap, bumpMap };
}
