import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { NPC_CAST, latLonToWorld } from './config.js';

const PLAYER_MODEL_CANDIDATES = [
  './assets/chars/modular_men_casual2.glb',
  './assets/chars/modular_men_adventurer.glb',
  './assets/chars/robot_expressive.glb',
];

// Verified Quaternius CC0 files present in ./assets/chars/ for Midtown sidewalks.
const PEDESTRIAN_MODEL_POOL = [
  './assets/chars/modular_men_casual.glb',
  './assets/chars/modular_men_casual2.glb',
  './assets/chars/modular_men_adventurer.glb',
  './assets/chars/modular_men_punk.glb',
  './assets/chars/modular_women_casual.glb',
  './assets/chars/modular_women_adventurer.glb',
  './assets/chars/modular_women_formal.glb',
  './assets/chars/modular_women_punk.glb',
  './assets/chars/modular_women_suit.glb',
];

const PEDESTRIAN_COUNT = 36;
const PED_RECYCLE_RADIUS = 320;
const PED_GRID_CELL = 200;
const LABEL_MAX_DIST = 140;
const CITIZEN_LABEL_MAX_DIST = 34;
const MAX_CITIZEN_LABELS = 6;
const PLAYER_RADIUS = 0.45;
const PLAYER_WALK_SPEED = 5.0;
const PLAYER_SPRINT_SPEED = 10.2;
const DEFAULT_TARGET_HEIGHT = 1.82;

const NPC_HEIGHTS = {
  juno: 1.76,
  silk: 1.84,
  mira: 1.75,
  guy: 1.82,
};

const MOOD_COLORS = {
  confident: '#5ef2df',
  happy: '#5effb0',
  excited: '#5effb0',
  amused: '#5effb0',
  calm: '#9cc5ff',
  chill: '#9cc5ff',
  cool: '#5ef2df',
  curious: '#5ef2df',
  confused: '#ffba5c',
  bewildered: '#ffba5c',
  anxious: '#ffba5c',
  nervous: '#ffba5c',
  worried: '#ffba5c',
  wary: '#ffba5c',
  paranoid: '#ff4d8d',
  suspicious: '#ff4d8d',
  angry: '#ff4d8d',
  hostile: '#ff4d8d',
};

const _vProj = new THREE.Vector3();
const _vAxisX = new THREE.Vector3(1, 0, 0);
const _vAxisY = new THREE.Vector3(0, 1, 0);
const _vAxisZ = new THREE.Vector3(0, 0, 1);
const _qIdent = new THREE.Quaternion();

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function lerpAngle(from, to, t) {
  return from + wrapAngle(to - from) * t;
}

