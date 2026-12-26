/**
 * Modular AnimalProfile contract for Waldpfote.
 * New playable animals (e.g. fox, cat, bird) register here without changing core
 * world, camera, or physics systems.
 */

export const REQUIRED_PROFILE_KEYS = Object.freeze([
  'id',
  'name',
  'species',
  'eyeHeight',
  'bodyRadius',
  'walkSpeed',
  'sprintSpeed',
  'jumpPower',
  'chargeJumpBonus',
  'climbSpeed',
  'fallDampening',
  'safeFallHeight',
  'fov',
  'staminaMax',
  'staminaDrainSprint',
  'staminaRegen',
  'canClimb',
  'canCarry',
  'scentRange',
  'pawModelConfig',
]);

export const EUROPEAN_SQUIRREL = Object.freeze({
  id: 'european-squirrel',
  name: 'Europäisches Eichhörnchen',
  species: 'Sciurus vulgaris',
  eyeHeight: 0.18,         // 18 cm ground-level perspective
  bodyRadius: 0.14,        // collision radius in meters
  walkSpeed: 4.4,          // m/s nimble scurrying
  sprintSpeed: 7.4,        // m/s fast burst
  jumpPower: 6.4,          // m/s base vertical impulse
  chargeJumpBonus: 3.4,    // additional m/s when jump button is held
  forwardJumpBoost: 3.8,   // forward leap impulse when jumping off branches/trunks
  climbSpeed: 4.2,         // m/s vertical & lateral climbing on trunks/fences
  fallDampening: 0.72,     // bushy tail reduces landing impact by 72%
  safeFallHeight: 4.5,     // meters before stamina cost on landing
  fov: 76,                 // wide natural squirrel field of view
  staminaMax: 100,
  staminaDrainSprint: 24,  // per second
  staminaDrainClimb: 6,    // light drain while climbing
  staminaRegen: 28,        // fast recovery when resting/walking
  canClimb: true,
  canCarry: true,
  maxCarryCount: 1,
  scentRange: 26,          // meters for scent-sense highlight
  headBobAmp: 0.018,       // subtle bobbing (disabled when stabilization is on)
  headBobFreq: 13.5,
  pawModelConfig: Object.freeze({
    furColor: 0x9b4822,
    innerColor: 0xd9a882,
    clawColor: 0x261a14,
    pawScale: 1.0,
    offsetY: -0.115,
    offsetZ: -0.22,
    spreadX: 0.095,
  }),
});

/**
 * Planned future profile templates (not yet playable in Vertical Slice 1.0.0)
 * demonstrating zero-refactor extensibility.
 */
export const PLANNED_PROFILES = Object.freeze({
  'red-fox': {
    id: 'red-fox',
    name: 'Rotfuchs',
    species: 'Vulpes vulpes',
    eyeHeight: 0.42,
    bodyRadius: 0.28,
    walkSpeed: 5.5,
    sprintSpeed: 10.5,
    jumpPower: 5.4,
    chargeJumpBonus: 1.8,
    climbSpeed: 0,
    fallDampening: 0.25,
    safeFallHeight: 2.5,
    fov: 72,
    staminaMax: 130,
    staminaDrainSprint: 18,
    staminaRegen: 22,
    canClimb: false,
    canCarry: true,
    scentRange: 45,
    pawModelConfig: { furColor: 0xb64b1e, innerColor: 0xe3d5c3, clawColor: 0x1e1a18, pawScale: 1.35, offsetY: -0.18, offsetZ: -0.28, spreadX: 0.14 },
  },
});

export const ANIMAL_PROFILES = Object.freeze({
  [EUROPEAN_SQUIRREL.id]: EUROPEAN_SQUIRREL,
});

export function validateAnimalProfile(profile) {
  if (!profile || typeof profile !== 'object') {
    throw new Error('AnimalProfile must be an object');
  }
  for (const key of REQUIRED_PROFILE_KEYS) {
    if (!(key in profile)) {
      throw new Error(`AnimalProfile missing required field: ${key}`);
    }
  }
  if (typeof profile.eyeHeight !== 'number' || profile.eyeHeight <= 0 || profile.eyeHeight > 3) {
    throw new Error(`Invalid eyeHeight: ${profile.eyeHeight}`);
  }
  if (typeof profile.walkSpeed !== 'number' || profile.walkSpeed <= 0) {
    throw new Error(`Invalid walkSpeed: ${profile.walkSpeed}`);
  }
  if (typeof profile.sprintSpeed !== 'number' || profile.sprintSpeed < profile.walkSpeed) {
    throw new Error(`Invalid sprintSpeed: ${profile.sprintSpeed}`);
  }
  if (typeof profile.fov !== 'number' || profile.fov < 40 || profile.fov > 120) {
    throw new Error(`Invalid fov: ${profile.fov}`);
  }
  if (typeof profile.fallDampening !== 'number' || profile.fallDampening < 0 || profile.fallDampening > 1) {
    throw new Error(`Invalid fallDampening: ${profile.fallDampening}`);
  }
  return true;
}

export function getAnimalProfile(id = EUROPEAN_SQUIRREL.id) {
  const profile = ANIMAL_PROFILES[id];
  if (!profile) {
    throw new Error(`Unknown animal profile: ${id}`);
  }
  validateAnimalProfile(profile);
  return profile;
}
