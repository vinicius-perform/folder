import * as THREE from 'three';

function smoothstep(edge0, edge1, x) {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Gera coordenadas s ao longo da largura total (3 painéis) com alta densidade nos vincos.
 */
function buildSpineSamples(panelW) {
  const totalHalf = 1.5 * panelW;
  const cLeft = -0.5 * panelW;
  const cRight = 0.5 * panelW;
  const creaseZone = 0.075;

  const points = [];
  const pushRange = (a, b, count, skipLast = true) => {
    for (let i = 0; i < count; i++) {
      const t = i / count;
      points.push(THREE.MathUtils.lerp(a, b, t));
    }
    if (!skipLast) points.push(b);
  };

  pushRange(-totalHalf, cLeft - creaseZone, 34);
  pushRange(cLeft - creaseZone, cLeft + creaseZone, 38);
  pushRange(cLeft + creaseZone, cRight - creaseZone, 40);
  pushRange(cRight - creaseZone, cRight + creaseZone, 38);
  pushRange(cRight + creaseZone, totalHalf, 34, false);

  return Float32Array.from(points);
}

/**
 * Cria o grupo 3D do folder dobrável com espessura real, borda de papel e duas faces PBR.
 */
export function createBrochureMesh(materials) {
  const panelW = 1.0;
  const panelH = 1.0 / materials.pageAspect; // ~2.12147 (proporção 1169x2480)
  const thickness = 0.0042; // Espessura física realista (~0.42mm em escala 10cm)
  const halfT = thickness * 0.5;

  const sSamples = buildSpineSamples(panelW);
  const nxCount = sSamples.length;
  const nyCount = 16;
  const vertCount = nxCount * (nyCount + 1);

  const group = new THREE.Group();
  group.name = 'BiossimetricFolder3D';

  const cx = new Float32Array(nxCount);
  const cz = new Float32Array(nxCount);
  const nVecX = new Float32Array(nxCount);
  const nVecZ = new Float32Array(nxCount);
  const phiArr = new Float32Array(nxCount);

  const frontGeo = new THREE.BufferGeometry();
  const frontPos = new Float32Array(vertCount * 3);
  const frontUV = new Float32Array(vertCount * 2);
  const frontIdx = [];

  const backGeo = new THREE.BufferGeometry();
  const backPos = new Float32Array(vertCount * 3);
  const backUV = new Float32Array(vertCount * 2);
  const backIdx = [];

  const totalW = 3 * panelW;
  for (let iy = 0; iy <= nyCount; iy++) {
    const v = iy / nyCount;
    for (let ix = 0; ix < nxCount; ix++) {
      const idx = iy * nxCount + ix;
      const t = (sSamples[ix] + 1.5 * panelW) / totalW;

      frontUV[idx * 2] = t;
      frontUV[idx * 2 + 1] = v;

      // Verso espelhado em U para leitura correta visto de trás (-Z)
      backUV[idx * 2] = 1 - t;
      backUV[idx * 2 + 1] = v;
    }
  }

  for (let iy = 0; iy < nyCount; iy++) {
    for (let ix = 0; ix < nxCount - 1; ix++) {
      const a = iy * nxCount + ix;
      const b = a + 1;
      const c = (iy + 1) * nxCount + ix;
      const d = c + 1;

      frontIdx.push(a, b, d, a, d, c);
      backIdx.push(a, d, b, a, c, d);
    }
  }

  frontGeo.setAttribute('position', new THREE.BufferAttribute(frontPos, 3));
  frontGeo.setAttribute('uv', new THREE.BufferAttribute(frontUV, 2));
  frontGeo.setIndex(frontIdx);

  backGeo.setAttribute('position', new THREE.BufferAttribute(backPos, 3));
  backGeo.setAttribute('uv', new THREE.BufferAttribute(backUV, 2));
  backGeo.setIndex(backIdx);

  const edgeGeo = new THREE.BufferGeometry();
  const edgeQuads = (nxCount - 1) * 2 + nyCount * 2;
  const edgePos = new Float32Array(edgeQuads * 4 * 3);
  const edgeNorm = new Float32Array(edgeQuads * 4 * 3);
  const edgeUV = new Float32Array(edgeQuads * 4 * 2);
  const edgeIdx = [];
  for (let q = 0; q < edgeQuads; q++) {
    const base = q * 4;
    edgeIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  edgeGeo.setAttribute('position', new THREE.BufferAttribute(edgePos, 3));
  edgeGeo.setAttribute('normal', new THREE.BufferAttribute(edgeNorm, 3));
  edgeGeo.setAttribute('uv', new THREE.BufferAttribute(edgeUV, 2));
  edgeGeo.setIndex(edgeIdx);

  const frontMesh = new THREE.Mesh(frontGeo, materials.frontMaterial);
  const backMesh = new THREE.Mesh(backGeo, materials.backMaterial);
  const edgeMesh = new THREE.Mesh(edgeGeo, materials.edgeMaterial);

  for (const m of [frontMesh, backMesh, edgeMesh]) {
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }

  let centerIdx = 0;
  let minAbsS = Infinity;
  for (let i = 0; i < nxCount; i++) {
    if (Math.abs(sSamples[i]) < minAbsS) {
      minAbsS = Math.abs(sSamples[i]);
      centerIdx = i;
    }
  }

  const state = {
    leftDeg: 176,
    rightDeg: 179.5,
    paperSpring: 1.0,
  };

  function evalCreaseAngle(s, centerS, halfWidth, targetAngle) {
    if (s <= centerS - halfWidth) return 0;
    if (s >= centerS + halfWidth) return targetAngle;
    const u = (s - (centerS - halfWidth)) / (2 * halfWidth);
    const eased = u * 0.78 + u * u * (3 - 2 * u) * 0.22;
    return targetAngle * eased;
  }

  function updateFold(leftDeg, rightDeg, paperSpring = 1.0) {
    state.leftDeg = leftDeg;
    state.rightDeg = rightDeg;
    state.paperSpring = paperSpring;

    // Colisão física realista (Dobra Envolvente): se ambas as abas dobram para frente (+Z),
    // a capa externa empurra a aba interna para que ela não atravesse a capa.
    let effRightDeg = rightDeg;
    if (leftDeg > 85 && rightDeg > 85) {
      effRightDeg = Math.max(rightDeg, Math.min(179.6, leftDeg + 2.8));
    }

    const alphaL = -THREE.MathUtils.degToRad(leftDeg);
    const alphaR = THREE.MathUtils.degToRad(effRightDeg);

    // Raio de curvatura físico garantindo folga entre camadas quando envolvente
    const bothForward = smoothstep(35, 130, effRightDeg) * smoothstep(35, 130, leftDeg);
    const radiusR = 0.0085;
    const radiusL = THREE.MathUtils.lerp(0.009, 0.0205, bothForward);

    const bR = Math.max(0.011, (Math.abs(alphaR) / Math.PI) * (Math.PI * 0.5 * radiusR));
    const bL = Math.max(0.011, (Math.abs(alphaL) / Math.PI) * (Math.PI * 0.5 * radiusL));

    const foldFactorL = smoothstep(45, 175, Math.abs(leftDeg)) * paperSpring;

    for (let i = 0; i < nxCount; i++) {
      const s = sSamples[i];
      let phi = 0;

      if (s < 0) {
        phi = evalCreaseAngle(-s, 0.5 * panelW, bL, alphaL);
        // Suave arqueamento orgânico para fora (+Z) na capa fechada, sem tocar a camada interna
        if (s < -0.5 * panelW - bL) {
          const wingU = (-0.5 * panelW - bL - s) / (panelW - bL);
          const signL = leftDeg >= 0 ? 1 : -1;
          phi += signL * foldFactorL * 0.014 * Math.sin(wingU * Math.PI);
        }
      } else {
        phi = evalCreaseAngle(s, 0.5 * panelW, bR, alphaR);
      }

      phiArr[i] = phi;
    }

    cx[centerIdx] = sSamples[centerIdx];
    cz[centerIdx] = 0;

    for (let i = centerIdx + 1; i < nxCount; i++) {
      const ds = sSamples[i] - sSamples[i - 1];
      const phiMid = 0.5 * (phiArr[i] + phiArr[i - 1]);
      cx[i] = cx[i - 1] + ds * Math.cos(phiMid);
      cz[i] = cz[i - 1] + ds * Math.sin(phiMid);
    }

    for (let i = centerIdx - 1; i >= 0; i--) {
      const ds = sSamples[i + 1] - sSamples[i];
      const phiMid = 0.5 * (phiArr[i] + phiArr[i + 1]);
      cx[i] = cx[i + 1] - ds * Math.cos(phiMid);
      cz[i] = cz[i + 1] - ds * Math.sin(phiMid);
    }

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < nxCount; i++) {
      if (cx[i] < minX) minX = cx[i];
      if (cx[i] > maxX) maxX = cx[i];
      if (cz[i] < minZ) minZ = cz[i];
      if (cz[i] > maxZ) maxZ = cz[i];
    }
    const offsetX = -0.5 * (minX + maxX);
    const offsetZ = -0.5 * (minZ + maxZ);

    for (let i = 0; i < nxCount; i++) {
      cx[i] += offsetX;
      cz[i] += offsetZ;
      const phi = phiArr[i];
      nVecX[i] = -Math.sin(phi);
      nVecZ[i] = Math.cos(phi);
    }

    for (let iy = 0; iy <= nyCount; iy++) {
      const v = iy / nyCount;
      const y = (v - 0.5) * panelH;

      for (let ix = 0; ix < nxCount; ix++) {
        const idx = iy * nxCount + ix;
        const p3 = idx * 3;
        const x = cx[ix];
        const z = cz[ix];
        const nx = nVecX[ix];
        const nz = nVecZ[ix];

        frontPos[p3] = x + halfT * nx;
        frontPos[p3 + 1] = y;
        frontPos[p3 + 2] = z + halfT * nz;

        backPos[p3] = x - halfT * nx;
        backPos[p3 + 1] = y;
        backPos[p3 + 2] = z - halfT * nz;
      }
    }

    frontGeo.attributes.position.needsUpdate = true;
    backGeo.attributes.position.needsUpdate = true;
    frontGeo.computeVertexNormals();
    backGeo.computeVertexNormals();
    frontGeo.computeBoundingBox();
    backGeo.computeBoundingBox();
    frontGeo.computeBoundingSphere();
    backGeo.computeBoundingSphere();

    let q = 0;
    const writeQuad = (ax, ay, az, bx, by, bz, cxp, cyp, czp, dx, dy, dz, nx, ny, nz) => {
      const pBase = q * 12;
      const uvBase = q * 8;

      edgePos[pBase] = ax; edgePos[pBase + 1] = ay; edgePos[pBase + 2] = az;
      edgePos[pBase + 3] = bx; edgePos[pBase + 4] = by; edgePos[pBase + 5] = bz;
      edgePos[pBase + 6] = cxp; edgePos[pBase + 7] = cyp; edgePos[pBase + 8] = czp;
      edgePos[pBase + 9] = dx; edgePos[pBase + 10] = dy; edgePos[pBase + 11] = dz;

      for (let k = 0; k < 4; k++) {
        edgeNorm[pBase + k * 3] = nx;
        edgeNorm[pBase + k * 3 + 1] = ny;
        edgeNorm[pBase + k * 3 + 2] = nz;
      }

      edgeUV[uvBase] = 0; edgeUV[uvBase + 1] = 0;
      edgeUV[uvBase + 2] = 1; edgeUV[uvBase + 3] = 0;
      edgeUV[uvBase + 4] = 1; edgeUV[uvBase + 5] = 1;
      edgeUV[uvBase + 6] = 0; edgeUV[uvBase + 7] = 1;
      q++;
    };

    const yTop = 0.5 * panelH;
    const yBot = -0.5 * panelH;

    for (let ix = 0; ix < nxCount - 1; ix++) {
      const fx0 = cx[ix] + halfT * nVecX[ix];
      const fz0 = cz[ix] + halfT * nVecZ[ix];
      const bx0 = cx[ix] - halfT * nVecX[ix];
      const bz0 = cz[ix] - halfT * nVecZ[ix];

      const fx1 = cx[ix + 1] + halfT * nVecX[ix + 1];
      const fz1 = cz[ix + 1] + halfT * nVecZ[ix + 1];
      const bx1 = cx[ix + 1] - halfT * nVecX[ix + 1];
      const bz1 = cz[ix + 1] - halfT * nVecZ[ix + 1];

      writeQuad(fx0, yTop, fz0, fx1, yTop, fz1, bx1, yTop, bz1, bx0, yTop, bz0, 0, 1, 0);
      writeQuad(bx0, yBot, bz0, bx1, yBot, bz1, fx1, yBot, fz1, fx0, yBot, fz0, 0, -1, 0);
    }

    {
      const tx = -Math.cos(phiArr[0]);
      const tz = -Math.sin(phiArr[0]);
      const fx = cx[0] + halfT * nVecX[0];
      const fz = cz[0] + halfT * nVecZ[0];
      const bx = cx[0] - halfT * nVecX[0];
      const bz = cz[0] - halfT * nVecZ[0];

      for (let iy = 0; iy < nyCount; iy++) {
        const y0 = ((iy / nyCount) - 0.5) * panelH;
        const y1 = (((iy + 1) / nyCount) - 0.5) * panelH;
        writeQuad(bx, y0, bz, fx, y0, fz, fx, y1, fz, bx, y1, bz, tx, 0, tz);
      }
    }

    {
      const last = nxCount - 1;
      const tx = Math.cos(phiArr[last]);
      const tz = Math.sin(phiArr[last]);
      const fx = cx[last] + halfT * nVecX[last];
      const fz = cz[last] + halfT * nVecZ[last];
      const bx = cx[last] - halfT * nVecX[last];
      const bz = cz[last] - halfT * nVecZ[last];

      for (let iy = 0; iy < nyCount; iy++) {
        const y0 = ((iy / nyCount) - 0.5) * panelH;
        const y1 = (((iy + 1) / nyCount) - 0.5) * panelH;
        writeQuad(fx, y0, fz, bx, y0, bz, bx, y1, bz, fx, y1, fz, tx, 0, tz);
      }
    }

    edgeGeo.attributes.position.needsUpdate = true;
    edgeGeo.attributes.normal.needsUpdate = true;
    edgeGeo.computeBoundingBox();
    edgeGeo.computeBoundingSphere();
  }

  updateFold(state.leftDeg, state.rightDeg, state.paperSpring);

  return {
    group,
    panelW,
    panelH,
    thickness,
    updateFold,
    getState: () => ({ ...state }),
  };
}
