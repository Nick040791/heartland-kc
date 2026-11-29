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
    if (hill > 0) {
      /* Soft rolling ground, flat around the playable centre so cover still reads */
      const d = Math.hypot(x, z) / (def.bounds * 1.15);
      const mask = Math.min(1, Math.max(0, d - 0.45) / 0.9);
      y = (Math.sin(x * 0.021) * 0.5 + Math.cos(z * 0.017) * 0.5 + Math.sin((x + z) * 0.009) * 0.8) * hill * mask;
    }
    /* Rim rises slightly so the arena reads as a bowl with a horizon */
    y += Math.max(0, edge - 0.86) * 9;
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
  if (def.perimeterGates && def.perimeterGates.length) {
    for (const gate of def.perimeterGates) {
      const gapAt = gate.gapAt || 0;
      if (gate.axis === 'z') {
        addBox(b + gapAt, wallH, 1.2, mat.concrete, (-b + gapAt) / 2, wallH / 2, gate.coord, 0, { collide: true, tag: 'wall' });
        addBox(b - gapAt, wallH, 1.2, mat.concrete, (gapAt + b) / 2, wallH / 2, gate.coord, 0, { collide: true, tag: 'wall' });
      } else {
        addBox(1.2, wallH, b + gapAt, mat.concrete, gate.coord, wallH / 2, (-b + gapAt) / 2, 0, { collide: true, tag: 'wall' });
        addBox(1.2, wallH, b - gapAt, mat.concrete, gate.coord, wallH / 2, (gapAt + b) / 2, 0, { collide: true, tag: 'wall' });
      }
    }
  } else {
    addBox(b * 2, wallH, 1.2, mat.concrete, 0, wallH / 2, -b, 0, { collide: true, tag: 'wall' });
    addBox(b * 2, wallH, 1.2, mat.concrete, 0, wallH / 2, b, 0, { collide: true, tag: 'wall' });
    addBox(1.2, wallH, b * 2, mat.concrete, -b, wallH / 2, 0, 0, { collide: true, tag: 'wall' });
    addBox(1.2, wallH, b * 2, mat.concrete, b, wallH / 2, 0, 0, { collide: true, tag: 'wall' });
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
  const attColors = { scope: 0x4a90d9, grip: 0x57e6c2, silencer: 0x9aa4b2, extmag: 0xffb13b };
  for (const a of (def.attachments || [])) {
    const col = attColors[a.type];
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
    bounds: def.mmExtent || def.bounds,
    /* No river on the arena maps: park the shoreline off-canvas */
    riverMaxX: -1e6,
    beachMaxX: -1e6,
    lines: [],
    roads: (def.roads || []).map((r) => ({ x1: r.x1, z1: r.z1, x2: r.x2, z2: r.z2, w: r.w || 12 })),
    runway: null,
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

  KC.ARENA_MAP_DEFS = { quarry, crossroads };

  KC.BF_MAPS = [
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
