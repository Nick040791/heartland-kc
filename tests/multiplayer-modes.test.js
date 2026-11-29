'use strict';

/* Tests upgraded tactical terrain/EW elements in Cinder Quarry & Riverbend Crossroads,
   faction combat doctrines + squad objective selection across all 4 multiplayer modes,
   and Blackout Electronic Warfare lifecycle. */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const THREE = require('../vendor/three.min.js');

const worldSource = fs.readFileSync(path.join(__dirname, '../js/world.js'), 'utf8');
const mapsSource = fs.readFileSync(path.join(__dirname, '../js/maps.js'), 'utf8');
const gameSource = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');

function fakeScene() {
  return {
    children: [],
    add(...objects) {
      for (const o of objects) {
        if (o && typeof o === 'object') o.parent = this;
        this.children.push(o);
      }
    },
    remove(obj) {
      this.children = this.children.filter((c) => c !== obj);
      if (obj && typeof obj === 'object') obj.parent = null;
    }
  };
}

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

function makeFakeEl() {
  const classes = new Set(['hidden']);
  return {
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains(c) { return classes.has(c); }
    }
  };
}

function loadModeLogic() {
  const banner = makeFakeEl();
  const mmWrap = makeFakeEl();
  mmWrap.classList.remove('hidden');

  const scene = fakeScene();
  const notifications = [];
  const explosions = [];

  const ctx = {
    THREE,
    Math,
    scene,
    city: {
      mapId: 'quarry',
      ewRelayPos: { x: 0, z: -42 },
      spawnPoints: { player: [{ x: 0, z: 68 }], enemy: [{ x: 0, z: -68 }] }
    },
    bfZones: [
      { code: 'B', name: 'Center', x: 0, z: 0, radius: 14, owner: 'neutral', contested: false, capturing: null, isEwSector: true },
      { code: 'A', name: 'South', x: 0, z: 64, radius: 14, owner: 'player', contested: false, capturing: null },
      { code: 'C', name: 'North', x: 0, z: -64, radius: 14, owner: 'enemy', contested: false, capturing: null }
    ],
    G: {
      gameMode: 'bf',
      mode: 'playing',
      sound: {
        ui() {},
        crash() {},
        missionComplete() {}
      }
    },
    state: { cash: 0 },
    currentBfMap: () => ({ id: ctx.city.mapId || 'quarry' }),
    clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    dist2: (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz),
    findClearSpotNear: (x, z) => ({ x, z }),
    groundHeightAt: () => 0,
    notify: (title, msg, kind) => notifications.push({ title, msg, kind }),
    spawnExplosion: (x, y, z, scale) => explosions.push({ x, y, z, scale }),
    disposeObject3D: () => {},
    $: (id) => (id === 'ew-jam-banner' ? banner : null),
    document: {
      querySelector: (sel) => (sel === '.minimap-wrap' ? mmWrap : null)
    }
  };
  vm.createContext(ctx);

  const tacStart = gameSource.indexOf('const TACTICAL_DOCTRINES =');
  const tacEnd = gameSource.indexOf('const bfZones = [];', tacStart);
  assert.ok(tacStart >= 0 && tacEnd > tacStart, 'missing TACTICAL_DOCTRINES..bfZones slice');
  vm.runInContext(gameSource.slice(tacStart, tacEnd), ctx);

  const ewStart = gameSource.indexOf('function buildEwJammerMesh()');
  const ewEnd = gameSource.indexOf('function clearMultiplayerModeObjects()', ewStart);
  assert.ok(ewStart >= 0 && ewEnd > ewStart, 'missing EW lifecycle slice');
  vm.runInContext(gameSource.slice(ewStart, ewEnd), ctx);

  ctx.TACTICAL_DOCTRINES = vm.runInContext('TACTICAL_DOCTRINES', ctx);
  ctx.mpMatch = vm.runInContext('mpMatch', ctx);

  return { ctx, banner, mmWrap, notifications, explosions };
}

const KC = loadMaps();

