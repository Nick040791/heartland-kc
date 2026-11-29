'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');
const code = source.slice(source.indexOf('let lastShadowUpdate ='), source.indexOf('function loop()'));

test('shadows refresh at most 30 times per second without stopping frame rendering', () => {
  let time = 0;
  const updates = [];
  let renders = 0;
  const renderer = {
    shadowMap: { needsUpdate: false },
    setRenderTarget() {},
    clear() {},
    clearDepth() {},
    render(scene) {
      renders++;
      if (scene === 'world') {
        updates.push(this.shadowMap.needsUpdate);
        this.shadowMap.needsUpdate = false;
      }
    }
  };
  const ctx = {
    performance: { now: () => time }, renderer,
    scene: 'world', camera: {}, ps1RT: {}, postScene: 'post', postCamera: {},
    G: { mode: 'playing' },
    player: { cameraMode: '3p' },
    state: { nightFactor: 0, visionMode: 'normal' },
    postUniforms: { uTime: {}, uNightFactor: {}, uVisionMode: {} },
    GRAPHICS_PRESETS: { quality: { shadows: true, shadowRate: 30 }, performance: { shadows: false, shadowRate: 0 } },
    graphicsQuality: 'quality',
    updaterTime: 0
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  for (const t of [0, 16, 34, 50, 68]) {
    time = t;
    ctx.renderFrame();
  }
  assert.deepEqual(updates, [true, false, true, false, true]);
  assert.equal(renders, 10);
  ctx.graphicsQuality = 'performance';
  time = 200;
  ctx.renderFrame();
  assert.equal(updates.at(-1), false);
  assert.equal(renders, 12);
});
