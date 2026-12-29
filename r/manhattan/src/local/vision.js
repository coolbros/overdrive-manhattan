// Line of sight on the 2D building outlines, plus tall vehicles that can block a view as they pass.

import { angleDiff, distXZ } from './util.js';

const OUTLINE = 5;

function crosses(ax, az, bx, bz, cx, cz, dx, dz) {
  const d1 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  const d2 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax);
  if (d1 > 0 === d2 > 0) return false;
  const d3 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx);
  const d4 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
  return d3 > 0 !== d4 > 0;
}

export function createVision(colliders) {
  const size = Number(colliders?.cellSize) || 200;
  const cells = colliders?.cells || {};

  function wallBetween(ax, az, bx, bz) {
    const minX = Math.min(ax, bx);
    const maxX = Math.max(ax, bx);
    const minZ = Math.min(az, bz);
    const maxZ = Math.max(az, bz);
    for (let gx = Math.floor(minX / size) - 1; gx <= Math.floor(maxX / size) + 1; gx++) {
      for (let gz = Math.floor(minZ / size) - 1; gz <= Math.floor(maxZ / size) + 1; gz++) {
        for (const r of cells[`${gx}_${gz}`] || []) {
          if (r[2] < minX || r[0] > maxX || r[3] < minZ || r[1] > maxZ || r[4] < 2) continue;
          for (let i = OUTLINE, j = r.length - 2; i < r.length; j = i, i += 2) {
            if (crosses(ax, az, bx, bz, r[j], r[j + 1], r[i], r[i + 1])) return true;
          }
        }
      }
    }
    return false;
  }

  // Returns the vehicle that hides b from a, or null.
  function vehicleBetween(ax, az, bx, bz, vehicles, ignore = null) {
    for (const v of vehicles) {
      if (v.id === ignore || (v.height ?? 1.5) < 1.9) continue;
      const hl = (v.len ?? 4.6) / 2;
      const hw = (v.width ?? 2) / 2;
      const fx = Math.sin(v.yaw);
      const fz = Math.cos(v.yaw);
      const corner = (l, w) => [v.x + fx * l - fz * w, v.z + fz * l + fx * w];
      const [p, q, r, s] = [corner(hl, hw), corner(hl, -hw), corner(-hl, -hw), corner(-hl, hw)];
      if (crosses(ax, az, bx, bz, ...p, ...r) || crosses(ax, az, bx, bz, ...q, ...s)) return v;
    }
    return null;
  }

  function canSee(viewer, target, { range = 45, fov = 2.3, vehicles = [], ignore = null } = {}) {
    const d = distXZ(viewer.x, viewer.z, target.x, target.z);
    if (d > range) return false;
    if (d > 1.1 && Math.abs(angleDiff(viewer.yaw || 0, Math.atan2(target.x - viewer.x, target.z - viewer.z))) > fov / 2) return false;
    if (vehicleBetween(viewer.x, viewer.z, target.x, target.z, vehicles, ignore)) return false;
    return !wallBetween(viewer.x, viewer.z, target.x, target.z);
  }

  return { wallBetween, vehicleBetween, canSee };
}