test('upgraded quarry and crossroads include EW relays, cover barriers, and proper vehicle policies', () => {
  for (const id of ['quarry', 'crossroads']) {
    const map = KC.getBfMap(id);
    const scene = fakeScene();
    const city = map.build(scene);
    assert.ok(city.ewRelayPos && Number.isFinite(city.ewRelayPos.x) && Number.isFinite(city.ewRelayPos.z), id + ' missing ewRelayPos');
    assert.ok(Math.abs(city.ewRelayPos.x) <= city.mapData.bounds && Math.abs(city.ewRelayPos.z) <= city.mapData.bounds, id + ' ewRelayPos outside map bounds');
    assert.ok(city.colliders.some((c) => c.tag === 'cover'), id + ' should have waist-high tactical cover barriers');
    if (id === 'quarry') {
      assert.equal(city.parkedSpots.length, 0, 'quarry CQB must keep zero ground armor');
      assert.equal(city.vehicleSpots.length, 0, 'quarry CQB must keep zero air/sea vehicles');
    } else {
      assert.ok(city.parkedSpots.length >= 6, 'crossroads mid-range should stage ground armor for both teams');
      assert.equal(city.vehicleSpots.length, 0, 'crossroads mid-range is landlocked (no air/sea)');
    }
  }
});

test('faction doctrines differentiate combat stats and map default assignments', () => {
  const { ctx } = loadModeLogic();
  const docs = ctx.TACTICAL_DOCTRINES;
  assert.ok(docs.dprk && docs.russia && docs.pla && docs.coalition);
  assert.ok(docs.dprk.speedMult > docs.russia.speedMult, 'DPRK infiltrators move faster than Russian heavy');
  assert.ok(docs.russia.hpMult > docs.dprk.hpMult, 'Russian heavy troops carry heavier armor');
  assert.ok(docs.pla.engageRange > docs.dprk.engageRange, 'PLA precision engages farther than DPRK CQB');

  const dprkActor = ctx.assignTacticalProfile({ speed: 3.6, maxHp: 100, damage: 20, accuracy: 0.4 }, 'dprk', 'flanker', 1);
  assert.equal(dprkActor.doctrine, 'dprk');
  assert.equal(dprkActor.tacticalRole, 'flanker');
  assert.equal(dprkActor.flankSign, -1);
  assert.ok(dprkActor.speed > 4.0);

  const russiaHeavy = ctx.assignTacticalProfile({ speed: 3.6, maxHp: 100, damage: 20, accuracy: 0.4 }, 'russia', 'assaulter', 2);
  assert.equal(russiaHeavy.doctrine, 'russia');
  assert.equal(russiaHeavy.flankSign, 1);
  assert.ok(russiaHeavy.maxHp > dprkActor.maxHp);
  assert.ok(russiaHeavy.burstBonus >= 2);

  ctx.city.mapId = 'quarry';
  assert.equal(ctx.defaultMapEnemyDoctrine(), 'dprk');
  ctx.city.mapId = 'crossroads';
  assert.equal(ctx.defaultMapEnemyDoctrine(), 'russia');
  ctx.city.mapId = 'heartland';
  assert.equal(ctx.defaultMapEnemyDoctrine(), 'pla');
});

