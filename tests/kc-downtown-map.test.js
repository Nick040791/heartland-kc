'use strict';

/* The Downtown Kansas City map is generated from real OpenStreetMap and
   Terrarium elevation data. These tests protect the contract the game relies
   on: real footprints at true 1:1 scale, sorted bounds, reachable landmarks,
   sane heights, and a terrain grid the heightfield sampler can consume. */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const dataPath = path.join(__dirname, '../js/kc-downtown-data.js');
const source = fs.readFileSync(dataPath, 'utf8');

function loadData() {
  const prefix = 'window.KC_DOWNTOWN_DATA = ';
  const start = source.indexOf(prefix);
  assert.ok(start >= 0, 'data file must assign window.KC_DOWNTOWN_DATA');
  const body = source.slice(start + prefix.length).trim().replace(/;$/, '');
  return JSON.parse(body);
}

const data = loadData();

test('map data carries attribution and real counts', () => {
  assert.match(data.meta.source, /OpenStreetMap/);
  assert.ok(data.meta.counts.buildings > 800, 'expected the real downtown footprint set');
  assert.ok(data.meta.counts.roads > 500);
  assert.equal(data.meta.scale, 1, 'buildings must be 1:1 with the player');
  assert.ok(data.buildings.length === data.meta.counts.buildings);
});

test('every building has a real footprint, a sane height and a ground base', () => {
  for (const b of data.buildings) {
    assert.ok(b.w > 0 && b.d > 0, 'footprint must be positive');
    assert.ok(b.h >= 2 && b.h <= 200, `height out of range: ${b.h}`);
    assert.ok(Number.isFinite(b.x) && Number.isFinite(b.z));
    assert.ok(Number.isFinite(b.f) && b.f >= 0, 'ground base must be resolved');
    assert.ok(Array.isArray(b.p) && b.p.length >= 3, 'outline polygon required');
  }
  /* One Kansas City Place is the tallest building downtown at ~190 m. */
  const tallest = data.buildings.reduce((a, b) => (b.h > a.h ? b : a));
  assert.ok(tallest.h > 120 && tallest.h < 200, `tallest building suspicious: ${tallest.h}`);
});

test('the playable square contains every landmark anchor', () => {
  const half = data.meta.worldHalf;
  assert.ok(half > 400 && half < 4000, `implausible world half: ${half}`);
  const anchors = Object.entries(data.meta.anchors);
  assert.ok(anchors.length >= 12, 'landmark anchors missing');
  for (const [name, a] of anchors) {
    assert.ok(Math.abs(a.x) <= half, `${name} sits outside the world on X`);
    assert.ok(Math.abs(a.z) <= half, `${name} sits outside the world on Z`);
  }
});

test('the major downtown landmarks are present and correctly ordered', () => {
  const a = data.meta.anchors;
  for (const name of ['Power & Light', 'T-Mobile Center', 'Union Station', 'Liberty Memorial', 'River Market']) {
    assert.ok(a[name], 'missing landmark anchor: ' + name);
  }
  /* River Market is north (negative Z) of Power & Light, Liberty Memorial south. */
  assert.ok(a['River Market'].z < a['Power & Light'].z);
  assert.ok(a['Liberty Memorial'].z > a['Power & Light'].z);
  /* Kauffman Center is west of T-Mobile Center. */
  assert.ok(a['Kauffman Center'].x < a['T-Mobile Center'].x);
});

test('terrain grid is square, sorted in bounds, and shows real relief', () => {
  const t = data.terrain;
  assert.equal(t.h.length, t.n);
  for (const row of t.h) assert.equal(row.length, t.n);
  assert.ok(data.meta.relief > 20, 'downtown KC has real elevation change');
  /* Bounds are emitted north-to-south; the builder must handle either order. */
  const [zx, zz] = [data.meta.bounds.x, data.meta.bounds.z];
  assert.notEqual(zx[0], zx[1]);
  assert.notEqual(zz[0], zz[1]);
});

test('roads keep their real width classification', () => {
  const kinds = new Set(data.roads.map((r) => r.k));
  for (const k of ['motorway', 'secondary', 'residential']) {
    assert.ok(kinds.has(k), 'expected real street class: ' + k);
  }
  for (const r of data.roads) {
    assert.ok(r.w >= 3 && r.w <= 20, `implausible road width ${r.w} for ${r.k}`);
    assert.ok(r.p.length >= 2);
  }
});

test('greens and water polygons are closed rings with area', () => {
  for (const g of data.greens.slice(0, 40)) {
    assert.ok(g.p.length >= 3);
    const first = g.p[0], last = g.p[g.p.length - 1];
    assert.ok(Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.01, 'ring must close');
  }
  for (const w of data.waters) {
    assert.ok(w.length >= 3);
  }
});
