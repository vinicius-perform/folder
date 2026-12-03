import * as THREE from 'three';

const PAGE_URLS = {
  capa: './pages/Capa.png',
  l1: './pages/L1.png',
  l2: './pages/L2.png',
  l3: './pages/L3.png',
  l4: './pages/L4.png',
  l5: './pages/L5.png',
  backdrop: './pages/Prancheta9.png',
};

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(new Error(`Falha ao carregar imagem: ${url}`));
    img.src = url;
  });
}

/**
 * Gera um mapa normal procedural sutil simulando fibras de papel couché 300g.
 */
function createPaperNormalTexture(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;

  // Deterministic pseudo-random height field for fine paper grain
  const heights = new Float32Array(size * size);
  let seed = 133742;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < size * size; i++) {
    heights[i] = (rand() - 0.5) * 0.65;
  }

  // Light directional smoothing for realistic fibrous weave
  const smoothed = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      smoothed[idx] =
        heights[idx] * 0.5 +
        (heights[y * size + xm] + heights[y * size + xp]) * 0.15 +
        (heights[ym * size + x] + heights[yp * size + x]) * 0.1;
    }
  }

  const strength = 1.65;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;

      const dx = (smoothed[y * size + xp] - smoothed[y * size + xm]) * strength;
      const dy = (smoothed[yp * size + x] - smoothed[ym * size + x]) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);

      const p = (y * size + x) * 4;
      data[p] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      data[p + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      data[p + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 6);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Compõe 3 páginas lado a lado e gera mapas seletivos de brilho (verniz localizado / dourado metálico).
 */
function buildSpreadMaps(images, maxAnisotropy, maxTexSize) {
  const pw = images[0].naturalWidth;
  const ph = images[0].naturalHeight;
  const rawW = pw * 3;
  const rawH = ph;

  // Respeita o limite de textura da GPU sem perder nitidez
  const scale = rawW > maxTexSize ? maxTexSize / rawW : 1;
  const targetW = Math.floor(rawW * scale);
  const targetH = Math.floor(rawH * scale);
  const panelW = targetW / 3;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = targetW;
  colorCanvas.height = targetH;
  const colorCtx = colorCanvas.getContext('2d');

  for (let i = 0; i < 3; i++) {
    colorCtx.drawImage(images[i], i * panelW, 0, panelW, targetH);
  }

  // Máscara seletiva em resolução 1/2 para resposta rápida e suave
  const maskW = Math.floor(targetW * 0.5);
  const maskH = Math.floor(targetH * 0.5);
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = maskW;
  sampleCanvas.height = maskH;
  const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  sampleCtx.drawImage(colorCanvas, 0, 0, maskW, maskH);

  const srcData = sampleCtx.getImageData(0, 0, maskW, maskH).data;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = maskW;
  roughCanvas.height = maskH;
  const roughCtx = roughCanvas.getContext('2d');
  const roughImg = roughCtx.createImageData(maskW, maskH);

  const metalCanvas = document.createElement('canvas');
  metalCanvas.width = maskW;
  metalCanvas.height = maskH;
  const metalCtx = metalCanvas.getContext('2d');
  const metalImg = metalCtx.createImageData(maskW, maskH);

  for (let i = 0; i < srcData.length; i += 4) {
    const r = srcData[i];
    const g = srcData[i + 1];
    const b = srcData[i + 2];

    const warmDiff = r - b;
    const isGold = r > 160 && g > 95 && warmDiff > 55 && g < r * 0.92;
    const isBrightWhite = r > 228 && g > 228 && b > 228;

    // Roughness base (~0.56 papel couché silk), dourado (~0.19 foil), branco/QR (~0.66 sem reflexo)
    let rough = 142; // 142/255 ≈ 0.55
    let metal = 0;

    if (isGold) {
      const goldStrength = Math.min(1, (warmDiff - 55) / 110);
      rough = Math.round(142 - goldStrength * 92); // cai até ~50 (0.19)
      metal = Math.round(goldStrength * 185); // brilho metálico seletivo
    } else if (isBrightWhite) {
      rough = 170; // 0.66 - mantém QR code e títulos brancos super legíveis
    }

    roughImg.data[i] = rough;
    roughImg.data[i + 1] = rough;
    roughImg.data[i + 2] = rough;
    roughImg.data[i + 3] = 255;

    metalImg.data[i] = metal;
    metalImg.data[i + 1] = metal;
    metalImg.data[i + 2] = metal;
    metalImg.data[i + 3] = 255;
  }

  roughCtx.putImageData(roughImg, 0, 0);
  metalCtx.putImageData(metalImg, 0, 0);

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.anisotropy = maxAnisotropy;
  colorMap.minFilter = THREE.LinearMipmapLinearFilter;
  colorMap.magFilter = THREE.LinearFilter;
  colorMap.generateMipmaps = true;
  colorMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = Math.min(8, maxAnisotropy);
  roughnessMap.needsUpdate = true;

  const metalnessMap = new THREE.CanvasTexture(metalCanvas);
  metalnessMap.anisotropy = Math.min(8, maxAnisotropy);
  metalnessMap.needsUpdate = true;

  return { colorMap, roughnessMap, metalnessMap };
}

/**
 * Cria textura sutil de estúdio (pedra escura / madeira nobre) para a superfície de apoio.
 */
export function createTableTextures(preset = 'slate') {
  const size = 1024;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  if (preset === 'walnut') {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#1d1510');
    grad.addColorStop(0.5, '#261b14');
    grad.addColorStop(1, '#19120e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    rCtx.fillStyle = '#9e9e9e';
    rCtx.fillRect(0, 0, size, size);

    for (let i = 0; i < 420; i++) {
      const y = (i / 420) * size;
      const alpha = 0.03 + (i % 7) * 0.008;
      ctx.strokeStyle = i % 2 === 0 ? `rgba(12, 8, 5, ${alpha})` : `rgba(82, 54, 34, ${alpha})`;
      ctx.lineWidth = 1 + (i % 4);
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= size; x += 64) {
        ctx.lineTo(x, y + Math.sin(x * 0.012 + i * 0.35) * 4.5);
      }
      ctx.stroke();

      rCtx.strokeStyle = i % 2 === 0 ? 'rgba(195,195,195,0.12)' : 'rgba(120,120,120,0.12)';
      rCtx.lineWidth = 1.5;
      rCtx.beginPath();
      rCtx.moveTo(0, y);
      for (let x = 0; x <= size; x += 64) {
        rCtx.lineTo(x, y + Math.sin(x * 0.012 + i * 0.35) * 4.5);
      }
      rCtx.stroke();
    }
  } else {
    // Mármore grafite / ardósia acetinada
    ctx.fillStyle = '#111514';
    ctx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#8a8a8a';
    rCtx.fillRect(0, 0, size, size);

    let seed = 90210;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 650; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const rad = 20 + rand() * 110;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      const tone = rand() > 0.5 ? 'rgba(30, 42, 36, 0.06)' : 'rgba(6, 9, 8, 0.08)';
      g.addColorStop(0, tone);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);

      const rg = rCtx.createRadialGradient(x, y, 0, x, y, rad);
      const rTone = rand() > 0.5 ? 'rgba(190,190,190,0.08)' : 'rgba(95,95,95,0.08)';
      rg.addColorStop(0, rTone);
      rg.addColorStop(1, 'rgba(138,138,138,0)');
      rCtx.fillStyle = rg;
      rCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }

    // Veios sutis minerais
    for (let v = 0; v < 16; v++) {
      ctx.strokeStyle = v % 3 === 0 ? 'rgba(218, 170, 82, 0.035)' : 'rgba(180, 210, 195, 0.035)';
      ctx.lineWidth = 0.8 + rand() * 1.4;
      ctx.beginPath();
      let vx = rand() * size;
      let vy = rand() * size;
      ctx.moveTo(vx, vy);
      for (let s = 0; s < 14; s++) {
        vx += (rand() - 0.35) * 90;
        vy += (rand() - 0.35) * 90;
        ctx.lineTo(vx, vy);
      }
      ctx.stroke();
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 3);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 3);

  return { map, roughnessMap };
}

