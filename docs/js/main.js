import * as THREE from '../vendor/three/three.module.min.js';
import { getAnimalProfile, EUROPEAN_SQUIRREL } from './animal-profile.js';
import { getZoneAt, getTerrainHeight, findNearestClimbableTrunk, findNearestClimbableFence } from './world-math.js';
import { buildWorld } from './world.js';
import { SquirrelController } from './controller.js';
import { GameplayManager } from './gameplay.js';
import { ProceduralAudio } from './audio.js';

const STORAGE_PREFIX = 'waldpfote.v1.';

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + 'settings');
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      quality: parsed.quality || 'medium',
      lighting: parsed.lighting || 'golden-hour',
      stabilization: !!parsed.stabilization,
      autoClimb: parsed.autoClimb !== false,
      sound: parsed.sound !== false,
    };
  } catch {
    return { quality: 'medium', lighting: 'golden-hour', stabilization: false, autoClimb: true, sound: true };
  }
}

function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_PREFIX + 'settings', JSON.stringify(settings));
  } catch {}
}

function loadBestStashes() {
  try {
    return Number(localStorage.getItem(STORAGE_PREFIX + 'bestStashes') || '0');
  } catch {
    return 0;
  }
}

function saveBestStashes(n) {
  try {
    const prev = loadBestStashes();
    if (n > prev) localStorage.setItem(STORAGE_PREFIX + 'bestStashes', String(n));
  } catch {}
}

const ZONE_LABELS = {
  forest: 'Mischwald',
  park: 'Waldrand',
  road: 'Straße',
  town: 'Stadtrand',
};

// DOM Elements
const canvas = document.getElementById('webgl-canvas');
const hud = document.getElementById('hud');
const startScreen = document.getElementById('start-screen');
const pauseScreen = document.getElementById('pause-screen');
const dangerVignette = document.getElementById('danger-vignette');
const stashCountEl = document.getElementById('stash-count');
const zoneLabelEl = document.getElementById('zone-label');
const staminaFillEl = document.getElementById('stamina-fill');
const toastEl = document.getElementById('toast');
const contextBadgeEl = document.getElementById('context-badge');
const bestRecordStartEl = document.getElementById('best-record-start');
const installNoteEl = document.getElementById('install-note');

const btnPlay = document.getElementById('btn-play');
const btnPause = document.getElementById('btn-pause');
const btnResume = document.getElementById('btn-resume');
const btnRestart = document.getElementById('btn-restart');
const btnScent = document.getElementById('btn-scent');
const btnInstallStart = document.getElementById('btn-install-start');
const btnInstallPause = document.getElementById('btn-install-pause');

const btnInteract = document.getElementById('btn-interact');
const btnClimb = document.getElementById('btn-climb');
const btnSprint = document.getElementById('btn-sprint');
const btnJump = document.getElementById('btn-jump');

const selQuality = document.getElementById('sel-quality');
const selLighting = document.getElementById('sel-lighting');
const chkStabilize = document.getElementById('chk-stabilize');
const chkAutoClimb = document.getElementById('chk-autoclimb');
const chkSound = document.getElementById('chk-sound');

const joystickZone = document.getElementById('joystick-zone');
const joystickKnob = document.getElementById('joystick-knob');
const lookZone = document.getElementById('look-zone');

// Toast helper
let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 3400);
}

// Settings & PWA Install
const settings = loadSettings();
selQuality.value = settings.quality;
selLighting.value = settings.lighting;
chkStabilize.checked = settings.stabilization;
chkAutoClimb.checked = settings.autoClimb;
chkSound.checked = settings.sound;

const bestInitial = loadBestStashes();
if (bestInitial > 0) {
  bestRecordStartEl.textContent = `Bisheriger Bestwert: ${bestInitial} vergrabene Vorräte`;
}

let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  btnInstallStart.classList.remove('hidden');
  installNoteEl.textContent = 'App kann direkt auf dem Startbildschirm installiert werden.';
});

async function handleInstallClick() {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const res = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    if (res && res.outcome === 'accepted') {
      installNoteEl.textContent = 'Installation gestartet.';
      btnInstallStart.classList.add('hidden');
    }
  } else {
    installNoteEl.textContent = 'Im Browser-Menü „Zum Startbildschirm hinzufügen“ wählen, falls der direkte Dialog nicht verfügbar ist.';
  }
}
btnInstallStart.addEventListener('click', handleInstallClick);
btnInstallPause.addEventListener('click', handleInstallClick);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// Three.js Renderer & Scene
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: settings.quality !== 'low',
  powerPreference: 'high-performance',
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = settings.quality !== 'low';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(EUROPEAN_SQUIRREL.fov, window.innerWidth / window.innerHeight, 0.05, 220);
scene.add(camera);

const profile = getAnimalProfile(EUROPEAN_SQUIRREL.id);
const worldData = buildWorld(scene, renderer, {
  quality: settings.quality,
  lighting: settings.lighting,
});

const audio = new ProceduralAudio();
audio.setEnabled(settings.sound);

