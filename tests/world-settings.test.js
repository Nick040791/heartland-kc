'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');
const settingsCode = source.slice(source.indexOf('const WORLD_SETTINGS_OPTIONS ='), source.indexOf('const state ='));
const actionsCode = source.slice(source.indexOf('function cycleTimeOfDay()'), source.indexOf('const WEATHER_TYPES ='));
const cycleWeatherCode = source.slice(source.indexOf('function cycleWeather()'), source.indexOf('function updateWeather('));
const weatherCode = source.slice(source.indexOf('function updateWeather('), source.indexOf('/* ---------- Particles & Visual Effects'));

function setup(saved = {}) {
  const broadcasts = [];
  const ctx = {
    console,
    localStorage: { getItem: () => JSON.stringify(saved), setItem() {} },
    state: { timeMinutes: 0, weather: 'CLEAR', lightningFlash: 0, thunderTimer: 100000 },
    KC: { multiplayer: { broadcastWorldSettings: settings => broadcasts.push({ ...settings }) } },
    G: { mode: 'playing', sound: { ui() {}, thunder() {} } },
    setWeather: type => { ctx.state.weather = type; },
    updateDayNightCycle() {}, updateClock() {}, notify() {},
    formatClock: value => String(value),
    $: () => null,
    WEATHER_TYPES: ['CLEAR', 'RAIN', 'STORM', 'FOG', 'SNOW'],
    weatherParticles: {},
    weatherMat: { color: { setHex() {} } },
    weatherGeo: { attributes: { position: {} } },
    WEATHER_COUNT: 0,
    GRAPHICS_PRESETS: { balanced: { weatherCount: 0 } },
    graphicsQuality: 'balanced',
    camera: { position: { x: 0, y: 0, z: 0 } },
    player: { shake: 0 },
    gameTime: 0
  };
  vm.createContext(ctx);
  vm.runInContext(settingsCode + actionsCode + cycleWeatherCode + weatherCode + '\nthis.settings = worldSettings;', ctx);
  return { ctx, broadcasts };
}

test('legacy dynamic settings migrate to a fixed custom time and clear weather', () => {
  const { ctx } = setup({ dayNightMode: 'DYNAMIC', startTimeMinutes: 435, weatherMode: 'DYNAMIC', weatherFrequency: 'EXTREME' });
  ctx.applyWorldSettings(null, false);
  assert.equal(ctx.settings.dayNightMode, 'CUSTOM_LOCKED');
  assert.equal(ctx.state.timeMinutes, 435);
  assert.equal(ctx.settings.weatherMode, 'CLEAR');
  assert.equal(ctx.state.weather, 'CLEAR');
  assert.equal('weatherFrequency' in ctx.settings, false);
});

test('selected presets and custom values apply and manual changes broadcast', () => {
  const { ctx, broadcasts } = setup();
  ctx.applyWorldSettings({ dayNightMode: 'NIGHT', weatherMode: 'SNOW' });
  assert.equal(ctx.state.timeMinutes, 0);
  assert.equal(ctx.state.weather, 'SNOW');
  ctx.applyWorldSettings({ dayNightMode: 'CUSTOM_LOCKED', startTimeMinutes: 825 }, false);
  ctx.cycleTimeOfDay();
  assert.equal(ctx.state.timeMinutes, 1065);
  assert.equal(ctx.settings.dayNightMode, 'CUSTOM_LOCKED');
  ctx.cycleWeather();
  assert.equal(ctx.state.weather, 'CLEAR');
  assert.equal(broadcasts.at(-1).weatherMode, 'CLEAR');
  assert.equal(broadcasts.at(-1).startTimeMinutes, 1065);
});

test('weather remains selected during long matches', () => {
  const { ctx } = setup({ dayNightMode: 'DAY', weatherMode: 'SNOW' });
  ctx.applyWorldSettings(null, false);
  for (let i = 0; i < 3600; i++) ctx.updateWeather(1);
  assert.equal(ctx.state.weather, 'SNOW');
  assert.equal(ctx.state.timeMinutes, 750);
});
