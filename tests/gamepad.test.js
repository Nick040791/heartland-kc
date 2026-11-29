'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');
const defaults = source.slice(source.indexOf('const DEFAULT_CONTROL_BINDINGS ='), source.indexOf('function isValidPadBinding('));
const helpers = source.slice(source.indexOf('const gamepadState ='), source.indexOf('function activeMenuScreen('));
const poll = source.slice(source.indexOf('function pollGamepad('), source.indexOf('/* ============================================================\n   Player Movement', source.indexOf('function pollGamepad(')));

function setup() {
  const gp = { id: 'test pad', connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, () => ({ value: 0, pressed: false })) };
  const calls = [];
  const ctx = {
    structuredClone,
    navigator: { getGamepads: () => [gp] },
    state: { gamepadConnected: true },
    G: { mode: 'playing', gameMode: 'bf' },
    KC: { multiplayer: { setPushToTalk: value => calls.push(['ptt', value]) } },
    player: { aiming: false, yaw: 0, pitch: 0, carLookYaw: 0, carLookPitch: 0 },
    pointer: { sensitivity: 1 },
    activeVehicle: null,
    nearestCar: null,
    clamp: (v, min, max) => Math.max(min, Math.min(max, v)),
    isControlDown: () => false,
    activeMenuScreen: () => null,
    updateGamepadMenu: () => false,
    hasNativeWeapons: () => true,
    notify() {}, updateHUD() {},
    switchPlayerSeat: () => calls.push(['seat']),
    switchVehicleWeapon: () => calls.push(['vehicleWeapon']),
    handleVehicleKey: () => calls.push(['enterVehicle']),
    interact: () => calls.push(['interact']),
    canDriverUseVehicleWeapons: () => true,
    reloadVehicleWeapon: () => calls.push(['vehicleReload']),
    startReload: () => calls.push(['reload']),
    throwGrenade: () => calls.push(['grenade']),
    tryMelee() {},
    cycleOptic: () => calls.push(['optic']),
    switchWeapon: () => calls.push(['weapon'])
  };
  vm.createContext(ctx);
  vm.runInContext(defaults + '\nconst controlBindings = structuredClone(DEFAULT_CONTROL_BINDINGS);\n' + helpers + poll, ctx);
  return { ctx, gp, calls };
}

test('all default actions have a controller binding', () => {
  const ctx = { structuredClone };
  vm.createContext(ctx);
  vm.runInContext(defaults + '\nthis.bindings = DEFAULT_CONTROL_BINDINGS;', ctx);
  assert.deepEqual(Object.entries(ctx.bindings).filter(([, value]) => !value.pad).map(([name]) => name), []);
});

test('legacy defaults migrate while customized controller bindings are preserved', () => {
  const saved = {
    horn: { pad: { kind: 'button', index: 10 } },
    interact: { pad: { kind: 'button', index: 3 } },
    opticCycle: { pad: null },
    melee: { pad: { kind: 'button', index: 2 } }
  };
  const ctx = { localStorage: { getItem: () => JSON.stringify(saved) }, console };
  vm.createContext(ctx);
  const bindingCode = source.slice(source.indexOf('const DEFAULT_CONTROL_BINDINGS ='), source.indexOf('function saveControlBindings('));
  vm.runInContext(bindingCode + '\nthis.loaded = controlBindings;', ctx);
  assert.equal(ctx.loaded.horn.pad.index, 11);
  assert.equal(ctx.loaded.interact.pad.modifier, 8);
  assert.equal(ctx.loaded.opticCycle.pad.modifier, 8);
  assert.equal(ctx.loaded.melee.pad.index, 2);
});

test('optic chord suppresses camera look and activates once per press', () => {
  const { ctx, gp, calls } = setup();
  gp.buttons[8].value = 1;
  gp.axes[3] = -1;
  ctx.pollGamepad(0.016);
  ctx.pollGamepad(0.016);
  assert.equal(calls.filter(([kind]) => kind === 'optic').length, 1);
  assert.equal(ctx.player.pitch, 0);
});

test('ground-vehicle B changes seats, while L3 boost does not sound the horn', () => {
  const { ctx, gp, calls } = setup();
  ctx.activeVehicle = { type: 'car' };
  gp.buttons[1].value = 1;
  gp.buttons[10].value = 1;
  ctx.pollGamepad(0.016);
  assert.equal(calls.filter(([kind]) => kind === 'seat').length, 1);
  assert.equal(calls.filter(([kind]) => kind === 'vehicleWeapon').length, 0);
  assert.equal(vm.runInContext('gamepadState.sprint', ctx), true);
  assert.equal(vm.runInContext('gamepadState.horn', ctx), false);
  gp.buttons[11].value = 1;
  gp.buttons[7].value = 1;
  ctx.pollGamepad(0.016);
  assert.equal(vm.runInContext('gamepadState.horn', ctx), true);
  assert.equal(vm.runInContext('gamepadState.throttle', ctx), 1);
});

test('interaction remains available when a vehicle is nearby', () => {
  const { ctx, gp, calls } = setup();
  ctx.nearestCar = {};
  gp.buttons[8].value = 1;
  gp.axes[2] = -1;
  ctx.pollGamepad(0.016);
  assert.equal(calls.filter(([kind]) => kind === 'interact').length, 1);
  assert.equal(calls.filter(([kind]) => kind === 'enterVehicle').length, 0);
  assert.equal(ctx.player.yaw, 0);
});

test('on-foot movement, fire, reload and grenade use their default inputs', () => {
  const { ctx, gp, calls } = setup();
  gp.axes[1] = -1;
  gp.buttons[7].value = 1;
  gp.buttons[2].value = 1;
  ctx.pollGamepad(0.016);
  assert.equal(vm.runInContext('gamepadState.moveY', ctx), 1);
  assert.equal(vm.runInContext('gamepadState.fire', ctx), true);
  assert.equal(calls.filter(([kind]) => kind === 'reload').length, 1);
  gp.buttons[2].value = gp.buttons[7].value = 0;
  gp.buttons[8].value = 1;
  ctx.pollGamepad(0.016);
  gp.buttons[5].value = 1;
  ctx.pollGamepad(0.016);
  assert.equal(calls.filter(([kind]) => kind === 'grenade').length, 1);
});

test('disconnect clears crouch and push-to-talk', () => {
  const { ctx, gp, calls } = setup();
  gp.buttons[1].value = 1;
  ctx.pollGamepad(0.016);
  gp.connected = false;
  ctx.pollGamepad(0.016);
  assert.equal(vm.runInContext('gamepadState.crouch', ctx), false);
  assert.deepEqual(calls.at(-1), ['ptt', false]);
});
