'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');
const helpers = source.slice(source.indexOf('function refreshGunnerTarget('), source.indexOf('function dismountAllyFromVehicle('));

function setup() {
  const npc = { alive: true, group: { position: { x: 10, y: 0, z: 0 } } };
  const vehicle = { team: 'blue', type: 'car' };
  const gunner = {};
  const ctx = {
    PLAYER_TEAM: 'blue',
    G: { gameMode: 'bf', mode: 'playing' },
    player: { pos: { x: 0, y: 0, z: 0 } },
    playerHitHeight: head => head ? 1.65 : 1.15,
    activeVehicle: null,
    allies: [], thugs: [npc], cops: [],
    state: { wanted: 0 },
    KC: { multiplayer: { peers: new Map() } },
    dist2: (x1, z1, x2, z2) => Math.hypot(x1 - x2, z1 - z2),
    calls: 0,
    findGunnerTarget() {
      ctx.calls++;
      return npc.alive ? { kind: 'npc', ref: npc, x: npc.group.position.x, y: 0, z: 0, aimY: 1.18, hasLOS: true } : null;
    }
  };
  vm.createContext(ctx);
  vm.runInContext(helpers, ctx);
  return { ctx, npc, vehicle, gunner, gp: { x: 0, z: 0 } };
}

test('gunner reuses acquisition while tracking a moving target, then refreshes', () => {
  const { ctx, npc, vehicle, gunner, gp } = setup();
  const first = ctx.getGunnerTarget(vehicle, gunner, gp, 2, [], 0.016);
  assert.equal(ctx.calls, 1);
  npc.group.position.x = 14;
  npc.group.position.y = 2;
  const tracked = ctx.getGunnerTarget(vehicle, gunner, gp, 2, [], 0.016);
  assert.equal(ctx.calls, 1);
  assert.equal(tracked, first);
  assert.equal(tracked.x, 14);
  assert.ok(Math.abs(tracked.aimY - 3.18) < 1e-9);
  ctx.getGunnerTarget(vehicle, gunner, gp, 2, [], 0.25);
  assert.equal(ctx.calls, 2);
});

test('dead targets and vehicle changes force immediate reacquisition', () => {
  const { ctx, npc, vehicle, gunner, gp } = setup();
  ctx.getGunnerTarget(vehicle, gunner, gp, 2, [], 0.016);
  npc.alive = false;
  assert.equal(ctx.getGunnerTarget(vehicle, gunner, gp, 2, [], 0.016), null);
  assert.equal(ctx.calls, 2);
  ctx.getGunnerTarget({ team: 'blue', type: 'car' }, gunner, gp, 2, [], 0.016);
  assert.equal(ctx.calls, 3);
});

test('gunner periodically searches again after finding no target', () => {
  const { ctx, npc, vehicle, gunner, gp } = setup();
  npc.alive = false;
  assert.equal(ctx.getGunnerTarget(vehicle, gunner, gp, 2, [], 0.016), null);
  npc.alive = true;
  assert.equal(ctx.getGunnerTarget(vehicle, gunner, gp, 2, [], 0.016), null);
  assert.equal(ctx.getGunnerTarget(vehicle, gunner, gp, 2, [], 0.25).ref, npc);
  assert.equal(ctx.calls, 2);
});

test('cached peer and vehicle targets are invalidated when no longer hostile', () => {
  const { ctx, vehicle, gp } = setup();
  const peer = { x: 10, y: 0, z: 0, team: 'red' };
  ctx.KC.multiplayer.peers.set('p', peer);
  const target = { kind: 'peer', peerId: 'p', ref: peer, x: 10, y: 0, z: 0, aimY: 1.15 };
  assert.equal(ctx.refreshGunnerTarget(target, vehicle, gp, []), target);
  peer.team = 'blue';
  assert.equal(ctx.refreshGunnerTarget(target, vehicle, gp, []), null);
  const enemyVehicle = { x: 8, z: 0, team: 'red', driver: {} };
  const vehicleTarget = { kind: 'vehicle', ref: enemyVehicle, x: 8, y: 0.03, z: 0, aimY: 1.28 };
  assert.equal(ctx.refreshGunnerTarget(vehicleTarget, vehicle, gp, [enemyVehicle]), vehicleTarget);
  enemyVehicle.wrecked = true;
  assert.equal(ctx.refreshGunnerTarget(vehicleTarget, vehicle, gp, [enemyVehicle]), null);
});

test('cached player target is discarded upon entering a vehicle', () => {
  const { ctx, gp } = setup();
  const vehicle = { team: 'red', type: 'car' };
  const target = { kind: 'player', x: 0, y: 0, z: 0, aimY: 0.95 };
  assert.equal(ctx.refreshGunnerTarget(target, vehicle, gp, []), target);
  ctx.activeVehicle = {};
  assert.equal(ctx.refreshGunnerTarget(target, vehicle, gp, []), null);
});
