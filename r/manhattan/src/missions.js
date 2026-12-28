// Wanted Chase & Free-City Mission System for Overdrive: Manhattan Edition
// Owns:
// - Fair escalating 0..3 star NYPD wanted level with 16s escape countdown
// - Destructible NYPD Interceptor pursuit SUVs (mint_police_suv.glb + crisp fallback)
// - 4 replayable Free-City missions with giant rotating golden/cyan 3D sky-rings
// Zero point lights used (emissive + additive meshes only for bloom & performance).

import * as THREE from 'three';
import { latLonToWorld } from './config.js';

const POLICE_MODEL_URL = './assets/vehicles/mint_police_suv.glb';
const POLICE_TARGET_LEN = 4.95;
const POLICE_MAX_HP = 160;
const POLICE_RAM_DAMAGE = 1;
const POLICE_RAM_COOLDOWN = 2.2;
const POLICE_RADIUS = 2.5;
const POLICE_BOUNTY_CASH = 200;
const POLICE_BOUNTY_XP = 50;

const TELEPORT_CLEAR_DIST = 180.0;

const ESCAPE_DURATION = 16.0;
const ESCAPE_CLEAR_DIST = 36.0;
const ESCAPE_BONUS_CASH = 150;
const ESCAPE_BONUS_XP = 40;

const CHECKPOINT_TRIGGER_RADIUS = 18.0;
const BANK_AUTOCRACK_RADIUS = 11.0;
const BANK_INTERACT_RADIUS = 22.0;
const RING_RADIUS = 6.5;

