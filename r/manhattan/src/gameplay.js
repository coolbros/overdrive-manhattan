// Free Guy Gameplay Loop System for Overdrive: Manhattan Edition
// Handles player survival/RPG stats, spinning golden Free-City coins,
// Free-Guy Cyan Glasses discovery mode, 3D waypoint beacon, contextual
// Manhattan venue interactions, venue directory, and good-deed scoring.

import * as THREE from 'three';
import { LANDMARKS, latLonToWorld } from './config.js';

const SUBWAY_HUBS = [
  'timesSquare',
  'wallStreet',
  'centralPark',
  'brooklynBridge',
  'soho',
  'empireState',
];

const VENUE_FALLBACK_COLORS = {
  grocery: '#27a85e',
  bodega: '#16a34a',
  bakery: '#ea580c',
  cafe: '#1fb5ad',
  diner: '#f59e0b',
  pizza: '#e84a43',
  restaurant: '#f97316',
  office: '#3b82f6',
  bank: '#2563eb',
  pharmacy: '#dc2626',
  park: '#22c55e',
  subway: '#10b981',
  hotel: '#0ea5e9',
  retail: '#ec4899',
  apartment: '#6366f1',
};

const VENUE_PAYOUT_COOLDOWN_SECS = 60.0; // free rewards (shifts, bank bonus, rest) per venue
const COIN_COLLECT_RADIUS = 3.6;
const COIN_RESPAWN_SECS = 45.0;
const WAYPOINT_ARRIVE_RADIUS = 15.0;
const WAYPOINT_BEAM_HEIGHT = 120.0;

// 36 curated Manhattan sidewalk/plaza coin placements (6 per iconic district).
// Times Square coins lead directly down Broadway ahead of the spawn car (-Z).
const COIN_DEFS = [
  // Times Square (6)
  { district: 'Times Square', x: 1.5, z: -18, value: 25 },
  { district: 'Times Square', x: -4.0, z: -42, value: 50 },
  { district: 'Times Square', x: 14.0, z: -72, value: 25 },
  { district: 'Times Square', x: 34.0, z: -112, value: 50 },
  { district: 'Times Square', x: -12.0, z: 24, value: 25 },
  { district: 'Times Square', x: 26.0, z: 18, value: 25 },

  // Midtown (6)
  { district: 'Midtown', lat: 40.7536, lon: -73.9832, value: 50 }, // Bryant Park
  { district: 'Midtown', lat: 40.7495, lon: -73.9866, value: 25 }, // Herald Square
  { district: 'Midtown', lat: 40.7484, lon: -73.9857, value: 50 }, // Empire State / 34th St
  { district: 'Midtown', lat: 40.7527, lon: -73.9772, value: 25 }, // Grand Central
  { district: 'Midtown', lat: 40.7587, lon: -73.9787, value: 25 }, // Rockefeller Plaza
  { district: 'Midtown', lat: 40.7581, lon: -73.9885, value: 25 }, // 44th & 8th Ave

  // Central Park South (6)
  { district: 'Central Park South', lat: 40.7681, lon: -73.9819, value: 50 }, // Columbus Circle
  { district: 'Central Park South', lat: 40.7662, lon: -73.9794, value: 25 }, // CPS & 7th Ave
  { district: 'Central Park South', lat: 40.7652, lon: -73.9765, value: 25 }, // CPS & 6th Ave
  { district: 'Central Park South', lat: 40.7644, lon: -73.9733, value: 50 }, // Grand Army Plaza
  { district: 'Central Park South', lat: 40.7695, lon: -73.9775, value: 25 }, // Central Park South Meadow
  { district: 'Central Park South', lat: 40.7694, lon: -73.9812, value: 25 }, // CPW & 61st St

  // SoHo (6)
  { district: 'SoHo', lat: 40.72363, lon: -74.0036, value: 50 }, // SoHo Garage District
  { district: 'SoHo', lat: 40.7244, lon: -74.0021, value: 25 },  // Spring St & W Broadway
  { district: 'SoHo', lat: 40.7229, lon: -74.0005, value: 25 },  // Mercer St
  { district: 'SoHo', lat: 40.7219, lon: -74.0004, value: 50 },  // Broome St & Broadway
  { district: 'SoHo', lat: 40.7242, lon: -73.9988, value: 25 },  // Prince St & Mercer
  { district: 'SoHo', lat: 40.7212, lon: -74.0046, value: 25 },  // Canal St & W Broadway

  // Brooklyn Bridge (6)
  { district: 'Brooklyn Bridge', lat: 40.70883, lon: -73.99836, value: 50 }, // Approach Plaza
  { district: 'Brooklyn Bridge', lat: 40.7106, lon: -74.0018, value: 25 },   // Walkway Entry
  { district: 'Brooklyn Bridge', lat: 40.7115, lon: -74.0042, value: 25 },   // Park Row
  { district: 'Brooklyn Bridge', lat: 40.7127, lon: -74.0052, value: 50 },   // City Hall East
  { district: 'Brooklyn Bridge', lat: 40.7094, lon: -74.0002, value: 25 },   // Pearl & Frankfort
  { district: 'Brooklyn Bridge', lat: 40.7079, lon: -73.9994, value: 25 },   // Water St Overpass

  // Wall St / FiDi (6)
  { district: 'Wall St', lat: 40.70695, lon: -74.01135, value: 50 }, // Free City Bank HQ
  { district: 'Wall St', lat: 40.7076, lon: -74.0118, value: 25 },   // Wall St & Broadway
  { district: 'Wall St', lat: 40.7055, lon: -74.0134, value: 25 },   // Bowling Green
  { district: 'Wall St', lat: 40.7097, lon: -74.0099, value: 25 },   // Fulton & Broadway
  { district: 'Wall St', lat: 40.7034, lon: -74.0155, value: 50 },   // Battery Park Waterfront
  { district: 'Wall St', lat: 40.7091, lon: -74.0113, value: 25 },   // Liberty Plaza
];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function getVenueCoords(venue) {
  const vx = Number(venue?.sidewalkX ?? venue?.x);
  const vz = Number(venue?.sidewalkZ ?? venue?.z);
  if (!Number.isFinite(vx) || !Number.isFinite(vz)) return null;
  return { x: vx, z: vz };
}

