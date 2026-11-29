'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');
const code = source.slice(source.indexOf('function vehicleSpawnFootprint('), source.indexOf('function spawnCars()'));

function setup(colliders = [], cars = []) {
  const ctx = {
    KC: { WORLD_LIMIT: 260 },
    city: { getNearbyColliders: () => colliders },
    groundHeightAt: () => 0,
    cars, helis: [], planes: [], boats: []
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return ctx;
}

test('vehicle placement checks the entire rotated tank footprint', () => {
  const obstacle = { minX: 2, maxX: 3, minZ: -0.5, maxZ: 0.5, active: true, h: 3 };
  const ctx = setup([obstacle]);
  const spot = { x: 0, z: 0, heading: Math.PI / 2, style: 'tank' };
  assert.equal(ctx.vehicleSpawnIsClear(spot), false);
  const safe = ctx.findVehicleSpawn(spot);
  assert.ok(safe);
  assert.equal(ctx.vehicleSpawnIsClear(safe), true);
  assert.ok(Math.hypot(safe.x, safe.z) <= 24);
});

test('vehicle placement checks other vehicles and fails explicitly when no space exists', () => {
  const other = { x: 3.5, z: 0, heading: Math.PI / 2, style: 'tank' };
  const ctx = setup([], [other]);
  assert.equal(ctx.vehicleSpawnIsClear({ x: 0, z: 0, heading: 0, style: 'humvee' }), false);
  const blocked = setup([{ minX: -50, maxX: 50, minZ: -50, maxZ: 50, active: true, h: 20 }]);
  assert.equal(blocked.findVehicleSpawn({ x: 0, z: 0, heading: 0, style: 'tank' }), null);
});

test('a ground vehicle cannot spawn trapped between obstacles ahead and behind', () => {
  const wall = (z) => ({ minX: -4, maxX: 4, minZ: z - 0.3, maxZ: z + 0.3, active: true, h: 3 });
  const ctx = setup([wall(-4), wall(4)]);
  const spot = { x: 0, z: 0, heading: 0, style: 'humvee' };
  assert.equal(ctx.vehicleSpawnIsClear(spot), true);
  assert.equal(ctx.vehicleSpawnCanMove(spot), false);
  const safe = ctx.findVehicleSpawn(spot);
  assert.ok(safe);
  assert.equal(ctx.vehicleSpawnCanMove(safe), true);
});

test('boat fallback stays in the river with its rotated hull', () => {
  const ctx = setup();
  ctx.city.mapData = { riverMaxX: -145 };
  assert.equal(ctx.vehicleSpawnIsClear({ type: 'boat', x: -148, z: 0, heading: Math.PI / 2 }), false);
  assert.equal(ctx.vehicleSpawnIsClear({ type: 'boat', x: -153, z: 0, heading: Math.PI / 2 }), true);
});