function normBoneKey(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function moodColor(mood, fallback) {
  const key = String(mood || '').trim().toLowerCase();
  return MOOD_COLORS[key] || fallback || '#5ef2df';
}

function quatAxis(axis, angle) {
  return new THREE.Quaternion().setFromAxisAngle(axis, angle);
}

function makeContactShadowTexture() {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.48)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

// Builds rest-relative quaternion keyframe tracks for clip-less Quaternius humanoids.
// Works across varying Blender/FBX bone roll conventions by mapping char-space deltas
// (+X right, +Y up, +Z forward) into each bone's parent frame.
function buildProceduralClipsForRig(root) {
  root.updateMatrixWorld(true);
  const boneMap = new Map();
  root.traverse((obj) => {
    if (obj.isBone || obj.type === 'Bone') {
      const k = normBoneKey(obj.name);
      if (k && !boneMap.has(k)) boneMap.set(k, obj);
    }
  });

  const required = ['upperlegl', 'upperlegr', 'upperarml', 'upperarmr'];
  if (!required.every((k) => boneMap.has(k))) return null;

  const rest = new Map();
  for (const [k, bone] of boneMap.entries()) {
    const boneInChar = new THREE.Quaternion();
    const parentInChar = new THREE.Quaternion();
    bone.getWorldQuaternion(boneInChar);
    if (bone.parent) bone.parent.getWorldQuaternion(parentInChar);
    rest.set(k, {
      bone,
      local: bone.quaternion.clone(),
      boneInChar,
      parentInChar,
    });
  }

  const get = (k) => rest.get(k) || null;
  const localForPose = (info, parentAccum, selfAccum) => {
    const qParentAtPose = parentAccum.clone().multiply(info.parentInChar);
    const qTarget = selfAccum.clone().multiply(info.boneInChar);
    return qParentAtPose.invert().multiply(qTarget).normalize();
  };

  const makeClip = (name, duration, samples, poseFn) => {
    const times = [];
    const trackBufs = new Map();
    const trackedKeys = [
      'abdomen', 'torso', 'chest', 'neck', 'head',
      'upperarml', 'lowerarml', 'upperarmr', 'lowerarmr',
      'upperlegl', 'lowerlegl', 'upperlegr', 'lowerlegr',
      'footl', 'footr',
    ];
    for (const k of trackedKeys) {
      if (rest.has(k)) trackBufs.set(k, []);
    }

    for (let i = 0; i <= samples; i++) {
      const u = i / samples;
      times.push(u * duration);
      const phase = u * Math.PI * 2;
      const p = poseFn(phase);

      const qAbd = quatAxis(_vAxisY, p.twist * 0.4).multiply(quatAxis(_vAxisX, p.lean * 0.45));
      const qTorso = qAbd.clone().multiply(quatAxis(_vAxisY, p.twist * 0.55)).multiply(quatAxis(_vAxisX, p.lean * 0.4 + p.breath));
      const qChest = qTorso.clone().multiply(quatAxis(_vAxisY, p.twist * 0.25)).multiply(quatAxis(_vAxisX, p.lean * 0.15 + p.breath * 0.6));
      const qNeck = qChest.clone().multiply(quatAxis(_vAxisX, -p.lean * 0.45));
      const qHead = qNeck.clone().multiply(quatAxis(_vAxisY, p.headYaw - p.twist * 0.7)).multiply(quatAxis(_vAxisX, -p.lean * 0.25 + p.headPitch));

      const qLowerL = quatAxis(_vAxisZ, -p.armLowerL);
      const qLowerR = quatAxis(_vAxisZ, p.armLowerR);
      const qUpperArmL = qChest.clone().multiply(quatAxis(_vAxisX, p.armPitchL)).multiply(qLowerL);
      const qUpperArmR = qChest.clone().multiply(quatAxis(_vAxisX, p.armPitchR)).multiply(qLowerR);
      const qLowerArmL = qChest.clone().multiply(quatAxis(_vAxisX, p.armPitchL + p.elbowL)).multiply(qLowerL);
      const qLowerArmR = qChest.clone().multiply(quatAxis(_vAxisX, p.armPitchR + p.elbowR)).multiply(qLowerR);

      const qUpperLegL = quatAxis(_vAxisX, p.legPitchL);
      const qUpperLegR = quatAxis(_vAxisX, p.legPitchR);
      const qLowerLegL = quatAxis(_vAxisX, p.legPitchL + p.kneeL);
      const qLowerLegR = quatAxis(_vAxisX, p.legPitchR + p.kneeR);
      const qFootL = quatAxis(_vAxisX, p.legPitchL + p.kneeL + p.ankleL);
      const qFootR = quatAxis(_vAxisX, p.legPitchR + p.kneeR + p.ankleR);

      const entries = [
        ['abdomen', _qIdent, qAbd],
        ['torso', qAbd, qTorso],
        ['chest', qTorso, qChest],
        ['neck', qChest, qNeck],
        ['head', qNeck, qHead],
        ['upperarml', qChest, qUpperArmL],
        ['lowerarml', qUpperArmL, qLowerArmL],
        ['upperarmr', qChest, qUpperArmR],
        ['lowerarmr', qUpperArmR, qLowerArmR],
        ['upperlegl', _qIdent, qUpperLegL],
        ['lowerlegl', qUpperLegL, qLowerLegL],
        ['footl', qLowerLegL, qFootL],
        ['upperlegr', _qIdent, qUpperLegR],
        ['lowerlegr', qUpperLegR, qLowerLegR],
        ['footr', qLowerLegR, qFootR],
      ];

      for (const [k, pAcc, sAcc] of entries) {
        const info = get(k);
        if (!info || !trackBufs.has(k)) continue;
        const q = localForPose(info, pAcc, sAcc);
        trackBufs.get(k).push(q.x, q.y, q.z, q.w);
      }
    }

    const tracks = [];
    for (const [k, vals] of trackBufs.entries()) {
      const info = get(k);
      if (info && vals.length) {
        tracks.push(new THREE.QuaternionKeyframeTrack(`${info.bone.name}.quaternion`, times, vals));
      }
    }
    return tracks.length ? new THREE.AnimationClip(name, duration, tracks) : null;
  };

  const idle = makeClip('Idle', 3.2, 12, (ph) => {
    const b = Math.sin(ph);
    const sway = Math.sin(ph * 0.5 + 0.6);
    return {
      breath: b * 0.025,
      lean: 0.02 + b * 0.012,
      twist: sway * 0.03,
      headYaw: Math.sin(ph + 1.1) * 0.07,
      headPitch: b * -0.02,
      armLowerL: 1.46 + b * 0.02,
      armLowerR: 1.46 + b * 0.02,
      armPitchL: -0.04 + b * 0.02,
      armPitchR: -0.04 - b * 0.02,
      elbowL: -0.22 - b * 0.02,
      elbowR: -0.22 + b * 0.02,
      legPitchL: 0.0,
      legPitchR: 0.0,
      kneeL: 0.03,
      kneeR: 0.03,
      ankleL: -0.03,
      ankleR: -0.03,
    };
  });

  const walk = makeClip('Walk', 1.0, 12, (ph) => {
    const s = Math.sin(ph);
    const liftL = Math.max(0, Math.cos(ph));
    const liftR = Math.max(0, -Math.cos(ph));
    const legL = -s * 0.44;
    const legR = s * 0.44;
    const kneeL = 0.06 + liftL * 0.56;
    const kneeR = 0.06 + liftR * 0.56;
    return {
      breath: Math.sin(ph * 2) * 0.015,
      lean: 0.055,
      twist: s * 0.09,
      headYaw: -s * 0.03,
      headPitch: -Math.abs(s) * 0.015,
      armLowerL: 1.44,
      armLowerR: 1.44,
      armPitchL: s * 0.36,
      armPitchR: -s * 0.36,
      elbowL: -0.28 - Math.max(0, -s) * 0.24,
      elbowR: -0.28 - Math.max(0, s) * 0.24,
      legPitchL: legL,
      legPitchR: legR,
      kneeL,
      kneeR,
      ankleL: -(legL + kneeL) * 0.65,
      ankleR: -(legR + kneeR) * 0.65,
    };
  });

  const run = makeClip('Run', 0.62, 12, (ph) => {
    const s = Math.sin(ph);
    const liftL = Math.max(0, Math.cos(ph - 0.35));
    const liftR = Math.max(0, Math.cos(ph + Math.PI - 0.35));
    const legL = -s * 0.78 - 0.08;
    const legR = s * 0.78 - 0.08;
    const kneeL = 0.14 + liftL * 1.05;
    const kneeR = 0.14 + liftR * 1.05;
    return {
      breath: Math.sin(ph * 2) * 0.025,
      lean: 0.17,
      twist: s * 0.16,
      headYaw: -s * 0.04,
      headPitch: 0.04,
      armLowerL: 1.24,
      armLowerR: 1.24,
      armPitchL: s * 0.72,
      armPitchR: -s * 0.72,
      elbowL: -0.95 - Math.max(0, -s) * 0.25,
      elbowR: -0.95 - Math.max(0, s) * 0.25,
      legPitchL: legL,
      legPitchR: legR,
      kneeL,
      kneeR,
      ankleL: -(legL + kneeL) * 0.55,
      ankleR: -(legR + kneeR) * 0.55,
    };
  });

  // Extra gestures for scripted characters. The city's own crowd only needs the three above.
  const still = {
    breath: 0, lean: 0.02, twist: 0, headYaw: 0, headPitch: 0, armLowerL: 1.46, armLowerR: 1.46, armPitchL: -0.04, armPitchR: -0.04,
    elbowL: -0.22, elbowR: -0.22, legPitchL: 0, legPitchR: 0, kneeL: 0.03, kneeR: 0.03, ankleL: -0.03, ankleR: -0.03,
  };
  const extra = () => ({
    ride: makeClip('Ride', 0.9, 12, (ph) => {
      const s = Math.sin(ph);
      return { ...still, lean: 0.62, headPitch: -0.3, armLowerL: 1.3, armLowerR: 1.3, armPitchL: -0.95, armPitchR: -0.95, elbowL: -0.25, elbowR: -0.25, legPitchL: -0.85 - s * 0.42, legPitchR: -0.85 + s * 0.42, kneeL: 1.15 + s * 0.4, kneeR: 1.15 - s * 0.4, ankleL: -0.2, ankleR: -0.2 };
    }),
    sit: makeClip('Sit', 3.6, 12, (ph) => ({ ...still, breath: Math.sin(ph) * 0.02, headYaw: Math.sin(ph) * 0.12, armPitchL: -0.62, armPitchR: -0.62, elbowL: -0.85, elbowR: -0.85, legPitchL: -1.5, legPitchR: -1.5, kneeL: 1.5, kneeR: 1.5, ankleL: 0, ankleR: 0 })),
    hail: makeClip('Hail', 0.9, 12, (ph) => ({ ...still, twist: 0.05, armLowerR: -0.95 + Math.sin(ph) * 0.12, elbowR: -0.15 + Math.sin(ph) * 0.2, headPitch: -0.04 })),
    pull: makeClip('Pull', 0.7, 12, (ph) => ({ ...still, lean: 0.1 - Math.max(0, Math.sin(ph)) * 0.22, armPitchR: -0.85, elbowR: -0.5 - Math.max(0, Math.sin(ph)) * 0.35, armPitchL: -0.2 })),
    play: makeClip('Play', 0.8, 12, (ph) => ({ ...still, twist: Math.sin(ph) * 0.06, headPitch: 0.16 + Math.sin(ph * 2) * 0.05, armLowerL: 1.05, armPitchL: -0.75, elbowL: -1.1, armPitchR: -0.35, elbowR: -1.35 + Math.sin(ph * 2) * 0.22 })),
    phone: makeClip('Phone', 2.4, 12, (ph) => ({ ...still, headYaw: 0.12 + Math.sin(ph) * 0.05, armPitchR: -0.7, elbowR: -2.1, breath: Math.sin(ph) * 0.02 })),
    aim: makeClip('Aim', 1.6, 12, (ph) => ({ ...still, armPitchL: -1.35, armPitchR: -1.35, elbowL: -0.05, elbowR: -0.05, breath: Math.sin(ph) * 0.02 })),
    hands: makeClip('Hands', 1.4, 12, (ph) => ({ ...still, lean: 0.16, headPitch: 0.3, armPitchL: -0.75, armPitchR: -0.75, elbowL: -1.0 + Math.sin(ph) * 0.14, elbowR: -1.0 - Math.sin(ph) * 0.14 })),
  });

  if (!idle && !walk && !run) return null;
  return { idle, walk, run, extra };
}

function extractClipsByName(animations) {
  if (!Array.isArray(animations) || !animations.length) return null;
  const pick = (re, excludeRe) => {
    const filtered = animations.filter((c) => c && re.test(c.name) && (!excludeRe || !excludeRe.test(c.name)));
    return filtered[0] || animations.find((c) => c && re.test(c.name)) || null;
  };
  const idle = pick(/idle/i) || pick(/stand/i);
  const walk = pick(/walk/i, /jump/i);
  const run = pick(/run|sprint|jog/i, /jump/i);
  if (!idle && !walk && !run) return null;
  return { idle: idle || walk || run, walk: walk || idle || run, run: run || walk || idle };
}

function createCapsuleHumanoid(accentHex = '#5ef2df', coatHex = '#1f293b', castShadow = true) {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(coatHex), roughness: 0.58, metalness: 0.12 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe6b89c, roughness: 0.72 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentHex),
    emissive: new THREE.Color(accentHex),
    emissiveIntensity: 0.35,
    roughness: 0.35,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x161b26, roughness: 0.8 });

  const hips = new THREE.Group();
  hips.position.y = 0.92;
  group.add(hips);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.36, 6, 12), bodyMat);
  torso.position.y = 0.32;
  torso.castShadow = castShadow;
  hips.add(torso);

  const sash = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.21, 0.09, 12), accentMat);
  sash.position.y = 0.24;
  hips.add(sash);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.155, 14, 12), skinMat);
  head.position.y = 0.74;
  head.castShadow = castShadow;
  hips.add(head);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.08), accentMat);
  visor.position.set(0, 0.76, 0.12);
  hips.add(visor);

  const legGeo = new THREE.CapsuleGeometry(0.08, 0.52, 4, 8);
  const legL = new THREE.Group();
  legL.position.set(0.105, -0.02, 0);
  const legLMesh = new THREE.Mesh(legGeo, darkMat);
  legLMesh.position.y = -0.38;
  legL.add(legLMesh);
  hips.add(legL);

  const legR = new THREE.Group();
  legR.position.set(-0.105, -0.02, 0);
  const legRMesh = new THREE.Mesh(legGeo, darkMat);
  legRMesh.position.y = -0.38;
  legR.add(legRMesh);
  hips.add(legR);

  const armGeo = new THREE.CapsuleGeometry(0.06, 0.44, 4, 8);
  const armL = new THREE.Group();
  armL.position.set(0.27, 0.52, 0);
  const armLMesh = new THREE.Mesh(armGeo, bodyMat);
  armLMesh.position.y = -0.26;
  armL.add(armLMesh);
  hips.add(armL);

  const armR = new THREE.Group();
  armR.position.set(-0.27, 0.52, 0);
  const armRMesh = new THREE.Mesh(armGeo, bodyMat);
  armRMesh.position.y = -0.26;
  armR.add(armRMesh);
  hips.add(armR);

  group.userData.fallbackParts = { hips, armL, armR, legL, legR, head };
  return group;
}

