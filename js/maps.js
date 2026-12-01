'use strict';

/* ============================================================
   HEARTLAND 26 — Battlefield map registry & arena theatres
   ------------------------------------------------------------
   KC.buildBattlefield() in world.js is the hand-authored
   full-scale riverfront. The two smaller theatres (close-quarters
   quarry and mid-range crossroads) share the kit below: terrain,
   perimeter, hollow buildings with doorways, container lanes,
   sandbags, flags, base camps and the tactical map data the
   HUD / minimap / deploy screen expect.

   Every map is data-driven, so a new theatre is just another def
   in KC.ARENA_MAP_DEFS plus one registry entry.
   ============================================================ */

KC.makeArenaRng = function (seed) {
  let s = seed || 2026;
  return function (a = 0, b = 1) {
    s = (s * 16807) % 2147483647;
    return a + ((s - 1) / 2147483646) * (b - a);
  };
};

KC.buildArenaMap = function (scene, def) {
  const city = {
    gameMode: 'bf',
    scene,
    arena: true,
    mapId: def.id,
    noVehicles: !!def.noVehicles,
    colliders: [],
    propColliders: [],
    destructibleProps: [],
    spatialGrid: new Map(),
    gridCellSize: 28,
    rayMeshes: [],
    blocks: [],
    landmarks: {},
    updaters: [],
    trafficSpots: [],
    parkedSpots: [],
    pedSpots: [],
    signs: [],
    lampGlows: [],
    lightPools: [],
    streetLamps: [],
    cullItems: [],
    facadeMats: [],
    mapData: null,
    vehicleSpots: [],
    shops: [],
    vendorCarts: [],
    glowTex: null,
    poolTex: null,
    water: null,
    zones: [],
    watchtowerLadders: [],
    attachmentPickups: []
  };

  /* ---------- Spatial collider grid (same contract as the big map) ---------- */
  const cellSize = city.gridCellSize;
  const gridKey = (cx, cz) => cx + ',' + cz;
  function insertColliderToGrid(c) {
    const minCX = Math.floor(c.minX / cellSize);
    const maxCX = Math.floor(c.maxX / cellSize);
    const minCZ = Math.floor(c.minZ / cellSize);
    const maxCZ = Math.floor(c.maxZ / cellSize);
    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const k = gridKey(cx, cz);
        let bucket = city.spatialGrid.get(k);
        if (!bucket) { bucket = []; city.spatialGrid.set(k, bucket); }
        bucket.push(c);
      }
    }
  }
  city.insertColliderToGrid = insertColliderToGrid;

  const queryStamp = { v: 1 };
  city.getNearbyColliders = function (x, z, r) {
    const stamp = ++queryStamp.v;
    const out = [];
    const minCX = Math.floor((x - r) / cellSize);
    const maxCX = Math.floor((x + r) / cellSize);
    const minCZ = Math.floor((z - r) / cellSize);
    const maxCZ = Math.floor((z + r) / cellSize);
    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const bucket = city.spatialGrid.get(gridKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const c = bucket[i];
          if (c._q === stamp) continue;
          c._q = stamp;
          out.push(c);
        }
      }
    }
    return out;
  };

  function addCollider(x, z, w, d, h = 10, tag = 'building', bottom = 0) {
    const c = { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, x, z, w, d, h, bottom, tag, active: true, _q: 0 };
    city.colliders.push(c);
    insertColliderToGrid(c);
    return c;
  }
  city.addCollider = addCollider;

  const addBox = (w, h, d, boxMat, x, y, z, rotY = 0, opts = {}) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), boxMat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = opts.cast !== false;
    mesh.receiveShadow = opts.receive !== false;
    scene.add(mesh);
    if (opts.ray !== false) city.rayMeshes.push(mesh);
    if (opts.collide) {
      const swapped = Math.abs(Math.sin(rotY)) > 0.707;
      addCollider(x, z, swapped ? d : w, swapped ? w : d, h, opts.tag || 'building');
    }
    return mesh;
  };
  city.addBox = addBox;

  const addCylinder = (rt, rb, h, seg, cylMat, x, y, z, opts = {}) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), cylMat);
    mesh.position.set(x, y, z);
    if (opts.rotY) mesh.rotation.y = opts.rotY;
    mesh.castShadow = opts.cast !== false;
    mesh.receiveShadow = opts.receive !== false;
    scene.add(mesh);
    if (opts.ray !== false) city.rayMeshes.push(mesh);
    if (opts.collide) addCollider(x, z, Math.max(rt, rb) * 2, Math.max(rt, rb) * 2, h, opts.tag || 'prop');
    return mesh;
  };
  city.addCylinder = addCylinder;

  const glowTex = KC.makeGlowTexture();
  const poolTex = KC.makeLightPoolTexture();
  city.glowTex = glowTex;
  city.poolTex = poolTex;

  const addGlowSprite = (color, x, y, z, scale, opacity = 0.5, nightOnly = false) => {
    const spriteMat = new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const s = new THREE.Sprite(spriteMat);
    s.position.set(x, y, z);
    s.scale.set(scale, scale, 1);
    scene.add(s);
    if (nightOnly) city.lampGlows.push({ mat: spriteMat, baseOpacity: opacity });
    return s;
  };

  const addLightPool = (x, y, z, color, size, opacity = 0.22) => {
    const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), poolMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    scene.add(mesh);
    city.lightPools.push({ mat: poolMat, baseOpacity: opacity });
    return mesh;
  };

  const addSign = (text, color, x, y, z, rotY, w = 8, h = 2) => {
    const tex = KC.makeSignTexture(text, color);
    const signMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), signMat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    scene.add(mesh);
    city.signs.push({ mesh, gmat: null, baseGlow: 0 });
    return mesh;
  };

  const rng = KC.makeArenaRng(def.seed || 2026);

  /* ---------- PS1-flat materials ---------- */
  const mat = {
    ground: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.97, flatShading: true }),
    concrete: new THREE.MeshStandardMaterial({ color: 0x8b877b, roughness: 0.95, flatShading: true }),
    concreteDark: new THREE.MeshStandardMaterial({ color: 0x5f5d55, roughness: 0.95, flatShading: true }),
    brick: new THREE.MeshStandardMaterial({ color: 0x7d4a3a, roughness: 0.94, flatShading: true }),
    metal: new THREE.MeshStandardMaterial({ color: 0x5b6570, roughness: 0.72, metalness: 0.28, flatShading: true }),
    rust: new THREE.MeshStandardMaterial({ color: 0x6d4a34, roughness: 0.9, metalness: 0.15, flatShading: true }),
    roof: new THREE.MeshStandardMaterial({ color: 0x33373c, roughness: 0.88, flatShading: true }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.92, flatShading: true }),
    sandbag: new THREE.MeshStandardMaterial({ color: 0x8a7d55, roughness: 0.96, flatShading: true }),
    asphalt: new THREE.MeshStandardMaterial({ color: 0x33363c, roughness: 0.98, flatShading: true }),
    gravel: new THREE.MeshStandardMaterial({ color: 0x5c5548, roughness: 0.99, flatShading: true }),
    container: [
      new THREE.MeshStandardMaterial({ color: 0x8a4a36, roughness: 0.86, metalness: 0.2, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: 0x3f5d78, roughness: 0.86, metalness: 0.2, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: 0x5a6a48, roughness: 0.86, metalness: 0.2, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: 0x77705c, roughness: 0.86, metalness: 0.2, flatShading: true })
    ],
    window: new THREE.MeshStandardMaterial({ color: 0x2b3642, emissive: 0xffc27a, emissiveIntensity: 0, roughness: 0.4, metalness: 0.2 })
  };
  city.materials = { asphaltMat: mat.asphalt, microBump: null };
  city.facadeMats.push(mat.window);

  /* ---------- Terrain ---------- */
  const span = def.size;
  const segs = 44;
  const terrainGeo = new THREE.PlaneGeometry(span, span, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.attributes.position;
  const colors = [];
  const hill = def.hilliness || 0;
  const baseColor = new THREE.Color(def.groundColor || 0x46543a);
  const altColor = new THREE.Color(def.groundColorAlt || 0x3a4630);
  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const z = tPos.getZ(i);
    const edge = Math.max(Math.abs(x), Math.abs(z)) / (span / 2);
    let y = 0;
    const onRunway = def.runway && Math.abs(x - def.runway.x) <= def.runway.w / 2 + 16 && Math.abs(z - def.runway.z) <= def.runway.d / 2 + 16;
    const nearBase = (def.spawn && def.spawn.player && Math.hypot(x - def.spawn.player.x, z - def.spawn.player.z) < 34)
      || (def.spawn && def.spawn.enemy && Math.hypot(x - def.spawn.enemy.x, z - def.spawn.enemy.z) < 34);
    const inCoastalWater = Number.isFinite(def.coastalWaterX) && x < def.coastalWaterX;
    const nearCoast = Number.isFinite(def.coastalWaterX) && x < def.coastalWaterX + 14;
    if (inCoastalWater) {
      y = -1.6;
    } else if (hill > 0 && !onRunway && !nearBase && !nearCoast) {
      /* Soft rolling ground, flat around the playable centre, runway & bases */
      const d = Math.hypot(x, z) / (def.bounds * 1.15);
      const mask = Math.min(1, Math.max(0, d - 0.45) / 0.9);
      y = (Math.sin(x * 0.021) * 0.5 + Math.cos(z * 0.017) * 0.5 + Math.sin((x + z) * 0.009) * 0.8) * hill * mask;
    }
    /* Rim rises slightly on land sides so the arena reads as a bowl with a horizon */
    if (!def.oceanDeck && !inCoastalWater) {
      y += Math.max(0, edge - 0.86) * 9;
    }
    tPos.setY(i, y);
    const shade = 0.82 + rng(0, 0.3);
    const c = baseColor.clone().lerp(altColor, rng(0, 1));
    colors.push(c.r * shade, c.g * shade, c.b * shade);
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
  terrainGeo.computeVertexNormals();
  const ground = new THREE.Mesh(terrainGeo, mat.ground);
  ground.receiveShadow = true;
  scene.add(ground);
  city.rayMeshes.push(...KC.makeTerrainRayMeshes(terrainGeo, mat.ground, ground.position, segs, segs));

  /* ---------- Ocean Deck / Coastal Water / Airfield Runway ---------- */
  if (def.oceanDeck) {
    const seaMat = new THREE.MeshStandardMaterial({ color: 0x0c1e2e, roughness: 0.32, metalness: 0.35, flatShading: true });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(span * 2.6, span * 2.6), seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -2.2;
    scene.add(sea);
    /* Yellow safety stripes along ship flight deck centerline */
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xd9a83b });
    for (let z = -def.bounds + 14; z <= def.bounds - 14; z += 14) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 6.5), stripeMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(0, 0.05, z);
      scene.add(dash);
    }
  }
  if (Number.isFinite(def.coastalWaterX)) {
    const seaW = span * 0.8;
    const seaMat = new THREE.MeshStandardMaterial({ color: 0x0e2a3d, roughness: 0.25, metalness: 0.42, flatShading: true });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(seaW, span * 1.4), seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(def.coastalWaterX - seaW / 2 + 2, -0.35, 0);
    scene.add(sea);
    /* Concrete seawall / harbor quay */
    addBox(2.2, 2.2, def.bounds * 2, mat.concreteDark, def.coastalWaterX + 1.1, 0.3, 0, 0, { collide: true, tag: 'wall' });
  }
  if (def.runway) {
    const rw = def.runway;
    const rwSlab = addBox(rw.w, 0.14, rw.d, mat.asphalt, rw.x, 0.07, rw.z, 0, { ray: false, cast: false });
    rwSlab.receiveShadow = true;
    const paintMat = new THREE.MeshBasicMaterial({ color: 0xede6d5 });
    for (let z = rw.z - rw.d / 2 + 12; z <= rw.z + rw.d / 2 - 12; z += 18) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 8.5), paintMat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(rw.x, 0.15, z);
      scene.add(line);
    }
  }

  /* ---------- Roads (visual slabs, no colliders) ---------- */
  for (const r of (def.roads || [])) {
    const w = r.w || 12;
    const len = Math.hypot(r.x2 - r.x1, r.z2 - r.z1);
    const midX = (r.x1 + r.x2) / 2;
    const midZ = (r.z1 + r.z2) / 2;
    const horizontal = Math.abs(r.x2 - r.x1) > Math.abs(r.z2 - r.z1);
    const roadMat = r.gravel ? mat.gravel : mat.asphalt;
    const slab = addBox(horizontal ? len : w, 0.12, horizontal ? w : len, roadMat, midX, 0.06, midZ, 0, { ray: false, cast: false });
    slab.receiveShadow = true;
  }

  /* ---------- Perimeter blast walls ---------- */
  const b = def.bounds;
  const wallH = def.wallHeight || 3.4;
  const perimeterMat = def.oceanDeck ? mat.metal : mat.concrete;
  if (def.perimeterGates && def.perimeterGates.length) {
    for (const gate of def.perimeterGates) {
      const gapAt = gate.gapAt || 0;
      if (gate.axis === 'z') {
        addBox(b + gapAt, wallH, 1.2, perimeterMat, (-b + gapAt) / 2, wallH / 2, gate.coord, 0, { collide: true, tag: 'wall' });
        addBox(b - gapAt, wallH, 1.2, perimeterMat, (gapAt + b) / 2, wallH / 2, gate.coord, 0, { collide: true, tag: 'wall' });
      } else {
        addBox(1.2, wallH, b + gapAt, perimeterMat, gate.coord, wallH / 2, (-b + gapAt) / 2, 0, { collide: true, tag: 'wall' });
        addBox(1.2, wallH, b - gapAt, perimeterMat, gate.coord, wallH / 2, (gapAt + b) / 2, 0, { collide: true, tag: 'wall' });
      }
    }
  } else {
    addBox(b * 2, wallH, 1.2, perimeterMat, 0, wallH / 2, -b, 0, { collide: true, tag: 'wall' });
    addBox(b * 2, wallH, 1.2, perimeterMat, 0, wallH / 2, b, 0, { collide: true, tag: 'wall' });
    if (!Number.isFinite(def.coastalWaterX)) {
      addBox(1.2, wallH, b * 2, perimeterMat, -b, wallH / 2, 0, 0, { collide: true, tag: 'wall' });
    }
    addBox(1.2, wallH, b * 2, perimeterMat, b, wallH / 2, 0, 0, { collide: true, tag: 'wall' });
  }

  /* ---------- Hollow buildings: 4 walls, doorway, roof, lit windows ---------- */
  function addBuilding(spec) {
    const w = spec.w;
    const d = spec.d;
    const h = spec.h;
    const x = spec.x;
    const z = spec.z;
    const t = 0.7;
    const wallMat = spec.style === 'brick' ? mat.brick
      : spec.style === 'metal' ? mat.metal
        : spec.style === 'wood' ? mat.wood
          : mat.concrete;
    const doorW = Math.min(spec.doorW || 5, w - 4);
    const doorSet = new Set(Array.isArray(spec.doors) ? spec.doors : [spec.door || 'south']);

    /* floor */
    addBox(w, 0.12, d, mat.concreteDark, x, 0.06, z, 0, { ray: false, cast: false });

    const wallSpecs = [
      { axis: 'x', at: z - d / 2 + t / 2, len: w, side: 'north' },
      { axis: 'x', at: z + d / 2 - t / 2, len: w, side: 'south' },
      { axis: 'z', at: x - w / 2 + t / 2, len: d, side: 'west' },
      { axis: 'z', at: x + w / 2 - t / 2, len: d, side: 'east' }
    ];
    for (const ws of wallSpecs) {
      const isDoor = doorSet.has(ws.side);
      if (ws.axis === 'x') {
        if (isDoor) {
          const segLen = (ws.len - doorW) / 2;
          addBox(segLen, h, t, wallMat, x - ws.len / 2 + segLen / 2, h / 2, ws.at, 0, { collide: true, tag: 'building' });
          addBox(segLen, h, t, wallMat, x + ws.len / 2 - segLen / 2, h / 2, ws.at, 0, { collide: true, tag: 'building' });
          addBox(doorW, 1.1, t, wallMat, x, h - 0.55, ws.at, 0, { collide: false });
        } else {
          addBox(ws.len, h, t, wallMat, x, h / 2, ws.at, 0, { collide: true, tag: 'building' });
        }
      } else if (isDoor) {
        const segLen = (ws.len - doorW) / 2;
        addBox(t, h, segLen, wallMat, ws.at, h / 2, z - ws.len / 2 + segLen / 2, 0, { collide: true, tag: 'building' });
        addBox(t, h, segLen, wallMat, ws.at, h / 2, z + ws.len / 2 - segLen / 2, 0, { collide: true, tag: 'building' });
        addBox(t, 1.1, doorW, wallMat, ws.at, h - 0.55, z, 0, { collide: false });
      } else {
        addBox(t, h, ws.len, wallMat, ws.at, h / 2, z, 0, { collide: true, tag: 'building' });
      }
    }

    /* roof + parapet */
    addBox(w + 0.6, 0.4, d + 0.6, mat.roof, x, h + 0.2, z, 0, { ray: false });
    addBox(w + 0.8, 0.5, 0.3, mat.roof, x, h + 0.6, z - d / 2, 0, { ray: false, cast: false });
    addBox(w + 0.8, 0.5, 0.3, mat.roof, x, h + 0.6, z + d / 2, 0, { ray: false, cast: false });

    /* lit window panes on the long faces */
    if (spec.windows !== false) {
      const rows = Math.max(1, Math.floor((h - 2.2) / 2.6));
      const cols = Math.max(1, Math.floor(w / 5));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const wx = x - w / 2 + (c + 0.5) * (w / cols);
          const wy = 2.1 + r * 2.6;
          for (const zz of [z - d / 2 - 0.02, z + d / 2 + 0.02]) {
            const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.3), mat.window);
            pane.position.set(wx, wy, zz);
            pane.rotation.y = zz < z ? Math.PI : 0;
            scene.add(pane);
          }
        }
      }
    }
    return { x, z, w, d, h };
  }

  const structures = [];
  for (const spec of (def.buildings || [])) structures.push(addBuilding(spec));

  /* ---------- Container lanes ---------- */
  function addContainer(c) {
    const colorMat = mat.container[Math.abs(Math.floor(c.color || 0)) % mat.container.length];
    const h = c.h || 2.7;
    const len = c.len || 6.2;
    const mesh = addBox(2.5, h, len, colorMat, c.x, h / 2 + 0.02, c.z, c.rot || 0, { collide: true, tag: 'prop' });
    for (let i = -2; i <= 2; i++) {
      const rib = addBox(2.62, 0.08, 0.12, mat.rust, c.x, h * 0.55, c.z + i * (len / 5.4), c.rot || 0, { ray: false, cast: false });
      rib.rotation.y = c.rot || 0;
    }
    return mesh;
  }
  for (const c of (def.containers || [])) addContainer(c);

  /* ---------- Sandbag walls ---------- */
  function addSandbagWall(x, z, len = 7, alongZ = false) {
    const bags = Math.max(2, Math.round(len / 1.6));
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < bags; i++) {
        const off = (i - (bags - 1) / 2) * 1.55;
        const bx = alongZ ? x : x + off;
        const bz = alongZ ? z + off : z;
        addBox(1.5, 0.52, 0.9, mat.sandbag, bx, 0.26 + row * 0.5, bz, alongZ ? Math.PI / 2 : 0, { collide: false, tag: 'cover' });
      }
    }
    addCollider(x, z, alongZ ? 1.1 : len, alongZ ? len : 1.1, 1.05, 'cover');
  }
  for (const sb of (def.sandbags || [])) addSandbagWall(sb.x, sb.z, sb.len || 7, !!sb.alongZ);

  /* ---------- Crates, barrels & watchtowers ---------- */
  for (const c of (def.crates || [])) {
    addBox(1.2, 1.2, 1.2, mat.wood, c.x, 0.62, c.z, c.rot || 0, { collide: true, tag: 'prop' });
    if (c.stack) addBox(1.0, 1.0, 1.0, mat.wood, c.x + 0.2, 1.72, c.z - 0.1, 0.4, { collide: false });
  }
  for (const br of (def.barrels || [])) {
    addCylinder(0.42, 0.42, 1.1, 8, mat.rust, br.x, 0.56, br.z, { collide: true, tag: 'prop' });
  }
  for (const tw of (def.towers || [])) {
    const th = 8.5;
    for (const [ox, oz] of [[-2.4, -2.4], [2.4, -2.4], [-2.4, 2.4], [2.4, 2.4]]) {
      addBox(0.45, th, 0.45, mat.wood, tw.x + ox, th / 2, tw.z + oz, 0, { collide: false });
    }
    addBox(6.2, 0.4, 6.2, mat.wood, tw.x, th, tw.z, 0, { collide: true, tag: 'tower' });
    addBox(6.2, 1.1, 0.3, mat.wood, tw.x, th + 0.75, tw.z - 3.05, 0, { collide: false });
    addBox(6.2, 1.1, 0.3, mat.wood, tw.x, th + 0.75, tw.z + 3.05, 0, { collide: false });
    addBox(0.3, 1.1, 6.2, mat.wood, tw.x - 3.05, th + 0.75, tw.z, 0, { collide: false });
    addBox(0.3, 1.1, 6.2, mat.wood, tw.x + 3.05, th + 0.75, tw.z, 0, { collide: false });
    addGlowSprite(0xffd9a0, tw.x, th + 1.6, tw.z, 3.2, 0.4, true);
    addLightPool(tw.x, 0.05, tw.z, 0xffc27a, 16, 0.2);
    city.watchtowerLadders.push({ x: tw.x, z: tw.z, height: th });
  }

  /* ---------- Concrete Jersey barriers ---------- */
  for (const br of (def.barriers || [])) {
    addBox(br.alongZ ? 0.85 : (br.len || 5.2), 1.15, br.alongZ ? (br.len || 5.2) : 0.85, mat.concrete, br.x, 0.575, br.z, 0, { collide: true, tag: 'cover' });
  }

  /* ---------- Helipads, Radomes, Silos, Server Towers, Trees & Craters ---------- */
  const hPadPaint = new THREE.MeshBasicMaterial({ color: 0xe6a13b });
  for (const hp of (def.helipads || [])) {
    addBox(14, 0.18, 14, mat.concreteDark, hp.x, 0.09, hp.z, 0, { ray: false, cast: false });
    addBox(1.1, 0.04, 6.4, hPadPaint, hp.x - 2.0, 0.2, hp.z, 0, { ray: false, cast: false });
    addBox(1.1, 0.04, 6.4, hPadPaint, hp.x + 2.0, 0.2, hp.z, 0, { ray: false, cast: false });
    addBox(4.0, 0.04, 1.1, hPadPaint, hp.x, 0.2, hp.z, 0, { ray: false, cast: false });
    addGlowSprite(0xffb13b, hp.x - 6, 0.45, hp.z - 6, 1.8, 0.45, false);
    addGlowSprite(0xffb13b, hp.x + 6, 0.45, hp.z + 6, 1.8, 0.45, false);
  }
  const radomeMat = new THREE.MeshStandardMaterial({ color: 0xe2e5e8, roughness: 0.65, flatShading: true });
  for (const rd of (def.radomes || [])) {
    const r = rd.r || 6.0;
    addCylinder(r * 0.9, r * 1.05, 3.6, 8, mat.concrete, rd.x, 1.8, rd.z, { collide: true, tag: 'building' });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 7), radomeMat);
    dome.position.set(rd.x, 3.6 + r * 0.65, rd.z);
    dome.castShadow = true;
    scene.add(dome);
    city.rayMeshes.push(dome);
    addGlowSprite(0xff4b4b, rd.x, 4.0 + r * 1.65, rd.z, 2.4, 0.65, false);
  }
  for (const sl of (def.silos || [])) {
    const r = sl.r || 3.4;
    const h = sl.h || 14;
    addCylinder(r, r, h, 9, mat.metal, sl.x, h / 2, sl.z, { collide: true, tag: 'building' });
    addCylinder(r * 0.4, r + 0.1, 2.0, 9, mat.rust, sl.x, h + 1.0, sl.z, { collide: false });
  }
  const serverGlowMat = new THREE.MeshBasicMaterial({ color: 0x38d8ff });
  for (const st of (def.serverTowers || [])) {
    const h = st.h || 13;
    addBox(5.2, h, 5.2, mat.concreteDark, st.x, h / 2, st.z, 0, { collide: true, tag: 'building' });
    addBox(5.4, h * 0.72, 0.35, serverGlowMat, st.x, h * 0.5, st.z - 2.55, 0, { ray: false, cast: false });
    addBox(5.4, h * 0.72, 0.35, serverGlowMat, st.x, h * 0.5, st.z + 2.55, 0, { ray: false, cast: false });
    addGlowSprite(0x38d8ff, st.x, h + 1.1, st.z, 3.6, 0.55, false);
  }
  const snowPineMat = new THREE.MeshStandardMaterial({ color: 0xcbd8df, roughness: 0.9, flatShading: true });
  const darkPineMat = new THREE.MeshStandardMaterial({ color: 0x2a4530, roughness: 0.92, flatShading: true });
  const palmMat = new THREE.MeshStandardMaterial({ color: 0x3b7832, roughness: 0.88, flatShading: true });
  for (const tr of (def.trees || [])) {
    const h = tr.h || 7.5;
    addCylinder(0.28, 0.42, h * 0.55, 6, mat.wood, tr.x, h * 0.275, tr.z, { collide: true, tag: 'prop' });
    if (tr.style === 'palm') {
      for (let f = 0; f < 5; f++) {
        const ang = (f / 5) * Math.PI * 2 + (tr.x % 2);
        const frond = addBox(0.75, 0.18, 3.1, palmMat, tr.x + Math.cos(ang) * 1.4, h * 0.58, tr.z + Math.sin(ang) * 1.4, ang, { collide: false });
        frond.rotation.x = 0.28;
      }
    } else {
      const fMat = tr.style === 'snow_pine' ? snowPineMat : darkPineMat;
      addCylinder(0.2, 2.2, 3.6, 6, fMat, tr.x, h * 0.52, tr.z, { collide: false });
      addCylinder(0.1, 1.5, 2.8, 6, fMat, tr.x, h * 0.78, tr.z, { collide: false });
    }
  }
  const ashMat = new THREE.MeshBasicMaterial({ color: 0x1b1918, side: THREE.DoubleSide });
  const emberMat = new THREE.MeshBasicMaterial({ color: 0xc85522, side: THREE.DoubleSide });
  for (const cr of (def.craters || [])) {
    const r = cr.r || 4.2;
    const outer = new THREE.Mesh(new THREE.CircleGeometry(r, 12), ashMat);
    outer.rotation.x = -Math.PI / 2;
    outer.position.set(cr.x, 0.08, cr.z);
    const inner = new THREE.Mesh(new THREE.CircleGeometry(r * 0.38, 10), emberMat);
    inner.rotation.x = -Math.PI / 2;
    inner.position.set(cr.x, 0.09, cr.z);
    scene.add(outer, inner);
    addGlowSprite(0xff6b2b, cr.x, 0.65, cr.z, 2.4, 0.42, false);
  }

  /* ---------- WW3 Electronic Warfare Relay Masts ---------- */
  city.ewRelayPos = (def.ewMasts && def.ewMasts.length) ? { x: def.ewMasts[0].x, z: def.ewMasts[0].z } : null;
  for (const m of (def.ewMasts || [])) {
    addBox(2.0, 0.4, 2.0, mat.concreteDark, m.x, 0.2, m.z, 0, { collide: true, tag: 'prop' });
    addCylinder(0.28, 0.42, 9.2, 6, mat.metal, m.x, 4.8, m.z, { collide: false });
    const pivot = new THREE.Group();
    pivot.position.set(m.x, 9.6, m.z);
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 0.25, 0.7, 7), mat.metal);
    dish.rotation.x = Math.PI * 0.35;
    pivot.add(dish);
    scene.add(pivot);
    const strobe = addGlowSprite(m.color || 0xff4b4b, m.x, 10.6, m.z, 3.2, 0.72, false);
    city.updaters.push((t) => {
      pivot.rotation.y = t * 1.4;
      strobe.material.opacity = 0.35 + 0.45 * Math.abs(Math.sin(t * 3.5 + m.x));
    });
  }

  /* ---------- Analog Ground Signal Flares ---------- */
  for (const f of (def.flares || [])) {
    const col = f.color || 0xff9f3b;
    addCylinder(0.14, 0.16, 0.36, 6, mat.rust, f.x, 0.18, f.z, { collide: false, ray: false });
    const glow = addGlowSprite(col, f.x, 0.55, f.z, 2.4, 0.72, false);
    addLightPool(f.x, 0.05, f.z, col, 9, 0.24);
    city.updaters.push((t) => {
      const flick = 0.88 + 0.22 * Math.sin(t * 9.5 + f.x + f.z);
      glow.scale.set(2.4 * flick, 2.4 * flick, 1);
    });
  }

  /* ---------- Capture sectors ---------- */
  function addZone(zDef) {
    const zone = {
      name: zDef.name,
      code: zDef.code,
      label: zDef.label,
      x: zDef.x,
      z: zDef.z,
      radius: zDef.radius || 16,
      owner: zDef.owner || 'neutral',
      progress: zDef.owner === 'player' ? 1 : zDef.owner === 'enemy' ? -1 : 0,
      capturing: null,
      spawnOffsets: zDef.spawnOffsets || [[0, -8], [-8, -6], [8, -6], [0, 8]],
      mesh: null,
      ring: null,
      flag: null
    };
    const color = zDef.color || (zone.owner === 'player' ? 0x4a90d9 : zone.owner === 'enemy' ? 0xd94a4a : 0x9aa4b2);
    const circle = new THREE.Mesh(
      new THREE.CircleGeometry(zone.radius, 30),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
    );
    circle.rotation.x = -Math.PI / 2;
    circle.position.set(zone.x, 0.055, zone.z);
    scene.add(circle);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(zone.radius - 0.5, zone.radius, 30),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(zone.x, 0.065, zone.z);
    scene.add(ring);

    addBox(1.8, 0.3, 1.8, mat.concreteDark, zone.x, 0.16, zone.z, 0, { collide: false, ray: false });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 8.4, 6), mat.metal);
    pole.position.set(zone.x, 4.4, zone.z);
    scene.add(pole);
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 2),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false })
    );
    flag.position.set(zone.x + 1.75, 7.4, zone.z);
    scene.add(flag);
    const beacon = addGlowSprite(color, zone.x, 8.9, zone.z, 3.2, 0.6);

    city.updaters.push((t) => {
      flag.rotation.y = Math.sin(t * 3.1 + zone.x * 0.05) * 0.22;
      beacon.material.color.copy(flag.material.color);
    });

    zone.mesh = circle;
    zone.ring = ring;
    zone.flag = flag;
    zone.flagColor = color;
    city.zones.push(zone);
    return zone;
  }
  for (const zDef of def.zones) addZone(zDef);

  /* ---------- Base camps ---------- */
  function addBaseCamp(base, friendly) {
    addBox(16, 0.14, 16, friendly ? mat.concrete : mat.concreteDark, base.x, 0.07, base.z, 0, { ray: false, cast: false });
    const color = friendly ? 0x4a90d9 : 0xd94a4a;
    addSign(friendly ? 'BLUEFOR FOB' : 'OPFOR CAMP', friendly ? '#65b8ff' : '#ff7a6a', base.x, 3.2, friendly ? base.z + 9 : base.z - 9, friendly ? Math.PI : 0, 9, 1.6);
    /* Cover sits on the flanks and outside the pad so the deploy cluster stays clear */
    addSandbagWall(base.x - 12, base.z, 8, true);
    addSandbagWall(base.x + 12, base.z, 8, true);
    addBox(3.4, 2.6, 3.4, friendly ? mat.metal : mat.rust, base.x - 11, 1.3, base.z + 11, 0, { collide: true, tag: 'prop' });
    addBox(2.2, 1.5, 2.2, mat.wood, base.x + 11, 0.75, base.z + 11, 0, { collide: true, tag: 'prop' });
    addGlowSprite(color, base.x, 4.6, base.z, 4.4, 0.32, true);
    addLightPool(base.x, 0.05, base.z, friendly ? 0x6fa8ff : 0xff8a6a, 22, 0.18);
  }
  addBaseCamp(def.spawn.player, true);
  addBaseCamp(def.spawn.enemy, false);

  const playerBase = def.spawn.player;
  const enemyBase = def.spawn.enemy;
  const spawns = {
    player: [
      { x: playerBase.x, z: playerBase.z },
      { x: playerBase.x - 4, z: playerBase.z - 3 },
      { x: playerBase.x + 4, z: playerBase.z - 3 }
    ],
    enemy: [
      { x: enemyBase.x, z: enemyBase.z },
      { x: enemyBase.x - 4, z: enemyBase.z + 3 },
      { x: enemyBase.x + 4, z: enemyBase.z + 3 }
    ]
  };

  /* ---------- Weapon attachment caches ---------- */
  const attColors = {
    scope: 0x4a90d9,
    grip: 0x57e6c2,
    angled_grip: 0x67e8a8,
    silencer: 0x9aa4b2,
    muzzle_brake: 0xaab4c0,
    heavy_barrel: 0x8ea4b8,
    extmag: 0xffb13b,
    laser: 0xff4b4b,
    fmj: 0xe6a157
  };
  for (const a of (def.attachments || [])) {
    const col = attColors[a.type] || 0xffb13b;
    const crate = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 0.45, 0.5),
      new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.65, metalness: 0.45, roughness: 0.35, flatShading: true })
    );
    crate.position.set(a.x, 0.7, a.z);
    scene.add(crate);
    city.attachmentPickups.push({ x: a.x, z: a.z, type: a.type, mesh: crate, picked: false });
  }

  /* ---------- Vehicles ---------- */
  city.parkedSpots = def.noVehicles ? [] : (def.parkedSpots || []).map((s) => ({ ...s, kind: 'parked' }));
  city.vehicleSpots = def.noVehicles ? [] : (def.vehicleSpots || []).map((s) => ({ ...s, kind: 'parked' }));
  city.spawnPoints = spawns;
  city.enemySpawns = spawns.enemy.slice();

  /* ---------- Tactical map data (minimap + deploy map) ---------- */
  city.mapData = {
    mode: 'bf',
    bgColor: def.minimapBg || '#182115',
    bounds: def.mmExtent || def.bounds,
    /* Coastal theatres use their harbor cutoff; landlocked arenas park the shoreline off-canvas */
    riverMaxX: Number.isFinite(def.coastalWaterX) ? def.coastalWaterX : -1e6,
    beachMaxX: Number.isFinite(def.coastalWaterX) ? def.coastalWaterX + 10 : -1e6,
    lines: [],
    roads: (def.roads || []).map((r) => ({ x1: r.x1, z1: r.z1, x2: r.x2, z2: r.z2, w: r.w || 12 })),
    runway: def.runway ? { ...def.runway } : null,
    blocks: [],
    structures: structures.map((s) => ({ x: s.x, z: s.z, w: s.w, d: s.d })),
    water: { minZ: -1e6, maxZ: -1e6 },
    districts: city.zones.map((z) => ({ name: z.name + ' · ' + z.label, x: z.x, z: z.z })),
    landmarkLabels: city.zones.map((z) => ({ label: z.code + ' · ' + z.name, x: z.x, z: z.z }))
  };

  city.landmarks = {};
  for (const z of city.zones) {
    city.landmarks[z.name] = { x: z.x, z: z.z, marker: { x: z.x, z: z.z }, label: z.name };
  }

  return city;
};

