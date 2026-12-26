import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EUROPEAN_SQUIRREL,
  PLANNED_PROFILES,
  validateAnimalProfile,
  getAnimalProfile,
} from '../docs/js/animal-profile.js';
import {
  getTerrainHeight,
  getZoneAt,
  isSoftBurySoil,
  findNearestClimbableTrunk,
  findNearestClimbableFence,
  getSupportHeightAt,
  resolveHorizontalCollisions,
  isUnderCover,
} from '../docs/js/world-math.js';
import {
  createControllerState,
  computeJumpVelocity,
  computeFallStaminaCost,
  tryStartClimb,
  stepControllerState,
} from '../docs/js/controller-state.js';
import {
  STASH_GOAL,
  createForagingState,
  tryPickupNut,
  tryBuryNut,
  evaluateCatThreat,
  evaluateHawkThreat,
  checkCarCollision,
} from '../docs/js/gameplay-logic.js';

test('AnimalProfile contract validates EUROPEAN_SQUIRREL and planned profiles', () => {
  const sq = getAnimalProfile('european-squirrel');
  assert.equal(sq.eyeHeight, 0.18);
  assert.equal(sq.canClimb, true);
  assert.equal(validateAnimalProfile(sq), true);
  assert.equal(validateAnimalProfile(PLANNED_PROFILES['red-fox']), true);
  assert.throws(() => validateAnimalProfile({ id: 'broken' }), /missing required field/);
  assert.throws(() => getAnimalProfile('unknown-animal'), /Unknown animal profile/);
});

test('Terrain height smoothly flattens from forest to road and town', () => {
  const hForest = getTerrainHeight(-2, -18);
  const hRoad = getTerrainHeight(0, 30);
  const hTown = getTerrainHeight(10, 46);
  assert.ok(hForest >= 0, 'forest height non-negative');
  assert.equal(hRoad, 0, 'road is flat at y=0');
  assert.equal(hTown, 0, 'town is flat at y=0');
});

test('Zone classification and soft bury soil check', () => {
  assert.equal(getZoneAt(0, -15), 'forest');
  assert.equal(getZoneAt(0, 18), 'park');
  assert.equal(getZoneAt(0, 30), 'road');
  assert.equal(getZoneAt(0, 45), 'town');
  assert.equal(isSoftBurySoil(0, -15), true);
  assert.equal(isSoftBurySoil(0, 18), true);
  assert.equal(isSoftBurySoil(0, 30), false);
  assert.equal(isSoftBurySoil(0, 45), false);
});

test('Support height recognizes elevated branches and boxes', () => {
  const platforms = [
    { kind: 'segment', ax: 0, ay: 4.5, az: 0, bx: 6, by: 4.5, bz: 0, halfWidth: 0.5, surface: 'branch' },
    { kind: 'box', minX: -2, maxX: 2, minZ: 29, maxZ: 31, topY: 1.5, surface: 'roof' },
  ];
  const onBranch = getSupportHeightAt(3, 4.6, 0.1, platforms);
  assert.equal(onBranch.surface, 'branch');
  assert.ok(Math.abs(onBranch.y - 4.5) < 0.01);

  const onRoof = getSupportHeightAt(0, 1.6, 30, platforms);
  assert.equal(onRoof.surface, 'roof');
  assert.equal(onRoof.y, 1.5);
});

test('Horizontal collision pushes squirrel out of trunks and solid walls', () => {
  const trunks = [{ x: 0, z: 0, baseY: 0, topY: 10, radius: 0.5 }];
  const solids = [{ minX: 4, maxX: 6, minY: 0, maxY: 4, minZ: 4, maxZ: 6 }];
  const outTrunk = resolveHorizontalCollisions(0.2, 0.5, 0, 0.14, trunks, solids);
  assert.ok(Math.hypot(outTrunk.x, outTrunk.z) >= 0.63);
  const outWall = resolveHorizontalCollisions(3.95, 0.5, 5, 0.14, trunks, solids);
  assert.ok(outWall.x <= 3.87);
});

