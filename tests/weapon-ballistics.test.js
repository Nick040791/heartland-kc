'use strict';

/* Tests Call of Duty-style Modern Warfare weapon ballistics:
   - Step-function range damage tiers (no linear decay between thresholds)
   - Attachment range extension (silencer / scope extend meters without buffing base damage)
   - Four-zone hitbox multipliers (head, upperTorso, lowerTorso, limb)
   - Stopping Power (+30%) & Wall Penetration modifier
   - Core (100 HP) vs Hardcore (30 HP) Shots-to-Kill (STK) and TTK (base + travel time) */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const gameSource = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');

function loadBallistics() {
  const store = new Map();
  const ctx = {
    Math,
    G: { gameMode: 'bf', mpRuleset: 'core' },
    readStore: (k, fb) => (store.has(k) ? store.get(k) : fb),
    writeStore: (k, v) => store.set(k, String(v)),
    syncMultiplayerSetupUI() {}
  };
  vm.createContext(ctx);
  const start = gameSource.indexOf('const WEAPONS = [');
  const end = gameSource.indexOf('function getWeaponSpec(', start);
  assert.ok(start >= 0 && end > start, 'missing WEAPONS..getWeaponSpec slice');
  vm.runInContext(gameSource.slice(start, end), ctx);
  ctx.WEAPONS = vm.runInContext('WEAPONS', ctx);
  ctx.BF_WEAPONS = vm.runInContext('BF_WEAPONS', ctx);
  ctx.MP_RULESETS = vm.runInContext('MP_RULESETS', ctx);
  return { ctx, store };
}

test('step-function range tiers hold max damage flat up to cutoff and step discretely', () => {
  const { ctx } = loadBallistics();
  const m4 = ctx.BF_WEAPONS[1];
  const ak = ctx.BF_WEAPONS[2];

  /* M4A1: 0-28m = 28 dmg, 28.01-48m = 23 dmg, >48m = 19 dmg */
  assert.equal(ctx.getTieredBaseDamage(m4, 0), 28);
  assert.equal(ctx.getTieredBaseDamage(m4, 28), 28);
  assert.equal(ctx.getTieredBaseDamage(m4, 28.5), 23);
  assert.equal(ctx.getTieredBaseDamage(m4, 48), 23);
  assert.equal(ctx.getTieredBaseDamage(m4, 48.5), 19);

  /* AK-47: 0-32m = 35 dmg, 32.01-55m = 30 dmg, >55m = 26 dmg */
  assert.equal(ctx.getTieredBaseDamage(ak, 32), 35);
  assert.equal(ctx.getTieredBaseDamage(ak, 33), 30);
  assert.equal(ctx.getTieredBaseDamage(ak, 75), 26);

  /* Silencer (1.15x) pushes M4 28m cutoff out to 32.2m without raising close damage above 28 */
  assert.equal(ctx.getRangeMultiplier(['silencer']), 1.15);
  assert.equal(ctx.getTieredBaseDamage(m4, 5, ['silencer']), 28);
  assert.equal(ctx.getTieredBaseDamage(m4, 31, ['silencer']), 28);
  assert.equal(ctx.getTieredBaseDamage(m4, 33, ['silencer']), 23);
});

