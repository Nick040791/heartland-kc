'use strict';

/* Act I is a scripted mission running on the real Downtown KC map. These tests
   pin the parts a rewrite could silently break: scene ordering, the act-scoped
   map focus, objective wiring, and the launcher/arsenal contract. */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const campaignSource = fs.readFileSync(path.join(__dirname, '../js/campaign.js'), 'utf8');
const gameSource = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');

function loadCampaign() {
  const elements = new Map();
  const makeEl = (id) => ({
    id, textContent: '', innerHTML: '', className: '', isConnected: true,
    classList: { add() {}, remove() {}, toggle() {} },
    appendChild() {}, setAttribute() {}
  });
  const document = {
    getElementById: (id) => elements.get(id) || null,
    createElement: () => makeEl('created'),
    querySelector: () => null,
    body: { appendChild() {} }
  };
  const notifications = [];
  const ctx = {
    window: {
      POLYGONE: {
        notify: (tag, text) => notifications.push({ tag, text }),
        showBanner: (t) => notifications.push({ banner: t }),
        player: { pos: { x: 0, y: 0, z: 0, set() {} }, vel: { set() {} } },
        city: { landmarks: {}, setAreaFocus() {}, getTerrainHeight: () => 0 },
        applyWorldSettings() {},
        saveCampaignProgress() {}
      }
    },
    document,
    console,
    setTimeout: (fn) => fn(),
    Math
  };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  vm.runInContext(campaignSource, ctx);
  return { KC: ctx.window.KC, notifications, ctx };
}

test('Act I defines its scenes in script order', () => {
  const { KC } = loadCampaign();
  const ids = KC.campaignScenes.map((s) => s.id).join(',');
  assert.equal(ids, 'home,intersection,gunbird,marines');
  for (const scene of KC.campaignScenes) {
    assert.ok(scene.title, scene.id + ' needs a title for the objective card');
    assert.equal(typeof scene.enter, 'function', scene.id + ' needs enter()');
    assert.equal(typeof scene.update, 'function', scene.id + ' needs update()');
  }
});

test('each act scopes the map to its own footprint', () => {
  /* Acts stream only the part of downtown they use, which is the whole reason
     the campaign is viable on a 3.2 km map. */
  assert.match(campaignSource, /setAreaFocus\(\{\s*x: data\.homeX, z: data\.homeZ, radius: 320 \}\)/);
  assert.match(campaignSource, /setAreaFocus\(\{ x: data\.lineX, z: data\.lineZ, radius: 480 \}\)/);
});

test('the act drives the real objective card, not a phantom element', () => {
  const { KC, ctx } = loadCampaign();
  const title = { textContent: '' };
  const sub = { textContent: '' };
  ctx.document.getElementById = (id) => (id === 'objective-title' ? title : id === 'objective-sub' ? sub : null);
  KC.campaignSay('COLE BEANS', 'Ten days of leave.');
  assert.match(campaignSource, /objective-sub/);
  assert.ok(!/objective-text/.test(campaignSource), 'objective-text does not exist in the HUD');
});

test('the wave counter tracks cumulative spawns, not standing hostiles', () => {
  /* Regression: an earlier version assumed all 8 hostiles existed at once and
     never advanced past the first objective tick. */
  assert.match(campaignSource, /data\.spawned \+= squad/);
  assert.match(campaignSource, /data\.spawned - alive/);
});

test('Act I is reachable from the campaign menu and saves progress', () => {
  assert.match(gameSource, /function launchCampaignAct\(/);
  assert.match(gameSource, /startAct1: \(\) => launchCampaignAct\(1\)/);
  assert.match(gameSource, /saveCampaignProgress\(\{ act: 1, actLabel: 'ACT I — HEARTLAND' \}\)/);
});

test('campaign missions suppress free-roam systems that would collide', () => {
  /* Ambient random events and the pointer-lock pause both fought the act. */
  assert.match(gameSource, /if \(G\.missionActive\) return;[\s\S]{0,80}randomEvent|missionActive\) return;[\s\S]{0,120}triggerRandomEvent/);
  assert.match(gameSource, /!G\.missionActive/);
  assert.match(gameSource, /if \(G\.missionActive\) \{[\s\S]{0,400}objective-card/);
});

test('the finale support pieces exist: launcher, gunship and relief column', () => {
  for (const fn of ['spawnRpgPickup', 'spawnGunship', 'gunshipAlive', 'spawnReliefColumn', 'damageGunship']) {
    assert.match(gameSource, new RegExp('function ' + fn + '\\('), fn + ' must exist');
  }
  /* The gunship must actually be hit by rockets and explode. */
  assert.match(gameSource, /activePlayerRockets/);
  assert.match(gameSource, /damageGunship\(1, rp\)/);
});
