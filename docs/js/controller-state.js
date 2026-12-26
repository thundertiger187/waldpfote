import {
  clamp,
  findNearestClimbableTrunk,
  findNearestClimbableFence,
  getSupportHeightAt,
  resolveHorizontalCollisions,
} from './world-math.js';

export const GRAVITY = 21.0;

export function createControllerState(profile, startPos = { x: -2, y: 0, z: -18 }) {
  return {
    x: startPos.x,
    y: startPos.y,
    z: startPos.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0.12,        // facing slightly toward the giant oak & sunlit clearing
    pitch: 0.08,
    grounded: true,
    surface: 'terrain',
    stamina: profile.staminaMax,
    maxAirY: startPos.y,
    // Climb state: null | { kind: 'trunk', target, angle } | { kind: 'fence', target, sideZ }
    climb: null,
    climbCooldown: 0,
    // Jump charge
    chargingJump: false,
    jumpChargeTime: 0,
    // Animation phase
    walkPhase: 0,
    speed2D: 0,
    lastSafePos: { x: startPos.x, y: startPos.y, z: startPos.z },
  };
}

/**
 * Compute jump vertical velocity based on hold duration (0..0.45s).
 */
export function computeJumpVelocity(profile, chargeTime) {
  const chargeRatio = clamp(chargeTime / 0.45, 0, 1);
  return profile.jumpPower + profile.chargeJumpBonus * chargeRatio;
}

/**
 * Compute stamina penalty on landing after a fall.
 * Bushy tail (fallDampening) cushions falls; only falls beyond safeFallHeight cost stamina.
 */
export function computeFallStaminaCost(profile, fallDistance) {
  if (fallDistance <= profile.safeFallHeight) return 0;
  const excess = fallDistance - profile.safeFallHeight;
  return Math.round(excess * 14 * (1 - profile.fallDampening));
}

/**
 * Try attaching the squirrel to a nearby climbable trunk or wooden fence.
 * Returns true if attached.
 */
export function tryStartClimb(state, profile, worldData) {
  if (!profile.canClimb || state.climb || state.climbCooldown > 0) return false;

  const trunkHit = findNearestClimbableTrunk(state.x, state.y, state.z, worldData.trunks, 0.72);
  if (trunkHit) {
    state.climb = {
      kind: 'trunk',
      target: trunkHit.trunk,
      angle: trunkHit.angle,
    };
    state.vx = 0;
    state.vy = 0;
    state.vz = 0;
    state.grounded = false;
    state.maxAirY = state.y;
    return true;
  }

  const fenceHit = findNearestClimbableFence(state.x, state.y, state.z, worldData.fences, 0.62);
  if (fenceHit) {
    const midZ = (fenceHit.fence.minZ + fenceHit.fence.maxZ) * 0.5;
    state.climb = {
      kind: 'fence',
      target: fenceHit.fence,
      sideZ: state.z >= midZ ? 1 : -1,
    };
    state.vx = 0;
    state.vy = 0;
    state.vz = 0;
    state.grounded = false;
    state.maxAirY = state.y;
    return true;
  }

  return false;
}

export function stopClimb(state, cooldown = 0.25) {
  state.climb = null;
  state.climbCooldown = cooldown;
}

/**
 * Pure simulation step for squirrel physics (ground, air, trunk/fence climbing).
 * input: { moveX (-1..1 right), moveY (-1..1 forward), sprint, jumpPressed, jumpHeld, climbPressed, autoClimb }
 */