export class CharacterSystem {
  constructor(scene, gltfLoader, world, qwen) {
    this.scene = scene;
    this.gltfLoader = gltfLoader;
    this.world = world;
    this.qwen = qwen;

    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'CharacterSystem';
    this.scene.add(this.rootGroup);

    this._templateCache = new Map();
    this._shadowGeo = new THREE.PlaneGeometry(1.15, 1.15);
    this._shadowGeo.rotateX(-Math.PI / 2);
    this._shadowMat = new THREE.MeshBasicMaterial({
      map: makeContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    this._ringGeo = new THREE.RingGeometry(0.62, 0.78, 32);
    this._ringGeo.rotateX(-Math.PI / 2);

    this._frustum = new THREE.Frustum();
    this._projScreenMatrix = new THREE.Matrix4();
    this._cullSphere = new THREE.Sphere();
    this._hasFrustum = false;
    this._nearPeds = [];

    this.player = {
      x: 0,
      y: 0,
      z: 0,
      yaw: Math.PI,
      vx: 0,
      vz: 0,
      speed: 0,
      height: DEFAULT_TARGET_HEIGHT,
      mesh: null,
      model: null,
      baseY: 0,
      mixer: null,
      actions: {},
      animState: '',
      isProcedural: false,
      fallbackParts: null,
      stridePhase: 0,
    };

    this.npcs = [];
    this.pedestrians = [];
    this._lanes = [];
    this._laneGrid = new Map();
    this._labelContainer = null;
    this._pedFrame = 0;
    this._dqnOnline = false;
    this._dqnSummary = null;
    this._dqnAgents = new Map();
    this._optimisticEdits = new Map();
    this._dqnPollTimer = 0;
    this._dqnBackoff = 2.2;
    this._dqnInFlight = null;
    this._citizenLabelEls = [];
  }

  pollDqnWorld() {
    if (this._dqnInFlight) return this._dqnInFlight;
    const req = (async () => {
      try {
        const r = await fetch('/world-state', { cache: 'no-store' });
        if (!r.ok) {
          this._dqnOnline = false;
          this._dqnBackoff = Math.min(15.0, this._dqnBackoff * 2);
          return;
        }
        const data = await r.json();
        if (data && data.ok && Array.isArray(data.agents)) {
          this._dqnBackoff = 2.2;
          this.applyDqnSnapshot(data);
        } else {
          this._dqnOnline = false;
          this._dqnBackoff = Math.min(15.0, this._dqnBackoff * 2);
        }
      } catch {
        this._dqnOnline = false;
        this._dqnBackoff = Math.min(15.0, this._dqnBackoff * 2);
      } finally {
        this._dqnInFlight = null;
      }
    })();
    this._dqnInFlight = req;
    return req;
  }

  applyDqnSnapshot(data) {
    this._dqnOnline = true;
    const incomingTick = Number.isFinite(data.tick) ? data.tick : 0;
    this._dqnSummary = {
      alive: data.alive,
      totalAgents: data.totalAgents,
      day: data.day,
      tick: data.tick,
      avgMoney: data.avgMoney,
      foodStock: data.foodStock,
      totalTrades: data.totalTrades,
      totalAllies: data.totalAllies,
      trainingSteps: data.trainingSteps,
      loss: data.loss,
      actionCounts: data.actionCounts || {},
      engine: data.engine || 'numpy-dqn',
      venueCount: data.venueCount || 0,
    };
    // Merge snapshots instead of .clear() so recent optimistic updateCitizenFromAction edits survive.
    const now = Date.now();
    for (const ag of data.agents) {
      if (!ag || !ag.id) continue;
      const opt = this._optimisticEdits.get(ag.id);
      if (opt) {
        if (now - opt.time < 6000 && incomingTick <= opt.tick) {
          continue;
        }
        this._optimisticEdits.delete(ag.id);
      }
      this._dqnAgents.set(ag.id, ag);
    }
    for (const npc of this.npcs) {
      const rec = this._dqnAgents.get(npc.id);
      if (rec) npc.dqn = rec;
    }
    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i];
      const rec = this._dqnAgents.get(`cit_${String(i).padStart(3, '0')}`);
      if (rec) {
        ped.dqn = rec;
        ped.name = rec.name;
        ped.job = rec.job;
        ped.color = rec.color;
      }
    }
  }

  updateCitizenFromAction(agentRec) {
    if (!agentRec || !agentRec.id) return;
    this._optimisticEdits.set(agentRec.id, {
      time: Date.now(),
      tick: Number.isFinite(this._dqnSummary?.tick) ? this._dqnSummary.tick : 0,
    });
    this._dqnAgents.set(agentRec.id, agentRec);
    const npc = this.npcs.find((n) => n.id === agentRec.id);
    if (npc) npc.dqn = agentRec;
    const ped = this.pedestrians.find((p) => p.dqn?.id === agentRec.id);
    if (ped) ped.dqn = agentRec;
  }

  getDqnSummary() {
    return this._dqnOnline ? this._dqnSummary : null;
  }

  getCitizenById(id) {
    if (!id) return null;
    const npc = this.npcs.find((n) => n.id === id);
    if (npc) return npc;
    return this.pedestrians.find((p) => p.dqn?.id === id) || null;
  }

  getNearestCitizen(x, z, maxDist = 42) {
    let best = null;
    let bestD2 = maxDist * maxDist;
    for (const npc of this.npcs) {
      const d2 = (npc.x - x) ** 2 + (npc.z - z) ** 2;
      if (d2 <= bestD2) {
        bestD2 = d2;
        best = npc;
      }
    }
    for (const ped of this.pedestrians) {
      if (!ped.dqn) continue;
      const d2 = (ped.x - x) ** 2 + (ped.z - z) ** 2;
      if (d2 <= bestD2) {
        bestD2 = d2;
        best = ped;
      }
    }
    return best;
  }

  _emitProgress(onProgress, ratio, label) {
    if (typeof onProgress !== 'function') return;
    if (onProgress.length >= 2) onProgress(ratio, label);
    else onProgress(label);
  }

  _sampleGroundY(x, z) {
    if (this.world && typeof this.world.getGroundY === 'function') {
      const y = this.world.getGroundY(x, z);
      if (Number.isFinite(y)) return y;
    }
    return 0.30;
  }

  _resolveCircle(x, z, radius) {
    if (this.world && typeof this.world.resolveCircle === 'function') {
      const res = this.world.resolveCircle(x, z, radius);
      if (Array.isArray(res) && res.length >= 2 && Number.isFinite(res[0]) && Number.isFinite(res[1])) {
        return { x: res[0], z: res[1] };
      }
      if (res && typeof res === 'object' && Number.isFinite(res.x) && Number.isFinite(res.z)) {
        return { x: res.x, z: res.z, nx: res.nx, nz: res.nz };
      }
    }
    return { x, z };
  }

  _isInView(x, y, z, radius = 2.4) {
    if (!this._hasFrustum) return true;
    this._cullSphere.center.set(x, y + 0.9, z);
    this._cullSphere.radius = radius;
    return this._frustum.intersectsSphere(this._cullSphere);
  }

  _loadTemplate(url) {
    if (!url || !this.gltfLoader) return Promise.resolve(null);
    if (this._templateCache.has(url)) return this._templateCache.get(url);

    const promise = (async () => {
      try {
        const gltf = await this.gltfLoader.loadAsync(url);
        const root = gltf?.scene;
        if (!root) return null;

        root.traverse((obj) => {
          if (obj.isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            if (obj.isSkinnedMesh) obj.frustumCulled = false;
          }
        });

        // Compute rest bounds cleanly on identity wrapper.
        root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        box.getSize(size);
        if (!Number.isFinite(size.y) || size.y < 0.01) {
          box.makeEmpty();
          root.traverse((obj) => {
            if (obj.isMesh && obj.geometry) {
              if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
              if (obj.geometry.boundingBox) {
                box.union(obj.geometry.boundingBox.clone().applyMatrix4(obj.matrixWorld));
              }
            }
          });
          box.getSize(size);
        }

        const rawHeight = Number.isFinite(size.y) && size.y > 0.01 ? size.y : 1.8;
        let clips = extractClipsByName(gltf.animations);
        let isProcedural = false;
        let extraClips = null;
        if (!clips) {
          const synth = buildProceduralClipsForRig(root);
          if (synth) {
            extraClips = synth.extra;
            clips = {
              idle: synth.idle || synth.walk || synth.run,
              walk: synth.walk || synth.idle || synth.run,
              run: synth.run || synth.walk || synth.idle,
            };
            isProcedural = true;
          }
        }

        return { url, scene: root, rawHeight, clips, isProcedural, extraClips };
      } catch {
        return null;
      }
    })();

    this._templateCache.set(url, promise);
    return promise;
  }

  async _loadFirstCandidate(candidates) {
    for (const url of candidates || []) {
      const tpl = await this._loadTemplate(url);
      if (tpl) return tpl;
    }
    return null;
  }

