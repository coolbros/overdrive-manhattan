// Small shared helpers. Nothing in src/local/*.js outside the view/ folder touches the DOM or Three.js,
// so the whole game can be simulated in Node.

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const distXZ = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

export function angleDiff(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export const yawTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);

// Seeded generator whose state is one integer, so it can live inside a save.
export function nextRandom(holder) {
  holder.rng = (holder.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(holder.rng ^ (holder.rng >>> 15), 1 | holder.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const pick = (holder, list) => list[Math.floor(nextRandom(holder) * list.length)];

export function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

// +X is east and -Z is north on this map.
export function compass(yaw) {
  const names = ['south', 'southeast', 'east', 'northeast', 'north', 'northwest', 'west', 'southwest'];
  return names[((Math.round(yaw / (Math.PI / 4)) % 8) + 8) % 8];
}

export function formatClock(minutes) {
  const m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const dayName = (day) => DAYS[((day % 7) + 7) % 7];
// What you would call somebody: Pilar, but Mrs. Abadi.
export const shortName = (name) => (/^(Mr|Mrs|Ms|Dr)\.? /.test(name) ? name : name.split(' ')[0]);