export function stepControllerState(state, profile, worldData, input, dt) {
  const stepDt = Math.min(dt, 0.05);
  if (state.climbCooldown > 0) state.climbCooldown = Math.max(0, state.climbCooldown - stepDt);

  const events = {
    jumped: false,
    landed: false,
    fallCost: 0,
    startedClimb: false,
    stoppedClimb: false,
    stepTick: false,
  };

  // Explicit climb toggle
  if (input.climbPressed) {
    if (state.climb) {
      stopClimb(state, 0.25);
      events.stoppedClimb = true;
    } else if (tryStartClimb(state, profile, worldData)) {
      events.startedClimb = true;
    }
  } else if (input.autoClimb && !state.climb && input.moveY > 0.65 && state.climbCooldown <= 0) {
    if (tryStartClimb(state, profile, worldData)) {
      events.startedClimb = true;
    }
  }

  // CLIMBING MODE
  if (state.climb) {
    const cSpeed = profile.climbSpeed * (input.sprint && state.stamina > 8 ? 1.28 : 1.0);
    const moving = Math.abs(input.moveY) > 0.08 || Math.abs(input.moveX) > 0.08;

    if (moving) {
      state.stamina = Math.max(0, state.stamina - (profile.staminaDrainClimb || 6) * stepDt);
      state.walkPhase += stepDt * 12;
      state.speed2D = cSpeed;
    } else {
      state.stamina = Math.min(profile.staminaMax, state.stamina + profile.staminaRegen * 0.6 * stepDt);
      state.speed2D = 0;
    }

    if (state.climb.kind === 'trunk') {
      const t = state.climb.target;
      // Up/down climbs along the trunk, left/right orbits smoothly around the trunk
      state.y += input.moveY * cSpeed * stepDt;
      const angularSpeed = (input.moveX * cSpeed) / Math.max(0.35, t.radius + profile.bodyRadius);
      state.climb.angle -= angularSpeed * stepDt;
      // Keep yaw gently tracking around the trunk so player never loses orientation
      state.yaw += angularSpeed * stepDt;

      const offsetR = t.radius + profile.bodyRadius + 0.06;
      state.x = t.x + Math.cos(state.climb.angle) * offsetR;
      state.z = t.z + Math.sin(state.climb.angle) * offsetR;

      // Reached ground at bottom of trunk
      const support = getSupportHeightAt(state.x, state.y, state.z, worldData.platforms, 0.35);
      if (state.y <= support.y + 0.06 && input.moveY < -0.1) {
        state.y = support.y;
        state.grounded = true;
        stopClimb(state, 0.3);
        events.stoppedClimb = true;
      } else if (state.y >= t.topY) {
        state.y = t.topY;
      }
    } else if (state.climb.kind === 'fence') {
      const f = state.climb.target;
      state.y += input.moveY * cSpeed * stepDt;
      state.x = clamp(state.x + input.moveX * cSpeed * stepDt * state.climb.sideZ, f.minX, f.maxX);
      const midZ = (f.minZ + f.maxZ) * 0.5;
      state.z = midZ + state.climb.sideZ * (0.12 + profile.bodyRadius);

      // Mantle onto top rail of fence!
      if (state.y >= f.topY - 0.06 && input.moveY > 0.1) {
        state.y = f.topY + 0.02;
        state.z = midZ;
        state.grounded = true;
        stopClimb(state, 0.35);
        events.stoppedClimb = true;
      } else if (state.y <= f.baseY + 0.05 && input.moveY < -0.1) {
        state.y = f.baseY;
        state.grounded = true;
        stopClimb(state, 0.3);
        events.stoppedClimb = true;
      }
    }

    // Leap off trunk/fence on jump!
    if (input.jumpPressed && state.climb) {
      const forwardX = -Math.sin(state.yaw);
      const forwardZ = -Math.cos(state.yaw);
      const pushOutX = state.climb.kind === 'trunk' ? Math.cos(state.climb.angle) : 0;
      const pushOutZ = state.climb.kind === 'trunk' ? Math.sin(state.climb.angle) : state.climb.sideZ;
      stopClimb(state, 0.35);
      state.vy = profile.jumpPower * 1.05;
      const leap = profile.forwardJumpBoost || 3.8;
      state.vx = forwardX * leap + pushOutX * 2.4;
      state.vz = forwardZ * leap + pushOutZ * 2.4;
      state.maxAirY = state.y;
      events.jumped = true;
      events.stoppedClimb = true;
    }

    return events;
  }

  // GROUND & AIR MODE
  const sinY = Math.sin(state.yaw);
  const cosY = Math.cos(state.yaw);
  const forwardX = -sinY;
  const forwardZ = -cosY;
  const rightX = cosY;
  const rightZ = -sinY;

  let wishX = forwardX * input.moveY + rightX * input.moveX;
  let wishZ = forwardZ * input.moveY + rightZ * input.moveX;
  const wishMag = Math.hypot(wishX, wishZ);
  if (wishMag > 1) {
    wishX /= wishMag;
    wishZ /= wishMag;
  }

  const wantsSprint = input.sprint && wishMag > 0.15 && state.stamina > 4;
  const targetSpeed = wantsSprint ? profile.sprintSpeed : profile.walkSpeed;

  if (wantsSprint) {
    state.stamina = Math.max(0, state.stamina - profile.staminaDrainSprint * stepDt);
  } else {
    state.stamina = Math.min(profile.staminaMax, state.stamina + profile.staminaRegen * stepDt);
  }

  const accel = state.grounded ? 18 : 6.5;
  state.vx += (wishX * targetSpeed - state.vx) * Math.min(1, accel * stepDt);
  state.vz += (wishZ * targetSpeed - state.vz) * Math.min(1, accel * stepDt);

  // Jump charging (hold jump briefly for bigger branch-to-branch leap)
  if (state.grounded) {
    if (input.jumpHeld) {
      state.chargingJump = true;
      state.jumpChargeTime = Math.min(0.45, state.jumpChargeTime + stepDt);
    } else if (state.chargingJump) {
      // Released jump button -> execute charged jump!
      const vy = computeJumpVelocity(profile, state.jumpChargeTime);
      const chargeRatio = clamp(state.jumpChargeTime / 0.45, 0, 1);
      state.vy = vy;
      const boost = (profile.forwardJumpBoost || 3.8) * (0.35 + 0.65 * chargeRatio);
      state.vx += forwardX * boost;
      state.vz += forwardZ * boost;
      state.grounded = false;
      state.chargingJump = false;
      state.jumpChargeTime = 0;
      state.maxAirY = state.y;
      events.jumped = true;
    } else if (input.jumpPressed) {
      // Instant tap jump
      state.vy = profile.jumpPower;
      state.vx += forwardX * 1.6;
      state.vz += forwardZ * 1.6;
      state.grounded = false;
      state.maxAirY = state.y;
      events.jumped = true;
    }
  } else {
    state.chargingJump = false;
    state.jumpChargeTime = 0;
    state.vy -= GRAVITY * stepDt;
    if (state.y > state.maxAirY) state.maxAirY = state.y;
  }

  // Integrate position
  const nextX = state.x + state.vx * stepDt;
  const nextZ = state.z + state.vz * stepDt;
  const resolved = resolveHorizontalCollisions(
    nextX,
    state.y,
    nextZ,
    profile.bodyRadius,
    worldData.trunks,
    worldData.solids
  );
  state.x = resolved.x;
  state.z = resolved.z;
  state.y += state.vy * stepDt;

  // Vertical support check (terrain + elevated branches, logs, fences, roofs, power lines)
  const support = getSupportHeightAt(state.x, state.y, state.z, worldData.platforms, 0.55);
  if (state.y <= support.y) {
    if (!state.grounded && state.vy < -2.0) {
      const fallDist = state.maxAirY - support.y;
      const cost = computeFallStaminaCost(profile, fallDist);
      state.stamina = Math.max(0, state.stamina - cost);
      events.landed = true;
      events.fallCost = cost;
    }
    state.y = support.y;
    state.vy = 0;
    state.grounded = true;
    state.surface = support.surface;
    state.maxAirY = support.y;
    if (support.surface !== 'road') {
      state.lastSafePos.x = state.x;
      state.lastSafePos.y = state.y;
      state.lastSafePos.z = state.z;
    }
  } else if (state.grounded && state.y - support.y > 0.35) {
    // Walked off a branch/roof edge
    state.grounded = false;
    state.maxAirY = state.y;
  }

  state.speed2D = Math.hypot(state.vx, state.vz);
  if (state.grounded && state.speed2D > 0.35) {
    const prevCycle = Math.floor(state.walkPhase / Math.PI);
    state.walkPhase += stepDt * profile.headBobFreq * (state.speed2D / profile.walkSpeed);
    if (Math.floor(state.walkPhase / Math.PI) !== prevCycle) {
      events.stepTick = true;
    }
  }

  return events;
}
