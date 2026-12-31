// Manhattan World loader, procedural PBR materials, sky/PMREM lighting,
// river water shader, 45 CC0 NYC landmarks, instanced Polyfork street props,
// and 2D spatial-hash building collider.
//
// Three.js r188 notes:
// - Uses THREE.PCFShadowMap (PCFSoftShadowMap was removed in r186).
// - Uses procedural ShaderMaterial sky dome + PMREMGenerator.fromScene()
//   for zero-download reflections across Day / Dusk / Night (no RGBELoader).

import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { LANDMARKS, latLonToWorld, worldToLatLon } from './config.js';
import { createColliderResolver, squareCollider } from './collision.js';

const CULL_RADIUS = 1480;
const CULL_RADIUS_SQ = CULL_RADIUS * CULL_RADIUS;
const SHADOW_CAST_CHUNK_DIST_SQ = 0;
const CHUNK_BATCH_SIZE = 4;
const LANDMARK_BATCH_SIZE = 4;
const INITIAL_PRIORITY_CHUNKS = 44;

const TIME_PRESETS = {
  // Local Traffic: twenty past eight in summer. Deep blue above, gold in the windows, wet streets.
  evening: {
    base: 'dusk',
    zenith: 0x0b1f5c,
    mid: 0x24479a,
    horizon: 0x6d86cf,
    sunGlow: 0x9db0ee,
    ground: 0x1a2138,
    cloudTint: 0x5a72c4,
    stars: 0.42,
    cityGlow: 0.62,
    sunDir: new THREE.Vector3(-0.72, 0.3, 0.62).normalize(),
    sunColor: 0x7f9cff,
    sunIntensity: 0.95,
    hemiSky: 0x5876d6,
    hemiGround: 0x6b5a52,
    hemiIntensity: 2.1,
    fillColor: 0xffb070,
    fillIntensity: 0.4,
    fogColor: 0x2b417c,
    fogDensity: 0.00105,
    waterSun: 0xffc88a,
    waterColor: 0x0d2850,
    waterDistortion: 2.0,
    wallEmissive: 1.5,
    wallEmissiveColor: 0xfff0d8,
    landmarkNeon: 0.95,
    landmarkWindow: 0.62,
    lampBulb: 2.3,
    lampHalo: 0.13,
    signboardEmissive: 0.82,
    roadColor: 0x3b4152,
    landColor: 0xc4cbe6,
    parkColor: 0x33604f,
    roofColor: 0x232b44,
    roadRoughness: 0.34,
    roadMetalness: 0.32,
    exposure: 1.12,
  },
  dusk: {
    zenith: 0x1b2d5e,
    mid: 0x48588c,
    horizon: 0xe6976c,
    sunGlow: 0xffd7a0,
    ground: 0x262b38,
    cloudTint: 0xffc6a2,
    stars: 0.15,
    cityGlow: 0.45,
    sunDir: new THREE.Vector3(-0.58, 0.34, 0.74).normalize(),
    sunColor: 0xffc08c,
    sunIntensity: 2.10,
    hemiSky: 0x8caad9,
    hemiGround: 0x393d4a,
    hemiIntensity: 1.10,
    fillColor: 0x86c5f4,
    fillIntensity: 0.55,
    fogColor: 0x5c6482,
    fogDensity: 0.00048,
    waterSun: 0xffc88a,
    waterColor: 0x133554,
    waterDistortion: 2.2,
    wallEmissive: 0.46,
    landmarkNeon: 0.58,
    landmarkWindow: 0.30,
    lampBulb: 1.45,
    roadRoughness: 0.88,
    roadMetalness: 0.04,
    exposure: 0.98,
  },
  night: {
    zenith: 0x0a132c,
    mid: 0x192952,
    horizon: 0x323d6b,
    sunGlow: 0xa4c6ff,
    ground: 0x141826,
    cloudTint: 0x465282,
    stars: 0.85,
    cityGlow: 0.65,
    sunDir: new THREE.Vector3(0.45, 0.52, -0.72).normalize(),
    sunColor: 0x9fc2ff,
    sunIntensity: 1.05,
    hemiSky: 0x4b6298,
    hemiGround: 0x282d3e,
    hemiIntensity: 1.02,
    fillColor: 0x70a8ff,
    fillIntensity: 0.48,
    fogColor: 0x1b2540,
    fogDensity: 0.00054,
    waterSun: 0x8ec0ff,
    waterColor: 0x0a1d36,
    waterDistortion: 1.8,
    wallEmissive: 0.72,
    landmarkNeon: 0.78,
    landmarkWindow: 0.48,
    lampBulb: 1.85,
    roadRoughness: 0.78,
    roadMetalness: 0.06,
    exposure: 1.04,
  },
  day: {
    zenith: 0x227ef2,
    mid: 0x62b8ff,
    horizon: 0xc8e9ff,
    sunGlow: 0xfff8de,
    ground: 0x919ba8,
    cloudTint: 0xffffff,
    stars: 0.0,
    cityGlow: 0.03,
    sunDir: new THREE.Vector3(-0.46, 0.74, 0.49).normalize(),
    sunColor: 0xfff3d4,
    sunIntensity: 2.88,
    hemiSky: 0xa2d4ff,
    hemiGround: 0x8f8370,
    hemiIntensity: 1.48,
    fillColor: 0xc4e2ff,
    fillIntensity: 0.68,
    fogColor: 0xc7e5fc,
    fogDensity: 0.00016,
    waterSun: 0xfff8e2,
    waterColor: 0x1d85c4,
    waterDistortion: 1.6,
    wallEmissive: 0.06,
    landmarkNeon: 0.55,
    landmarkWindow: 0.05,
    lampBulb: 0.06,
    signboardEmissive: 0.16,
    roadColor: 0x5f6876,
    landColor: 0xe6e1d7,
    parkColor: 0x62be5e,
    roofColor: 0x8b95a6,
    roadRoughness: 0.88,
    roadMetalness: 0.03,
    exposure: 1.10,
  },
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function getMaxAnisotropy(renderer) {
  const max = renderer?.capabilities?.getMaxAnisotropy?.() || 4;
  return Math.max(1, Math.min(8, max));
}

function configureTexture(canvas, { isColor = false, anisotropy = 4, repeatX = 1, repeatY = 1 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// Procedural Sky Dome (shared shader for live scene & PMREM environment bake)
// ---------------------------------------------------------------------------
function createSkyMaterial(preset) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: new THREE.Color(preset.zenith) },
      uMid: { value: new THREE.Color(preset.mid) },
      uHorizon: { value: new THREE.Color(preset.horizon) },
      uSunGlow: { value: new THREE.Color(preset.sunGlow) },
      uGround: { value: new THREE.Color(preset.ground) },
      uCloudTint: { value: new THREE.Color(preset.cloudTint) },
      uSunDir: { value: preset.sunDir.clone() },
      uStars: { value: preset.stars },
      uCityGlow: { value: preset.cityGlow },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunGlow;
      uniform vec3 uGround;
      uniform vec3 uCloudTint;
      uniform vec3 uSunDir;
      uniform float uStars;
      uniform float uCityGlow;
      uniform float uTime;

      varying vec3 vDir;

      float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.5;
        for (int i = 0; i < 4; i++) {
          v += amp * noise2(p);
          p *= 2.03;
          amp *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;

        // Multi-stop twilight/day/night gradient
        vec3 sky;
        if (h >= 0.0) {
          float t1 = smoothstep(0.0, 0.24, h);
          float t2 = smoothstep(0.18, 0.85, h);
          sky = mix(uHorizon, uMid, t1);
          sky = mix(sky, uZenith, t2);
        } else {
          float tg = smoothstep(0.0, -0.35, h);
          sky = mix(uHorizon * 0.65, uGround, tg);
        }

        // Subtle horizon neon/amber city glow band
        float band = exp(-abs(h - 0.02) * 14.0) * uCityGlow;
        vec3 cityTint = mix(vec3(1.0, 0.48, 0.38), vec3(0.42, 0.72, 1.0), 0.5 + 0.5 * sin(d.x * 3.1 + d.z * 2.3));
        sky += cityTint * band * 0.22;

        // Sun / Moon disc + atmospheric halo
        float sunCos = max(dot(d, normalize(uSunDir)), 0.0);
        float halo = pow(sunCos, 6.0) * 0.42 + pow(sunCos, 42.0) * 0.55;
        float disc = smoothstep(0.9985, 0.9996, sunCos) * 2.4;
        sky += uSunGlow * (halo + disc) * smoothstep(-0.15, 0.04, h);

        // Soft drifting cloud wisps
        if (h > 0.03) {
          vec2 cuv = (d.xz / (h + 0.22)) * 1.45 + vec2(uTime * 0.004, uTime * 0.0015);
          float c = fbm(cuv);
          float mask = smoothstep(0.50, 0.80, c) * smoothstep(0.03, 0.20, h) * (1.0 - smoothstep(0.65, 0.98, h) * 0.55);
          vec3 litCloud = mix(uCloudTint, uSunGlow, pow(sunCos, 4.0) * 0.7);
          sky = mix(sky, litCloud, mask * 0.38);
        }

        // Crisp starfield for dusk / night
        if (uStars > 0.01 && h > 0.04) {
          vec3 sp = floor(d * 260.0);
          float rnd = hash31(sp);
          if (rnd > 0.9965) {
            float twinkle = 0.65 + 0.35 * sin(uTime * 1.8 + rnd * 213.0);
            float br = (rnd - 0.9965) / 0.0035;
            sky += vec3(0.86, 0.92, 1.0) * br * twinkle * uStars * smoothstep(0.04, 0.28, h) * 1.6;
          }
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
}

function bakeSkyEnvironment(pmremGenerator, preset) {
  const skyScene = new THREE.Scene();
  const skyMat = createSkyMaterial(preset);
  const skySphere = new THREE.Mesh(new THREE.SphereGeometry(80, 24, 16), skyMat);
  skyScene.add(skySphere);

  // Subtle Manhattan bounce ring inside PMREM scene so metallic cars & glass catch crisp horizon accents
  const ringGeo = new THREE.RingGeometry(24, 34, 32);
  const ringMat = new THREE.MeshBasicMaterial({
    color: preset.sunColor,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = -4;
  skyScene.add(ring);

  const rt = pmremGenerator.fromScene(skyScene, 0.025);
  skySphere.geometry.dispose();
  skyMat.dispose();
  ringGeo.dispose();
  ringMat.dispose();
  return rt;
}

// ---------------------------------------------------------------------------
// Procedural Canvas PBR Textures
// ---------------------------------------------------------------------------
function createSkyscraperTextures(anisotropy) {
  const W = 512;
  const H = 512;
  const rand = mulberry32(420758);

  const cMap = document.createElement('canvas');
  cMap.width = W;
  cMap.height = H;
  const ctxA = cMap.getContext('2d');

  const cEmit = document.createElement('canvas');
  cEmit.width = W;
  cEmit.height = H;
  const ctxE = cEmit.getContext('2d');

  const cRough = document.createElement('canvas');
  cRough.width = W;
  cRough.height = H;
  const ctxR = cRough.getContext('2d');

  // Architectural curtain wall base (albedo), black unlit emissive, matte frame roughness
  ctxA.fillStyle = '#333b4a';
  ctxA.fillRect(0, 0, W, H);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, W, H);
  ctxR.fillStyle = 'rgb(208,208,208)'; // matte aluminum/stone mullions (~0.82)
  ctxR.fillRect(0, 0, W, H);

  // Finer realistic Manhattan curtain-wall grid (12 bays x 10 floors per tile)
  const cols = 12;
  const rows = 10;
  const cellW = W / cols;
  const cellH = H / rows;

  const warmPalette = ['#ffca7a', '#ffad4d', '#ffe1a8', '#fff2d8', '#ffc06b'];
  const coolPalette = ['#bfe8ff', '#8ad6ff', '#d8f1ff', '#9be2f5'];
  const accentPalette = ['#ff94c8', '#78f5e0'];

  for (let r = 0; r < rows; r++) {
    // Bottom UV row sits at top of canvas flipped=false -> canvas y near H is v=0 (ground/storefront band!)
    const isGroundBand = r === rows - 1;
    const y0 = Math.round(r * cellH);
    const y1 = Math.round((r + 1) * cellH);
    const bh = y1 - y0;

    // Horizontal architectural spandrel panel
    ctxA.fillStyle = isGroundBand ? '#465063' : r % 3 === 0 ? '#3a4354' : '#2f3746';
    ctxA.fillRect(0, y0, W, bh);
    // Subtle top highlight bevel on floor slab
    ctxA.fillStyle = 'rgba(200,218,240,0.12)';
    ctxA.fillRect(0, y0, W, 3);
    ctxA.fillStyle = 'rgba(10,14,22,0.35)';
    ctxA.fillRect(0, y1 - 3, W, 3);

    const padX = isGroundBand ? 3 : 4;
    const padTop = isGroundBand ? 4 : 6;
    const padBot = isGroundBand ? 3 : 7;

    for (let c = 0; c < cols; c++) {
      const x0 = Math.round(c * cellW);
      const x1 = Math.round((c + 1) * cellW);
      const wx = x0 + padX;
      const wy = y0 + padTop;
      const ww = Math.max(4, x1 - x0 - padX * 2);
      const wh = Math.max(6, bh - padTop - padBot);

      // Subtle glass curtain wall gradient per pane
      const shade = 0.8 + rand() * 0.4;
      const gr = Math.round(36 * shade);
      const gg = Math.round(52 * shade);
      const gb = Math.round(78 * shade);
      const grad = ctxA.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0, `rgb(${Math.min(255, gr + 26)},${Math.min(255, gg + 32)},${Math.min(255, gb + 42)})`);
      grad.addColorStop(0.55, `rgb(${gr},${gg},${gb})`);
      grad.addColorStop(1, `rgb(${Math.max(0, gr - 14)},${Math.max(0, gg - 14)},${Math.max(0, gb - 16)})`);
      ctxA.fillStyle = grad;
      ctxA.fillRect(wx, wy, ww, wh);

      // Fine vertical center mullion inside glass bay
      ctxA.fillStyle = 'rgba(20,26,38,0.45)';
      ctxA.fillRect(wx + Math.floor(ww * 0.5), wy, 2, wh);

      // Reflective glossy glass pane in roughnessMap (dark = mirror-like)
      const roughVal = Math.round(22 + rand() * 28); // 0.09..0.20
      ctxR.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
      ctxR.fillRect(wx, wy, ww, wh);

      // Calm ~26% of office panes softly lit; ground band ~48%
      const litChance = isGroundBand ? 0.48 : 0.26;
      const roll = rand();
      if (roll < litChance) {
        const pick = rand();
        let color;
        if (isGroundBand) {
          color = pick < 0.78
            ? warmPalette[Math.floor(rand() * warmPalette.length)]
            : coolPalette[Math.floor(rand() * coolPalette.length)];
        } else if (pick < 0.66) {
          color = warmPalette[Math.floor(rand() * warmPalette.length)];
        } else if (pick < 0.96) {
          color = coolPalette[Math.floor(rand() * coolPalette.length)];
        } else {
          color = accentPalette[Math.floor(rand() * accentPalette.length)];
        }

        const brightness = isGroundBand ? 0.58 + rand() * 0.20 : 0.30 + rand() * 0.38;
        ctxE.save();
        ctxE.globalAlpha = brightness;
        const eGrad = ctxE.createLinearGradient(wx, wy, wx, wy + wh);
        eGrad.addColorStop(0, color);
        eGrad.addColorStop(0.18, color);
        eGrad.addColorStop(1, color);
        ctxE.fillStyle = eGrad;
        ctxE.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);

        // Occasional horizontal blind / silhouette band inside lit offices
        if (!isGroundBand && rand() < 0.42) {
          ctxE.globalAlpha = brightness * 0.45;
          ctxE.fillStyle = '#090c14';
          ctxE.fillRect(wx + 1, wy + Math.floor(wh * (0.28 + rand() * 0.42)), ww - 2, Math.floor(wh * 0.25));
        }

        // Subtle lit reflection boost on albedo too so daytime lit windows look rich
        ctxA.globalAlpha = 0.22;
        ctxA.fillStyle = color;
        ctxA.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        ctxE.restore();
      } else if (rand() < 0.25) {
        // Subtle venetian blind texture in unlit panes
        ctxA.fillStyle = 'rgba(120,140,170,0.14)';
        ctxA.fillRect(wx + 1, wy + 1, ww - 2, Math.floor(wh * 0.32));
      }
    }
  }

  return {
    map: configureTexture(cMap, { isColor: true, anisotropy }),
    emissiveMap: configureTexture(cEmit, { isColor: true, anisotropy }),
    roughnessMap: configureTexture(cRough, { isColor: false, anisotropy }),
  };
}

// 100% seamless tileable normal map for Three.js Water.js (zero external jpgs!)
function createWaterNormalsTexture() {
  const S = 256;
  const heights = new Float32Array(S * S);

  // Integer-frequency periodic waves so every edge wraps seamlessly
  const waves = [
    { fx: 2, fy: 1, amp: 0.40, phase: 0.3 },
    { fx: -1, fy: 3, amp: 0.32, phase: 1.4 },
    { fx: 4, fy: -2, amp: 0.22, phase: 2.1 },
    { fx: 3, fy: 5, amp: 0.16, phase: 0.9 },
    { fx: -6, fy: 4, amp: 0.12, phase: 4.2 },
    { fx: 7, fy: -5, amp: 0.08, phase: 3.1 },
    { fx: 9, fy: 8, amp: 0.06, phase: 5.0 },
    { fx: -11, fy: -7, amp: 0.045, phase: 1.9 },
    { fx: 13, fy: 3, amp: 0.035, phase: 2.8 },
  ];

  const TAU = Math.PI * 2;
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      let h = 0;
      for (const w of waves) {
        h += Math.sin((u * w.fx + v * w.fy) * TAU + w.phase) * w.amp;
      }
      heights[y * S + x] = h;
    }
  }

  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  const d = img.data;
  const strength = 2.6;

  for (let y = 0; y < S; y++) {
    const ym = (y - 1 + S) % S;
    const yp = (y + 1) % S;
    for (let x = 0; x < S; x++) {
      const xm = (x - 1 + S) % S;
      const xp = (x + 1) % S;
      const dx = (heights[y * S + xp] - heights[y * S + xm]) * strength;
      const dy = (heights[yp * S + x] - heights[ym * S + x]) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      const idx = (y * S + x) * 4;
      d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// Instanced Prop Helper (multi-mesh / multi-material safe!)
// ---------------------------------------------------------------------------
async function loadPropParts(gltfLoader, url, fallbackFn) {
  try {
    const gltf = await gltfLoader.loadAsync(url);
    const root = gltf.scene;
    root.updateMatrixWorld(true);

    const bbox = new THREE.Box3().setFromObject(root);
    const yOffset = Number.isFinite(bbox.min.y) && Math.abs(bbox.min.y) > 0.02 && Math.abs(bbox.min.y) < 1.5
      ? -bbox.min.y
      : 0;

    const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const parts = [];

    root.traverse((child) => {
      if (!child.isMesh || !child.geometry) return;
      const geo = child.geometry.clone();
      const mat = Array.isArray(child.material)
        ? child.material[0].clone()
        : child.material
          ? child.material.clone()
          : new THREE.MeshStandardMaterial({ color: 0xb0b8c8, roughness: 0.7 });

      if (geo.attributes.color && !mat.vertexColors) {
        mat.vertexColors = true;
      }
      if ('envMapIntensity' in mat) {
        mat.envMapIntensity = 0.85;
      }

      const localMatrix = new THREE.Matrix4().multiplyMatrices(invRoot, child.matrixWorld);
      parts.push({ geometry: geo, material: mat, localMatrix });
    });

    if (parts.length > 0) {
      return { parts, yOffset, bbox };
    }
  } catch (err) {
    console.warn(`[world] prop load failed (${url}), using fallback:`, err?.message || err);
  }
  return fallbackFn();
}

function buildFallbackBox(w, h, d, color) {
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(0, h * 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.15 });
  return {
    parts: [{ geometry: geo, material: mat, localMatrix: new THREE.Matrix4() }],
    yOffset: 0,
    bbox: new THREE.Box3(new THREE.Vector3(-w / 2, 0, -d / 2), new THREE.Vector3(w / 2, h, d / 2)),
  };
}

function buildFallbackPole(radius, height, color) {
  const geo = new THREE.CylinderGeometry(radius * 0.8, radius, height, 6);
  geo.translate(0, height * 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.5 });
  return {
    parts: [{ geometry: geo, material: mat, localMatrix: new THREE.Matrix4() }],
    yOffset: 0,
    bbox: new THREE.Box3(new THREE.Vector3(-radius, 0, -radius), new THREE.Vector3(radius, height, radius)),
  };
}

function buildFallbackTree() {
  const trunk = new THREE.CylinderGeometry(0.18, 0.28, 2.4, 6);
  trunk.translate(0, 1.2, 0);
  const canopy = new THREE.DodecahedronGeometry(1.85, 0);
  canopy.translate(0, 3.8, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.92 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x3b8a4d, roughness: 0.88 });
  return {
    parts: [
      { geometry: trunk, material: trunkMat, localMatrix: new THREE.Matrix4() },
      { geometry: canopy, material: canopyMat, localMatrix: new THREE.Matrix4() },
    ],
    yOffset: 0,
    bbox: new THREE.Box3(new THREE.Vector3(-1.85, 0, -1.85), new THREE.Vector3(1.85, 5.65, 1.85)),
  };
}

