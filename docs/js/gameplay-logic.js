import { isSoftBurySoil, isUnderCover } from './world-math.js';

export const STASH_GOAL = 10;

export function createForagingState(nutPositions) {
  return {
    nuts: nutPositions.map((p, idx) => ({
      id: `nut-${idx}`,
      x: p.x,
      y: p.y,
      z: p.z,
      kind: p.kind || (idx % 3 === 0 ? 'hazelnut' : 'acorn'),
      collected: false,
    })),
    carrying: null,
    stashes: [],
    goalReached: false,
  };
}

export function findNearestNut(foraging, x, y, z, maxDist = 1.65) {
  let best = null;
  let bestDist = Infinity;
  for (const n of foraging.nuts) {
    if (n.collected) continue;
    const d = Math.hypot(n.x - x, (n.y - y) * 0.85, n.z - z);
    if (d <= maxDist && d < bestDist) {
      bestDist = d;
      best = n;
    }
  }
  return best;
}

export function tryPickupNut(foraging, x, y, z, maxDist = 1.65) {
  if (foraging.carrying) return { ok: false, reason: 'already_carrying' };
  const nut = findNearestNut(foraging, x, y, z, maxDist);
  if (!nut) return { ok: false, reason: 'none_nearby' };
  nut.collected = true;
  foraging.carrying = nut;
  return { ok: true, nut };
}

export function tryBuryNut(foraging, x, y, z, grounded) {
  if (!foraging.carrying) return { ok: false, reason: 'not_carrying' };
  if (!grounded) return { ok: false, reason: 'not_grounded' };
  if (!isSoftBurySoil(x, z)) return { ok: false, reason: 'hard_surface' };

  const nut = foraging.carrying;
  foraging.carrying = null;
  const stash = { id: `stash-${foraging.stashes.length}`, x, y, z, kind: nut.kind };
  foraging.stashes.push(stash);
  const justCompleted = !foraging.goalReached && foraging.stashes.length >= STASH_GOAL;
  if (justCompleted) foraging.goalReached = true;

  return {
    ok: true,
    stash,
    totalStashes: foraging.stashes.length,
    justCompleted,
  };
}

/**
 * Evaluate cat threat state against squirrel position.
 */
export function evaluateCatThreat(cat, squirrelX, squirrelY, squirrelZ, terrainYAtSquirrel) {
  const squirrelElevated = squirrelY - terrainYAtSquirrel > 0.95;
  const dist = Math.hypot(cat.x - squirrelX, cat.z - squirrelZ);
  if (squirrelElevated || dist > 14) {
    return { mode: 'patrol', dist, danger: 0 };
  }
  if (dist < 1.05) {
    return { mode: 'caught', dist, danger: 1 };
  }
  if (dist < 8.5) {
    return { mode: 'chase', dist, danger: Math.max(0.35, 1 - dist / 10) };
  }
  return { mode: 'stalk', dist, danger: Math.max(0.15, (14 - dist) / 16) };
}

/**
 * Evaluate circling hawk threat against squirrel position and canopy cover.
 */
export function evaluateHawkThreat(hawk, squirrelX, squirrelY, squirrelZ, canopyCover) {
  const sheltered = isUnderCover(squirrelX, squirrelY, squirrelZ, canopyCover);
  const horizDist = Math.hypot(hawk.x - squirrelX, hawk.z - squirrelZ);
  if (sheltered) {
    return { sheltered: true, exposed: false, horizDist, danger: 0 };
  }
  const exposed = horizDist < 12.5 && squirrelZ < 25;
  const danger = exposed ? Math.max(0.25, 1 - horizDist / 13.5) : 0;
  return { sheltered: false, exposed, horizDist, danger };
}

/**
 * Check if squirrel collides with a moving car bounding box.
 */
export function checkCarCollision(car, sx, sy, sz) {
  if (sy > 1.5) return false;
  const halfLen = 2.15;
  const halfWid = 1.05;
  return Math.abs(sx - car.x) < halfLen && Math.abs(sz - car.z) < halfWid;
}
