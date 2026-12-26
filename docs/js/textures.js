import * as THREE from '../vendor/three/three.module.min.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function toTexture(canvas, { repeatX = 1, repeatY = 1, srgb = true } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createBarkTextures() {
  const w = 256, h = 256;
  const col = makeCanvas(w, h);
  const bump = makeCanvas(w, h);
  const c = col.getContext('2d');
  const b = bump.getContext('2d');
  const rand = mulberry32(101);

  c.fillStyle = '#473628';
  c.fillRect(0, 0, w, h);
  b.fillStyle = '#707070';
  b.fillRect(0, 0, w, h);

  // Vertical bark fissures and ridges
  for (let i = 0; i < 160; i++) {
    const x = rand() * w;
    const rw = 2 + rand() * 8;
    const dark = rand() > 0.45;
    c.fillStyle = dark
      ? `rgba(${34 + Math.floor(rand() * 20)}, ${25 + Math.floor(rand() * 14)}, ${18 + Math.floor(rand() * 10)}, 0.72)`
      : `rgba(${88 + Math.floor(rand() * 28)}, ${70 + Math.floor(rand() * 22)}, ${52 + Math.floor(rand() * 16)}, 0.55)`;
    c.fillRect(x, 0, rw, h);

    b.fillStyle = dark ? 'rgba(30,30,30,0.7)' : 'rgba(215,215,215,0.6)';
    b.fillRect(x, 0, rw, h);
  }

  // Horizontal bark cracks & moss flecks
  for (let i = 0; i < 320; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const len = 6 + rand() * 28;
    c.fillStyle = 'rgba(24, 18, 12, 0.45)';
    c.fillRect(x, y, 2 + rand() * 3, len);
    b.fillStyle = 'rgba(18, 18, 18, 0.65)';
    b.fillRect(x, y, 2 + rand() * 3, len);
  }
  for (let i = 0; i < 45; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 4 + rand() * 10;
    c.fillStyle = `rgba(${64 + Math.floor(rand() * 30)}, ${92 + Math.floor(rand() * 32)}, ${44 + Math.floor(rand() * 18)}, 0.35)`;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }

  return {
    map: toTexture(col, { repeatX: 2, repeatY: 6, srgb: true }),
    bumpMap: toTexture(bump, { repeatX: 2, repeatY: 6, srgb: false }),
  };
}

export function createForestFloorTextures() {
  const w = 512, h = 512;
  const col = makeCanvas(w, h);
  const bump = makeCanvas(w, h);
  const c = col.getContext('2d');
  const b = bump.getContext('2d');
  const rand = mulberry32(202);

  c.fillStyle = '#333b24';
  c.fillRect(0, 0, w, h);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, w, h);

  // Moss & dark humus patches
  for (let i = 0; i < 240; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 12 + rand() * 44;
    const isMoss = rand() > 0.38;
    c.fillStyle = isMoss
      ? `rgba(${48 + Math.floor(rand() * 34)}, ${74 + Math.floor(rand() * 38)}, ${30 + Math.floor(rand() * 18)}, 0.36)`
      : `rgba(${56 + Math.floor(rand() * 24)}, ${41 + Math.floor(rand() * 18)}, ${26 + Math.floor(rand() * 14)}, 0.42)`;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();

    b.fillStyle = isMoss ? 'rgba(175,175,175,0.28)' : 'rgba(75,75,75,0.32)';
    b.beginPath();
    b.arc(x, y, r * 0.7, 0, Math.PI * 2);
    b.fill();
  }

  // Scattered fallen leaves (golden, russet, dried oak)
  const leafColors = ['#7c4b23', '#965d2a', '#644120', '#a97434', '#553a1e', '#4c5e2a'];
  for (let i = 0; i < 720; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const rx = 3 + rand() * 6;
    const ry = 1.8 + rand() * 3.5;
    const angle = rand() * Math.PI;
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.fillStyle = leafColors[Math.floor(rand() * leafColors.length)];
    c.globalAlpha = 0.75;
    c.beginPath();
    c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();

    b.save();
    b.translate(x, y);
    b.rotate(angle);
    b.fillStyle = 'rgba(210,210,210,0.45)';
    b.beginPath();
    b.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    b.fill();
    b.restore();
  }

  // Fine twigs & soil grit
  for (let i = 0; i < 200; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const ang = rand() * Math.PI;
    const len = 6 + rand() * 18;
    c.strokeStyle = 'rgba(42, 30, 18, 0.55)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    c.stroke();
  }

  return {
    map: toTexture(col, { repeatX: 22, repeatY: 22, srgb: true }),
    bumpMap: toTexture(bump, { repeatX: 22, repeatY: 22, srgb: false }),
  };
}

export function createAsphaltTextures() {
  const w = 256, h = 256;
  const col = makeCanvas(w, h);
  const bump = makeCanvas(w, h);
  const c = col.getContext('2d');
  const b = bump.getContext('2d');
  const rand = mulberry32(303);

  c.fillStyle = '#33363b';
  c.fillRect(0, 0, w, h);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, w, h);

  // Aggregate mineral grain
  for (let i = 0; i < 4500; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const v = 40 + Math.floor(rand() * 44);
    c.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    c.fillRect(x, y, 2, 2);
    const bv = 90 + Math.floor(rand() * 80);
    b.fillStyle = `rgb(${bv},${bv},${bv})`;
    b.fillRect(x, y, 2, 2);
  }

  // Subtle tire wear tracks
  c.fillStyle = 'rgba(20, 22, 25, 0.25)';
  c.fillRect(0, 48, w, 46);
  c.fillRect(0, 162, w, 46);

  // Dashed center line (horizontal along X)
  c.fillStyle = 'rgba(232, 230, 220, 0.85)';
  c.fillRect(28, 124, 118, 8);

  // Edge lines
  c.fillStyle = 'rgba(218, 215, 205, 0.55)';
  c.fillRect(0, 10, w, 4);
  c.fillRect(0, 242, w, 4);

  return {
    map: toTexture(col, { repeatX: 18, repeatY: 1, srgb: true }),
    bumpMap: toTexture(bump, { repeatX: 18, repeatY: 1, srgb: false }),
  };
}

