import * as THREE from '../vendor/three/three.module.min.js';
import { clamp, getTerrainHeight } from './world-math.js';
import {
  GRAVITY,
  createControllerState,
  computeJumpVelocity,
  stepControllerState,
} from './controller-state.js';

export class SquirrelController {
  constructor(camera, scene, profile, worldData, options = {}) {
    this.camera = camera;
    this.scene = scene;
    this.profile = profile;
    this.worldData = worldData;
    this.stabilization = !!options.stabilization;
    this.autoClimb = options.autoClimb !== false;

    const startX = -2.0;
    const startZ = -18.5;
    const startY = getTerrainHeight(startX, startZ);
    this.state = createControllerState(profile, { x: startX, y: startY, z: startZ });

    this.camera.fov = profile.fov;
    this.camera.updateProjectionMatrix();

    // Smooth camera Y interpolation for Motion-Sickness-Schutz
    this.smoothCamY = startY + profile.eyeHeight;

    // Input state
    this.keys = new Set();
    this.touchMove = { x: 0, y: 0 };
    this.touchSprint = false;
    this.touchJumpHeld = false;
    this.pendingJumpPress = false;
    this.pendingClimbPress = false;
    this.carryingNut = false;

    // Build visible foreground squirrel paws + carried acorn + jump arc dots
    this._buildPaws();
    this._buildJumpArc();
    this._syncCamera(0.016);
  }

