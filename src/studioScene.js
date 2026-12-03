import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { createTableTextures } from './materials.js';

/**
 * Cria um ambiente de estúdio fotográfico procedural (softboxes + luz de recorte esmeralda/ouro)
 * e converte via PMREMGenerator para reflexos fotorrealistas no papel e no dourado.
 */
function buildStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#070b09');

  const addPanel = (color, intensity, pos, rot, size) => {
    const geo = new THREE.PlaneGeometry(size[0], size[1]);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(...pos);
    mesh.rotation.set(...rot);
    envScene.add(mesh);
  };

  // Softbox principal superior
  addPanel('#fff8ed', 3.4, [0, 7, 1.5], [Math.PI / 2, 0, 0], [8, 6]);
  // Softbox lateral esquerdo (luz fria suave)
  addPanel('#d9f2e6', 1.8, [-6.5, 2.5, 2.5], [0, Math.PI / 2.4, 0], [5, 7]);
  // Strip light dourado à direita (destaca verniz e linhas douradas)
  addPanel('#ffcf78', 2.8, [6.2, 3.0, 2.0], [0, -Math.PI / 2.5, 0], [2.2, 7.5]);
  // Luz de recorte traseira esmeralda (identidade Biossimetric)
  addPanel('#17a354', 2.2, [0, 3.2, -6.8], [0.25, 0, 0], [10, 3.5]);
  // Rebatedor frontal suave
  addPanel('#ffe8c4', 0.85, [0, 1.2, 7.2], [0, Math.PI, 0], [8, 3]);

  const envRT = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return envRT.texture;
}

export function createStudioScene(container, backdropTexture) {
  const isMobile = window.innerWidth <= 900 || navigator.maxTouchPoints > 1;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true, // Permite captura PNG direta de alta qualidade
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1.75 : 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#070b09');
  scene.fog = new THREE.FogExp2('#070b09', 0.018);

  const envTexture = buildStudioEnvironment(renderer);
  scene.environment = envTexture;

  const camera = new THREE.PerspectiveCamera(
    34,
    container.clientWidth / container.clientHeight,
    0.05,
    80
  );
  camera.position.set(0.35, 1.45, 4.55);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.maxPolarAngle = Math.PI * 0.495; // Evita atravessar o tampo da mesa
  controls.minDistance = 1.05;
  controls.maxDistance = 18.0;
  controls.rotateSpeed = isMobile ? 0.78 : 0.9;
  controls.zoomSpeed = isMobile ? 0.85 : 1.0;
  controls.touches = {
    ONE: THREE.TOUCH.ROTATE,
    TWO: THREE.TOUCH.DOLLY_PAN,
  };
  controls.target.set(0, 1.05, 0);

  // Iluminação física de estúdio com sombras de alta definição
  const hemiLight = new THREE.HemisphereLight('#e9f5ee', '#121815', 0.55);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fff6e8', 1.92);
  keyLight.position.set(2.8, 4.8, 3.6);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(isMobile ? 1024 : 2048, isMobile ? 1024 : 2048);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 14;
  keyLight.shadow.camera.left = -2.8;
  keyLight.shadow.camera.right = 2.8;
  keyLight.shadow.camera.top = 2.8;
  keyLight.shadow.camera.bottom = -2.8;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.026;
  keyLight.shadow.radius = 2.2;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#cce8d9', 0.72);
  fillLight.position.set(-3.5, 2.4, 2.2);
  scene.add(fillLight);

  const rimLight = new THREE.SpotLight('#2be07a', 2.4, 14, Math.PI * 0.22, 0.85, 1.6);
  rimLight.position.set(-2.4, 3.4, -3.6);
  rimLight.target.position.set(0, 1.15, 0);
  scene.add(rimLight);
  scene.add(rimLight.target);

  const goldBounce = new THREE.PointLight('#f5b442', 1.35, 8, 1.6);
  goldBounce.position.set(2.1, 0.85, 2.1);
  scene.add(goldBounce);

  // Mesa / Pedestal de Estúdio
  const slateTex = createTableTextures('slate');
  const walnutTex = createTableTextures('walnut');

  const floorGeo = new THREE.CylinderGeometry(20, 20, 0.08, 96);
  const floorMat = new THREE.MeshPhysicalMaterial({
    map: slateTex.map,
    roughnessMap: slateTex.roughnessMap,
    roughness: 0.62,
    metalness: 0.08,
    clearcoat: 0.18,
    clearcoatRoughness: 0.45,
    envMapIntensity: 0.75,
  });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = -0.04;
  floorMesh.receiveShadow = true;
  scene.add(floorMesh);

  // Ciclorama de fundo sutil (opcional para modo Esmeralda)
  const backdropGeo = new THREE.PlaneGeometry(36, 22);
  const backdropMat = new THREE.MeshStandardMaterial({
    map: backdropTexture,
    roughness: 0.92,
    metalness: 0.0,
    color: new THREE.Color('#2a4536'),
    transparent: true,
    opacity: 0.0,
  });
  const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat);
  backdropMesh.position.set(0, 5.5, -9.5);
  scene.add(backdropMesh);

  // Pós-processamento sutil (bloom apenas nos reflexos dourados mais fortes)
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(container.clientWidth, container.clientHeight),
    0.11, // força discreta
    0.35, // raio
    1.35 // threshold acima de 1.0 HDR para preservar nitidez absoluta de textos e QR Code
  );
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  function setStagePreset(preset) {
    if (preset === 'walnut') {
      floorMat.map = walnutTex.map;
      floorMat.roughnessMap = walnutTex.roughnessMap;
      floorMat.color.set('#ffffff');
      floorMat.roughness = 0.56;
      floorMat.clearcoat = 0.28;
      scene.background.set('#0e0a07');
      scene.fog.color.set('#0e0a07');
      backdropMat.opacity = 0;
    } else if (preset === 'emerald') {
      floorMat.map = slateTex.map;
      floorMat.roughnessMap = slateTex.roughnessMap;
      floorMat.color.set('#6da885');
      floorMat.roughness = 0.48;
      floorMat.clearcoat = 0.34;
      scene.background.set('#04150b');
      scene.fog.color.set('#04150b');
      backdropMat.opacity = 0.42;
    } else {
      // Estúdio Grafite / Ardósia
      floorMat.map = slateTex.map;
      floorMat.roughnessMap = slateTex.roughnessMap;
      floorMat.color.set('#ffffff');
      floorMat.roughness = 0.62;
      floorMat.clearcoat = 0.18;
      scene.background.set('#070b09');
      scene.fog.color.set('#070b09');
      backdropMat.opacity = 0;
    }
    floorMat.needsUpdate = true;
    backdropMat.needsUpdate = true;
  }

  function setKeyLightAngle(deg) {
    const rad = THREE.MathUtils.degToRad(deg);
    const radius = 4.4;
    keyLight.position.set(Math.sin(rad) * radius, 4.6, Math.cos(rad) * radius);
    goldBounce.position.set(Math.sin(rad + 1.2) * 2.4, 0.9, Math.cos(rad + 1.2) * 2.4);
  }

  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
    bloomPass.setSize(w, h);
  }

  window.addEventListener('resize', resize);

  return {
    renderer,
    scene,
    camera,
    controls,
    composer,
    setStagePreset,
    setKeyLightAngle,
    resize,
    render() {
      controls.update();
      composer.render();
    },
    capturePNG() {
      controls.update();
      composer.render();
      return renderer.domElement.toDataURL('image/png');
    },
  };
}
