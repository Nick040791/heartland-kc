'use strict';

/* Tests Rookie default callsign, 60° default FOV, CoD-style Aim Response Curves
   (Standard / Linear / Dynamic), target-space Aim Slowdown bubbles (Standard /
   Precision / Focusing / Off), Rotational Aim Assist (left-stick trigger, 200m range),
   and smoke occlusion disabling aim assist. */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const THREE = require('../vendor/three.min.js');

const mpSource = fs.readFileSync(path.join(__dirname, '../js/multiplayer.js'), 'utf8');
const gameSource = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');

function loadDefaults() {
  const store = new Map();
  const mpCtx = {
    window: { KC: {} },
    THREE,
    console,
    localStorage: { getItem: () => null, setItem() {} }
  };
  mpCtx.window.KC.clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  mpCtx.window.KC.lerp = (a, b, t) => a + (b - a) * t;
  vm.createContext(mpCtx);
  vm.runInContext(mpSource.slice(0, mpSource.indexOf('  /* Render a 2D low-poly preview')) + '\n})();', mpCtx);

  const fovStart = gameSource.indexOf('const pointer =');
  const fovEnd = gameSource.indexOf('const G = {', fovStart);
  const fovCtx = {
    THREE,
    clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    readStore: (k, fb) => (store.has(k) ? store.get(k) : fb),
    writeStore: (k, v) => store.set(k, v),
    $: () => null
  };
  vm.createContext(fovCtx);
  vm.runInContext(gameSource.slice(fovStart, fovEnd), fovCtx);
  fovCtx.DEFAULT_CAMERA_FOV = vm.runInContext('DEFAULT_CAMERA_FOV', fovCtx);
  return { KC: mpCtx.window.KC, fovCtx };
}

function loadAimAssist() {
  const store = new Map();
  const forward = new THREE.Vector3(0, 0, -1);
  const ctx = {
    THREE,
    Math,
    G: { mode: 'playing', gameMode: 'bf' },
    activeVehicle: null,
    thugs: [],
    cops: [],
    KC: { multiplayer: null },
    PLAYER_TEAM: 'blue',
    player: {
      yaw: 0,
      pitch: 0,
      aimAssistEnabled: true,
      aimAssistPreset: 'standard',
      aimResponseCurve: 'standard',
      stickDeadzone: 0.05
    },
    gamepadState: { moveX: 0, moveY: 0, lookX: 0, lookY: 0 },
    camera: {
      position: new THREE.Vector3(0, 1.64, 0),
      getWorldDirection(out) { return out.copy(forward); }
    },
    hasLineOfSight: () => true,
    writeStore: (k, v) => store.set(k, String(v)),
    $: () => null,
    clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v))
  };
  vm.createContext(ctx);
  const aaStart = gameSource.indexOf('const AIM_ASSIST_PRESETS =');
  const aaEnd = gameSource.indexOf('function updatePlayer(dt)', aaStart);
  assert.ok(aaStart >= 0 && aaEnd > aaStart, 'missing AIM_ASSIST_PRESETS..updatePlayer slice');
  vm.runInContext(gameSource.slice(aaStart, aaEnd), ctx);
  ctx.AIM_ASSIST_PRESETS = vm.runInContext('AIM_ASSIST_PRESETS', ctx);
  ctx.AIM_RESPONSE_CURVES = vm.runInContext('AIM_RESPONSE_CURVES', ctx);
  ctx.activeSmokeClouds = vm.runInContext('activeSmokeClouds', ctx);
  ctx.setForward = (x, y, z) => forward.set(x, y, z).normalize();
  return ctx;
}

test('default player tag is Rookie and default camera FOV is 60 degrees', () => {
  const { KC, fovCtx } = loadDefaults();
  assert.equal(KC.charConfig.callsign, 'Rookie');
  assert.equal(fovCtx.DEFAULT_CAMERA_FOV, 60);
  assert.equal(fovCtx.getCameraFov(), 60);
  assert.equal(fovCtx.getCameraFov(78), 63);
  assert.equal(fovCtx.getCameraFov(80), 65);
});

test('aim response curves distinguish Linear, Standard exponential, and Dynamic reverse S-curve', () => {
  const ctx = loadAimAssist();
  const f = ctx.applyAimResponseCurve;

  assert.equal(f(0.5, 'linear'), 0.5);
  assert.equal(f(-0.5, 'linear'), -0.5);

  /* Standard exponential keeps inner deflection slow for precision */
  assert.ok(f(0.5, 'standard') < 0.35);

  /* Dynamic reverse S-curve has snappy inner boost, steady mid plateau, monotonic ramp to 1.0 */
  assert.ok(f(0.15, 'dynamic') > 0.15, 'dynamic should amplify small initial deflection');
  let prev = 0;
  for (let x = 0.05; x <= 1.001; x += 0.05) {
    const val = f(x, 'dynamic');
    assert.ok(val >= prev, `dynamic curve must be monotonic near x=${x.toFixed(2)}`);
    prev = val;
  }
  const midSlope = (f(0.65, 'dynamic') - f(0.45, 'dynamic')) / 0.2;
  const outerSlope = (f(1.0, 'dynamic') - f(0.85, 'dynamic')) / 0.15;
  assert.ok(midSlope < outerSlope, 'dynamic mid-range slope must be flatter than outer ramp');
});

