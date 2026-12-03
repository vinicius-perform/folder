import * as THREE from 'three';
import './styles.css';
import { createBrochureMaterials } from './materials.js';
import { createBrochureMesh } from './brochureMesh.js';
import { createStudioScene } from './studioScene.js';

const PRESETS_ORDER = ['capa', 'opening', 'inside', 'stand', 'table', 'outside', 'qrcode'];

function getPresets(foldType) {
  const isZ = foldType === 'zfold';
  const closedRight = isZ ? -179.5 : 179.5;
  return {
    capa: {
      leftDeg: 176.5,
      rightDeg: closedRight,
      tiltDeg: -5,
      rotY: -0.22,
      fitW: 1.12,
      fitH: 2.18,
      targetY: 1.06,
      viewDir: [0.09, 0.1, 1.0],
    },
    opening: {
      leftDeg: 26,
      rightDeg: closedRight,
      tiltDeg: -6,
      rotY: -0.14,
      fitW: 2.02,
      fitH: 2.18,
      targetY: 1.06,
      viewDir: [-0.04, 0.1, 1.0],
    },
    inside: {
      leftDeg: 18,
      rightDeg: 18,
      tiltDeg: -5,
      rotY: 0.0,
      fitW: 2.94,
      fitH: 2.18,
      targetY: 1.06,
      viewDir: [0.0, 0.09, 1.0],
    },
    stand: {
      leftDeg: 76,
      rightDeg: isZ ? -72 : 72,
      tiltDeg: 0,
      rotY: 0.28,
      fitW: 1.72,
      fitH: 2.18,
      targetY: 1.05,
      viewDir: [0.28, 0.14, 1.0],
    },
    table: {
      leftDeg: 32,
      rightDeg: isZ ? -178 : 179.2,
      tiltDeg: -90,
      rotY: 0.2,
      fitW: 2.1,
      fitH: 2.15,
      targetY: 0.14,
      viewDir: [0.16, 1.25, 0.9],
    },
    outside: {
      leftDeg: -16,
      rightDeg: -16,
      tiltDeg: -5,
      rotY: Math.PI,
      fitW: 2.94,
      fitH: 2.18,
      targetY: 1.06,
      viewDir: [0.0, 0.09, 1.0],
    },
    qrcode: {
      leftDeg: 176.5,
      rightDeg: closedRight,
      tiltDeg: -5,
      rotY: Math.PI + 0.1,
      fitW: 1.12,
      fitH: 2.18,
      targetY: 1.08,
      viewDir: [-0.03, 0.08, 1.0],
    },
  };
}

