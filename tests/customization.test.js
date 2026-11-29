'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const THREE = require('../vendor/three.min.js');

const multiplayerSource = fs.readFileSync(path.join(__dirname, '../js/multiplayer.js'), 'utf8');
const gameSource = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');

function characterContext(saved) {
  const store = new Map(saved ? [['polygone_char', JSON.stringify(saved)]] : []);
  const KC = {
    makeGlowTexture: () => new THREE.Texture(),
    makeCamoTexture: () => new THREE.Texture(),
    clamp: (v, min, max) => Math.max(min, Math.min(max, v)),
    lerp: (a, b, t) => a + (b - a) * t
  };
  const window = { KC };
  const ctx = {
    window, THREE, console,
    localStorage: { getItem: key => store.get(key) || null, setItem: (key, value) => store.set(key, value) }
  };
  vm.createContext(ctx);
  vm.runInContext(multiplayerSource.slice(0, multiplayerSource.indexOf('  /* Render a 2D low-poly preview')) + '\n})();', ctx);
  return { KC, window, store };
}

test('legacy characters retain their appearance and weapon settings remain per mode and slot', () => {
  const { KC, store } = characterContext({ callsign: 'OLD', skinIdx: 2 });
  assert.equal(KC.charConfig.callsign, 'OLD');
  assert.equal(KC.charConfig.skinIdx, 2);
  KC.charConfig.weaponLoadouts = {
    bf: { 1: { finish: 'tan', attachments: ['scope', 'extmag', 'scope', 'bad'] }, 4: { finish: 'olive', attachments: ['scope'] } },
    gtb: { 1: { finish: 'steel', attachments: [] } }
  };
  KC.saveCharConfig(KC.charConfig);
  const loaded = KC.loadCharConfig();
  assert.equal(JSON.parse(store.get('polygone_char')).callsign, 'OLD');
  assert.equal(KC.getWeaponCustomization(loaded, 'bf', 1).finish, 'tan');
  assert.equal(KC.getWeaponCustomization(loaded, 'bf', 1).attachments.join(','), 'scope,extmag');
  assert.equal(KC.getWeaponCustomization(loaded, 'gtb', 1).finish, 'steel');
  assert.equal(KC.getWeaponCustomization(loaded, 'bf', 4).attachments.length, 0);
  assert.equal(KC.getWeaponCustomization(loaded, 'bf', 2).attachments, null);
  assert.equal(KC.getWeaponCustomization(loaded, 'bf', 99).finish, 'default');
});

test('preview rigs show explicit and default attachments without registering vision and release their resources', () => {
  const { KC, window } = characterContext();
  let registrations = 0;
  window.POLYGONE = { registerVisionCharacter: () => registrations++ };
  const cfg = { ...KC.charConfig, weaponLoadouts: { bf: { 1: { finish: 'tan', attachments: ['scope', 'grip'] } } } };
  const bare = KC.buildCustomPersonMesh(cfg, { military: true, preview: true });
  const defaults = KC.buildCustomPersonMesh(cfg, { military: true, preview: true, defaultAttachments: ['silencer'] });
  assert.equal(registrations, 0);
  assert.equal(defaults.pistolMesh.children.length, bare.pistolMesh.children.length + 1);
  assert.equal(defaults.rifleMesh.children.length, bare.rifleMesh.children.length);
  assert.equal(defaults.rpgMesh.children.length, bare.rpgMesh.children.length);
  let geometryDisposed = 0;
  let flashDisposed = 0;
  defaults.torso.geometry.addEventListener('dispose', () => geometryDisposed++);
  defaults.muzzleFlash3P.material.map.addEventListener('dispose', () => flashDisposed++);
  KC.disposeCharacterRig(defaults);
  KC.disposeCharacterRig(bare);
  assert.equal(geometryDisposed, 1);
  assert.equal(flashDisposed, 1);
});

