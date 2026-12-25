// 2D building collision: a circle (car or person) against building footprints.
//
// A collider record is [minX, minZ, maxX, maxZ, height, x0, z0, x1, z1, ...].
// The box is only a quick reject. The outline after it is the real wall, because
// Manhattan's street grid is rotated and a plain box would stick out into the road.

const OUTLINE = 5; // index where the outline starts

function insideOutline(rec, x, z) {
  let inside = false;
  for (let i = OUTLINE, j = rec.length - 2; i < rec.length; j = i, i += 2) {
    const zi = rec[i + 1];
    const zj = rec[j + 1];
    if ((zi > z) !== (zj > z) && x < ((rec[j] - rec[i]) * (z - zi)) / (zj - zi) + rec[i]) inside = !inside;
  }
  return inside;
}

// Square footprint turned by `yaw`, for buildings placed in code instead of colliders.json.
export function squareCollider(x, z, half, yaw, height = 10) {
  const c = Math.cos(yaw) * half;
  const s = Math.sin(yaw) * half;
  const reach = Math.abs(c) + Math.abs(s);
  return [
    x - reach, z - reach, x + reach, z + reach, height,
    x + c + s, z - s + c,
    x + c - s, z - s - c,
    x - c - s, z + s - c,
    x - c + s, z + s + c,
  ];
}

export function createColliderResolver(colliderData) {
  const cellSize = Number(colliderData?.cellSize) || 200;
  const cells = colliderData?.cells || {};

  return function resolveCircle(x, z, r = 1.0) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      return { x: 0, z: 0, hit: false };
    }
    const rad = Number.isFinite(r) ? r : 1.0;
    let px = x;
    let pz = z;
    let hit = false;

    // Buildings are bucketed by centroid, so check the 3x3 neighborhood to catch wide footprints
    for (let pass = 0; pass < 2; pass++) {
      const baseGx = Math.floor(px / cellSize);
      const baseGz = Math.floor(pz / cellSize);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const list = cells[`${baseGx + dx}_${baseGz + dz}`];
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            const rec = list[i];
            if (px < rec[0] - rad || px > rec[2] + rad || pz < rec[1] - rad || pz > rec[3] + rad) continue;

            // Nearest point on the outline
            let bestSq = Infinity;
            let qx = 0;
            let qz = 0;
            let ex = 0;
            let ez = 0;
            for (let a = OUTLINE, b = rec.length - 2; a < rec.length; b = a, a += 2) {
              const sx = rec[a] - rec[b];
              const sz = rec[a + 1] - rec[b + 1];
              const len2 = sx * sx + sz * sz;
              if (len2 === 0) continue;
              const t = Math.max(0, Math.min(1, ((px - rec[b]) * sx + (pz - rec[b + 1]) * sz) / len2));
              const cx = rec[b] + sx * t;
              const cz = rec[b + 1] + sz * t;
              const dSq = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
              if (dSq < bestSq) {
                bestSq = dSq;
                qx = cx;
                qz = cz;
                ex = sx;
                ez = sz;
              }
            }

            const inside = insideOutline(rec, px, pz);
            if (!inside && bestSq >= rad * rad) continue;

            // Push straight out through the nearest wall
            const dist = Math.sqrt(bestSq);
            let nx;
            let nz;
            if (dist > 1e-6) {
              const sign = inside ? -1 : 1;
              nx = (sign * (px - qx)) / dist;
              nz = (sign * (pz - qz)) / dist;
            } else {
              // Exactly on the wall: use the wall's own normal, facing away from the building
              const len = Math.hypot(ex, ez);
              nx = ez / len;
              nz = -ex / len;
              if (insideOutline(rec, qx + nx * 0.01, qz + nz * 0.01)) {
                nx = -nx;
                nz = -nz;
              }
            }
            px = qx + nx * rad;
            pz = qz + nz * rad;
            hit = true;
          }
        }
      }
    }

    return { x: px, z: pz, hit };
  };
}
