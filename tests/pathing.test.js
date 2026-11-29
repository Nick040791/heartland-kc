'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');
const code = source.slice(source.indexOf('function steerDirectionWhiskers('), source.indexOf('function updateHostile('));

test('NPC steering detects obstacles between endpoints and remembers its detour side', () => {
  const ctx = {
    groundHeightAt: () => 0,
    collidesCircle: (x, z) => x > 0.5 && x < 0.9 && Math.abs(z) < 0.3
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const actor = {};
  const dir = ctx.steerDirectionWhiskers(0, 0, 1, 0, 1.65, actor);
  assert.ok(Math.abs(dir.z) > 0.3);
  assert.equal(Math.sign(dir.z), actor.pathSide);
  const next = ctx.steerDirectionWhiskers(0, 0, 1, 0, 1.65, actor);
  assert.equal(Math.sign(next.z), actor.pathSide);
});

test('NPC stops rather than walking through a completely blocked path', () => {
  const ctx = { groundHeightAt: () => 0, collidesCircle: () => true };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const dir = ctx.steerDirectionWhiskers(0, 0, 1, 0, 1.65, {});
  assert.equal(dir.x, 0);
  assert.equal(dir.z, 0);
});

test('NPC follows a long wall around its corner and reaches the target', () => {
  const wall = (x, z, r) => x + r > 3 && x - r < 4 && z + r > -12 && z - r < 12;
  const ctx = { groundHeightAt: () => 0, collidesCircle: wall };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const actor = {};
  let x = 0, z = 0;
  for (let step = 0; step < 600 && Math.hypot(8 - x, z) > 0.7; step++) {
    const distance = Math.hypot(8 - x, z);
    const dir = ctx.steerDirectionWhiskers(x, z, (8 - x) / distance, -z / distance, 1.65, actor);
    const nextX = x + dir.x * 0.1, nextZ = z + dir.z * 0.1;
    assert.equal(wall(nextX, nextZ, 0.38), false, 'movement intersects the wall');
    x = nextX;
    z = nextZ;
  }
  assert.ok(Math.hypot(8 - x, z) <= 0.7, `NPC got stuck at ${x}, ${z}`);
});

test('a detouring NPC approaches a nearby target instead of avoiding a wall beyond it', () => {
  const ctx = { groundHeightAt: () => 0, collidesCircle: (x) => x > 1.5 };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const actor = { pathDetour: true, pathSide: 1 };
  const dir = ctx.steerDirectionWhiskers(0, 0, 1, 0, 1.65, actor, 1);
  assert.equal(dir.x, 1);
  assert.equal(dir.z, 0);
  assert.equal(actor.pathDetour, false);
});
