// Three.js r188 Vehicle System:
// - GLB loader w/ Draco (from shared gltfLoader) + MeshoptDecoder support
// - Auto-orientation, Box3 scaling & grounding (y = 0, forward = +Z)
// - Universal wheel pivot extraction (steer + spin) + baked-steer straightening
// - Arcade drift driving physics (nitro, handbrake drift, suspension pitch/roll, collision slide)
// - Shared headlight/taillight/brake lights + NYPD flashing lightbars
// - Living Manhattan traffic (60 vehicles: ~45% NYC Yellow Taxis, 4 NYPD Cruisers, sedans, SUVs, vans, trucks)

import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { VEHICLE_CATALOG } from './config.js';

const TRAFFIC_TOTAL = 60;
const TRAFFIC_CELL_SIZE = 400;
const TRAFFIC_GRID_CELL = 20;
const TRAFFIC_MAX_DIST = 950;
const TRAFFIC_MAX_DIST_SQ = TRAFFIC_MAX_DIST * TRAFFIC_MAX_DIST;
const TRAFFIC_RECYCLE_MIN = 120;
const TRAFFIC_RECYCLE_MAX = 650;
const DEFAULT_ROAD_Y = 0.30;

const MODEL_FALLBACKS = {
  './assets/vehicles/kenney_sedan-sports.glb': [
    './assets/vehicles/kenney_sedan-sports.glb',
    './assets/vehicles/kenney_hatchback-sports.glb',
    './assets/vehicles/kenney_sedan.glb',
  ],
  './assets/vehicles/kenney_police.glb': [
    './assets/vehicles/kenney_police.glb',
  ],
  './assets/vehicles/kenney_sedan.glb': [
    './assets/vehicles/kenney_sedan.glb',
    './assets/vehicles/kenney_hatchback-sports.glb',
  ],
  './assets/vehicles/kenney_suv.glb': [
    './assets/vehicles/kenney_suv.glb',
    './assets/vehicles/kenney_delivery.glb',
  ],
};

// Explicit pre-rotation hints so every GLB lands Y-up with forward along +Z before Box3 normalization.
const MODEL_HINTS = {
  ferrari: { rotX: 0, rotY: Math.PI, autoOrient: true, targetLen: 4.55 },
  car_concept: { rotX: 0, rotY: 0, autoOrient: false, targetLen: 4.55 },
  mint_yellow_taxi_cab: { rotX: 0, rotY: 0, autoOrient: false, targetLen: 4.72 },
  mint_yellow_taxi_van: { rotX: 0, rotY: 0, autoOrient: false, targetLen: 4.85 },
  mint_police_suv: { rotX: 0, rotY: 0, autoOrient: false, targetLen: 4.95 },
  'pf_yellow-cab-8df4a0': { rotX: 0, rotY: 0, autoOrient: false, targetLen: 4.62 },
  'pf_police-cruiser-a2d25e': { rotX: 0, rotY: 0, autoOrient: false, targetLen: 4.81 },
  'pf_city-bus-49fd97': { rotX: 0, rotY: 0, autoOrient: false, targetLen: 10.5 },
  'pf_family-crossover-suv-42027f': { rotX: 0, rotY: 0, autoOrient: false, targetLen: 4.58 },
  'pf_compact-hatchback-386417': { rotX: 0, rotY: 0, autoOrient: false, targetLen: 4.00 },
  'pf_boxy-sedan-70s-7d55f7': { rotX: 0, rotY: 0, autoOrient: false, targetLen: 4.88 },
  'pf_delivery-van-84f155': { rotX: 0, rotY: 0, autoOrient: false, targetLen: 5.4 },
  kenney_taxi: { rotX: 0, rotY: 0, autoOrient: false, targetLen: 4.65 },
  kenney_sedan: { rotX: 0, rotY: 0, autoOrient: false, targetLen: 4.55 },
  kenney_suv: { rotX: 0, rotY: 0, autoOrient: false, targetLen: 4.85 },
  kenney_delivery: { rotX: 0, rotY: 0, autoOrient: false, targetLen: 5.55 },
  kenney_truck: { rotX: 0, rotY: 0, autoOrient: false, targetLen: 6.45 },
  'kenney_hatchback-sports': { rotX: 0, rotY: 0, autoOrient: false, targetLen: 4.45 },
  'kenney_sedan-sports': { rotX: 0, rotY: 0, autoOrient: false, targetLen: 4.50 },
  kenney_police: { rotX: 0, rotY: 0, autoOrient: true, targetLen: 4.75 },
};

// Bright, slightly desaturated multipliers so Kenney colormap textures vary naturally without turning muddy.
const TRAFFIC_TINTS = {
  sedan: [0xffffff, 0xd4dde8, 0xb6c2d2, 0xe8d9cb, 0x9aa6b5, 0xc3d0dc, 0xd8b4b4],
  suv: [0xffffff, 0xc8d2dc, 0x8f9aaa, 0xd6d1c4, 0xb3c2ba, 0xa8b4c4],
  sports: [0xffffff, 0xf2c6d4, 0xc2e0f4, 0xffe2b8, 0xd2d8e4],
  delivery: [0xffffff, 0xe4e8ee, 0xd4dce6, 0xebe4d8],
  truck: [0xffffff, 0xdfe4ea, 0xd6dee6],
};

// Exact 60-vehicle NYC composition (~45% yellow taxis, 4 NYPD cruisers, rich street mix).
const TRAFFIC_SPECS = [
  { kind: 'taxi', count: 22, file: './assets/vehicles/pf_yellow-cab-8df4a0.glb', targetLen: 4.62, minSpeed: 10.5, maxSpeed: 16.5, fallbackColor: 0xf7b91e },
  { kind: 'taxivan', count: 5, file: './assets/vehicles/mint_yellow_taxi_van.glb', targetLen: 4.85, minSpeed: 9.8, maxSpeed: 14.5, fallbackColor: 0xf7b91e },
  { kind: 'police', count: 4, file: './assets/vehicles/pf_police-cruiser-a2d25e.glb', targetLen: 4.81, minSpeed: 12.0, maxSpeed: 19.0, fallbackColor: 0x1b2b4a },
  { kind: 'bus', count: 3, file: './assets/vehicles/pf_city-bus-49fd97.glb', targetLen: 10.5, minSpeed: 7.2, maxSpeed: 10.5, fallbackColor: 0xe6edf5 },
  { kind: 'sedan', count: 10, file: './assets/vehicles/pf_boxy-sedan-70s-7d55f7.glb', targetLen: 4.88, minSpeed: 10.5, maxSpeed: 16.0, fallbackColor: 0x8aa0b8 },
  { kind: 'suv', count: 8, file: './assets/vehicles/pf_family-crossover-suv-42027f.glb', targetLen: 4.58, minSpeed: 9.5, maxSpeed: 14.0, fallbackColor: 0x4f5d6b },
  { kind: 'delivery', count: 4, file: './assets/vehicles/pf_delivery-van-84f155.glb', targetLen: 5.4, minSpeed: 8.0, maxSpeed: 12.0, fallbackColor: 0xe6e8ec },
  { kind: 'sports', count: 4, file: './assets/vehicles/pf_compact-hatchback-386417.glb', targetLen: 4.0, minSpeed: 12.0, maxSpeed: 18.0, fallbackColor: 0xe65c7a },
];

function getBaseKey(url) {
  const name = url.split('/').pop() || url;
  return name.replace(/\.glb$/i, '');
}