export function createWoodFenceTexture() {
  const w = 256, h = 256;
  const col = makeCanvas(w, h);
  const c = col.getContext('2d');
  const rand = mulberry32(404);

  c.fillStyle = '#75573c';
  c.fillRect(0, 0, w, h);

  const planks = 8;
  const pw = w / planks;
  for (let i = 0; i < planks; i++) {
    const shade = -14 + Math.floor(rand() * 28);
    c.fillStyle = `rgb(${117 + shade}, ${87 + Math.floor(shade * 0.8)}, ${60 + Math.floor(shade * 0.6)})`;
    c.fillRect(i * pw + 1, 0, pw - 2, h);

    // Wood grain lines
    for (let g = 0; g < 18; g++) {
      c.fillStyle = 'rgba(48, 32, 18, 0.22)';
      c.fillRect(i * pw + 2 + rand() * (pw - 5), 0, 1.3, h);
    }
    // Plank gap
    c.fillStyle = '#2d1e12';
    c.fillRect(i * pw, 0, 2, h);
  }
  // Horizontal rail shadow
  c.fillStyle = 'rgba(35, 24, 14, 0.26)';
  c.fillRect(0, 44, w, 12);
  c.fillRect(0, 198, w, 12);

  return toTexture(col, { repeatX: 3, repeatY: 1, srgb: true });
}

export function createPlasterTexture(baseHex = '#ddd3c0') {
  const w = 128, h = 128;
  const col = makeCanvas(w, h);
  const c = col.getContext('2d');
  const rand = mulberry32(505 + baseHex.charCodeAt(1));

  c.fillStyle = baseHex;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 1200; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const alpha = 0.04 + rand() * 0.07;
    c.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(50,40,30,${alpha})`;
    c.fillRect(x, y, 2, 2);
  }
  return toTexture(col, { repeatX: 3, repeatY: 2, srgb: true });
}

export function createRoofTileTexture(baseColor = '#8e4028') {
  const w = 256, h = 256;
  const col = makeCanvas(w, h);
  const c = col.getContext('2d');
  const rand = mulberry32(606 + baseColor.charCodeAt(1));

  c.fillStyle = baseColor;
  c.fillRect(0, 0, w, h);

  const rows = 10;
  const cols = 10;
  const rw = w / cols;
  const rh = h / rows;
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const ox = (r % 2) * (rw * 0.5);
      const x = (k * rw + ox) % w;
      const y = r * rh;
      c.fillStyle = rand() > 0.5 ? 'rgba(255,220,190,0.08)' : 'rgba(25,10,5,0.16)';
      c.fillRect(x, y, rw - 1, rh - 2);
      c.fillStyle = 'rgba(22, 10, 6, 0.36)';
      c.fillRect(x, y + rh - 3, rw, 3);
      c.fillRect(x, y, 1.5, rh);
    }
  }
  return toTexture(col, { repeatX: 4, repeatY: 3, srgb: true });
}

export function createSkyTexture(preset = 'golden-hour') {
  const canvas = makeCanvas(64, 256);
  const c = canvas.getContext('2d');
  const grad = c.createLinearGradient(0, 0, 0, 256);

  if (preset === 'daylight') {
    grad.addColorStop(0.0, '#2a68a8');
    grad.addColorStop(0.38, '#66a4d8');
    grad.addColorStop(0.66, '#bcd8ea');
    grad.addColorStop(0.84, '#dfeae0');
    grad.addColorStop(1.0, '#5a6e4c');
  } else if (preset === 'dusk') {
    grad.addColorStop(0.0, '#12182d');
    grad.addColorStop(0.34, '#2c3559');
    grad.addColorStop(0.60, '#7c5368');
    grad.addColorStop(0.78, '#cf7d4d');
    grad.addColorStop(0.90, '#6e4a38');
    grad.addColorStop(1.0, '#1f231e');
  } else {
    // golden-hour default: rich warm late-afternoon European forest sun
    grad.addColorStop(0.0, '#1e4268');
    grad.addColorStop(0.30, '#45769c');
    grad.addColorStop(0.56, '#9cb9b8');
    grad.addColorStop(0.74, '#ebc085');
    grad.addColorStop(0.86, '#e69b5a');
    grad.addColorStop(1.0, '#4a4a34');
  }

  c.fillStyle = grad;
  c.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createTexturePack() {
  return {
    bark: createBarkTextures(),
    forestFloor: createForestFloorTextures(),
    asphalt: createAsphaltTextures(),
    woodFence: createWoodFenceTexture(),
    plasterWarm: createPlasterTexture('#dfd5c3'),
    plasterOchre: createPlasterTexture('#d8c4a0'),
    plasterSage: createPlasterTexture('#cbd0c3'),
    roofTerracotta: createRoofTileTexture('#8e3f27'),
    roofSlate: createRoofTileTexture('#444b52'),
  };
}