function findLampHeadOffset(propData) {
  // Locate the fixture tip centroid near the top of the cobra-head streetlight mesh
  const p = propData.parts[0];
  if (!p?.geometry?.attributes?.position) {
    return new THREE.Vector3(0, 7.75, 1.1);
  }
  const pos = p.geometry.attributes.position;
  const v = new THREE.Vector3();
  const topY = propData.bbox.max.y + propData.yOffset;
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  let count = 0;
  let maxDist = 0;
  let tipX = 0;
  let tipZ = 0;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(p.localMatrix);
    v.y += propData.yOffset;
    if (v.y > topY - 0.85) {
      const dist = Math.hypot(v.x, v.z);
      if (dist > maxDist) {
        maxDist = dist;
        tipX = v.x;
        tipZ = v.z;
      }
      if (dist > 0.35) {
        sumX += v.x;
        sumY += v.y;
        sumZ += v.z;
        count++;
      }
    }
  }
  if (count > 0) {
    return new THREE.Vector3(sumX / count, sumY / count - 0.14, sumZ / count);
  }
  return new THREE.Vector3(tipX * 0.85, topY - 0.25, tipZ * 0.85);
}

function buildInstancedGroup(parent, propData, placements, { name, castShadow = false, receiveShadow = true } = {}) {
  const count = placements.length;
  if (!count || !propData?.parts?.length) return [];

  const meshes = [];
  const baseMat4 = new THREE.Matrix4();
  const finalMat4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);

  for (let pIdx = 0; pIdx < propData.parts.length; pIdx++) {
    const part = propData.parts[pIdx];
    const im = new THREE.InstancedMesh(part.geometry, part.material, count);
    im.name = `${name || 'prop'}_${pIdx}`;
    im.castShadow = castShadow;
    im.receiveShadow = receiveShadow;

    for (let i = 0; i < count; i++) {
      const item = placements[i];
      const s = item.scale ?? 1;
      pos.set(item.x, propData.yOffset * s, item.z);
      quat.setFromAxisAngle(yAxis, item.yaw ?? 0);
      scl.set(s, s, s);
      baseMat4.compose(pos, quat, scl);
      finalMat4.multiplyMatrices(baseMat4, part.localMatrix);
      im.setMatrixAt(i, finalMat4);
    }

    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.frustumCulled = true;
    parent.add(im);
    meshes.push(im);
  }
  return meshes;
}