function shortestAngleDiff(current, target) {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function createBeamTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(128, 128);
  const d = img.data;
  for (let y = 0; y < 128; y++) {
    const t = 1.0 - y / 127;
    const halfW = 0.14 + 0.34 * t;
    const lenFade = Math.pow(1.0 - t, 1.9) * Math.min(1.0, t * 6.0 + 0.25);
    for (let x = 0; x < 128; x++) {
      const u = Math.abs(x / 127 - 0.5);
      const side = Math.max(0, 1.0 - u / halfW);
      const a = side * side * (3 - 2 * side) * lenFade;
      const i = (y * 128 + x) * 4;
      d[i] = 255; d[i + 1] = 244; d[i + 2] = 212;
      d[i + 3] = Math.floor(Math.max(0, Math.min(255, a * 220)));
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function isWheelCandidateName(name) {
  if (!name) return false;
  const low = name.toLowerCase();
  // Skip steering wheels, spare rear tires (kenney_suv "wheel-back"), and inner subparts.
  if (
    low.includes('steering') ||
    low === 'wheel-back' ||
    low === 'wheel' ||
    low.includes('rim') ||
    low.includes('brake') ||
    low.includes('disc') ||
    low.includes('pad') ||
    low.includes('tire') ||
    low.includes('centre') ||
    low.includes('nuts') ||
    low.includes('caliper') ||
    low.includes('hub') ||
    low.includes('numberplate') ||
    low.startsWith('object_')
  ) {
    return false;
  }
  if (/^wheel_(fl|fr|rl|rr)$/.test(low)) return true;
  if (/^wheel(front|rear)(l|r)$/.test(low)) return true;
  if (/^wheel-(front|back|rear)-(left|right)$/.test(low)) return true;
  if (/wheelstamp_(fl|fr|rl|rr)$/.test(low)) return true;
  return false;
}

function isFrontWheelName(name) {
  const low = (name || '').toLowerCase();
  return low.includes('front') || low.includes('_fl') || low.includes('_fr');
}

function isRearWheelName(name) {
  const low = (name || '').toLowerCase();
  return low.includes('rear') || low.includes('back') || low.includes('_rl') || low.includes('_rr');
}

function collectWheelNodes(root) {
  const found = [];
  const visit = (node, ancestorMatched) => {
    const matched = !ancestorMatched && isWheelCandidateName(node.name);
    if (matched) {
      found.push(node);
    }
    if (node.children) {
      for (let i = 0; i < node.children.length; i++) {
        visit(node.children[i], ancestorMatched || matched);
      }
    }
  };
  visit(root, false);
  return found;
}

export class VehicleSystem {
  constructor(scene, gltfLoader, world) {
    this.scene = scene;
    this.gltfLoader = gltfLoader;
    this.world = world;

    this.group = new THREE.Group();
    this.group.name = 'vehicles-system';
    this.scene.add(this.group);

    this.rawCache = new Map();
    this.tintedMatCache = new Map();
    this.sharedAssets = null;

    this.playerCatalogIdx = 0;
    this.player = null;
    this.playerSpot = null;
    this.playerSpotTarget = null;

    this.traffic = [];
    this.trafficLanes = [];
    this.laneBuckets = new Map();

    this.nightMode = false;
    this._spawnToken = 0;
    this._trafficGrid = new Map();
    this._trafficGridBuckets = [];
    this._trafficGridBucketCount = 0;
    this._sampleOut = { x: 0, z: 0, yaw: 0, fx: 0, fz: 0 };
    this._inputOut = { throttle: 0, steer: 0, handbrake: false, nitro: false };
    this._parkedInput = { throttle: 0, steer: 0, handbrake: true, nitro: false };
    this._updateOut = { speedKmh: 0, nitro: 0, carName: '', heading: 0, pos: { x: 0, y: 0, z: 0 } };
    this._tmpBox = new THREE.Box3();
    this._tmpVecA = new THREE.Vector3();
    this._tmpVecB = new THREE.Vector3();
    this._tmpMat = new THREE.Matrix3();
    this._tmpQuat = new THREE.Quaternion();
  }

  _initSharedAssets() {
    if (this.sharedAssets) return this.sharedAssets;
    const beamTex = createBeamTexture();
    const sCanvas = document.createElement('canvas');
    sCanvas.width = 128; sCanvas.height = 128;
    const sCtx = sCanvas.getContext('2d');
    const sg = sCtx.createRadialGradient(64, 64, 14, 64, 64, 62);
    sg.addColorStop(0.0, 'rgba(0,0,0,0.68)');
    sg.addColorStop(0.55, 'rgba(0,0,0,0.36)');
    sg.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    sCtx.fillStyle = sg; sCtx.fillRect(0, 0, 128, 128);
    const genericShadowTex = new THREE.CanvasTexture(sCanvas);
    const carShadowGeo = new THREE.PlaneGeometry(1, 1);
    carShadowGeo.rotateX(-Math.PI / 2);
    const genericShadowMat = new THREE.MeshBasicMaterial({
      map: genericShadowTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    const headLensGeo = new THREE.BoxGeometry(0.28, 0.11, 0.08);
    const tailLensGeo = new THREE.BoxGeometry(0.32, 0.10, 0.07);
    const beamGeoPlayer = new THREE.PlaneGeometry(2.6, 15.0);
    beamGeoPlayer.rotateX(-Math.PI / 2);
    beamGeoPlayer.translate(0, 0, 7.5);
    const beamGeoTraffic = new THREE.PlaneGeometry(2.0, 8.2);
    beamGeoTraffic.rotateX(-Math.PI / 2);
    beamGeoTraffic.translate(0, 0, 4.1);

    const flameGeo = new THREE.ConeGeometry(0.11, 0.85, 8);
    flameGeo.rotateX(-Math.PI / 2);
    flameGeo.translate(0, 0, -0.42);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0x3ef0ff,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const headLensMatDay = new THREE.MeshBasicMaterial({ color: 0xf4f0dc });
    const headLensMatNight = new THREE.MeshBasicMaterial({ color: 0xfff8d6 });
    const tailLensMatIdle = new THREE.MeshBasicMaterial({ color: 0x8f1018 });
    const tailLensMatNight = new THREE.MeshBasicMaterial({ color: 0xd91a26 });
    const tailLensMatBrake = new THREE.MeshBasicMaterial({ color: 0xff2836 });

    const playerBeamMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      color: 0xfff2c8,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const trafficBeamMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      color: 0xffeec0,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    const lightbarBaseGeo = new THREE.BoxGeometry(1.18, 0.08, 0.28);
    const lightbarBaseMat = new THREE.MeshStandardMaterial({ color: 0x161a24, roughness: 0.4, metalness: 0.6 });
    const lightbarPodGeo = new THREE.BoxGeometry(0.46, 0.13, 0.24);
    const policeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf2f5f9, roughness: 0.32, metalness: 0.2 });
    const policeBumperMat = new THREE.MeshStandardMaterial({ color: 0x15181f, roughness: 0.55, metalness: 0.7 });
    const taxiSignMat = new THREE.MeshBasicMaterial({ color: 0xffe066 });
    const darkGlassMat = new THREE.MeshStandardMaterial({ color: 0x1b2738, roughness: 0.15, metalness: 0.8 });
    const tireFallbackMat = new THREE.MeshStandardMaterial({ color: 0x181a1e, roughness: 0.9, metalness: 0.05 });

    this.sharedAssets = {
      beamTex,
      headLensGeo,
      tailLensGeo,
      beamGeoPlayer,
      beamGeoTraffic,
      flameGeo,
      flameMat,
      headLensMatDay,
      headLensMatNight,
      tailLensMatIdle,
      tailLensMatNight,
      tailLensMatBrake,
      playerBeamMat,
      trafficBeamMat,
      lightbarBaseGeo,
      lightbarBaseMat,
      lightbarPodGeo,
      policeWhiteMat,
      policeBumperMat,
      taxiSignMat,
      carShadowGeo,
      genericShadowMat,
      darkGlassMat,
      tireFallbackMat,
    };
    return this.sharedAssets;
  }

  async _ensureMeshopt() {
    if (!this.gltfLoader) return;
    if (!this.gltfLoader.meshoptDecoder && MeshoptDecoder && MeshoptDecoder.supported !== false) {
      this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);
    }
    if (this.gltfLoader.meshoptDecoder?.ready) {
      try {
        await this.gltfLoader.meshoptDecoder.ready;
      } catch (err) {
        console.warn('[vehicles] MeshoptDecoder init warning:', err);
      }
    }
  }

  _loadGLB(url) {
    if (this.rawCache.has(url)) return this.rawCache.get(url);
    const promise = new Promise((resolve) => {
      if (!this.gltfLoader) {
        resolve(null);
        return;
      }
      try {
        this.gltfLoader.load(
          url,
          (gltf) => {
            if (gltf && gltf.scene) {
              resolve({ scene: gltf.scene, url });
            } else {
              resolve(null);
            }
          },
          undefined,
          (err) => {
            console.warn(`[vehicles] Failed to load ${url}:`, err?.message || err);
            resolve(null);
          }
        );
      } catch (err) {
        console.warn(`[vehicles] Exception loading ${url}:`, err?.message || err);
        resolve(null);
      }
    });
    this.rawCache.set(url, promise);
    return promise;
  }

  async _loadWithFallbacks(primaryUrl) {
    const candidates = MODEL_FALLBACKS[primaryUrl] || [primaryUrl];
    for (const url of candidates) {
      try {
        const res = await this._loadGLB(url);
        if (res && res.scene) return res;
      } catch (err) {
        console.warn(`[vehicles] Candidate failed ${url}:`, err?.message || err);
      }
    }
    return null;
  }

  async init(onProgress) {
    this._initSharedAssets();
    await this._ensureMeshopt();

    const uniqueUrls = new Set();
    for (const spec of VEHICLE_CATALOG) uniqueUrls.add(spec.file);
    for (const spec of TRAFFIC_SPECS) uniqueUrls.add(spec.file);
    uniqueUrls.add('./assets/vehicles/kenney_sedan.glb');
    uniqueUrls.add('./assets/vehicles/kenney_hatchback-sports.glb');

    const urlList = Array.from(uniqueUrls);
    let loadedCount = 0;
    const report = (label) => {
      if (typeof onProgress === 'function') {
        onProgress(Math.min(1, loadedCount / Math.max(1, urlList.length)), label);
      }
    };

    this._resolvedTemplates = new Map();
    report('Loading Manhattan fleet…');
    await Promise.all(
      urlList.map(async (url) => {
        const res = await this._loadWithFallbacks(url);
        if (res && res.scene) {
          this._resolvedTemplates.set(url, res);
        }
        loadedCount++;
        report(`Loaded vehicle ${loadedCount}/${urlList.length}`);
      })
    );

    this._indexTrafficLanes();
    this._initTrafficFleet();
    report('Traffic online');
  }

  _indexTrafficLanes() {
    this.trafficLanes = [];
    this.laneBuckets.clear();
    const rawLanes = Array.isArray(this.world?.trafficLanes) ? this.world.trafficLanes : [];

    for (let i = 0; i < rawLanes.length; i++) {
      const entry = rawLanes[i];
      const rawPts = Array.isArray(entry) ? entry : entry?.pts;
      if (!Array.isArray(rawPts) || rawPts.length < 2) continue;

      const pts = [];
      for (let j = 0; j < rawPts.length; j++) {
        const p = rawPts[j];
        const px = Array.isArray(p) ? p[0] : p?.x;
        const pz = Array.isArray(p) ? p[1] : p?.z;
        if (Number.isFinite(px) && Number.isFinite(pz)) {
          pts.push([px, pz]);
        }
      }
      if (pts.length < 2) continue;

      const cumLen = [0];
      let totalLen = 0;
      for (let j = 0; j < pts.length - 1; j++) {
        const segLen = Math.hypot(pts[j + 1][0] - pts[j][0], pts[j + 1][1] - pts[j][1]);
        totalLen += segLen;
        cumLen.push(totalLen);
      }
      if (totalLen < 16) continue;

      const mid = pts[Math.floor(pts.length / 2)];
      const lane = {
        pts,
        cumLen,
        totalLen,
        w: Number.isFinite(entry?.w) ? entry.w : 12.0,
        dir: typeof entry?.dir === 'string' ? entry.dir : 'TW',
        midX: mid[0],
        midZ: mid[1],
      };
      const laneIdx = this.trafficLanes.length;
      this.trafficLanes.push(lane);

      const cx = Math.floor(lane.midX / TRAFFIC_CELL_SIZE);
      const cz = Math.floor(lane.midZ / TRAFFIC_CELL_SIZE);
      const key = `${cx},${cz}`;
      let bucket = this.laneBuckets.get(key);
      if (!bucket) {
        bucket = [];
        this.laneBuckets.set(key, bucket);
      }
      bucket.push(laneIdx);
    }
  }

  async _getTemplate(primaryUrl) {
    if (!this._resolvedTemplates) this._resolvedTemplates = new Map();
    const res = await this._loadWithFallbacks(primaryUrl);
    if (res) this._resolvedTemplates.set(primaryUrl, res);
    return res;
  }

  _buildFallbackCarMesh(targetLen, bodyColor, isPolice = false, isTaxi = false, ownedGeos = null, ownedMats = null) {
    const a = this.sharedAssets;
    const grp = new THREE.Group();
    const trackGeo = (g) => { if (ownedGeos) ownedGeos.push(g); return g; };
    const trackMat = (m) => { if (ownedMats) ownedMats.push(m); return m; };
    const bodyW = Math.min(2.25, targetLen * 0.42);
    const bodyH = targetLen > 5.2 ? 1.5 : 0.68;
    const bodyMat = trackMat(new THREE.MeshStandardMaterial({
      color: bodyColor,
      roughness: 0.32,
      metalness: 0.35,
    }));

    const chassis = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bodyW, bodyH, targetLen)), bodyMat);
    chassis.position.set(0, 0.36 + bodyH * 0.5, 0);
    grp.add(chassis);

    const cabinLen = targetLen > 5.2 ? targetLen * 0.42 : targetLen * 0.52;
    const cabinH = targetLen > 5.2 ? 0.68 : 0.58;
    const cabinMat = isPolice ? a.policeWhiteMat : bodyMat;
    const cabin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bodyW * 0.86, cabinH, cabinLen)), cabinMat);
    cabin.position.set(0, 0.36 + bodyH + cabinH * 0.5 - 0.04, targetLen > 5.2 ? targetLen * 0.2 : -0.15);
    grp.add(cabin);

    const glass = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(bodyW * 0.88, cabinH * 0.72, cabinLen * 0.82)),
      a.darkGlassMat
    );
    glass.position.copy(cabin.position);
    grp.add(glass);

    if (isTaxi) {
      const sign = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.62, 0.2, 0.26)), a.taxiSignMat);
      sign.position.set(0, 0.36 + bodyH + cabinH + 0.07, -0.05);
      grp.add(sign);
    }

    const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.28, 12));
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelOffsets = [
      ['wheel-front-left', bodyW * 0.47, 0.36, targetLen * 0.31],
      ['wheel-front-right', -bodyW * 0.47, 0.36, targetLen * 0.31],
      ['wheel-back-left', bodyW * 0.47, 0.36, -targetLen * 0.31],
      ['wheel-back-right', -bodyW * 0.47, 0.36, -targetLen * 0.31],
    ];
    for (const [name, wx, wy, wz] of wheelOffsets) {
      const wMesh = new THREE.Mesh(wheelGeo, a.tireFallbackMat);
      wMesh.name = name;
      wMesh.position.set(wx, wy, wz);
      grp.add(wMesh);
    }
    return grp;
  }

  _getTintedMaterial(baseMat, cacheKey, tintHex, opts = {}) {
    const key = `${cacheKey}:${tintHex}:${opts.roughness ?? ''}:${opts.metalness ?? ''}`;
    if (this.tintedMatCache.has(key)) return this.tintedMatCache.get(key);
    const mat = baseMat.clone();
    mat.color.setHex(tintHex);
    if (opts.roughness !== undefined) mat.roughness = opts.roughness;
    if (opts.metalness !== undefined) mat.metalness = opts.metalness;
    this.tintedMatCache.set(key, mat);
    return mat;
  }

  _buildVehicleInstance(template, options = {}) {
    const {
      targetLen = 4.6,
      isPlayer = false,
      isPolice = false,
      isTaxi = false,
      fallbackColor = 0xd0d6de,
      tintHex = null,
      policeFallbackClone = false,
      sourceUrl = '',
    } = options;

    const a = this.sharedAssets;
    const ownedGeos = [];
    const ownedMats = [];
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';

    const bodyPivot = new THREE.Group();
    bodyPivot.rotation.order = 'YXZ';
    root.add(bodyPivot);

    const modelWrap = new THREE.Group();
    bodyPivot.add(modelWrap);

    let model;
    let effectiveKey = getBaseKey(sourceUrl || '');
    if (template && template.scene) {
      model = template.scene.clone(true);
      effectiveKey = getBaseKey(template.url || sourceUrl || '');
    } else {
      model = this._buildFallbackCarMesh(targetLen, fallbackColor, isPolice, isTaxi, ownedGeos, ownedMats);
      effectiveKey = 'fallback';
    }

    const hint = MODEL_HINTS[effectiveKey] || { rotX: 0, rotY: 0, autoOrient: true, targetLen };
    const finalTargetLen = targetLen || hint.targetLen || 4.6;

    if (hint.rotX) model.rotation.x = hint.rotX;
    if (hint.rotY) model.rotation.y = hint.rotY;
    modelWrap.add(model);
    modelWrap.updateMatrixWorld(true);

    // Collect wheel candidates BEFORE normalizing so we can auto-orient front to +Z.
    const rawWheels = collectWheelNodes(model);

    if (hint.autoOrient) {
      let fx = 0, fz = 0, fc = 0;
      let rx = 0, rz = 0, rc = 0;
      for (const wn of rawWheels) {
        this._tmpBox.setFromObject(wn);
        if (this._tmpBox.isEmpty()) continue;
        this._tmpBox.getCenter(this._tmpVecA);
        modelWrap.worldToLocal(this._tmpVecA);
        if (isFrontWheelName(wn.name)) {
          fx += this._tmpVecA.x;
          fz += this._tmpVecA.z;
          fc++;
        } else if (isRearWheelName(wn.name)) {
          rx += this._tmpVecA.x;
          rz += this._tmpVecA.z;
          rc++;
        }
      }
      if (fc > 0 && rc > 0) {
        const dx = fx / fc - rx / rc;
        const dz = fz / fc - rz / rc;
        if (Math.hypot(dx, dz) > 0.25) {
          const delta = -Math.atan2(dx, dz);
          const snapped = Math.round(delta / (Math.PI / 2)) * (Math.PI / 2);
          if (Math.abs(snapped) > 0.01) {
            modelWrap.rotation.y += snapped;
            modelWrap.updateMatrixWorld(true);
          }
        }
      } else {
        this._tmpBox.setFromObject(modelWrap);
        this._tmpBox.getSize(this._tmpVecA);
        if (this._tmpVecA.x > this._tmpVecA.z * 1.15) {
          modelWrap.rotation.y += Math.PI / 2;
          modelWrap.updateMatrixWorld(true);
        }
      }
    }

    // Scale uniformly to finalTargetLen along Z and ground cleanly at y = 0.
    this._tmpBox.setFromObject(modelWrap);
    const rawLen = Math.max(0.05, this._tmpBox.max.z - this._tmpBox.min.z);
    const scale = finalTargetLen / rawLen;
    modelWrap.scale.multiplyScalar(scale);
    modelWrap.updateMatrixWorld(true);

    this._tmpBox.setFromObject(modelWrap);
    const cx = (this._tmpBox.min.x + this._tmpBox.max.x) * 0.5;
    const cz = (this._tmpBox.min.z + this._tmpBox.max.z) * 0.5;
    modelWrap.position.set(-cx, -this._tmpBox.min.y, -cz);
    modelWrap.updateMatrixWorld(true);

    this._tmpBox.setFromObject(modelWrap);
    const width = Math.max(1.4, this._tmpBox.max.x - this._tmpBox.min.x);
    const height = Math.max(1.0, this._tmpBox.max.y - this._tmpBox.min.y);
    const length = Math.max(2.6, this._tmpBox.max.z - this._tmpBox.min.z);
    const dims = { width, height, length, halfW: width * 0.5, halfL: length * 0.5 };
    const { halfW, halfL } = dims;

    // Upgrade Ferrari paint, tint street traffic cleanly, track emissive light materials.
    const emissiveHeads = [];
    const emissiveTails = [];
    const isFerrari = effectiveKey === 'ferrari';
    const isConcept = effectiveKey === 'car_concept';
    const isRichModel = effectiveKey.startsWith('mint_') || effectiveKey.startsWith('pf_');
    const wheelSet = new Set();
    for (const wn of rawWheels) {
      wn.traverse((ch) => wheelSet.add(ch));
    }

    model.traverse((node) => {
      if (!node.isMesh) return;
      node.castShadow = isPlayer;
      node.receiveShadow = true;

      const mat = node.material;
      if (!mat || Array.isArray(mat)) return;
      const matName = (mat.name || '').toLowerCase();

      if (isFerrari) {
        if (matName.includes('body_color')) {
          const paint = new THREE.MeshPhysicalMaterial({
            color: 0xd91828,
            metalness: 0.65,
            roughness: 0.22,
            clearcoat: 1.0,
            clearcoatRoughness: 0.06,
          });
          ownedMats.push(paint);
          node.material = paint;
        } else if (matName.includes('taillight')) {
          const tMat = mat.clone();
          tMat.emissive = new THREE.Color(0xff1424);
          tMat.emissiveIntensity = 0.6;
          ownedMats.push(tMat);
          node.material = tMat;
          emissiveTails.push(tMat);
        } else if (matName.includes('projector')) {
          const hMat = mat.clone();
          hMat.emissive = new THREE.Color(0xfff5d0);
          hMat.emissiveIntensity = 0.3;
          ownedMats.push(hMat);
          node.material = hMat;
          emissiveHeads.push(hMat);
        }
      } else if (isConcept && isPlayer) {
        if (matName.includes('headlight')) {
          const hMat = mat.clone();
          hMat.emissive = new THREE.Color(0xfff8dc);
          hMat.emissiveIntensity = 0.7;
          ownedMats.push(hMat);
          node.material = hMat;
          emissiveHeads.push(hMat);
        } else if (matName.includes('brakelight')) {
          const tMat = mat.clone();
          tMat.emissive = new THREE.Color(0xff1828);
          tMat.emissiveIntensity = 0.8;
          ownedMats.push(tMat);
          node.material = tMat;
          emissiveTails.push(tMat);
        }
      } else if (effectiveKey.startsWith('kenney_') && effectiveKey !== 'kenney_police') {
        // Starter-Kit-Racing colormap.png has mismatched UVs for Car Kit -> assign crisp solid PBR paints!
        const isTire = wheelSet.has(node);
        if (isTire) {
          const m = new THREE.MeshStandardMaterial({ color: 0x1b1f28, roughness: 0.85, metalness: 0.12 });
          ownedMats.push(m);
          node.material = m;
        } else if (policeFallbackClone) {
          const m = new THREE.MeshStandardMaterial({ color: 0x1d355e, roughness: 0.34, metalness: 0.35 });
          ownedMats.push(m);
          node.material = m;
        } else if (isTaxi || effectiveKey === 'kenney_taxi') {
          const nm = (node.name || '').toLowerCase();
          if (nm.includes('glass') || nm.includes('window')) {
            const m = new THREE.MeshStandardMaterial({ color: 0x1d2d44, roughness: 0.15, metalness: 0.8 });
            ownedMats.push(m);
            node.material = m;
          } else {
            const m = new THREE.MeshStandardMaterial({ color: 0xf6be1f, roughness: 0.34, metalness: 0.22 });
            ownedMats.push(m);
            node.material = m;
          }
        } else {
          const col = (tintHex !== null && tintHex !== 0xffffff) ? tintHex : fallbackColor;
          const m = new THREE.MeshStandardMaterial({ color: col, roughness: 0.38, metalness: 0.28 });
          ownedMats.push(m);
          node.material = m;
        }
      } else if (policeFallbackClone && !wheelSet.has(node)) {
        node.material = this._getTintedMaterial(mat, `nypd_${effectiveKey}`, 0x263f6d, {
          roughness: 0.34,
          metalness: 0.28,
        });
      } else if (!isRichModel && tintHex !== null && tintHex !== 0xffffff && !wheelSet.has(node)) {
        node.material = this._getTintedMaterial(mat, effectiveKey, tintHex);
      }
    });

    // Build universal wheel pivots (steerPivot -> spinPivot -> straightenPivot -> wheelNode).
    const wheels = [];
    bodyPivot.updateMatrixWorld(true);
    const bodyInvWorld = bodyPivot.matrixWorld.clone().invert();

    for (const wn of rawWheels) {
      this._tmpBox.setFromObject(wn);
      if (this._tmpBox.isEmpty()) continue;

      const sizeW = this._tmpBox.max.x - this._tmpBox.min.x;
      const sizeH = this._tmpBox.max.y - this._tmpBox.min.y;
      const sizeL = this._tmpBox.max.z - this._tmpBox.min.z;
      if (sizeH < 0.14 || sizeH > 1.8 || Math.max(sizeW, sizeL) < 0.14) continue;

      this._tmpBox.getCenter(this._tmpVecA);
      bodyPivot.worldToLocal(this._tmpVecA);
      const radius = Math.max(0.22, sizeH * 0.5);
      const isFront = this._tmpVecA.z > 0.05;

      // Measure baked steering angle around Y (fixes car_concept.glb's baked 30° front steer!).
      wn.getWorldQuaternion(this._tmpQuat);
      this._tmpVecB.set(1, 0, 0).applyQuaternion(this._tmpQuat);
      this._tmpMat.setFromMatrix4(bodyInvWorld);
      this._tmpVecB.applyMatrix3(this._tmpMat).normalize();
      if (this._tmpVecB.x < 0) this._tmpVecB.negate();
      let axleYawFix = Math.atan2(this._tmpVecB.z, this._tmpVecB.x);
      if (!Number.isFinite(axleYawFix) || Math.abs(axleYawFix) < 0.06 || Math.abs(axleYawFix) > 1.1) {
        axleYawFix = 0;
      }

      const steerPivot = new THREE.Group();
      steerPivot.position.copy(this._tmpVecA);
      bodyPivot.add(steerPivot);

      const spinPivot = new THREE.Group();
      steerPivot.add(spinPivot);

      const straightenPivot = new THREE.Group();
      straightenPivot.rotation.y = axleYawFix;
      spinPivot.add(straightenPivot);

      straightenPivot.updateMatrixWorld(true);
      straightenPivot.attach(wn);

      wheels.push({ steerPivot, spinPivot, isFront, radius });
    }

    // Add dual headlight lenses, ground beam decal, taillight lenses, optional nitro flames.
    const lightY = Math.min(0.76, Math.max(0.42, height * 0.42));
    const headX = halfW * 0.62;
    const headLenses = [];
    if (!isFerrari && !isConcept && !isRichModel) {
      const headL = new THREE.Mesh(a.headLensGeo, a.headLensMatDay);
      headL.position.set(headX, lightY, halfL - 0.04);
      const headR = new THREE.Mesh(a.headLensGeo, a.headLensMatDay);
      headR.position.set(-headX, lightY, halfL - 0.04);
      bodyPivot.add(headL, headR);
      headLenses.push(headL, headR);
    }

    const tailLenses = [];
    if (!isRichModel && !isConcept) {
      const tailL = new THREE.Mesh(a.tailLensGeo, a.tailLensMatIdle);
      tailL.position.set(halfW * 0.58, lightY + 0.06, -halfL + 0.04);
      const tailR = new THREE.Mesh(a.tailLensGeo, a.tailLensMatIdle);
      tailR.position.set(-halfW * 0.58, lightY + 0.06, -halfL + 0.04);
      bodyPivot.add(tailL, tailR);
      tailLenses.push(tailL, tailR);
    }

    // Grounded contact shadow directly beneath EVERY vehicle!
    const shMesh = new THREE.Mesh(a.carShadowGeo, a.genericShadowMat);
    shMesh.scale.set(width * 1.38, 1, length * 1.28);
    shMesh.position.set(0, 0.035, 0);
    shMesh.renderOrder = 1;
    root.add(shMesh);

    const beamMesh = new THREE.Mesh(
      isPlayer ? a.beamGeoPlayer : a.beamGeoTraffic,
      isPlayer ? a.playerBeamMat : a.trafficBeamMat
    );
    beamMesh.position.set(0, 0.06, halfL - 0.08);
    beamMesh.renderOrder = 2;
    root.add(beamMesh);

    // Optional nitro exhaust flames on player car.
    let nitroGroup = null;
    if (isPlayer) {
      nitroGroup = new THREE.Group();
      const fL = new THREE.Mesh(a.flameGeo, a.flameMat);
      fL.position.set(halfW * 0.34, 0.32, -halfL - 0.02);
      const fR = new THREE.Mesh(a.flameGeo, a.flameMat);
      fR.position.set(-halfW * 0.34, 0.32, -halfL - 0.02);
      nitroGroup.add(fL, fR);
      nitroGroup.visible = false;
      bodyPivot.add(nitroGroup);
    }

    // Authentic NYC Yellow Cab details: tinted cabin glass + glowing TAXI roof sign!
    if (effectiveKey === 'kenney_taxi' && !isPolice) {
      const glassMat = a.darkGlassMat;
      const rearGeo = new THREE.BoxGeometry(width * 0.68, height * 0.24, 0.08);
      const frontGeo = new THREE.BoxGeometry(width * 0.70, height * 0.24, 0.08);
      const sideGeo = new THREE.BoxGeometry(width * 0.78, height * 0.20, length * 0.34);
      const signGeo = new THREE.BoxGeometry(0.56, 0.18, 0.24);
      const trimGeo = new THREE.BoxGeometry(width * 0.66, 0.16, 0.10);
      ownedGeos.push(rearGeo, frontGeo, sideGeo, signGeo, trimGeo);
      const rearGlass = new THREE.Mesh(rearGeo, glassMat);
      rearGlass.position.set(0, height * 0.68, -length * 0.22);
      const frontGlass = new THREE.Mesh(frontGeo, glassMat);
      frontGlass.position.set(0, height * 0.68, length * 0.18);
      const sideGlass = new THREE.Mesh(sideGeo, glassMat);
      sideGlass.position.set(0, height * 0.68, -0.02);
      const sign = new THREE.Mesh(signGeo, a.taxiSignMat);
      sign.position.set(0, height + 0.09, 0.04);
      const blackTrim = new THREE.Mesh(trimGeo, a.policeBumperMat);
      blackTrim.position.set(0, 0.38, halfL + 0.02);
      bodyPivot.add(rearGlass, frontGlass, sideGlass, sign, blackTrim);
    }

    // NYPD Cruiser white livery accents (for cloned Kenney fallback) + flashing red/blue lightbar (all police vehicles!).
    let policeBar = null;
    if (isPolice && !effectiveKey.startsWith('mint_')) {
      if (policeFallbackClone && !isRichModel) {
        const roofGeo = new THREE.BoxGeometry(width * 0.72, 0.08, length * 0.40);
        const doorGeo = new THREE.BoxGeometry(0.06, height * 0.24, length * 0.36);
        const bumperGeo = new THREE.BoxGeometry(width * 0.46, 0.28, 0.14);
        ownedGeos.push(roofGeo, doorGeo, bumperGeo);

        const roofCap = new THREE.Mesh(roofGeo, a.policeWhiteMat);
        roofCap.position.set(0, height - 0.04, -0.05);
        bodyPivot.add(roofCap);

        const doorL = new THREE.Mesh(doorGeo, a.policeWhiteMat);
        doorL.position.set(halfW - 0.02, height * 0.40, 0.02);
        const doorR = doorL.clone();
        doorR.position.x = -halfW + 0.02;
        bodyPivot.add(doorL, doorR);

        const bumper = new THREE.Mesh(bumperGeo, a.policeBumperMat);
        bumper.position.set(0, 0.42, halfL + 0.05);
        bodyPivot.add(bumper);
      }

      const barGroup = new THREE.Group();
      barGroup.position.set(0, height + 0.05, 0.05);
      const base = new THREE.Mesh(a.lightbarBaseGeo, a.lightbarBaseMat);
      const redMat = new THREE.MeshBasicMaterial({ color: 0xff1e2d });
      const blueMat = new THREE.MeshBasicMaterial({ color: 0x1e88ff });
      ownedMats.push(redMat, blueMat);
      const redPod = new THREE.Mesh(a.lightbarPodGeo, redMat);
      redPod.position.set(0.32, 0.05, 0);
      const bluePod = new THREE.Mesh(a.lightbarPodGeo, blueMat);
      bluePod.position.set(-0.32, 0.05, 0);
      barGroup.add(base, redPod, bluePod);
      bodyPivot.add(barGroup);
      policeBar = { redMat, blueMat };
    }

    return {
      mesh: root,
      bodyPivot,
      wheels,
      dims,
      headLenses,
      tailLenses,
      emissiveHeads,
      emissiveTails,
      beamMesh,
      nitroGroup,
      policeBar,
      ownedGeos,
      ownedMats,
    };
  }

  _disposeRig(rig) {
    if (!rig) return;
    if (rig.ownedGeos) {
      for (let i = 0; i < rig.ownedGeos.length; i++) {
        rig.ownedGeos[i]?.dispose?.();
      }
      rig.ownedGeos.length = 0;
    }
    if (rig.ownedMats) {
      for (let i = 0; i < rig.ownedMats.length; i++) {
        rig.ownedMats[i]?.dispose?.();
      }
      rig.ownedMats.length = 0;
    }
  }

  _groundY(x, z) {
    if (typeof this.world?.getGroundY === 'function') {
      const y = this.world.getGroundY(x, z);
      if (Number.isFinite(y)) return y;
    }
    return DEFAULT_ROAD_Y;
  }

  spawnPlayerCar(catalogIdx = 0, x = 0, z = 0, yaw = Math.PI, opts = {}) {
    const token = ++this._spawnToken;
    const count = VEHICLE_CATALOG.length;
    const idx = ((catalogIdx % count) + count) % count;
    const spec = VEHICLE_CATALOG[idx];
    this.playerCatalogIdx = idx;

    const prev = this.player;
    const prevNitro = prev ? prev.nitro : 100;
    const preserveVelocity = Boolean(opts && opts.preserveVelocity && prev);
    let initVx = preserveVelocity ? prev.vx : 0;
    let initVz = preserveVelocity ? prev.vz : 0;
    const prevSpdMag = Math.hypot(initVx, initVz);
    if (preserveVelocity && prevSpdMag > spec.maxSpeed && prevSpdMag > 0.001) {
      const scale = spec.maxSpeed / prevSpdMag;
      initVx *= scale;
      initVz *= scale;
    }
    let px = Number.isFinite(x) ? x : (prev?.x ?? 0);
    let pz = Number.isFinite(z) ? z : (prev?.z ?? 0);
    const pyaw = Number.isFinite(yaw) ? yaw : (prev?.yaw ?? Math.PI);
    const initSpeed = preserveVelocity ? (initVx * Math.sin(pyaw) + initVz * Math.cos(pyaw)) : 0;

    if (prev?.mesh) {
      if (this.playerSpot && this.playerSpot.parent === prev.mesh) prev.mesh.remove(this.playerSpot);
      if (this.playerSpotTarget && this.playerSpotTarget.parent === prev.mesh) prev.mesh.remove(this.playerSpotTarget);
      this.group.remove(prev.mesh);
      this._disposeRig(prev);
    }

    const template = this._resolvedTemplates?.get(spec.file) || null;
    const isPolice = spec.id === 'police';
    const isTaxi = spec.id === 'taxi';
    let useTemplate = template;
    let policeFallbackClone = false;

    if (isPolice && !useTemplate) {
      useTemplate =
        this._resolvedTemplates?.get('./assets/vehicles/kenney_sedan.glb') ||
        this._resolvedTemplates?.get('./assets/vehicles/kenney_taxi.glb') ||
        null;
      policeFallbackClone = Boolean(useTemplate);
    }

    const rig = this._buildVehicleInstance(useTemplate, {
      targetLen: spec.targetLen,
      isPlayer: true,
      isPolice,
      isTaxi,
      fallbackColor: spec.fallbackColor,
      policeFallbackClone,
      sourceUrl: spec.file,
    });

    // Resolve building overlap for the new vehicle's collision radius (important when swapping to the 10.5m bus or van).
    if (typeof this.world?.resolveCircle === 'function') {
      const colR = (spec.id === 'bus' || rig.dims.length > 7.0)
        ? 3.2
        : (spec.id === 'taxivan' ? 2.8 : 2.4);
      const res = this.world.resolveCircle(px, pz, colR);
      if (res && Number.isFinite(res.x) && Number.isFinite(res.z)) {
        px = res.x;
        pz = res.z;
      }
    }

    // Attach 1 subtle real SpotLight on the player car (activated at dusk/night).
    if (!this.playerSpot) {
      this.playerSpot = new THREE.SpotLight(0xfff1cc, 0, 62, Math.PI / 5.2, 0.65, 2);
      this.playerSpotTarget = new THREE.Object3D();
    }
    this.playerSpot.position.set(0, 0.85, rig.dims.halfL - 0.1);
    this.playerSpotTarget.position.set(0, 0.15, rig.dims.halfL + 16);
    rig.mesh.add(this.playerSpot);
    rig.mesh.add(this.playerSpotTarget);
    this.playerSpot.target = this.playerSpotTarget;

    const py = this._groundY(px, pz);
    rig.mesh.position.set(px, py, pz);
    rig.mesh.rotation.y = pyaw;
    this.group.add(rig.mesh);

    this.player = {
      ...rig,
      spec,
      x: px,
      y: py,
      z: pz,
      yaw: pyaw,
      vx: initVx,
      vz: initVz,
      speed: initSpeed,
      steerAngle: preserveVelocity ? (prev.steerAngle || 0) : 0,
      steerInput: preserveVelocity ? (prev.steerInput || 0) : 0,
      throttleInput: preserveVelocity ? (prev.throttleInput || 0) : 0,
      pitch: 0,
      roll: 0,
      nitro: prevNitro,
      isBoosting: false,
      isBraking: false,
      isDrifting: false,
    };

    // If catalog GLB hadn't finished loading before spawnPlayerCar was called, hot-swap once ready.
    if (!template && this.gltfLoader) {
      this._getTemplate(spec.file).then((loaded) => {
        if (token !== this._spawnToken) return;
        if (loaded && this.player && this.player.spec.id === spec.id && !useTemplate) {
          this.spawnPlayerCar(this.playerCatalogIdx, this.player.x, this.player.z, this.player.yaw, {
            preserveVelocity: true,
          });
        }
      });
    }

    this._applyNightStateToVehicle(this.player, this.nightMode, true);
    return this.getPlayerCar();
  }

  cyclePlayerCar() {
    const nextIdx = (this.playerCatalogIdx + 1) % VEHICLE_CATALOG.length;
    const x = this.player?.x ?? 0;
    const z = this.player?.z ?? 0;
    const yaw = this.player?.yaw ?? Math.PI;
    this.spawnPlayerCar(nextIdx, x, z, yaw, { preserveVelocity: true });
    return this.player.spec;
  }

  teleportPlayerCar(x, z, yaw) {
    if (!this.player) {
      this.spawnPlayerCar(this.playerCatalogIdx, x, z, yaw ?? Math.PI);
      return;
    }
    const p = this.player;
    p.x = x;
    p.z = z;
    p.y = this._groundY(x, z);
    if (Number.isFinite(yaw)) p.yaw = yaw;
    p.vx = 0;
    p.vz = 0;
    p.speed = 0;
    p.pitch = 0;
    p.roll = 0;
    p.steerAngle = 0;
    p.steerInput = 0;
    p.throttleInput = 0;
    p.isBoosting = false;
    p.isBraking = false;
    p.isDrifting = false;
    p.bodyPivot.rotation.set(0, 0, 0);
    p.mesh.position.set(p.x, p.y, p.z);
    p.mesh.rotation.y = p.yaw;
    if (p.nitroGroup) p.nitroGroup.visible = false;
  }

  getPlayerCar() {
    if (!this.player) return null;
    const p = this.player;
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      speed: p.speed,
      mesh: p.mesh,
      nitro: p.nitro,
      steerInput: p.steerInput || 0,
      dims: p.dims,
      spec: p.spec,
    };
  }

  setNightMode(isDark) {
    const dark = typeof isDark === 'string' ? isDark !== 'day' : Boolean(isDark);
    this.nightMode = dark;
    const a = this.sharedAssets;
    if (a) {
      a.playerBeamMat.opacity = dark ? 0.44 : 0.04;
      a.trafficBeamMat.opacity = dark ? 0.24 : 0.0;
    }
    if (this.playerSpot) {
      this.playerSpot.intensity = dark ? 110 : 0;
    }
    if (this.player) {
      this._applyNightStateToVehicle(this.player, dark, true);
    }
    for (let i = 0; i < this.traffic.length; i++) {
      this._applyNightStateToVehicle(this.traffic[i], dark, false);
    }
  }

  _applyNightStateToVehicle(v, isDark, isPlayer) {
    const a = this.sharedAssets;
    if (!a || !v) return;
    const hMat = isDark ? a.headLensMatNight : a.headLensMatDay;
    if (v.headLenses && v.headLenses.length > 0) {
      for (let i = 0; i < v.headLenses.length; i++) v.headLenses[i].material = hMat;
    }

    const tMat = isPlayer && v.isBraking ? a.tailLensMatBrake : (isDark ? a.tailLensMatNight : a.tailLensMatIdle);
    if (v.tailLenses && v.tailLenses.length > 0) {
      for (let i = 0; i < v.tailLenses.length; i++) v.tailLenses[i].material = tMat;
    }

    if (v.emissiveHeads) {
      for (let i = 0; i < v.emissiveHeads.length; i++) {
        v.emissiveHeads[i].emissiveIntensity = isDark ? 2.8 : 0.35;
      }
    }
    if (v.emissiveTails) {
      const braking = isPlayer && v.isBraking;
      for (let i = 0; i < v.emissiveTails.length; i++) {
        v.emissiveTails[i].emissiveIntensity = braking ? 4.2 : (isDark ? 1.8 : 0.55);
      }
    }
    if (v.beamMesh) {
      v.beamMesh.visible = isDark || isPlayer;
    }
  }

  _initTrafficFleet() {
    for (const old of this.traffic) {
      this.group.remove(old.mesh);
      this._disposeRig(old);
    }
    this.traffic = [];

    if (!this._resolvedTemplates) this._resolvedTemplates = new Map();
    const sedanFallback =
      this._resolvedTemplates.get('./assets/vehicles/kenney_sedan.glb') ||
      this._resolvedTemplates.get('./assets/vehicles/kenney_hatchback-sports.glb') ||
      this._resolvedTemplates.get('./assets/vehicles/kenney_taxi.glb') ||
      null;

    // Cache resolved template lookup directly from rawCache where already fulfilled.
    const specs = [];
    for (const groupSpec of TRAFFIC_SPECS) {
      for (let i = 0; i < groupSpec.count; i++) {
        specs.push(groupSpec);
      }
    }

    // Spawn 60 traffic vehicles (populate asynchronously only if a promise wasn't cached yet).
    const refX = this.player?.x ?? 0;
    const refZ = this.player?.z ?? 0;

    for (let i = 0; i < Math.min(TRAFFIC_TOTAL, specs.length); i++) {
      const sp = specs[i];
      const palette = TRAFFIC_TINTS[sp.kind];
      const tintHex = palette ? palette[i % palette.length] : null;
      const isPolice = sp.kind === 'police';
      const isTaxi = sp.kind === 'taxi';

      let template = this._resolvedTemplates.get(sp.file) || null;
      let policeFallbackClone = false;
      if (isPolice && !template && sedanFallback) {
        template = sedanFallback;
        policeFallbackClone = true;
      }

      const rig = this._buildVehicleInstance(template, {
        targetLen: sp.targetLen,
        isPlayer: false,
        isPolice,
        isTaxi,
        fallbackColor: sp.fallbackColor,
        tintHex,
        policeFallbackClone,
        sourceUrl: sp.file,
      });

      const cruiseSpeed = sp.minSpeed + Math.random() * (sp.maxSpeed - sp.minSpeed);
      const car = {
        ...rig,
        kind: sp.kind,
        lane: null,
        dir: 1,
        dist: 0,
        laneOffset: 2.4,
        cruiseSpeed,
        speed: cruiseSpeed,
        x: 0,
        y: DEFAULT_ROAD_Y,
        z: 0,
        yaw: 0,
        phase: Math.random() * 10,
        bumpOx: 0,
        bumpOz: 0,
        bumpVx: 0,
        bumpVz: 0,
        active: false,
      };

      this._assignNearbyLane(car, refX, refZ, 28, TRAFFIC_RECYCLE_MAX, true);
      this._applyNightStateToVehicle(car, this.nightMode, false);
      this.group.add(car.mesh);
      this.traffic.push(car);
    }
  }

  _pickLaneIndexNear(refX, refZ, minDist, maxDist) {
    if (this.trafficLanes.length === 0) return -1;
    const cellRadius = Math.ceil(maxDist / TRAFFIC_CELL_SIZE);
    const centerCx = Math.floor(refX / TRAFFIC_CELL_SIZE);
    const centerCz = Math.floor(refZ / TRAFFIC_CELL_SIZE);
    const minSq = minDist * minDist;
    const maxSq = maxDist * maxDist;

    const candidates = [];
    for (let dx = -cellRadius; dx <= cellRadius; dx++) {
      for (let dz = -cellRadius; dz <= cellRadius; dz++) {
        const bucket = this.laneBuckets.get(`${centerCx + dx},${centerCz + dz}`);
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const idx = bucket[k];
          const lane = this.trafficLanes[idx];
          const ddx = lane.midX - refX;
          const ddz = lane.midZ - refZ;
          const d2 = ddx * ddx + ddz * ddz;
          if (d2 >= minSq && d2 <= maxSq) {
            candidates.push(idx);
          }
        }
      }
    }

    if (candidates.length > 0) {
      return candidates[Math.floor(Math.random() * candidates.length)];
    }
    // Fallback if player wandered out onto river/pier edges.
    if (maxDist < 1400) {
      return this._pickLaneIndexNear(refX, refZ, 20, 1400);
    }
    return Math.floor(Math.random() * this.trafficLanes.length);
  }

  _sampleLane(lane, dist, dir, laneOffset) {
    const d = THREE.MathUtils.clamp(dist, 0, lane.totalLen);
    const pts = lane.pts;
    const cum = lane.cumLen;

    let seg = 0;
    for (let i = 0; i < cum.length - 1; i++) {
      seg = i;
      if (d <= cum[i + 1]) break;
    }

    const segStart = cum[seg];
    const segLen = Math.max(0.001, cum[seg + 1] - segStart);
    const t = THREE.MathUtils.clamp((d - segStart) / segLen, 0, 1);

    const x0 = pts[seg][0];
    const z0 = pts[seg][1];
    const x1 = pts[seg + 1][0];
    const z1 = pts[seg + 1][1];

    const tx = (x1 - x0) / segLen;
    const tz = (z1 - z0) / segLen;
    const fx = tx * dir;
    const fz = tz * dir;
    // Right-hand side of travel in Three.js (+X East, +Y Up, +Z South): cross(fwd, up) = (-fz, fx).
    const rx = -fz;
    const rz = fx;

    const out = this._sampleOut;
    out.x = x0 + (x1 - x0) * t + rx * laneOffset;
    out.z = z0 + (z1 - z0) * t + rz * laneOffset;
    out.yaw = Math.atan2(fx, fz);
    out.fx = fx;
    out.fz = fz;
    return out;
  }

  _assignNearbyLane(car, refX, refZ, minDist, maxDist, allowRandomProgress = false) {
    if (this.trafficLanes.length === 0) {
      car.active = false;
      car.mesh.visible = false;
      return;
    }

    let picked = -1;
    let pose = null;
    let lane = null;
    let dir = 1;
    let dist = 0;
    let laneOffset = 2.4;

    for (let attempt = 0; attempt < 8; attempt++) {
      const idx = this._pickLaneIndexNear(refX, refZ, minDist, maxDist);
      if (idx < 0) break;
      const cand = this.trafficLanes[idx];

      let d = 1;
      if (cand.dir === 'FT') d = 1;
      else if (cand.dir === 'TF') d = -1;
      else d = Math.random() < 0.5 ? 1 : -1;

      const oneWay = cand.dir === 'FT' || cand.dir === 'TF';
      const offset = oneWay
        ? (Math.random() - 0.5) * Math.min(3.4, cand.w * 0.34)
        : THREE.MathUtils.clamp(cand.w * 0.23, 1.85, 3.6);

      const startDist = allowRandomProgress
        ? Math.random() * Math.max(1, cand.totalLen - 10)
        : (d > 0 ? Math.min(6, cand.totalLen * 0.1) : Math.max(0, cand.totalLen - 6));

      const s = this._sampleLane(cand, startDist, d, offset);
      let crowded = false;
      const minClearSq = 9.5 * 9.5;
      for (let j = 0; j < this.traffic.length; j++) {
        const other = this.traffic[j];
        if (other === car || !other.active) continue;
        const odx = other.x - s.x;
        const odz = other.z - s.z;
        if (odx * odx + odz * odz < minClearSq) {
          crowded = true;
          break;
        }
      }
      if (!crowded) {
        picked = idx;
        lane = cand;
        dir = d;
        dist = startDist;
        laneOffset = offset;
        pose = { x: s.x, z: s.z, yaw: s.yaw };
        break;
      }
    }

    if (picked < 0 || !pose || !lane) {
      car.active = false;
      car.mesh.visible = false;
      return;
    }

    car.lane = lane;
    car.dir = dir;
    car.dist = dist;
    car.laneOffset = laneOffset;
    car.x = pose.x;
    car.z = pose.z;
    car.y = this._groundY(pose.x, pose.z);
    car.yaw = pose.yaw;
    car.speed = car.cruiseSpeed * (0.75 + Math.random() * 0.35);
    car.bumpOx = 0;
    car.bumpOz = 0;
    car.bumpVx = 0;
    car.bumpVz = 0;
    car.active = true;
    car.mesh.visible = true;
    car.mesh.position.set(car.x, car.y, car.z);
    car.mesh.rotation.y = car.yaw;
  }

  update(dt, elapsed = 0, input = {}, inCar = false, playerPos = null) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);

    if (!this.player) {
      const sx = playerPos?.x ?? 0;
      const sz = playerPos?.z ?? 0;
      this.spawnPlayerCar(this.playerCatalogIdx, sx, sz, Math.PI);
    }

    this._updatePlayerPhysics(safeDt, elapsed, input || {}, Boolean(inCar));

    const refX = playerPos?.x ?? this.player.x;
    const refZ = playerPos?.z ?? this.player.z;
    this._updateTraffic(safeDt, elapsed, refX, refZ);
    this._resolveTrafficPlayerCollisions(safeDt);

    const p = this.player;
    const out = this._updateOut;
    out.speedKmh = Math.round(Math.abs(p.speed) * 3.6);
    out.nitro = Math.round(p.nitro);
    out.carName = p.spec.name;
    out.heading = p.yaw;
    out.pos.x = p.x;
    out.pos.y = p.y;
    out.pos.z = p.z;
    return out;
  }

  _readInput(input) {
    let throttle = 0;
    if (Number.isFinite(input.throttle)) {
      throttle = THREE.MathUtils.clamp(input.throttle, -1, 1);
    } else {
      const fwd = Boolean(input.forward || input.w || input.KeyW || input.ArrowUp);
      const back = Boolean(input.back || input.backward || input.s || input.KeyS || input.ArrowDown);
      throttle = (fwd ? 1 : 0) - (back ? 1 : 0);
    }

    let steer = 0;
    if (Number.isFinite(input.steer)) {
      steer = THREE.MathUtils.clamp(input.steer, -1, 1);
    } else {
      const left = Boolean(input.left || input.a || input.KeyA || input.ArrowLeft);
      const right = Boolean(input.right || input.d || input.KeyD || input.ArrowRight);
      steer = (left ? 1 : 0) - (right ? 1 : 0);
    }

    const out = this._inputOut;
    out.throttle = throttle;
    out.steer = steer;
    out.handbrake = Boolean(input.handbrake || input.drift || input.brake || input.space || input.Space);
    out.nitro = Boolean(input.nitro || input.boost || input.shift || input.ShiftLeft || input.ShiftRight);
    return out;
  }

  _updatePlayerPhysics(dt, elapsed, rawInput, inCar) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    const p = this.player;
    const spec = p.spec;
    const a = this.sharedAssets;

    const { throttle, steer, handbrake, nitro } = inCar
      ? this._readInput(rawInput)
      : this._parkedInput;

    // Smooth steering & throttle inputs so keyboard driving feels fluid instead of binary snapping.
    const steerRate = Math.abs(steer) > Math.abs(p.steerInput || 0) ? 7.5 : 10.5;
    p.steerInput = THREE.MathUtils.lerp(p.steerInput || 0, steer, 1 - Math.exp(-steerRate * safeDt));
    if (Math.abs(steer) < 0.01 && Math.abs(p.steerInput) < 0.008) p.steerInput = 0;

    const thrRate = Math.abs(throttle) > Math.abs(p.throttleInput || 0) ? 8.5 : 11.0;
    p.throttleInput = THREE.MathUtils.lerp(p.throttleInput || 0, throttle, 1 - Math.exp(-thrRate * safeDt));
    if (Math.abs(throttle) < 0.01 && Math.abs(p.throttleInput) < 0.01) p.throttleInput = 0;

    let fx = Math.sin(p.yaw);
    let fz = Math.cos(p.yaw);
    let rx = -fz;
    let rz = fx;

    let fwdVel = p.vx * fx + p.vz * fz;
    let latVel = p.vx * rx + p.vz * rz;
    const prevFwdVel = fwdVel;

    const isBoosting = inCar && nitro && throttle > 0.05 && p.nitro > 2.0;
    if (isBoosting) {
      p.nitro = Math.max(0, p.nitro - 27 * safeDt);
    } else {
      const regen = p.isDrifting ? 18 : 9.5;
      p.nitro = Math.min(100, p.nitro + regen * safeDt);
    }
    p.isBoosting = isBoosting;

    const accelMul = isBoosting ? 1.60 : 1.0;
    const maxFwd = spec.maxSpeed * (isBoosting ? 1.35 : 1.0);
    const maxRev = spec.maxSpeed * 0.28;

    let isBraking = false;
    if (throttle > 0) {
      if (fwdVel < -0.6) {
        fwdVel += throttle * spec.accel * 2.6 * safeDt;
        isBraking = true;
      } else {
        fwdVel += p.throttleInput * spec.accel * accelMul * safeDt;
      }
    } else if (throttle < 0) {
      if (fwdVel > 0.6) {
        fwdVel += throttle * spec.accel * 2.5 * safeDt;
        isBraking = true;
      } else {
        fwdVel += p.throttleInput * spec.accel * 0.38 * safeDt;
        isBraking = true;
      }
    } else {
      const coastDrag = inCar ? 1.15 : 4.2;
      fwdVel *= Math.exp(-coastDrag * safeDt);
    }

    if (handbrake) {
      isBraking = isBraking || Math.abs(fwdVel) > 0.8;
      const hbDrag = inCar ? (Math.abs(fwdVel) > 12 ? 1.85 : 3.6) : 5.4;
      fwdVel *= Math.exp(-hbDrag * safeDt);
    }
    if (!inCar && Math.abs(fwdVel) < 0.12) {
      fwdVel = 0;
      latVel = 0;
    } else if (inCar && throttle === 0 && Math.abs(fwdVel) < 0.08) {
      fwdVel = 0;
    }

    fwdVel = THREE.MathUtils.clamp(fwdVel, -maxRev, maxFwd);

    // Smooth speed-sensitive Ackermann-style steering (uses smoothed steerInput for BOTH wheels & yaw).
    const absSpd = Math.abs(fwdVel);
    const maxVisualSteer = THREE.MathUtils.lerp(0.56, 0.24, THREE.MathUtils.clamp(absSpd / 48, 0, 1));
    p.steerAngle = p.steerInput * maxVisualSteer;

    const u = THREE.MathUtils.clamp((absSpd - 0.35) / 4.2, 0, 1);
    const speedFactor = u * u * (3 - 2 * u); // responsive smoothstep at city corner speeds!
    const highSpeedTaper = 1.0 / (1.0 + absSpd * 0.022);
    const driftTurnBoost = handbrake ? 1.45 : 1.0;
    const dirSign = fwdVel >= -0.15 ? 1 : -1;
    const yawRate = p.steerInput * 2.55 * speedFactor * highSpeedTaper * driftTurnBoost * dirSign;
    p.yaw += yawRate * safeDt;

    fx = Math.sin(p.yaw);
    fz = Math.cos(p.yaw);
    rx = -fz;
    rz = fx;

    const lateralGrip = handbrake ? spec.grip * 0.22 : (isBoosting ? spec.grip * 0.88 : spec.grip);
    latVel *= Math.exp(-lateralGrip * safeDt);

    p.vx = fx * fwdVel + rx * latVel;
    p.vz = fz * fwdVel + rz * latVel;
    p.isDrifting = inCar && ((handbrake && absSpd > 6.0) || Math.abs(latVel) > 4.2);
    p.isBraking = inCar && isBraking;

    let nextX = p.x + p.vx * safeDt;
    let nextZ = p.z + p.vz * safeDt;

    if (typeof this.world?.resolveCircle === 'function') {
      const colR = Math.min(2.6, Math.max(1.45, p.dims.halfL * 0.56));
      const res = this.world.resolveCircle(nextX, nextZ, colR);
      if (res && Number.isFinite(res.x) && Number.isFinite(res.z)) {
        const dx = res.x - nextX;
        const dz = res.z - nextZ;
        const moved = Math.hypot(dx, dz);
        if (moved > 0.001) {
          let nx = res.nx;
          let nz = res.nz;
          if (!Number.isFinite(nx) || !Number.isFinite(nz)) {
            nx = dx / moved;
            nz = dz / moved;
          }
          nextX = res.x;
          nextZ = res.z;
          const vn = p.vx * nx + p.vz * nz;
          if (vn < 0) {
            // Smooth wall-slide along Manhattan building facades (no jarring bounce/jitter)
            p.vx -= 1.06 * vn * nx;
            p.vz -= 1.06 * vn * nz;
            p.vx *= 0.94;
            p.vz *= 0.94;
            fwdVel = p.vx * fx + p.vz * fz;
          }
        }
      }
    }

    p.x = nextX;
    p.z = nextZ;
    p.y = this._groundY(p.x, p.z);
    p.speed = fwdVel;

    // Gentle suspension pitch (accel/brake) and roll (cornering).
    const accelInstant = (fwdVel - prevFwdVel) / safeDt;
    const targetPitch = THREE.MathUtils.clamp(-accelInstant * 0.0014, -0.032, 0.04);
    const targetRoll = THREE.MathUtils.clamp(
      p.steerInput * THREE.MathUtils.clamp(absSpd / 18, 0, 1) * (handbrake ? 0.072 : 0.046),
      -0.075,
      0.075
    );
    const damp = 1 - Math.exp(-9 * safeDt);
    p.pitch = THREE.MathUtils.lerp(p.pitch, targetPitch, damp);
    p.roll = THREE.MathUtils.lerp(p.roll, targetRoll, damp);

    p.mesh.position.set(p.x, p.y, p.z);
    p.mesh.rotation.y = p.yaw;
    p.bodyPivot.rotation.set(p.pitch, 0, p.roll);

    for (let i = 0; i < p.wheels.length; i++) {
      const w = p.wheels[i];
      w.spinPivot.rotation.x += (fwdVel / w.radius) * safeDt;
      if (w.isFront) {
        w.steerPivot.rotation.y = p.steerAngle;
      }
    }

    // Brake light & nitro flame feedback.
    if (p.tailLenses && p.tailLenses.length > 0) {
      const tMat = p.isBraking ? a.tailLensMatBrake : (this.nightMode ? a.tailLensMatNight : a.tailLensMatIdle);
      for (let i = 0; i < p.tailLenses.length; i++) p.tailLenses[i].material = tMat;
    }
    if (p.emissiveTails.length > 0) {
      const inten = p.isBraking ? 4.2 : (this.nightMode ? 1.8 : 0.55);
      for (let i = 0; i < p.emissiveTails.length; i++) p.emissiveTails[i].emissiveIntensity = inten;
    }
    if (p.nitroGroup) {
      p.nitroGroup.visible = isBoosting;
      if (isBoosting) {
        const flicker = 0.85 + Math.sin(elapsed * 55) * 0.25 + Math.random() * 0.2;
        p.nitroGroup.scale.set(1, 1, flicker);
      }
    }

    if (p.policeBar) {
      this._updatePoliceBar(p.policeBar, elapsed, 0);
    }
  }

  _updatePoliceBar(bar, elapsed, phase) {
    const t = (elapsed * 6.5 + phase) % 2.0;
    const redOn = (t > 0.0 && t < 0.22) || (t > 0.34 && t < 0.56);
    const blueOn = (t > 1.0 && t < 1.22) || (t > 1.34 && t < 1.56);
    bar.redMat.color.setHex(redOn ? 0xff2233 : 0x3b080d);
    bar.blueMat.color.setHex(blueOn ? 0x2299ff : 0x08203b);
  }

  _rebuildTrafficGrid() {
    this._trafficGrid.clear();
    this._trafficGridBucketCount = 0;
    for (let i = 0; i < this.traffic.length; i++) {
      const car = this.traffic[i];
      if (!car.active || !car.lane) continue;
      const cx = Math.floor(car.x / TRAFFIC_GRID_CELL);
      const cz = Math.floor(car.z / TRAFFIC_GRID_CELL);
      const key = (cx + 32768) * 65536 + (cz + 32768);
      let bucket = this._trafficGrid.get(key);
      if (!bucket) {
        bucket = this._trafficGridBuckets[this._trafficGridBucketCount++];
        if (!bucket) {
          bucket = [];
          this._trafficGridBuckets.push(bucket);
        } else {
          bucket.length = 0;
        }
        this._trafficGrid.set(key, bucket);
      }
      bucket.push(car);
    }
  }

  _updateTraffic(dt, elapsed, refX, refZ) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    const px = this.player?.x ?? refX;
    const pz = this.player?.z ?? refZ;
    const pHalfL = this.player?.dims?.halfL ?? 2.3;
    const pHalfW = this.player?.dims?.halfW ?? 0.95;

    // Rebuild 20m spatial hash grid once per frame (O(N) instead of O(N^2)).
    this._rebuildTrafficGrid();

    for (let i = 0; i < this.traffic.length; i++) {
      const car = this.traffic[i];
      if (!car.active || !car.lane) {
        if (this.trafficLanes.length > 0) {
          this._assignNearbyLane(car, refX, refZ, TRAFFIC_RECYCLE_MIN, TRAFFIC_RECYCLE_MAX, true);
        }
        continue;
      }

      const rdx = car.x - refX;
      const rdz = car.z - refZ;
      if (rdx * rdx + rdz * rdz > TRAFFIC_MAX_DIST_SQ) {
        this._assignNearbyLane(car, refX, refZ, TRAFFIC_RECYCLE_MIN, TRAFFIC_RECYCLE_MAX, false);
        continue;
      }

      // Look-ahead spacing brake using actual vehicle half-lengths so buses don't overlap taxis.
      let targetSpeed = car.cruiseSpeed;
      const fx = Math.sin(car.yaw);
      const fz = Math.cos(car.yaw);

      const pdx = px - car.x;
      const pdz = pz - car.z;
      const pfwd = pdx * fx + pdz * fz;
      const pStopDist = car.dims.halfL + pHalfL + 2.5;
      const pSlowDist = pStopDist + 5.5;
      if (pfwd > 0 && pfwd < pSlowDist) {
        const plat = Math.abs(-pdx * fz + pdz * fx);
        const pLatLim = Math.max(2.8, (car.dims.halfW + pHalfW) * 0.72);
        if (plat < pLatLim) {
          targetSpeed = Math.min(targetSpeed, pfwd < pStopDist ? 0 : car.cruiseSpeed * ((pfwd - pStopDist) / 5.5));
        }
      }

      const cx0 = Math.floor(car.x / TRAFFIC_GRID_CELL);
      const cz0 = Math.floor(car.z / TRAFFIC_GRID_CELL);
      for (let gx = -1; gx <= 1; gx++) {
        for (let gz = -1; gz <= 1; gz++) {
          const bucket = this._trafficGrid.get((cx0 + gx + 32768) * 65536 + (cz0 + gz + 32768));
          if (!bucket) continue;
          for (let k = 0; k < bucket.length; k++) {
            const other = bucket[k];
            if (other === car) continue;
            const odx = other.x - car.x;
            const odz = other.z - car.z;
            const stopDist = car.dims.halfL + other.dims.halfL + 2.5;
            const slowDist = stopDist + 5.5;
            if (odx * odx + odz * odz > slowDist * slowDist) continue;
            const fwd = odx * fx + odz * fz;
            if (fwd > 0 && fwd < slowDist) {
              const lat = Math.abs(-odx * fz + odz * fx);
              const latLim = Math.max(2.4, (car.dims.halfW + other.dims.halfW) * 0.65);
              if (lat < latLim) {
                const factor = THREE.MathUtils.clamp((fwd - stopDist) / 5.5, 0, 1);
                targetSpeed = Math.min(targetSpeed, other.speed * 0.9 + car.cruiseSpeed * factor * 0.15);
                if (fwd < stopDist) targetSpeed = 0;
              }
            }
          }
        }
      }

      car.speed = THREE.MathUtils.lerp(car.speed, targetSpeed, 1 - Math.exp(-4.5 * safeDt));
      car.dist += car.speed * car.dir * safeDt;

      if (car.dist > car.lane.totalLen || car.dist < 0) {
        this._assignNearbyLane(car, refX, refZ, TRAFFIC_RECYCLE_MIN, TRAFFIC_RECYCLE_MAX, false);
        continue;
      }

      const pose = this._sampleLane(car.lane, car.dist, car.dir, car.laneOffset);
      car.bumpVx *= Math.exp(-5.0 * safeDt);
      car.bumpVz *= Math.exp(-5.0 * safeDt);
      car.bumpOx = (car.bumpOx + car.bumpVx * safeDt) * Math.exp(-2.8 * safeDt);
      car.bumpOz = (car.bumpOz + car.bumpVz * safeDt) * Math.exp(-2.8 * safeDt);

      car.x = pose.x + car.bumpOx;
      car.z = pose.z + car.bumpOz;
      car.y = this._groundY(car.x, car.z);
      car.yaw += shortestAngleDiff(car.yaw, pose.yaw) * (1 - Math.exp(-8.5 * safeDt));

      car.mesh.position.set(car.x, car.y, car.z);
      car.mesh.rotation.y = car.yaw;

      for (let w = 0; w < car.wheels.length; w++) {
        car.wheels[w].spinPivot.rotation.x += (car.speed / car.wheels[w].radius) * safeDt;
      }
      if (car.policeBar) {
        this._updatePoliceBar(car.policeBar, elapsed, car.phase);
      }
    }
  }

  _resolveTrafficPlayerCollisions() {
    const p = this.player;
    if (!p) return;
    const pr = Math.min(2.6, Math.max(1.45, p.dims.halfL * 0.56));
    const hasResolve = typeof this.world?.resolveCircle === 'function';

    for (let i = 0; i < this.traffic.length; i++) {
      const car = this.traffic[i];
      if (!car.active) continue;
      const dx = p.x - car.x;
      const dz = p.z - car.z;
      const d2 = dx * dx + dz * dz;
      const cr = Math.min(2.6, Math.max(1.35, car.dims.halfL * 0.56));
      const minDist = pr + cr;
      if (d2 >= minDist * minDist || d2 < 0.0001) continue;

      const d = Math.sqrt(d2);
      const nx = dx / d;
      const nz = dz / d;
      const overlap = minDist - d;

      p.x += nx * overlap * 0.5;
      p.z += nz * overlap * 0.5;
      car.bumpOx -= nx * overlap * 0.5;
      car.bumpOz -= nz * overlap * 0.5;
      car.x -= nx * overlap * 0.5;
      car.z -= nz * overlap * 0.5;

      const cvx = Math.sin(car.yaw) * car.speed;
      const cvz = Math.cos(car.yaw) * car.speed;
      const relVn = (p.vx - cvx) * nx + (p.vz - cvz) * nz;
      if (relVn < 0) {
        p.vx -= nx * relVn * 0.72;
        p.vz -= nz * relVn * 0.72;
        car.bumpVx += nx * relVn * 0.55;
        car.bumpVz += nz * relVn * 0.55;
        car.speed *= 0.65;
        p.speed = p.vx * Math.sin(p.yaw) + p.vz * Math.cos(p.yaw);
      }

      // Re-resolve both vehicles against building colliders and re-ground so neither gets shoved inside walls.
      if (hasResolve) {
        const pRes = this.world.resolveCircle(p.x, p.z, pr);
        if (pRes && Number.isFinite(pRes.x) && Number.isFinite(pRes.z)) {
          const pdx = pRes.x - p.x;
          const pdz = pRes.z - p.z;
          const pMoved = Math.hypot(pdx, pdz);
          if (pMoved > 0.001) {
            p.x = pRes.x;
            p.z = pRes.z;
            const wnx = Number.isFinite(pRes.nx) ? pRes.nx : pdx / pMoved;
            const wnz = Number.isFinite(pRes.nz) ? pRes.nz : pdz / pMoved;
            const wvn = p.vx * wnx + p.vz * wnz;
            if (wvn < 0) {
              p.vx -= wvn * wnx;
              p.vz -= wvn * wnz;
              p.speed = p.vx * Math.sin(p.yaw) + p.vz * Math.cos(p.yaw);
            }
          }
        }
        const cRes = this.world.resolveCircle(car.x, car.z, cr);
        if (cRes && Number.isFinite(cRes.x) && Number.isFinite(cRes.z)) {
          car.bumpOx += cRes.x - car.x;
          car.bumpOz += cRes.z - car.z;
          car.x = cRes.x;
          car.z = cRes.z;
        }
      }

      p.y = this._groundY(p.x, p.z);
      car.y = this._groundY(car.x, car.z);
      p.mesh.position.set(p.x, p.y, p.z);
      car.mesh.position.set(car.x, car.y, car.z);
    }
  }
}