function describeVenueAction(venue) {
  const name = venue?.name || 'Manhattan Venue';
  const type = String(venue?.type || '').toLowerCase();

  if (type === 'grocery' || type === 'bodega' || type === 'bakery') {
    return {
      actionType: 'buy',
      cost: 10,
      label: `Buy groceries at ${name}`,
      desc: '+4 Food · +12 Energy · +10 XP',
    };
  }
  if (type === 'cafe' || type === 'diner' || type === 'pizza' || type === 'restaurant') {
    return {
      actionType: 'coffee',
      cost: 8,
      label: `Grab bite/coffee at ${name}`,
      desc: '+3 Food · +24 Energy · +10 XP',
    };
  }
  if (type === 'office') {
    return {
      actionType: 'work',
      cost: 0,
      label: `Work shift at ${name}`,
      desc: '+$65 · -1.5 Food · -16 Energy · +25 XP',
    };
  }
  if (type === 'bank') {
    return {
      actionType: 'bank',
      cost: 0,
      label: `Run teller bonus at ${name}`,
      desc: '+$85 · -1.0 Food · -10 Energy · +30 XP',
    };
  }
  if (type === 'pharmacy') {
    return {
      actionType: 'heal',
      cost: 15,
      label: `Pick up medkit at ${name}`,
      desc: 'HP 10/10 · +12 XP',
    };
  }
  if (type === 'park') {
    return {
      actionType: 'rest',
      cost: 0,
      label: `Recharge at ${name}`,
      desc: '+32 Energy · +2 HP · +8 XP',
    };
  }
  if (type === 'subway') {
    return {
      actionType: 'subway',
      cost: 0,
      label: `Subway hub: ${name}`,
      desc: 'Fast-travel to next hub · +5 XP',
    };
  }
  return {
    actionType: 'visit',
    cost: 0,
    label: `Visit ${name}`,
    desc: '+10 Energy · +5 XP',
  };
}