test('extended magazines do not grant ammunition on equip and removal clamps only the selected weapon', () => {
  const { KC } = characterContext();
  const ctx = {
    KC, G: { gameMode: 'bf', sound: { reload() {} } },
    WEAPONS: [{ mag: 12 }, { mag: 24 }],
    BF_WEAPONS: [{ mag: 8 }, { mag: 30, reload: 1 }],
    state: { weapon: 1, ammo: [8, 24], fireTimer: 0, meleeTimer: 0 },
    player: { attachments: [] }, activeVehicle: null, pointer: {}, gamepadState: {},
    isControlDown: () => false,
    applyWeaponViewCustomization() {}, rebuildPlayerRig() {}, updateHUD() {}
  };
  vm.createContext(ctx);
  vm.runInContext(
    gameSource.slice(gameSource.indexOf('function getWeaponSpec('), gameSource.indexOf('const ZOOM_LEVELS =')) +
    gameSource.slice(gameSource.indexOf('function saveWeaponCustomization('), gameSource.indexOf('/* ============================================================\n   1st-Person Vehicle Dashboard')) +
    gameSource.slice(gameSource.indexOf('function startReload()'), gameSource.indexOf('function switchWeapon(')) +
    gameSource.slice(gameSource.indexOf('function updateWeaponState('), gameSource.indexOf('function showHitmarker(')),
    ctx
  );
  ctx.saveWeaponCustomization(1, { finish: 'tan', attachments: ['extmag'] });
  assert.equal(ctx.getMagazineCapacity(1), 45);
  assert.equal(ctx.state.ammo[1], 24);
  ctx.startReload();
  ctx.updateWeaponState(2);
  assert.equal(ctx.state.ammo[1], 45);
  ctx.saveWeaponCustomization(1, { finish: 'default', attachments: null });
  assert.equal(ctx.state.ammo[1], 30);
  assert.equal(ctx.state.ammo[0], 8);
});

test('peers rebuild their appearance when tags, finishes or default attachments change', () => {
  const { KC } = characterContext();
  const builds = [];
  let disposals = 0;
  KC.buildCustomPersonMesh = (cfg, opts) => {
    builds.push({ cfg, opts });
    return { group: { position: { set() {} } } };
  };
  KC.disposeCharacterRig = () => disposals++;
  const ctx = { KC, window: {}, performance: { now: () => 1 } };
  vm.createContext(ctx);
  vm.runInContext(
    multiplayerSource.slice(multiplayerSource.indexOf('  class MultiplayerManager {'), multiplayerSource.indexOf('  KC.multiplayer = new MultiplayerManager();')) +
    '\nthis.Manager = MultiplayerManager;', ctx
  );
  const mp = Object.create(ctx.Manager.prototype);
  Object.assign(mp, {
    clientId: 'host', roomCode: 'ROOM', sessionHost: false, session: null, peers: new Map(),
    scene: { add() {}, remove() {} }, _notify() {}, updateSessionUI() {}
  });
  mp._onMessage({ type: 'join', id: 'guest', room: 'ROOM', char: { callsign: 'ONE' } });
  mp._onMessage({ type: 'state', id: 'guest', room: 'ROOM', char: { callsign: 'TWO', weaponLoadouts: { bf: { 1: { finish: 'tan' } } } }, gameMode: 'bf', defaultAttachments: ['grip', 'unknown'] });
  assert.equal(builds.length, 2);
  assert.equal(disposals, 1);
  assert.equal(builds[1].cfg.callsign, 'TWO');
  assert.equal(builds[1].opts.defaultAttachments.join(','), 'grip');
  assert.equal(builds[1].opts.military, true);
});

test('suppressed shots preserve the appropriate reload sound selection', () => {
  const source = fs.readFileSync(path.join(__dirname, '../js/audio.js'), 'utf8');
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  const sound = new ctx.window.SoundEngine();
  sound.ctx = {};
  sound._noise = sound._tone = sound._shellCasing = () => {};
  sound.shoot('rifle', true);
  assert.equal(sound._lastReloadSample, 'reloadRifle');
  sound.shoot('pistol', true);
  assert.equal(sound._lastReloadSample, 'reloadPistol');
  sound.shoot('shotgun', true);
  assert.equal(sound._lastReloadSample, null);
});