  _instantiateCharacter(template, targetHeight, fallbackAccent, fallbackCoat, ringColor = null, castShadow = true) {
    const outer = new THREE.Group();
    const shadow = new THREE.Mesh(this._shadowGeo, this._shadowMat);
    shadow.position.y = 0.05;
    shadow.renderOrder = 1;
    outer.add(shadow);

    let ring = null;
    if (ringColor) {
      const rMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(ringColor),
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      ring = new THREE.Mesh(this._ringGeo, rMat);
      ring.position.y = 0.05;
      outer.add(ring);
    }

    let model = null;
    let mixer = null;
    const actions = {};
    let isProcedural = false;
    let fallbackParts = null;

    if (template) {
      model = SkeletonUtils.clone(template.scene);
      model.traverse((obj) => {
        if (obj.isMesh) {
          obj.castShadow = castShadow;
          obj.receiveShadow = true;
        }
      });
      const scale = targetHeight / template.rawHeight;
      model.scale.setScalar(scale);
      model.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(model);
      const center = new THREE.Vector3();
      box.getCenter(center);
      if (Number.isFinite(center.x) && Number.isFinite(center.z)) {
        model.position.x -= center.x;
        model.position.z -= center.z;
      }
      if (Number.isFinite(box.min.y)) {
        model.position.y -= box.min.y;
      }

      isProcedural = !!template.isProcedural;
      if (template.clips) {
        mixer = new THREE.AnimationMixer(model);
        for (const key of ['idle', 'walk', 'run']) {
          const clip = template.clips[key];
          if (clip) {
            const act = mixer.clipAction(clip);
            act.enabled = true;
            act.setLoop(THREE.LoopRepeat, Infinity);
            actions[key] = act;
          }
        }
        if (actions.idle) {
          actions.idle.play();
        }
      }
    } else {
      model = createCapsuleHumanoid(fallbackAccent, fallbackCoat, castShadow);
      const s = targetHeight / 1.82;
      model.scale.setScalar(s);
      fallbackParts = model.userData.fallbackParts || null;
      isProcedural = true;
    }

    outer.add(model);
    return {
      mesh: outer,
      model,
      baseY: model.position.y,
      ring,
      mixer,
      actions,
      animState: actions.idle ? 'idle' : '',
      pendingAnimDt: 0,
      isProcedural,
      fallbackParts,
      height: targetHeight,
      stridePhase: Math.random() * Math.PI * 2,
    };
  }

  _setAnimState(entry, nextState, fade = 0.22) {
    if (!entry || !entry.mixer || !entry.actions) return;
    const target = entry.actions[nextState] || entry.actions.idle || entry.actions.walk;
    if (!target) return;
    if (entry.animState === nextState) return;
    const prev = entry.actions[entry.animState];
    if (prev && prev !== target) prev.fadeOut(fade);
    target.reset().setEffectiveWeight(1).fadeIn(fade).play();
    entry.animState = nextState;
  }

  _animateFallback(entry, dt, speedRatio) {
    const p = entry.fallbackParts;
    if (!p) return;
    entry.stridePhase += dt * (2.0 + speedRatio * 7.5);
    const s = Math.sin(entry.stridePhase);
    const amp = clamp(speedRatio, 0, 1.3);
    p.legL.rotation.x = s * 0.55 * amp;
    p.legR.rotation.x = -s * 0.55 * amp;
    p.armL.rotation.x = -s * 0.48 * amp;
    p.armR.rotation.x = s * 0.48 * amp;
    p.hips.position.y = 0.92 + Math.abs(Math.cos(entry.stridePhase)) * 0.04 * amp;
    p.head.rotation.y = Math.sin(entry.stridePhase * 0.25) * 0.08 * (1 - Math.min(amp, 1) * 0.7);
  }

  _buildLaneIndex() {
    this._lanes = [];
    this._laneGrid.clear();
    const raw = this.world?.trafficLanes;
    if (!Array.isArray(raw)) return;

    const addSeg = (ax, az, bx, bz, halfW) => {
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (!Number.isFinite(len) || len < 12) return;
      const hw = clamp(Number.isFinite(halfW) ? halfW : 6, 3.0, 14.0);
      const udx = dx / len;
      const udz = dz / len;
      const lane = {
        ax, az, bx, bz,
        len,
        dx: udx,
        dz: udz,
        nx: -udz,
        nz: udx,
        halfW: hw,
        midX: (ax + bx) * 0.5,
        midZ: (az + bz) * 0.5,
      };
      this._lanes.push(lane);
      const cx = Math.floor(lane.midX / PED_GRID_CELL);
      const cz = Math.floor(lane.midZ / PED_GRID_CELL);
      const key = `${cx},${cz}`;
      let list = this._laneGrid.get(key);
      if (!list) {
        list = [];
        this._laneGrid.set(key, list);
      }
      list.push(lane);
    };

    for (const item of raw) {
      if (!item) continue;
      const hw = Number.isFinite(item.halfW) ? item.halfW : (Number.isFinite(item.w) ? item.w * 0.5 : 6.0);
      if (Array.isArray(item.pts) && item.pts.length >= 2) {
        for (let i = 0; i < item.pts.length - 1; i++) {
          const a = item.pts[i];
          const b = item.pts[i + 1];
          const ax = Array.isArray(a) ? a[0] : a?.x;
          const az = Array.isArray(a) ? a[1] : a?.z;
          const bx = Array.isArray(b) ? b[0] : b?.x;
          const bz = Array.isArray(b) ? b[1] : b?.z;
          if (Number.isFinite(ax) && Number.isFinite(az) && Number.isFinite(bx) && Number.isFinite(bz)) {
            addSeg(ax, az, bx, bz, hw);
          }
        }
      } else if (Number.isFinite(item.ax) && Number.isFinite(item.az) && Number.isFinite(item.bx) && Number.isFinite(item.bz)) {
        addSeg(item.ax, item.az, item.bx, item.bz, hw);
      }
    }
  }