test('Tree-climb and fence-climb state transitions and jump-off', () => {
  const worldData = {
    trunks: [{ id: 't1', x: 0, z: 0, baseY: 0, topY: 10, radius: 0.5 }],
    fences: [{ minX: 5, maxX: 15, minZ: 21.9, maxZ: 22.1, baseY: 0, topY: 1.45 }],
    platforms: [],
    solids: [],
  };
  const state = createControllerState(EUROPEAN_SQUIRREL, { x: 0.8, y: 0.5, z: 0 });
  assert.equal(tryStartClimb(state, EUROPEAN_SQUIRREL, worldData), true);
  assert.equal(state.climb.kind, 'trunk');

  const yBefore = state.y;
  stepControllerState(state, EUROPEAN_SQUIRREL, worldData, { moveX: 0, moveY: 1, sprint: false, jumpPressed: false, jumpHeld: false, climbPressed: false, autoClimb: false }, 0.05);
  assert.ok(state.y > yBefore, 'climbing up increases y');

  // Leap off trunk on jump press
  const ev = stepControllerState(state, EUROPEAN_SQUIRREL, worldData, { moveX: 0, moveY: 0, sprint: false, jumpPressed: true, jumpHeld: false, climbPressed: false, autoClimb: false }, 0.016);
  assert.equal(ev.jumped, true);
  assert.equal(state.climb, null);

  // Fence climb & top-rail mantle
  const fState = createControllerState(EUROPEAN_SQUIRREL, { x: 10, y: 1.38, z: 22.35 });
  assert.equal(tryStartClimb(fState, EUROPEAN_SQUIRREL, worldData), true);
  assert.equal(fState.climb.kind, 'fence');
  stepControllerState(fState, EUROPEAN_SQUIRREL, worldData, { moveX: 0, moveY: 1, sprint: false, jumpPressed: false, jumpHeld: false, climbPressed: false, autoClimb: false }, 0.05);
  assert.equal(fState.climb, null, 'mantled onto top of fence');
  assert.ok(fState.y >= 1.45);
});

test('Jump charge and tail fall-dampening math', () => {
  const tap = computeJumpVelocity(EUROPEAN_SQUIRREL, 0);
  const full = computeJumpVelocity(EUROPEAN_SQUIRREL, 0.45);
  assert.ok(full > tap + 3.0);
  assert.equal(computeFallStaminaCost(EUROPEAN_SQUIRREL, 3.0), 0, 'safe fall costs 0 stamina');
  const highFallCost = computeFallStaminaCost(EUROPEAN_SQUIRREL, 9.5);
  assert.ok(highFallCost > 0 && highFallCost < 35, 'tail dampening limits fall stamina cost');
});

test('Nut pickup, soil bury, and winter stash goal logic', () => {
  const nuts = Array.from({ length: 12 }, (_, i) => ({ x: i * 0.5, y: 0, z: -10 }));
  const foraging = createForagingState(nuts);

  // Pickup first nut
  const p1 = tryPickupNut(foraging, 0, 0, -10);
  assert.equal(p1.ok, true);
  assert.ok(foraging.carrying);

  // Cannot carry two at once
  assert.equal(tryPickupNut(foraging, 0.5, 0, -10).reason, 'already_carrying');

  // Cannot bury on asphalt road
  assert.equal(tryBuryNut(foraging, 0, 0, 30, true).reason, 'hard_surface');

  // Bury on forest floor
  const b1 = tryBuryNut(foraging, 0, 0, -10, true);
  assert.equal(b1.ok, true);
  assert.equal(b1.totalStashes, 1);

  // Reach STASH_GOAL = 10
  let completed = false;
  for (let i = 1; i < STASH_GOAL; i++) {
    tryPickupNut(foraging, i * 0.5, 0, -10);
    const br = tryBuryNut(foraging, i * 0.5, 0, -10, true);
    if (br.justCompleted) completed = true;
  }
  assert.equal(completed, true);
  assert.equal(foraging.goalReached, true);
  assert.equal(foraging.stashes.length, STASH_GOAL);
});

test('Hazard detection: cat, hawk cover, and road car collision', () => {
  const cat = { x: 5, z: 20 };
  assert.equal(evaluateCatThreat(cat, 5, 0, 24, 0).mode, 'chase');
  assert.equal(evaluateCatThreat(cat, 5, 2.5, 20.5, 0).mode, 'patrol', 'safe up in tree');
  assert.equal(evaluateCatThreat(cat, 5.2, 0, 20.2, 0).mode, 'caught');

  const cover = [{ x: -2, z: -14, radius: 4.5, maxY: 12 }];
  assert.equal(isUnderCover(-2, 1, -14, cover), true);
  assert.equal(evaluateHawkThreat({ x: -2, z: -14 }, -2, 1, -14, cover).sheltered, true);
  assert.equal(evaluateHawkThreat({ x: 5, z: -2 }, 5, 0, -2, cover).exposed, true);

  const car = { x: 0, z: 28.2 };
  assert.equal(checkCarCollision(car, 0.5, 0.1, 28.3), true);
  assert.equal(checkCarCollision(car, 0.5, 6.1, 28.3), false, 'safe on overhead power line');
});
