import * as THREE from '../vendor/three/three.module.min.js';
import { getTerrainHeight, isSoftBurySoil, WORLD_HALF_SIZE } from './world-math.js';
import {
  STASH_GOAL,
  createForagingState,
  findNearestNut,
  tryPickupNut,
  tryBuryNut,
  evaluateCatThreat,
  evaluateHawkThreat,
  checkCarCollision,
} from './gameplay-logic.js';

function createAcornMesh(kind = 'acorn') {
  const g = new THREE.Group();
  const bodyColor = kind === 'hazelnut' ? 0x9b5a25 : 0xc08238;
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 10, 8),
    new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.42 })
  );
  body.scale.set(0.88, kind === 'hazelnut' ? 1.0 : 1.18, 0.88);
  body.position.y = 0.1;
  body.castShadow = true;

  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.095, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new THREE.MeshStandardMaterial({ color: 0x5c3c1e, roughness: 0.9 })
  );
  cap.position.y = 0.145;
  g.add(body, cap);

  // Subtle scent-sense beam (hidden unless Geruchssinn is active)
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.18, 2.8, 8, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xffd56a,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  beam.position.y = 1.45;
  beam.visible = false;
  g.add(beam);
  g.userData.beam = beam;
  return g;
}

function createStashMoundMesh() {
  const g = new THREE.Group();
  const mound = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5),
    new THREE.MeshStandardMaterial({ color: 0x4b3520, roughness: 0.95 })
  );
  mound.scale.set(1.1, 0.55, 1.1);
  g.add(mound);

  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.22, 3.2, 8, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x62e698,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  beam.position.y = 1.6;
  beam.visible = false;
  g.add(beam);
  g.userData.beam = beam;
  return g;
}

function createCarMesh(colorHex) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.45 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x22303c, roughness: 0.15, metalness: 0.7 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.85 });

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.78, 1.85), bodyMat);
  chassis.position.y = 0.65;
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  g.add(chassis);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.62, 1.62), glassMat);
  cabin.position.set(-0.15, 1.32, 0);
  cabin.castShadow = true;
  g.add(cabin);

  // Wheels
  const wheels = [];
  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12);
  wheelGeo.rotateX(Math.PI / 2);
  for (const wx of [-1.25, 1.25]) {
    for (const wz of [-0.92, 0.92]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, 0.34, wz);
      g.add(w);
      wheels.push(w);
    }
  }

  // Headlights (+X front) & taillights (-X rear)
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff5cc });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xe63529 });
  for (const wz of [-0.62, 0.62]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 0.28), headMat);
    hl.position.set(2.06, 0.68, wz);
    g.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.26), tailMat);
    tl.position.set(-2.06, 0.68, wz);
    g.add(tl);
  }
  g.userData.wheels = wheels;
  return g;
}

function createCatMesh() {
  const g = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ color: 0xc87436, roughness: 0.85 });
  const belly = new THREE.MeshStandardMaterial({ color: 0xead7c0, roughness: 0.9 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x9de65c });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.42, 6, 8), fur);
  torso.rotation.x = Math.PI / 2;
  torso.position.set(0, 0.28, 0);
  torso.castShadow = true;
  g.add(torso);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), fur);
  head.position.set(0, 0.37, 0.3);
  head.castShadow = true;
  g.add(head);

  for (const sx of [-0.07, 0.07]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.09, 4), fur);
    ear.position.set(sx, 0.49, 0.3);
    g.add(ear);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 6), eyeMat);
    eye.position.set(sx * 0.68, 0.39, 0.41);
    g.add(eye);
  }

  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), belly);
  chest.position.set(0, 0.26, 0.2);
  g.add(chest);

  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 0.42, 6), fur);
  tail.position.set(0, 0.42, -0.34);
  tail.rotation.x = -0.55;
  g.add(tail);
  g.userData.tail = tail;

  const legs = [];
  for (const lx of [-0.08, 0.08]) {
    for (const lz of [-0.18, 0.18]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.024, 0.26, 6), fur);
      leg.position.set(lx, 0.13, lz);
      g.add(leg);
      legs.push(leg);
    }
  }
  g.userData.legs = legs;
  return g;
}

