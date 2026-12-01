'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const THREE = require('../vendor/three.min.js');

const mapsSource = fs.readFileSync(path.join(__dirname, '../js/maps.js'), 'utf8');
const worldSource = fs.readFileSync(path.join(__dirname, '../js/world.js'), 'utf8');
const gameSource = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');

function loadMaps() {
  const ctx = {
    THREE,
    KC: {
      WORLD_LIMIT: 260,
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

test('multiplayer registries expose 4 modes and 8 maps (GTB + 7 Battlefield theatres)', () => {
  const KC = loadMaps();
  assert.equal(KC.MP_MODES.map((m) => m.id).join(','), 'tdm,ctf,conquest,base_defense');
  assert.equal(KC.MP_MAPS.map((m) => m.id).join(','), 'gtb,north_sea,quarry,crossroads,kharkiv,guam,yellow_sea,heartland');
  assert.equal(KC.getMpMap('gtb').worldMode, 'gtb');
  assert.equal(KC.getMpMap('heartland').worldMode, 'bf');
  assert.equal(KC.getMpMode('invalid').id, KC.DEFAULT_MP_MODE);
});

test('PlayStation controller detection, prompt formatting and raw HID normalization work alongside XInput', () => {
  const defaults = gameSource.slice(gameSource.indexOf('const DEFAULT_CONTROL_BINDINGS ='), gameSource.indexOf('function isValidPadBinding('));
  const formatCode = gameSource.slice(gameSource.indexOf('let controllerLayoutPref ='), gameSource.indexOf('function renderControlSettings('));
  const helpers = gameSource.slice(gameSource.indexOf('const gamepadState ='), gameSource.indexOf('function activeMenuScreen('));
  const poll = gameSource.slice(gameSource.indexOf('function pollGamepad('), gameSource.indexOf('/* ============================================================\n   Player Movement', gameSource.indexOf('function pollGamepad(')));

  const calls = [];
  const rawPsPad = {
    id: 'Sony Interactive Entertainment DualSense Wireless Controller (054c-0ce6)',
    index: 0,
    connected: true,
    mapping: '',
    axes: [0, -1, 0.5, 0.4, -0.5, -1, -1, 0],
    buttons: Array.from({ length: 18 }, () => ({ value: 0, pressed: false }))
  };
  rawPsPad.buttons[0] = { value: 1, pressed: true };  // Cross
  rawPsPad.buttons[17] = { value: 1, pressed: true }; // Touchpad click

  const ctx = {
    structuredClone,
    navigator: { getGamepads: () => [rawPsPad] },
    state: { gamepadConnected: false, gamepadProfile: 'xinput' },
    G: { mode: 'playing', gameMode: 'bf' },
    KC: { multiplayer: { setPushToTalk: () => {} } },
    player: { aiming: false, yaw: 0, pitch: 0, carLookYaw: 0, carLookPitch: 0 },
    pointer: { sensitivity: 1 },
    activeVehicle: null,
    nearestCar: null,
    localStorage: { getItem: () => null, setItem() {} },
    clamp: (v, min, max) => Math.max(min, Math.min(max, v)),
    isControlDown: () => false,
    activeMenuScreen: () => null,
    updateGamepadMenu: () => false,
    hasNativeWeapons: () => false,
    showSpawnSelect: () => calls.push(['touchpadMap']),
    spawnAtBase: () => {},
    toggleMute: () => calls.push(['mute']),
    cycleZoom: (dir) => calls.push(['zoom', dir]),
    cycleOptic() {}, toggleFlashlight() {}, toggleCameraMode() {}, pauseGame() {},
    startReload() {}, reloadVehicleWeapon() {}, switchPlayerSeat() {}, switchVehicleWeapon() {},
    handleVehicleKey() {}, interact() {}, throwGrenade() {}, tryMelee() {},
    toggleWeaponReady() {}, switchWeapon() {},
    notify: () => {},
    updateHUD: () => {},
    syncControllerPromptUI: () => calls.push(['syncPrompts']),
    $: () => null
  };
  vm.createContext(ctx);
  vm.runInContext(
    defaults + '\nconst controlBindings = structuredClone(DEFAULT_CONTROL_BINDINGS);\n' +
    formatCode.replace(/function syncControllerPromptUI\([\s\S]*?\n\}\n/, '') +
    helpers + poll,
    ctx
  );

  assert.equal(ctx.detectGamepadProfile(rawPsPad), 'playstation');
  assert.equal(ctx.detectGamepadProfile({ id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)' }), 'xinput');

  assert.equal(ctx.formatControlPad({ kind: 'button', index: 0 }, 'playstation'), '✕');
  assert.equal(ctx.formatControlPad({ kind: 'button', index: 1 }, 'playstation'), '○');
  assert.equal(ctx.formatControlPad({ kind: 'button', index: 5, modifier: 8 }, 'playstation'), 'SHARE + R1');
  assert.equal(ctx.formatControlPad({ kind: 'button', index: 0 }, 'xinput'), 'A');

  ctx.pollGamepad(0.016);
  assert.equal(ctx.state.gamepadProfile, 'playstation');
  assert.equal(vm.runInContext('gamepadState.moveY', ctx), 1);
  assert.equal(calls.filter(([k]) => k === 'touchpadMap').length, 1);
});

test('campaign save helpers initialize, read, update and clear local save progress', () => {
  const store = new Map();
  const campSlice = gameSource.slice(
    gameSource.indexOf('const CAMPAIGN_SAVE_KEY ='),
    gameSource.indexOf('function syncCampaignScreen(')
  );
  const ctx = {
    console,
    Date,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    },
    readStore: (k, d) => (store.has(k) ? store.get(k) : d),
    writeStore: (k, v) => store.set(k, String(v))
  };
  vm.createContext(ctx);
  vm.runInContext(campSlice, ctx);

  assert.equal(ctx.loadCampaignSave(), null);
  const saved = ctx.saveCampaignProgress({ act: 1, actLabel: 'ACT I — SCRIPT PENDING' });
  assert.equal(saved.act, 1);
  assert.equal(ctx.loadCampaignSave().actLabel, 'ACT I — SCRIPT PENDING');
  ctx.clearCampaignSave();
  assert.equal(ctx.loadCampaignSave(), null);
});

test('controller menu navigation resets repeat cooldown upon directional release', () => {
  const menuCode = gameSource.slice(gameSource.indexOf('function updateGamepadMenu('), gameSource.indexOf('function pollGamepad('));
  let focusCalls = 0;
  let held = true;
  const screen = { id: 'mode-screen' };
  const ctx = {
    KC: {}, pendingControlCapture: null, menuFocusScreen: screen, menuNavigationRepeat: 0,
    gamepadState: { moveX: 0, moveY: 0 },
    gamepadActionPressed: (action) => held && action === 'uiDown',
    gamepadActionJustPressed: () => false,
    moveMenuFocus: () => { focusCalls++; },
    adjustMenuControl: () => false
  };
  vm.createContext(ctx);
  vm.runInContext(menuCode, ctx);

  ctx.updateGamepadMenu(0.016, {}, screen); // triggers move 1, repeat = 0.22
  held = false;
  ctx.updateGamepadMenu(0.016, {}, screen); // release resets repeat = 0 immediately
  held = true;
  ctx.updateGamepadMenu(0.016, {}, screen); // next quick press triggers immediately
  assert.equal(focusCalls, 2);
});
