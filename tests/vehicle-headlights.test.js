'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');
const lightCode = source.slice(source.indexOf('const VEHICLE_HEADLIGHT_INTENSITY'), source.indexOf('/* Player Toggleable Flashlight */'));
const cameraCode = source.slice(source.indexOf('function updateCameraCar('), source.indexOf('function updateMenuCamera('));

test('ground vehicle headlights shine farther and stay aligned on elevated terrain', () => {
  const vector = () => ({ set(x, y, z) { Object.assign(this, { x, y, z }); }, updateMatrixWorld() {} });
  const ctx = {
    THREE: { SpotLight: class {
      constructor(color, intensity, distance, angle, penumbra, decay) {
        Object.assign(this, { color, intensity, distance, angle, penumbra, decay, position: vector(), target: { position: vector(), updateMatrixWorld() {} } });
      }
    } },
    scene: { add() {} },
    activeVehicle: { x: 10, z: 20, heading: Math.PI / 2, group: {}, speed: 0 },
    activeSeat: 'driver',
    player: { cameraMode: '3p', shake: 0, carLookYaw: 0, carLookPitch: 0 },
    camera: { position: vector(), rotation: {}, fov: 80, lookAt() {}, updateProjectionMatrix() {} },
    groundHeightAt: () => 14,
    isControlDown: () => false,
    gamepadState: { steer: 0, vehAim: false },
    pointer: { aiming: false },
    hasNativeWeapons: () => false,
    getCameraFov: () => 80,
    clamp: (v, min, max) => Math.max(min, Math.min(max, v))
  };
  vm.createContext(ctx);
  vm.runInContext(lightCode + cameraCode + '\nthis.light = carLight;', ctx);
  ctx.updateCameraCar(0.016);
  assert.ok(ctx.light.intensity > 85);
  assert.ok(ctx.light.distance > 68);
  assert.ok(ctx.light.decay < 1.45);
  assert.equal(ctx.light.position.y, 14.95);
  assert.equal(ctx.light.target.position.y, 14.1);
  assert.ok(ctx.light.target.position.x < ctx.light.position.x);
});