  _pickLaneNear(fx, fz, radius = PED_RECYCLE_RADIUS) {
    if (!this._lanes.length) return null;
    const span = Math.ceil(radius / PED_GRID_CELL);
    const cx0 = Math.floor(fx / PED_GRID_CELL);
    const cz0 = Math.floor(fz / PED_GRID_CELL);
    const r2 = radius * radius;
    const candidates = [];

    for (let ix = -span; ix <= span; ix++) {
      for (let iz = -span; iz <= span; iz++) {
        const list = this._laneGrid.get(`${cx0 + ix},${cz0 + iz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const ln = list[i];
          const d2 = (ln.midX - fx) ** 2 + (ln.midZ - fz) ** 2;
          if (d2 <= r2) candidates.push(ln);
        }
      }
    }

    if (!candidates.length) {
      // Fallback: nearest single lane to focusPos if player wandered slightly outside grid.
      let best = this._lanes[0];
      let bestD2 = Infinity;
      for (let i = 0; i < this._lanes.length; i++) {
        const ln = this._lanes[i];
        const d2 = (ln.midX - fx) ** 2 + (ln.midZ - fz) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = ln;
        }
      }
      return best;
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  _placePedOnSidewalk(ped, fx, fz, initialSpawn = false) {
    const lane = this._pickLaneNear(fx, fz, initialSpawn ? 220 : PED_RECYCLE_RADIUS - 20);
    if (!lane) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 16 + Math.random() * 65;
      const pos = this._resolveCircle(fx + Math.cos(ang) * dist, fz + Math.sin(ang) * dist, 0.4);
      ped.lane = null;
      ped.x = pos.x;
      ped.z = pos.z;
      ped.yaw = ang + Math.PI * 0.5;
      ped.y = this._sampleGroundY(ped.x, ped.z);
      ped.mesh.position.set(ped.x, ped.y, ped.z);
      ped.mesh.rotation.y = ped.yaw;
      ped.mesh.visible = true;
      return;
    }

    const side = Math.random() < 0.5 ? 1 : -1;
    const offset = side * (lane.halfW + 1.6 + (Math.random() - 0.5) * 0.55);
    const dir = Math.random() < 0.5 ? 1 : -1;
    const distAlong = lane.len * (0.06 + Math.random() * 0.88);
    const rx = lane.ax + lane.dx * distAlong + lane.nx * offset;
    const rz = lane.az + lane.dz * distAlong + lane.nz * offset;
    const pos = this._resolveCircle(rx, rz, 0.4);

    ped.lane = lane;
    ped.sideOffset = offset;
    ped.dir = dir;
    ped.distAlong = distAlong;
    ped.x = pos.x;
    ped.z = pos.z;
    ped.y = this._sampleGroundY(ped.x, ped.z);
    ped.yaw = Math.atan2(lane.dx * dir, lane.dz * dir);
    ped.mesh.position.set(ped.x, ped.y, ped.z);
    ped.mesh.rotation.y = ped.yaw;
    ped.mesh.visible = true;
  }

  _createLabelEl(npc) {
    if (!this._labelContainer) return null;
    const el = document.createElement('div');
    el.className = 'npc-pill';
    el.style.display = 'none';
    el.style.left = '0px';
    el.style.top = '0px';
    el.style.alignItems = 'center';
    el.style.gap = '6px';
    el.style.borderColor = `${npc.color}88`;

    const dot = document.createElement('span');
    dot.style.display = 'inline-block';
    dot.style.width = '7px';
    dot.style.height = '7px';
    dot.style.borderRadius = '50%';
    dot.style.background = moodColor(npc.mood, npc.color);
    dot.style.boxShadow = `0 0 6px ${moodColor(npc.mood, npc.color)}`;
    dot.style.flexShrink = '0';

    const nameSpan = document.createElement('span');
    nameSpan.textContent = npc.name;
    nameSpan.style.color = npc.color;

    const textSpan = document.createElement('span');
    textSpan.style.fontWeight = '600';
    textSpan.style.color = '#e7efff';
    textSpan.style.maxWidth = '210px';
    textSpan.style.overflow = 'hidden';
    textSpan.style.textOverflow = 'ellipsis';
    textSpan.style.display = 'none';

    el.appendChild(dot);
    el.appendChild(nameSpan);
    el.appendChild(textSpan);
    this._labelContainer.appendChild(el);

    npc._labelDot = dot;
    npc._labelText = textSpan;
    return el;
  }

  _clearPrevious() {
    if (this.player?.mixer) {
      this.player.mixer.stopAllAction();
      this.player.mixer.uncacheRoot(this.player.model || this.player.mesh);
      this.player.mixer = null;
    }
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (npc.ring?.material) {
        npc.ring.material.dispose();
        npc.ring.material = null;
      }
      if (npc.mixer) {
        npc.mixer.stopAllAction();
        npc.mixer.uncacheRoot(npc.model || npc.mesh);
        npc.mixer = null;
      }
    }
    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i];
      if (ped.mixer) {
        ped.mixer.stopAllAction();
        ped.mixer.uncacheRoot(ped.model || ped.mesh);
        ped.mixer = null;
      }
    }
    while (this.rootGroup.children.length) {
      this.rootGroup.remove(this.rootGroup.children[0]);
    }
    this.npcs = [];
    this.pedestrians = [];
    this._citizenLabelEls = [];
    this._nearPeds.length = 0;
    if (this._labelContainer) {
      this._labelContainer.innerHTML = '';
    }
  }

  async init(onProgress, { cast = NPC_CAST, crowd = PEDESTRIAN_COUNT } = {}) {
    this._labelContainer = document.getElementById('npc-labels');
    this._clearPrevious();
    this._buildLaneIndex();

    this._emitProgress(onProgress, 0.1, 'Loading player character…');
    const playerTpl = await this._loadFirstCandidate(PLAYER_MODEL_CANDIDATES);
    const pInst = this._instantiateCharacter(playerTpl, DEFAULT_TARGET_HEIGHT, '#5ef2df', '#26344a');
    Object.assign(this.player, pInst);
    this.rootGroup.add(this.player.mesh);

    const ts = latLonToWorld(40.7580, -73.9855);
    this.placePlayer(ts.x, ts.z, Math.PI);

    this._emitProgress(onProgress, 0.35, 'Summoning Juno, Silk, Mira & Guy…');
    const npcTemplates = await Promise.all(
      cast.map((def) => this._loadFirstCandidate(def.modelCandidates))
    );

    for (let i = 0; i < cast.length; i++) {
      const def = cast[i];
      const tpl = npcTemplates[i];
      const inst = this._instantiateCharacter(
        tpl,
        NPC_HEIGHTS[def.id] || DEFAULT_TARGET_HEIGHT,
        def.color,
        '#1b2336',
        def.color
      );
      const raw = latLonToWorld(def.lat, def.lon);
      const pos = this._resolveCircle(raw.x, raw.z, 0.7);
      const y = this._sampleGroundY(pos.x, pos.z);
      const qState = this.qwen?.getState?.(def);

      const npc = {
        ...def,
        ...inst,
        x: pos.x,
        y,
        z: pos.z,
        anchorX: pos.x,
        anchorZ: pos.z,
        targetX: pos.x,
        targetZ: pos.z,
        baseYaw: def.yaw ?? 0,
        yaw: def.yaw ?? 0,
        walkSpeed: 1.35,
        strollTimer: 3 + i * 1.9,
        strolling: false,
        mood: qState?.mood || 'confident',
        bubbleText: '',
        bubbleTimer: 0,
        labelEl: null,
        _labelDot: null,
        _labelText: null,
        _labelCache: { disp: 'none', x: -9999, y: -9999, op: '', mc: '', txt: '', txtDisp: 'none', txtCol: '' },
        stuckTimer: 0,
        venueCooldown: 0,
        slideSign: i % 2 === 0 ? 1 : -1,
      };
      npc.mesh.position.set(npc.x, npc.y, npc.z);
      npc.mesh.rotation.y = npc.yaw;
      npc.labelEl = this._createLabelEl(npc);
      this.rootGroup.add(npc.mesh);
      this.npcs.push(npc);
    }

    this._emitProgress(onProgress, 0.65, 'Populating Midtown sidewalks…');
    const pedResults = await Promise.all(PEDESTRIAN_MODEL_POOL.map((u) => this._loadTemplate(u)));
    const pedTemplates = pedResults.filter(Boolean);
    const fallbackColors = ['#3b5998', '#7d3c68', '#2f6d63', '#6b5b4f', '#444b6e', '#9c4c4c'];

    for (let i = 0; i < crowd; i++) {
      const tpl = pedTemplates.length ? pedTemplates[i % pedTemplates.length] : null;
      const height = 1.68 + ((i * 37) % 23) * 0.01;
      const inst = this._instantiateCharacter(
        tpl,
        height,
        '#c7d9f6',
        fallbackColors[i % fallbackColors.length],
        null,
        false
      );
      if (inst.actions.walk) {
        this._setAnimState(inst, 'walk', 0);
        inst.actions.walk.time = Math.random() * inst.actions.walk.getClip().duration;
      }

      const ped = {
        ...inst,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        lane: null,
        sideOffset: 8,
        dir: 1,
        distAlong: 0,
        speed: 1.18 + Math.random() * 0.72,
      };
      this._placePedOnSidewalk(ped, this.player.x, this.player.z, true);
      if (ped.actions.walk) ped.actions.walk.timeScale = ped.speed / 1.45;
      ped.dqn = null;
      ped.name = `Citizen #${i + 1}`;
      ped.job = 'Resident';
      ped.color = '#40d9ff';
      ped.arrived = false;
      ped.stuckTimer = 0;
      ped.venueCooldown = 0;
      ped.slideSign = i % 2 === 0 ? 1 : -1;
      ped._camDist2 = Infinity;
      this.rootGroup.add(ped.mesh);
      this.pedestrians.push(ped);
    }

    // Pooled Free-Guy glasses status tags for nearby DQN citizens (non-named)
    this._citizenLabelEls = [];
    if (this._labelContainer) {
      for (let i = 0; i < MAX_CITIZEN_LABELS; i++) {
        const el = document.createElement('div');
        el.className = 'citizen-pill';
        el.style.display = 'none';
        el.style.left = '0px';
        el.style.top = '0px';
        const nm = document.createElement('span');
        nm.className = 'c-name';
        const act = document.createElement('span');
        act.className = 'c-act';
        el.append(nm, act);
        this._labelContainer.appendChild(el);
        this._citizenLabelEls.push({
          el,
          nm,
          act,
          cache: { disp: 'none', x: -9999, y: -9999, op: '', nm: '', act: '' },
        });
      }
    }

    await this.pollDqnWorld();

    this._emitProgress(onProgress, 1.0, 'Characters ready.');
    return this;
  }

  _readOnFootInput(input) {
    if (!input) return { moveF: 0, moveR: 0, sprint: false };
    let moveF = 0;
    let moveR = 0;
    let sprint = false;

    if (input.keys && typeof input.keys.has === 'function') {
      if (input.keys.has('KeyW') || input.keys.has('ArrowUp')) moveF += 1;
      if (input.keys.has('KeyS') || input.keys.has('ArrowDown')) moveF -= 1;
      if (input.keys.has('KeyD') || input.keys.has('ArrowRight')) moveR += 1;
      if (input.keys.has('KeyA') || input.keys.has('ArrowLeft')) moveR -= 1;
      if (input.keys.has('ShiftLeft') || input.keys.has('ShiftRight')) sprint = true;
    } else if ('moveZ' in input || 'moveX' in input) {
      moveF = Number(input.moveZ) || 0;
      moveR = Number(input.moveX) || 0;
      sprint = !!(input.sprint || input.shift || input.boost);
    } else {
      if (input.forward || input.w) moveF += 1;
      if (input.back || input.backward || input.s) moveF -= 1;
      if (input.right || input.d) moveR += 1;
      if (input.left || input.a) moveR -= 1;
      if (moveF === 0 && Number.isFinite(input.throttle)) moveF = input.throttle;
      if (moveF === 0 && Number.isFinite(input.fwd)) moveF = input.fwd;
      if (moveR === 0 && Number.isFinite(input.steer)) moveR = input.steer;
      sprint = !!(input.sprint || input.shift || input.boost || input.nitro);
    }

    const mag = Math.hypot(moveF, moveR);
    if (mag > 1) {
      moveF /= mag;
      moveR /= mag;
    }
    return { moveF, moveR, sprint };
  }

  _updatePlayer(dt, inCar, input, camYaw) {
    const p = this.player;
    if (!p.mesh) return;

    p.mesh.visible = !inCar;
    if (inCar) {
      p.vx = 0;
      p.vz = 0;
      p.speed = 0;
      return;
    }

    const { moveF, moveR, sprint } = this._readOnFootInput(input);
    const maxSpd = sprint ? PLAYER_SPRINT_SPEED : PLAYER_WALK_SPEED;
    const cy = Number.isFinite(camYaw) ? camYaw : p.yaw;

    // Camera-relative horizontal basis matching camera positioned at target - (sin(yaw), cos(yaw)) * dist:
    // Forward (camera -> target, into screen) = (+sin(cy), +cos(cy))
    // Right (cross(fwd, up)) = (-cos(cy), +sin(cy))
    const fwdX = Math.sin(cy);
    const fwdZ = Math.cos(cy);
    const rightX = -Math.cos(cy);
    const rightZ = Math.sin(cy);

    const tvx = (fwdX * moveF + rightX * moveR) * maxSpd;
    const tvz = (fwdZ * moveF + rightZ * moveR) * maxSpd;
    const blend = 1 - Math.exp(-(Math.hypot(moveF, moveR) > 0.05 ? 12 : 16) * dt);
    p.vx += (tvx - p.vx) * blend;
    p.vz += (tvz - p.vz) * blend;

    const spd = Math.hypot(p.vx, p.vz);
    if (spd > 0.03) {
      const next = this._resolveCircle(p.x + p.vx * dt, p.z + p.vz * dt, PLAYER_RADIUS);
      p.x = next.x;
      p.z = next.z;
      const desiredYaw = Math.atan2(p.vx, p.vz);
      p.yaw = lerpAngle(p.yaw, desiredYaw, 1 - Math.exp(-14 * dt));
    } else {
      p.vx = 0;
      p.vz = 0;
    }

    p.speed = spd;
    p.y = this._sampleGroundY(p.x, p.z);
    p.mesh.position.set(p.x, p.y, p.z);
    p.mesh.rotation.y = p.yaw;

    if (p.mixer) {
      if (spd > 6.5) {
        this._setAnimState(p, 'run', 0.18);
        if (p.actions.run) p.actions.run.timeScale = clamp(spd / 9.2, 0.75, 1.35);
      } else if (spd > 0.35) {
        this._setAnimState(p, 'walk', 0.2);
        if (p.actions.walk) p.actions.walk.timeScale = clamp(spd / 4.2, 0.55, 1.45);
      } else {
        this._setAnimState(p, 'idle', 0.24);
      }
      p.mixer.update(dt);
    } else {
      this._animateFallback(p, dt, spd / PLAYER_WALK_SPEED);
    }

    if (p.isProcedural && !p.fallbackParts && p.model) {
      if (spd > 0.35) {
        const rate = spd > 6.5 ? 10.2 : 6.4;
        p.stridePhase += dt * rate;
        const bobAmp = spd > 6.5 ? 0.045 : 0.022;
        p.model.position.y = p.baseY + Math.abs(Math.sin(p.stridePhase)) * bobAmp;
      } else {
        p.model.position.y = p.baseY;
      }
    }
  }

  _stepWithWallSlide(entity, tx, tz, step, radius, dt) {
    const td = Math.hypot(tx, tz);
    if (td < 0.001) return { moved: 0, blocked: false };
    const ux = tx / td;
    const uz = tz / td;
    const startX = entity.x;
    const startZ = entity.z;
    const next = this._resolveCircle(startX + ux * step, startZ + uz * step, radius);
    let moved = Math.hypot(next.x - startX, next.z - startZ);
    let finalX = next.x;
    let finalZ = next.z;
    let finalYawX = ux;
    let finalYawZ = uz;

    if (moved < step * 0.35) {
      // Slide along facade tangent when blocked by a Manhattan building.
      let nx = next.nx;
      let nz = next.nz;
      if (!Number.isFinite(nx) || !Number.isFinite(nz)) {
        const pDx = next.x - (startX + ux * step);
        const pDz = next.z - (startZ + uz * step);
        const pLen = Math.hypot(pDx, pDz);
        if (pLen > 0.001) {
          nx = pDx / pLen;
          nz = pDz / pLen;
        } else {
          nx = -uz * (entity.slideSign || 1);
          nz = ux * (entity.slideSign || 1);
        }
      }
      let sx = -nz;
      let sz = nx;
      if (sx * ux + sz * uz < 0) {
        sx = -sx;
        sz = -sz;
      }
      const alt = this._resolveCircle(startX + sx * step, startZ + sz * step, radius);
      const altMoved = Math.hypot(alt.x - startX, alt.z - startZ);
      if (altMoved > moved) {
        finalX = alt.x;
        finalZ = alt.z;
        moved = altMoved;
        finalYawX = sx;
        finalYawZ = sz;
      }
    }

    entity.x = finalX;
    entity.z = finalZ;
    entity.yaw = lerpAngle(entity.yaw, Math.atan2(finalYawX, finalYawZ), 1 - Math.exp(-7 * dt));
    return { moved, blocked: moved < step * 0.35 };
  }

  _updateNPCs(dt, elapsed, fx, fz) {
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (npc.bubbleTimer > 0) {
        npc.bubbleTimer -= dt;
        if (npc.bubbleTimer <= 0) {
          npc.bubbleTimer = 0;
          npc.bubbleText = '';
        }
      }

      // Respect KO flag from combat.js: leave mesh transform/visibility/animations untouched while KO'd.
      if (npc.ko) continue;

      if (npc.venueCooldown > 0) npc.venueCooldown = Math.max(0, npc.venueCooldown - dt);

      if (npc.ring) {
        const pulse = 0.94 + Math.sin(elapsed * 2.6 + i * 1.4) * 0.08;
        npc.ring.scale.setScalar(pulse);
        npc.ring.material.opacity = 0.52 + Math.sin(elapsed * 2.6 + i * 1.4) * 0.2;
      }

      const dxP = fx - npc.x;
      const dzP = fz - npc.z;
      const d2P = dxP * dxP + dzP * dzP;
      const distP = Math.sqrt(d2P);
      let moving = false;

      if (distP < 9.5) {
        npc.strolling = false;
        npc.strollTimer = Math.max(npc.strollTimer, 2.5);
        const faceYaw = Math.atan2(dxP, dzP);
        npc.yaw = lerpAngle(npc.yaw, faceYaw, 1 - Math.exp(-5.0 * dt));
      } else if (distP < 260) {
        const tv = npc.dqn?.targetVenue;
        const hasValidVenue =
          distP > 18 &&
          npc.venueCooldown <= 0 &&
          tv &&
          Number.isFinite(tv.x) &&
          Number.isFinite(tv.z) &&
          ((tv.x - npc.anchorX) ** 2 + (tv.z - npc.anchorZ) ** 2) <= 140 * 140;

        if (hasValidVenue) {
          npc.strolling = false;
          const tx = tv.x - npc.x;
          const tz = tv.z - npc.z;
          const td = Math.hypot(tx, tz);
          if (td > 3.2) {
            const step = Math.min(td, npc.walkSpeed * 0.95 * dt);
            const res = this._stepWithWallSlide(npc, tx, tz, step, 0.55, dt);
            if (res.blocked) {
              npc.stuckTimer = (npc.stuckTimer || 0) + dt;
              if (npc.stuckTimer > 2.2) {
                npc.stuckTimer = 0;
                npc.venueCooldown = 8.0;
              }
            } else {
              npc.stuckTimer = 0;
              moving = true;
            }
          } else {
            npc.stuckTimer = 0;
          }
        } else {
          npc.strollTimer -= dt;
          if (!npc.strolling && npc.strollTimer <= 0) {
            const ang = Math.random() * Math.PI * 2;
            const r = 1.6 + Math.random() * 3.8;
            const tgt = this._resolveCircle(npc.anchorX + Math.cos(ang) * r, npc.anchorZ + Math.sin(ang) * r, 0.55);
            npc.targetX = tgt.x;
            npc.targetZ = tgt.z;
            npc.strolling = true;
            npc.strollTimer = 4 + Math.random() * 5;
          }
          if (npc.strolling) {
            const tx = npc.targetX - npc.x;
            const tz = npc.targetZ - npc.z;
            const td = Math.hypot(tx, tz);
            if (td < 0.35 || npc.strollTimer <= 0) {
              npc.strolling = false;
              npc.strollTimer = 5 + Math.random() * 7;
            } else {
              const step = Math.min(td, npc.walkSpeed * dt);
              const next = this._resolveCircle(npc.x + (tx / td) * step, npc.z + (tz / td) * step, 0.55);
              npc.x = next.x;
              npc.z = next.z;
              npc.yaw = lerpAngle(npc.yaw, Math.atan2(tx, tz), 1 - Math.exp(-6 * dt));
              moving = true;
            }
          } else if (distP < 18) {
            const faceYaw = Math.atan2(dxP, dzP);
            npc.yaw = lerpAngle(npc.yaw, faceYaw, 1 - Math.exp(-3.0 * dt));
          } else {
            npc.yaw = lerpAngle(npc.yaw, npc.baseYaw, 1 - Math.exp(-1.5 * dt));
          }
        }
      }

      npc.y = this._sampleGroundY(npc.x, npc.z);
      npc.mesh.position.set(npc.x, npc.y, npc.z);
      npc.mesh.rotation.y = npc.yaw;

      npc.pendingAnimDt = Math.min((npc.pendingAnimDt || 0) + dt, 0.5);
      if (d2P < 260 * 260 && this._isInView(npc.x, npc.y, npc.z, 2.6)) {
        const shouldStep = d2P <= 4900 || (d2P <= 22500 ? ((this._pedFrame + i) & 1) === 0 : ((this._pedFrame + i) & 3) === 0);
        if (shouldStep) {
          const animDt = npc.pendingAnimDt;
          npc.pendingAnimDt = 0;
          if (npc.mixer) {
            this._setAnimState(npc, moving ? 'walk' : 'idle', 0.28);
            if (moving && npc.actions.walk) npc.actions.walk.timeScale = 0.92;
            npc.mixer.update(animDt);
          } else {
            this._animateFallback(npc, animDt, moving ? 0.85 : 0);
          }
          if (npc.isProcedural && !npc.fallbackParts && npc.model) {
            if (moving) {
              npc.stridePhase += animDt * 5.8;
              npc.model.position.y = npc.baseY + Math.abs(Math.sin(npc.stridePhase)) * 0.018;
            } else {
              npc.model.position.y = npc.baseY;
            }
          }
        }
      }
    }
  }

  _updatePedestrians(dt, fx, fz) {
    this._pedFrame++;
    const r2Recycle = PED_RECYCLE_RADIUS * PED_RECYCLE_RADIUS;

    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i];
      // Respect KO flag from combat.js: skip movement, recycling, transform, and animations until respawned.
      if (ped.ko) continue;

      if (ped.venueCooldown > 0) ped.venueCooldown = Math.max(0, ped.venueCooldown - dt);

      const dx = ped.x - fx;
      const dz = ped.z - fz;
      const d2 = dx * dx + dz * dz;

      // Always recycle distant pedestrians BEFORE the targetVenue branch so none stall far out of bounds.
      if (d2 > r2Recycle) {
        ped.stuckTimer = 0;
        this._placePedOnSidewalk(ped, fx, fz, false);
        continue;
      }

      let animState = 'walk';
      let fallbackAmp = 0.9;
      let doBob = true;

      if (ped.venueCooldown <= 0 && ped.dqn?.targetVenue && Number.isFinite(ped.dqn.targetVenue.x) && Number.isFinite(ped.dqn.targetVenue.z)) {
        const tv = ped.dqn.targetVenue;
        const tvD2 = (tv.x - fx) ** 2 + (tv.z - fz) ** 2;
        if (tvD2 < 460 * 460) {
          const tx = tv.x - ped.x;
          const tz = tv.z - ped.z;
          const td = Math.hypot(tx, tz);
          if (td > 3.2) {
            const step = Math.min(td, ped.speed * 1.15 * dt);
            const res = this._stepWithWallSlide(ped, tx, tz, step, 0.35, dt);
            ped.arrived = false;
            if (res.blocked) {
              ped.stuckTimer = (ped.stuckTimer || 0) + dt;
              if (ped.stuckTimer > 1.8) {
                ped.stuckTimer = 0;
                ped.venueCooldown = 8.0;
                if (!ped.lane) {
                  this._placePedOnSidewalk(ped, fx, fz, false);
                  continue;
                }
              }
            } else {
              ped.stuckTimer = 0;
            }
          } else {
            ped.arrived = true;
            ped.stuckTimer = 0;
          }
          animState = ped.arrived ? 'idle' : 'walk';
          fallbackAmp = ped.arrived ? 0 : 0.9;
          doBob = false;
        } else {
          this._movePedOnSidewalk(ped, dt, fx, fz);
        }
      } else {
        this._movePedOnSidewalk(ped, dt, fx, fz);
      }

      ped.y = this._sampleGroundY(ped.x, ped.z);
      ped.mesh.position.set(ped.x, ped.y, ped.z);
      ped.mesh.rotation.y = ped.yaw;

      // Frustum cull + distance-strided AnimationMixer updates (accumulate & flush pendingAnimDt).
      ped.pendingAnimDt = Math.min((ped.pendingAnimDt || 0) + dt, 0.5);
      if (this._isInView(ped.x, ped.y, ped.z, 2.2)) {
        const shouldStepAnim = d2 <= 4900
          ? true
          : d2 <= 22500
            ? ((this._pedFrame + i) & 1) === 0
            : ((this._pedFrame + i) & 3) === 0;
        if (shouldStepAnim) {
          const animDt = ped.pendingAnimDt;
          ped.pendingAnimDt = 0;
          if (ped.mixer) {
            this._setAnimState(ped, animState, 0.25);
            ped.mixer.update(animDt);
          } else {
            this._animateFallback(ped, animDt, fallbackAmp);
          }
          if (doBob && ped.isProcedural && !ped.fallbackParts && ped.model) {
            ped.stridePhase += animDt * (ped.speed * 4.2);
            ped.model.position.y = ped.baseY + Math.abs(Math.sin(ped.stridePhase)) * 0.018;
          }
        }
      }
    }
  }

  _movePedOnSidewalk(ped, dt, fx, fz) {
    if (ped.lane) {
      ped.distAlong += ped.dir * ped.speed * dt;
      if (ped.distAlong > ped.lane.len - 1.5) {
        ped.distAlong = ped.lane.len - 1.5;
        ped.dir = -1;
      } else if (ped.distAlong < 1.5) {
        ped.distAlong = 1.5;
        ped.dir = 1;
      }
      const rx = ped.lane.ax + ped.lane.dx * ped.distAlong + ped.lane.nx * ped.sideOffset;
      const rz = ped.lane.az + ped.lane.dz * ped.distAlong + ped.lane.nz * ped.sideOffset;
      const prevX = ped.x;
      const prevZ = ped.z;
      const next = this._resolveCircle(rx, rz, 0.35);
      const moved = Math.hypot(next.x - prevX, next.z - prevZ);
      ped.x = next.x;
      ped.z = next.z;
      if (moved < ped.speed * dt * 0.2) {
        ped.stuckTimer = (ped.stuckTimer || 0) + dt;
        if (ped.stuckTimer > 2.4) {
          ped.stuckTimer = 0;
          this._placePedOnSidewalk(ped, fx, fz, false);
          return;
        }
        if (ped.stuckTimer > 1.2) {
          ped.dir = -ped.dir;
        }
      } else {
        ped.stuckTimer = 0;
      }
      const targetYaw = Math.atan2(ped.lane.dx * ped.dir, ped.lane.dz * ped.dir);
      ped.yaw = lerpAngle(ped.yaw, targetYaw, 1 - Math.exp(-8 * dt));
    } else {
      const step = ped.speed * dt;
      const nextX = ped.x + Math.sin(ped.yaw) * step;
      const nextZ = ped.z + Math.cos(ped.yaw) * step;
      const next = this._resolveCircle(nextX, nextZ, 0.35);
      const blocked = Math.hypot(next.x - nextX, next.z - nextZ) > 0.02;
      ped.x = next.x;
      ped.z = next.z;
      if (blocked) {
        ped.yaw += Math.PI * 0.6;
      }
    }
  }

  update(dt, elapsed, inCar, input, camYaw, focusPos) {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
    const safeElapsed = Number.isFinite(elapsed) ? elapsed : 0;

    this._updatePlayer(safeDt, !!inCar, input, camYaw);

    const fx = Number.isFinite(focusPos?.x) ? focusPos.x : this.player.x;
    const fz = Number.isFinite(focusPos?.z) ? focusPos.z : this.player.z;

    this._dqnPollTimer += safeDt;
    if (this._dqnPollTimer >= this._dqnBackoff) {
      this._dqnPollTimer = 0;
      void this.pollDqnWorld();
    }

    this._updateNPCs(safeDt, safeElapsed, fx, fz);
    this._updatePedestrians(safeDt, fx, fz);
  }

  getPlayer() {
    return {
      x: this.player.x,
      y: this.player.y,
      z: this.player.z,
      yaw: this.player.yaw,
      speed: this.player.speed,
      mesh: this.player.mesh,
    };
  }

  placePlayer(x, z, yaw) {
    const pos = this._resolveCircle(x, z, PLAYER_RADIUS);
    this.player.x = pos.x;
    this.player.z = pos.z;
    this.player.y = this._sampleGroundY(pos.x, pos.z);
    if (Number.isFinite(yaw)) this.player.yaw = yaw;
    this.player.vx = 0;
    this.player.vz = 0;
    this.player.speed = 0;
    if (this.player.mesh) {
      this.player.mesh.position.set(this.player.x, this.player.y, this.player.z);
      this.player.mesh.rotation.y = this.player.yaw;
    }
    this._setAnimState(this.player, 'idle', 0.1);
  }

  getNearestNPC(x, z, maxDist = 14) {
    let best = null;
    let bestD2 = maxDist * maxDist;
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      const d2 = (npc.x - x) ** 2 + (npc.z - z) ** 2;
      if (d2 <= bestD2) {
        bestD2 = d2;
        best = npc;
      }
    }
    return best;
  }

  getNPCs() {
    return this.npcs;
  }

  getPedestrians() {
    return this.pedestrians;
  }

  scatterNear(x, z, radius = 16) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || radius <= 0) return 0;
    const r2 = radius * radius;
    let scattered = 0;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i];
      if (!ped || ped.ko || ped.mesh?.visible === false) continue;
      const dx = ped.x - x;
      const dz = ped.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 > r2) continue;
      const dist = Math.sqrt(d2);
      // Push sideways/away from horn source, picking a deterministic side when directly centered.
      let nx = dist > 0.05 ? dx / dist : (i % 2 === 0 ? 1 : -1);
      let nz = dist > 0.05 ? dz / dist : 0;
      const push = 2.0 + (1 - dist / radius) * 2.2;
      const next = this._resolveCircle(ped.x + nx * push, ped.z + nz * push, 0.35);
      ped.x = next.x;
      ped.z = next.z;
      ped.y = this._sampleGroundY(ped.x, ped.z);
      ped.yaw = Math.atan2(nx, nz);
      if (ped.mesh) {
        ped.mesh.position.set(ped.x, ped.y, ped.z);
        ped.mesh.rotation.y = ped.yaw;
      }
      scattered++;
    }
    return scattered;
  }

  setNPCBubble(id, text, mood) {
    const key = String(id || '').toLowerCase();
    const npc = this.npcs.find((n) => n.id === key || n.name.toLowerCase() === key);
    if (!npc) return;
    const clean = String(text || '').trim();
    npc.bubbleText = clean.length > 72 ? `${clean.slice(0, 69)}…` : clean;
    npc.bubbleTimer = clean ? 14 : 0;
    if (mood) npc.mood = String(mood);
    if (npc._labelDot) {
      const mc = moodColor(npc.mood, npc.color);
      npc._labelDot.style.background = mc;
      npc._labelDot.style.boxShadow = `0 0 6px ${mc}`;
      if (npc._labelCache) npc._labelCache.mc = mc;
    }
  }

  updateLabels(camera, w, h) {
    if (!camera || !this._labelContainer) return;
    // Update camera frustum for animation culling on offscreen characters.
    camera.updateMatrixWorld();
    this._projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this._frustum.setFromProjectionMatrix(this._projScreenMatrix);
    this._hasFrustum = true;

    const width = Number.isFinite(w) && w > 0 ? w : window.innerWidth;
    const height = Number.isFinite(h) && h > 0 ? h : window.innerHeight;
    const camPos = camera.position;
    const labelMaxD2 = LABEL_MAX_DIST * LABEL_MAX_DIST;
    const citMaxD2 = CITIZEN_LABEL_MAX_DIST * CITIZEN_LABEL_MAX_DIST;

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      const el = npc.labelEl;
      if (!el) continue;
      const cache = npc._labelCache;

      const ddx = npc.x - camPos.x;
      const ddy = npc.y - camPos.y;
      const ddz = npc.z - camPos.z;
      const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
      if (d2 > labelMaxD2) {
        if (cache.disp !== 'none') {
          el.style.display = 'none';
          cache.disp = 'none';
        }
        continue;
      }

      _vProj.set(npc.x, npc.y + npc.height + 0.42, npc.z).project(camera);
      if (_vProj.z < -1 || _vProj.z > 1) {
        if (cache.disp !== 'none') {
          el.style.display = 'none';
          cache.disp = 'none';
        }
        continue;
      }

      const sx = (_vProj.x * 0.5 + 0.5) * width;
      const sy = (-_vProj.y * 0.5 + 0.5) * height;

      const offscreen = sx < 24 || sx > width - 24 || sy < 24 || sy > height - 24;
      const behindTL = sx < 336 && sy < 220;
      const behindTR = sx > width - 480 && sy < 120;
      const behindBL = sx < 214 && sy > height - 214;
      const behindBR = sx > width - 252 && sy > height - 140;

      if (offscreen || behindTL || behindTR || behindBL || behindBR) {
        if (cache.disp !== 'none') {
          el.style.display = 'none';
          cache.disp = 'none';
        }
        continue;
      }

      const dist = Math.sqrt(d2);
      const mc = moodColor(npc.mood, npc.color);
      if (npc._labelDot && cache.mc !== mc) {
        npc._labelDot.style.background = mc;
        npc._labelDot.style.boxShadow = `0 0 6px ${mc}`;
        cache.mc = mc;
      }
      if (npc._labelText) {
        let nextTxt = '';
        let nextDisp = 'none';
        let nextCol = '';
        if (npc.bubbleText) {
          nextTxt = npc.bubbleText;
          nextDisp = 'inline';
          nextCol = '#f8fafc';
        } else if (dist < 42 && npc.dqn?.actionLabel) {
          nextTxt = `${npc.dqn.actionLabel} · $${Math.round(npc.dqn.money)}`;
          nextDisp = 'inline';
          nextCol = '#7de8ff';
        } else if (dist < 38 && npc.mood) {
          nextTxt = npc.mood;
          nextDisp = 'inline';
          nextCol = '#b6c4e0';
        }
        if (cache.txtDisp !== nextDisp) {
          npc._labelText.style.display = nextDisp;
          cache.txtDisp = nextDisp;
        }
        if (nextDisp !== 'none') {
          if (cache.txt !== nextTxt) {
            npc._labelText.textContent = nextTxt;
            cache.txt = nextTxt;
          }
          if (cache.txtCol !== nextCol) {
            npc._labelText.style.color = nextCol;
            cache.txtCol = nextCol;
          }
        }
      }

      if (cache.disp !== 'flex') {
        el.style.display = 'flex';
        cache.disp = 'flex';
      }
      const rx = Math.round(sx);
      const ry = Math.round(sy);
      if (cache.x !== rx || cache.y !== ry) {
        el.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -100%)`;
        cache.x = rx;
        cache.y = ry;
      }
      const op = dist < 70 ? '1' : clamp(1 - (dist - 70) / 85, 0.45, 1).toFixed(2);
      if (cache.op !== op) {
        el.style.opacity = op;
        cache.op = op;
      }
    }

    // Nearby Free-Guy glasses pills for live DQN walking citizens (reusing _nearPeds array).
    if (this._citizenLabelEls.length) {
      const near = this._nearPeds;
      near.length = 0;
      for (let i = 0; i < this.pedestrians.length; i++) {
        const ped = this.pedestrians[i];
        if (!ped.dqn || ped.ko) continue;
        const ddx = ped.x - camPos.x;
        const ddy = ped.y - camPos.y;
        const ddz = ped.z - camPos.z;
        const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
        if (d2 <= citMaxD2) {
          ped._camDist2 = d2;
          near.push(ped);
        }
      }
      near.sort((a, b) => a._camDist2 - b._camDist2);
      let shown = 0;
      for (let i = 0; i < near.length && shown < this._citizenLabelEls.length; i++) {
        const ped = near[i];
        _vProj.set(ped.x, ped.y + ped.height + 0.34, ped.z).project(camera);
        if (_vProj.z < -1 || _vProj.z > 1) continue;
        const sx = (_vProj.x * 0.5 + 0.5) * width;
        const sy = (-_vProj.y * 0.5 + 0.5) * height;
        if (sx < 60 || sx > width - 290 || sy < 50 || sy > height - 90) continue;
        const dist = Math.sqrt(ped._camDist2);
        const slot = this._citizenLabelEls[shown++];
        const c = slot.cache;
        const nmTxt = ped.dqn.name;
        const actTxt = ped.dqn.actionLabel;
        if (c.nm !== nmTxt) {
          slot.nm.textContent = nmTxt;
          c.nm = nmTxt;
        }
        if (c.act !== actTxt) {
          slot.act.textContent = actTxt;
          c.act = actTxt;
        }
        const rx = Math.round(sx);
        const ry = Math.round(sy);
        if (c.x !== rx || c.y !== ry) {
          slot.el.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -100%)`;
          c.x = rx;
          c.y = ry;
        }
        const op = clamp(1 - (dist - 18) / 22, 0.45, 0.94).toFixed(2);
        if (c.op !== op) {
          slot.el.style.opacity = op;
          c.op = op;
        }
        if (c.disp !== 'flex') {
          slot.el.style.display = 'flex';
          c.disp = 'flex';
        }
      }
      for (let i = shown; i < this._citizenLabelEls.length; i++) {
        const slot = this._citizenLabelEls[i];
        if (slot.cache.disp !== 'none') {
          slot.el.style.display = 'none';
          slot.cache.disp = 'none';
        }
      }
    }
  }

  dispose() {
    this._clearPrevious();
    this._shadowGeo.dispose();
    this._shadowMat.map?.dispose();
    this._shadowMat.dispose();
    this._ringGeo.dispose();
    this.scene.remove(this.rootGroup);
  }
}