const controller = new SquirrelController(camera, scene, profile, worldData, {
  stabilization: settings.stabilization,
  autoClimb: settings.autoClimb,
});
const gameplay = new GameplayManager(scene, worldData, audio, showToast);

let mode = 'menu'; // 'menu' | 'playing' | 'paused'
let menuOrbitAngle = 0.5;

function setMode(next) {
  mode = next;
  startScreen.classList.toggle('hidden', mode !== 'menu');
  pauseScreen.classList.toggle('hidden', mode !== 'paused');
  hud.classList.toggle('hidden', mode !== 'playing');
  if (mode !== 'playing' && document.pointerLockElement === canvas) {
    document.exitPointerLock?.();
  }
}

btnPlay.addEventListener('click', () => {
  audio.unlock();
  setMode('playing');
  showToast('Sammle eine Eichel und vergrabe sie im Waldboden.');
});

btnPause.addEventListener('click', () => setMode('paused'));
btnResume.addEventListener('click', () => {
  audio.unlock();
  setMode('playing');
});
btnRestart.addEventListener('click', () => {
  window.location.reload();
});
btnScent.addEventListener('click', () => {
  audio.unlock();
  gameplay.triggerScentPulse();
});

// Settings Handlers
selQuality.addEventListener('change', () => {
  settings.quality = selQuality.value;
  worldData.applyQuality(settings.quality);
  saveSettings(settings);
});
selLighting.addEventListener('change', () => {
  settings.lighting = selLighting.value;
  worldData.applyLighting(settings.lighting);
  saveSettings(settings);
});
chkStabilize.addEventListener('change', () => {
  settings.stabilization = chkStabilize.checked;
  controller.stabilization = settings.stabilization;
  saveSettings(settings);
});
chkAutoClimb.addEventListener('change', () => {
  settings.autoClimb = chkAutoClimb.checked;
  controller.autoClimb = settings.autoClimb;
  saveSettings(settings);
});
chkSound.addEventListener('change', () => {
  settings.sound = chkSound.checked;
  audio.setEnabled(settings.sound);
  saveSettings(settings);
});

// Desktop Keyboard & Pointer Lock
window.addEventListener('keydown', (e) => {
  if (mode !== 'playing') {
    if (e.code === 'Escape' && mode === 'paused') setMode('playing');
    return;
  }
  controller.keys.add(e.code);
  if (e.code === 'KeyE') controller.triggerClimbToggle();
  if (e.code === 'KeyF') gameplay.interact(controller);
  if (e.code === 'KeyQ') gameplay.triggerScentPulse();
  if (e.code === 'Escape') setMode('paused');
});

window.addEventListener('keyup', (e) => {
  controller.keys.delete(e.code);
});

canvas.addEventListener('click', () => {
  if (mode === 'playing' && !('ontouchstart' in window)) {
    audio.unlock();
    canvas.requestPointerLock?.();
  }
});

window.addEventListener('mousemove', (e) => {
  if (mode === 'playing' && document.pointerLockElement === canvas) {
    controller.lookBy(e.movementX * 0.0028, e.movementY * 0.0024);
  }
});

// Mobile Virtual Joystick
let joyTouchId = null;
let joyCenter = { x: 0, y: 0 };
const JOY_MAX_R = 38;