function createHawkMesh() {
  const g = new THREE.Group();
  const feather = new THREE.MeshStandardMaterial({ color: 0x4b3828, roughness: 0.85 });
  const breast = new THREE.MeshStandardMaterial({ color: 0xbda788, roughness: 0.88 });

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.55, 6, 8), breast);
  body.rotation.x = Math.PI / 2;
  g.add(body);

  const leftWing = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.05, 0.42), feather);
  leftWing.position.set(-0.76, 0.04, 0.05);
  const rightWing = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.05, 0.42), feather);
  rightWing.position.set(0.76, 0.04, 0.05);
  g.add(leftWing, rightWing);

  const tailFan = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.48, 4), feather);
  tailFan.rotation.x = -Math.PI / 2;
  tailFan.scale.set(1.2, 1, 0.18);
  tailFan.position.set(0, 0, -0.52);
  g.add(tailFan);

  g.userData.leftWing = leftWing;
  g.userData.rightWing = rightWing;
  return g;
}

export class GameplayManager {
  constructor(scene, worldData, audio, onToast) {
    this.scene = scene;
    this.worldData = worldData;
    this.audio = audio;
    this.onToast = onToast || (() => {});

    this.scentTimer = 0;
    this.dangerLevel = 0;
    this.heartbeatTimer = 0;
    this.hazardCooldown = 0;

    this._initNuts();
    this._initCars();
    this._initCat();
    this._initHawk();
  }

  _initNuts() {
    const nutPositions = [
      // Immediate nearby acorns near spawn (-2, -18.5) so player sees & grabs one quickly
      { x: -1.8, z: -15.6, kind: 'acorn' },
      { x: -3.4, z: -13.8, kind: 'hazelnut' },
      { x: 1.2, z: -14.2, kind: 'acorn' },
      // Forest floor & clearing
      { x: -6.8, z: -9.5, kind: 'acorn' },
      { x: 3.8, z: -9.2, kind: 'hazelnut' },
      { x: -1.5, z: -4.5, kind: 'acorn' },
      { x: 5.5, z: -2.0, kind: 'acorn' },
      { x: -9.5, z: 2.0, kind: 'hazelnut' },
      { x: 6.5, z: 5.5, kind: 'acorn' },
      { x: -3.8, z: 9.8, kind: 'acorn' },
      { x: 2.8, z: 12.2, kind: 'hazelnut' },
      { x: -12.5, z: -15.5, kind: 'acorn' },
      { x: 10.5, z: -16.0, kind: 'acorn' },
      { x: -16.5, z: -4.5, kind: 'hazelnut' },
      { x: 15.0, z: -7.5, kind: 'acorn' },
      { x: -14.0, z: 9.5, kind: 'acorn' },
      { x: 14.5, z: 11.5, kind: 'hazelnut' },
      { x: -6.0, z: -22.5, kind: 'acorn' },
      { x: 4.5, z: -23.0, kind: 'acorn' },
      // Park edge & near wooden fences
      { x: -7.5, z: 19.5, kind: 'hazelnut' },
      { x: 1.0, z: 20.8, kind: 'acorn' },
      { x: 9.5, z: 19.8, kind: 'acorn' },
      { x: -15.0, z: 21.0, kind: 'hazelnut' },
      // Town-edge gardens (high reward across the road!)
      { x: -18.5, z: 40.5, kind: 'hazelnut' },
      { x: -5.0, z: 39.8, kind: 'acorn' },
      { x: 7.5, z: 40.2, kind: 'hazelnut' },
      { x: 19.5, z: 40.0, kind: 'acorn' },
      { x: 25.0, z: 39.5, kind: 'hazelnut' },
    ].map((p) => ({ ...p, y: getTerrainHeight(p.x, p.z) }));

    // Add 6 elevated canopy branch nuts to reward climbing!
    const branchSamples = this.worldData.platforms
      .filter((p) => p.kind === 'segment' && p.surface === 'branch')
      .slice(0, 6);
    for (let i = 0; i < branchSamples.length; i++) {
      const b = branchSamples[i];
      nutPositions.push({
        x: (b.ax + b.bx) * 0.5,
        y: (b.ay + b.by) * 0.5 + 0.04,
        z: (b.az + b.bz) * 0.5,
        kind: i % 2 === 0 ? 'hazelnut' : 'acorn',
      });
    }

    this.foraging = createForagingState(nutPositions);
    this.nutMeshes = new Map();
    this.stashMeshes = [];

    for (const nut of this.foraging.nuts) {
      const mesh = createAcornMesh(nut.kind);
      mesh.position.set(nut.x, nut.y, nut.z);
      this.scene.add(mesh);
      this.nutMeshes.set(nut.id, mesh);
    }
  }

