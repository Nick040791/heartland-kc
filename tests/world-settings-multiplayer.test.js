'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/multiplayer.js'), 'utf8');
const code = source.slice(source.indexOf('  class MultiplayerManager {'), source.indexOf('  KC.multiplayer = new MultiplayerManager();'));

function manager(host) {
  const settings = { dayNightMode: 'NIGHT', startTimeMinutes: 0, weatherMode: 'SNOW' };
  const ctx = {
    window: { POLYGONE: { worldSettings: settings } },
    KC: {
      clamp: (v, min, max) => Math.max(min, Math.min(max, v)),
      buildCustomPersonMesh: () => ({ group: { position: { set() {} } } })
    },
    performance: { now: () => 1 }
  };
  vm.createContext(ctx);
  vm.runInContext(code + '\nthis.Manager = MultiplayerManager;', ctx);
  const mp = Object.create(ctx.Manager.prototype);
  Object.assign(mp, {
    clientId: 'host', roomCode: 'ROOM', sessionHost: host, session: null,
    peers: new Map(), scene: { add() {} },
    _publishSession() {}, _notify() {}, updateSessionUI() {}
  });
  const messages = [];
  mp._send = message => messages.push(message);
  return { mp, messages, settings };
}

test('host sends the match environment to late joiners and new state peers', () => {
  const { mp, messages, settings } = manager(true);
  mp._onMessage({ type: 'join', id: 'guest', room: 'ROOM', char: { callsign: 'guest' } });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, 'world_settings');
  assert.equal(messages[0].settings, settings);
  mp._onMessage({ type: 'state', id: 'late-peer', room: 'ROOM', char: { callsign: 'late' } });
  assert.equal(messages.length, 2);
});

test('joining clients do not respond with their own environment', () => {
  const { mp, messages } = manager(false);
  mp._onMessage({ type: 'join', id: 'peer', room: 'ROOM', char: { callsign: 'peer' } });
  assert.equal(messages.length, 0);
});
