'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');
const collisionCode = source.slice(source.indexOf('function resolveCircleAgainstCar('), source.indexOf('/* Destructible street furniture hit check'));

function setup(colliders) {
  const ctx = {
    city: { getNearbyColliders: () => colliders },
    cars: [],
    state: { firing: false, muzzleTimer: 0 },
    KC: { WORLD_LIMIT: 500 },
    clamp: (v, min, max) => Math.max(min, Math.min(max, v)),
    player: {
      pos: { x: 0, y: 0, z: 0 },
      radius: 0.42, crouching: true, prone: false, onGround: true,
      slideTimer: 0, vaultTimer: 0, climbing: null, cover: null
    }
  };
  vm.createContext(ctx);
  vm.runInContext(collisionCode, ctx);
  return ctx;
}

function wall(minX, maxX, minZ, maxZ, h, bottom = 0) {
  return { minX, maxX, minZ, maxZ, h, bottom, active: true };
}

test('elevated tower wall blocks the deck but not ground below or the ladder opening', () => {
  const ctx = setup([
    wall(-2.1, 2.1, -2.1, -1.9, 7.35, 6.25),
    wall(-2.1, -0.6, 1.9, 2.1, 7.35, 6.25),
    wall(0.6, 2.1, 1.9, 2.1, 7.35, 6.25)
  ]);
  assert.equal(ctx.resolveCircleWorld(0, -2, 0.42, false, null, 0).z, -2);
  assert.ok(ctx.resolveCircleWorld(0, -1.98, 0.42, false, null, 6.275).z > -1.9);
  assert.equal(ctx.resolveCircleWorld(0, 2, 0.42, false, null, 6.275).z, 2);
  assert.equal(ctx.collidesCircle(0, -2, 0.28, true, null, 0), false);
  assert.equal(ctx.collidesCircle(0, -2, 0.28, true, null, 6.275), true);
  assert.equal(ctx.collidesCircle(0, -2, 0.28, true, null, 8), false);
});

test('crouched player attaches to a nearby vaultable obstacle and can move away or stand', () => {
  const ctx = setup([wall(-3, 3, 0, 0.9, 1.15)]);
  ctx.player.pos.z = -0.7;
  ctx.updatePlayerCover({ x: 0, z: 0 }, 0.1);
  assert.ok(ctx.player.cover);
  assert.ok(ctx.player.pos.z > -0.7 && ctx.player.pos.z <= -0.42);
  ctx.updatePlayerCover({ x: 0, z: -1 }, 0.1);
  assert.equal(ctx.player.cover, null);
  ctx.player.crouching = false;
  ctx.updatePlayerCover({ x: 0, z: 0 }, 0.1);
  assert.equal(ctx.player.cover, null);
});

test('cover ignores inactive, too-high and overhead obstacles and works on elevated decks', () => {
  const low = wall(-3, 3, 0, 0.9, 1.15);
  const overhead = wall(-3, 3, 0, 0.9, 7.35, 6.25);
  const ctx = setup([low, overhead]);
  ctx.player.pos.z = -0.6;
  low.active = false;
  ctx.updatePlayerCover({ x: 0, z: 0 }, 0.1);
  assert.equal(ctx.player.cover, null);
  ctx.player.pos.y = 6.275;
  ctx.updatePlayerCover({ x: 0, z: 0 }, 0.1);
  assert.ok(ctx.player.cover);
  overhead.h = 9;
  ctx.updatePlayerCover({ x: 0, z: 0 }, 0.1);
  assert.equal(ctx.player.cover, null);
});

test('vault selection chooses the lowest eligible obstacle in front', () => {
  const ctx = setup([wall(-1, 1, -0.9, -0.8, 1.4), wall(-1, 1, -0.92, -0.82, 0.9)]);
  const obstacle = ctx.findVaultObstacle(0, -1);
  assert.equal(obstacle.h, 0.9);
  assert.equal(ctx.findVaultObstacle(0, 1), null);
});

test('enemy fire rechecks cover at shot time and still damages an exposed player', () => {
  const ctx = setup([]);
  ctx.player.pos.y = 6.275;
  ctx.THREE = { Vector3: class { constructor(x, y, z) { Object.assign(this, { x, y, z }); } } };
  ctx.G = { mode: 'playing', sound: { shoot() {} } };
  ctx.activeVehicle = null;
  ctx.Math = Object.create(Math);
  ctx.Math.random = () => 0;
  ctx.blocked = true;
  ctx.hasLineOfSight = () => !ctx.blocked;
  ctx.addTracer = ctx.addImpactFlash = ctx.spawnParticles = () => {};
  ctx.damage = 0;
  ctx.applyPlayerDamage = amount => { ctx.damage += amount; };
  const start = source.indexOf('function hostileShoot(');
  const end = source.indexOf('/* ============================================================\n   Player Combat', start);
  vm.runInContext(source.slice(start, end), ctx);
  const actor = { group: { position: { x: 0, y: 6.275, z: 3 } }, crouching: true, accuracy: 1, damage: 10, type: 'thug' };
  ctx.hostileShoot(actor, 3);
  assert.equal(ctx.damage, 0);
  ctx.blocked = false;
  ctx.hostileShoot(actor, 3);
  assert.equal(ctx.damage, 10);
});

test('vehicle collision ejects an overlapping player and ignores vehicles far below', () => {
  const ctx = setup([]);
  const car = { x: 0, z: 0, y: 0, heading: Math.PI / 2, halfW: 1.06, halfL: 2.19 };
  const result = ctx.resolveCircleAgainstCar(0, 0, 0.42, car, 0);
  assert.ok(result);
  assert.equal(ctx.resolveCircleAgainstCar(result.x, result.z, 0.42, car, 0), null);
  assert.equal(ctx.resolveCircleAgainstCar(0, 0, 0.42, car, 6), null);
});

test('crouching beside a vehicle attaches cover and moving away releases it', () => {
  const ctx = setup([]);
  ctx.cars.push({ x: 0, z: 0, y: 0, heading: 0, halfW: 1.06, halfL: 2.19 });
  ctx.player.pos.x = 1.7;
  ctx.updatePlayerCover({ x: 0, z: 0 }, 0.1);
  assert.ok(ctx.player.cover);
  ctx.updatePlayerCover({ x: 1, z: 0 }, 0.1);
  assert.equal(ctx.player.cover, null);
});

test('aiming and firing expose a player who is otherwise tucked behind cover', () => {
  const ctx = setup([]);
  ctx.player.cover = {};
  assert.equal(ctx.playerHitHeight(true), 0.95);
  ctx.player.aiming = true;
  assert.equal(ctx.playerHitHeight(true), 1.62);
  assert.equal(ctx.playerHitHeight(), 1.4);
  ctx.player.aiming = false;
  ctx.state.firing = true;
  assert.equal(ctx.playerHitHeight(true), 1.62);
  ctx.state.firing = false;
  ctx.state.muzzleTimer = 0.1;
  assert.equal(ctx.playerHitHeight(true), 1.62);
});
