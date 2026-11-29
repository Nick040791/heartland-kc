'use strict';

/* Downtown KC is ~3.2 km across, so the city is merged into square chunks that
   can be hidden by distance or by a campaign act's footprint. These tests pin
   the behaviour the game loop and the act scripts depend on. */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/world.js'), 'utf8');

/* Pull the chunk streaming API out of the real city builder. */
const start = source.indexOf('  city.updateChunks = function (px, pz, viewDist) {');
assert.ok(start > 0, 'chunk streaming API must exist');
const endMarker = source.indexOf('\n  };\n', source.indexOf('  city.stats = function () {', start));
assert.ok(endMarker > start, 'chunk streaming API must be closed');
const code = source.slice(start, endMarker + '\n  };\n'.length);

function makeCity(chunkPositions, opts = {}) {
  const chunks = chunkPositions.map(([cx, cz], i) => ({
    key: cx + ',' + cz,
    cx, cz,
    radius: 156,
    meshes: [{ visible: true, id: i * 2 }, { visible: true, id: i * 2 + 1 }],
    visible: undefined
  }));
  const city = { chunks, chunkView: 900, chunkFilter: null };
  const ctx = { city, chunkList: chunks, chunkView: 900, Math };
  vm.createContext(ctx);
  // Bind the extracted block's free variables to the fake city.
  vm.runInContext(
    'const chunkList = city.chunks; const chunkView = 900;' + code,
    ctx
  );
  return { city, ctx };
}

test('chunks outside the view distance are hidden', () => {
  const { city, ctx } = makeCity([[0, 0], [1000, 0], [5000, 0]]);
  vm.runInContext('city.updateChunks(0, 0, 900)', ctx);
  assert.equal(city.chunks[0].visible, true, 'nearby chunk stays drawn');
  assert.equal(city.chunks[1].visible, true, 'chunk inside range stays drawn');
  assert.equal(city.chunks[2].visible, false, 'far chunk is skipped');
  /* Visibility must reach the individual merged meshes. */
  assert.equal(city.chunks[2].meshes[0].visible, false);
  assert.equal(city.chunks[0].meshes[0].visible, true);
});

test('an act focus restricts the city to its own footprint', () => {
  const { city, ctx } = makeCity([[0, 0], [700, 0], [900, 0], [-900, 0]]);
  ctx.city.setAreaFocus({ x: 0, z: 0, radius: 260 });
  assert.equal(city.chunks[0].visible, true, 'the act area is drawn');
  assert.equal(city.chunks[1].visible, false, 'chunks outside the act footprint are skipped');
  assert.equal(city.chunks[2].visible, false);

  /* Clearing the focus restores normal distance streaming. */
  ctx.city.setAreaFocus(null);
  assert.equal(city.chunkFilter, null);
  assert.equal(city.chunks[1].visible, true);
});

test('act focus defaults to a sane radius and reports stats', () => {
  const { city, ctx } = makeCity([[0, 0], [3000, 0]]);
  ctx.city.setAreaFocus({ x: 0, z: 0 });
  assert.ok(city.chunkFilter.radius > 0, 'a default radius is applied');
  const stats = ctx.city.stats();
  assert.equal(stats.chunks, 2);
  assert.equal(stats.chunkMeshes, 4);
  assert.ok(stats.visibleChunks >= 1 && stats.visibleChunks <= 2);
});

test('the real city builder creates chunks and exposes the streaming API', () => {
  /* The builder itself is too heavy to execute here, but its contract can be
     checked from the source: chunked merge, updateChunks, setAreaFocus. */
  assert.match(source, /const CHUNK = \d+;/);
  assert.match(source, /city\.chunks = chunkList;/);
  assert.match(source, /city\.updateChunks = function/);
  assert.match(source, /city\.setAreaFocus = function/);
  /* Chunk meshes must not auto-update matrices: they never move. */
  assert.match(source, /matrixAutoUpdate = false/);
});
