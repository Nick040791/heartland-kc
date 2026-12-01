'use strict';

/* Builds both arena theatres headlessly and checks the contract the game
   relies on: zones with owners, base spawn points, colliders, tactical map
   data, and a vehicle policy per theatre. */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const THREE = require('../vendor/three.min.js');

const worldSource = fs.readFileSync(path.join(__dirname, '../js/world.js'), 'utf8');
const mapsSource = fs.readFileSync(path.join(__dirname, '../js/maps.js'), 'utf8');

function loadMaps() {
  const ctx = {
    THREE,
    KC: {
      WORLD_LIMIT: 260,
      /* Texture factories need a canvas; the arena builders only need a handle */
      makeGlowTexture: () => new THREE.Texture(),
      makeLightPoolTexture: () => new THREE.Texture(),
      makeSignTexture: () => new THREE.Texture(),
      makeTerrainRayMeshes: null
    }
  };
  vm.createContext(ctx);
  const start = worldSource.indexOf('KC.makeTerrainRayMeshes =');
  const end = worldSource.indexOf('/* ============================================================', start);
  vm.runInContext(worldSource.slice(start, end), ctx);
  vm.runInContext(mapsSource, ctx);
  return ctx.KC;
}

const KC = loadMaps();

function fakeScene() {
  return {
    children: [],
    add(...objects) { this.children.push(...objects); }
  };
}

test('the registry exposes seven selectable theatres with unique ids and ascending scale', () => {
  assert.equal(KC.BF_MAPS.length, 7);
  const ids = KC.BF_MAPS.map((m) => m.id);
  assert.deepEqual(ids.join(','), Array.from(new Set(ids)).join(','));
  for (const map of KC.BF_MAPS) {
    assert.ok(map.name && map.tag && map.blurb, map.id + ' needs lobby copy');
    assert.ok(map.limit > 0 && map.mmExtent > 0 && map.tickets > 0, map.id + ' needs bounds/tickets');
    assert.equal(typeof map.build, 'function');
    assert.equal(KC.getBfMap(map.id).id, map.id);
  }
  assert.equal(KC.getBfMap('no-such-map').id, KC.DEFAULT_BF_MAP);
  const sizes = KC.BF_MAPS.map((m) => m.mmExtent);
  for (let i = 1; i < sizes.length; i++) {
    assert.ok(sizes[i - 1] < sizes[i], `expected ascending sizes at index ${i}: ${sizes.join(' < ')}`);
  }
});

for (const id of ['north_sea', 'quarry', 'crossroads', 'kharkiv', 'guam', 'yellow_sea']) {
  test(id + ' builds a playable theatre', () => {
    const map = KC.getBfMap(id);
    const scene = fakeScene();
    const city = map.build(scene);

    assert.equal(city.gameMode, 'bf');
    assert.equal(city.mapId, id);
    assert.ok(scene.children.length > 50, 'theatre should add geometry, got ' + scene.children.length);
    assert.ok(city.colliders.length > 20, 'needs cover/walls');
    assert.ok(city.rayMeshes.length > 0, 'shots must be able to hit the ground');

    /* Sectors: contested flags plus one owned base per side */
    assert.equal(city.zones.length, 5);
    assert.equal(city.zones.filter((z) => z.owner === 'player').length, 1);
    assert.equal(city.zones.filter((z) => z.owner === 'enemy').length, 1);
    assert.equal(city.zones.filter((z) => z.owner === 'neutral').length, 3);
    for (const z of city.zones) {
      assert.ok(z.flag && z.mesh, z.code + ' flag must exist for capture tinting');
      assert.ok(z.radius > 0);
      assert.ok(Math.abs(z.x) < city.mapData.bounds && Math.abs(z.z) < city.mapData.bounds, z.code + ' is off the tactical map');
    }

    /* Deployment: three clear spawn points per side, inside the arena */
    for (const side of ['player', 'enemy']) {
      assert.equal(city.spawnPoints[side].length, 3);
      for (const p of city.spawnPoints[side]) {
        assert.ok(Math.abs(p.x) <= city.mapData.bounds && Math.abs(p.z) <= city.mapData.bounds);
        assert.ok(!city.colliders.some((c) => p.x > c.minX - 0.8 && p.x < c.maxX + 0.8 && p.z > c.minZ - 0.8 && p.z < c.maxZ + 0.8),
          side + ' spawn ' + p.x + ',' + p.z + ' is inside a collider');
      }
    }

    /* Tactical map data used by the minimap + deploy screen */
    assert.equal(city.mapData.mode, 'bf');
    assert.ok(city.mapData.structures.length > 0);
    assert.ok(city.mapData.roads.length > 0);
    assert.ok(city.mapData.districts.length === city.zones.length);
    assert.ok(city.ewRelayPos && Number.isFinite(city.ewRelayPos.x), id + ' needs an EW relay mast');

    /* Attachment caches are reachable pickups */
    assert.ok(city.attachmentPickups.length >= 4);
  });
}

test('close quarters theatres (north_sea & quarry) have no vehicles at all', () => {
  for (const id of ['north_sea', 'quarry']) {
    const map = KC.getBfMap(id);
    const city = map.build(fakeScene());
    assert.equal(city.noVehicles, true);
    assert.equal(map.vehicles, false);
    assert.equal(city.parkedSpots.length, 0);
    assert.equal(city.vehicleSpots.length, 0);
  }
});

