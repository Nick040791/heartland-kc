'use strict';

/* ============================================================
   polyGONE — Zero-Dependency HTTP + WebSocket Multiplayer Server
   Serves the game and hosts real-time multiplayer session rooms
   and proximity voice chat relay at ws://localhost:8080/ws
   ============================================================ */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = parseInt(process.env.PORT || '8080', 10);
const ROOT = __dirname;

function getLanAddresses() {
  const out = [];
  try {
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
      for (const net of nets[name] || []) {
        if ((net.family === 'IPv4' || net.family === 4) && !net.internal) {
          out.push(net.address);
        }
      }
    }
  } catch (e) {}
  return out;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav'
};

const clients = new Set();
const sessions = new Map();

const VALID_MP_MODES = new Set(['tdm', 'ctf', 'conquest', 'base_defense']);

function cleanSession(session, room) {
  if (!session || typeof session !== 'object') return null;
  const mode = session.mode === 'bf' ? 'bf' : session.mode === 'gtb' ? 'gtb' : null;
  const name = typeof session.name === 'string' ? session.name.trim().slice(0, 32) : '';
  if (!mode || !name || !room) return null;
  const blue = Math.max(0, Number(session.teams && session.teams.blue) || 0);
  const red = Math.max(0, Number(session.teams && session.teams.red) || 0);
  const map = typeof session.map === 'string' ? session.map.slice(0, 24) : null;
  const mpMode = VALID_MP_MODES.has(session.mpMode) ? session.mpMode : 'conquest';
  return {
    room,
    name,
    mode,
    mpMode,
    map,
    ownerId: String(session.ownerId || '').slice(0, 48),
    host: String(session.host || 'PLAYER').slice(0, 14),
    teams: { blue, red },
    updatedAt: Date.now()
  };
}

function broadcastRoom(room, payload, except = null) {
  const frame = encodeWsFrame(JSON.stringify(payload));
  for (const other of clients) {
    if (other !== except && other.room === room && !other.socket.destroyed) {
      other.socket.write(frame);
    }
  }
}

function removeSessionForClient(client) {
  const session = sessions.get(client.room);
  if (session && client.id && session.ownerId === client.id) {
    sessions.delete(client.room);
    broadcastRoom(client.room, { type: 'session_end', room: client.room, id: client.id }, client);
  }
}

function removeClient(client) {
  if (client.removed) return;
  client.removed = true;
  clients.delete(client);
  if (client.id) {
    broadcastRoom(client.room, {
      type: 'leave',
      room: client.room,
      id: client.id,
      char: client.char
    }, client);
  }
  removeSessionForClient(client);
}

const server = http.createServer((req, res) => {
  const requestUrl = new URL(req.url || '/', 'http://localhost');
  const urlPath = requestUrl.pathname;
  if (urlPath === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('OK');
    return;
  }
  if (urlPath === '/api/sessions') {
    const now = Date.now();
    for (const [room, session] of sessions.entries()) {
      const hasClients = Array.from(clients).some((client) => client.room === room && !client.removed);
      if (!hasClients || now - session.updatedAt > 25000) sessions.delete(room);
    }
    const mode = requestUrl.searchParams.get('mode');
    const active = Array.from(sessions.values())
      .filter((session) => !mode || session.mode === mode)
      .map((session) => ({
        room: session.room,
        name: session.name,
        mode: session.mode,
        mpMode: session.mpMode || 'conquest',
        map: session.map || null,
        host: session.host,
        ownerId: session.ownerId,
        teams: session.teams,
        players: Math.max(1, Array.from(clients).filter((client) => client.room === session.room && !client.removed).length),
        updatedAt: session.updatedAt
      }));
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify({ sessions: active }));
    return;
  }
  if (urlPath === '/api/host-info') {
    const rooms = {};
    for (const c of clients) {
      rooms[c.room] = (rooms[c.room] || 0) + 1;
    }
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(JSON.stringify({
      port: PORT,
      lanIps: getLanAddresses(),
      onlinePlayers: clients.size,
      rooms
    }));
    return;
  }
  const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const fullPath = path.resolve(ROOT, relPath);
  if (!fullPath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(fullPath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

function encodeWsFrame(str) {
  const payload = Buffer.from(str, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function parseWsFrames(buffer, onMessage, onClose) {
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const byte0 = buffer[offset];
    const byte1 = buffer[offset + 1];
    const opcode = byte0 & 0x0f;
    if (opcode === 0x08) {
      onClose();
      return buffer.length;
    }
    const masked = (byte1 & 0x80) !== 0;
    let len = byte1 & 0x7f;
    let headerLen = 2;
    if (len === 126) {
      if (offset + 4 > buffer.length) break;
      len = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (len === 127) {
      if (offset + 10 > buffer.length) break;
      len = Number(buffer.readBigUInt64BE(offset + 2));
      headerLen = 10;
    }
    const maskLen = masked ? 4 : 0;
    if (offset + headerLen + maskLen + len > buffer.length) break;
    const payloadStart = offset + headerLen + maskLen;
    const payload = Buffer.alloc(len);
    if (masked) {
      const mask = buffer.subarray(offset + headerLen, payloadStart);
      for (let i = 0; i < len; i++) {
        payload[i] = buffer[payloadStart + i] ^ mask[i & 3];
      }
    } else {
      buffer.copy(payload, 0, payloadStart, payloadStart + len);
    }
    if (opcode === 0x01) {
      onMessage(payload.toString('utf8'));
    }
    offset = payloadStart + len;
  }
  return offset;
}

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');

  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );

  const u = new URL(req.url || '/ws', 'http://localhost');
  const client = {
    socket,
    room: (u.searchParams.get('room') || 'POLYGONE-26').toUpperCase(),
    id: '',
    char: null,
    buf: Buffer.alloc(0)
  };
  clients.add(client);

  socket.on('data', (chunk) => {
    client.buf = Buffer.concat([client.buf, chunk]);
    const consumed = parseWsFrames(
      client.buf,
      (msgStr) => {
        try {
          const parsed = JSON.parse(msgStr);
          if (parsed.room) client.room = String(parsed.room).toUpperCase();
          if (parsed.id) client.id = String(parsed.id).slice(0, 48);
          if (parsed.char && typeof parsed.char === 'object') client.char = parsed.char;

          if (parsed.type === 'session_create' || parsed.type === 'session_heartbeat') {
            const session = cleanSession({ ...parsed.session, ownerId: client.id }, client.room);
            if (session && (!sessions.has(client.room) || sessions.get(client.room).ownerId === client.id)) {
              sessions.set(client.room, session);
            }
          } else if (parsed.type === 'session_end') {
            removeSessionForClient(client);
          }
          broadcastRoom(client.room, parsed, client);
        } catch (e) {}
      },
      () => {
        removeClient(client);
        socket.end();
      }
    );
    client.buf = client.buf.subarray(consumed);
  });

  socket.on('close', () => removeClient(client));
  socket.on('error', () => removeClient(client));
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log('============================================================');
    console.log('polyGONE Multiplayer Server Online');
    console.log('  Local Join URL : http://localhost:' + PORT + '/?room=POLYGONE-26');
    const lanIps = getLanAddresses();
    for (const ip of lanIps) {
      console.log('  LAN Join URL   : http://' + ip + ':' + PORT + '/?room=POLYGONE-26');
    }
    console.log('  Free Tunnel    : npx localtunnel --port ' + PORT);
    console.log('============================================================');
  });
}

module.exports = server;
