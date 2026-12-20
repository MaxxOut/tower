import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import { createRng } from '@/core/rng';

/** Procedural textures, drawn on a canvas at startup, no files. */

/** Ripple normal map: sum of sinusoids, seamless at the edges. */
export function rippleNormalMap(size = 256): Texture {
  const height = new Float32Array(size * size);
  const rng = createRng(7);
  // Many waves of varied frequency and direction so no repeat is visible. Integer frequencies keep it seamless.
  const waves = Array.from({ length: 18 }, () => {
    const f = 2 + rng() * 14;
    const a = rng() * Math.PI * 2;
    return {
      fx: Math.round(Math.cos(a) * f),
      fy: Math.round(Math.sin(a) * f),
      phase: rng() * Math.PI * 2,
      amp: (0.5 + rng() * 0.5) / Math.sqrt(f),
    };
  });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let h = 0;
      for (const w of waves) h += w.amp * Math.sin(((w.fx * x + w.fy * y) / size) * Math.PI * 2 + w.phase);
      height[y * size + x] = h;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 2.5;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 2.5;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      img.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  return tex;
}

/** Floor: parquet planks (`planks`) or tiles (`tiles`), a light base tinted by the material color. */
export function floorTexture(kind: 'planks' | 'tiles', size = 256): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createRng(kind === 'planks' ? 61 : 62);
  if (kind === 'planks') {
    const rows = 8;
    const h = size / rows;
    for (let r = 0; r < rows; r++) {
      let x = -rng() * size * 0.5;
      while (x < size) {
        const w = size * (0.35 + rng() * 0.4);
        const v = 205 + Math.floor(rng() * 45);
        ctx.fillStyle = `rgb(${v},${v - 8},${v - 18})`;
        ctx.fillRect(x + 1, r * h + 1, w - 2, h - 2);
        x += w;
      }
    }
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#8a7a66';
    ctx.fillRect(0, 0, size, size);
  } else {
    const n = 6;
    const c = size / n;
    ctx.fillStyle = '#b9b4ab';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = 232 + Math.floor(rng() * 20);
        ctx.fillStyle = `rgb(${v},${v},${v - 3})`;
        ctx.fillRect(x * c + 1.5, y * c + 1.5, c - 3, c - 3);
      }
    }
  }
  const tex = new CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** White stone cladding: uneven blocks in rows, light joints. */
export function stoneCladTexture(size = 256): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#B9B3A8';
  ctx.fillRect(0, 0, size, size);
  const rng = createRng(29);
  const rows = 4;
  const h = size / rows;
  for (let r = 0; r < rows; r++) {
    let x = -rng() * 40;
    while (x < size) {
      const w = 40 + rng() * 50;
      const v = 228 + Math.floor(rng() * 24);
      ctx.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
      const inset = 2 + rng() * 1.5;
      ctx.beginPath();
      ctx.roundRect(x + inset, r * h + inset, w - inset * 2, h - inset * 2, 5);
      ctx.fill();
      x += w;
    }
  }
  const tex = new CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Two-color cross stripes (along v): for the rug and the windsock. */
export function stripeTexture(a: string, b: string, stripes = 5, size = 64): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 ? b : a;
    ctx.fillRect(0, (i * size) / stripes, size, size / stripes + 1);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Plaster: light base with soft blotches and sparse specks, tinted by the wall color. */
export function plasterTexture(size = 256): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#F4F2EE';
  ctx.fillRect(0, 0, size, size);
  const rng = createRng(23);
  for (let i = 0; i < 900; i++) {
    const big = i < 120;
    const r = big ? 8 + rng() * 22 : 0.6 + rng() * 1.4;
    const v = big ? 225 + Math.floor(rng() * 30) : 200 + Math.floor(rng() * 40);
    ctx.fillStyle = `rgb(${v},${v},${v - 4})`;
    ctx.globalAlpha = big ? 0.25 : 0.6;
    const x = rng() * size;
    const y = rng() * size;
    for (const dx of [-size, 0, size]) {
      for (const dy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Soil under grass: green-brown blotches of varying size (seamless, no files). */
export function turfTexture(size = 256): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#6E8A47';
  ctx.fillRect(0, 0, size, size);
  const rng = createRng(17);
  const colors = ['#5E7A3C', '#7F9A52', '#6B6A3F', '#8AA45E', '#58703A', '#7A7347'];
  for (let i = 0; i < 1400; i++) {
    const r = 1 + rng() * (i < 200 ? 14 : 4);
    const x = rng() * size;
    const y = rng() * size;
    ctx.fillStyle = colors[Math.floor(rng() * colors.length)]!;
    ctx.globalAlpha = 0.35 + rng() * 0.4;
    // Wrapping across the edge keeps the texture seamless.
    for (const dx of [-size, 0, size]) {
      for (const dy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Radial mask: opaque in the center, fading at the edge, so the "diorama" water has no hard border. */
export function radialFade(inner: number, size = 256): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, '#fff');
  g.addColorStop(inner, '#fff');
  g.addColorStop(1, '#000');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new CanvasTexture(canvas);
}