test('Aim Slowdown friction peaks at center, tapers across bubble, and honors presets', () => {
  const ctx = loadAimAssist();
  const presets = ctx.AIM_ASSIST_PRESETS;
  const origin = new THREE.Vector3(0, 1.22, 0);
  const forward = new THREE.Vector3(0, 0, -1);

  const centerTarget = [{ alive: true, group: { position: { x: 0, y: 0, z: -25 } } }];
  const edgeTarget = [{ alive: true, group: { position: { x: 1.2, y: 0, z: -25 } } }];
  const outsideTarget = [{ alive: true, group: { position: { x: 2.2, y: 0, z: -25 } } }];

  const stdCenter = ctx.evaluateAimAssist({ origin, forward, targets: centerTarget, preset: presets.standard });
  const stdEdge = ctx.evaluateAimAssist({ origin, forward, targets: edgeTarget, preset: presets.standard });
  const stdOut = ctx.evaluateAimAssist({ origin, forward, targets: outsideTarget, preset: presets.standard });

  assert.ok(stdCenter.slowdownMult < 0.55, 'standard center slowdown should noticeably brake sensitivity');
  assert.ok(stdEdge.slowdownMult > stdCenter.slowdownMult && stdEdge.slowdownMult < 1.0, 'edge slowdown should taper off smoothly');
  assert.equal(stdOut.slowdownMult, 1, 'outside bubble should apply zero slowdown');

  /* Focusing applies strongest braking; Precision only engages on tighter bubble */
  const focCenter = ctx.evaluateAimAssist({ origin, forward, targets: centerTarget, preset: presets.focusing });
  const precEdge = ctx.evaluateAimAssist({ origin, forward, targets: edgeTarget, preset: presets.precision });
  const offCenter = ctx.evaluateAimAssist({ origin, forward, targets: centerTarget, preset: presets.off });
  assert.ok(focCenter.slowdownMult < stdCenter.slowdownMult);
  assert.equal(precEdge.target, null, 'precision tight bubble must not engage at 1.2m offset');
  assert.equal(offCenter.slowdownMult, 1);
});

test('Rotational Aim Assist requires left-stick deflection, tracks out to 200m, and disables in smoke', () => {
  const ctx = loadAimAssist();
  /* Target slightly left of crosshair (+x? wait: look along -Z so x = -0.7 at 20m sits inside 1.45m Standard bubble) */
  ctx.thugs = [{ alive: true, group: { position: { x: -0.75, y: 0, z: -20 } } }];

  /* Neutral left stick: RAA must not rotate camera */
  ctx.gamepadState.moveX = 0;
  ctx.gamepadState.moveY = 0;
  ctx.player.yaw = 0;
  ctx.applyAimAssist(0.016);
  assert.equal(ctx.player.yaw, 0, 'neutral left stick must not trigger RAA');

  /* Active left stick strafing triggers instant 0ms Rotational Aim Assist toward crossing target */
  ctx.gamepadState.moveX = 0.8;
  ctx.applyAimAssist(0.05);
  assert.ok(ctx.player.yaw > 0.005, 'left stick input must rotate yaw toward left-crossing enemy');

  /* Smoke grenade between player and enemy disables RAA & Slowdown completely */
  ctx.activeSmokeClouds.push({ x: -0.3, y: 1.2, z: -10, radius: 4.5, ttl: 8 });
  const smokedYaw = ctx.player.yaw;
  ctx.applyAimAssist(0.05);
  assert.equal(ctx.player.yaw, smokedYaw, 'smoke cloud must suppress aim assist');
  ctx.activeSmokeClouds.length = 0;

  /* 200m effective range (active at 180m, inactive at 210m) */
  ctx.player.yaw = 0;
  ctx.thugs = [{ alive: true, group: { position: { x: -0.6, y: 0, z: -180 } } }];
  ctx.applyAimAssist(0.05);
  assert.ok(ctx.player.yaw > 0, 'aim assist must activate out to 180m (< 200m)');

  ctx.player.yaw = 0;
  ctx.thugs = [{ alive: true, group: { position: { x: -0.6, y: 0, z: -210 } } }];
  ctx.applyAimAssist(0.05);
  assert.equal(ctx.player.yaw, 0, 'aim assist must drop off past 200m max range');
});
