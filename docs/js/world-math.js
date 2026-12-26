/**
 * Pure deterministic terrain, zone, and spatial collision helpers.
 * Zero DOM/WebGL dependencies so unit tests can run directly in Node.
 */

export const WORLD_HALF_SIZE = 68;
export const ROAD_Z_MIN = 26;
export const ROAD_Z_MAX = 35;

export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic rolling forest terrain height at (x, z).
 * Smoothly flattens to y = 0 from z = 12..22 for the park edge, road, and town.
 */
export function getTerrainHeight(x, z) {
  // Flatten smoothly approaching town edge
  const forestWeight = 1 - smoothstep(8, 22, z);
  if (forestWeight <= 0.0001) return 0;

  const h1 = Math.sin(x * 0.055 + 0.4) * Math.cos(z * 0.06 - 0.3) * 1.45;
  const h2 = Math.sin(x * 0.13 - z * 0.09) * 0.52;
  const h3 = Math.cos(x * 0.025 + z * 0.03) * 0.75;
  // Gentle clearing dip near (0, -4)
  const distClearing = Math.hypot(x - 1, z + 3);
  const clearingFactor = smoothstep(4, 15, distClearing);

  const raw = (h1 + h2 + h3 + 1.15) * (0.45 + 0.55 * clearingFactor);
  return Math.max(0, raw * forestWeight);
}

/**
 * Classify zone for audio, gameplay (burying soil vs asphalt), and HUD hints.
 */
export function getZoneAt(x, z) {
  if (z < 12) return 'forest';
  if (z < ROAD_Z_MIN) return 'park';
  if (z <= ROAD_Z_MAX) return 'road';
  return 'town';
}

export function isSoftBurySoil(x, z) {
  const zone = getZoneAt(x, z);
  return zone === 'forest' || zone === 'park';
}

/**
 * Find the closest climbable trunk/pole within horizontal reach of (x, y, z).
 */
export function findNearestClimbableTrunk(x, y, z, trunks, maxReach = 0.65) {
  let best = null;
  let bestDist = Infinity;
  for (const t of trunks) {
    if (y < t.baseY - 0.4 || y > t.topY + 0.2) continue;
    const distCenter = Math.hypot(x - t.x, z - t.z);
    const surfaceDist = distCenter - t.radius;
    if (surfaceDist <= maxReach && surfaceDist < bestDist) {
      bestDist = surfaceDist;
      best = { trunk: t, surfaceDist, angle: Math.atan2(z - t.z, x - t.x) };
    }
  }
  return best;
}

/**
 * Find the closest climbable wooden fence within reach.
 */
export function findNearestClimbableFence(x, y, z, fences, maxReach = 0.55) {
  let best = null;
  let bestDist = Infinity;
  for (const f of fences) {
    if (y < f.baseY - 0.3 || y > f.topY + 0.25) continue;
    const cx = clamp(x, f.minX, f.maxX);
    const cz = clamp(z, f.minZ, f.maxZ);
    const dist = Math.hypot(x - cx, z - cz);
    if (dist <= maxReach && dist < bestDist) {
      bestDist = dist;
      best = { fence: f, dist, cx, cz };
    }
  }
  return best;
}

/**
 * Compute highest walkable surface (terrain or elevated branch/roof/log/powerline)
 * under the squirrel at (x, footY, z).
 */
export function getSupportHeightAt(x, footY, z, platforms, stepTolerance = 0.55) {
  let bestY = getTerrainHeight(x, z);
  let surface = 'terrain';

  for (const p of platforms) {
    if (p.kind === 'segment') {
      // Elevated branch or power line between (ax, ay, az) and (bx, by, bz)
      const dx = p.bx - p.ax;
      const dz = p.bz - p.az;
      const lenSq = dx * dx + dz * dz;
      const t = lenSq > 1e-6 ? clamp(((x - p.ax) * dx + (z - p.az) * dz) / lenSq, 0, 1) : 0;
      const px = p.ax + dx * t;
      const pz = p.az + dz * t;
      const distSq = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (distSq <= p.halfWidth * p.halfWidth) {
        const py = p.ay + (p.by - p.ay) * t;
        if (py <= footY + stepTolerance && py > bestY) {
          bestY = py;
          surface = p.surface || 'branch';
        }
      }
    } else if (p.kind === 'box') {
      if (x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ) {
        const py = p.topY;
        if (py <= footY + stepTolerance && py > bestY) {
          bestY = py;
          surface = p.surface || 'platform';
        }
      }
    }
  }

  return { y: bestY, surface };
}

/**
 * Resolve horizontal circle-vs-AABB and circle-vs-trunk collisions so the squirrel
 * doesn't clip through houses, boulders, or tree trunks when running.
 */
export function resolveHorizontalCollisions(x, footY, z, radius, trunks, solids) {
  let rx = clamp(x, -WORLD_HALF_SIZE + 1, WORLD_HALF_SIZE - 1);
  let rz = clamp(z, -WORLD_HALF_SIZE + 1, WORLD_HALF_SIZE - 1);

  for (const t of trunks) {
    if (footY > t.topY - 0.1 || footY + 0.35 < t.baseY) continue;
    const dx = rx - t.x;
    const dz = rz - t.z;
    const dist = Math.hypot(dx, dz);
    const minDist = t.radius + radius;
    if (dist < minDist && dist > 1e-5) {
      const push = (minDist - dist) / dist;
      rx += dx * push;
      rz += dz * push;
    }
  }

  for (const s of solids) {
    if (footY >= s.maxY - 0.08 || footY + 0.32 <= s.minY) continue;
    const cx = clamp(rx, s.minX, s.maxX);
    const cz = clamp(rz, s.minZ, s.maxZ);
    const dx = rx - cx;
    const dz = rz - cz;
    const distSq = dx * dx + dz * dz;
    if (distSq < radius * radius) {
      const dist = Math.sqrt(distSq);
      if (dist > 1e-5) {
        const push = (radius - dist) / dist;
        rx += dx * push;
        rz += dz * push;
      } else {
        // Inside box: push out along nearest face
        const dLeft = Math.abs(rx - s.minX);
        const dRight = Math.abs(s.maxX - rx);
        const dFront = Math.abs(rz - s.minZ);
        const dBack = Math.abs(s.maxZ - rz);
        const m = Math.min(dLeft, dRight, dFront, dBack);
        if (m === dLeft) rx = s.minX - radius;
        else if (m === dRight) rx = s.maxX + radius;
        else if (m === dFront) rz = s.minZ - radius;
        else rz = s.maxZ + radius;
      }
    }
  }

  return { x: rx, z: rz };
}

/**
 * Check if squirrel at (x, y, z) is sheltered under foliage/bushes/roofs from the hawk.
 */
export function isUnderCover(x, y, z, canopyCover) {
  for (const c of canopyCover) {
    if (y > c.maxY) continue;
    const dx = x - c.x;
    const dz = z - c.z;
    if (dx * dx + dz * dz <= c.radius * c.radius) {
      return true;
    }
  }
  return false;
}