// ---------------------------------------------------------------------------
// Main World Builder
// ---------------------------------------------------------------------------
export async function buildManhattanWorld(scene, renderer, gltfLoader, onProgress = () => {}) {
  const report = (pct, msg) => {
    try {
      onProgress(pct, msg);
    } catch {
      // Ignore UI callback errors
    }
  };

  report(0.03, 'Loading Manhattan manifests & city datasets…');

  // Enable crisp PCFShadowMap (r188 safe — never PCFSoftShadowMap!)
  if (renderer?.shadowMap) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
  }
  if (renderer && renderer.toneMapping === THREE.NoToneMapping) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
  }

  const anisotropy = getMaxAnisotropy(renderer);
  const glCtx = renderer?.getContext?.();
  const dbgInfo = glCtx?.getExtension?.('WEBGL_debug_renderer_info');
  const gpuName = dbgInfo ? String(glCtx.getParameter(dbgInfo.UNMASKED_RENDERER_WEBGL)) : '';
  const isIntegrated = /intel|uhd|iris|swiftshader/i.test(gpuName);
  let disposed = false;
  let lastFocusX = 0;
  let lastFocusZ = 0;

  // Load JSON manifests & landmass in parallel
  const fetchJson = async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return res.json();
  };

  const [manifest, colliders, trafficLanes, propsData, landmarksManifest, venuesPayload] = await Promise.all([
    fetchJson('./assets/city/manifest.json'),
    fetchJson('./assets/data/colliders.json'),
    fetchJson('./assets/data/traffic_lanes.json'),
    fetchJson('./assets/data/props_placements.json'),
    fetchJson('./assets/city/landmarks/nyc_landmarks_manifest.json').catch(() => []),
    fetchJson('./assets/data/venues_manhattan.json?v=4').catch(() => ({ venues: [] })),
  ]);
  const venues = Array.isArray(venuesPayload?.venues) ? venuesPayload.venues : [];

  report(0.10, 'Synthesizing sunny Free-City sky, glass facades & river shaders…');

  // --- Sky Dome, Lighting & Cached PMREM Environments ---
  const initialPreset = TIME_PRESETS.day;
  const skyMaterial = createSkyMaterial(initialPreset);
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(9500, 36, 20), skyMaterial);
  skyMesh.name = 'manhattan_sky';
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -10;
  scene.add(skyMesh);

  const fog = new THREE.FogExp2(initialPreset.fogColor, initialPreset.fogDensity);
  scene.fog = fog;
  scene.background = new THREE.Color(initialPreset.fogColor);

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envCache = new Map();

  const sun = new THREE.DirectionalLight(initialPreset.sunColor, initialPreset.sunIntensity);
  sun.name = 'manhattan_sun';
  sun.position.copy(initialPreset.sunDir).multiplyScalar(420);
  sun.castShadow = true;
  sun.shadow.mapSize.set(isIntegrated ? 1024 : 2048, isIntegrated ? 1024 : 2048);
  sun.shadow.camera.near = 40;
  sun.shadow.camera.far = isIntegrated ? 900 : 1400;
  sun.shadow.camera.left = -260;
  sun.shadow.camera.right = 260;
  sun.shadow.camera.top = 260;
  sun.shadow.camera.bottom = -260;
  sun.shadow.bias = -0.00045;
  sun.shadow.normalBias = 0.08;
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight(initialPreset.hemiSky, initialPreset.hemiGround, initialPreset.hemiIntensity);
  hemi.name = 'manhattan_hemi';
  scene.add(hemi);

  const fill = new THREE.DirectionalLight(initialPreset.fillColor, initialPreset.fillIntensity);
  fill.name = 'manhattan_rim_fill';
  fill.position.set(280, 160, -320);
  scene.add(fill);

  // --- Real Poly Haven 1K CC0 PBR Maps + Procedural Skyscraper Curtain Wall ---
  const texLoader = new THREE.TextureLoader();
  const loadTiledTex = (url, repX, repY, isColor = true) => {
    const t = texLoader.load(url);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repX, repY);
    t.anisotropy = anisotropy;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const asphaltColor = loadTiledTex('./assets/textures/asphalt/color.jpg', 1, 2, true);
  const asphaltNormal = loadTiledTex('./assets/textures/asphalt/normal.jpg', 1, 2, false);
  const sidewalkColor = loadTiledTex('./assets/textures/sidewalk/color.jpg', 4, 4, true);
  const sidewalkNormal = loadTiledTex('./assets/textures/sidewalk/normal.jpg', 4, 4, false);
  const grassColor = loadTiledTex('./assets/textures/grass/color.jpg', 3, 3, true);
  const grassNormal = loadTiledTex('./assets/textures/grass/normal.jpg', 3, 3, false);
  const brickNormal = loadTiledTex('./assets/textures/brick/normal.jpg', 2, 2, false);

  const wallTex = createSkyscraperTextures(anisotropy);
  const waterNormals = createWaterNormalsTexture();

  // Shared district wall materials (chunks lack COLOR_0 on export, so district tints avoid black meshes!)
  const makeWallMat = (tintHex, metalness, vertexColors = false) => new THREE.MeshStandardMaterial({
    color: vertexColors ? 0xffffff : tintHex,
    map: wallTex.map,
    emissive: 0xffffff,
    emissiveMap: wallTex.emissiveMap,
    emissiveIntensity: initialPreset.wallEmissive,
    roughnessMap: wallTex.roughnessMap,
    roughness: 1.0,
    metalness,
    vertexColors,
    envMapIntensity: 1.25,
  });

  const wallMaterials = {
    vertexColored: makeWallMat(0xffffff, 0.38, true),
    midtownGlass: makeWallMat(0xcde2f7, 0.50, false),
    midtownStone: makeWallMat(0xebe4da, 0.22, false),
    uptownWarm: makeWallMat(0xf0dfd0, 0.16, false),
    villageBrick: makeWallMat(0xebd0be, 0.15, false),
    fidiSteel: makeWallMat(0xc2d8f0, 0.52, false),
  };
  wallMaterials.villageBrick.normalMap = brickNormal;
  wallMaterials.villageBrick.normalScale.set(0.5, 0.5);
  wallMaterials.uptownWarm.normalMap = brickNormal;
  wallMaterials.uptownWarm.normalScale.set(0.32, 0.32);
  const allWallMats = Object.values(wallMaterials);

  const roadMaterial = new THREE.MeshStandardMaterial({
    color: initialPreset.roadColor || 0x565e6b,
    map: asphaltColor,
    normalMap: asphaltNormal,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughness: initialPreset.roadRoughness,
    metalness: initialPreset.roadMetalness,
    envMapIntensity: 0.26,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });

  const roofMaterial = new THREE.MeshStandardMaterial({
    color: initialPreset.roofColor || 0x7b8696,
    roughness: 0.90,
    metalness: 0.08,
    envMapIntensity: 0.40,
  });

  const parkMaterial = new THREE.MeshStandardMaterial({
    color: initialPreset.parkColor || 0x5cb35a,
    map: grassColor,
    normalMap: grassNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.22,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const landMaterial = new THREE.MeshStandardMaterial({
    color: initialPreset.landColor || 0xd9d5cc,
    map: sidewalkColor,
    normalMap: sidewalkNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.86,
    metalness: 0.03,
    envMapIntensity: 0.35,
  });

  // --- Hudson & East River Water.js ---
  const bounds = manifest.bounds || { minX: -3200, maxX: 4200, minZ: -3200, maxZ: 6600 };
  const centerX = (bounds.minX + bounds.maxX) * 0.5;
  const centerZ = (bounds.minZ + bounds.maxZ) * 0.5;
  const waterY = Number.isFinite(manifest.waterY) ? manifest.waterY : -1.45;

  // Dark deep-harbor floor below water so bright skybox void never leaks under shoreline edges!
  const underlay = new THREE.Mesh(
    new THREE.PlaneGeometry(20000, 20000),
    new THREE.MeshBasicMaterial({ color: 0x0c1b2e }),
  );
  underlay.rotation.x = -Math.PI / 2;
  underlay.position.set(centerX, waterY - 1.2, centerZ);
  scene.add(underlay);

  const waterGeo = new THREE.PlaneGeometry(14000, 14000);
  const water = new Water(waterGeo, {
    textureWidth: 256,
    textureHeight: 256,
    waterNormals,
    sunDirection: initialPreset.sunDir.clone(),
    sunColor: initialPreset.waterSun,
    waterColor: initialPreset.waterColor,
    distortionScale: initialPreset.waterDistortion,
    fog: true,
  });
  water.name = 'manhattan_rivers';
  water.rotation.x = -Math.PI / 2;
  water.position.set(centerX, waterY, centerZ);
  if (water.material?.uniforms?.size) {
    water.material.uniforms.size.value = 3.2;
  }
  let propsGroup = null;
  let venuesGroup = null;
  let waterMirrorFrame = 0;
  const origWaterOnBeforeRender = water.onBeforeRender;
  if (typeof origWaterOnBeforeRender === 'function') {
    water.onBeforeRender = function (r, s, cam, geometry, material, group) {
      if (!cam) return;
      const cp = cam.position;
      if (Math.abs(cp.x) < 900 && cp.z > -1800 && cp.z < 4600 && cp.y < 38) {
        waterMirrorFrame = 0;
        return;
      }
      if ((waterMirrorFrame++ % 3) !== 0) {
        return;
      }
      const prevPropsVis = propsGroup ? propsGroup.visible : false;
      const prevVenuesVis = venuesGroup ? venuesGroup.visible : false;
      const prevFar = cam.far;
      if (propsGroup) propsGroup.visible = false;
      if (venuesGroup) venuesGroup.visible = false;
      if (cam.far > 4500) cam.far = 4500;
      try {
        origWaterOnBeforeRender.call(this, r, s, cam, geometry, material, group);
      } finally {
        cam.far = prevFar;
        if (propsGroup) propsGroup.visible = prevPropsVis;
        if (venuesGroup) venuesGroup.visible = prevVenuesVis;
      }
    };
  }
  scene.add(water);

  // --- Manhattan Island Landmass ---
  report(0.14, 'Loading Manhattan island shoreline…');
  let landMesh = null;
  try {
    const landGltf = await gltfLoader.loadAsync(manifest.landFile || './assets/city/manhattan_land.glb');
    landMesh = landGltf.scene;
    landMesh.name = 'manhattan_land';
    landMesh.traverse((child) => {
      if (!child.isMesh) return;
      child.material = landMaterial;
      child.receiveShadow = true;
      child.castShadow = false;
    });
    scene.add(landMesh);
  } catch (err) {
    console.warn('[world] manhattan_land.glb failed, adding fallback ground slab:', err?.message || err);
    const fb = new THREE.Mesh(new THREE.PlaneGeometry(8000, 10000), landMaterial);
    fb.rotation.x = -Math.PI / 2;
    fb.position.set(centerX, -0.02, centerZ);
    fb.receiveShadow = true;
    scene.add(fb);
    landMesh = fb;
  }

  // --- Streamed 500m City Chunks (nearest Times Square first) ---
  const cityGroup = new THREE.Group();
  cityGroup.name = 'manhattan_chunks';
  scene.add(cityGroup);

  const sortedChunks = [...(manifest.chunks || [])].sort(
    (a, b) => (a.x * a.x + a.z * a.z) - (b.x * b.x + b.z * b.z),
  );
  const chunkRecords = [];

  const pickWallMaterial = (chunkMeta, hasVertexColors) => {
    if (hasVertexColors) return wallMaterials.vertexColored;
    const { lat } = worldToLatLon(chunkMeta.x, chunkMeta.z);
    if (lat > 40.764) return wallMaterials.uptownWarm;
    if (lat > 40.745) return (Math.abs(chunkMeta.cx + chunkMeta.cz) % 2 === 0) ? wallMaterials.midtownGlass : wallMaterials.midtownStone;
    if (lat > 40.720) return wallMaterials.villageBrick;
    return wallMaterials.fidiSteel;
  };

  const loadChunkBatch = async (batch) => {
    await Promise.all(
      batch.map(async (chunkMeta) => {
        try {
          const gltf = await gltfLoader.loadAsync(chunkMeta.file);
          const obj = gltf.scene;
          obj.name = `chunk_${chunkMeta.cx}_${chunkMeta.cz}`;
          const distSq = chunkMeta.x * chunkMeta.x + chunkMeta.z * chunkMeta.z;
          const castsShadows = distSq <= SHADOW_CAST_CHUNK_DIST_SQ;

          obj.traverse((child) => {
            if (!child.isMesh) return;
            const n = (child.name || child.material?.name || '').toLowerCase();
            if (n.includes('wall')) {
              const hasVC = Boolean(child.geometry?.attributes?.color);
              child.material = pickWallMaterial(chunkMeta, hasVC);
              child.receiveShadow = true;
              child.castShadow = castsShadows;
            } else if (n.includes('road')) {
              child.material = roadMaterial;
              child.position.y += 0.22;
              child.receiveShadow = true;
              child.castShadow = false;
            } else if (n.includes('roof')) {
              child.material = roofMaterial;
              child.receiveShadow = true;
              child.castShadow = false;
            } else if (n.includes('park')) {
              child.material = parkMaterial;
              child.receiveShadow = true;
              child.castShadow = false;
            }
          });

          if (disposed) return;
          const cx = chunkMeta.x - lastFocusX;
          const cz = chunkMeta.z - lastFocusZ;
          obj.visible = cx * cx + cz * cz <= CULL_RADIUS_SQ;
          cityGroup.add(obj);
          chunkRecords.push({
            cx: chunkMeta.cx,
            cz: chunkMeta.cz,
            x: chunkMeta.x,
            z: chunkMeta.z,
            object: obj,
          });
        } catch (err) {
          console.warn(`[world] chunk load skipped (${chunkMeta.file}):`, err?.message || err);
        }
      }),
    );
  };

  const priorityCount = Math.min(INITIAL_PRIORITY_CHUNKS, sortedChunks.length);
  for (let i = 0; i < priorityCount; i += CHUNK_BATCH_SIZE) {
    await loadChunkBatch(sortedChunks.slice(i, Math.min(i + CHUNK_BATCH_SIZE, priorityCount)));
    const pct = 0.16 + 0.50 * (Math.min(i + CHUNK_BATCH_SIZE, priorityCount) / Math.max(1, priorityCount));
    report(pct, `Streaming Midtown Manhattan (${Math.min(i + CHUNK_BATCH_SIZE, priorityCount)}/${priorityCount} priority blocks)…`);
  }
  // Stream outer Manhattan, Brooklyn, Queens & Central Park seamlessly in background!
  if (priorityCount < sortedChunks.length) {
    (async () => {
      for (let i = priorityCount; i < sortedChunks.length && !disposed; i += CHUNK_BATCH_SIZE) {
        await loadChunkBatch(sortedChunks.slice(i, i + CHUNK_BATCH_SIZE));
      }
    })();
  }

  // --- 45 Real CC0 NYC Landmarks ---
  const landmarksGroup = new THREE.Group();
  landmarksGroup.name = 'manhattan_landmarks';
  scene.add(landmarksGroup);

  const landmarks = [];
  const landmarkNeonMats = [];
  const landmarkWindowMats = [];
  const neonPattern = /neon|screen|ticker|marquee|sign|flame|lamp|billboard|led|ball/i;
  const neonExcludePattern = /frame|cabinet|stage|post|pole|backing|mount|bracket/i;
  const windowPattern = /window|glass-lit/i;

  for (let i = 0; i < landmarksManifest.length; i += LANDMARK_BATCH_SIZE) {
    const batch = landmarksManifest.slice(i, i + LANDMARK_BATCH_SIZE);
    await Promise.all(
      batch.map(async (entry) => {
        try {
          const meta = entry.meta || {};
          if (!Number.isFinite(meta.lat) || !Number.isFinite(meta.lng)) return;
          const gltf = await gltfLoader.loadAsync(entry.file);
          const obj = gltf.scene;
          obj.name = `landmark_${entry.slug}`;

          const { x, z } = latLonToWorld(meta.lat, meta.lng);
          obj.position.set(x, Number(meta.elevation) || 0, z);
          obj.rotation.y = -((Number(meta.bearing) || 0) * Math.PI) / 180;

          const isTimesSqSign = /times-square|broadway|nasdaq|marquis|tkts|morgan-stanley|lyric|amsterdam/i.test(entry.slug);

          obj.traverse((child) => {
            if (!child.isMesh) return;
            child.receiveShadow = true;

            const mats = Array.isArray(child.material) ? child.material : [child.material];
            let hasFlatEmissiveMat = false;
            let hasOpaqueStructMat = false;
            for (const mat of mats) {
              if (!mat) continue;
              if ('envMapIntensity' in mat) mat.envMapIntensity = 1.15;
              const mName = mat.name || '';
              const isNeon = neonPattern.test(mName) && !neonExcludePattern.test(mName);

              // Give plain blank Times Square billboard screens rich vibrant ad artwork!
              if (isTimesSqSign && isNeon && !mat.map) {
                hasFlatEmissiveMat = true;
                const bc = document.createElement('canvas');
                bc.width = 256; bc.height = 128;
                const bx = bc.getContext('2d');
                const schemes = [
                  ['#0a132c', '#ff3c88', '#38e8ff', 'MIDTOWN', 'LIVE 24/7'],
                  ['#120826', '#ffba3c', '#ff4d8d', 'BROADWAY', 'TONIGHT'],
                  ['#071b24', '#3ef2c6', '#ffe066', 'OVERDRIVE', 'NYC'],
                  ['#180d2e', '#8b5cf6', '#38bdf8', 'TIMES SQ', '42ND ST'],
                ];
                const sc = schemes[Math.abs(Math.floor(x + z)) % schemes.length];
                const gg = bx.createLinearGradient(0, 0, 256, 128);
                gg.addColorStop(0, sc[0]); gg.addColorStop(1, sc[1]);
                bx.fillStyle = gg; bx.fillRect(0, 0, 256, 128);
                bx.strokeStyle = sc[2]; bx.lineWidth = 6; bx.strokeRect(6, 6, 244, 116);
                bx.fillStyle = '#ffffff'; bx.font = 'bold 34px system-ui, sans-serif'; bx.textAlign = 'center';
                bx.fillText(sc[3], 128, 62);
                bx.fillStyle = sc[2]; bx.font = 'bold 20px system-ui, sans-serif';
                bx.fillText(sc[4], 128, 96);
                const bt = new THREE.CanvasTexture(bc);
                bt.colorSpace = THREE.SRGBColorSpace;
                mat.map = bt;
                mat.emissiveMap = bt;
                mat.color.setHex(0xffffff);
                mat.emissive.setHex(0xffffff);
                mat.emissiveIntensity = initialPreset.landmarkNeon;
                mat.needsUpdate = true;
                if (!landmarkNeonMats.some((e) => e.mat === mat)) {
                  landmarkNeonMats.push({ mat, factor: 1.0 });
                }
                continue;
              }
              if (isNeon && mat.emissive && mat.color) {
                hasFlatEmissiveMat = true;
                const factor = isTimesSqSign ? 1.18 : 0.95;
                mat.emissive.copy(mat.color);
                mat.emissiveIntensity = initialPreset.landmarkNeon * factor;
                if (!landmarkNeonMats.some((e) => e.mat === mat)) {
                  landmarkNeonMats.push({ mat, factor });
                }
              } else if (windowPattern.test(mName) && mat.emissive) {
                hasFlatEmissiveMat = true;
                const factor = isTimesSqSign ? 1.1 : 0.85;
                mat.emissive.setHex(0xffd79e);
                mat.emissiveIntensity = initialPreset.landmarkWindow * factor;
                if ('roughness' in mat) mat.roughness = Math.min(mat.roughness, 0.22);
                if (!landmarkWindowMats.some((e) => e.mat === mat)) {
                  landmarkWindowMats.push({ mat, factor });
                }
              } else {
                hasOpaqueStructMat = true;
                if (isTimesSqSign && mat.emissive && mat.color) {
                  // Subtle ambient glow on Times Square structural facades for vibrant downtown bounce
                  const lum = 0.2126 * mat.color.r + 0.7152 * mat.color.g + 0.0722 * mat.color.b;
                  if (lum > 0.35) {
                    const factor = 0.6;
                    mat.emissive.copy(mat.color);
                    mat.emissiveIntensity = initialPreset.landmarkWindow * factor;
                    if (!landmarkWindowMats.some((e) => e.mat === mat)) {
                      landmarkWindowMats.push({ mat, factor });
                    }
                  }
                }
              }
            }
            // Skip shadow casting on flat neon/window/screen-only landmark meshes
            child.castShadow = hasOpaqueStructMat || !hasFlatEmissiveMat;
          });

          landmarksGroup.add(obj);
          landmarks.push({
            slug: entry.slug,
            name: meta.name || entry.slug,
            object: obj,
            x,
            z,
          });
        } catch (err) {
          console.warn(`[world] landmark skipped (${entry?.slug}):`, err?.message || err);
        }
      }),
    );
    const pct = 0.68 + 0.16 * (Math.min(i + LANDMARK_BATCH_SIZE, landmarksManifest.length) / Math.max(1, landmarksManifest.length));
    report(pct, `Placing NYC landmarks (${Math.min(i + LANDMARK_BATCH_SIZE, landmarksManifest.length)}/${landmarksManifest.length})…`);
  }

  // --- Instanced Polyfork NYC Street Props ---
  report(0.86, 'Populating NYC streetlights, trees, hydrants & hot dog carts…');
  propsGroup = new THREE.Group();
  propsGroup.name = 'manhattan_props';
  scene.add(propsGroup);

  const [
    streetlightModel,
    trafficLightModel,
    streetTreeModel,
    shadeTreeModel,
    hydrantModel,
    hotdogCartModel,
    trashCanModel,
  ] = await Promise.all([
    loadPropParts(gltfLoader, './assets/props/pf_cobra-head-street-light-3e25b8.glb', () => buildFallbackPole(0.14, 7.8, 0x3b4252)),
    loadPropParts(gltfLoader, './assets/props/pf_traffic-light-b217a2.glb', () => buildFallbackPole(0.12, 5.2, 0x2e3440)),
    loadPropParts(gltfLoader, './assets/props/pf_street-tree-0d33f3.glb', buildFallbackTree),
    loadPropParts(gltfLoader, './assets/props/pf_broad-canopy-shade-tree-e7c4a2.glb', buildFallbackTree),
    loadPropParts(gltfLoader, './assets/props/pf_fire-hydrant-b68b17.glb', () => buildFallbackBox(0.45, 0.78, 0.45, 0xd63638)),
    loadPropParts(gltfLoader, './assets/props/pf_hot-dog-cart-115192.glb', () => buildFallbackBox(1.8, 2.2, 1.0, 0xf2b705)),
    loadPropParts(gltfLoader, './assets/props/pf_metal-trash-can-f57043.glb', () => buildFallbackBox(0.65, 0.8, 0.65, 0x5c6678)),
  ]);

  // Recolor Polyfork drab orange-brown traffic/street light poles to authentic NYC DOT charcoal steel!
  const tlParts = Array.isArray(trafficLightModel) ? trafficLightModel : (trafficLightModel?.parts || []);
  for (const part of tlParts) {
    if (!part.material || Array.isArray(part.material)) continue;
    const mc = part.material.color;
    if (mc && mc.r > 0.45 && mc.g > 0.25 && mc.b < 0.35) {
      part.material.color.setHex(0x28303d);
      if ('metalness' in part.material) part.material.metalness = 0.55;
      if ('roughness' in part.material) part.material.roughness = 0.45;
    }
  }
  const spawnClearPts = Object.values(LANDMARKS).map((lm) => latLonToWorld(lm.lat, lm.lon));
  const isClearOfSpawns = (px, pz, minD = 24) => !spawnClearPts.some((s) => (px - s.x) ** 2 + (pz - s.z) ** 2 < minD * minD);

  const finiteRow = (row) => Array.isArray(row) && Number.isFinite(row[0]) && Number.isFinite(row[1]);
  const streetlightPlacements = (propsData.streetlights || []).filter((r) => finiteRow(r) && isClearOfSpawns(r[0], r[1], 18)).map((row) => ({
    x: row[0],
    z: row[1],
    yaw: row[2] ?? 0,
    scale: 1,
  }));
  // Offset traffic light poles +8.5m onto the curb corner so cars NEVER spawn/drive through them!
  const trafficLightPlacements = (propsData.trafficLights || [])
    .filter(finiteRow)
    .map((row) => {
      const yaw = Math.floor(hash2D(row[0], row[1]) * 4) * (Math.PI * 0.5);
      return [row[0] + Math.cos(yaw) * 8.5, row[1] + Math.sin(yaw) * 8.5, yaw];
    })
    .filter((r) => finiteRow(r) && isClearOfSpawns(r[0], r[1], 24))
    .map((row) => ({
      x: row[0],
      z: row[1],
      yaw: row[2],
      scale: 1,
    }));
  const streetTreePlacements = [];
  const shadeTreePlacements = [];
  for (const row of propsData.trees || []) {
    if (!finiteRow(row)) continue;
    const item = {
      x: row[0],
      z: row[1],
      yaw: hash2D(row[0] * 0.7, row[1] * 1.3) * Math.PI * 2,
      scale: row[2] ?? 1,
    };
    if (hash2D(row[0], row[1]) < 0.55) streetTreePlacements.push(item);
    else shadeTreePlacements.push(item);
  }
  const hydrantPlacements = (propsData.hydrants || []).filter(finiteRow).map((row) => ({
    x: row[0],
    z: row[1],
    yaw: hash2D(row[0], row[1]) * Math.PI * 2,
    scale: 1,
  }));
  const hotdogPlacements = (propsData.hotdogCarts || []).filter(finiteRow).map((row) => ({
    x: row[0],
    z: row[1],
    yaw: hash2D(row[0], row[1]) * Math.PI * 2,
    scale: 1,
  }));
  const trashCanPlacements = (propsData.trashCans || []).filter(finiteRow).map((row) => ({
    x: row[0],
    z: row[1],
    yaw: hash2D(row[0], row[1]) * Math.PI * 2,
    scale: 1,
  }));

  const propGroups = {
    streetlights: buildInstancedGroup(propsGroup, streetlightModel, streetlightPlacements, { name: 'streetlights' }),
    trafficLights: buildInstancedGroup(propsGroup, trafficLightModel, trafficLightPlacements, { name: 'trafficLights' }),
    streetTrees: buildInstancedGroup(propsGroup, streetTreeModel, streetTreePlacements, { name: 'streetTrees' }),
    shadeTrees: buildInstancedGroup(propsGroup, shadeTreeModel, shadeTreePlacements, { name: 'shadeTrees' }),
    hydrants: buildInstancedGroup(propsGroup, hydrantModel, hydrantPlacements, { name: 'hydrants' }),
    hotdogCarts: buildInstancedGroup(propsGroup, hotdogCartModel, hotdogPlacements, { name: 'hotdogCarts' }),
    trashCans: buildInstancedGroup(propsGroup, trashCanModel, trashCanPlacements, { name: 'trashCans' }),
  };

  // Instanced warm glowing streetlight bulbs + subtle vertical halo cones for night/dusk ambiance
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe4b2,
    emissive: 0xffc66e,
    emissiveIntensity: initialPreset.lampBulb,
    roughness: 0.2,
    metalness: 0.0,
    toneMapped: false,
  });
  let lampBulbMesh = null;
  if (streetlightPlacements.length > 0) {
    const bulbGeo = new THREE.SphereGeometry(0.32, 6, 4);
    const haloGeo = new THREE.ConeGeometry(1.5, 4.2, 6, 1, true);
    haloGeo.translate(0, -2.1, 0);
    const headOffset = findLampHeadOffset(streetlightModel);
    lampBulbMesh = new THREE.InstancedMesh(bulbGeo, bulbMat, streetlightPlacements.length);
    lampBulbMesh.name = 'streetlight_bulbs';

    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffcb82,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const lampHaloMesh = new THREE.InstancedMesh(haloGeo, haloMat, streetlightPlacements.length);
    lampHaloMesh.name = 'streetlight_halos';

    const m = new THREE.Matrix4();
    const rot = new THREE.Quaternion();
    const yAxis = new THREE.Vector3(0, 1, 0);
    const unitScale = new THREE.Vector3(1, 1, 1);
    const localHead = new THREE.Vector3();
    const lampPos = new THREE.Vector3();
    for (let i = 0; i < streetlightPlacements.length; i++) {
      const sp = streetlightPlacements[i];
      rot.setFromAxisAngle(yAxis, sp.yaw);
      localHead.copy(headOffset).applyQuaternion(rot);
      lampPos.set(sp.x + localHead.x, localHead.y, sp.z + localHead.z);
      m.compose(lampPos, rot, unitScale);
      lampBulbMesh.setMatrixAt(i, m);
      lampHaloMesh.setMatrixAt(i, m);
    }
    lampBulbMesh.instanceMatrix.needsUpdate = true;
    lampBulbMesh.computeBoundingSphere();
    lampBulbMesh.frustumCulled = true;
    lampHaloMesh.visible = false;
    lampHaloMesh.instanceMatrix.needsUpdate = true;
    lampHaloMesh.computeBoundingSphere();
    lampHaloMesh.frustumCulled = true;
    propsGroup.add(lampBulbMesh);
    propsGroup.add(lampHaloMesh);
    propGroups.lampBulbs = [lampBulbMesh];
    propGroups.lampHalos = [lampHaloMesh];
  }

  // --- Times Square / Broadway / Wall St Street-Level Storefronts & Clutter ---
  const [subwayModel, newsstandModel, marqueeModel, canopyModel, awningModel, shopSignModel] = await Promise.all([
    loadPropParts(gltfLoader, './assets/props/pf_subway-entrance-9ccc8b.glb', () => buildFallbackBox(3.5, 4.2, 3.5, 0x2f6b47)),
    loadPropParts(gltfLoader, './assets/props/pf_newsstand-6dfd65.glb', () => buildFallbackBox(2.4, 2.2, 1.6, 0x3b4859)),
    loadPropParts(gltfLoader, './assets/props/pf_theatre-vertical-sign-21c29b.glb', () => buildFallbackBox(0.9, 6.5, 1.8, 0xff4d8d)),
    loadPropParts(gltfLoader, './assets/props/pf_doorman-canopy-0d1796.glb', () => buildFallbackBox(2.4, 3.8, 3.8, 0x8c2f39)),
    loadPropParts(gltfLoader, './assets/props/pf_shop-awning-f47171.glb', () => buildFallbackBox(4.0, 1.2, 1.0, 0x2c6e91)),
    loadPropParts(gltfLoader, './assets/props/pf_projecting-shop-sign-aa1867.glb', () => buildFallbackBox(0.5, 2.2, 1.0, 0xffba5c)),
  ]);
  const pickStreetSpots = (step, maxN, minLat, maxLat, xMax = 620) => {
    const out = [];
    for (let i = 0; i < streetlightPlacements.length && out.length < maxN; i += step) {
      const sp = streetlightPlacements[i];
      if (Math.abs(sp.x) > xMax) continue;
      const { lat } = worldToLatLon(sp.x, sp.z);
      if (lat < minLat || lat > maxLat) continue;
      if (!isClearOfSpawns(sp.x, sp.z, 20)) continue;
      out.push({ x: sp.x + Math.cos(sp.yaw) * 2.1, z: sp.z + Math.sin(sp.yaw) * 2.1, yaw: sp.yaw, scale: 1 });
    }
    return out;
  };
  propGroups.subways = buildInstancedGroup(propsGroup, subwayModel, pickStreetSpots(14, 28, 40.703, 40.772, 1400), { name: 'subways' });
  propGroups.newsstands = buildInstancedGroup(propsGroup, newsstandModel, pickStreetSpots(9, 44, 40.703, 40.772, 1200), { name: 'newsstands' });
  propGroups.marquees = buildInstancedGroup(propsGroup, marqueeModel, pickStreetSpots(4, 38, 40.748, 40.766, 360), { name: 'marquees' });
  propGroups.canopies = buildInstancedGroup(propsGroup, canopyModel, pickStreetSpots(6, 36, 40.703, 40.772, 850), { name: 'canopies' });
  propGroups.awnings = buildInstancedGroup(propsGroup, awningModel, pickStreetSpots(3, 80, 40.742, 40.768, 520), { name: 'awnings' });
  propGroups.shopSigns = buildInstancedGroup(propsGroup, shopSignModel, pickStreetSpots(2, 95, 40.740, 40.769, 550), { name: 'shopSigns' });

  // --- Extra Free-City Neighborhood Street Life (benches, bus shelters, bike racks, mailboxes) ---
  const [busShelterModel, benchModel, bikeRackModel, mailboxModel] = await Promise.all([
    loadPropParts(gltfLoader, './assets/props/pf_bus-shelter-f786b4.glb', () => buildFallbackBox(3.4, 2.5, 1.5, 0x38bdf8)),
    loadPropParts(gltfLoader, './assets/props/pf_park-bench-dc8b62.glb', () => buildFallbackBox(1.8, 0.85, 0.65, 0x8b5a2b)),
    loadPropParts(gltfLoader, './assets/props/pf_bike-rack-a1e7c3.glb', () => buildFallbackBox(2.2, 0.9, 0.6, 0x2563eb)),
    loadPropParts(gltfLoader, './assets/props/pf_curbside-mailbox-0e0736.glb', () => buildFallbackBox(0.55, 1.25, 0.55, 0x1d4ed8)),
  ]);
  propGroups.busShelters = buildInstancedGroup(propsGroup, busShelterModel, pickStreetSpots(13, 30, 40.703, 40.772, 1100), { name: 'busShelters' });
  propGroups.benches = buildInstancedGroup(propsGroup, benchModel, pickStreetSpots(7, 56, 40.703, 40.772, 950), { name: 'benches' });
  propGroups.bikeRacks = buildInstancedGroup(propsGroup, bikeRackModel, pickStreetSpots(11, 34, 40.703, 40.772, 900), { name: 'bikeRacks' });
  propGroups.mailboxes = buildInstancedGroup(propsGroup, mailboxModel, pickStreetSpots(12, 30, 40.703, 40.772, 900), { name: 'mailboxes' });

  // --- Phase 4: Real 3D Polyfork Neighborhood Buildings & Park Fountains ---
  // All coordinates verified clear of colliders.json, traffic_lanes.json, all 45 3D landmarks (>=38m),
  // LANDMARKS spawns (>=24m), and NPC_CAST spawns (>=12m).
  const [
    bankBuildingModel,
    cornerShopModel,
    streetDinerModel,
    shopRowModel,
    parkFountainModel,
  ] = await Promise.all([
    loadPropParts(gltfLoader, './assets/props/pf_classical-bank-04954e.glb', () => buildFallbackBox(12.0, 10.2, 12.0, 0xdad5c9)),
    loadPropParts(gltfLoader, './assets/props/pf_corner-shop-5aec8c.glb', () => buildFallbackBox(8.85, 7.0, 8.85, 0xd8a88c)),
    loadPropParts(gltfLoader, './assets/props/pf_street-diner-40fc87.glb', () => buildFallbackBox(8.0, 5.45, 4.0, 0xd4dfe8)),
    loadPropParts(gltfLoader, './assets/props/pf_one-storey-shop-row-83c958.glb', () => buildFallbackBox(12.0, 4.66, 8.92, 0xcbd5e1)),
    loadPropParts(gltfLoader, './assets/props/pf_twin-stair-park-fountain-11802b.glb', () => buildFallbackBox(24.0, 6.45, 16.0, 0xcbd5e1)),
  ]);

  const POLYFORK_BANKS = [
    { x: 20, z: -72, yaw: 1.02, scale: 1, colRad: 5.8 },       // Times Square / Free City Bank
    { x: -2210, z: 5542, yaw: -0.03, scale: 1, colRad: 5.8 },  // Wall St / Free City Bank HQ
  ];
  const POLYFORK_CORNER_SHOPS = [
    { x: -28, z: 78, yaw: -2.09, scale: 1, colRad: 4.4 },      // Times Sq South
    { x: -184, z: -120, yaw: -0.50, scale: 1, colRad: 4.4 },   // Midtown West
    { x: -1596, z: 3654, yaw: -1.68, scale: 1, colRad: 4.4 },  // SoHo
    { x: -2130, z: 5454, yaw: 2.58, scale: 1, colRad: 4.4 },   // Wall St / FiDi
  ];
  const POLYFORK_DINERS = [
    { x: -64, z: 78, yaw: 2.64, scale: 1, colRad: 3.0 },       // Times Sq
    { x: -56, z: 1012, yaw: 2.64, scale: 1, colRad: 3.0 },     // 34th St / Herald Sq
    { x: -2218, z: 5574, yaw: 0.64, scale: 1, colRad: 3.0 },   // Wall St
  ];
  const POLYFORK_SHOP_ROWS = [
    { x: -28, z: 222, yaw: -0.51, scale: 1, colRad: 5.0 },     // Times Sq South
    { x: -76, z: 162, yaw: -2.08, scale: 1, colRad: 5.0 },     // Times Sq West
    { x: -1436, z: 3630, yaw: 1.01, scale: 1, colRad: 5.0 },   // SoHo
    { x: 8, z: 1068, yaw: 2.64, scale: 1, colRad: 5.0 },       // 34th St
  ];
  const POLYFORK_FOUNTAINS = [
    { x: 144, z: 452, yaw: -2.07, scale: 1, colRad: 6.5 },     // Bryant Park Lawn
    { x: 404, z: -1144, yaw: 0.04, scale: 1, colRad: 6.5 },    // Central Park South
  ];

  propGroups.banks = buildInstancedGroup(propsGroup, bankBuildingModel, POLYFORK_BANKS, { name: 'pf_banks', castShadow: true, receiveShadow: true });
  propGroups.cornerShops = buildInstancedGroup(propsGroup, cornerShopModel, POLYFORK_CORNER_SHOPS, { name: 'pf_cornerShops', castShadow: true, receiveShadow: true });
  propGroups.diners = buildInstancedGroup(propsGroup, streetDinerModel, POLYFORK_DINERS, { name: 'pf_diners', castShadow: true, receiveShadow: true });
  propGroups.shopRows = buildInstancedGroup(propsGroup, shopRowModel, POLYFORK_SHOP_ROWS, { name: 'pf_shopRows', castShadow: true, receiveShadow: true });
  propGroups.fountains = buildInstancedGroup(propsGroup, parkFountainModel, POLYFORK_FOUNTAINS, { name: 'pf_fountains', castShadow: true, receiveShadow: true });

  // Register runtime footprints so players/cars collide naturally with placed 3D storefronts
  if (colliders?.cells) {
    const cellSize = Number(colliders.cellSize) || 200;
    const allShowcase = [...POLYFORK_BANKS, ...POLYFORK_CORNER_SHOPS, ...POLYFORK_DINERS, ...POLYFORK_SHOP_ROWS, ...POLYFORK_FOUNTAINS];
    for (const b of allShowcase) {
      const r = b.colRad || 4.0;
      const key = `${Math.floor(b.x / cellSize)}_${Math.floor(b.z / cellSize)}`;
      if (!colliders.cells[key]) colliders.cells[key] = [];
      colliders.cells[key].push(squareCollider(b.x, b.z, r, b.yaw));
    }
  }

  // --- Phase 4: Sunny Free-City NYC Zebra Crosswalks (single InstancedMesh!) ---
  const CROSSWALK_INTERSECTIONS = [
    // Times Square (6 real intersections)
    [-3.3, 2.1, -2.081, 2.623, 12.2, 12.2],
    [74.2, -134.2, -2.079, 2.657, 9.1, 18.3],
    [33.3, -157.0, -2.079, 2.863, 9.1, 18.3],
    [37.9, -64.7, -2.081, 2.660, 10.4, 15.2],
    [-81.0, 142.4, 2.637, -2.077, 18.3, 10.7],
    [-43.5, 72.5, 2.623, -2.077, 12.2, 9.1],
    // Central Park South (6 real intersections)
    [221.2, -969.5, 2.615, -2.079, 21.3, 18.3],
    [264.6, -1044.2, 2.615, -2.088, 21.3, 11.6],
    [308.1, -921.9, -2.079, 3.013, 18.3, 18.3],
    [277.0, -1219.0, -3.130, -2.078, 12.2, 15.2],
    [377.7, -1253.7, -2.085, 2.628, 9.1, 18.3],
    [416.5, -1324.0, -2.078, 2.637, 9.1, 18.3],
    // Wall St / FiDi (6 real intersections)
    [-2232.0, 5616.7, 2.594, -1.963, 10.7, 7.5],
    [-2211.4, 5582.9, 2.594, 0.942, 10.7, 7.5],
    [-2124.8, 5653.9, -0.435, 0.879, 12.8, 7.9],
    [-2173.6, 5610.4, 0.843, -0.456, 7.5, 7.5],
    [-2025.8, 5735.9, 0.961, 2.548, 7.5, 7.5],
    [-2279.4, 5692.8, 2.585, -2.095, 10.4, 11.0],
  ];
  const crosswalkMats = [];
  for (const [ix, iz, yaw0, yaw1, w0, w1] of CROSSWALK_INTERSECTIONS) {
    const approaches = [
      { yaw: yaw0, span: w0, offset: Math.max(5.2, w1 * 0.5 + 1.8) },
      { yaw: yaw1, span: w1, offset: Math.max(5.2, w0 * 0.5 + 1.8) },
    ];
    for (const app of approaches) {
      const fx = Math.sin(app.yaw);
      const fz = Math.cos(app.yaw);
      const rx = fz;
      const rz = -fx;
      const nBars = Math.max(4, Math.min(10, Math.floor((app.span - 1.2) / 1.25)));
      const barPitch = Math.min(1.35, (app.span - 1.0) / nBars);
      for (const side of [-1, 1]) {
        const bx = ix + fx * side * app.offset;
        const bz = iz + fz * side * app.offset;
        for (let k = 0; k < nBars; k++) {
          const lat = (k - (nBars - 1) * 0.5) * barPitch;
          crosswalkMats.push({ x: bx + rx * lat, z: bz + rz * lat, yaw: app.yaw });
        }
      }
    }
  }
  let crosswalkMat = null;
  if (crosswalkMats.length > 0) {
    const stripeGeo = new THREE.PlaneGeometry(0.56, 3.15);
    stripeGeo.rotateX(-Math.PI / 2);
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xf4f7fb,
      roughness: 0.78,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
    });
    crosswalkMat = stripeMat;
    const crosswalkInst = new THREE.InstancedMesh(stripeGeo, stripeMat, crosswalkMats.length);
    crosswalkInst.name = 'nyc_crosswalks';
    crosswalkInst.receiveShadow = true;
    const cm = new THREE.Matrix4();
    const cRot = new THREE.Quaternion();
    const cPos = new THREE.Vector3();
    const cScl = new THREE.Vector3(1, 1, 1);
    const yAxis = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < crosswalkMats.length; i++) {
      const s = crosswalkMats[i];
      cPos.set(s.x, 0.34, s.z);
      cRot.setFromAxisAngle(yAxis, s.yaw);
      cm.compose(cPos, cRot, cScl);
      crosswalkInst.setMatrixAt(i, cm);
    }
    crosswalkInst.instanceMatrix.needsUpdate = true;
    crosswalkInst.computeBoundingSphere();
    crosswalkInst.frustumCulled = true;
    propsGroup.add(crosswalkInst);
    propGroups.crosswalks = [crosswalkInst];
  }

  // --- Phase 4: 42 Instanced Colorful Outdoor Café Umbrella Tables ---
  const CAFE_UMBRELLA_SPOTS = [
    [37.4, -116.4], [41.7, -113.9], [37.4, -111.4], [34.9, -120.7], [41.9, -108.6],
    [20.9, 209.2], [-54.1, 121.9], [-51.3, 126.4], [-54.6, 114.1],
    [194.1, 489.0], [199.1, 489.0], [196.6, 493.3], [191.6, 493.3], [189.1, 489.0], [191.6, 484.7],
    [404.0, -1109.0], [412.5, -1107.3], [395.5, -1107.3], [418.7, -1130.5],
    [-2162.4, 5528.9], [-2167.4, 5528.9], [-2164.9, 5524.6],
    [-1263.9, 3887.1], [-219.3, 939.6], [-219.3, 931.6],
    [-64.0, 88.0], [-66.5, 92.3], [-69.0, 88.0], [-71.8, 92.5],
    [10.0, -59.0], [10.0, -64.0], [6.5, -61.5],
    [-28.0, 92.0], [-23.0, 92.0],
    [168.0, 444.0], [173.0, 444.0], [170.5, 448.3],
    [-2195.0, 5542.0], [-2197.5, 5546.3],
    [-1436.0, 3646.0], [-1431.0, 3646.0],
    [425.0, -1144.0],
  ];
  const UMBRELLA_COLORS = [0xe84a43, 0x1fb5ad, 0xf7c631, 0x27a85e, 0x2563eb];
  let umbrellaCanopyMat = null;
  let umbrellaTex = null;
  if (CAFE_UMBRELLA_SPOTS.length > 0) {
    // Crisp ribbed shading texture so tinted canopies read like sunlit fabric umbrellas
    const uCan = document.createElement('canvas');
    uCan.width = 256;
    uCan.height = 64;
    const uCtx = uCan.getContext('2d');
    for (let s = 0; s < 8; s++) {
      uCtx.fillStyle = s % 2 === 0 ? '#ffffff' : '#d6dde8';
      uCtx.fillRect(s * 32, 0, 32, 64);
      uCtx.fillStyle = 'rgba(0,0,0,0.12)';
      uCtx.fillRect(s * 32, 0, 2, 64);
    }
    const uTex = new THREE.CanvasTexture(uCan);
    uTex.colorSpace = THREE.SRGBColorSpace;
    umbrellaTex = uTex;

    const uCount = CAFE_UMBRELLA_SPOTS.length;
    const poleGeo = new THREE.CylinderGeometry(0.04, 0.045, 2.40, 6);
    poleGeo.translate(0, 1.20, 0);
    const tableGeo = new THREE.CylinderGeometry(0.62, 0.58, 0.06, 12);
    tableGeo.translate(0, 0.78, 0);
    const canopyGeo = new THREE.ConeGeometry(1.40, 0.56, 8);
    canopyGeo.translate(0, 2.42, 0);
    const valanceGeo = new THREE.CylinderGeometry(1.38, 1.38, 0.09, 8, 1, true);
    valanceGeo.translate(0, 2.13, 0);
    const stoolGeo = new THREE.CylinderGeometry(0.22, 0.18, 0.46, 8);
    stoolGeo.translate(0, 0.23, 0);

    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a3342, roughness: 0.48, metalness: 0.55 });
    const tableMat = new THREE.MeshStandardMaterial({ color: 0xf8f6f0, roughness: 0.45, metalness: 0.08 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: uTex, roughness: 0.72, metalness: 0.02, side: THREE.DoubleSide });
    umbrellaCanopyMat = canopyMat;
    const valanceMat = new THREE.MeshStandardMaterial({ color: 0xfffdf8, roughness: 0.75, metalness: 0.0, side: THREE.DoubleSide });
    const stoolMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.65, metalness: 0.25 });

    const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, uCount);
    const tableInst = new THREE.InstancedMesh(tableGeo, tableMat, uCount);
    const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, uCount);
    const valanceInst = new THREE.InstancedMesh(valanceGeo, valanceMat, uCount);
    const stoolInst = new THREE.InstancedMesh(stoolGeo, stoolMat, uCount * 2);
    poleInst.name = 'cafe_poles';
    tableInst.name = 'cafe_tables';
    canopyInst.name = 'cafe_umbrellas';
    valanceInst.name = 'cafe_valances';
    stoolInst.name = 'cafe_stools';
    for (const im of [poleInst, tableInst, canopyInst, valanceInst, stoolInst]) {
      im.receiveShadow = true;
    }
    canopyInst.castShadow = true;
    tableInst.castShadow = true;

    const um = new THREE.Matrix4();
    const uRot = new THREE.Quaternion();
    const uPos = new THREE.Vector3();
    const uScl = new THREE.Vector3(1, 1, 1);
    const yAxis = new THREE.Vector3(0, 1, 0);
    const uCol = new THREE.Color();

    for (let i = 0; i < uCount; i++) {
      const [ux, uz] = CAFE_UMBRELLA_SPOTS[i];
      const yaw = hash2D(ux * 1.1, uz * 0.9) * Math.PI * 2;
      uRot.setFromAxisAngle(yAxis, yaw);
      uPos.set(ux, 0.02, uz);
      um.compose(uPos, uRot, uScl);
      poleInst.setMatrixAt(i, um);
      tableInst.setMatrixAt(i, um);
      canopyInst.setMatrixAt(i, um);
      valanceInst.setMatrixAt(i, um);
      uCol.setHex(UMBRELLA_COLORS[i % UMBRELLA_COLORS.length]);
      canopyInst.setColorAt(i, uCol);

      // Two opposing café stools tucked neatly beside each table
      for (let s = 0; s < 2; s++) {
        const ang = yaw + s * Math.PI + 0.35;
        uPos.set(ux + Math.cos(ang) * 0.88, 0.02, uz + Math.sin(ang) * 0.88);
        um.compose(uPos, uRot, uScl);
        stoolInst.setMatrixAt(i * 2 + s, um);
      }
    }
    for (const im of [poleInst, tableInst, canopyInst, valanceInst, stoolInst]) {
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.frustumCulled = true;
    }
    if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
    propsGroup.add(poleInst, tableInst, canopyInst, valanceInst, stoolInst);
    propGroups.cafeUmbrellas = [poleInst, tableInst, canopyInst, valanceInst, stoolInst];
  }

  // --- Real Manhattan Venue Storefront Awnings, Sign Totems & Floating POI Badges ---
  venuesGroup = new THREE.Group();
  venuesGroup.name = 'manhattan_venues';
  scene.add(venuesGroup);

  const venueLabelContainer = document.createElement('div');
  venueLabelContainer.id = 'venue-labels';
  venueLabelContainer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:7;';
  document.body.appendChild(venueLabelContainer);

  const VENUE_TYPE_COLOR = {
    grocery: 0x27a85e,
    bodega: 0x16a34a,
    cafe: 0x1fb5ad,
    restaurant: 0xf97316,
    pizza: 0xe84a43,
    diner: 0xf59e0b,
    bakery: 0xea580c,
    pharmacy: 0xdc2626,
    bank: 0x2563eb,
    office: 0x3b82f6,
    apartment: 0x6366f1,
    hotel: 0x0ea5e9,
    retail: 0xec4899,
    subway: 0x10b981,
    park: 0x22c55e,
  };

  // Colorful striped storefront awnings & bold street-level sign kiosks instanced by category color!
  const awningGeo = new THREE.BoxGeometry(5.8, 0.72, 2.2);
  const totemPostGeo = new THREE.CylinderGeometry(0.11, 0.13, 4.4, 6);
  totemPostGeo.translate(0, 2.2, 0);
  const totemSignGeo = new THREE.BoxGeometry(2.8, 1.15, 0.28);
  totemSignGeo.translate(0, 4.35, 0);

  const validVenues = venues.filter((v) => {
    const vx = v?.sidewalkX ?? v?.x;
    const vz = v?.sidewalkZ ?? v?.z;
    if (!Number.isFinite(vx) || !Number.isFinite(vz)) return false;
    if (v.type !== 'park' && v.type !== 'subway' && vx > 180 && vz < -1090 && vz > -3100) return false;
    return true;
  });
  const placedVenues = validVenues.filter((v) => isClearOfSpawns(v.sidewalkX ?? v.x, v.sidewalkZ ?? v.z, 14));

  // Select up to 24 curated storefront venues for crisp 3D CanvasTexture double-sided signboards
  const signboardPriority = {
    bank: 10, cafe: 9, diner: 9, grocery: 9, bodega: 9, pizza: 8, bakery: 8, pharmacy: 8, office: 6, apartment: 5,
  };
  const signboardVenues = placedVenues
    .filter((v) => v.source === 'curated' && v.type !== 'park')
    .sort((a, b) => (signboardPriority[b.type] || 0) - (signboardPriority[a.type] || 0))
    .slice(0, 24);
  const signboardIds = new Set(signboardVenues.map((v) => v.id));
  const totemVenues = placedVenues.filter((v) => !signboardIds.has(v.id));
  const signboardMats = [];

  let venueAwningMat = null;
  let totemSignMat = null;
  const signboardTextures = [];
  if (placedVenues.length > 0) {
    const awningMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58, metalness: 0.08 });
    venueAwningMat = awningMat;
    const awningInst = new THREE.InstancedMesh(awningGeo, awningMat, placedVenues.length);

    const m = new THREE.Matrix4();
    const rot = new THREE.Quaternion();
    const yAxis = new THREE.Vector3(0, 1, 0);
    const unit = new THREE.Vector3(1, 1, 1);
    const tmpPos = new THREE.Vector3();
    const tmpCol = new THREE.Color();

    for (let i = 0; i < placedVenues.length; i++) {
      const v = placedVenues[i];
      const vx = v.sidewalkX ?? v.x;
      const vz = v.sidewalkZ ?? v.z;
      const yaw = Math.floor(hash2D(vx, vz) * 4) * (Math.PI * 0.5);
      rot.setFromAxisAngle(yAxis, yaw);
      tmpPos.set(vx, 3.35, vz);
      m.compose(tmpPos, rot, unit);
      awningInst.setMatrixAt(i, m);

      const hex = VENUE_TYPE_COLOR[v.type] || 0x3b82f6;
      tmpCol.setHex(hex);
      awningInst.setColorAt(i, tmpCol);
    }
    awningInst.instanceMatrix.needsUpdate = true;
    if (awningInst.instanceColor) awningInst.instanceColor.needsUpdate = true;
    awningInst.computeBoundingSphere();
    awningInst.frustumCulled = true;
    venuesGroup.add(awningInst);

    // Generic colored totem poles/signs only for venues without a dedicated 3D text signboard
    if (totemVenues.length > 0) {
      const postMat = new THREE.MeshStandardMaterial({ color: 0x2d3748, roughness: 0.5, metalness: 0.5 });
      const signMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.12 });
      totemSignMat = signMat;
      const postInst = new THREE.InstancedMesh(totemPostGeo, postMat, totemVenues.length);
      const signInst = new THREE.InstancedMesh(totemSignGeo, signMat, totemVenues.length);
      for (let i = 0; i < totemVenues.length; i++) {
        const v = totemVenues[i];
        const vx = v.sidewalkX ?? v.x;
        const vz = v.sidewalkZ ?? v.z;
        const yaw = Math.floor(hash2D(vx, vz) * 4) * (Math.PI * 0.5);
        rot.setFromAxisAngle(yAxis, yaw);
        tmpPos.set(vx, 0.30, vz);
        m.compose(tmpPos, rot, unit);
        postInst.setMatrixAt(i, m);
        signInst.setMatrixAt(i, m);
        tmpCol.setHex(VENUE_TYPE_COLOR[v.type] || 0x3b82f6);
        signInst.setColorAt(i, tmpCol);
      }
      postInst.instanceMatrix.needsUpdate = true;
      signInst.instanceMatrix.needsUpdate = true;
      if (signInst.instanceColor) signInst.instanceColor.needsUpdate = true;
      postInst.computeBoundingSphere();
      postInst.frustumCulled = true;
      signInst.computeBoundingSphere();
      signInst.frustumCulled = true;
      venuesGroup.add(postInst, signInst);
    }
  }

  // Bold double-sided 3D CanvasTexture facade signboards (5.2m x 1.25m above y=4.5m, never mirrored!)
  if (signboardVenues.length > 0) {
    const boardW = 5.2;
    const boardH = 1.25;
    const boardCenterY = 5.25;
    const frameGeo = new THREE.BoxGeometry(boardW + 0.16, boardH + 0.16, 0.18);
    const faceGeo = new THREE.PlaneGeometry(boardW, boardH);
    const sPostGeo = new THREE.CylinderGeometry(0.11, 0.14, 4.35, 6);
    sPostGeo.translate(0, 2.175, 0);
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x162033, roughness: 0.45, metalness: 0.65 });
    const frameInst = new THREE.InstancedMesh(frameGeo, frameMat, signboardVenues.length);
    const sPostInst = new THREE.InstancedMesh(sPostGeo, frameMat, signboardVenues.length);

    const fm = new THREE.Matrix4();
    const fRot = new THREE.Quaternion();
    const yAxis = new THREE.Vector3(0, 1, 0);
    const unit = new THREE.Vector3(1, 1, 1);
    const fPos = new THREE.Vector3();

    for (let i = 0; i < signboardVenues.length; i++) {
      const v = signboardVenues[i];
      const vx = v.sidewalkX ?? v.x;
      const vz = v.sidewalkZ ?? v.z;
      const dx = vx - v.x;
      const dz = vz - v.z;
      const yaw = (dx * dx + dz * dz > 1.0)
        ? Math.atan2(dx, dz)
        : Math.floor(hash2D(vx, vz) * 4) * (Math.PI * 0.5);

      fRot.setFromAxisAngle(yAxis, yaw);
      fPos.set(vx, boardCenterY, vz);
      fm.compose(fPos, fRot, unit);
      frameInst.setMatrixAt(i, fm);
      fPos.set(vx, 0.30, vz);
      fm.compose(fPos, fRot, unit);
      sPostInst.setMatrixAt(i, fm);

      const accentHex = v.color || '#3b82f6';
      const badgeTxt = (v.badge || String(v.type || 'SHOP')).toUpperCase();
      const titleTxt = String(v.name || badgeTxt).toUpperCase();

      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 128;
      const ctx = c.getContext('2d');

      // Deep slate signboard panel with crisp category accent bar & trim border
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, 512, 128);
      ctx.fillStyle = accentHex;
      ctx.fillRect(0, 0, 26, 128);
      ctx.fillRect(0, 114, 512, 14);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, 508, 124);

      // Category tag pill
      ctx.fillStyle = accentHex;
      ctx.font = 'bold 20px system-ui, "Segoe UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeTxt, 44, 34);

      // Auto-sized crisp white bold venue title
      let fontSize = 44;
      ctx.font = `900 ${fontSize}px system-ui, "Segoe UI", sans-serif`;
      while (fontSize > 22 && ctx.measureText(titleTxt).width > 448) {
        fontSize -= 2;
        ctx.font = `900 ${fontSize}px system-ui, "Segoe UI", sans-serif`;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillText(titleTxt, 44, 78);

      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = anisotropy;
      signboardTextures.push(tex);

      const faceMat = new THREE.MeshStandardMaterial({
        map: tex,
        emissive: 0xffffff,
        emissiveMap: tex,
        emissiveIntensity: initialPreset.signboardEmissive ?? 0.16,
        roughness: 0.36,
        metalness: 0.08,
      });
      signboardMats.push(faceMat);

      const holder = new THREE.Group();
      holder.position.set(vx, boardCenterY, vz);
      holder.rotation.y = yaw;
      const front = new THREE.Mesh(faceGeo, faceMat);
      front.position.z = 0.10;
      const back = new THREE.Mesh(faceGeo, faceMat);
      back.position.z = -0.10;
      back.rotation.y = Math.PI;
      holder.add(front, back);
      venuesGroup.add(holder);
    }
    frameInst.instanceMatrix.needsUpdate = true;
    sPostInst.instanceMatrix.needsUpdate = true;
    frameInst.computeBoundingSphere();
    frameInst.frustumCulled = true;
    sPostInst.computeBoundingSphere();
    sPostInst.frustumCulled = true;
    venuesGroup.add(frameInst, sPostInst);
  }

  // Create pooled DOM badges (max 10 cleanest nearest non-overlapping venues at once!)
  const MAX_VENUE_BADGES = 10;
  const venueBadges = [];
  for (let i = 0; i < MAX_VENUE_BADGES; i++) {
    const el = document.createElement('div');
    el.className = 'venue-pill';
    el.style.display = 'none';
    el.style.left = '0px';
    el.style.top = '0px';
    el.style.willChange = 'transform';
    const tag = document.createElement('span');
    tag.className = 'v-tag';
    const nm = document.createElement('span');
    nm.className = 'v-name';
    el.append(tag, nm);
    venueLabelContainer.appendChild(el);
    venueBadges.push({
      el,
      tag,
      nm,
      x: -1,
      y: -1,
      op: '',
      disp: 'none',
      txt: '',
      tagTxt: '',
      col: '',
      border: '',
      shadow: '',
    });
  }
  const _venueProj = new THREE.Vector3();
  const _nearVenues = [];
  const _nearPool = [];
  const _placedRects = [];
  const _rectPool = [];
  const _lastCamPos = new THREE.Vector3(Infinity, Infinity, Infinity);
  const _lastCamQuat = new THREE.Quaternion();
  let _lastVenueUpdateAt = 0;
  let _lastVenueEnabled = false;
  let _lastVenueBoost = false;
  let _lastVenueCat = null;
  let _lastVenueW = 0;
  let _lastVenueH = 0;

  function hideAllVenueBadges() {
    for (let i = 0; i < MAX_VENUE_BADGES; i++) {
      const b = venueBadges[i];
      if (b.disp !== 'none') {
        b.disp = 'none';
        b.el.style.display = 'none';
      }
    }
  }

  function updateVenueLabels(camera, width, height, enabled = true, boostMode = false, highlightCategory = null) {
    if (!enabled || !camera || !placedVenues.length) {
      if (_lastVenueEnabled || !enabled) hideAllVenueBadges();
      _lastVenueEnabled = false;
      return;
    }

    const now = performance.now();
    const stateChanged =
      !_lastVenueEnabled ||
      boostMode !== _lastVenueBoost ||
      highlightCategory !== _lastVenueCat ||
      width !== _lastVenueW ||
      height !== _lastVenueH;
    const camMovedSq = _lastCamPos.distanceToSquared(camera.position);
    const camDot = Math.abs(_lastCamQuat.dot(camera.quaternion));
    if (!stateChanged && now - _lastVenueUpdateAt < 100 && camMovedSq < 100 && camDot > 0.98) {
      return;
    }
    _lastVenueUpdateAt = now;
    _lastVenueEnabled = true;
    _lastVenueBoost = boostMode;
    _lastVenueCat = highlightCategory;
    _lastVenueW = width;
    _lastVenueH = height;
    _lastCamPos.copy(camera.position);
    _lastCamQuat.copy(camera.quaternion);

    const cx = camera.position.x;
    const cz = camera.position.z;
    const maxRange = boostMode ? 280 : 210;
    const maxD2 = maxRange * maxRange;
    _nearVenues.length = 0;
    for (let i = 0; i < placedVenues.length; i++) {
      const v = placedVenues[i];
      const vx = v.sidewalkX ?? v.x;
      const vz = v.sidewalkZ ?? v.z;
      const dx = vx - cx;
      const dz = vz - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 <= maxD2) {
        const idx = _nearVenues.length;
        let rec = _nearPool[idx];
        if (!rec) {
          rec = { v: null, vx: 0, vz: 0, d2: 0, score: 0 };
          _nearPool[idx] = rec;
        }
        rec.v = v;
        rec.vx = vx;
        rec.vz = vz;
        rec.d2 = d2;
        rec.score = d2 - (v.source === 'curated' ? 1800 : 0) - (highlightCategory && v.type === highlightCategory ? 9000 : 0);
        _nearVenues.push(rec);
      }
    }
    _nearVenues.sort((a, b) => a.score - b.score);

    _placedRects.length = 0;
    const padX = 6;
    const padY = 4;
    const pillH = 24;
    const fadeStart = boostMode ? 120 : 85;
    const fadeSpan = Math.max(1, maxRange - fadeStart);
    let shown = 0;

    for (let i = 0; i < _nearVenues.length && shown < MAX_VENUE_BADGES; i++) {
      const { v, vx, vz, d2 } = _nearVenues[i];
      _venueProj.set(vx, 6.2, vz).project(camera);
      if (_venueProj.z < -1 || _venueProj.z > 1) continue;
      const sx = (_venueProj.x * 0.5 + 0.5) * width;
      const sy = (-_venueProj.y * 0.5 + 0.5) * height;

      const labelText = v.name || '';
      const pillW = Math.min(220, 62 + labelText.length * 6.5);
      const x0 = sx - pillW * 0.5 - padX;
      const x1 = sx + pillW * 0.5 + padX;
      const y0 = sy - pillH - padY;
      const y1 = sy + padY;

      // Viewport safe margins
      if (sx < 54 || sx > width - 54 || sy < 44 || sy > height - 72) continue;
      if (x0 < 10 || x1 > width - 10 || y0 < 10 || y1 > height - 60) continue;

      // HUD exclusion zones (point + AABB checks so pills never clip under cards)
      if ((sx < 340 && sy < 210) || (x0 < 340 && y0 < 210)) continue;                         // Top-left card
      if ((sx > width - 480 && sy < 115) || (x1 > width - 480 && y0 < 115)) continue;         // Top-right nav chips
      if ((sx > width - 315 && sy < 445) || (x1 > width - 315 && y0 < 445)) continue;         // Top-right buttons + DQN card
      if ((sx < 220 && sy > height - 220) || (x0 < 220 && y1 > height - 220)) continue;       // Bottom-left minimap
      if ((sx > width - 255 && sy > height - 155) || (x1 > width - 255 && y1 > height - 155)) continue; // Bottom-right speed card

      // Screen-space AABB collision culling against already placed badges
      let overlaps = false;
      for (let j = 0; j < _placedRects.length; j++) {
        const r = _placedRects[j];
        if (!(x1 < r.x0 || x0 > r.x1 || y1 < r.y0 || y0 > r.y1)) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;
      const rIdx = _placedRects.length;
      let rect = _rectPool[rIdx];
      if (!rect) {
        rect = { x0: 0, x1: 0, y0: 0, y1: 0 };
        _rectPool[rIdx] = rect;
      }
      rect.x0 = x0;
      rect.x1 = x1;
      rect.y0 = y0;
      rect.y1 = y1;
      _placedRects.push(rect);

      const b = venueBadges[shown++];
      const isMatch = Boolean(highlightCategory && v.type === highlightCategory);
      const col = v.color || '#3b82f6';
      const tagTxt = v.badge || String(v.type || 'SHOP').toUpperCase();
      const tagBg = boostMode ? '#0284c7' : col;
      const borderCol = boostMode || isMatch ? '#40d9ff' : col;
      const shadowVal = boostMode || isMatch
        ? '0 0 14px rgba(64, 217, 255, 0.48)'
        : '0 4px 14px rgba(0, 0, 0, 0.26)';
      const rx = Math.round(sx);
      const ry = Math.round(sy);
      const dist = Math.sqrt(d2);
      const opVal = dist < fadeStart
        ? (boostMode || isMatch ? '0.99' : '0.96')
        : String(Math.max(0.45, 1 - (dist - fadeStart) / fadeSpan).toFixed(2));

      if (b.tagTxt !== tagTxt) {
        b.tagTxt = tagTxt;
        b.tag.textContent = tagTxt;
      }
      if (b.col !== tagBg) {
        b.col = tagBg;
        b.tag.style.background = tagBg;
      }
      if (b.txt !== labelText) {
        b.txt = labelText;
        b.nm.textContent = labelText;
      }
      if (b.border !== borderCol) {
        b.border = borderCol;
        b.el.style.borderColor = borderCol;
      }
      if (b.shadow !== shadowVal) {
        b.shadow = shadowVal;
        b.el.style.boxShadow = shadowVal;
      }
      if (b.x !== rx || b.y !== ry) {
        b.x = rx;
        b.y = ry;
        b.el.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -100%)`;
      }
      if (b.op !== opVal) {
        b.op = opVal;
        b.el.style.opacity = opVal;
      }
      if (b.disp !== 'flex') {
        b.disp = 'flex';
        b.el.style.display = 'flex';
      }
    }
    for (let i = shown; i < MAX_VENUE_BADGES; i++) {
      const b = venueBadges[i];
      if (b.disp !== 'none') {
        b.disp = 'none';
        b.el.style.display = 'none';
      }
    }
  }

  // Track halo mesh/material cleanly in setTimeOfDay
  const lampHaloMesh = propGroups.lampHalos?.[0] || null;
  const lampHaloMat = lampHaloMesh?.material || null;

  // --- Time-of-Day Controller ---
  let currentTimeOfDay = 'day';

  function setTimeOfDay(mode = 'day') {
    const key = TIME_PRESETS[mode] ? mode : 'day';
    const preset = TIME_PRESETS[key];
    const look = preset.base || key;
    currentTimeOfDay = key;

    // Sky uniforms
    skyMaterial.uniforms.uZenith.value.setHex(preset.zenith);
    skyMaterial.uniforms.uMid.value.setHex(preset.mid);
    skyMaterial.uniforms.uHorizon.value.setHex(preset.horizon);
    skyMaterial.uniforms.uSunGlow.value.setHex(preset.sunGlow);
    skyMaterial.uniforms.uGround.value.setHex(preset.ground);
    skyMaterial.uniforms.uCloudTint.value.setHex(preset.cloudTint);
    skyMaterial.uniforms.uSunDir.value.copy(preset.sunDir);
    skyMaterial.uniforms.uStars.value = preset.stars;
    skyMaterial.uniforms.uCityGlow.value = preset.cityGlow;

    // Cached instant PMREM bake
    if (!envCache.has(key)) {
      envCache.set(key, bakeSkyEnvironment(pmremGenerator, preset));
    }
    scene.environment = envCache.get(key).texture;

    // Fog & backdrop
    fog.color.setHex(preset.fogColor);
    fog.density = preset.fogDensity;
    if (scene.background?.isColor) {
      scene.background.setHex(preset.fogColor);
    } else {
      scene.background = new THREE.Color(preset.fogColor);
    }

    // Lights
    sun.color.setHex(preset.sunColor);
    sun.intensity = preset.sunIntensity;
    sun.position.set(
      sun.target.position.x + preset.sunDir.x * 420,
      preset.sunDir.y * 420,
      sun.target.position.z + preset.sunDir.z * 420,
    );
    hemi.color.setHex(preset.hemiSky);
    hemi.groundColor.setHex(preset.hemiGround);
    hemi.intensity = preset.hemiIntensity;
    fill.color.setHex(preset.fillColor);
    fill.intensity = preset.fillIntensity;

    // Water shader uniforms
    if (water.material?.uniforms) {
      water.material.uniforms.sunDirection.value.copy(preset.sunDir);
      water.material.uniforms.sunColor.value.setHex(preset.waterSun);
      water.material.uniforms.waterColor.value.setHex(preset.waterColor);
      water.material.uniforms.distortionScale.value = preset.waterDistortion;
    }

    // Skyscraper windows, wet roads, landmark neon & streetlights
    for (const mat of allWallMats) {
      mat.emissiveIntensity = preset.wallEmissive;
      mat.emissive.setHex(preset.wallEmissiveColor ?? 0xffffff);
    }
    for (const entry of landmarkNeonMats) {
      entry.mat.emissiveIntensity = preset.landmarkNeon * entry.factor;
    }
    for (const entry of landmarkWindowMats) {
      entry.mat.emissiveIntensity = preset.landmarkWindow * entry.factor;
    }
    const signEmit = preset.signboardEmissive ?? (key === 'night' ? 0.78 : key === 'dusk' ? 0.52 : 0.16);
    for (const mat of signboardMats) {
      mat.emissiveIntensity = signEmit;
    }
    roadMaterial.color.setHex(preset.roadColor || 0x626875);
    roadMaterial.roughness = preset.roadRoughness;
    roadMaterial.metalness = preset.roadMetalness;
    landMaterial.color.setHex(preset.landColor || 0x8a919e);
    parkMaterial.color.setHex(preset.parkColor || 0x6d9c6b);
    roofMaterial.color.setHex(preset.roofColor || 0x32394a);
    bulbMat.emissiveIntensity = preset.lampBulb;
    if (crosswalkMat) {
      crosswalkMat.color.setHex(look === 'night' ? 0x9aa2b0 : look === 'dusk' ? 0xc8ced8 : 0xf4f7fb);
    }
    if (umbrellaCanopyMat) {
      umbrellaCanopyMat.color.setHex(look === 'night' ? 0x8c93a2 : look === 'dusk' ? 0xd0d4dc : 0xffffff);
    }
    if (venueAwningMat) {
      venueAwningMat.color.setHex(look === 'night' ? 0x8c93a2 : look === 'dusk' ? 0xd0d4dc : 0xffffff);
    }
    if (totemSignMat) {
      totemSignMat.color.setHex(look === 'night' ? 0xa4abbc : look === 'dusk' ? 0xd8dce4 : 0xffffff);
    }
    if (lampHaloMesh && lampHaloMat) {
      lampHaloMesh.visible = key !== 'day';
      lampHaloMat.opacity = preset.lampHalo ?? (key === 'night' ? 0.11 : key === 'dusk' ? 0.065 : 0.0);
    }

    lastSnapX = Infinity;
    lastSnapZ = Infinity;

    if (renderer) {
      renderer.toneMappingExposure = preset.exposure;
    }

    return key;
  }

  // --- Per-frame World Update (water flow, sky follow, shadow follow, chunk culling) ---
  let elapsed = 0;
  let cullTimer = 0;
  let lastSnapX = Infinity;
  let lastSnapZ = Infinity;
  const sunOffset = new THREE.Vector3();

  // Apply bright sunny Free-City daytime immediately!
  setTimeOfDay('day');

  // --- Spatial Hash Building Collider ---
  const resolveCircle = createColliderResolver(colliders);

  function update(dt = 0.016, focusX = 0, focusZ = 0) {
    elapsed += dt;
    lastFocusX = focusX;
    lastFocusZ = focusZ;

    if (water.material?.uniforms?.time) {
      water.material.uniforms.time.value += dt * 0.42;
    }
    skyMaterial.uniforms.uTime.value = elapsed;
    skyMesh.position.set(focusX, 0, focusZ);

    // Keep shadow frustum anchored near player (snapped to 4m grid to prevent shimmer)
    const snapX = Math.round(focusX / 4) * 4;
    const snapZ = Math.round(focusZ / 4) * 4;
    if (snapX !== lastSnapX || snapZ !== lastSnapZ) {
      lastSnapX = snapX;
      lastSnapZ = snapZ;
      sunOffset.copy(TIME_PRESETS[currentTimeOfDay].sunDir).multiplyScalar(420);
      sun.target.position.set(snapX, 0, snapZ);
      sun.position.set(snapX + sunOffset.x, sunOffset.y, snapZ + sunOffset.z);
    }

    // Throttle distance-culling checks to ~4 Hz
    cullTimer += dt;
    if (cullTimer >= 0.25) {
      cullTimer = 0;
      for (let i = 0; i < chunkRecords.length; i++) {
        const rec = chunkRecords[i];
        const dx = rec.x - focusX;
        const dz = rec.z - focusZ;
        rec.object.visible = dx * dx + dz * dz <= CULL_RADIUS_SQ;
      }
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;

    try {
      venueLabelContainer.remove();
    } catch {
      // ignore DOM errors
    }

    const disposedGeos = new Set();
    const disposedMats = new Set();
    const disposeObjectTree = (root) => {
      if (!root) return;
      root.traverse((obj) => {
        if (obj.geometry && !disposedGeos.has(obj.geometry)) {
          disposedGeos.add(obj.geometry);
          obj.geometry.dispose?.();
        }
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && !disposedMats.has(m)) {
            disposedMats.add(m);
            m.map?.dispose?.();
            m.emissiveMap?.dispose?.();
            m.roughnessMap?.dispose?.();
            m.normalMap?.dispose?.();
            m.dispose?.();
          }
        }
      });
      scene.remove(root);
    };

    disposeObjectTree(cityGroup);
    disposeObjectTree(landmarksGroup);
    disposeObjectTree(propsGroup);
    disposeObjectTree(venuesGroup);
    disposeObjectTree(landMesh);
    disposeObjectTree(underlay);

    if (water) {
      try {
        water.onBeforeRender = () => {};
        water.geometry?.dispose?.();
        if (typeof water.dispose === 'function') {
          water.dispose();
        } else {
          water.material?.uniforms?.mirrorSampler?.value?.dispose?.();
          water.material?.dispose?.();
        }
        scene.remove(water);
      } catch {
        // ignore water dispose errors
      }
    }

    skyMesh.geometry?.dispose?.();
    skyMaterial.dispose?.();
    scene.remove(skyMesh);

    scene.remove(sun);
    scene.remove(sun.target);
    scene.remove(hemi);
    scene.remove(fill);

    for (const tex of [
      asphaltColor, asphaltNormal,
      sidewalkColor, sidewalkNormal,
      grassColor, grassNormal,
      brickNormal,
      wallTex.map, wallTex.emissiveMap, wallTex.roughnessMap,
      waterNormals,
      umbrellaTex,
      ...signboardTextures,
    ]) {
      tex?.dispose?.();
    }

    for (const rt of envCache.values()) {
      rt?.dispose?.();
    }
    envCache.clear();
    pmremGenerator.dispose?.();
  }

  report(0.95, 'Manhattan online — igniting Times Square…');

  return {
    manifest,
    colliders,
    trafficLanes,
    props: propsData,
    landMesh,
    water,
    skyMesh,
    lights: { sun, hemi, fill },
    chunkRecords,
    landmarks,
    propGroups,
    venues: placedVenues,
    updateVenueLabels,
    get timeOfDay() {
      return currentTimeOfDay;
    },
    getTimeOfDay: () => currentTimeOfDay,
    setTimeOfDay,
    update,
    dispose,
    resolveCircle,
    getGroundY: () => 0.30,
  };
}
