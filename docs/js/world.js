import * as THREE from '../vendor/three/three.module.min.js';
import { createTexturePack, createSkyTexture } from './textures.js';
import {
  WORLD_HALF_SIZE,
  ROAD_Z_MIN,
  ROAD_Z_MAX,
  getTerrainHeight,
} from './world-math.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const LIGHTING_PRESETS = {
  'golden-hour': {
    sunColor: 0xffcf94,
    sunIntensity: 2.6,
    sunPos: new THREE.Vector3(-48, 28, -32),
    hemiSky: 0x9ec0d6,
    hemiGround: 0x3b4428,
    hemiIntensity: 0.95,
    fogColor: 0xc9b48e,
    fogDensity: 0.0115,
    exposure: 1.08,
  },
  daylight: {
    sunColor: 0xfff6e5,
    sunIntensity: 2.5,
    sunPos: new THREE.Vector3(-28, 56, -24),
    hemiSky: 0xb8dcf5,
    hemiGround: 0x485634,
    hemiIntensity: 1.05,
    fogColor: 0xc8d9df,
    fogDensity: 0.0085,
    exposure: 1.05,
  },
  dusk: {
    sunColor: 0xff8a54,
    sunIntensity: 1.45,
    sunPos: new THREE.Vector3(-56, 13, -24),
    hemiSky: 0x5c618a,
    hemiGround: 0x24261c,
    hemiIntensity: 0.72,
    fogColor: 0x4a4354,
    fogDensity: 0.0145,
    exposure: 0.96,
  },
};