test('mid range and winter armor theatres field clear ground vehicles with no air/boats', () => {
  for (const id of ['crossroads', 'kharkiv']) {
    const map = KC.getBfMap(id);
    const city = map.build(fakeScene());
    assert.equal(city.noVehicles, false);
    assert.ok(city.parkedSpots.length >= 6, id + ' needs drivable armour');
    assert.equal(city.vehicleSpots.length, 0, id + ' has no helis/planes/boats');
    for (const spot of city.parkedSpots) {
      assert.ok(!city.colliders.some((c) => spot.x > c.minX - 1 && spot.x < c.maxX + 1 && spot.z > c.minZ - 1 && spot.z < c.maxZ + 1),
        id + ' parked vehicle ' + spot.x + ',' + spot.z + ' overlaps a collider');
    }
  }
});

test('guam airfield provides runway, armor, helicopters and jets clear of colliders', () => {
  const guam = KC.getBfMap('guam');
  const city = guam.build(fakeScene());
  assert.ok(city.mapData.runway && city.mapData.runway.w >= 28 && city.mapData.runway.d >= 300);
  assert.ok(city.parkedSpots.length >= 6);
  const types = new Set(city.vehicleSpots.map(v => v.type));
  assert.equal(types.has('heli'), true);
  assert.equal(types.has('plane'), true);
  for (const spot of [...city.parkedSpots, ...city.vehicleSpots]) {
    assert.ok(!city.colliders.some((c) => spot.x > c.minX - 1.5 && spot.x < c.maxX + 1.5 && spot.z > c.minZ - 1.5 && spot.z < c.maxZ + 1.5),
      'guam vehicle ' + spot.x + ',' + spot.z + ' overlaps a collider');
  }
});

test('yellow sea cyber citadel splits coastal water, patrol boats, helicopters and land armor cleanly', () => {
  const ys = KC.getBfMap('yellow_sea');
  const city = ys.build(fakeScene());
  const shore = city.mapData.riverMaxX;
  assert.ok(Number.isFinite(shore) && shore < -100 && shore > -220);
  assert.ok(city.parkedSpots.length >= 6);
  for (const spot of city.parkedSpots) {
    assert.ok(spot.x > shore + 12, 'land vehicle should stay on dry shore: ' + spot.x);
    assert.ok(!city.colliders.some((c) => spot.x > c.minX - 1.5 && spot.x < c.maxX + 1.5 && spot.z > c.minZ - 1.5 && spot.z < c.maxZ + 1.5),
      'yellow_sea parked vehicle ' + spot.x + ',' + spot.z + ' overlaps a collider');
  }
  const boats = city.vehicleSpots.filter(v => v.type === 'boat');
  const helis = city.vehicleSpots.filter(v => v.type === 'heli');
  assert.ok(boats.length >= 2 && helis.length >= 2);
  for (const b of boats) {
    assert.ok(b.x < shore - 8, 'boat must spawn in open water west of seawall');
    assert.ok(!city.colliders.some((c) => b.x > c.minX - 2 && b.x < c.maxX + 2 && b.z > c.minZ - 2 && b.z < c.maxZ + 2),
      'yellow_sea boat ' + b.x + ',' + b.z + ' overlaps a collider');
  }
});

test('all vehicle spots on crossroads, kharkiv, guam, and yellow_sea pass engine spawn clearance checks', () => {
  const gameSource = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');
  const spawnStart = gameSource.indexOf('function vehicleSpawnFootprint(');
  const spawnEnd = gameSource.indexOf('/* ===', spawnStart);
  const spawnCode = gameSource.slice(spawnStart, gameSource.indexOf('function spawnCars()', spawnStart));

  for (const id of ['crossroads', 'kharkiv', 'guam', 'yellow_sea']) {
    const map = KC.getBfMap(id);
    const city = map.build(fakeScene());
    const ctx = {
      KC: { WORLD_LIMIT: map.limit },
      city,
      groundHeightAt: () => 0,
      cars: [],
      helis: [],
      planes: [],
      boats: []
    };
    vm.createContext(ctx);
    vm.runInContext(spawnCode, ctx);
    for (const spot of [...city.parkedSpots, ...city.vehicleSpots]) {
      const safe = ctx.findVehicleSpawn(spot);
      assert.ok(safe, `${id} vehicle spot (${spot.x}, ${spot.z}, ${spot.type || spot.style}) found no clear spawn`);
      if (id !== 'crossroads') {
        assert.equal(ctx.vehicleSpawnCanMove(spot), true, `${id} exact spot (${spot.x}, ${spot.z}, ${spot.type || spot.style}) failed direct clearance`);
      }
    }
  }
});

test('rebuilding a theatre leaves no shared state behind', () => {
  const a = KC.getBfMap('quarry').build(fakeScene());
  const b = KC.getBfMap('crossroads').build(fakeScene());
  assert.notEqual(a, b);
  assert.notEqual(a.zones[0], b.zones[0]);
  assert.equal(a.zones.length, b.zones.length);
  /* Each build gets its own collider grid + zone list */
  assert.notEqual(a.spatialGrid, b.spatialGrid);
  assert.equal(a.colliders.length === b.colliders.length, false, 'theatres should differ in size');
});