test('hitbox zones and modifiers compute exact damage across modifiers', () => {
  const { ctx } = loadBallistics();
  const ak = ctx.BF_WEAPONS[2];

  assert.equal(ctx.resolveHitZone('head', 1.72, 0, false), 'head');
  assert.equal(ctx.resolveHitZone('limb', 0.5, 0, false), 'limb');
  assert.equal(ctx.resolveHitZone('torso', 1.25, 0, false), 'upperTorso');
  assert.equal(ctx.resolveHitZone('torso', 0.90, 0, false), 'lowerTorso');
  assert.equal(ctx.resolveHitZone('torso', 0.85, 0, true), 'upperTorso');

  /* AK close upperTorso = 35 * 1.15 = 40.25 */
  assert.ok(Math.abs(ctx.computeWeaponDamage({ weapon: ak, distance: 15, zone: 'upperTorso' }) - 40.25) < 1e-6);
  /* AK headshot = 35 * 1.6 = 56 */
  assert.ok(Math.abs(ctx.computeWeaponDamage({ weapon: ak, distance: 15, zone: 'head' }) - 56) < 1e-6);
  /* Wall penetration reduces damage by weapon.penetration (0.72) */
  assert.ok(Math.abs(ctx.computeWeaponDamage({ weapon: ak, distance: 15, zone: 'lowerTorso', penetrated: true }) - 35 * 0.72) < 1e-6);
  /* Stopping Power increases base bullet damage by +30% */
  assert.ok(Math.abs(ctx.computeWeaponDamage({ weapon: ctx.BF_WEAPONS[1], distance: 10, zone: 'upperTorso', stoppingPower: true }) - 28 * 1.3) < 1e-6);
});

test('Core (100 HP) vs Hardcore (30 HP) rulesets quantify exact STK and TTK including ballistic travel', () => {
  const { ctx, store } = loadBallistics();
  const m4 = ctx.BF_WEAPONS[1];
  const ak = ctx.BF_WEAPONS[2];
  const m24 = ctx.BF_WEAPONS[3];

  /* M4A1 Core chest (28 dmg @ 800 RPM): 4 shots to kill, (4-1)*75ms = 225ms base TTK */
  const m4CoreClose = ctx.computeWeaponMetrics(m4, 20, 'upperTorso', ctx.MP_RULESETS.core.maxHealth);
  assert.equal(m4CoreClose.stk, 4);
  assert.equal(Math.round(m4CoreClose.ttkBaseMs), 225);
  /* Stopping power drops M4A1 close chest STK from 4 -> 3 (28 * 1.3 = 36.4 dmg -> ceil(100/36.4)=3) */
  const m4CoreSP = ctx.computeWeaponMetrics(m4, 20, 'upperTorso', 100, [], true);
  assert.equal(m4CoreSP.stk, 3);
  assert.equal(Math.round(m4CoreSP.ttkBaseMs), 150);

  /* AK-47 Core close chest (40.25 dmg) = 3 STK; limb (31.5 dmg) = 4 STK */
  assert.equal(ctx.computeWeaponMetrics(ak, 15, 'upperTorso', 100).stk, 3);
  assert.equal(ctx.computeWeaponMetrics(ak, 15, 'limb', 100).stk, 4);

  /* M24 Sniper within 65m chest (90 * 1.25 = 112.5) or any distance head = 1 STK; long-range travel delay adds distance/velocity */
  const m24ChestClose = ctx.computeWeaponMetrics(m24, 51, 'upperTorso', 100);
  assert.equal(m24ChestClose.stk, 1);
  assert.equal(m24ChestClose.ttkBaseMs, 0);
  assert.equal(Math.round(m24ChestClose.travelMs), 50);
  assert.equal(Math.round(m24ChestClose.ttkActualMs), 50);
  assert.equal(ctx.computeWeaponMetrics(m24, 150, 'head', 100).stk, 1);
  assert.equal(ctx.computeWeaponMetrics(m24, 150, 'lowerTorso', 100).stk, 2);

  /* Hardcore 30 HP: M4/AK chest = 2 STK / 1 STK respectively, persisted cleanly */
  ctx.setMpRuleset('hardcore');
  assert.equal(store.get('polygone_mp_ruleset'), 'hardcore');
  const hc = ctx.getMpRuleset();
  assert.equal(hc.maxHealth, 30);
  assert.equal(ctx.computeWeaponMetrics(m4, 20, 'upperTorso', hc.maxHealth).stk, 2);
  assert.equal(ctx.computeWeaponMetrics(ak, 20, 'upperTorso', hc.maxHealth).stk, 1);
});