  _buildPaws() {
    const cfg = this.profile.pawModelConfig;
    this.pawRig = new THREE.Group();
    this.camera.add(this.pawRig);

    const furMat = new THREE.MeshStandardMaterial({ color: cfg.furColor, roughness: 0.88 });
    const innerMat = new THREE.MeshStandardMaterial({ color: cfg.innerColor, roughness: 0.85 });
    const clawMat = new THREE.MeshStandardMaterial({ color: cfg.clawColor, roughness: 0.45 });

    const makePaw = (side) => {
      const g = new THREE.Group();
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.019, 0.09, 5, 8), furMat);
      arm.rotation.x = Math.PI * 0.44;
      arm.position.set(0, -0.01, 0.03);
      g.add(arm);

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), innerMat);
      hand.scale.set(0.9, 0.65, 1.2);
      hand.position.set(0, -0.015, -0.025);
      g.add(hand);

      // 4 tiny curved toes/claws
      for (let t = -1.5; t <= 1.5; t += 1) {
        const claw = new THREE.Mesh(new THREE.ConeGeometry(0.0045, 0.022, 5), clawMat);
        claw.rotation.x = -Math.PI * 0.58;
        claw.position.set(t * 0.0085, -0.018, -0.05);
        g.add(claw);
      }

      g.position.set(side * cfg.spreadX, cfg.offsetY, cfg.offsetZ);
      g.scale.setScalar(cfg.pawScale);
      return g;
    };

    this.leftPaw = makePaw(-1);
    this.rightPaw = makePaw(1);
    this.pawRig.add(this.leftPaw);
    this.pawRig.add(this.rightPaw);

    // Subtle whiskers at bottom periphery (optional visual cue for 18 cm animal POV)
    const whiskerMat = new THREE.MeshBasicMaterial({ color: 0x3b2a1e, transparent: true, opacity: 0.4 });
    for (const side of [-1, 1]) {
      for (let i = 0; i < 2; i++) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.0007, 0.0004, 0.09, 4), whiskerMat);
        w.rotation.z = side * (1.28 + i * 0.16);
        w.position.set(side * 0.07, -0.105 - i * 0.01, -0.15);
        this.pawRig.add(w);
      }
    }

    // Carried acorn visible between the paws
    this.carriedAcorn = new THREE.Group();
    const nutBody = new THREE.Mesh(
      new THREE.SphereGeometry(0.024, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xb67a32, roughness: 0.48 })
    );
    nutBody.scale.set(0.88, 1.15, 0.88);
    const nutCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.025, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshStandardMaterial({ color: 0x5d3d20, roughness: 0.9 })
    );
    nutCap.position.y = 0.009;
    this.carriedAcorn.add(nutBody, nutCap);
    this.carriedAcorn.position.set(0, cfg.offsetY + 0.015, cfg.offsetZ - 0.04);
    this.carriedAcorn.visible = false;
    this.pawRig.add(this.carriedAcorn);
  }

  _buildJumpArc() {
    this.arcDots = [];
    const dotGeo = new THREE.SphereGeometry(0.06, 6, 6);
    const dotMat = new THREE.MeshBasicMaterial({
      color: 0xffd27d,
      transparent: true,
      opacity: 0.72,
    });
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(dotGeo, dotMat);
      m.visible = false;
      this.scene.add(m);
      this.arcDots.push(m);
    }
  }

  setCarryingNut(hasNut) {
    this.carryingNut = !!hasNut;
    this.carriedAcorn.visible = this.carryingNut;
  }

  lookBy(dx, dy) {
    this.state.yaw -= dx;
    this.state.pitch = clamp(this.state.pitch - dy, -1.25, 1.32);
  }

  triggerJumpPress() {
    this.pendingJumpPress = true;
  }

  setJumpHeld(held) {
    this.touchJumpHeld = held;
  }

  triggerClimbToggle() {
    this.pendingClimbPress = true;
  }

  resetPosition(pos) {
    const x = pos?.x ?? -2.0;
    const z = pos?.z ?? -18.5;
    const y = pos?.y ?? getTerrainHeight(x, z);
    this.state.x = x;
    this.state.y = y;
    this.state.z = z;
    this.state.vx = 0;
    this.state.vy = 0;
    this.state.vz = 0;
    this.state.climb = null;
    this.state.grounded = true;
    this.smoothCamY = y + this.profile.eyeHeight;
  }

  update(dt) {
    let moveX = this.touchMove.x;
    let moveY = this.touchMove.y;

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveY += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveY -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;

    moveX = clamp(moveX, -1, 1);
    moveY = clamp(moveY, -1, 1);

    const sprint = this.touchSprint || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const jumpHeld = this.touchJumpHeld || this.keys.has('Space');

    const events = stepControllerState(
      this.state,
      this.profile,
      this.worldData,
      {
        moveX,
        moveY,
        sprint,
        jumpPressed: this.pendingJumpPress,
        jumpHeld,
        climbPressed: this.pendingClimbPress,
        autoClimb: this.autoClimb,
      },
      dt
    );

    this.pendingJumpPress = false;
    this.pendingClimbPress = false;

    this._syncCamera(dt);
    this._animatePaws(dt);
    this._updateJumpArc();
    return events;
  }

  _syncCamera(dt) {
    const targetY = this.state.y + this.profile.eyeHeight;
    const lerpRate = this.stabilization ? 10 : 22;
    this.smoothCamY += (targetY - this.smoothCamY) * Math.min(1, lerpRate * dt);

    let bobY = 0;
    let bobX = 0;
    if (!this.stabilization && this.state.grounded && this.state.speed2D > 0.4) {
      const amp = this.profile.headBobAmp * clamp(this.state.speed2D / this.profile.walkSpeed, 0.3, 1.3);
      bobY = Math.abs(Math.sin(this.state.walkPhase)) * amp;
      bobX = Math.cos(this.state.walkPhase) * amp * 0.4;
    }

    this.camera.position.set(this.state.x + bobX, this.smoothCamY + bobY, this.state.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.state.yaw;
    this.camera.rotation.x = this.state.pitch;
    this.camera.rotation.z = 0;
  }

  _animatePaws(dt) {
    const cfg = this.profile.pawModelConfig;
    const phase = this.state.walkPhase;

    if (this.state.climb) {
      // Climbing grip alternation up/down
      const lOff = Math.sin(phase) * 0.032;
      const rOff = -Math.sin(phase) * 0.032;
      this.leftPaw.position.set(-cfg.spreadX * 1.05, cfg.offsetY + 0.035 + lOff, cfg.offsetZ - 0.02);
      this.rightPaw.position.set(cfg.spreadX * 1.05, cfg.offsetY + 0.035 + rOff, cfg.offsetZ - 0.02);
    } else if (!this.state.grounded) {
      // Stretched forward during leap
      this.leftPaw.position.set(-cfg.spreadX * 0.9, cfg.offsetY + 0.03, cfg.offsetZ - 0.05);
      this.rightPaw.position.set(cfg.spreadX * 0.9, cfg.offsetY + 0.03, cfg.offsetZ - 0.05);
    } else if (this.state.speed2D > 0.35) {
      const stride = Math.sin(phase) * 0.022;
      const lift = Math.max(0, Math.cos(phase)) * 0.016;
      this.leftPaw.position.set(-cfg.spreadX, cfg.offsetY + lift, cfg.offsetZ + stride);
      this.rightPaw.position.set(cfg.spreadX, cfg.offsetY + Math.max(0, -Math.cos(phase)) * 0.016, cfg.offsetZ - stride);
    } else {
      // Gentle idle breathing
      const t = performance.now() * 0.0025;
      const breath = Math.sin(t) * 0.003;
      this.leftPaw.position.set(-cfg.spreadX, cfg.offsetY + breath, cfg.offsetZ);
      this.rightPaw.position.set(cfg.spreadX, cfg.offsetY + breath, cfg.offsetZ);
    }

    if (this.carryingNut) {
      this.leftPaw.position.x *= 0.6;
      this.rightPaw.position.x *= 0.6;
      this.carriedAcorn.rotation.y += dt * 0.9;
    }
  }

  _updateJumpArc() {
    const showArc = this.state.chargingJump && this.state.jumpChargeTime > 0.07;
    if (!showArc) {
      for (const dot of this.arcDots) dot.visible = false;
      return;
    }
    const vy0 = computeJumpVelocity(this.profile, this.state.jumpChargeTime);
    const chargeRatio = clamp(this.state.jumpChargeTime / 0.45, 0, 1);
    const forwardX = -Math.sin(this.state.yaw);
    const forwardZ = -Math.cos(this.state.yaw);
    const boost = (this.profile.forwardJumpBoost || 3.8) * (0.35 + 0.65 * chargeRatio);
    const vx = this.state.vx + forwardX * boost;
    const vz = this.state.vz + forwardZ * boost;

    for (let i = 0; i < this.arcDots.length; i++) {
      const t = (i + 1) * 0.085;
      const px = this.state.x + vx * t;
      const py = this.state.y + 0.14 + vy0 * t - 0.5 * GRAVITY * t * t;
      const pz = this.state.z + vz * t;
      const dot = this.arcDots[i];
      dot.position.set(px, py, pz);
      dot.visible = py > getTerrainHeight(px, pz) - 0.2;
    }
  }
}