export function buildWorld(scene, renderer, { quality = 'medium', lighting = 'golden-hour' } = {}) {
  const rand = mulberry32(20261226);
  const textures = createTexturePack();

  const trunks = [];
  const platforms = [];
  const fences = [];
  const solids = [];
  const canopyCover = [];
  const streetLampLights = [];

  // 1. Sky Dome & Lighting
  const skyGeo = new THREE.SphereGeometry(180, 24, 16);
  const skyMat = new THREE.MeshBasicMaterial({
    map: createSkyTexture(lighting),
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);

  // Sun disc
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(4.2, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xffe4b0, fog: false })
  );
  scene.add(sunDisc);

  const hemiLight = new THREE.HemisphereLight(0x9ec0d6, 0x3b4428, 0.95);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffcf94, 2.6);
  sunLight.castShadow = quality !== 'low';
  const shadowRes = quality === 'high' ? 2048 : 1024;
  sunLight.shadow.mapSize.set(shadowRes, shadowRes);
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 170;
  const d = 58;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0006;
  scene.add(sunLight);

  const fog = new THREE.FogExp2(0xc9b48e, 0.0115);
  scene.fog = fog;

  function applyLighting(presetName) {
    const p = LIGHTING_PRESETS[presetName] || LIGHTING_PRESETS['golden-hour'];
    sunLight.color.setHex(p.sunColor);
    sunLight.intensity = p.sunIntensity;
    sunLight.position.copy(p.sunPos);
    sunDisc.position.copy(p.sunPos).normalize().multiplyScalar(155);
    hemiLight.color.setHex(p.hemiSky);
    hemiLight.groundColor.setHex(p.hemiGround);
    hemiLight.intensity = p.hemiIntensity;
    fog.color.setHex(p.fogColor);
    fog.density = p.fogDensity;
    renderer.toneMappingExposure = p.exposure;

    if (skyMat.map) skyMat.map.dispose();
    skyMat.map = createSkyTexture(presetName);
    skyMat.needsUpdate = true;

    const lampOn = presetName === 'dusk';
    for (const l of streetLampLights) {
      l.material.emissiveIntensity = lampOn ? 2.4 : 0.35;
    }
  }

  function applyQuality(q) {
    const dpr = q === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : q === 'medium' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;
    renderer.setPixelRatio(dpr);
    sunLight.castShadow = q !== 'low';
    renderer.shadowMap.enabled = q !== 'low';
  }

  // 2. Terrain Mesh (140m x 140m)
  const segs = 96;
  const terrainGeo = new THREE.PlaneGeometry(WORLD_HALF_SIZE * 2, WORLD_HALF_SIZE * 2, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);

  const cForest = new THREE.Color(0x6b7748);
  const cMoss = new THREE.Color(0x4f6834);
  const cPark = new THREE.Color(0x7d9252);
  const cTownGrass = new THREE.Color(0x6c8746);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const vy = getTerrainHeight(vx, vz);
    posAttr.setY(i, vy);

    if (vz < 12) {
      const n = (Math.sin(vx * 0.25) * Math.cos(vz * 0.25) + 1) * 0.5;
      tmpCol.copy(cForest).lerp(cMoss, n);
    } else if (vz < ROAD_Z_MIN) {
      tmpCol.copy(cPark);
    } else {
      tmpCol.copy(cTownGrass);
    }
    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.forestFloor.map,
    bumpMap: textures.forestFloor.bumpMap,
    bumpScale: 0.08,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // 3. Materials
  const barkMat = new THREE.MeshStandardMaterial({
    map: textures.bark.map,
    bumpMap: textures.bark.bumpMap,
    bumpScale: 0.14,
    roughness: 0.92,
  });
  const branchMat = new THREE.MeshStandardMaterial({
    map: textures.bark.map,
    roughness: 0.9,
    color: 0xb8a38c,
  });
  const foliageMats = [
    new THREE.MeshStandardMaterial({ color: 0x355828, roughness: 0.86 }),
    new THREE.MeshStandardMaterial({ color: 0x456b2e, roughness: 0.84 }),
    new THREE.MeshStandardMaterial({ color: 0x5c742e, roughness: 0.84 }),
    new THREE.MeshStandardMaterial({ color: 0x8b6a2c, roughness: 0.86 }), // warm autumn accent
    new THREE.MeshStandardMaterial({ color: 0x264422, roughness: 0.88 }), // pine
  ];
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x676b63, roughness: 0.92 });
  const fernMat = new THREE.MeshStandardMaterial({ color: 0x3f6b2c, roughness: 0.82, side: THREE.DoubleSide });
  const grassBladeMat = new THREE.MeshStandardMaterial({ color: 0x557b33, roughness: 0.85, side: THREE.DoubleSide });

  // 4. Trees & Canopy Highways (30 trees)
  // Carefully designed hero cluster near spawn (-2, -18) + canopy highway toward town edge (z=18)
  const treeSpecs = [
    // Hero forest cluster around spawn & clearing rim
    { x: -1.5, z: -13.5, r: 0.52, h: 12.5, type: 'oak' },
    { x: -7.5, z: -11.0, r: 0.48, h: 11.8, type: 'oak' },
    { x: 4.5, z: -10.5, r: 0.46, h: 11.5, type: 'beech' },
    { x: -11.0, z: -4.5, r: 0.50, h: 12.8, type: 'oak' },
    { x: 9.5, z: -4.0, r: 0.48, h: 12.0, type: 'oak' },
    { x: -8.5, z: 3.5, r: 0.44, h: 11.2, type: 'beech' },
    { x: 8.0, z: 4.5, r: 0.46, h: 11.5, type: 'oak' },
    // Canopy bridge leading toward park & town fence
    { x: -4.5, z: 10.5, r: 0.45, h: 11.4, type: 'oak' },
    { x: 3.5, z: 13.0, r: 0.44, h: 10.8, type: 'oak' },
    { x: -9.5, z: 17.0, r: 0.42, h: 10.2, type: 'beech' },
    { x: 10.5, z: 16.5, r: 0.42, h: 10.5, type: 'oak' },
    // Deeper forest perimeter (dense woodland feel)
    { x: -16, z: -18, r: 0.54, h: 13.5, type: 'oak' },
    { x: -8, z: -23, r: 0.48, h: 12.4, type: 'pine' },
    { x: 2, z: -24, r: 0.52, h: 13.0, type: 'oak' },
    { x: 12, z: -20, r: 0.46, h: 12.2, type: 'pine' },
    { x: 18, z: -12, r: 0.50, h: 12.8, type: 'oak' },
    { x: 22, z: -2, r: 0.48, h: 12.0, type: 'beech' },
    { x: 19, z: 9, r: 0.44, h: 11.2, type: 'oak' },
    { x: -20, z: -9, r: 0.52, h: 13.2, type: 'pine' },
    { x: -23, z: 2, r: 0.46, h: 12.0, type: 'oak' },
    { x: -18, z: 12, r: 0.44, h: 11.0, type: 'beech' },
    { x: -28, z: -22, r: 0.55, h: 14.0, type: 'pine' },
    { x: -14, z: -34, r: 0.52, h: 13.6, type: 'oak' },
    { x: 0, z: -36, r: 0.50, h: 13.0, type: 'beech' },
    { x: 16, z: -32, r: 0.54, h: 13.8, type: 'pine' },
    { x: 30, z: -18, r: 0.50, h: 12.6, type: 'oak' },
    { x: -32, z: -6, r: 0.48, h: 12.4, type: 'oak' },
    { x: 31, z: 4, r: 0.46, h: 11.8, type: 'pine' },
    // Garden trees in town edge
    { x: -19, z: 42, r: 0.36, h: 9.2, type: 'oak' },
    { x: 21, z: 41, r: 0.38, h: 9.5, type: 'beech' },
  ];

  const treeGroup = new THREE.Group();
  scene.add(treeGroup);

  const builtTrees = [];
  for (let i = 0; i < treeSpecs.length; i++) {
    const spec = treeSpecs[i];
    const baseY = getTerrainHeight(spec.x, spec.z);
    const trunkGeo = new THREE.CylinderGeometry(spec.r * 0.58, spec.r * 1.12, spec.h, 10);
    const trunkMesh = new THREE.Mesh(trunkGeo, barkMat);
    trunkMesh.position.set(spec.x, baseY + spec.h * 0.5, spec.z);
    trunkMesh.castShadow = true;
    trunkMesh.receiveShadow = true;
    treeGroup.add(trunkMesh);

    // Flared root buttresses (giant from 18 cm POV!)
    for (let r = 0; r < 4; r++) {
      const ang = (r / 4) * Math.PI * 2 + rand() * 0.6;
      const rootGeo = new THREE.ConeGeometry(spec.r * 0.48, spec.r * 2.4, 6);
      const rootMesh = new THREE.Mesh(rootGeo, barkMat);
      rootMesh.position.set(
        spec.x + Math.cos(ang) * spec.r * 0.9,
        baseY + spec.r * 0.45,
        spec.z + Math.sin(ang) * spec.r * 0.9
      );
      rootMesh.rotation.z = -Math.cos(ang) * 0.65;
      rootMesh.rotation.x = Math.sin(ang) * 0.65;
      rootMesh.receiveShadow = true;
      treeGroup.add(rootMesh);
    }

    // Layered organic canopy
    const canopyCenterY = baseY + spec.h * 0.78;
    const crownCount = spec.type === 'pine' ? 4 : 6;
    for (let c = 0; c < crownCount; c++) {
      let crownGeo;
      let mat;
      if (spec.type === 'pine') {
        const radius = 3.4 - c * 0.62;
        crownGeo = new THREE.ConeGeometry(radius, 3.2, 8);
        mat = foliageMats[4];
      } else {
        const radius = 2.2 + rand() * 1.8;
        crownGeo = new THREE.IcosahedronGeometry(radius, 1);
        mat = foliageMats[Math.floor(rand() * 4)];
      }
      const crown = new THREE.Mesh(crownGeo, mat);
      const ox = spec.type === 'pine' ? 0 : (rand() - 0.5) * 3.6;
      const oz = spec.type === 'pine' ? 0 : (rand() - 0.5) * 3.6;
      const oy = spec.type === 'pine' ? c * 1.65 - 1.2 : (rand() - 0.35) * 2.6;
      crown.position.set(spec.x + ox, canopyCenterY + oy, spec.z + oz);
      crown.scale.y = spec.type === 'pine' ? 1.0 : 0.72 + rand() * 0.25;
      crown.castShadow = true;
      crown.receiveShadow = true;
      treeGroup.add(crown);
    }

    trunks.push({
      id: `tree-${i}`,
      x: spec.x,
      z: spec.z,
      baseY,
      topY: baseY + spec.h * 0.85,
      radius: spec.r * 0.92,
      kind: 'trunk',
    });

    canopyCover.push({
      x: spec.x,
      z: spec.z,
      radius: spec.type === 'pine' ? 3.5 : 4.6,
      maxY: canopyCenterY + 2.5,
    });

    builtTrees.push({ ...spec, baseY, index: i });
  }

  // Helper to add a visible walkable elevated branch/limb between two 3D points
  function addBranchSegment(ax, ay, az, bx, by, bz, radius = 0.24, surface = 'branch') {
    const start = new THREE.Vector3(ax, ay, az);
    const end = new THREE.Vector3(bx, by, bz);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    if (len < 0.3) return;

    const geo = new THREE.CylinderGeometry(radius * 0.82, radius, len, 7);
    const mesh = new THREE.Mesh(geo, branchMat);
    mesh.position.copy(start).add(end).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    treeGroup.add(mesh);

    platforms.push({
      kind: 'segment',
      ax,
      ay: ay + radius * 0.88,
      az,
      bx,
      by: by + radius * 0.88,
      bz,
      halfWidth: Math.max(0.46, radius * 1.9),
      surface,
    });
  }

  // Canopy highway connections between neighboring hero trees
  const highwayPairs = [
    [0, 1, 4.2, 4.6],
    [0, 2, 4.0, 4.4],
    [1, 3, 4.8, 5.1],
    [2, 4, 4.6, 4.8],
    [3, 5, 5.0, 4.6],
    [4, 6, 4.8, 4.5],
    [5, 7, 4.5, 4.2],
    [6, 8, 4.5, 4.3],
    [7, 8, 4.4, 4.4],
    [7, 9, 4.2, 4.0],
    [8, 10, 4.3, 4.1],
    [0, 13, 5.2, 5.5],
    [1, 12, 5.0, 5.2],
  ];
  for (const [ia, ib, ha, hb] of highwayPairs) {
    const ta = builtTrees[ia];
    const tb = builtTrees[ib];
    addBranchSegment(
      ta.x, ta.baseY + ha, ta.z,
      tb.x, tb.baseY + hb, tb.z,
      0.24,
      'branch'
    );
  }

  // Add side perching limbs on the first 14 trees so climbing always rewards you with lookout branches
  for (let i = 0; i < 14; i++) {
    const t = builtTrees[i];
    for (let b = 0; b < 2; b++) {
      const ang = i * 1.7 + b * 2.8;
      const len = 3.2 + (i % 3) * 0.7;
      const y0 = t.baseY + 3.6 + b * 2.1;
      const y1 = y0 + 0.35;
      addBranchSegment(
        t.x, y0, t.z,
        t.x + Math.cos(ang) * len, y1, t.z + Math.sin(ang) * len,
        0.2,
        'branch'
      );
    }
  }

  // 5. Forest Floor Props (Fallen logs, mossy boulders, giant ferns, tall grass)
  const logSpecs = [
    { ax: -4.5, az: -15.5, bx: 0.8, bz: -16.8, r: 0.34 },
    { ax: 3.5, az: -3.5, bx: 7.8, bz: -6.2, r: 0.36 },
    { ax: -13.0, az: 1.0, bx: -9.2, bz: -1.8, r: 0.32 },
  ];
  for (const lg of logSpecs) {
    const ya = getTerrainHeight(lg.ax, lg.az) + lg.r * 0.72;
    const yb = getTerrainHeight(lg.bx, lg.bz) + lg.r * 0.72;
    addBranchSegment(lg.ax, ya, lg.az, lg.bx, yb, lg.bz, lg.r, 'log');
  }

  // Boulders
  for (let i = 0; i < 18; i++) {
    const bx = (rand() - 0.5) * 68;
    const bz = -36 + rand() * 50;
    if (Math.hypot(bx + 2, bz + 18) < 3.5) continue;
    const rad = 0.45 + rand() * 0.85;
    const by = getTerrainHeight(bx, bz);
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rad, 1), rockMat);
    rock.position.set(bx, by + rad * 0.45, bz);
    rock.scale.set(1.15, 0.7, 0.95);
    rock.rotation.set(rand(), rand(), rand());
    rock.castShadow = true;
    rock.receiveShadow = true;
    scene.add(rock);
    solids.push({
      minX: bx - rad * 0.9,
      maxX: bx + rad * 0.9,
      minY: by - 0.2,
      maxY: by + rad * 0.95,
      minZ: bz - rad * 0.85,
      maxZ: bz + rad * 0.85,
    });
    platforms.push({
      kind: 'box',
      minX: bx - rad * 0.8,
      maxX: bx + rad * 0.8,
      minZ: bz - rad * 0.75,
      maxZ: bz + rad * 0.75,
      topY: by + rad * 0.95,
      surface: 'rock',
    });
  }

  // Bushes & giant fern clusters (also provide hawk cover!)
  for (let i = 0; i < 42; i++) {
    const fx = (rand() - 0.5) * 74;
    const fz = -38 + rand() * 58;
    if (Math.hypot(fx + 2, fz + 18) < 2.2) continue;
    const fy = getTerrainHeight(fx, fz);
    const group = new THREE.Group();
    group.position.set(fx, fy, fz);
    const fronds = 5 + Math.floor(rand() * 3);
    const scale = 0.75 + rand() * 0.7;
    for (let f = 0; f < fronds; f++) {
      const ang = (f / fronds) * Math.PI * 2 + rand() * 0.4;
      const frond = new THREE.Mesh(new THREE.ConeGeometry(0.24 * scale, 1.05 * scale, 4), fernMat);
      frond.position.set(Math.cos(ang) * 0.32 * scale, 0.34 * scale, Math.sin(ang) * 0.32 * scale);
      frond.rotation.z = -Math.cos(ang) * 0.78;
      frond.rotation.x = Math.sin(ang) * 0.78;
      frond.scale.set(0.85, 1, 0.25);
      group.add(frond);
    }
    scene.add(group);
    if (scale > 1.05) {
      canopyCover.push({ x: fx, z: fz, radius: 1.35 * scale, maxY: fy + 1.2 });
    }
  }

  // Instanced tall grass blades (looks huge at 18 cm squirrel eye height!)
  const grassCount = quality === 'low' ? 700 : 1400;
  const bladeGeo = new THREE.PlaneGeometry(0.08, 0.42);
  bladeGeo.translate(0, 0.21, 0);
  const grassInst = new THREE.InstancedMesh(bladeGeo, grassBladeMat, grassCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < grassCount; i++) {
    const gx = (rand() - 0.5) * 90;
    const gz = -40 + rand() * 64;
    const gy = getTerrainHeight(gx, gz);
    dummy.position.set(gx, gy, gz);
    dummy.rotation.set((rand() - 0.5) * 0.25, rand() * Math.PI, (rand() - 0.5) * 0.25);
    const s = 0.65 + rand() * 1.15;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    grassInst.setMatrixAt(i, dummy.matrix);
  }
  grassInst.instanceMatrix.needsUpdate = true;
  scene.add(grassInst);

  // 6. Town-Edge Transition: Park Bench, Wooden Garden Fences, Road, Curbs, Street Lamps, Power Lines
  // Paved two-lane road along X at z = 26..35
  const roadW = WORLD_HALF_SIZE * 2;
  const roadD = ROAD_Z_MAX - ROAD_Z_MIN;
  const roadMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(roadW, roadD),
    new THREE.MeshStandardMaterial({
      map: textures.asphalt.map,
      bumpMap: textures.asphalt.bumpMap,
      bumpScale: 0.04,
      roughness: 0.88,
    })
  );
  roadMesh.rotation.x = -Math.PI / 2;
  roadMesh.position.set(0, 0.025, (ROAD_Z_MIN + ROAD_Z_MAX) * 0.5);
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  // Raised sidewalks / curbs (0.14m tall — feels substantial at 18cm POV!)
  const curbMat = new THREE.MeshStandardMaterial({ color: 0x9b9b96, roughness: 0.9 });
  for (const cz of [ROAD_Z_MIN - 0.95, ROAD_Z_MAX + 0.95]) {
    const sidewalk = new THREE.Mesh(new THREE.BoxGeometry(roadW, 0.14, 1.9), curbMat);
    sidewalk.position.set(0, 0.07, cz);
    sidewalk.receiveShadow = true;
    scene.add(sidewalk);
    platforms.push({
      kind: 'box',
      minX: -WORLD_HALF_SIZE,
      maxX: WORLD_HALF_SIZE,
      minZ: cz - 0.95,
      maxZ: cz + 0.95,
      topY: 0.14,
      surface: 'concrete',
    });
  }

  // Park Bench at park edge (-4, 21.5)
  const benchMat = new THREE.MeshStandardMaterial({ map: textures.woodFence, roughness: 0.85 });
  const benchSeat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.12, 0.6), benchMat);
  benchSeat.position.set(-4.5, 0.5, 22.8);
  benchSeat.castShadow = true;
  benchSeat.receiveShadow = true;
  scene.add(benchSeat);
  const benchBack = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.45, 0.09), benchMat);
  benchBack.position.set(-4.5, 0.8, 22.52);
  benchBack.castShadow = true;
  scene.add(benchBack);
  platforms.push({
    kind: 'box',
    minX: -5.55, maxX: -3.45, minZ: 22.5, maxZ: 23.1, topY: 0.56, surface: 'wood',
  });

  // Climbable Wooden Garden Fences (along park/garden border and between houses)
  const fenceMat = new THREE.MeshStandardMaterial({ map: textures.woodFence, roughness: 0.88 });
  const fenceSegments = [
    { minX: -28, maxX: -8, z: 22.0, h: 1.45 },
    { minX: 4, maxX: 28, z: 22.0, h: 1.45 },
    { minX: -34, maxX: -12, z: 38.2, h: 1.35 },
    { minX: -6, maxX: 10, z: 38.2, h: 1.35 },
    { minX: 16, maxX: 34, z: 38.2, h: 1.35 },
  ];
  for (const fs of fenceSegments) {
    const len = fs.maxX - fs.minX;
    const cx = (fs.minX + fs.maxX) * 0.5;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, fs.h, 0.14), fenceMat);
    mesh.position.set(cx, fs.h * 0.5, fs.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);

    fences.push({
      minX: fs.minX,
      maxX: fs.maxX,
      minZ: fs.z - 0.1,
      maxZ: fs.z + 0.1,
      baseY: 0,
      topY: fs.h,
    });
    solids.push({
      minX: fs.minX,
      maxX: fs.maxX,
      minY: 0,
      maxY: fs.h - 0.05,
      minZ: fs.z - 0.09,
      maxZ: fs.z + 0.09,
    });
    platforms.push({
      kind: 'box',
      minX: fs.minX,
      maxX: fs.maxX,
      minZ: fs.z - 0.18,
      maxZ: fs.z + 0.18,
      topY: fs.h,
      surface: 'wood',
    });
  }

  // Street Lamps + Climbable Utility Poles + Overhead Power Lines crossing the road!
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b3f42, roughness: 0.72, metalness: 0.35 });
  const wireMat = new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.9 });
  const poleXs = [-24, -8, 8, 24];
  for (const px of poleXs) {
    for (const pz of [ROAD_Z_MIN - 1.5, ROAD_Z_MAX + 1.5]) {
      const poleH = 6.5;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, poleH, 8), poleMat);
      pole.position.set(px, poleH * 0.5, pz);
      pole.castShadow = true;
      scene.add(pole);

      const armDir = pz < 30 ? 1 : -1;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.3), poleMat);
      arm.position.set(px, poleH - 0.2, pz + armDir * 0.6);
      scene.add(arm);

      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0xfff0c8,
        emissive: 0xffd28a,
        emissiveIntensity: 0.35,
      });
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.45), bulbMat);
      bulb.position.set(px, poleH - 0.28, pz + armDir * 1.15);
      scene.add(bulb);
      streetLampLights.push(bulb);

      trunks.push({
        id: `pole-${px}-${pz}`,
        x: px,
        z: pz,
        baseY: 0,
        topY: poleH - 0.3,
        radius: 0.15,
        kind: 'pole',
      });
    }

    // Overhead power line crossing road between north and south pole (walkable squirrel bridge!)
    const wireLen = (ROAD_Z_MAX + 1.5) - (ROAD_Z_MIN - 1.5);
    const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, wireLen, 6), wireMat);
    wire.rotation.x = Math.PI / 2;
    wire.position.set(px, 6.1, (ROAD_Z_MIN + ROAD_Z_MAX) * 0.5);
    scene.add(wire);

    platforms.push({
      kind: 'segment',
      ax: px, ay: 6.14, az: ROAD_Z_MIN - 1.5,
      bx: px, by: 6.14, bz: ROAD_Z_MAX + 1.5,
      halfWidth: 0.42,
      surface: 'wire',
    });
  }

  // 7. Suburban Houses (6 German-style houses with pitched roofs, balconies, windows, trash bins)
  const houseSpecs = [
    { x: -30, z: 46, w: 9.5, d: 8.5, h: 5.8, wall: textures.plasterWarm, roof: textures.roofTerracotta },
    { x: -16, z: 47, w: 8.8, d: 8.0, h: 5.5, wall: textures.plasterOchre, roof: textures.roofSlate },
    { x: -2, z: 46, w: 10.0, d: 8.6, h: 6.0, wall: textures.plasterSage, roof: textures.roofTerracotta },
    { x: 13, z: 47, w: 9.2, d: 8.2, h: 5.6, wall: textures.plasterWarm, roof: textures.roofTerracotta },
    { x: 27, z: 46, w: 9.6, d: 8.4, h: 5.8, wall: textures.plasterOchre, roof: textures.roofSlate },
    { x: 41, z: 47, w: 8.8, d: 8.0, h: 5.4, wall: textures.plasterSage, roof: textures.roofTerracotta },
  ];

  const windowMat = new THREE.MeshStandardMaterial({ color: 0x2a3b4c, roughness: 0.25, metalness: 0.5 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0xebe8e0, roughness: 0.7 });
  const binMat = new THREE.MeshStandardMaterial({ color: 0x2f3438, roughness: 0.7 });
  const binLidMat = new THREE.MeshStandardMaterial({ color: 0x3f6e44, roughness: 0.65 });

  for (const hs of houseSpecs) {
    const wallMat = new THREE.MeshStandardMaterial({ map: hs.wall, roughness: 0.88 });
    const roofMat = new THREE.MeshStandardMaterial({ map: hs.roof, roughness: 0.82 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(hs.w, hs.h, hs.d), wallMat);
    body.position.set(hs.x, hs.h * 0.5, hs.z);
    body.castShadow = true;
    body.receiveShadow = true;
    scene.add(body);

    // Pitched roof (4-sided prism / pyramid roof)
    const roofH = 2.8;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(hs.w, hs.d) * 0.76, roofH, 4), roofMat);
    roof.position.set(hs.x, hs.h + roofH * 0.5, hs.z);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    roof.receiveShadow = true;
    scene.add(roof);

    // Front balcony facing the road
    const balcY = 3.1;
    const balc = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.22, 1.3), frameMat);
    balc.position.set(hs.x, balcY, hs.z - hs.d * 0.5 - 0.65);
    balc.castShadow = true;
    balc.receiveShadow = true;
    scene.add(balc);
    platforms.push({
      kind: 'box',
      minX: hs.x - 1.7, maxX: hs.x + 1.7,
      minZ: hs.z - hs.d * 0.5 - 1.3, maxZ: hs.z - hs.d * 0.5,
      topY: balcY + 0.11,
      surface: 'concrete',
    });
    canopyCover.push({
      x: hs.x, z: hs.z - hs.d * 0.5 - 0.65, radius: 1.8, maxY: balcY,
    });

    // Windows facing the street
    for (const wx of [-hs.w * 0.26, hs.w * 0.26]) {
      for (const wy of [1.6, 4.1]) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.25, 0.12), windowMat);
        win.position.set(hs.x + wx, wy, hs.z - hs.d * 0.5 - 0.04);
        scene.add(win);
      }
    }

    // Trash bin near front garden
    const bx = hs.x + hs.w * 0.42;
    const bz = hs.z - hs.d * 0.5 - 2.4;
    const bin = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.95, 0.62), binMat);
    bin.position.set(bx, 0.475, bz);
    bin.castShadow = true;
    scene.add(bin);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.09, 0.66), binLidMat);
    lid.position.set(bx, 0.99, bz);
    scene.add(lid);
    solids.push({ minX: bx - 0.34, maxX: bx + 0.34, minY: 0, maxY: 0.98, minZ: bz - 0.34, maxZ: bz + 0.34 });
    platforms.push({ kind: 'box', minX: bx - 0.35, maxX: bx + 0.35, minZ: bz - 0.35, maxZ: bz + 0.35, topY: 1.03, surface: 'plastic' });

    // House solid collider + roof platform
    solids.push({
      minX: hs.x - hs.w * 0.5,
      maxX: hs.x + hs.w * 0.5,
      minY: 0,
      maxY: hs.h,
      minZ: hs.z - hs.d * 0.5,
      maxZ: hs.z + hs.d * 0.5,
    });
    platforms.push({
      kind: 'box',
      minX: hs.x - hs.w * 0.52,
      maxX: hs.x + hs.w * 0.52,
      minZ: hs.z - hs.d * 0.52,
      maxZ: hs.z + hs.d * 0.52,
      topY: hs.h + 0.1,
      surface: 'roof',
    });
  }

  applyLighting(lighting);
  applyQuality(quality);

  return {
    trunks,
    platforms,
    fences,
    solids,
    canopyCover,
    builtTrees,
    applyLighting,
    applyQuality,
  };
}