function updateJoystick(clientX, clientY) {
  const dx = clientX - joyCenter.x;
  const dy = clientY - joyCenter.y;
  const dist = Math.hypot(dx, dy);
  const clamped = Math.min(dist, JOY_MAX_R);
  const ang = Math.atan2(dy, dx);
  const kx = Math.cos(ang) * clamped;
  const ky = Math.sin(ang) * clamped;
  joystickKnob.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`;
  controller.touchMove.x = kx / JOY_MAX_R;
  controller.touchMove.y = -ky / JOY_MAX_R;
}

function resetJoystick() {
  joyTouchId = null;
  joystickKnob.style.transform = 'translate(-50%, -50%)';
  controller.touchMove.x = 0;
  controller.touchMove.y = 0;
}

joystickZone.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  audio.unlock();
  joyTouchId = e.pointerId;
  const rect = joystickZone.getBoundingClientRect();
  joyCenter = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  joystickZone.setPointerCapture?.(e.pointerId);
  updateJoystick(e.clientX, e.clientY);
});

joystickZone.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joyTouchId) return;
  e.preventDefault();
  updateJoystick(e.clientX, e.clientY);
});

joystickZone.addEventListener('pointerup', (e) => {
  if (e.pointerId === joyTouchId) resetJoystick();
});
joystickZone.addEventListener('pointercancel', resetJoystick);

// Right-half drag-to-look
let lookPointerId = null;
let lastLook = { x: 0, y: 0 };

lookZone.addEventListener('pointerdown', (e) => {
  if (mode !== 'playing') return;
  audio.unlock();
  lookPointerId = e.pointerId;
  lastLook = { x: e.clientX, y: e.clientY };
  lookZone.setPointerCapture?.(e.pointerId);
});

lookZone.addEventListener('pointermove', (e) => {
  if (e.pointerId !== lookPointerId) return;
  const dx = e.clientX - lastLook.x;
  const dy = e.clientY - lastLook.y;
  lastLook = { x: e.clientX, y: e.clientY };
  controller.lookBy(dx * 0.0052, dy * 0.0044);
});

lookZone.addEventListener('pointerup', (e) => {
  if (e.pointerId === lookPointerId) lookPointerId = null;
});
lookZone.addEventListener('pointercancel', () => { lookPointerId = null; });

// Touch Action Buttons
btnJump.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  audio.unlock();
  btnJump.classList.add('active');
  if (controller.state.climb) {
    controller.triggerJumpPress();
  } else {
    controller.setJumpHeld(true);
  }
});
const releaseJump = () => {
  btnJump.classList.remove('active');
  controller.setJumpHeld(false);
};
btnJump.addEventListener('pointerup', releaseJump);
btnJump.addEventListener('pointercancel', releaseJump);

btnSprint.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  controller.touchSprint = true;
  btnSprint.classList.add('active');
});
const releaseSprint = () => {
  controller.touchSprint = false;
  btnSprint.classList.remove('active');
};
btnSprint.addEventListener('pointerup', releaseSprint);
btnSprint.addEventListener('pointercancel', releaseSprint);

btnClimb.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  audio.unlock();
  controller.triggerClimbToggle();
});

btnInteract.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  audio.unlock();
  gameplay.interact(controller);
});

// Resize handling (portrait <-> landscape on mobile)
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Animation Loop
let lastTime = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  if (mode === 'menu') {
    // Atmospheric live 3D forest preview orbit behind start screen
    menuOrbitAngle += dt * 0.14;
    const cx = Math.sin(menuOrbitAngle) * 10 - 2;
    const cz = Math.cos(menuOrbitAngle) * 10 - 10;
    const cy = getTerrainHeight(cx, cz) + 3.2;
    camera.position.set(cx, cy, cz);
    camera.lookAt(-1.5, 2.8, -12.5);
    renderer.render(scene, camera);
    return;
  }

  if (mode === 'playing') {
    const events = controller.update(dt);
    if (events.stepTick) audio.playStep();
    if (events.jumped) audio.playJump();

    const gp = gameplay.update(dt, controller, profile.scentRange);
    audio.updateAmbience(dt, controller.state.z);

    // Update HUD
    stashCountEl.textContent = `${gp.stashes} / ${gp.goal} Vorräte`;
    if (gp.stashes > 0) saveBestStashes(gp.stashes);

    const zone = getZoneAt(controller.state.x, controller.state.z);
    zoneLabelEl.textContent = ZONE_LABELS[zone] || 'Mischwald';

    const stamPct = Math.round((controller.state.stamina / profile.staminaMax) * 100);
    staminaFillEl.style.width = `${stamPct}%`;
    dangerVignette.style.opacity = gp.danger > 0.18 ? String(Math.min(0.95, gp.danger)) : '0';

    // Context action button & badge
    const hint = gameplay.getContextHint(controller);
    const canClimbNow = !controller.state.climb && (
      findNearestClimbableTrunk(controller.state.x, controller.state.y, controller.state.z, worldData.trunks, 0.85) ||
      findNearestClimbableFence(controller.state.x, controller.state.y, controller.state.z, worldData.fences, 0.75)
    );
    btnClimb.classList.toggle('active', !!controller.state.climb);
    btnClimb.textContent = controller.state.climb ? 'Loslassen' : 'Klettern';

    if (hint) {
      btnInteract.textContent = hint.action === 'bury' ? 'Vergraben' : 'Greifen';
      contextBadgeEl.textContent = hint.label;
      contextBadgeEl.classList.remove('hidden');
    } else if (canClimbNow) {
      btnInteract.textContent = 'Greifen';
      contextBadgeEl.textContent = 'Klettern verfügbar';
      contextBadgeEl.classList.remove('hidden');
    } else {
      btnInteract.textContent = 'Greifen';
      contextBadgeEl.classList.add('hidden');
    }
  }

  renderer.render(scene, camera);
}
requestAnimationFrame(animate);

// Lightweight test/verification hook (does not affect normal gameplay)
window.__WALDPFOTE__ = {
  getState: () => ({
    mode,
    x: controller.state.x,
    y: controller.state.y,
    z: controller.state.z,
    yaw: controller.state.yaw,
    pitch: controller.state.pitch,
    climbing: !!controller.state.climb,
    stashes: gameplay.foraging.stashes.length,
    carrying: !!gameplay.foraging.carrying,
    zone: getZoneAt(controller.state.x, controller.state.z),
  }),
  teleport: (x, y, z, yaw = 0, pitch = 0) => {
    controller.state.x = x;
    controller.state.y = y;
    controller.state.z = z;
    controller.state.vx = 0;
    controller.state.vy = 0;
    controller.state.vz = 0;
    controller.state.yaw = yaw;
    controller.state.pitch = pitch;
    controller.state.climb = null;
    controller.smoothCamY = y + profile.eyeHeight;
  },
  triggerClimb: () => controller.triggerClimbToggle(),
  triggerInteract: () => gameplay.interact(controller),
};
