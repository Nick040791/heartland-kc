'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');
const presets = source.slice(source.indexOf('const GRAPHICS_PRESETS ='), source.indexOf('const viewportEl ='));
const sizeCode = source.slice(source.indexOf('function getPS1Size()'), source.indexOf('const ps1Init ='));
const settingsCode = source.slice(source.indexOf('function resizeGraphics()'), source.indexOf('function wireUI()'));
const menuCode = source.slice(source.indexOf('function updateGamepadMenu('), source.indexOf('function pollGamepad('));

function setup(saved = null) {
  const store = new Map(saved === null ? [] : [['polygone_graphics_quality', saved]]);
  const select = {};
  const ctx = {
    console,
    localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) },
    window: { innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 2 },
    renderer: {
      shadowMap: {}, domElement: { style: {} },
      setPixelRatio(value) { this.ratio = value; },
      setSize(w, h) { this.size = [w, h]; }
    },
    ps1RT: { setSize(w, h) { this.size = [w, h]; } },
    postUniforms: { uResolution: { value: { set(w, h) { this.size = [w, h]; } } }, uBloom: {} },
    weatherGeo: { setDrawRange(start, count) { this.range = [start, count]; } },
    camera: { updateProjectionMatrix() {} },
    weaponCamera: { updateProjectionMatrix() {} },
    lastShadowUpdate: 123,
    $: id => id === 'graphics-quality' ? select : null,
    notify() {}
  };
  vm.createContext(ctx);
  vm.runInContext(presets + sizeCode + settingsCode + '\nthis.currentQuality = () => graphicsQuality;', ctx);
  return { ctx, store, select };
}

test('presets apply immediately, survive resize and are saved locally', () => {
  const { ctx, store, select } = setup();
  assert.equal(ctx.currentQuality(), 'balanced');
  ctx.setGraphicsQuality('performance');
  assert.equal(ctx.renderer.ratio, 0.75);
  assert.deepEqual(ctx.ps1RT.size, [768, 432]);
  assert.equal(ctx.renderer.shadowMap.enabled, false);
  assert.equal(ctx.postUniforms.uBloom.value, 0);
  assert.deepEqual(ctx.weatherGeo.range, [0, 350]);
  assert.equal(store.get('polygone_graphics_quality'), 'performance');
  assert.equal(select.value, 'performance');

  ctx.window.innerWidth = 1280;
  ctx.window.innerHeight = 720;
  ctx.resizeGraphics();
  assert.deepEqual(ctx.ps1RT.size, [512, 288]);
  assert.equal(ctx.renderer.ratio, 0.75);

  ctx.setGraphicsQuality('quality');
  assert.equal(ctx.renderer.ratio, 2);
  assert.equal(ctx.renderer.shadowMap.enabled, true);
  assert.equal(ctx.renderer.shadowMap.needsUpdate, true);
  assert.equal(ctx.postUniforms.uBloom.value, 1);
  assert.deepEqual(ctx.weatherGeo.range, [0, 1100]);
  assert.equal(ctx.lastShadowUpdate, -Infinity);
});

test('saved quality loads and invalid changes do not replace it', () => {
  const { ctx, store } = setup('performance');
  assert.equal(ctx.currentQuality(), 'performance');
  ctx.setGraphicsQuality('not-a-preset');
  assert.equal(ctx.currentQuality(), 'performance');
  assert.equal(store.get('polygone_graphics_quality'), 'performance');
});

test('controller moves past settings with up/down and adjusts them with left/right', () => {
  const actions = [];
  let pressed = 'uiDown';
  const screen = { id: 'controls-modal' };
  const ctx = {
    KC: {}, pendingControlCapture: null, menuFocusScreen: screen, menuNavigationRepeat: 0,
    gamepadState: { moveX: 0, moveY: 0 },
    gamepadActionPressed: action => action === pressed,
    gamepadActionJustPressed: () => false,
    moveMenuFocus: direction => actions.push(['focus', direction]),
    adjustMenuControl: direction => { actions.push(['adjust', direction]); return true; }
  };
  vm.createContext(ctx);
  vm.runInContext(menuCode, ctx);
  ctx.updateGamepadMenu(0.3, {}, screen);
  pressed = 'uiRight';
  ctx.updateGamepadMenu(0.3, {}, screen);
  assert.deepEqual(actions, [['focus', 1], ['adjust', 1]]);
});