async function init() {
  const viewport = document.getElementById('viewport');
  const loader = document.getElementById('loader');
  const progressBar = document.getElementById('progress-bar');

  const dummyTex = new THREE.DataTexture(new Uint8Array([10, 25, 16, 255]), 1, 1);
  dummyTex.needsUpdate = true;

  const studio = createStudioScene(viewport, dummyTex);
  const materials = await createBrochureMaterials(studio.renderer, (p) => {
    progressBar.style.width = `${Math.round(p * 100)}%`;
  });

  studio.scene.traverse((obj) => {
    if (obj.isMesh && obj.material && obj.material.map === dummyTex) {
      obj.material.map = materials.backdropTexture;
      obj.material.needsUpdate = true;
    }
  });

  const brochure = createBrochureMesh(materials);
  const brochurePivot = new THREE.Group();
  brochurePivot.add(brochure.group);
  studio.scene.add(brochurePivot);

  let foldType = 'cfold';
  let currentPreset = 'capa';
  let autoRotate = false;
  let userDragging = false;
  let userOrbitedManually = false;

  const anim = {
    leftDeg: 176.5,
    rightDeg: 179.5,
    tiltDeg: -5,
    rotY: -0.22,
  };

  const target = {
    leftDeg: 176.5,
    rightDeg: 179.5,
    tiltDeg: -5,
    rotY: -0.22,
    camPos: new THREE.Vector3(),
    camTarget: new THREE.Vector3(),
    cameraTweening: false,
  };

  // UI Elements
  const sliderLeft = document.getElementById('slider-left');
  const sliderRight = document.getElementById('slider-right');
  const sliderTilt = document.getElementById('slider-tilt');
  const sliderLight = document.getElementById('slider-light');

  const valLeft = document.getElementById('val-left');
  const valRight = document.getElementById('val-right');
  const valTilt = document.getElementById('val-tilt');
  const valLight = document.getElementById('val-light');

  const stageBtns = Array.from(document.querySelectorAll('.stage-btn'));
  const foldTypeBtns = Array.from(document.querySelectorAll('#fold-type-group button'));
  const finishBtns = Array.from(document.querySelectorAll('#finish-group button'));
  const stagePresetBtns = Array.from(document.querySelectorAll('#stage-group button'));

  const btnAutoRotate = document.getElementById('btn-autorotate');
  const btnToggleHud = document.getElementById('btn-toggle-hud');
  const btnCapture = document.getElementById('btn-capture');
  const btnCollapse = document.getElementById('btn-collapse');
  const btnStudioToggle = document.getElementById('btn-studio-toggle');
  const inspector = document.getElementById('inspector');

  // No mobile, inicia o painel de ajustes recolhido para priorizar 100% o folder 3D
  if (window.innerWidth <= 900) {
    inspector.classList.add('collapsed');
  }

  function syncStudioToggleUI() {
    const collapsed = inspector.classList.contains('collapsed');
    btnCollapse.textContent = collapsed ? '+' : '−';
    if (btnStudioToggle) {
      btnStudioToggle.classList.toggle('active', !collapsed);
    }
  }
  syncStudioToggleUI();

  /**
   * Calcula enquadramento exato conforme aspect ratio, orientação (portrait/landscape) e HUD.
   */
  function computeResponsiveCamera(p) {
    const w = viewport.clientWidth || window.innerWidth;
    const h = viewport.clientHeight || window.innerHeight;
    const aspect = w / Math.max(1, h);
    const isNarrow = w <= 900;
    const isShort = h <= 540;

    const vfov = THREE.MathUtils.degToRad(studio.camera.fov);
    const tanHalfV = Math.tan(vfov * 0.5);
    const tanHalfH = tanHalfV * aspect;

    const desktopSidebarVisible =
      !isNarrow &&
      !inspector.classList.contains('collapsed') &&
      !document.body.classList.contains('hud-hidden');

    let fillW = isNarrow ? 0.88 : desktopSidebarVisible ? 0.68 : 0.84;
    let fillH = isNarrow ? (w <= 440 ? 0.6 : 0.66) : isShort ? 0.64 : 0.75;

    // Quando 3 painéis estão lado a lado em desktop com sidebar aberta, dá margem extra
    if (desktopSidebarVisible && p.fitW > 2.4) {
      fillW = 0.72;
    }

    const distV = p.fitH / fillH / (2 * tanHalfV);
    const distH = p.fitW / fillW / (2 * tanHalfH);
    const dist = Math.max(distV, distH);

    // Em mobile (portrait/landscape) o alvo fica exatamente centralizado (x = 0).
    // Em desktop com painel direito aberto, desloca levemente para equilibrar o espaço livre.
    const offsetX = desktopSidebarVisible ? (p.fitW > 2.4 ? 0.28 : 0.2) : 0;
    const offsetY = isNarrow && w <= 440 ? 0.04 : 0;

    const camTarget = new THREE.Vector3(offsetX, p.targetY + offsetY, 0);
    const dir = new THREE.Vector3(...p.viewDir).normalize();
    const camPos = camTarget.clone().addScaledVector(dir, dist);

    return { camPos, camTarget };
  }

  function syncSlidersFromTarget() {
    sliderLeft.value = Math.round(target.leftDeg);
    sliderRight.value = Math.round(target.rightDeg);
    sliderTilt.value = Math.round(target.tiltDeg);
    valLeft.textContent = `${Math.round(target.leftDeg)}°`;
    valRight.textContent = `${Math.round(target.rightDeg)}°`;
    valTilt.textContent = `${Math.round(target.tiltDeg)}°`;
  }

  function applyPreset(name, { snap = false } = {}) {
    currentPreset = name;
    userOrbitedManually = false;
    const presets = getPresets(foldType);
    const p = presets[name];
    if (!p) return;

    target.leftDeg = p.leftDeg;
    target.rightDeg = p.rightDeg;
    target.tiltDeg = p.tiltDeg;
    target.rotY = p.rotY;

    const { camPos, camTarget } = computeResponsiveCamera(p);
    target.camPos.copy(camPos);
    target.camTarget.copy(camTarget);
    target.cameraTweening = !snap;

    if (snap) {
      studio.camera.position.copy(camPos);
      studio.controls.target.copy(camTarget);
    }

    stageBtns.forEach((btn) => {
      const isActive = btn.dataset.preset === name;
      btn.classList.toggle('active', isActive);
      if (isActive) {
        btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
    });
    syncSlidersFromTarget();
  }

  function refitCameraForViewport(snap = false) {
    if (userOrbitedManually) return;
    const p = getPresets(foldType)[currentPreset];
    if (!p) return;
    const { camPos, camTarget } = computeResponsiveCamera(p);
    target.camPos.copy(camPos);
    target.camTarget.copy(camTarget);
    target.cameraTweening = !snap;
    if (snap) {
      studio.camera.position.copy(camPos);
      studio.controls.target.copy(camTarget);
    }
  }

  studio.controls.addEventListener('start', () => {
    userDragging = true;
    userOrbitedManually = true;
    target.cameraTweening = false;
  });
  studio.controls.addEventListener('end', () => {
    userDragging = false;
  });

  // Sliders manuais
  sliderLeft.addEventListener('input', () => {
    target.leftDeg = Number(sliderLeft.value);
    valLeft.textContent = `${sliderLeft.value}°`;
  });
  sliderRight.addEventListener('input', () => {
    target.rightDeg = Number(sliderRight.value);
    valRight.textContent = `${sliderRight.value}°`;
  });
  sliderTilt.addEventListener('input', () => {
    target.tiltDeg = Number(sliderTilt.value);
    valTilt.textContent = `${sliderTilt.value}°`;
  });
  sliderLight.addEventListener('input', () => {
    const deg = Number(sliderLight.value);
    valLight.textContent = `${deg}°`;
    studio.setKeyLightAngle(deg);
  });

  stageBtns.forEach((btn) => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
  });

  foldTypeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      foldType = btn.dataset.fold;
      foldTypeBtns.forEach((b) => b.classList.toggle('active', b === btn));
      applyPreset(currentPreset);
    });
  });

  finishBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      finishBtns.forEach((b) => b.classList.toggle('active', b === btn));
      materials.applyPaperFinish(btn.dataset.finish);
    });
  });

  stagePresetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      stagePresetBtns.forEach((b) => b.classList.toggle('active', b === btn));
      studio.setStagePreset(btn.dataset.stage);
    });
  });

  function toggleAutoRotate() {
    autoRotate = !autoRotate;
    btnAutoRotate.classList.toggle('active', autoRotate);
  }
  btnAutoRotate.addEventListener('click', toggleAutoRotate);

  function toggleInspector() {
    inspector.classList.toggle('collapsed');
    syncStudioToggleUI();
    refitCameraForViewport(false);
  }
  btnCollapse.addEventListener('click', toggleInspector);
  if (btnStudioToggle) {
    btnStudioToggle.addEventListener('click', toggleInspector);
  }

  function toggleHud() {
    const hidden = document.body.classList.toggle('hud-hidden');
    const label = btnToggleHud.querySelector('.btn-label');
    if (label) label.textContent = hidden ? 'Exibir' : 'Ocultar';
    refitCameraForViewport(false);
  }
  btnToggleHud.addEventListener('click', toggleHud);

  function captureImage() {
    const dataUrl = studio.capturePNG();
    const link = document.createElement('a');
    link.download = `folder-biossimetric-3d-${currentPreset}.png`;
    link.href = dataUrl;
    link.click();
  }
  btnCapture.addEventListener('click', captureImage);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'h' || e.key === 'H') toggleHud();
    if (e.key === 'r' || e.key === 'R') toggleAutoRotate();
    if (e.key === 'p' || e.key === 'P') captureImage();
    if (e.key === 'ArrowRight') {
      const idx = PRESETS_ORDER.indexOf(currentPreset);
      applyPreset(PRESETS_ORDER[(idx + 1) % PRESETS_ORDER.length]);
    }
    if (e.key === 'ArrowLeft') {
      const idx = PRESETS_ORDER.indexOf(currentPreset);
      applyPreset(PRESETS_ORDER[(idx - 1 + PRESETS_ORDER.length) % PRESETS_ORDER.length]);
    }
  });

  window.addEventListener('resize', () => {
    studio.resize();
    refitCameraForViewport(false);
  });

  const tempBox = new THREE.Box3();
  let lastLeft = NaN;
  let lastRight = NaN;
  let lastTilt = NaN;

  function updatePlacement(force = false) {
    const foldChanged =
      force ||
      Math.abs(anim.leftDeg - lastLeft) > 0.005 ||
      Math.abs(anim.rightDeg - lastRight) > 0.005;

    if (foldChanged) {
      brochure.updateFold(anim.leftDeg, anim.rightDeg, 1.0);
      lastLeft = anim.leftDeg;
      lastRight = anim.rightDeg;
    }

    const tiltChanged = force || Math.abs(anim.tiltDeg - lastTilt) > 0.005;
    if (foldChanged || tiltChanged) {
      brochurePivot.rotation.x = THREE.MathUtils.degToRad(anim.tiltDeg);
      brochurePivot.position.y = 0;
      brochurePivot.updateMatrixWorld(true);
      tempBox.setFromObject(brochure.group);
      brochurePivot.position.y = -tempBox.min.y + 0.002;
      lastTilt = anim.tiltDeg;
    }

    brochurePivot.rotation.y = anim.rotY;
  }

  applyPreset('capa', { snap: true });
  updatePlacement(true);
  loader.classList.add('hidden');

  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.25);
    const lerpAlpha = 1 - Math.exp(-10.5 * dt);

    anim.leftDeg = THREE.MathUtils.lerp(anim.leftDeg, target.leftDeg, lerpAlpha);
    anim.rightDeg = THREE.MathUtils.lerp(anim.rightDeg, target.rightDeg, lerpAlpha);
    anim.tiltDeg = THREE.MathUtils.lerp(anim.tiltDeg, target.tiltDeg, lerpAlpha);

    if (autoRotate && !userDragging) {
      target.rotY += dt * 0.42;
    }
    anim.rotY = THREE.MathUtils.lerp(anim.rotY, target.rotY, lerpAlpha);

    if (target.cameraTweening) {
      studio.camera.position.lerp(target.camPos, lerpAlpha);
      studio.controls.target.lerp(target.camTarget, lerpAlpha);
      if (
        studio.camera.position.distanceTo(target.camPos) < 0.005 &&
        studio.controls.target.distanceTo(target.camTarget) < 0.005
      ) {
        target.cameraTweening = false;
      }
    }

    updatePlacement(false);
    studio.render();
  }

  animate();
}

init().catch((err) => {
  console.error(err);
  const loader = document.getElementById('loader');
  if (loader) {
    loader.querySelector('h2').textContent = 'Erro ao iniciar estúdio 3D';
    loader.querySelector('p').textContent = err.message;
  }
});