export class GameplaySystem {
  constructor(scene, world, characters) {
    this.scene = scene;
    this.world = world;
    this.characters = characters;

    this.stats = {
      cash: 1250,
      food: 8,
      maxFood: 12,
      energy: 92,
      maxEnergy: 100,
      health: 10,
      maxHealth: 10,
      xp: 0,
      level: 1,
      nextLevelXp: 100,
      goodGuyScore: 0,
      coinsCollected: 0,
      glassesMode: false,
    };

    this._groundY = Number(this.world?.getGroundY?.() ?? 0.30);
    this._subwayCursor = 0;
    this._venueReadyAt = new Map(); // venue id -> _elapsed time when it pays out again
    this._lastFx = null;
    this._lastFz = null;
    this._elapsed = 0;

    // Shared geometries/materials (lightweight, zero point lights)
    this._coinGroup = new THREE.Group();
    this._coinGroup.name = 'free_city_coins';
    this.scene.add(this._coinGroup);

    this._coinGeo = new THREE.CylinderGeometry(0.68, 0.68, 0.14, 18);
    this._coinGeo.rotateZ(Math.PI / 2);

    this._coinRimGeo = new THREE.TorusGeometry(0.66, 0.072, 8, 18);
    this._coinRimGeo.rotateY(Math.PI / 2);

    this._coinMat = new THREE.MeshStandardMaterial({
      color: 0xffd54a,
      emissive: 0xffb300,
      emissiveIntensity: 0.72,
      metalness: 0.9,
      roughness: 0.18,
    });

    this._coinBonusMat = new THREE.MeshStandardMaterial({
      color: 0xffe875,
      emissive: 0xffcc22,
      emissiveIntensity: 0.95,
      metalness: 0.94,
      roughness: 0.14,
    });

    this._coinHaloGeo = new THREE.TorusGeometry(1.06, 0.065, 6, 20);
    this._coinHaloMat = new THREE.MeshBasicMaterial({
      color: 0x35f5ff,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    this._coinBeaconGeo = new THREE.CylinderGeometry(0.08, 0.28, 11.5, 8, 1, true);
    this._coinBeaconGeo.translate(0, 5.75, 0);
    this._coinBeaconMat = new THREE.MeshBasicMaterial({
      color: 0x3df6ff,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    this.coins = [];
    this._buildCoins();

    // 3D Waypoint Beacon
    this._waypoint = null;
    this._waypointGroup = new THREE.Group();
    this._waypointGroup.name = 'free_city_waypoint';
    this._waypointGroup.visible = false;
    this.scene.add(this._waypointGroup);

    this._wpBeamOuterGeo = new THREE.CylinderGeometry(0.95, 1.35, WAYPOINT_BEAM_HEIGHT, 18, 1, true);
    this._wpBeamOuterGeo.translate(0, WAYPOINT_BEAM_HEIGHT * 0.5, 0);
    this._wpBeamOuterMat = new THREE.MeshBasicMaterial({
      color: 0x29ecff,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this._wpBeamOuter = new THREE.Mesh(this._wpBeamOuterGeo, this._wpBeamOuterMat);
    this._wpBeamOuter.frustumCulled = false;

    this._wpBeamInnerGeo = new THREE.CylinderGeometry(0.24, 0.36, WAYPOINT_BEAM_HEIGHT, 12, 1, true);
    this._wpBeamInnerGeo.translate(0, WAYPOINT_BEAM_HEIGHT * 0.5, 0);
    this._wpBeamInnerMat = new THREE.MeshBasicMaterial({
      color: 0x8efaff,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this._wpBeamInner = new THREE.Mesh(this._wpBeamInnerGeo, this._wpBeamInnerMat);
    this._wpBeamInner.frustumCulled = false;

    this._wpRingOuterGeo = new THREE.RingGeometry(2.7, 3.45, 32);
    this._wpRingOuterGeo.rotateX(-Math.PI / 2);
    this._wpRingOuterMat = new THREE.MeshBasicMaterial({
      color: 0x29ecff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this._wpRingOuter = new THREE.Mesh(this._wpRingOuterGeo, this._wpRingOuterMat);

    this._wpRingInnerGeo = new THREE.RingGeometry(1.05, 1.48, 24);
    this._wpRingInnerGeo.rotateX(-Math.PI / 2);
    this._wpRingInnerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this._wpRingInner = new THREE.Mesh(this._wpRingInnerGeo, this._wpRingInnerMat);

    this._waypointGroup.add(
      this._wpBeamOuter,
      this._wpBeamInner,
      this._wpRingOuter,
      this._wpRingInner,
    );

    this._applyGlassesVisuals();
  }

  _safeResolve(x, z, radius = 1.2) {
    if (this.world?.resolveCircle) {
      const res = this.world.resolveCircle(x, z, radius);
      if (res && Number.isFinite(res.x) && Number.isFinite(res.z)) {
        return { x: res.x, z: res.z };
      }
    }
    return { x, z };
  }

  _buildCoins() {
    const baseY = this._groundY + 1.05;
    const placed = [];

    for (let i = 0; i < COIN_DEFS.length; i++) {
      const def = COIN_DEFS[i];
      let rawX = def.x;
      let rawZ = def.z;
      if (!Number.isFinite(rawX) || !Number.isFinite(rawZ)) {
        const pt = latLonToWorld(def.lat, def.lon);
        rawX = pt.x;
        rawZ = pt.z;
      }

      let pos = this._safeResolve(rawX, rawZ, 1.2);
      // Avoid stacking two coins within 9m after collider ejection
      for (let attempt = 0; attempt < 4; attempt++) {
        const tooClose = placed.some((p) => Math.hypot(p.x - pos.x, p.z - pos.z) < 9.0);
        if (!tooClose) break;
        const ang = (i * 2.39996 + attempt * 1.57);
        pos = this._safeResolve(pos.x + Math.cos(ang) * 10.5, pos.z + Math.sin(ang) * 10.5, 1.2);
      }
      placed.push(pos);

      const isBonus = def.value >= 50;
      const baseScale = isBonus ? 1.12 : 1.0;

      const root = new THREE.Group();
      root.position.set(pos.x, baseY, pos.z);
      root.scale.setScalar(baseScale);

      const disc = new THREE.Mesh(this._coinGeo, isBonus ? this._coinBonusMat : this._coinMat);
      const rim = new THREE.Mesh(this._coinRimGeo, isBonus ? this._coinMat : this._coinBonusMat);

      const halo = new THREE.Mesh(this._coinHaloGeo, this._coinHaloMat);
      halo.rotation.y = Math.PI * 0.5;
      halo.visible = false;

      const beacon = new THREE.Mesh(this._coinBeaconGeo, this._coinBeaconMat);
      beacon.visible = false;

      root.add(disc, rim, halo, beacon);
      this._coinGroup.add(root);

      this.coins.push({
        id: `coin_${i}`,
        district: def.district,
        value: def.value,
        isBonus,
        baseScale,
        x: pos.x,
        z: pos.z,
        baseY,
        phase: (i * 0.71) % (Math.PI * 2),
        active: true,
        respawnAt: 0,
        spawnPopAt: -10,
        mesh: root,
        halo,
        beacon,
      });
    }
  }

  _applyGlassesVisuals() {
    const on = Boolean(this.stats.glassesMode);
    this._coinMat.emissiveIntensity = on ? 1.48 : 0.72;
    this._coinBonusMat.emissiveIntensity = on ? 1.75 : 0.95;
    this._coinHaloMat.opacity = on ? 0.86 : 0.0;
    this._coinBeaconMat.opacity = on ? 0.28 : 0.0;

    for (let i = 0; i < this.coins.length; i++) {
      const c = this.coins[i];
      c.halo.visible = on;
      c.beacon.visible = on;
      if (c.active) {
        c.mesh.scale.setScalar(c.baseScale * (on ? 1.38 : 1.0));
      }
    }
  }

  // --- RPG / Economy Helpers ---

  addXp(amount, reason = '') {
    const gain = Math.max(0, Number(amount) || 0);
    this.stats.xp += gain;
    let leveledUp = false;

    while (this.stats.xp >= this.stats.nextLevelXp) {
      this.stats.xp -= this.stats.nextLevelXp;
      this.stats.level += 1;
      this.stats.nextLevelXp = Math.round(this.stats.nextLevelXp * 1.35 + 25);
      // Level-up boost keeps momentum high
      this.stats.energy = Math.min(this.stats.maxEnergy, this.stats.energy + 25);
      this.stats.health = Math.min(this.stats.maxHealth, this.stats.health + 2);
      leveledUp = true;
    }

    return {
      leveledUp,
      level: this.stats.level,
      xp: this.stats.xp,
      nextLevelXp: this.stats.nextLevelXp,
      reason,
    };
  }

  addCash(amount) {
    const gain = Math.max(0, Number(amount) || 0);
    this.stats.cash = Math.round(this.stats.cash + gain);
    return this.stats.cash;
  }

  spendCash(amount) {
    const cost = Math.max(0, Number(amount) || 0);
    if (cost <= 0) return true;
    if (this.stats.cash < cost) return false;
    this.stats.cash = Math.round(this.stats.cash - cost);
    return true;
  }

  recordGoodDeed(points = 10, xp = 18) {
    this.stats.goodGuyScore += Math.max(0, Number(points) || 0);
    const lvl = this.addXp(xp, 'good_deed');
    return {
      leveledUp: lvl.leveledUp,
      level: lvl.level,
      goodGuyScore: this.stats.goodGuyScore,
    };
  }

  respawnPlayer() {
    this.stats.health = this.stats.maxHealth;
    this.stats.energy = this.stats.maxEnergy;
    this.stats.food = Math.max(this.stats.food, 4);
    const fee = Math.min(this.stats.cash, 50);
    this.stats.cash -= fee;
    return { health: this.stats.health, fee };
  }

  toggleGlassesMode() {
    this.stats.glassesMode = !this.stats.glassesMode;
    this._applyGlassesVisuals();
    return this.stats.glassesMode;
  }

  // --- 3D Waypoint Beacon ---

  setWaypoint(x, z, label = 'Waypoint', color = 0x29ecff) {
    const wx = Number(x);
    const wz = Number(z);
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return null;

    const col = new THREE.Color(color);
    this._wpBeamOuterMat.color.copy(col);
    this._wpBeamInnerMat.color.copy(col).lerp(new THREE.Color(0xffffff), 0.55);
    this._wpRingOuterMat.color.copy(col);

    this._waypointGroup.position.set(wx, 0, wz);
    this._wpBeamOuter.position.y = this._groundY;
    this._wpBeamInner.position.y = this._groundY;
    this._wpRingOuter.position.y = 0.35;
    this._wpRingInner.position.y = 0.35;
    this._waypointGroup.visible = true;

    this._waypoint = {
      x: wx,
      z: wz,
      label: String(label || 'Waypoint'),
      color: `#${col.getHexString()}`,
    };
    return this.getWaypoint();
  }

  clearWaypoint() {
    this._waypoint = null;
    if (this._waypointGroup) {
      this._waypointGroup.visible = false;
    }
  }

  getWaypoint() {
    return this._waypoint ? { ...this._waypoint } : null;
  }

  // --- Venue Prompt, Interaction & Directory ---

  getNearbyVenuePrompt(x, z, maxDist = 26) {
    const venues = this.world?.venues || [];
    if (!venues.length || !Number.isFinite(x) || !Number.isFinite(z)) return null;

    let bestVenue = null;
    let bestDist = maxDist;

    for (let i = 0; i < venues.length; i++) {
      const v = venues[i];
      const pt = getVenueCoords(v);
      if (!pt) continue;
      const d = Math.hypot(pt.x - x, pt.z - z);
      if (d <= bestDist) {
        bestDist = d;
        bestVenue = v;
      }
    }

    if (!bestVenue) return null;
    const meta = describeVenueAction(bestVenue);
    return {
      venue: bestVenue,
      dist: bestDist,
      key: 'B',
      label: meta.label,
      cost: meta.cost,
      actionType: meta.actionType,
      desc: meta.desc,
    };
  }

  _postWorldAction(payload) {
    try {
      if (typeof fetch !== 'function') return;
      const req = fetch('/world-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (req && typeof req.catch === 'function') {
        req.catch(() => {});
      }
    } catch {
      // Offline fallback: silently ignore
    }
  }

  _pickNextSubwayHub(x, z) {
    for (let step = 0; step < SUBWAY_HUBS.length; step++) {
      const idx = (this._subwayCursor + step) % SUBWAY_HUBS.length;
      const key = SUBWAY_HUBS[idx];
      const lm = LANDMARKS[key];
      if (!lm) continue;
      const pt = latLonToWorld(lm.lat, lm.lon);
      if (Math.hypot(pt.x - x, pt.z - z) > 140 || step === SUBWAY_HUBS.length - 1) {
        this._subwayCursor = (idx + 1) % SUBWAY_HUBS.length;
        return key;
      }
    }
    this._subwayCursor = (this._subwayCursor + 1) % SUBWAY_HUBS.length;
    return SUBWAY_HUBS[this._subwayCursor];
  }

  async interactWithVenue(x, z) {
    const prompt = this.getNearbyVenuePrompt(x, z);
    if (!prompt) {
      return {
        ok: false,
        toast: 'Move closer to a Manhattan storefront [B]',
        soundType: 'error',
        leveledUp: false,
        level: this.stats.level,
        venue: null,
        subwayHub: null,
      };
    }

    const { venue, actionType, cost } = prompt;
    const name = venue.name || 'Venue';
    const s = this.stats;

    // Venues that charge nothing would otherwise be an endless source of cash and XP
    if (cost === 0 && actionType !== 'subway') {
      const venueKey = venue.id ?? name;
      const wait = Math.ceil((this._venueReadyAt.get(venueKey) ?? 0) - this._elapsed);
      if (wait > 0) {
        return {
          ok: false,
          toast: `${name} has nothing more for you yet. Come back in ${wait}s`,
          soundType: 'error',
          leveledUp: false,
          level: s.level,
          venue,
          subwayHub: null,
        };
      }
      this._venueReadyAt.set(venueKey, this._elapsed + VENUE_PAYOUT_COOLDOWN_SECS);
    }

    if ((actionType === 'buy' || actionType === 'coffee') && s.food >= s.maxFood && s.energy >= s.maxEnergy) {
      return {
        ok: false,
        toast: 'Already full on food & energy!',
        soundType: 'error',
        leveledUp: false,
        level: s.level,
        venue,
        subwayHub: null,
      };
    }

    if (actionType === 'heal' && s.health >= s.maxHealth) {
      return {
        ok: false,
        toast: 'Already at full HP!',
        soundType: 'error',
        leveledUp: false,
        level: s.level,
        venue,
        subwayHub: null,
      };
    }

    if (cost > 0 && !this.spendCash(cost)) {
      return {
        ok: false,
        toast: `Need $${cost} for ${name} — grab a coin or work a shift!`,
        soundType: 'error',
        leveledUp: false,
        level: s.level,
        venue,
        subwayHub: null,
      };
    }

    let toast = `Visited ${name}`;
    let soundType = 'chime';
    let xpGain = 5;
    let subwayHub = null;

    if (actionType === 'buy') {
      s.food = Math.min(s.maxFood, s.food + 4);
      s.energy = Math.min(s.maxEnergy, s.energy + 12);
      xpGain = 10;
      soundType = 'buy';
      toast = `Bought groceries at ${name} (+4 Food, +12 Energy, +10 XP)`;
      this._postWorldAction({ action: 'restock_food', venueId: venue.id, venueName: name, amount: cost });
    } else if (actionType === 'coffee') {
      s.food = Math.min(s.maxFood, s.food + 3);
      s.energy = Math.min(s.maxEnergy, s.energy + 24);
      xpGain = 10;
      soundType = 'coffee';
      toast = `Grabbed coffee & bite at ${name} (+3 Food, +24 Energy, +10 XP)`;
      this._postWorldAction({ action: 'player_buy', venueId: venue.id, venueName: name, amount: cost });
    } else if (actionType === 'work') {
      this.addCash(65);
      s.food = Math.max(0, s.food - 1.5);
      s.energy = Math.max(10, s.energy - 16);
      xpGain = 25;
      soundType = 'cash';
      toast = `Completed shift at ${name} (+$65, +25 XP)`;
      this._postWorldAction({ action: 'player_work', venueId: venue.id, venueName: name, amount: 65 });
    } else if (actionType === 'bank') {
      this.addCash(85);
      s.food = Math.max(0, s.food - 1.0);
      s.energy = Math.max(10, s.energy - 10);
      xpGain = 30;
      soundType = 'cash';
      toast = `Teller bonus at ${name} (+$85, +30 XP)`;
      this._postWorldAction({ action: 'player_work', venueId: venue.id, venueName: name, amount: 85 });
    } else if (actionType === 'heal') {
      s.health = s.maxHealth;
      xpGain = 12;
      soundType = 'heal';
      toast = `Medkit picked up at ${name} (HP 10/10, +12 XP)`;
      this._postWorldAction({ action: 'player_buy', venueId: venue.id, venueName: name, amount: cost });
    } else if (actionType === 'rest') {
      s.energy = Math.min(s.maxEnergy, s.energy + 32);
      s.health = Math.min(s.maxHealth, s.health + 2);
      xpGain = 8;
      soundType = 'rest';
      toast = `Recharged at ${name} (+32 Energy, +2 HP, +8 XP)`;
    } else if (actionType === 'subway') {
      subwayHub = this._pickNextSubwayHub(x, z);
      const hubName = LANDMARKS[subwayHub]?.name || subwayHub;
      xpGain = 5;
      soundType = 'subway';
      toast = `Subway express to ${hubName} (+5 XP)`;
    } else {
      s.energy = Math.min(s.maxEnergy, s.energy + 10);
      xpGain = 5;
      soundType = 'chime';
      toast = `Visited ${name} (+10 Energy, +5 XP)`;
    }

    const lvl = this.addXp(xpGain, actionType);
    if (lvl.leveledUp) {
      toast += ` · LEVEL ${lvl.level}!`;
    }

    return {
      ok: true,
      toast,
      soundType,
      leveledUp: lvl.leveledUp,
      level: lvl.level,
      venue,
      subwayHub,
    };
  }

  getVenueDirectory(x, z, category = 'all', limit = 14) {
    const venues = this.world?.venues || [];
    const want = String(category || 'all').toLowerCase();
    const list = [];

    for (let i = 0; i < venues.length; i++) {
      const v = venues[i];
      const vType = String(v?.type || 'retail').toLowerCase();
      if (want !== 'all' && vType !== want) continue;
      const pt = getVenueCoords(v);
      if (!pt) continue;
      const dist = Math.hypot(pt.x - (Number(x) || 0), pt.z - (Number(z) || 0));
      list.push({
        id: v.id || `venue_${i}`,
        name: v.name || 'Manhattan Venue',
        type: vType,
        badge: v.badge || vType.toUpperCase(),
        color: v.color || VENUE_FALLBACK_COLORS[vType] || '#3b82f6',
        x: pt.x,
        z: pt.z,
        dist,
      });
    }

    list.sort((a, b) => a.dist - b.dist);
    return list.slice(0, Math.max(0, limit));
  }

  // --- Frame Update ---

  update(dt, elapsed, fx, fz, callbacks = {}) {
    const safeDt = clamp(Number(dt) || 0.016, 0, 0.1);
    const t = Number.isFinite(elapsed) ? elapsed : (this._elapsed + safeDt);
    this._elapsed = t;

    const cb = typeof callbacks === 'function' ? { onCoin: callbacks } : (callbacks || {});
    const px = Number(fx);
    const pz = Number(fz);
    const hasPos = Number.isFinite(px) && Number.isFinite(pz);

    // Gentle stamina drift while actively moving (stamina floors enforced; health can reach 0 from combat/NYPD)
    if (hasPos) {
      if (this._lastFx !== null && this._lastFz !== null) {
        const moved = Math.hypot(px - this._lastFx, pz - this._lastFz);
        if (moved > 0.04 && moved < 80) {
          this.stats.energy = Math.max(10, this.stats.energy - safeDt * 0.24);
          this.stats.food = Math.max(0, this.stats.food - safeDt * 0.01);
        }
      }
      this._lastFx = px;
      this._lastFz = pz;
      this.stats.health = Number.isFinite(this.stats.health) ? Math.max(0, this.stats.health) : 0;
    }

    // Update spinning golden Free-City coins
    const glassesOn = Boolean(this.stats.glassesMode);
    const glassesScale = glassesOn ? 1.38 : 1.0;

    if (glassesOn) {
      const pulse = 0.72 + 0.24 * Math.sin(t * 4.2);
      this._coinHaloMat.opacity = pulse;
      this._coinBeaconMat.opacity = 0.20 + 0.12 * Math.sin(t * 3.1);
    }

    for (let i = 0; i < this.coins.length; i++) {
      const c = this.coins[i];
      if (!c.active) {
        if (t >= c.respawnAt) {
          c.active = true;
          c.spawnPopAt = t;
          c.mesh.visible = true;
          c.halo.visible = glassesOn;
          c.beacon.visible = glassesOn;
        } else {
          continue;
        }
      }

      c.mesh.rotation.y = t * 2.25 + c.phase;
      c.mesh.position.y = c.baseY + Math.sin(t * 2.9 + c.phase) * 0.22;

      const pop = t - c.spawnPopAt < 0.45 ? Math.max(0.15, (t - c.spawnPopAt) / 0.45) : 1.0;
      c.mesh.scale.setScalar(c.baseScale * glassesScale * pop);

      if (glassesOn) {
        const ringPulse = 1.0 + 0.14 * Math.sin(t * 4.4 + c.phase);
        c.halo.scale.setScalar(ringPulse);
        c.halo.rotation.z = t * 1.4 + c.phase;
      }

      if (hasPos) {
        const d = Math.hypot(px - c.x, pz - c.z);
        if (d <= COIN_COLLECT_RADIUS) {
          c.active = false;
          c.respawnAt = t + COIN_RESPAWN_SECS;
          c.mesh.visible = false;
          this.addCash(c.value);
          this.stats.coinsCollected += 1;
          const lvl = this.addXp(15, 'coin');
          cb.onCoin?.({
            amount: c.value,
            xp: 15,
            x: c.x,
            z: c.z,
            district: c.district,
            leveledUp: lvl.leveledUp,
            level: lvl.level,
            coinsCollected: this.stats.coinsCollected,
          });
        }
      }
    }

    // Update 3D waypoint beacon
    if (this._waypoint) {
      const pulse = 0.78 + 0.22 * Math.sin(t * 3.8);
      this._wpBeamOuterMat.opacity = 0.20 * pulse + 0.05;
      this._wpBeamInnerMat.opacity = 0.36 * pulse + 0.10;
      this._wpRingOuter.scale.setScalar(0.92 + 0.16 * (0.5 + 0.5 * Math.sin(t * 4.2)));
      this._wpRingOuter.rotation.y = t * 0.9;
      this._wpRingInnerMat.opacity = 0.52 + 0.25 * Math.sin(t * 5.0);

      if (hasPos) {
        const dist = Math.hypot(px - this._waypoint.x, pz - this._waypoint.z);
        if (dist <= WAYPOINT_ARRIVE_RADIUS) {
          const reached = { ...this._waypoint };
          this.clearWaypoint();
          cb.onWaypointReached?.(reached);
        }
      }
    }
  }

  dispose() {
    if (this._coinGroup && this.scene) {
      this.scene.remove(this._coinGroup);
    }
    if (this._waypointGroup && this.scene) {
      this.scene.remove(this._waypointGroup);
    }

    const disposables = [
      this._coinGeo,
      this._coinRimGeo,
      this._coinMat,
      this._coinBonusMat,
      this._coinHaloGeo,
      this._coinHaloMat,
      this._coinBeaconGeo,
      this._coinBeaconMat,
      this._wpBeamOuterGeo,
      this._wpBeamOuterMat,
      this._wpBeamInnerGeo,
      this._wpBeamInnerMat,
      this._wpRingOuterGeo,
      this._wpRingOuterMat,
      this._wpRingInnerGeo,
      this._wpRingInnerMat,
    ];
    for (const d of disposables) {
      d?.dispose?.();
    }

    this.coins = [];
    this._waypoint = null;
    this._coinGroup = null;
    this._waypointGroup = null;
  }
}