export async function createBrochureMaterials(renderer, onProgress) {
  const isMobile = window.innerWidth <= 900 || navigator.maxTouchPoints > 1;
  const maxAnisotropy = Math.min(isMobile ? 8 : 16, renderer.capabilities.getMaxAnisotropy());
  const rawMaxTex = renderer.capabilities.maxTextureSize || 4096;
  const maxTexSize = Math.min(rawMaxTex, isMobile ? 3072 : 4096);

  const entries = Object.entries(PAGE_URLS);
  let loaded = 0;
  const loadedImages = {};

  await Promise.all(
    entries.map(async ([key, url]) => {
      const img = await loadImage(url);
      loadedImages[key] = img;
      loaded += 1;
      if (onProgress) onProgress(loaded / entries.length);
    })
  );

  // Frente (Interior quando aberto): [L1 | L2 | L3]
  const frontMaps = buildSpreadMaps(
    [loadedImages.l1, loadedImages.l2, loadedImages.l3],
    maxAnisotropy,
    maxTexSize
  );

  // Verso (Exterior quando aberto, visto de trás): [L4 | L5 | Capa]
  const backMaps = buildSpreadMaps(
    [loadedImages.l4, loadedImages.l5, loadedImages.capa],
    maxAnisotropy,
    maxTexSize
  );

  const paperNormal = createPaperNormalTexture(512);

  const backdropTexture = new THREE.Texture(loadedImages.backdrop);
  backdropTexture.colorSpace = THREE.SRGBColorSpace;
  backdropTexture.needsUpdate = true;

  const frontMaterial = new THREE.MeshPhysicalMaterial({
    map: frontMaps.colorMap,
    roughnessMap: frontMaps.roughnessMap,
    metalnessMap: frontMaps.metalnessMap,
    normalMap: paperNormal,
    normalScale: new THREE.Vector2(0.14, 0.14),
    roughness: 0.72,
    metalness: 0.42,
    clearcoat: 0.24,
    clearcoatRoughness: 0.32,
    envMapIntensity: 1.15,
    reflectivity: 0.55,
  });

  const backMaterial = new THREE.MeshPhysicalMaterial({
    map: backMaps.colorMap,
    roughnessMap: backMaps.roughnessMap,
    metalnessMap: backMaps.metalnessMap,
    normalMap: paperNormal,
    normalScale: new THREE.Vector2(0.14, 0.14),
    roughness: 0.72,
    metalness: 0.42,
    clearcoat: 0.24,
    clearcoatRoughness: 0.32,
    envMapIntensity: 1.15,
    reflectivity: 0.55,
  });

  // Borda de corte do papel couché 300g (miolo creme/off-white acetinado sem estouro de brilho)
  const edgeMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#cbc4b8'),
    normalMap: paperNormal,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.45,
  });

  const pageAspect = loadedImages.capa.naturalWidth / loadedImages.capa.naturalHeight;

  return {
    frontMaterial,
    backMaterial,
    edgeMaterial,
    backdropTexture,
    pageAspect,
    applyPaperFinish(finish) {
      const presets = {
        silk: {
          roughness: 0.72,
          metalness: 0.42,
          clearcoat: 0.24,
          clearcoatRoughness: 0.32,
          normalScale: 0.14,
          envMapIntensity: 1.15,
        },
        gloss: {
          roughness: 0.34,
          metalness: 0.48,
          clearcoat: 0.85,
          clearcoatRoughness: 0.1,
          normalScale: 0.06,
          envMapIntensity: 1.4,
        },
        cotton: {
          roughness: 0.96,
          metalness: 0.28,
          clearcoat: 0.04,
          clearcoatRoughness: 0.65,
          normalScale: 0.32,
          envMapIntensity: 0.85,
        },
      };
      const p = presets[finish] || presets.silk;
      for (const mat of [frontMaterial, backMaterial]) {
        mat.roughness = p.roughness;
        mat.metalness = p.metalness;
        mat.clearcoat = p.clearcoat;
        mat.clearcoatRoughness = p.clearcoatRoughness;
        mat.normalScale.set(p.normalScale, p.normalScale);
        mat.envMapIntensity = p.envMapIntensity;
        mat.needsUpdate = true;
      }
    },
  };
}
