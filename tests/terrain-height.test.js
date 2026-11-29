'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/world.js'), 'utf8');
/* Two terrain implementations now exist: the legacy synthetic grid and the
   real Downtown KC heightfield. This suite covers the legacy triangle-accurate
   sampling, so slice from the *last* (legacy) occurrence of the block. */
const marker = '  city.getTerrainHeight =';
const start = source.lastIndexOf(marker);
const end = source.indexOf('  const ground = new THREE.Mesh(terrainGeo', start);
const code = source.slice(start, end);

test('terrain height follows each rendered triangle and remains flat outside the mesh', () => {
  const heights = new Float32Array(77 * 97);
  heights[0] = 0;
  heights[1] = 2;
  heights[77] = 4;
  heights[78] = 8;
  const ctx = { city: {}, tPos: { getY: i => heights[i] } };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const sample = (fx, fz) => ctx.city.getTerrainHeight(-158 + fx * 580 / 76, -380 + fz * 760 / 96);
  assert.ok(Math.abs(sample(0.25, 0.25) - 1.5) < 1e-9);
  assert.ok(Math.abs(sample(0.75, 0.75) - 5.5) < 1e-9);
  assert.equal(ctx.city.getTerrainHeight(-200, 0), 0);
});