/* ============================================================
   MAP DEFS
   ============================================================ */
(function defineBattlefieldMaps() {
  const quarryContainers = [];
  /* Two container lanes framing the central blast yard */
  for (let i = 0; i < 4; i++) {
    quarryContainers.push({ x: -26, z: -14 + i * 8.2, rot: 0, color: i });
    quarryContainers.push({ x: 26, z: -14 + i * 8.2, rot: 0, color: i + 1 });
  }
  quarryContainers.push({ x: -42, z: 30, rot: Math.PI / 2, color: 2 });
  quarryContainers.push({ x: 44, z: -64, rot: Math.PI / 2, color: 3 });
  quarryContainers.push({ x: 60, z: 22, rot: 0, color: 0 });

  const quarry = {
    id: 'quarry',
    name: 'CINDER QUARRY',
    tag: 'CLOSE QUARTERS',
    blurb: 'No vehicles · 5 sectors',
    seed: 4417,
    size: 220,
    bounds: 96,
    limit: 104,
    mmExtent: 104,
    tickets: 90,
    noVehicles: true,
    hilliness: 0,
    groundColor: 0x4a4b3c,
    groundColorAlt: 0x3b3c30,
    wallHeight: 4.4,
    roads: [
      { x1: 0, z1: -96, x2: 0, z2: 96, w: 13, gravel: true },
      { x1: -96, z1: 8, x2: 96, z2: 8, w: 11, gravel: true }
    ],
    zones: [
      { code: 'A', name: 'BLAST YARD', label: 'CENTRE', x: 0, z: 4, radius: 17 },
      { code: 'B', name: 'MILL HALL', label: 'WEST WORKS', x: -52, z: -40, radius: 15 },
      { code: 'C', name: 'OFFICE BLOCK', label: 'EAST WORKS', x: 54, z: -42, radius: 15 },
      { code: 'D', name: 'SOUTH YARD', label: 'BLUEFOR FOB', x: 0, z: 72, owner: 'player', radius: 15, color: 0x4a90d9 },
      { code: 'E', name: 'RIDGE CAMP', label: 'OPFOR STAGING', x: 0, z: -78, owner: 'enemy', radius: 15, color: 0xd94a4a }
    ],
    buildings: [
      { x: -52, z: -40, w: 44, d: 30, h: 11, style: 'metal', doors: ['south', 'east'], doorW: 9 },
      { x: 54, z: -42, w: 26, d: 22, h: 13, style: 'concrete', doors: ['west', 'south'], doorW: 5 },
      { x: 58, z: 44, w: 24, d: 18, h: 8, style: 'brick', doors: ['north', 'west'], doorW: 5 },
      { x: -60, z: 46, w: 26, d: 20, h: 7, style: 'metal', doors: ['east', 'north'], doorW: 7 },
      { x: -14, z: -64, w: 18, d: 14, h: 6, style: 'concrete', doors: ['south', 'east'], doorW: 4 },
      { x: 18, z: 40, w: 16, d: 14, h: 6, style: 'concrete', doors: ['north', 'west'], doorW: 4 }
    ],
    containers: quarryContainers,
    sandbags: [
      { x: 0, z: -16, len: 10 }, { x: -14, z: 20, len: 8, alongZ: true },
      { x: 16, z: 22, len: 8, alongZ: true }, { x: -34, z: -4, len: 7 },
      { x: 34, z: -6, len: 7 }, { x: 0, z: 30, len: 12 }, { x: -70, z: 0, len: 8, alongZ: true },
      { x: 70, z: 2, len: 8, alongZ: true }
    ],
    barriers: [
      { x: -16, z: -6, len: 5.5 }, { x: 16, z: 16, len: 5.5 },
      { x: -28, z: 46, len: 5, alongZ: true }, { x: 28, z: -50, len: 5, alongZ: true }
    ],
    ewMasts: [
      { x: 0, z: -42, color: 0xff4b4b },
      { x: 0, z: 40, color: 0xffb13b }
    ],
    flares: [
      { x: -10, z: 74, color: 0x65b8ff }, { x: 10, z: 74, color: 0x65b8ff },
      { x: -10, z: 4, color: 0xffb13b }, { x: 10, z: 4, color: 0xffb13b },
      { x: -10, z: -78, color: 0xff5b5b }, { x: 10, z: -78, color: 0xff5b5b }
    ],
    crates: [
      { x: -34, z: 12, stack: true }, { x: 36, z: 12 }, { x: -8, z: -34 },
      { x: 10, z: -34, stack: true }, { x: 40, z: 60 }, { x: -44, z: 62, stack: true }
    ],
    barrels: [
      { x: 30, z: -22 }, { x: 33, z: -25 }, { x: -32, z: -24 }, { x: 62, z: 34 }
    ],
    towers: [{ x: -78, z: 30 }, { x: 78, z: 30 }],
    attachments: [
      { x: -4, z: 26, type: 'extmag' }, { x: 4, z: 26, type: 'grip' },
      { x: -44, z: -30, type: 'scope' }, { x: 46, z: -34, type: 'silencer' },
      { x: 0, z: -66, type: 'extmag' }, { x: -6, z: 66, type: 'grip' },
      { x: -70, z: 20, type: 'silencer' }, { x: 70, z: 20, type: 'scope' }
    ],
    spawn: { player: { x: 0, z: 80 }, enemy: { x: 0, z: -86 } }
  };

  const crossroads = {
    id: 'crossroads',
    name: 'RIVERBEND CROSSROADS',
    tag: 'MID RANGE',
    blurb: 'Mechanized · 5 sectors',
    seed: 8123,
    size: 420,
    bounds: 180,
    limit: 194,
    mmExtent: 194,
    tickets: 140,
    noVehicles: false,
    hilliness: 2.4,
    groundColor: 0x4c5a3a,
    groundColorAlt: 0x3e4b2f,
    wallHeight: 2.6,
    roads: [
      { x1: 0, z1: -180, x2: 0, z2: 180, w: 18 },
      { x1: -180, z1: 0, x2: 180, z2: 0, w: 18 },
      { x1: -96, z1: -96, x2: 0, z2: -96, w: 9 },
      { x1: 0, z1: 96, x2: 96, z2: 96, w: 9 }
    ],
    zones: [
      { code: 'A', name: 'CROSSROADS', label: 'TOWN CENTRE', x: 0, z: 0, radius: 19 },
      { code: 'B', name: 'DEPOT', label: 'NORTH WEST', x: -96, z: -92, radius: 16 },
      { code: 'C', name: 'CHURCHYARD', label: 'NORTH EAST', x: 96, z: -88, radius: 16 },
      { code: 'D', name: 'SOUTH FOB', label: 'BLUEFOR BASE', x: -110, z: 128, owner: 'player', radius: 16, color: 0x4a90d9 },
      { code: 'E', name: 'RIDGE CAMP', label: 'OPFOR BASE', x: 112, z: -138, owner: 'enemy', radius: 16, color: 0xd94a4a }
    ],
    buildings: [
      /* Town square framing the crossroads: multi-door breachable corner houses */
      { x: -38, z: -26, w: 22, d: 18, h: 9, style: 'brick', doors: ['south', 'east'] },
      { x: 38, z: -26, w: 22, d: 18, h: 11, style: 'brick', doors: ['south', 'west'] },
      { x: -40, z: 30, w: 24, d: 18, h: 8, style: 'concrete', doors: ['north', 'east'] },
      { x: 42, z: 34, w: 20, d: 20, h: 12, style: 'concrete', doors: ['north', 'west'] },
      /* Depot sheds */
      { x: -96, z: -92, w: 40, d: 26, h: 9, style: 'metal', doors: ['east', 'south'], doorW: 10 },
      { x: -132, z: -56, w: 20, d: 16, h: 7, style: 'metal', door: 'south' },
      /* Church + hall on the east ridge */
      { x: 96, z: -88, w: 20, d: 30, h: 14, style: 'brick', doors: ['west', 'south'], doorW: 5 },
      { x: 128, z: -60, w: 16, d: 14, h: 6, style: 'concrete', door: 'south' },
      /* Farmstead south-west */
      { x: -120, z: 78, w: 22, d: 16, h: 7, style: 'wood', doors: ['east', 'south'] },
      { x: -146, z: 108, w: 16, d: 12, h: 5, style: 'wood', door: 'north' }
    ],
    containers: [
      { x: -14, z: -70, rot: Math.PI / 2, color: 0 }, { x: -8, z: -70, rot: Math.PI / 2, color: 2 },
      { x: 62, z: -60, rot: 0, color: 1 }, { x: 68, z: -60, rot: 0, color: 3 },
      { x: -70, z: 56, rot: Math.PI / 2, color: 2 }, { x: -64, z: 56, rot: Math.PI / 2, color: 0 },
      { x: 84, z: 74, rot: 0, color: 1 }, { x: 96, z: 20, rot: 0, color: 3 }
    ],
    sandbags: [
      { x: 0, z: -18, len: 11 }, { x: -18, z: 0, len: 9, alongZ: true },
      { x: 18, z: 0, len: 9, alongZ: true }, { x: 0, z: 18, len: 11 },
      { x: -96, z: -70, len: 9 }, { x: 96, z: -66, len: 9 },
      { x: -110, z: 106, len: 10 }, { x: 112, z: -116, len: 10 },
      { x: -60, z: 20, len: 8 }, { x: 66, z: -8, len: 8 }
    ],
    barriers: [
      { x: -14, z: -42, len: 6 }, { x: 14, z: 42, len: 6 },
      { x: -56, z: 12, len: 6, alongZ: true }, { x: 56, z: -12, len: 6, alongZ: true }
    ],
    ewMasts: [
      { x: 24, z: -52, color: 0xff4b4b }
    ],
    flares: [
      { x: -102, z: 124, color: 0x65b8ff },
      { x: -12, z: 12, color: 0xffb13b },
      { x: 104, z: -130, color: 0xff5b5b }
    ],
    crates: [
      { x: -30, z: 4, stack: true }, { x: 32, z: 6 }, { x: -88, z: -74, stack: true },
      { x: 104, z: -74 }, { x: -110, z: 90 }, { x: 120, z: -120, stack: true }
    ],
    barrels: [
      { x: -46, z: 6 }, { x: -49, z: 9 }, { x: 50, z: 12 }, { x: -104, z: -104 }
    ],
    towers: [{ x: -150, z: -20 }, { x: 150, z: 40 }, { x: 0, z: -140 }, { x: 0, z: 136 }],
    attachments: [
      { x: -6, z: 8, type: 'extmag' }, { x: 6, z: -8, type: 'grip' },
      { x: -90, z: -80, type: 'scope' }, { x: 90, z: -76, type: 'silencer' },
      { x: -104, z: 116, type: 'extmag' }, { x: 106, z: -126, type: 'scope' },
      { x: 20, z: 62, type: 'grip' }
    ],
    parkedSpots: [
      { x: -96, z: 148, heading: 0, color: 0x4a5a3a, style: 'humvee' },
      { x: -118, z: 116, heading: Math.PI / 2, color: 0x3b4d38, style: 'humvee' },
      { x: -78, z: 138, heading: Math.PI / 4, color: 0x5c5b46, style: 'tank' },
      { x: 120, z: -122, heading: Math.PI, color: 0x3f4338, style: 'humvee' },
      { x: 100, z: -158, heading: 0, color: 0x4a3230, style: 'armored' },
      { x: 76, z: -140, heading: -Math.PI * 0.75, color: 0x4b5340, style: 'tank' },
      { x: -64, z: -92, heading: Math.PI / 2, color: 0x625a44, style: 'humvee' },
      { x: -70, z: -124, heading: Math.PI / 2, color: 0x5c533e, style: 'tank' }
    ],
    vehicleSpots: [],
    spawn: { player: { x: -110, z: 128 }, enemy: { x: 112, z: -138 } }
  };

  /* ---------- Act 1: North Sea Subsea Cable Raid (Close Quarters Ship Deck) ---------- */
  const northSeaContainers = [];
  for (let i = 0; i < 4; i++) {
    northSeaContainers.push({ x: -20, z: -18 + i * 11, rot: 0, color: (i + 1) % 4 });
    northSeaContainers.push({ x: 20, z: -18 + i * 11, rot: 0, color: (i + 2) % 4 });
  }
  northSeaContainers.push({ x: -38, z: 0, rot: Math.PI / 2, color: 0 });
  northSeaContainers.push({ x: 38, z: 0, rot: Math.PI / 2, color: 1 });

  const north_sea = {
    id: 'north_sea',
    name: 'NORTH SEA SPY SHIP',
    tag: 'CLOSE QUARTERS',
    blurb: 'Boarding deck · Infantry · 5 sectors',
    seed: 5192,
    size: 210,
    bounds: 88,
    limit: 96,
    mmExtent: 96,
    tickets: 95,
    noVehicles: true,
    hilliness: 0,
    oceanDeck: true,
    groundColor: 0x3b444f,
    groundColorAlt: 0x2d3540,
    minimapBg: '#101d28',
    wallHeight: 3.2,
    roads: [
      { x1: 0, z1: -86, x2: 0, z2: 86, w: 12 },
      { x1: -86, z1: 0, x2: 86, z2: 0, w: 10 }
    ],
    zones: [
      { code: 'A', name: 'CABLE DECK', label: 'MIDSHIP', x: 0, z: 0, radius: 15 },
      { code: 'B', name: 'BRIDGE HOUSE', label: 'PORT SUPERSTRUCTURE', x: -42, z: -32, radius: 14 },
      { code: 'C', name: 'CARGO HOLD', label: 'STARBOARD BAY', x: 42, z: 28, radius: 14 },
      { code: 'D', name: 'AFT HELIPAD', label: 'BLUEFOR BOARDING', x: 0, z: 68, owner: 'player', radius: 15, color: 0x4a90d9 },
      { code: 'E', name: 'BOW FORECASTLE', label: 'OPFOR STAGING', x: 0, z: -70, owner: 'enemy', radius: 15, color: 0xd94a4a }
    ],
    buildings: [
      { x: -42, z: -32, w: 28, d: 22, h: 11, style: 'metal', doors: ['east', 'south'], doorW: 6 },
      { x: 42, z: 28, w: 28, d: 22, h: 9, style: 'metal', doors: ['west', 'north'], doorW: 7 },
      { x: -44, z: 34, w: 22, d: 16, h: 7, style: 'concrete', doors: ['east', 'north'], doorW: 5 },
      { x: 44, z: -36, w: 22, d: 16, h: 7, style: 'concrete', doors: ['west', 'south'], doorW: 5 }
    ],
    containers: northSeaContainers,
    helipads: [{ x: 0, z: 68 }, { x: 0, z: -70 }],
    sandbags: [
      { x: 0, z: -22, len: 10 }, { x: 0, z: 22, len: 10 },
      { x: -56, z: 0, len: 7, alongZ: true }, { x: 56, z: 0, len: 7, alongZ: true }
    ],
    barriers: [
      { x: -12, z: -36, len: 5 }, { x: 12, z: 36, len: 5 },
      { x: -24, z: 48, len: 5, alongZ: true }, { x: 24, z: -48, len: 5, alongZ: true }
    ],
    ewMasts: [
      { x: -24, z: -48, color: 0xff4b4b },
      { x: 24, z: 46, color: 0x38d8ff }
    ],
    flares: [
      { x: -10, z: 70, color: 0x65b8ff }, { x: 10, z: 70, color: 0x65b8ff },
      { x: -10, z: 0, color: 0xffb13b }, { x: 10, z: 0, color: 0xffb13b },
      { x: -10, z: -72, color: 0xff5b5b }, { x: 10, z: -72, color: 0xff5b5b }
    ],
    crates: [
      { x: -12, z: 12, stack: true }, { x: 12, z: -12 },
      { x: -58, z: -14 }, { x: 58, z: 14, stack: true }
    ],
    barrels: [
      { x: 28, z: -20 }, { x: -28, z: 20 }, { x: 58, z: -18 }, { x: -58, z: 18 }
    ],
    towers: [{ x: -68, z: -4 }, { x: 68, z: 4 }],
    attachments: [
      { x: -6, z: 24, type: 'laser' }, { x: 6, z: 24, type: 'angled_grip' },
      { x: -36, z: -26, type: 'silencer' }, { x: 36, z: 22, type: 'extmag' },
      { x: 0, z: -56, type: 'muzzle_brake' }, { x: 0, z: 54, type: 'grip' },
      { x: -60, z: 10, type: 'fmj' }, { x: 60, z: -10, type: 'scope' }
    ],
    spawn: { player: { x: 0, z: 72 }, enemy: { x: 0, z: -74 } }
  };

  /* ---------- Act 1: Kharkiv Winter Front (Mid-Long Snow Armor Push) ---------- */
  const kharkivTrees = [
    { x: -158, z: -146, style: 'snow_pine', h: 8.5 }, { x: -172, z: -112, style: 'snow_pine', h: 7.5 },
    { x: -168, z: 32, style: 'snow_pine', h: 8.0 }, { x: 162, z: 142, style: 'snow_pine', h: 9.0 },
    { x: 174, z: 98, style: 'snow_pine', h: 7.2 }, { x: 168, z: -24, style: 'snow_pine', h: 8.4 },
    { x: -34, z: -158, style: 'snow_pine', h: 7.8 }, { x: 38, z: 158, style: 'snow_pine', h: 8.2 }
  ];

  const kharkiv = {
    id: 'kharkiv',
    name: 'KHARKIV WINTER FRONT',
    tag: 'WINTER ARMOR',
    blurb: 'Snow trenches · Tanks · 5 sectors',
    seed: 6701,
    size: 460,
    bounds: 196,
    limit: 210,
    mmExtent: 210,
    tickets: 155,
    noVehicles: false,
    hilliness: 2.6,
    groundColor: 0xc8d2dc,
    groundColorAlt: 0x9aa8b6,
    minimapBg: '#1d2630',
    wallHeight: 2.8,
    roads: [
      { x1: -190, z1: 190, x2: 190, z2: -190, w: 16, gravel: true },
      { x1: 0, z1: -190, x2: 0, z2: 190, w: 14, gravel: true }
    ],
    zones: [
      { code: 'A', name: 'RAIL DEPOT', label: 'SNOW YARD', x: 0, z: 0, radius: 19 },
      { code: 'B', name: 'FROZEN TRENCH', label: 'WEST RIDGE', x: -100, z: -86, radius: 16 },
      { code: 'C', name: 'GRAIN SILOS', label: 'EAST WORKS', x: 100, z: 86, radius: 16 },
      { code: 'D', name: 'SOUTH LINE', label: 'ALLIED FOB', x: -120, z: 138, owner: 'player', radius: 16, color: 0x4a90d9 },
      { code: 'E', name: 'NORTH STAGING', label: 'OPFOR PUSH', x: 120, z: -138, owner: 'enemy', radius: 16, color: 0xd94a4a }
    ],
    buildings: [
      { x: -32, z: -22, w: 26, d: 18, h: 9, style: 'brick', doors: ['south', 'east'], doorW: 6 },
      { x: 34, z: 24, w: 26, d: 18, h: 10, style: 'brick', doors: ['north', 'west'], doorW: 6 },
      { x: -100, z: -86, w: 28, d: 22, h: 8, style: 'concrete', doors: ['east', 'south'], doorW: 7 },
      { x: 100, z: 86, w: 26, d: 22, h: 9, style: 'metal', doors: ['west', 'north'], doorW: 7 }
    ],
    silos: [
      { x: 134, z: 72, r: 3.4, h: 15 }, { x: 134, z: 88, r: 3.4, h: 15 },
      { x: 134, z: 104, r: 3.4, h: 15 }, { x: 150, z: 72, r: 3.2, h: 13 },
      { x: 150, z: 88, r: 3.2, h: 13 }, { x: 150, z: 104, r: 3.2, h: 13 }
    ],
    trees: kharkivTrees,
    containers: [
      { x: -14, z: 10, rot: 0, color: 2 }, { x: 14, z: -10, rot: 0, color: 3 },
      { x: -58, z: 42, rot: Math.PI / 2, color: 1 }, { x: 58, z: -42, rot: Math.PI / 2, color: 0 }
    ],
    sandbags: [
      { x: -84, z: -64, len: 10 }, { x: -116, z: -64, len: 8 },
      { x: 84, z: 64, len: 10 }, { x: 116, z: 64, len: 8 },
      { x: -120, z: 114, len: 11 }, { x: 120, z: -114, len: 11 }
    ],
    barriers: [
      { x: -16, z: -44, len: 6 }, { x: 16, z: 44, len: 6 },
      { x: -56, z: -12, len: 6, alongZ: true }, { x: 56, z: 12, len: 6, alongZ: true }
    ],
    ewMasts: [
      { x: -30, z: 54, color: 0xff4b4b },
      { x: 30, z: -54, color: 0xffb13b }
    ],
    flares: [
      { x: -110, z: 134, color: 0x65b8ff },
      { x: 0, z: 14, color: 0xffb13b },
      { x: 110, z: -134, color: 0xff5b5b }
    ],
    crates: [
      { x: -22, z: -8, stack: true }, { x: 22, z: 8 },
      { x: -124, z: 102, stack: true }, { x: 124, z: -102 }
    ],
    barrels: [
      { x: -46, z: -26 }, { x: 46, z: 26 }, { x: -72, z: -86 }, { x: 72, z: 86 }
    ],
    towers: [{ x: -158, z: -18 }, { x: 158, z: 18 }, { x: -14, z: -150 }, { x: 14, z: 150 }],
    attachments: [
      { x: -6, z: 8, type: 'heavy_barrel' }, { x: 6, z: -8, type: 'fmj' },
      { x: -94, z: -74, type: 'scope' }, { x: 94, z: 74, type: 'muzzle_brake' },
      { x: -114, z: 124, type: 'extmag' }, { x: 114, z: -124, type: 'grip' },
      { x: 28, z: -64, type: 'laser' }, { x: -28, z: 64, type: 'angled_grip' }
    ],
    parkedSpots: [
      { x: -92, z: 156, heading: 0, color: 0x5c646c, style: 'tank' },
      { x: -152, z: 120, heading: Math.PI / 2, color: 0x4c564c, style: 'humvee' },
      { x: -84, z: 118, heading: Math.PI / 4, color: 0x687078, style: 'armored' },
      { x: 92, z: -156, heading: Math.PI, color: 0x4d433e, style: 'tank' },
      { x: 152, z: -120, heading: -Math.PI / 2, color: 0x454e42, style: 'armored' },
      { x: 84, z: -118, heading: -Math.PI * 0.75, color: 0x525a50, style: 'humvee' },
      { x: -62, z: -78, heading: Math.PI / 2, color: 0x646c74, style: 'humvee' },
      { x: 62, z: 78, heading: -Math.PI / 2, color: 0x565c62, style: 'tank' }
    ],
    vehicleSpots: [],
    spawn: { player: { x: -120, z: 138 }, enemy: { x: 120, z: -138 } }
  };

  /* ---------- Act 2: Guam Airfield Strike (Long Range Air + Armor Combined Arms) ---------- */
  const guam = {
    id: 'guam',
    name: 'GUAM AIRFIELD STRIKE',
    tag: 'AIRFIELD ASSAULT',
    blurb: 'Jets, helis & armor · 5 sectors',
    seed: 7829,
    size: 540,
    bounds: 230,
    limit: 248,
    mmExtent: 248,
    tickets: 185,
    noVehicles: false,
    hilliness: 1.8,
    groundColor: 0x3d5c32,
    groundColorAlt: 0x4c6b3a,
    minimapBg: '#152418',
    wallHeight: 3.0,
    runway: { x: 0, z: 0, w: 32, d: 340 },
    roads: [
      { x1: -210, z1: 0, x2: 210, z2: 0, w: 14 },
      { x1: -140, z1: -160, x2: -140, z2: 160, w: 12 },
      { x1: 140, z1: -160, x2: 140, z2: 160, w: 12 }
    ],
    zones: [
      { code: 'A', name: 'MAIN RUNWAY', label: 'AIRSTRIP CENTRE', x: 0, z: 0, radius: 20 },
      { code: 'B', name: 'HANGAR ROW', label: 'WEST APRON', x: -118, z: -50, radius: 17 },
      { code: 'C', name: 'RADAR DOME', label: 'EAST RIDGE', x: 124, z: 52, radius: 17 },
      { code: 'D', name: 'SOUTH APRON', label: 'COALITION FOB', x: -138, z: 156, owner: 'player', radius: 17, color: 0x4a90d9 },
      { code: 'E', name: 'NORTH BEACHHEAD', label: 'OPFOR LANDING', x: 138, z: -156, owner: 'enemy', radius: 17, color: 0xd94a4a }
    ],
    buildings: [
      { x: -118, z: -50, w: 36, d: 28, h: 12, style: 'metal', doors: ['east', 'south'], doorW: 12 },
      { x: -168, z: -48, w: 22, d: 20, h: 9, style: 'metal', doors: ['east'], doorW: 8 },
      { x: 124, z: 20, w: 24, d: 18, h: 9, style: 'concrete', doors: ['west', 'south'], doorW: 6 },
      { x: 170, z: -30, w: 22, d: 18, h: 8, style: 'concrete', doors: ['west'], doorW: 6 }
    ],
    helipads: [
      { x: -72, z: 152 },
      { x: 72, z: -152 }
    ],
    radomes: [
      { x: 124, z: 92, r: 6.5 },
      { x: 160, z: 68, r: 5.2 }
    ],
    trees: [
      { x: -194, z: -160, style: 'palm', h: 9.0 }, { x: -200, z: 100, style: 'palm', h: 8.4 },
      { x: 196, z: 168, style: 'palm', h: 8.8 }, { x: 198, z: -90, style: 'palm', h: 9.2 },
      { x: -50, z: -188, style: 'palm', h: 8.2 }, { x: 52, z: 188, style: 'palm', h: 8.5 }
    ],
    craters: [
      { x: -34, z: -42, r: 4.5 }, { x: 36, z: 46, r: 4.2 }, { x: 42, z: -92, r: 5.0 }
    ],
    containers: [
      { x: -54, z: 24, rot: 0, color: 1 }, { x: 54, z: -24, rot: 0, color: 0 },
      { x: -90, z: -92, rot: Math.PI / 2, color: 2 }, { x: 92, z: 96, rot: Math.PI / 2, color: 3 }
    ],
    sandbags: [
      { x: -28, z: 0, len: 10, alongZ: true }, { x: 28, z: 0, len: 10, alongZ: true },
      { x: -118, z: -26, len: 10 }, { x: 124, z: 74, len: 9 },
      { x: -138, z: 132, len: 11 }, { x: 138, z: -132, len: 11 }
    ],
    barriers: [
      { x: -48, z: -64, len: 6 }, { x: 48, z: 64, len: 6 },
      { x: -62, z: 102, len: 6, alongZ: true }, { x: 62, z: -102, len: 6, alongZ: true }
    ],
    ewMasts: [
      { x: 44, z: -62, color: 0xff4b4b },
      { x: -44, z: 62, color: 0x38d8ff }
    ],
    flares: [
      { x: -128, z: 152, color: 0x65b8ff },
      { x: 20, z: 12, color: 0xffb13b },
      { x: 128, z: -152, color: 0xff5b5b }
    ],
    crates: [
      { x: -40, z: 12, stack: true }, { x: 40, z: -12 },
      { x: -108, z: -20 }, { x: 108, z: 36, stack: true }
    ],
    barrels: [
      { x: -92, z: -40 }, { x: 94, z: 42 }, { x: -44, z: 118 }, { x: 44, z: -118 }
    ],
    towers: [{ x: -190, z: 12 }, { x: 190, z: -12 }, { x: -58, z: -196 }, { x: 58, z: 196 }],
    attachments: [
      { x: 22, z: 10, type: 'scope' }, { x: -22, z: -10, type: 'heavy_barrel' },
      { x: -108, z: -34, type: 'extmag' }, { x: 112, z: 44, type: 'fmj' },
      { x: -130, z: 142, type: 'grip' }, { x: 130, z: -142, type: 'muzzle_brake' },
      { x: -56, z: 138, type: 'laser' }, { x: 56, z: -138, type: 'angled_grip' }
    ],
    parkedSpots: [
      { x: -104, z: 182, heading: 0, color: 0x4e5b42, style: 'tank' },
      { x: -172, z: 142, heading: Math.PI / 2, color: 0x3f4e3c, style: 'humvee' },
      { x: -110, z: 122, heading: Math.PI / 4, color: 0x5c644e, style: 'armored' },
      { x: 104, z: -182, heading: Math.PI, color: 0x4c3734, style: 'tank' },
      { x: 172, z: -142, heading: -Math.PI / 2, color: 0x3e4438, style: 'humvee' },
      { x: 110, z: -122, heading: -Math.PI * 0.75, color: 0x54463c, style: 'armored' },
      { x: -80, z: -22, heading: Math.PI / 2, color: 0x5e624c, style: 'humvee' },
      { x: 80, z: 22, heading: -Math.PI / 2, color: 0x505644, style: 'tank' }
    ],
    vehicleSpots: [
      { x: -72, z: 152, heading: 0, type: 'heli', color: 0x3b4d38 },
      { x: 72, z: -152, heading: Math.PI, type: 'heli', color: 0x4a3532 },
      { x: 0, z: 128, heading: 0, type: 'plane', color: 0x5c6874 },
      { x: 0, z: -128, heading: Math.PI, type: 'plane', color: 0x62443e }
    ],
    spawn: { player: { x: -138, z: 156 }, enemy: { x: 138, z: -156 } }
  };

  /* ---------- Act 3: Blackout Server Citadel (Amphibious Boats, Helis & Armor) ---------- */
  const yellow_sea = {
    id: 'yellow_sea',
    name: 'BLACKOUT SERVER CITADEL',
    tag: 'AMPHIBIOUS RAID',
    blurb: 'Boats, helis & cyber core · 5 sectors',
    seed: 9104,
    size: 560,
    bounds: 240,
    limit: 256,
    mmExtent: 256,
    tickets: 190,
    noVehicles: false,
    hilliness: 1.5,
    coastalWaterX: -162,
    groundColor: 0x444c54,
    groundColorAlt: 0x363e46,
    minimapBg: '#141c24',
    wallHeight: 3.2,
    roads: [
      { x1: -146, z1: 0, x2: 220, z2: 0, w: 16 },
      { x1: 20, z1: -210, x2: 20, z2: 210, w: 16 },
      { x1: -136, z1: -170, x2: -136, z2: 170, w: 12 }
    ],
    zones: [
      { code: 'A', name: 'BLACKOUT CORE', label: 'SERVER CITADEL', x: 20, z: 0, radius: 19 },
      { code: 'B', name: 'HARBOR PIER', label: 'WEST QUAY', x: -124, z: 0, radius: 17 },
      { code: 'C', name: 'COOLING PLANT', label: 'EAST REACTOR', x: 130, z: 0, radius: 17 },
      { code: 'D', name: 'SOUTH PIERHEAD', label: 'ALLIED BEACHHEAD', x: 126, z: 162, owner: 'player', radius: 17, color: 0x4a90d9 },
      { code: 'E', name: 'NORTH COMMAND', label: 'OPFOR CITADEL', x: 126, z: -162, owner: 'enemy', radius: 17, color: 0xd94a4a }
    ],
    buildings: [
      { x: 130, z: 0, w: 30, d: 28, h: 12, style: 'concrete', doors: ['west', 'north', 'south'], doorW: 8 },
      { x: -110, z: -48, w: 22, d: 20, h: 9, style: 'metal', doors: ['east', 'south'], doorW: 7 },
      { x: -110, z: 48, w: 22, d: 20, h: 9, style: 'metal', doors: ['east', 'north'], doorW: 7 },
      { x: 176, z: -56, w: 22, d: 18, h: 8, style: 'concrete', doors: ['west'], doorW: 6 },
      { x: 176, z: 56, w: 22, d: 18, h: 8, style: 'concrete', doors: ['west'], doorW: 6 }
    ],
    serverTowers: [
      { x: -6, z: -26, h: 14 },
      { x: 46, z: -26, h: 14 },
      { x: -6, z: 26, h: 14 },
      { x: 46, z: 26, h: 14 }
    ],
    helipads: [
      { x: -70, z: 146 },
      { x: -70, z: -146 }
    ],
    containers: [
      { x: -142, z: -30, rot: 0, color: 0 }, { x: -142, z: 30, rot: 0, color: 1 },
      { x: -40, z: -64, rot: Math.PI / 2, color: 2 }, { x: -40, z: 64, rot: Math.PI / 2, color: 3 },
      { x: 78, z: -44, rot: 0, color: 1 }, { x: 78, z: 44, rot: 0, color: 0 }
    ],
    sandbags: [
      { x: 0, z: 0, len: 10, alongZ: true }, { x: 40, z: 0, len: 10, alongZ: true },
      { x: -102, z: 0, len: 9, alongZ: true }, { x: 104, z: 0, len: 9, alongZ: true },
      { x: 126, z: 136, len: 11 }, { x: 126, z: -136, len: 11 }
    ],
    barriers: [
      { x: 20, z: -56, len: 6 }, { x: 20, z: 56, len: 6 },
      { x: -56, z: 14, len: 6, alongZ: true }, { x: 72, z: -14, len: 6, alongZ: true }
    ],
    ewMasts: [
      { x: 20, z: -46, color: 0xff4b4b },
      { x: 20, z: 46, color: 0x38d8ff }
    ],
    flares: [
      { x: 116, z: 158, color: 0x65b8ff },
      { x: -136, z: 14, color: 0xffb13b },
      { x: 116, z: -158, color: 0xff5b5b }
    ],
    crates: [
      { x: -24, z: 8, stack: true }, { x: 64, z: -8 },
      { x: -94, z: -16 }, { x: -94, z: 16, stack: true }
    ],
    barrels: [
      { x: -128, z: -20 }, { x: -128, z: 20 }, { x: 96, z: 28 }, { x: 96, z: -28 }
    ],
    towers: [{ x: -144, z: 110 }, { x: -144, z: -110 }, { x: 196, z: 0 }, { x: -10, z: 192 }],
    attachments: [
      { x: 12, z: 8, type: 'fmj' }, { x: 28, z: -8, type: 'heavy_barrel' },
      { x: -116, z: 10, type: 'silencer' }, { x: 116, z: -10, type: 'scope' },
      { x: 118, z: 148, type: 'extmag' }, { x: 118, z: -148, type: 'muzzle_brake' },
      { x: -64, z: 128, type: 'laser' }, { x: -64, z: -128, type: 'angled_grip' }
    ],
    parkedSpots: [
      { x: 88, z: 184, heading: 0, color: 0x4b5748, style: 'tank' },
      { x: 162, z: 146, heading: Math.PI / 2, color: 0x3f4944, style: 'armored' },
      { x: 88, z: 136, heading: Math.PI / 4, color: 0x545d50, style: 'humvee' },
      { x: 88, z: -184, heading: Math.PI, color: 0x4c3633, style: 'tank' },
      { x: 162, z: -146, heading: -Math.PI / 2, color: 0x433532, style: 'armored' },
      { x: 88, z: -136, heading: -Math.PI * 0.75, color: 0x52413a, style: 'humvee' },
      { x: -114, z: 76, heading: 0, color: 0x5a6156, style: 'humvee' },
      { x: -114, z: -76, heading: Math.PI, color: 0x523a35, style: 'tank' }
    ],
    vehicleSpots: [
      { x: -198, z: 112, heading: 0, type: 'boat', color: 0x3b4d5a },
      { x: -198, z: -112, heading: Math.PI, type: 'boat', color: 0x4c3737 },
      { x: -70, z: 146, heading: 0, type: 'heli', color: 0x3b4d38 },
      { x: -70, z: -146, heading: Math.PI, type: 'heli', color: 0x4c3633 }
    ],
    spawn: { player: { x: 126, z: 162 }, enemy: { x: 126, z: -162 } }
  };

  KC.ARENA_MAP_DEFS = { north_sea, quarry, crossroads, kharkiv, guam, yellow_sea };

  KC.BF_MAPS = [
    {
      id: 'north_sea',
      name: north_sea.name,
      tag: north_sea.tag,
      blurb: north_sea.blurb,
      vehicles: false,
      tickets: north_sea.tickets,
      limit: north_sea.limit,
      mmExtent: north_sea.mmExtent,
      build: (scene) => KC.buildArenaMap(scene, north_sea)
    },
    {
      id: 'quarry',
      name: quarry.name,
      tag: quarry.tag,
      blurb: quarry.blurb,
      vehicles: false,
      tickets: quarry.tickets,
      limit: quarry.limit,
      mmExtent: quarry.mmExtent,
      build: (scene) => KC.buildArenaMap(scene, quarry)
    },
    {
      id: 'crossroads',
      name: crossroads.name,
      tag: crossroads.tag,
      blurb: crossroads.blurb,
      vehicles: true,
      tickets: crossroads.tickets,
      limit: crossroads.limit,
      mmExtent: crossroads.mmExtent,
      build: (scene) => KC.buildArenaMap(scene, crossroads)
    },
    {
      id: 'kharkiv',
      name: kharkiv.name,
      tag: kharkiv.tag,
      blurb: kharkiv.blurb,
      vehicles: true,
      tickets: kharkiv.tickets,
      limit: kharkiv.limit,
      mmExtent: kharkiv.mmExtent,
      build: (scene) => KC.buildArenaMap(scene, kharkiv)
    },
    {
      id: 'guam',
      name: guam.name,
      tag: guam.tag,
      blurb: guam.blurb,
      vehicles: true,
      tickets: guam.tickets,
      limit: guam.limit,
      mmExtent: guam.mmExtent,
      build: (scene) => KC.buildArenaMap(scene, guam)
    },
    {
      id: 'yellow_sea',
      name: yellow_sea.name,
      tag: yellow_sea.tag,
      blurb: yellow_sea.blurb,
      vehicles: true,
      tickets: yellow_sea.tickets,
      limit: yellow_sea.limit,
      mmExtent: yellow_sea.mmExtent,
      build: (scene) => KC.buildArenaMap(scene, yellow_sea)
    },
    {
      id: 'heartland',
      name: 'MISSOURI RIVERFRONT',
      tag: 'FULL SCALE',
      blurb: 'Combined arms · 6 sectors',
      vehicles: true,
      tickets: 200,
      limit: 340,
      mmExtent: 262,
      build: (scene) => KC.buildBattlefield(scene)
    }
  ];

  KC.DEFAULT_BF_MAP = 'heartland';
  KC.getBfMap = function (id) {
    return KC.BF_MAPS.find((m) => m.id === id)
      || KC.BF_MAPS.find((m) => m.id === KC.DEFAULT_BF_MAP)
      || KC.BF_MAPS[0];
  };

  KC.MP_MODES = [
    {
      id: 'tdm',
      name: 'TEAM DEATHMATCH',
      shortName: 'TDM',
      desc: 'Eliminate opposing squad members to reach the score limit.',
      scoreLabel: 'KILLS',
      targetScore: 50
    },
    {
      id: 'ctf',
      name: 'CAPTURE THE FLAG',
      shortName: 'CTF',
      desc: 'Infiltrate the enemy base, steal their flag, and return it home.',
      scoreLabel: 'CAPTURES',
      targetScore: 3
    },
    {
      id: 'conquest',
      name: 'CONQUEST',
      shortName: 'CONQUEST',
      desc: 'Capture and hold strategic sectors to bleed enemy tickets.',
      scoreLabel: 'TICKETS',
      targetScore: 200
    },
    {
      id: 'base_defense',
      name: 'BASE DEFENSE',
      shortName: 'DEFENSE',
      desc: 'Hold the fortified stronghold against escalating assault waves.',
      scoreLabel: 'WAVES',
      targetScore: 5
    }
  ];

  KC.DEFAULT_MP_MODE = 'conquest';
  KC.getMpMode = function (id) {
    return KC.MP_MODES.find((m) => m.id === id)
      || KC.MP_MODES.find((m) => m.id === KC.DEFAULT_MP_MODE)
      || KC.MP_MODES[0];
  };

  KC.MP_MAPS = [
    {
      id: 'gtb',
      name: 'GTB — URBAN GRID',
      tag: 'CITY · 81 BLOCKS',
      blurb: 'Downtown streets, contracts, interiors & vehicles',
      worldMode: 'gtb',
      vehicles: true,
      tickets: 150,
      limit: 260,
      mmExtent: 262
    },
    ...KC.BF_MAPS.map((m) => ({ ...m, worldMode: 'bf' }))
  ];

  KC.DEFAULT_MP_MAP = 'heartland';
  KC.getMpMap = function (id) {
    return KC.MP_MAPS.find((m) => m.id === id)
      || KC.MP_MAPS.find((m) => m.id === KC.DEFAULT_MP_MAP)
      || KC.MP_MAPS[0];
  };
})();