  _initCars() {
    const carConfigs = [
      { x: -42, z: 28.2, dir: 1, speed: 9.2, color: 0x3b5875 },
      { x: 14, z: 28.2, dir: 1, speed: 8.6, color: 0x8e382e },
      { x: 46, z: 32.8, dir: -1, speed: 9.8, color: 0xc9c6be },
      { x: -12, z: 32.8, dir: -1, speed: 8.9, color: 0x344a3d },
    ];
    this.cars = carConfigs.map((cfg) => {
      const mesh = createCarMesh(cfg.color);
      mesh.position.set(cfg.x, 0, cfg.z);
      if (cfg.dir < 0) mesh.rotation.y = Math.PI;
      this.scene.add(mesh);
      return { ...cfg, mesh, honkCooldown: 0 };
    });
  }

  _initCat() {
    this.cat = {
      x: 6,
      z: 20.5,
      yaw: 0,
      mode: 'patrol',
      patrolDir: 1,
      hissCooldown: 0,
      mesh: createCatMesh(),
    };
    this.cat.mesh.position.set(this.cat.x, getTerrainHeight(this.cat.x, this.cat.z), this.cat.z);
    this.scene.add(this.cat.mesh);
  }

  _initHawk() {
    this.hawk = {
      angle: 0,
      centerX: 1,
      centerZ: -2,
      radius: 14,
      altitude: 19,
      x: 15,
      y: 19,
      z: -2,
      exposureTime: 0,
      screechCooldown: 0,
      mesh: createHawkMesh(),
    };
    this.scene.add(this.hawk.mesh);

    // Distinct moving hawk shadow on the ground!
    this.hawkShadow = new THREE.Mesh(
      new THREE.CircleGeometry(1.55, 16),
      new THREE.MeshBasicMaterial({
        color: 0x0b0e0a,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
    );
    this.hawkShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.hawkShadow);
  }

  triggerScentPulse() {
    this.scentTimer = 5.5;
    this.audio.playScentPulse();
    this.onToast('Geruchssinn aktiv (5 s)');
  }

  interact(controller) {
    const s = controller.state;
    if (this.foraging.carrying) {
      const res = tryBuryNut(this.foraging, s.x, s.y, s.z, s.grounded);
      if (res.ok) {
        controller.setCarryingNut(false);
        const mound = createStashMoundMesh();
        mound.position.set(res.stash.x, res.stash.y, res.stash.z);
        this.scene.add(mound);
        this.stashMeshes.push(mound);
        this.audio.playBury();
        if (res.justCompleted) {
          this.onToast(`Wintervorrat komplett (${STASH_GOAL} / ${STASH_GOAL}). Freies Erkunden aktiv.`);
        } else {
          this.onToast(`Vorrat vergraben (${res.totalStashes} / ${STASH_GOAL})`);
        }
        return res;
      }
      if (res.reason === 'hard_surface') {
        this.onToast('Hier ist der Boden zu hart – im Wald oder Park vergraben.');
      } else if (res.reason === 'not_grounded') {
        this.onToast('Zum Vergraben zuerst auf den Boden gehen.');
      }
      return res;
    }

    const res = tryPickupNut(this.foraging, s.x, s.y, s.z, 1.85);
    if (res.ok) {
      const mesh = this.nutMeshes.get(res.nut.id);
      if (mesh) mesh.visible = false;
      controller.setCarryingNut(true);
      this.audio.playPickup();
      this.onToast(res.nut.kind === 'hazelnut' ? 'Haselnuss gesammelt – im Waldboden vergraben.' : 'Eichel gesammelt – im Waldboden vergraben.');
      return res;
    }
    return res;
  }

  getContextHint(controller) {
    const s = controller.state;
    if (this.foraging.carrying) {
      if (s.grounded && isSoftBurySoil(s.x, s.z)) {
        return { action: 'bury', label: 'Vergraben' };
      }
      return { action: 'carry', label: 'Waldboden suchen' };
    }
    const nearNut = findNearestNut(this.foraging, s.x, s.y, s.z, 2.0);
    if (nearNut) {
      return { action: 'pickup', label: nearNut.kind === 'hazelnut' ? 'Haselnuss greifen' : 'Eichel greifen' };
    }
    return null;
  }

  update(dt, controller, scentRange = 26) {
    const s = controller.state;
    if (this.hazardCooldown > 0) this.hazardCooldown = Math.max(0, this.hazardCooldown - dt);

    // 1. Scent-sense beam visibility
    if (this.scentTimer > 0) this.scentTimer = Math.max(0, this.scentTimer - dt);
    const scentActive = this.scentTimer > 0;
    for (const nut of this.foraging.nuts) {
      const mesh = this.nutMeshes.get(nut.id);
      if (!mesh || nut.collected) continue;
      mesh.rotation.y += dt * 0.6;
      const inRange = scentActive && Math.hypot(nut.x - s.x, nut.z - s.z) <= scentRange;
      mesh.userData.beam.visible = inRange;
    }
    for (const sm of this.stashMeshes) {
      sm.userData.beam.visible = scentActive;
    }

    let maxDanger = 0;

    // 2. Moving cars on road
    for (const car of this.cars) {
      car.x += car.dir * car.speed * dt;
      if (car.x > WORLD_HALF_SIZE + 8) car.x = -WORLD_HALF_SIZE - 8;
      if (car.x < -WORLD_HALF_SIZE - 8) car.x = WORLD_HALF_SIZE + 8;
      car.mesh.position.x = car.x;
      for (const w of car.mesh.userData.wheels) w.rotation.z -= car.dir * car.speed * dt * 2.5;
      if (car.honkCooldown > 0) car.honkCooldown -= dt;

      const dCar = Math.hypot(car.x - s.x, car.z - s.z);
      if (dCar < 9 && s.y < 1.5 && Math.abs(s.z - car.z) < 3.2) {
        maxDanger = Math.max(maxDanger, 0.7);
        if (car.honkCooldown <= 0) {
          this.audio.playCarHorn();
          car.honkCooldown = 4.5;
        }
      }
      if (this.hazardCooldown <= 0 && checkCarCollision(car, s.x, s.y, s.z)) {
        this._handleHazardHit(controller, 'Auto ausgewichen! Nutze die Stromleitungen oder achte auf die Fahrbahn.');
      }
    }

    // 3. Prowling cat near park/garden edge
    const terrainYAtSquirrel = getTerrainHeight(s.x, s.z);
    const catEval = evaluateCatThreat(this.cat, s.x, s.y, s.z, terrainYAtSquirrel);
    this.cat.mode = catEval.mode;
    maxDanger = Math.max(maxDanger, catEval.danger);
    if (this.cat.hissCooldown > 0) this.cat.hissCooldown -= dt;

    let catSpeed = 1.6;
    if (catEval.mode === 'patrol') {
      this.cat.x += this.cat.patrolDir * catSpeed * dt;
      if (this.cat.x > 16) this.cat.patrolDir = -1;
      if (this.cat.x < -14) this.cat.patrolDir = 1;
      this.cat.z += (20.2 - this.cat.z) * Math.min(1, dt * 1.5);
      this.cat.yaw = this.cat.patrolDir > 0 ? Math.PI / 2 : -Math.PI / 2;
    } else if (catEval.mode === 'stalk' || catEval.mode === 'chase') {
      catSpeed = catEval.mode === 'chase' ? 4.3 : 2.3;
      const dx = s.x - this.cat.x;
      const dz = s.z - this.cat.z;
      const len = Math.max(0.01, Math.hypot(dx, dz));
      this.cat.x += (dx / len) * catSpeed * dt;
      this.cat.z += (dz / len) * catSpeed * dt;
      this.cat.yaw = Math.atan2(dx, dz);
      if (catEval.mode === 'chase' && this.cat.hissCooldown <= 0) {
        this.audio.playCatHiss();
        this.cat.hissCooldown = 5.0;
        this.onToast('Katze im Garten – klettere auf einen Baum oder Zaun!');
      }
    } else if (catEval.mode === 'caught' && this.hazardCooldown <= 0) {
      this._handleHazardHit(controller, 'Von der Katze erwischt! Auf Bäumen und Zäunen bist du sicher.');
    }

    const catY = getTerrainHeight(this.cat.x, this.cat.z);
    this.cat.mesh.position.set(this.cat.x, catY, this.cat.z);
    this.cat.mesh.rotation.y = this.cat.yaw;
    const tNow = performance.now() * 0.008;
    this.cat.mesh.userData.tail.rotation.z = Math.sin(tNow) * 0.25;
    this.cat.mesh.userData.legs.forEach((leg, idx) => {
      leg.rotation.x = Math.sin(tNow * (catSpeed * 0.7) + idx * Math.PI) * 0.35;
    });

    // 4. Circling hawk above forest clearing
    this.hawk.angle += dt * 0.32;
    this.hawk.x = this.hawk.centerX + Math.cos(this.hawk.angle) * this.hawk.radius;
    this.hawk.z = this.hawk.centerZ + Math.sin(this.hawk.angle) * this.hawk.radius;
    if (this.hawk.screechCooldown > 0) this.hawk.screechCooldown -= dt;

    const hawkEval = evaluateHawkThreat(this.hawk, s.x, s.y, s.z, this.worldData.canopyCover);
    if (hawkEval.exposed) {
      this.hawk.exposureTime += dt;
      maxDanger = Math.max(maxDanger, hawkEval.danger);
      if (this.hawk.exposureTime > 1.2 && this.hawk.screechCooldown <= 0) {
        this.audio.playHawkScreech();
        this.hawk.screechCooldown = 6.5;
        this.onToast('Greifvogel über der Lichtung – such Deckung unter Bäumen oder Farnen!');
      }
      // Swoop lower visually during exposure
      const diveProgress = Math.min(1, Math.max(0, (this.hawk.exposureTime - 1.2) / 3.2));
      this.hawk.y = 19 - diveProgress * 14.5;
      if (this.hawk.exposureTime > 4.4 && this.hazardCooldown <= 0) {
        this.hawk.exposureTime = 0;
        this._handleHazardHit(controller, 'Greifvogel-Angriff abgewehrt – bleib unter dem Blätterdach!');
      }
    } else {
      this.hawk.exposureTime = Math.max(0, this.hawk.exposureTime - dt * 1.8);
      this.hawk.y += (19 - this.hawk.y) * Math.min(1, dt * 2);
    }

    this.hawk.mesh.position.set(this.hawk.x, this.hawk.y, this.hawk.z);
    this.hawk.mesh.rotation.y = -this.hawk.angle;
    const flap = Math.sin(performance.now() * 0.004) * 0.14;
    this.hawk.mesh.userData.leftWing.rotation.z = flap;
    this.hawk.mesh.userData.rightWing.rotation.z = -flap;

    const shY = getTerrainHeight(this.hawk.x, this.hawk.z) + 0.06;
    this.hawkShadow.position.set(this.hawk.x, shY, this.hawk.z);

    // 5. Heartbeat & ambient audio update
    this.dangerLevel += (maxDanger - this.dangerLevel) * Math.min(1, dt * 4);
    if (this.dangerLevel > 0.35) {
      this.heartbeatTimer -= dt;
      if (this.heartbeatTimer <= 0) {
        this.audio.playHeartbeat(this.dangerLevel);
        this.heartbeatTimer = Math.max(0.38, 0.85 - this.dangerLevel * 0.45);
      }
    }

    return {
      danger: this.dangerLevel,
      stashes: this.foraging.stashes.length,
      goal: STASH_GOAL,
      carrying: !!this.foraging.carrying,
      sheltered: hawkEval.sheltered,
    };
  }

  _handleHazardHit(controller, message) {
    this.hazardCooldown = 3.0;
    if (this.foraging.carrying) {
      // Return carried nut to its original spot so player can re-collect it
      const nut = this.foraging.carrying;
      nut.collected = false;
      const mesh = this.nutMeshes.get(nut.id);
      if (mesh) mesh.visible = true;
      this.foraging.carrying = null;
      controller.setCarryingNut(false);
    }
    controller.resetPosition({ x: -2.0, z: -18.5 });
    this.onToast(message);
  }
}