const STAR_THRESHOLDS = [20, 50, 80];
const _xzScratch = { x: 0, z: 0 };

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function normalizeAngle(a) {
  let angle = a;
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

function getHeatStars(heat) {
  if (heat >= STAR_THRESHOLDS[2]) return 3;
  if (heat >= STAR_THRESHOLDS[1]) return 2;
  if (heat >= STAR_THRESHOLDS[0]) return 1;
  return 0;
}

function extractXZ(pos) {
  if (!pos) return null;
  const x = Number(pos.x);
  const z = Number(pos.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  _xzScratch.x = x;
  _xzScratch.z = z;
  return _xzScratch;
}

function buildMissionDefs() {
  const bryantPark = latLonToWorld(40.7536, -73.9832);
  const heraldSq = latLonToWorld(40.7495, -73.9866);

  return [
    {
      id: 'drone_sweep',
      title: 'Antwan Drone Sweep',
      objective: 'Blast 3 Rogue Security Drones in Times Sq / Midtown',
      target: 3,
      timeLimit: null,
      reward: { cash: 400, xp: 75 },
      checkpoints: [
        { x: 0, z: -32, label: 'Times Sq · Drones' },
      ],
    },
    {
      id: 'street_race',
      title: 'Broadway Sky-Ring Race',
      objective: 'Hit 3 golden sky-rings: Times Sq -> Bryant Park -> Herald Sq',
      target: 3,
      timeLimit: 75,
      reward: { cash: 350, xp: 70 },
      checkpoints: [
        { x: 0, z: -18, label: '1/3 Times Sq' },
        { x: Math.round(bryantPark.x), z: Math.round(bryantPark.z), label: '2/3 Bryant Park' },
        { x: Math.round(heraldSq.x), z: Math.round(heraldSq.z), label: '3/3 Herald Sq / 34th' },
      ],
    },
    {
      id: 'bank_heist',
      title: 'Free City Bank Run',
      objective: 'Reach Free City Bank & crack vault [B]',
      target: 2,
      timeLimit: null,
      reward: { cash: 500, xp: 90 },
      checkpoints: [
        { x: 20, z: -72, label: 'Free City Bank' },
      ],
    },
    {
      id: 'coffee_express',
      title: 'Hot Espresso Delivery',
      objective: 'Grab espresso at Bluebird Coffee',
      target: 2,
      timeLimit: 60,
      reward: { cash: 240, xp: 55 },
      checkpoints: [
        { x: -46, z: -106, label: 'Bluebird Coffee' },
        { x: -113, z: 72, label: 'One Astor Offices' },
      ],
    },
  ];
}

function disposeObjectMaterials(root, ownedMats) {
  if (!root) return;
  root.traverse((node) => {
    if (!node.isMesh) return;
    if (node.material) {
      const list = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of list) {
        if (m && ownedMats?.has(m)) {
          m.dispose?.();
          ownedMats.delete(m);
        }
      }
    }
  });
}

export class MissionSystem {
  constructor(scene, world, gltfLoader, gameplay, audio) {
    this.scene = scene;
    this.world = world;
    this.gltfLoader = gltfLoader;
    this.gameplay = gameplay;
    this.audio = audio;

    this._groundY = Number(this.world?.getGroundY?.() ?? 0.30);
    this._disposed = false;
    this._elapsed = 0;
    this._lastPlayerPos = { x: 0, z: 0 };
    this._hasLastPlayerPos = false;
    this._lastCallbacks = {};

    // Wanted / Chase state
    this.wantedLevel = 0;
    this.heat = 0;
    this.escapeTimer = 0;

    // Active NYPD units
    this._unitSeq = 0;
    this.policeUnits = [];
    this._alivePoliceView = [];
    this._policeViewDirty = true;
    this._policeGroup = new THREE.Group();
    this._policeGroup.name = 'nypd_pursuit_units';
    this.scene?.add(this._policeGroup);

    // Police template loading (async with crisp fallback)
    this._policeTemplate = null;
    this._policeTemplateLoading = false;
    this._initSharedAssets();
    this._preloadPoliceModel();

    // Giant Golden Sky-Ring checkpoint marker
    this._ringGroup = new THREE.Group();
    this._ringGroup.name = 'mission_sky_ring';
    this._ringGroup.visible = false;
    this.scene?.add(this._ringGroup);
    this._buildSkyRing();

    // Mission definitions & runtime state
    this._missions = buildMissionDefs();
    this._savedProgress = new Map();
    this._completedCounts = {};
    for (const m of this._missions) {
      this._completedCounts[m.id] = 0;
    }

    this._missionIndex = 0;
    this._nextMissionTimer = 0;
    this._active = {
      id: null,
      title: '',
      objective: '',
      progress: 0,
      target: 0,
      timeLeft: null,
      reward: { cash: 0, xp: 0 },
      stage: 0,
      checkpoint: null,
      vaultCracked: false,
      completed: false,
    };

    // Auto-start Mission #0 ("Antwan Drone Sweep") silently for instant direction
    this.startMission(0, { silent: true });
  }

  // -------------------------------------------------------------------------
  // Shared Geometries & Materials (Zero Point Lights!)
  // -------------------------------------------------------------------------

  _initSharedAssets() {
    // Fallback NYPD SUV box geometries
    this._fbBodyGeo = new THREE.BoxGeometry(2.05, 0.78, 4.75);
    this._fbCabinGeo = new THREE.BoxGeometry(1.78, 0.68, 2.55);
    this._fbWindshieldGeo = new THREE.BoxGeometry(1.70, 0.46, 2.38);
    this._fbDoorStripeGeo = new THREE.BoxGeometry(2.10, 0.42, 1.85);
    this._fbBumperGeo = new THREE.BoxGeometry(1.88, 0.34, 0.28);
    this._fbWheelGeo = new THREE.CylinderGeometry(0.40, 0.40, 0.28, 12);
    this._fbWheelGeo.rotateZ(Math.PI / 2);

    // Lightbar geometries (shared across GLB & fallback)
    this._lbBaseGeo = new THREE.BoxGeometry(1.26, 0.08, 0.30);
    this._lbPodGeo = new THREE.BoxGeometry(0.50, 0.14, 0.24);
    this._lbBaseMat = new THREE.MeshStandardMaterial({
      color: 0x11151d,
      roughness: 0.4,
      metalness: 0.65,
    });

    // Shared wheel / glass / trim materials (never mutated for hitFlash)
    this._fbWheelMat = new THREE.MeshStandardMaterial({ color: 0x15181d, roughness: 0.9, metalness: 0.08 });
    this._fbGlassMat = new THREE.MeshStandardMaterial({ color: 0x162436, roughness: 0.14, metalness: 0.85 });
    this._fbWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.18 });
    this._fbBumperMat = new THREE.MeshStandardMaterial({ color: 0x14171e, roughness: 0.55, metalness: 0.72 });

    this._ownedSharedDisposables = [
      this._fbBodyGeo,
      this._fbCabinGeo,
      this._fbWindshieldGeo,
      this._fbDoorStripeGeo,
      this._fbBumperGeo,
      this._fbWheelGeo,
      this._lbBaseGeo,
      this._lbPodGeo,
      this._lbBaseMat,
      this._fbWheelMat,
      this._fbGlassMat,
      this._fbWhiteMat,
      this._fbBumperMat,
    ];
  }

  _buildSkyRing() {
    // Primary giant golden glowing upright torus
    this._ringOuterGeo = new THREE.TorusGeometry(RING_RADIUS, 0.42, 14, 48);
    this._ringOuterMat = new THREE.MeshBasicMaterial({
      color: 0xffd23f,
      transparent: true,
      opacity: 0.96,
      toneMapped: false,
    });
    this._ringOuter = new THREE.Mesh(this._ringOuterGeo, this._ringOuterMat);
    this._ringOuter.position.y = this._groundY + RING_RADIUS + 0.35;
    this._ringOuter.frustumCulled = false;

    // Secondary crisp additive golden halo torus
    this._ringHaloGeo = new THREE.TorusGeometry(RING_RADIUS, 0.78, 10, 48);
    this._ringHaloMat = new THREE.MeshBasicMaterial({
      color: 0xffb300,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this._ringHalo = new THREE.Mesh(this._ringHaloGeo, this._ringHaloMat);
    this._ringHalo.position.y = this._groundY + RING_RADIUS + 0.35;
    this._ringHalo.frustumCulled = false;

    // Counter-rotating cyan inner accent ring
    this._ringInnerGeo = new THREE.TorusGeometry(RING_RADIUS - 0.85, 0.14, 10, 48);
    this._ringInnerMat = new THREE.MeshBasicMaterial({
      color: 0x35f5ff,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this._ringInner = new THREE.Mesh(this._ringInnerGeo, this._ringInnerMat);
    this._ringInner.position.y = this._groundY + RING_RADIUS + 0.35;
    this._ringInner.frustumCulled = false;

    // Tall subtle ground marker ring + inner pulse ring
    this._groundRingGeo = new THREE.RingGeometry(RING_RADIUS - 1.15, RING_RADIUS + 0.45, 44);
    this._groundRingGeo.rotateX(-Math.PI / 2);
    this._groundRingMat = new THREE.MeshBasicMaterial({
      color: 0xffd23f,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this._groundRing = new THREE.Mesh(this._groundRingGeo, this._groundRingMat);
    this._groundRing.position.y = this._groundY + 0.12;

    this._groundInnerGeo = new THREE.RingGeometry(2.0, 2.7, 32);
    this._groundInnerGeo.rotateX(-Math.PI / 2);
    this._groundInnerMat = new THREE.MeshBasicMaterial({
      color: 0x35f5ff,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this._groundInner = new THREE.Mesh(this._groundInnerGeo, this._groundInnerMat);
    this._groundInner.position.y = this._groundY + 0.14;

    // Subtle vertical sky beacon column so player spots checkpoints across Manhattan
    this._beaconGeo = new THREE.CylinderGeometry(0.45, 1.8, 95, 12, 1, true);
    this._beaconGeo.translate(0, 47.5, 0);
    this._beaconMat = new THREE.MeshBasicMaterial({
      color: 0xffd23f,
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this._beaconCol = new THREE.Mesh(this._beaconGeo, this._beaconMat);
    this._beaconCol.position.y = this._groundY;
    this._beaconCol.frustumCulled = false;

    this._ringGroup.add(
      this._ringOuter,
      this._ringHalo,
      this._ringInner,
      this._groundRing,
      this._groundInner,
      this._beaconCol,
    );

    this._ownedSharedDisposables.push(
      this._ringOuterGeo,
      this._ringOuterMat,
      this._ringHaloGeo,
      this._ringHaloMat,
      this._ringInnerGeo,
      this._ringInnerMat,
      this._groundRingGeo,
      this._groundRingMat,
      this._groundInnerGeo,
      this._groundInnerMat,
      this._beaconGeo,
      this._beaconMat,
    );
  }

  _preloadPoliceModel() {
    if (this._policeTemplate || this._policeTemplateLoading || !this.gltfLoader?.load) return;
    this._policeTemplateLoading = true;

    try {
      this.gltfLoader.load(
        POLICE_MODEL_URL,
        (gltf) => {
          this._policeTemplateLoading = false;
          if (this._disposed || !gltf?.scene) return;

          const template = gltf.scene;
          template.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(template);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);

          const maxHoriz = Math.max(size.x, size.z, 0.01);
          const scale = POLICE_TARGET_LEN / maxHoriz;

          const wrapper = new THREE.Group();
          wrapper.name = 'nypd_suv_normalized';
          template.scale.setScalar(scale);
          template.position.set(
            -center.x * scale,
            -box.min.y * scale,
            -center.z * scale,
          );
          template.traverse((child) => {
            if (child.isMesh) {
              child.castShadow = true;
              child.receiveShadow = true;
            }
          });
          wrapper.add(template);
          const roofY = clamp(size.y * scale, 1.55, 2.35);

          this._policeTemplate = { root: wrapper, roofY };

          // Seamlessly upgrade any live fallback police units to the GLB model
          for (const unit of this.policeUnits) {
            if (unit.alive && !unit.usingGltf) {
              this._attachPoliceBodyVisual(unit);
            }
          }
        },
        undefined,
        () => {
          this._policeTemplateLoading = false;
        },
      );
    } catch {
      this._policeTemplateLoading = false;
    }
  }

  _safeResolve(x, z, radius = POLICE_RADIUS) {
    if (typeof this.world?.resolveCircle === 'function') {
      const res = this.world.resolveCircle(x, z, radius);
      if (res && Number.isFinite(res.x) && Number.isFinite(res.z)) {
        return { x: res.x, z: res.z, hit: Boolean(res.hit) };
      }
    }
    return { x, z, hit: false };
  }

  // -------------------------------------------------------------------------
  // Wanted Level & Heat API
  // -------------------------------------------------------------------------

  addHeat(amount, reason = '') {
    const gain = Number(amount) || 0;
    const prevStars = this.wantedLevel;
    this.heat = clamp(this.heat + gain, 0, 100);
    const nextStars = getHeatStars(this.heat);
    this.wantedLevel = nextStars;

    if (gain > 0 && this.wantedLevel > 0) {
      this.escapeTimer = ESCAPE_DURATION;
    }

    const increased = nextStars > prevStars;
    if (increased) {
      this.audio?.play?.('wanted');
    }

    if (this.wantedLevel > 0) {
      this._syncPoliceCount(this._lastPlayerPos);
    } else if (this.policeUnits.length > 0) {
      this._clearPoliceUnits();
    }

    return {
      wantedLevel: this.wantedLevel,
      heat: this.heat,
      escapeTimer: this.escapeTimer,
      increased,
      reason,
    };
  }

  clearWanted(awardBonus = false, callbacks = null) {
    const hadWanted = this.wantedLevel > 0 || this.heat > 0 || this.policeUnits.length > 0;
    this.wantedLevel = 0;
    this.heat = 0;
    this.escapeTimer = 0;
    this._clearPoliceUnits();

    const cb = callbacks || this._lastCallbacks || {};
    if (awardBonus && hadWanted) {
      this.gameplay?.addCash?.(ESCAPE_BONUS_CASH);
      const lvl = this.gameplay?.addXp?.(ESCAPE_BONUS_XP, 'wanted_escape');
      const suffix = lvl?.leveledUp ? ` · LEVEL ${lvl.level}!` : '';
      this.audio?.play?.(lvl?.leveledUp ? 'levelup' : 'coin');
      cb.onToast?.(`Wanted Cleared! +$${ESCAPE_BONUS_CASH} Escape Bonus · +${ESCAPE_BONUS_XP} XP${suffix}`);
    }

    return { wantedLevel: 0, heat: 0, escapeTimer: 0 };
  }

  onTeleport(distMoved, newPos = null, callbacks = null) {
    const safeDist = Number.isFinite(Number(distMoved)) ? Math.max(0, Number(distMoved)) : 0;
    const pt = extractXZ(newPos);
    if (pt) {
      this._lastPlayerPos.x = pt.x;
      this._lastPlayerPos.z = pt.z;
      this._hasLastPlayerPos = true;
    }

    const cb = callbacks || this._lastCallbacks || {};
    let cleared = false;
    let bankReset = false;

    if (safeDist >= TELEPORT_CLEAR_DIST) {
      if (this.wantedLevel > 0 || this.heat > 0 || this.policeUnits.length > 0) {
        this.clearWanted(false, cb);
        cleared = true;
      }

      if (this._active?.id === 'bank_heist' && this._active.vaultCracked && !this._active.completed) {
        this._savedProgress.delete('bank_heist');
        this._active.vaultCracked = false;
        this._active.stage = 0;
        this._active.progress = 0;
        this._active.objective = 'Return to Free City Bank & escape without fast-traveling';
        const def = this._missions[this._missionIndex];
        this._setRingCheckpoint(def?.checkpoints?.[0] || null);
        bankReset = true;
      }

      if (cleared) {
        cb.onToast?.('Lost NYPD pursuit via fast travel!');
      }
    }

    return { cleared, bankReset, distMoved: safeDist };
  }

  getWantedState() {
    return {
      wantedLevel: this.wantedLevel,
      heat: this.heat,
      escapeTimer: this.escapeTimer,
      policeCount: this.getPoliceUnits().length,
    };
  }

  // -------------------------------------------------------------------------
  // Destructible NYPD Interceptor Units
  // -------------------------------------------------------------------------

  _buildFallbackBody(ownedMats) {
    const group = new THREE.Group();
    const navyMat = new THREE.MeshStandardMaterial({
      color: 0x162847,
      roughness: 0.34,
      metalness: 0.45,
      emissive: 0x000000,
      emissiveIntensity: 0,
    });
    ownedMats.add(navyMat);

    const body = new THREE.Mesh(this._fbBodyGeo, navyMat);
    body.position.set(0, 0.78, 0);
    body.castShadow = true;
    body.receiveShadow = true;

    const cabin = new THREE.Mesh(this._fbCabinGeo, this._fbWhiteMat);
    cabin.position.set(0, 1.46, -0.22);
    cabin.castShadow = true;

    const windshield = new THREE.Mesh(this._fbWindshieldGeo, this._fbGlassMat);
    windshield.position.set(0, 1.48, -0.18);

    const doors = new THREE.Mesh(this._fbDoorStripeGeo, this._fbWhiteMat);
    doors.position.set(0, 0.79, -0.05);

    const bumper = new THREE.Mesh(this._fbBumperGeo, this._fbBumperMat);
    bumper.position.set(0, 0.56, 2.48);

    const wheelCoords = [
      [-1.02, 0.40, 1.50],
      [1.02, 0.40, 1.50],
      [-1.02, 0.40, -1.50],
      [1.02, 0.40, -1.50],
    ];
    for (const [wx, wy, wz] of wheelCoords) {
      const w = new THREE.Mesh(this._fbWheelGeo, this._fbWheelMat);
      w.position.set(wx, wy, wz);
      group.add(w);
    }

    group.add(body, cabin, windshield, doors, bumper);
    return {
      root: group,
      roofY: 1.84,
      flashMats: [{
        mat: navyMat,
        origEmissive: navyMat.emissive.clone(),
        origIntensity: navyMat.emissiveIntensity,
      }],
    };
  }

  _attachPoliceBodyVisual(unit) {
    // Clear existing body visual cleanly
    if (unit.bodyVisual) {
      unit.bodyGroup.remove(unit.bodyVisual);
      disposeObjectMaterials(unit.bodyVisual, unit.ownedMats);
      unit.bodyVisual = null;
    }
    unit.flashMats = [];

    if (this._policeTemplate) {
      const cloned = this._policeTemplate.root.clone(true);
      const flashMats = [];
      cloned.traverse((node) => {
        if (!node.isMesh || !node.material) return;
        if (Array.isArray(node.material)) {
          node.material = node.material.map((m) => {
            const c = m.clone();
            unit.ownedMats.add(c);
            if ('emissive' in c && c.emissive) {
              flashMats.push({
                mat: c,
                origEmissive: c.emissive.clone(),
                origIntensity: Number.isFinite(c.emissiveIntensity) ? c.emissiveIntensity : 0,
              });
            }
            return c;
          });
        } else {
          const c = node.material.clone();
          unit.ownedMats.add(c);
          if ('emissive' in c && c.emissive) {
            flashMats.push({
              mat: c,
              origEmissive: c.emissive.clone(),
              origIntensity: Number.isFinite(c.emissiveIntensity) ? c.emissiveIntensity : 0,
            });
          }
          node.material = c;
        }
      });
      unit.bodyVisual = cloned;
      unit.bodyGroup.add(cloned);
      unit.flashMats = flashMats;
      unit.usingGltf = true;
      unit.lightbarGroup.position.set(0, this._policeTemplate.roofY + 0.04, 0.12);
    } else {
      const fb = this._buildFallbackBody(unit.ownedMats);
      unit.bodyVisual = fb.root;
      unit.bodyGroup.add(fb.root);
      unit.flashMats = fb.flashMats;
      unit.usingGltf = false;
      unit.lightbarGroup.position.set(0, fb.roofY, 0.05);
    }
  }

  _findPoliceSpawnPos(playerPos, index, total) {
    const px = Number(playerPos?.x) || 0;
    const pz = Number(playerPos?.z) || 0;
    const baseAngle = ((index / Math.max(1, total)) * Math.PI * 2) + (this._elapsed * 0.37) + Math.PI * 0.5;

    for (let attempt = 0; attempt < 6; attempt++) {
      const ang = baseAngle + attempt * 0.72;
      const dist = 48 + attempt * 5 + index * 6;
      const rawX = px + Math.cos(ang) * dist;
      const rawZ = pz + Math.sin(ang) * dist;
      const res = this._safeResolve(rawX, rawZ, POLICE_RADIUS + 0.5);
      const tooClose = this.policeUnits.some(
        (u) => u.alive && Math.hypot(u.x - res.x, u.z - res.z) < 10.0,
      );
      if (!tooClose && Math.hypot(res.x - px, res.z - pz) >= 24.0) {
        return res;
      }
    }
    return this._safeResolve(px + Math.cos(baseAngle) * 56, pz + Math.sin(baseAngle) * 56, POLICE_RADIUS + 0.5);
  }

  _spawnPoliceUnit(playerPos, slotIndex, targetTotal) {
    this._unitSeq += 1;
    const spawn = this._findPoliceSpawnPos(playerPos, slotIndex, targetTotal);
    const px = Number(playerPos?.x) || 0;
    const pz = Number(playerPos?.z) || 0;
    const yaw = Math.atan2(px - spawn.x, pz - spawn.z);

    const root = new THREE.Group();
    root.name = `nypd_unit_${this._unitSeq}`;
    root.position.set(spawn.x, this._groundY, spawn.z);
    root.rotation.y = yaw;

    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    // Flashing red/blue lightbar pods (pure MeshBasicMaterial, zero point lights)
    const ownedMats = new Set();
    const lightbarGroup = new THREE.Group();
    const lbBase = new THREE.Mesh(this._lbBaseGeo, this._lbBaseMat);
    const redMat = new THREE.MeshBasicMaterial({ color: 0xff2233, toneMapped: false });
    const blueMat = new THREE.MeshBasicMaterial({ color: 0x2288ff, toneMapped: false });
    ownedMats.add(redMat);
    ownedMats.add(blueMat);

    const lightRed = new THREE.Mesh(this._lbPodGeo, redMat);
    lightRed.position.set(-0.34, 0.08, 0);
    const lightBlue = new THREE.Mesh(this._lbPodGeo, blueMat);
    lightBlue.position.set(0.34, 0.08, 0);
    lightbarGroup.add(lbBase, lightRed, lightBlue);
    root.add(lightbarGroup);

    const unit = {
      id: `police_${this._unitSeq}`,
      name: 'NYPD Interceptor',
      kind: 'police',
      hp: POLICE_MAX_HP,
      maxHp: POLICE_MAX_HP,
      alive: true,
      hitFlash: 0,
      attackCooldown: 0.6,
      spawnGrace: 1.2,
      x: spawn.x,
      y: this._groundY,
      z: spawn.z,
      yaw,
      vx: 0,
      vz: 0,
      speed: 0,
      radius: POLICE_RADIUS,
      phase: Math.random() * Math.PI * 2,
      stuckTimer: 0,
      strafeSign: slotIndex % 2 === 0 ? 1 : -1,
      wallNormalX: 0,
      wallNormalZ: 0,
      wallAvoidTimer: 0,
      mesh: root,
      position: root.position,
      bodyGroup,
      bodyVisual: null,
      lightbarGroup,
      lightRed,
      lightBlue,
      lightRedMat: redMat,
      lightBlueMat: blueMat,
      flashMats: [],
      ownedMats,
      usingGltf: false,
    };

    this._attachPoliceBodyVisual(unit);
    this._policeGroup?.add(root);
    this.policeUnits.push(unit);
    this._policeViewDirty = true;
    return unit;
  }

  _disposePoliceUnit(unit) {
    if (!unit) return;
    if (unit.mesh && this._policeGroup) {
      this._policeGroup.remove(unit.mesh);
    }
    disposeObjectMaterials(unit.mesh, unit.ownedMats);
    for (const m of unit.ownedMats) {
      m?.dispose?.();
    }
    unit.ownedMats.clear();
    unit.flashMats = [];
    unit.bodyVisual = null;
  }

  _clearPoliceUnits() {
    for (const unit of this.policeUnits) {
      unit.alive = false;
      this._disposePoliceUnit(unit);
    }
    this.policeUnits.length = 0;
    this._alivePoliceView.length = 0;
    this._policeViewDirty = false;
  }

  _syncPoliceCount(playerPos) {
    const desired = clamp(this.wantedLevel, 0, 3);
    let hasDead = false;
    for (let i = 0; i < this.policeUnits.length; i++) {
      if (!this.policeUnits[i].alive) {
        hasDead = true;
        break;
      }
    }
    if (!hasDead && this.policeUnits.length === desired) return;

    if (hasDead) {
      let write = 0;
      for (let i = 0; i < this.policeUnits.length; i++) {
        const u = this.policeUnits[i];
        if (u.alive) {
          this.policeUnits[write++] = u;
        } else {
          this._disposePoliceUnit(u);
        }
      }
      this.policeUnits.length = write;
      this._policeViewDirty = true;
    }

    while (this.policeUnits.length < desired) {
      this._spawnPoliceUnit(playerPos, this.policeUnits.length, desired);
    }
    while (this.policeUnits.length > desired) {
      const removed = this.policeUnits.pop();
      if (removed) {
        removed.alive = false;
        this._disposePoliceUnit(removed);
        this._policeViewDirty = true;
      }
    }
  }

  getPoliceUnits() {
    if (this._policeViewDirty) {
      this._alivePoliceView.length = 0;
      for (let i = 0; i < this.policeUnits.length; i++) {
        const u = this.policeUnits[i];
        if (u.alive) this._alivePoliceView.push(u);
      }
      this._policeViewDirty = false;
    }
    return this._alivePoliceView;
  }

  damagePoliceUnit(unit, amount, callbacks = null) {
    if (!unit || !unit.alive) return { destroyed: false, hp: 0 };
    const dmg = Math.max(0, Number(amount) || 0);
    if (dmg <= 0) return { destroyed: false, hp: unit.hp };

    unit.hp = Math.max(0, unit.hp - dmg);
    unit.hitFlash = 0.22;

    // Fair knockback impulse away from player
    const dx = unit.x - (this._lastPlayerPos?.x ?? 0);
    const dz = unit.z - (this._lastPlayerPos?.z ?? 0);
    const dist = Math.hypot(dx, dz) || 1;
    unit.vx += (dx / dist) * 9.5;
    unit.vz += (dz / dist) * 9.5;

    const cb = callbacks || this._lastCallbacks || {};

    if (unit.hp <= 0) {
      unit.alive = false;
      this.gameplay?.addCash?.(POLICE_BOUNTY_CASH);
      const lvl = this.gameplay?.addXp?.(POLICE_BOUNTY_XP, 'police_bounty');
      const lvlSuffix = lvl?.leveledUp ? ` · LEVEL ${lvl.level}!` : '';
      this.audio?.play?.('explosion');
      cb.onExplosion?.(unit);
      cb.onToast?.(`NYPD Interceptor Destroyed! +$${POLICE_BOUNTY_CASH} · +${POLICE_BOUNTY_XP} XP${lvlSuffix}`);

      this._disposePoliceUnit(unit);
      const idx = this.policeUnits.indexOf(unit);
      if (idx !== -1) this.policeUnits.splice(idx, 1);
      this._policeViewDirty = true;
      return { destroyed: true, hp: 0, bountyCash: POLICE_BOUNTY_CASH, bountyXp: POLICE_BOUNTY_XP };
    }

    return { destroyed: false, hp: unit.hp };
  }

  // -------------------------------------------------------------------------
  // 4 Replayable Free-City Missions
  // -------------------------------------------------------------------------

  _setRingCheckpoint(cp) {
    this._active.checkpoint = cp ? { x: Number(cp.x), z: Number(cp.z), label: String(cp.label || 'Objective') } : null;
    if (!this._ringGroup) return;

    if (this._active.checkpoint) {
      this._ringGroup.position.set(this._active.checkpoint.x, 0, this._active.checkpoint.z);
      this._ringGroup.visible = true;
    } else {
      this._ringGroup.visible = false;
    }
  }

  startMission(idOrIndex, opts = {}) {
    const safeOpts = opts && typeof opts === 'object' ? opts : {};
    const { silent = false, callbacks = null } = safeOpts;
    let idx = -1;
    if (typeof idOrIndex === 'number') {
      idx = ((Math.floor(idOrIndex) % this._missions.length) + this._missions.length) % this._missions.length;
    } else if (typeof idOrIndex === 'string') {
      idx = this._missions.findIndex((m) => m.id === idOrIndex);
    }
    if (idx < 0) idx = 0;

    this._missionIndex = idx;
    const def = this._missions[idx];

    // Snapshot incomplete active mission progress so cycling away & back doesn't wipe it
    if (this._active?.id && !this._active.completed) {
      if (this._active.id !== def.id || safeOpts.fresh !== true) {
        this._savedProgress.set(this._active.id, {
          progress: this._active.progress,
          stage: this._active.stage,
          objective: this._active.objective,
          timeLeft: this._active.timeLeft,
          vaultCracked: this._active.vaultCracked,
          checkpoint: this._active.checkpoint ? { ...this._active.checkpoint } : null,
        });
      }
    }

    if (safeOpts.fresh === true) {
      this._savedProgress.delete(def.id);
    }
    const saved = safeOpts.fresh !== true ? this._savedProgress.get(def.id) : null;

    if (saved) {
      this._active = {
        id: def.id,
        title: def.title,
        objective: saved.objective,
        progress: saved.progress,
        target: def.target,
        timeLeft: saved.timeLeft,
        reward: { cash: def.reward.cash, xp: def.reward.xp },
        stage: saved.stage,
        checkpoint: null,
        vaultCracked: Boolean(saved.vaultCracked),
        completed: false,
      };
      this._setRingCheckpoint(saved.checkpoint);
    } else {
      this._active = {
        id: def.id,
        title: def.title,
        objective: def.objective,
        progress: 0,
        target: def.target,
        timeLeft: def.timeLimit !== null ? Number(def.timeLimit) : null,
        reward: { cash: def.reward.cash, xp: def.reward.xp },
        stage: 0,
        checkpoint: null,
        vaultCracked: false,
        completed: false,
      };

      const firstCp = def.checkpoints?.[0] || null;
      this._setRingCheckpoint(firstCp);
    }

    const cb = callbacks || this._lastCallbacks || {};
    if (!safeOpts?.silent) {
      this.audio?.play?.('mission_start');
      if (saved && def.id === 'bank_heist' && saved.vaultCracked) {
        cb.onToast?.(`Resumed: ${def.title} — ${this._active.objective}`);
      } else {
        cb.onToast?.(`Mission: ${def.title} — ${this._active.objective}`);
      }
    }

    return this.getActiveMission();
  }

  startNextMission(callbacks = null, opts = {}) {
    const nextIdx = (this._missionIndex + 1) % this._missions.length;
    return this.startMission(nextIdx, { silent: Boolean(opts?.silent), callbacks });
  }

  _completeActiveMission(callbacks = null) {
    if (this._active.completed) return null;
    this._active.completed = true;
    this._active.progress = this._active.target;
    this._setRingCheckpoint(null);

    const def = this._missions[this._missionIndex];
    this._savedProgress.delete(def.id);
    const cash = def.reward.cash;
    const xp = def.reward.xp;
    this._completedCounts[def.id] = (this._completedCounts[def.id] || 0) + 1;

    this.gameplay?.addCash?.(cash);
    const lvl = this.gameplay?.addXp?.(xp, `mission_${def.id}`);
    const lvlSuffix = lvl?.leveledUp ? ` · LEVEL ${lvl.level}!` : '';

    this.audio?.play?.('levelup');
    const cb = callbacks || this._lastCallbacks || {};
    const summary = {
      id: def.id,
      title: def.title,
      cash,
      xp,
      leveledUp: Boolean(lvl?.leveledUp),
      level: lvl?.level ?? this.gameplay?.stats?.level ?? 1,
    };

    cb.onMissionComplete?.(summary);
    cb.onToast?.(`Mission Complete: ${def.title}! +$${cash} · +${xp} XP${lvlSuffix}`);

    // Queue next mission smoothly after short delay
    this._nextMissionTimer = 3.2;
    return summary;
  }

  notifyDroneDestroyed(callbacks = null) {
    if (this._active.id !== 'drone_sweep' || this._active.completed) return false;

    const cb = callbacks || this._lastCallbacks || {};
    this._active.progress = Math.min(this._active.target, this._active.progress + 1);
    const remaining = this._active.target - this._active.progress;

    if (remaining > 0) {
      this._active.objective = `Blast ${remaining} more Rogue Security Drone${remaining === 1 ? '' : 's'}`;
      cb.onCheckpoint?.({ id: 'drone_sweep', progress: this._active.progress, target: this._active.target });
      cb.onToast?.(`Rogue Drone Down! (${this._active.progress}/${this._active.target})`);
    } else {
      this._completeActiveMission(cb);
    }
    return true;
  }

  _crackBankVault(callbacks = null) {
    if (this._active.id !== 'bank_heist' || this._active.vaultCracked || this._active.completed) return false;
    this._active.vaultCracked = true;
    this._active.stage = 1;
    this._active.progress = 1;
    this._active.objective = 'Escape the ★★ NYPD chase!';
    this._setRingCheckpoint(null);

    // Trigger instant 2-star NYPD chase (at least 55 heat; keeps ★★ fair if heat is low)
    const neededHeat = this.heat < 55 ? (55 - this.heat) : 10;
    this.addHeat(neededHeat, 'bank_heist');

    const cb = callbacks || this._lastCallbacks || {};
    cb.onCheckpoint?.({ id: 'bank_heist', stage: 1, label: 'Vault Cracked!' });
    cb.onToast?.('Vault Cracked! ★★ NYPD Inbound — Escape the Heat!');
    return true;
  }

  tryInteract(playerPos = null, callbacks = null) {
    const pt = extractXZ(playerPos) || this._lastPlayerPos;
    if (!pt) return false;
    if (this._active.id === 'bank_heist' && !this._active.vaultCracked && !this._active.completed) {
      const cp = this._active.checkpoint;
      if (cp && Math.hypot(pt.x - cp.x, pt.z - cp.z) <= BANK_INTERACT_RADIUS) {
        return this._crackBankVault(callbacks);
      }
    }
    return false;
  }

  getActiveMission() {
    if (!this._active?.id) return null;
    return {
      id: this._active.id,
      title: this._active.title,
      objective: this._active.objective,
      progress: this._active.progress,
      target: this._active.target,
      timeLeft: this._active.timeLeft !== null ? Math.max(0, Math.ceil(this._active.timeLeft)) : null,
      reward: { cash: this._active.reward.cash, xp: this._active.reward.xp },
      checkpoint: this._active.checkpoint ? { ...this._active.checkpoint } : null,
    };
  }

  getAllMissions() {
    return this._missions.map((m) => ({
      id: m.id,
      title: m.title,
      objective: m.objective,
      target: m.target,
      timeLimit: m.timeLimit,
      reward: { cash: m.reward.cash, xp: m.reward.xp },
      completedCount: this._completedCounts[m.id] || 0,
      active: this._active?.id === m.id,
    }));
  }

  // -------------------------------------------------------------------------
  // Per-Frame Simulation Update
  // -------------------------------------------------------------------------

  update(dt, elapsed, playerPos, isInCar = false, callbacks = {}) {
    if (this._disposed) return;

    const safeDt = clamp(Number(dt) || 0.016, 0, 0.1);
    const t = Number.isFinite(elapsed) ? elapsed : (this._elapsed + safeDt);
    this._elapsed = t;

    const cb = callbacks && typeof callbacks === 'object' ? callbacks : {};
    this._lastCallbacks = cb;

    const pt = extractXZ(playerPos);
    if (pt) {
      if (this._hasLastPlayerPos) {
        const jumpDist = Math.hypot(pt.x - this._lastPlayerPos.x, pt.z - this._lastPlayerPos.z);
        if (jumpDist >= TELEPORT_CLEAR_DIST) {
          this.onTeleport(jumpDist, pt, cb);
        }
      }
      this._lastPlayerPos.x = pt.x;
      this._lastPlayerPos.z = pt.z;
      this._hasLastPlayerPos = true;
    }

    // 1. Wanted countdown & escape bonus (paused/reset while any alive cop is within 36m)
    if (this.wantedLevel > 0) {
      this._syncPoliceCount(this._lastPlayerPos);
      let copNearby = false;
      const clearDistSq = ESCAPE_CLEAR_DIST * ESCAPE_CLEAR_DIST;
      for (let i = 0; i < this.policeUnits.length; i++) {
        const u = this.policeUnits[i];
        if (!u.alive) continue;
        const dx = u.x - this._lastPlayerPos.x;
        const dz = u.z - this._lastPlayerPos.z;
        if (dx * dx + dz * dz <= clearDistSq) {
          copNearby = true;
          break;
        }
      }
      if (copNearby) {
        this.escapeTimer = ESCAPE_DURATION;
      } else {
        this.escapeTimer = Math.max(0, this.escapeTimer - safeDt);
      }

      if (this.escapeTimer <= 0) {
        this.clearWanted(true, cb);
      }
    } else if (this.policeUnits.length > 0) {
      this._clearPoliceUnits();
    }

    // 2. Update active NYPD pursuit cruisers
    this._updatePoliceUnits(safeDt, t, this._lastPlayerPos, Boolean(isInCar), cb);

    // 3. Auto-advance to next mission shortly after completing one
    if (this._nextMissionTimer > 0) {
      this._nextMissionTimer -= safeDt;
      if (this._nextMissionTimer <= 0) {
        this._nextMissionTimer = 0;
        this.startNextMission(cb);
      }
    }

    // 4. Optional dynamic sky-ring tracking for active drone sweep
    if (this._active.id === 'drone_sweep' && !this._active.completed && typeof cb.getActiveDronePos === 'function') {
      const dp = cb.getActiveDronePos(this._lastPlayerPos);
      if (dp && Number.isFinite(dp.x) && Number.isFinite(dp.z)) {
        if (!this._active.checkpoint) {
          this._active.checkpoint = { x: dp.x, z: dp.z, label: 'Nearest Drone' };
        } else {
          this._active.checkpoint.x = dp.x;
          this._active.checkpoint.z = dp.z;
        }
        if (this._ringGroup) {
          this._ringGroup.position.set(dp.x, 0, dp.z);
          this._ringGroup.visible = true;
        }
      }
    }

    // 5. Animate giant golden sky-ring checkpoint marker
    if (this._ringGroup?.visible) {
      this._ringOuter.rotation.y = t * 0.72;
      this._ringHalo.rotation.y = t * 0.72;
      this._ringHaloMat.opacity = 0.18 + 0.10 * Math.sin(t * 3.6);

      this._ringInner.rotation.y = -t * 1.15;
      this._ringInner.rotation.z = Math.sin(t * 1.4) * 0.22;
      this._ringInnerMat.opacity = 0.68 + 0.22 * Math.sin(t * 4.4);

      const bob = Math.sin(t * 2.2) * 0.28;
      this._ringOuter.position.y = this._groundY + RING_RADIUS + 0.35 + bob;
      this._ringHalo.position.y = this._groundY + RING_RADIUS + 0.35 + bob;
      this._ringInner.position.y = this._groundY + RING_RADIUS + 0.35 + bob;

      const gScale = 0.94 + 0.08 * Math.sin(t * 3.2);
      this._groundRing.scale.setScalar(gScale);
      this._groundInner.scale.setScalar(0.90 + 0.16 * (0.5 + 0.5 * Math.sin(t * 4.8)));
      this._beaconMat.opacity = 0.08 + 0.045 * Math.sin(t * 2.8);
    }

    // 5. Mission timer & checkpoint logic
    if (!this._active.completed && this._active.id) {
      if (this._active.timeLeft !== null) {
        this._active.timeLeft -= safeDt;
        if (this._active.timeLeft <= 0) {
          const title = this._active.title;
          cb.onToast?.(`Time's up on ${title}! Restarting…`);
          this._savedProgress.delete(this._active.id);
          this.startMission(this._active.id, { silent: true, fresh: true, callbacks: cb });
          return;
        }
      }

      const cp = this._active.checkpoint;
      if (this._active.id === 'street_race' && cp && pt) {
        if (Math.hypot(pt.x - cp.x, pt.z - cp.z) <= CHECKPOINT_TRIGGER_RADIUS) {
          const def = this._missions[this._missionIndex];
          this._active.progress = Math.min(this._active.target, this._active.progress + 1);
          this.audio?.play?.('coin');
          cb.onCheckpoint?.({
            id: 'street_race',
            progress: this._active.progress,
            target: this._active.target,
            label: cp.label,
          });

          if (this._active.progress >= this._active.target) {
            this._completeActiveMission(cb);
          } else {
            const nextCp = def.checkpoints[this._active.progress];
            this._setRingCheckpoint(nextCp);
            cb.onToast?.(`Checkpoint ${this._active.progress}/${this._active.target}! Next: ${nextCp.label}`);
          }
        }
      } else if (this._active.id === 'bank_heist') {
        if (!this._active.vaultCracked && cp && pt) {
          if (Math.hypot(pt.x - cp.x, pt.z - cp.z) <= BANK_AUTOCRACK_RADIUS) {
            this._crackBankVault(cb);
          }
        } else if (this._active.vaultCracked && this.wantedLevel === 0) {
          this._completeActiveMission(cb);
        }
      } else if (this._active.id === 'coffee_express' && cp && pt) {
        if (Math.hypot(pt.x - cp.x, pt.z - cp.z) <= CHECKPOINT_TRIGGER_RADIUS) {
          const def = this._missions[this._missionIndex];
          if (this._active.stage === 0) {
            this._active.stage = 1;
            this._active.progress = 1;
            const dropoff = def.checkpoints[1];
            this._active.objective = 'Deliver hot espresso to One Astor Offices';
            this._setRingCheckpoint(dropoff);
            this.audio?.play?.('coffee');
            cb.onCheckpoint?.({ id: 'coffee_express', stage: 1, label: 'Espresso Picked Up!' });
            cb.onToast?.('Espresso Secured! Rush to One Astor Offices!');
          } else {
            this._completeActiveMission(cb);
          }
        }
      }
    }
  }

  _updatePoliceUnits(dt, elapsed, playerPos, isInCar, cb) {
    const px = Number(playerPos?.x) || 0;
    const pz = Number(playerPos?.z) || 0;
    const stopDist = isInCar ? 8.4 : 4.8;
    const ramDist = isInCar ? 6.6 : 5.4;
    const subStepMaxDist = 0.75;
    const maxSubSteps = 8;
    const playerSepDist = isInCar ? 4.4 : 3.2;

    for (let i = 0; i < this.policeUnits.length; i++) {
      const unit = this.policeUnits[i];
      if (!unit || !unit.alive) continue;

      if (unit.attackCooldown > 0) unit.attackCooldown = Math.max(0, unit.attackCooldown - dt);
      if (unit.spawnGrace > 0) unit.spawnGrace = Math.max(0, unit.spawnGrace - dt);
      if (unit.wallAvoidTimer > 0) unit.wallAvoidTimer = Math.max(0, unit.wallAvoidTimer - dt);

      // Hit flash decay (restores native GLB emissive color & intensity)
      if (unit.hitFlash > 0) {
        unit.hitFlash = Math.max(0, unit.hitFlash - dt);
        const flashAmt = clamp(unit.hitFlash / 0.22, 0, 1);
        for (let f = 0; f < unit.flashMats.length; f++) {
          const entry = unit.flashMats[f];
          const m = entry.mat;
          if (!m?.emissive) continue;
          if (flashAmt > 0.01) {
            m.emissive.setHex(0xffaa66);
            m.emissiveIntensity = Math.max(entry.origIntensity, flashAmt * 1.4);
          } else {
            m.emissive.copy(entry.origEmissive);
            m.emissiveIntensity = entry.origIntensity;
          }
        }
      }

      // Alternating red/blue lightbar strobe
      const strobe = Math.sin(elapsed * 16.0 + unit.phase) >= 0;
      unit.lightRedMat.color.setHex(strobe ? 0xff2233 : 0x450b10);
      unit.lightBlueMat.color.setHex(strobe ? 0x0b1f48 : 0x2299ff);

      const dx = px - unit.x;
      const dz = pz - unit.z;
      const dist = Math.hypot(dx, dz);

      // Reposition if left far behind during high-speed pursuit
      if (dist > 220) {
        const respawn = this._findPoliceSpawnPos(playerPos, i, this.policeUnits.length);
        unit.x = respawn.x;
        unit.z = respawn.z;
        unit.vx = 0;
        unit.vz = 0;
        unit.wallAvoidTimer = 0;
        unit.stuckTimer = 0;
        unit.yaw = Math.atan2(px - unit.x, pz - unit.z);
        unit.spawnGrace = 0.8;
      } else {
        const dirX = dist > 0.01 ? dx / dist : 0;
        const dirZ = dist > 0.01 ? dz / dist : 1;

        // Smooth yaw steering toward player (with wall-normal tangent detour or stuck strafe)
        let steerX = dirX;
        let steerZ = dirZ;
        if (unit.wallAvoidTimer > 0) {
          const wnx = unit.wallNormalX || 0;
          const wnz = unit.wallNormalZ || 0;
          const t1x = -wnz;
          const t1z = wnx;
          const dot1 = t1x * dirX + t1z * dirZ;
          const tangSign = Math.abs(dot1) > 0.15 ? (dot1 >= 0 ? 1 : -1) : unit.strafeSign;
          steerX = t1x * tangSign * 0.92 + wnx * 0.25;
          steerZ = t1z * tangSign * 0.92 + wnz * 0.25;
        } else if (unit.stuckTimer > 0.35) {
          steerX += -dirZ * unit.strafeSign * 0.9;
          steerZ += dirX * unit.strafeSign * 0.9;
        }
        const desiredYaw = Math.atan2(steerX, steerZ);
        const yawDiff = normalizeAngle(desiredYaw - unit.yaw);
        unit.yaw = normalizeAngle(unit.yaw + clamp(yawDiff, -dt * 3.8, dt * 3.8));

        const maxChaseSpeed = isInCar
          ? 24.0 + this.wantedLevel * 3.0
          : 10.5 + this.wantedLevel * 1.4;

        let targetVx = 0;
        let targetVz = 0;
        if (dist > stopDist) {
          const approachFactor = clamp((dist - stopDist) / 10.0, 0.25, 1.0);
          targetVx = Math.sin(unit.yaw) * maxChaseSpeed * approachFactor;
          targetVz = Math.cos(unit.yaw) * maxChaseSpeed * approachFactor;
        }

        // Blend pursuit velocity with knockback momentum
        const accelBlend = clamp(dt * 4.5, 0, 1);
        unit.vx += (targetVx - unit.vx) * accelBlend;
        unit.vz += (targetVz - unit.vz) * accelBlend;

        // Gentle steering separation from fellow police cruisers
        for (let j = 0; j < this.policeUnits.length; j++) {
          if (i === j) continue;
          const other = this.policeUnits[j];
          if (!other || !other.alive) continue;
          const sx = unit.x - other.x;
          const sz = unit.z - other.z;
          const sDist = Math.hypot(sx, sz);
          if (sDist > 0.01 && sDist < 7.5) {
            const push = (7.5 - sDist) * 2.4;
            unit.vx += (sx / sDist) * push * dt;
            unit.vz += (sz / sDist) * push * dt;
          }
        }

        const prevX = unit.x;
        const prevZ = unit.z;
        const totalDisp = Math.hypot(unit.vx, unit.vz) * dt;
        const steps = clamp(Math.ceil(totalDisp / subStepMaxDist), 1, maxSubSteps);
        const subDt = dt / steps;
        let hitWallThisFrame = false;
        let lastWallNx = 0;
        let lastWallNz = 0;

        for (let s = 0; s < steps; s++) {
          const targetX = unit.x + unit.vx * subDt;
          const targetZ = unit.z + unit.vz * subDt;
          const resolved = this._safeResolve(targetX, targetZ, unit.radius);
          if (resolved.hit) {
            const pnx = resolved.x - targetX;
            const pnz = resolved.z - targetZ;
            const pLen = Math.hypot(pnx, pnz);
            if (pLen > 1e-4) {
              const nx = pnx / pLen;
              const nz = pnz / pLen;
              // Zero out inward velocity component so the SUV slides along the facade
              const vDotN = unit.vx * nx + unit.vz * nz;
              if (vDotN < 0) {
                unit.vx -= vDotN * nx;
                unit.vz -= vDotN * nz;
              }
              hitWallThisFrame = true;
              lastWallNx = nx;
              lastWallNz = nz;
            }
          }
          unit.x = resolved.x;
          unit.z = resolved.z;
        }

        if (hitWallThisFrame) {
          unit.wallNormalX = lastWallNx;
          unit.wallNormalZ = lastWallNz;
          unit.wallAvoidTimer = Math.max(unit.wallAvoidTimer || 0, 0.45);
        }

        const moved = Math.hypot(unit.x - prevX, unit.z - prevZ);
        if (dist > stopDist + 2 && moved < dt * 2.2) {
          unit.stuckTimer += dt;
          if (unit.stuckTimer > 1.8) {
            unit.strafeSign *= -1;
            unit.stuckTimer = 0.5;
          }
        } else {
          unit.stuckTimer = Math.max(0, unit.stuckTimer - dt * 1.5);
        }

        unit.speed = moved / Math.max(0.001, dt);

        // Fair bounded ram damage (-1 HP every 2.2s; reaches 0 cleanly for KO)
        const newDist = Math.hypot(px - unit.x, pz - unit.z);
        if (newDist <= ramDist && unit.attackCooldown <= 0 && unit.spawnGrace <= 0) {
          unit.attackCooldown = POLICE_RAM_COOLDOWN;
          this.escapeTimer = ESCAPE_DURATION;

          // Recoil bounce away from player so it doesn't stick/clip inside
          const nx = newDist > 0.01 ? (unit.x - px) / newDist : -Math.sin(unit.yaw);
          const nz = newDist > 0.01 ? (unit.z - pz) / newDist : -Math.cos(unit.yaw);
          unit.vx = nx * 10.5;
          unit.vz = nz * 10.5;

          if (this.gameplay?.stats) {
            const curHp = Number.isFinite(this.gameplay.stats.health) ? this.gameplay.stats.health : 0;
            const nextHp = Math.max(0, curHp - POLICE_RAM_DAMAGE);
            this.gameplay.stats.health = nextHp;
            if (nextHp <= 0) {
              cb.onPlayerKO?.({ health: 0, source: 'nypd' });
            } else if (typeof cb.onPlayerDamaged === 'function') {
              cb.onPlayerDamaged({ damage: POLICE_RAM_DAMAGE, amount: POLICE_RAM_DAMAGE, hp: nextHp, source: 'nypd' });
            } else {
              cb.onToast?.(`NYPD bump! (-${POLICE_RAM_DAMAGE} HP)`);
            }
          } else if (typeof cb.onPlayerDamaged === 'function') {
            cb.onPlayerDamaged(POLICE_RAM_DAMAGE);
          }

          if (!unit.alive) break;
        }
      }
    }

    // Second pass: unit-vs-unit separation, player-overlap pushback, and mandatory building resolution
    for (let i = 0; i < this.policeUnits.length; i++) {
      const a = this.policeUnits[i];
      if (!a || !a.alive) continue;
      for (let j = i + 1; j < this.policeUnits.length; j++) {
        const b = this.policeUnits[j];
        if (!b || !b.alive) continue;
        const sx = a.x - b.x;
        const sz = a.z - b.z;
        const sDist = Math.hypot(sx, sz);
        const minSep = a.radius + b.radius;
        if (sDist < minSep) {
          let nx;
          let nz;
          if (sDist > 1e-4) {
            nx = sx / sDist;
            nz = sz / sDist;
          } else {
            const ang = (i * 2.39996 + j * 1.1) % (Math.PI * 2);
            nx = Math.cos(ang);
            nz = Math.sin(ang);
          }
          const push = (minSep - sDist) * 0.5;
          a.x += nx * push;
          a.z += nz * push;
          b.x -= nx * push;
          b.z -= nz * push;

          const rvx = a.vx - b.vx;
          const rvz = a.vz - b.vz;
          const relN = rvx * nx + rvz * nz;
          if (relN < 0) {
            const imp = relN * 0.5;
            a.vx -= imp * nx;
            a.vz -= imp * nz;
            b.vx += imp * nx;
            b.vz += imp * nz;
          }
        }
      }
    }

    for (let i = 0; i < this.policeUnits.length; i++) {
      const unit = this.policeUnits[i];
      if (!unit || !unit.alive) continue;

      // Push SUV clear of exact player overlap before final building pass
      const pdx = unit.x - px;
      const pdz = unit.z - pz;
      const pDist = Math.hypot(pdx, pdz);
      if (pDist < playerSepDist) {
        let nx;
        let nz;
        if (pDist > 1e-4) {
          nx = pdx / pDist;
          nz = pdz / pDist;
        } else {
          nx = -Math.sin(unit.yaw);
          nz = -Math.cos(unit.yaw);
        }
        const pushOut = playerSepDist - pDist;
        unit.x += nx * pushOut;
        unit.z += nz * pushOut;
        const vDotN = unit.vx * nx + unit.vz * nz;
        if (vDotN < 0) {
          unit.vx -= vDotN * nx;
          unit.vz -= vDotN * nz;
        }
      }

      // Final building collider resolution after all displacement, knockback, and separation pushbacks
      const preX = unit.x;
      const preZ = unit.z;
      const finalRes = this._safeResolve(preX, preZ, unit.radius);
      if (finalRes.hit) {
        const pnx = finalRes.x - preX;
        const pnz = finalRes.z - preZ;
        const pLen = Math.hypot(pnx, pnz);
        if (pLen > 1e-4) {
          const nx = pnx / pLen;
          const nz = pnz / pLen;
          const vDotN = unit.vx * nx + unit.vz * nz;
          if (vDotN < 0) {
            unit.vx -= vDotN * nx;
            unit.vz -= vDotN * nz;
          }
          unit.wallNormalX = nx;
          unit.wallNormalZ = nz;
          unit.wallAvoidTimer = Math.max(unit.wallAvoidTimer || 0, 0.35);
        }
        unit.x = finalRes.x;
        unit.z = finalRes.z;
      }

      unit.mesh.position.set(unit.x, this._groundY, unit.z);
      unit.mesh.rotation.y = unit.yaw;
    }
  }

  // -------------------------------------------------------------------------
  // Cleanup
  // -------------------------------------------------------------------------

  dispose() {
    if (this._disposed) return;
    this._disposed = true;

    this._clearPoliceUnits();

    if (this._policeGroup && this.scene) {
      this.scene.remove(this._policeGroup);
    }
    if (this._ringGroup && this.scene) {
      this.scene.remove(this._ringGroup);
    }

    for (const d of this._ownedSharedDisposables) {
      d?.dispose?.();
    }
    this._ownedSharedDisposables = [];

    if (this._policeTemplate?.root) {
      const disposedSet = new Set();
      this._policeTemplate.root.traverse((node) => {
        if (!node.isMesh) return;
        if (node.geometry && !disposedSet.has(node.geometry)) {
          disposedSet.add(node.geometry);
          node.geometry.dispose?.();
        }
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const m of mats) {
          if (m && !disposedSet.has(m)) {
            disposedSet.add(m);
            m.dispose?.();
          }
        }
      });
      this._policeTemplate = null;
    }

    this._policeGroup = null;
    this._ringGroup = null;
  }
}