test('computeSquadObjective coordinates allies and enemies across all 4 modes', () => {
  const { ctx } = loadModeLogic();
  const m = ctx.mpMatch;

  /* 1. Base Defense */
  m.mode = 'base_defense';
  m.defense.corePos = { x: 12, z: 48 };
  const bdEnemy = ctx.computeSquadObjective('enemy', { group: { position: { x: 0, z: -50 } }, squadId: 2, tacticalRole: 'assaulter' });
  const bdAlly = ctx.computeSquadObjective('player', { group: { position: { x: 0, z: 30 } }, squadId: 3, tacticalRole: 'defender' });
  assert.ok(Math.hypot(bdEnemy.x - 12, bdEnemy.z - 48) <= 8.5, 'defense enemies must assault near Command Core');
  assert.ok(Math.hypot(bdAlly.x - 12, bdAlly.z - 48) >= 14 && Math.hypot(bdAlly.x - 12, bdAlly.z - 48) <= 18, 'defense allies guard 16m ring around Command Core');

  /* 2. Capture the Flag */
  m.mode = 'ctf';
  m.ctf.playerFlag = { side: 'player', homeX: 0, homeZ: 64, x: 0, z: 64, state: 'at_base', carrier: null };
  m.ctf.enemyFlag = { side: 'enemy', homeX: 0, homeZ: -64, x: 0, z: -64, state: 'at_base', carrier: null };
  const carrierReturn = ctx.computeSquadObjective('player', { group: { position: { x: 0, z: 0 } }, squadId: 0, tacticalRole: 'runner', carryingFlag: m.ctf.enemyFlag });
  assert.deepEqual({ x: carrierReturn.x, z: carrierReturn.z }, { x: 0, z: 64 }, 'flag carrier returns to own base');

  m.ctf.playerFlag.state = 'dropped';
  m.ctf.playerFlag.x = 18;
  m.ctf.playerFlag.z = 22;
  const recovery = ctx.computeSquadObjective('player', { group: { position: { x: 0, z: 40 } }, squadId: 1, tacticalRole: 'escort' });
  assert.deepEqual({ x: recovery.x, z: recovery.z }, { x: 18, z: 22 }, 'ally recovers dropped friendly flag');

  m.ctf.playerFlag.state = 'at_base';
  const pushEnemyFlag = ctx.computeSquadObjective('player', { group: { position: { x: 0, z: 40 } }, squadId: 0, tacticalRole: 'runner' });
  assert.deepEqual({ x: pushEnemyFlag.x, z: pushEnemyFlag.z }, { x: 0, z: -64 }, 'runner pushes enemy flag');

  /* 3. Team Deathmatch (+ EW jammer / HVT priority) */
  m.mode = 'tdm';
  m.ew.active = true;
  m.ew.jammerPos = { x: 24, z: -18 };
  const jamObj = ctx.computeSquadObjective('player', { group: { position: { x: 0, z: 0 } }, squadId: 0, tacticalRole: 'assaulter' });
  assert.deepEqual({ x: jamObj.x, z: jamObj.z }, { x: 24, z: -18 }, 'squads push active EW jammer first in TDM');

  m.ew.active = false;
  m.tdm.hvt = { alive: true, group: { position: { x: -16, z: -8 } } };
  const hvtObj = ctx.computeSquadObjective('player', { group: { position: { x: 0, z: 0 } }, squadId: 1, tacticalRole: 'flanker' });
  assert.deepEqual({ x: hvtObj.x, z: hvtObj.z }, { x: -16, z: -8 }, 'squads hunt active HVT when EW clear');

  /* 4. Conquest */
  m.mode = 'conquest';
  ctx.bfZones[1].contested = true;
  ctx.bfZones[1].capturing = 'enemy';
  const defThreat = ctx.computeSquadObjective('player', { group: { position: { x: 0, z: 40 } }, squadId: 0, tacticalRole: 'defender' });
  assert.equal(defThreat.code, 'A', 'defender rallies to threatened owned sector');
  const attPush = ctx.computeSquadObjective('player', { group: { position: { x: 0, z: 10 } }, squadId: 0, tacticalRole: 'assaulter' });
  assert.notEqual(attPush.owner, 'player', 'attacker pushes non-owned sector');
});

test('Blackout EW lifecycle toggles jamming banner/minimap and rewards jammer destruction', () => {
  const { ctx, banner, mmWrap, notifications, explosions } = loadModeLogic();
  assert.equal(ctx.mpMatch.ew.active, false);

  const triggered = ctx.triggerEwBlackout('BLACKOUT RELAY CAPTURED BY OPFOR');
  assert.equal(triggered, true);
  assert.equal(ctx.mpMatch.ew.active, true);
  assert.equal(ctx.mpMatch.ew.jammerHp, ctx.mpMatch.ew.jammerMaxHp);
  assert.ok(ctx.mpMatch.ew.jammerMesh && ctx.mpMatch.ew.jammerHitMesh);
  assert.equal(banner.classList.contains('hidden'), false, 'EW jam banner must be visible');
  assert.equal(mmWrap.classList.contains('ew-jammed'), true, 'minimap must enter ew-jammed state');

  /* Partial damage keeps EW active */
  assert.equal(ctx.damageEwJammer(40), false);
  assert.equal(ctx.mpMatch.ew.active, true);
  assert.equal(ctx.mpMatch.ew.jammerHp, ctx.mpMatch.ew.jammerMaxHp - 40);

  /* Destroying jammer clears EW, awards $150, and restores UI */
  assert.equal(ctx.damageEwJammer(200), true);
  assert.equal(ctx.mpMatch.ew.active, false);
  assert.equal(ctx.mpMatch.ew.jammerHp, 0);
  assert.equal(ctx.mpMatch.ew.jammerMesh, null);
  assert.equal(ctx.state.cash, 150);
  assert.equal(banner.classList.contains('hidden'), true, 'EW jam banner must hide when jammer destroyed');
  assert.equal(mmWrap.classList.contains('ew-jammed'), false, 'minimap ew-jammed class must clear');
  assert.equal(explosions.length, 1);
  assert.ok(notifications.some((n) => n.msg.includes('DESTROYED')));
});

test('friendly IFF markers stay visible at close and long range until EW jam activates', () => {
  const ctx2d = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
    fillRect() {}, clearRect() {}, fillText() {},
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {}
  };
  const scene = fakeScene();
  const ctx = {
    THREE,
    Math,
    scene,
    document: { createElement: () => ({ width: 180, height: 68, getContext: () => ctx2d }) },
    G: { gameMode: 'bf' },
    activeVehicle: null,
    player: { pos: { x: 0, z: 0 } },
    cars: [], helis: [], planes: [], boats: [], thugs: [], allies: [],
    mpMatch: { ew: { active: false } },
    clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v))
  };
  vm.createContext(ctx);
  const start = gameSource.indexOf('const entityTags = [];');
  const end = gameSource.indexOf('const TACTICAL_DOCTRINES =', start);
  assert.ok(start >= 0 && end > start, 'missing entityTags..TACTICAL_DOCTRINES slice');
  vm.runInContext(gameSource.slice(start, end), ctx);

  const closeAlly = { alive: true, group: new THREE.Group() };
  closeAlly.group.position.set(1.5, 0, 0);
  scene.add(closeAlly.group);

  const farAlly = { alive: true, group: new THREE.Group() };
  farAlly.group.position.set(85, 0, 0);
  scene.add(farAlly.group);

  const closeTag = ctx.ensureFriendlyIff(closeAlly, 'FLK', 2.18);
  const farTag = ctx.ensureFriendlyIff(farAlly, 'MKM', 2.18);
  assert.equal(closeTag.mat.depthTest, false, 'friendly IFF must render through cover/smoke');
  assert.equal(farTag.mat.depthTest, false);

  /* Without EW jam: both 1.5m and 85m friendlies show IFF */
  ctx.updateEntityTags(0.016);
  assert.equal(closeTag.sprite.visible, true, 'close friendly IFF must be visible at 1.5m');
  assert.equal(farTag.sprite.visible, true, 'distant friendly IFF must remain visible at 85m');

  /* Active Blackout EW jam suppresses all friendly IFFs */
  ctx.mpMatch.ew.active = true;
  ctx.updateEntityTags(0.016);
  assert.equal(closeTag.sprite.visible, false, 'EW jam must hide close friendly IFF');
  assert.equal(farTag.sprite.visible, false, 'EW jam must hide distant friendly IFF');

  /* Clearing jam immediately restores friendly IFFs */
  ctx.mpMatch.ew.active = false;
  ctx.updateEntityTags(0.016);
  assert.equal(closeTag.sprite.visible, true);
  assert.equal(farTag.sprite.visible, true);
});
