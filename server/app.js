import { playbackTiming } from '../extension/playback-timing.js';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, createHash, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { WebSocketServer, WebSocket } from 'ws';
import { musicItem, safeImage, verifyMusicArtwork } from '../extension/shared.js';
import { readFileSync } from 'node:fs';
import { reactionRoute } from './reactions.js';
import { activeRoomExpression, joinedRoomsSql, roomSummary, roomRoute } from './rooms.js';
import packageInfo from '../package.json' with { type: 'json' };

const scrypt = promisify(scryptCallback);
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const hashToken = token => createHash('sha256').update(token).digest('hex');
const nameOf = value => String(value || '').trim().slice(0, 30);
function validateMusic(value) {
  try { return musicItem(value); } catch (error) { fail(400, error.message); }
}

async function passwordHash(password) {
  if (!password) return null;
  if (typeof password !== 'string' || password.length < 8 || password.length > 64 || !password.trim()) fail(400, '비밀번호는 8~64자로 입력해 주세요.');
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, 64);
  return `${salt}:${key.toString('hex')}`;
}
async function passwordMatches(password, stored) {
  if (!stored) return true;
  if (typeof password !== 'string' || password.length > 64) return false;
  const [salt, encoded] = stored.split(':');
  const key = await scrypt(password, salt, 64);
  return timingSafeEqual(key, Buffer.from(encoded, 'hex'));
}

async function bodyOf(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 512_000) fail(413, '요청이 너무 큽니다.');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, '요청 형식을 확인해 주세요.');
    return body;
  }
  catch { fail(400, '요청 형식을 확인해 주세요.'); }
}

export function createApp({ database = ':memory:', extensionIds = [], clock = Date.now } = {}) {
  const db = new DatabaseSync(database);
  db.exec(`PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, avatar TEXT NOT NULL DEFAULT '', share_playback INTEGER NOT NULL DEFAULT 1, share_activity INTEGER NOT NULL DEFAULT 1, last_active INTEGER);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, password_hash TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS members (room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE, user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE, joined_at INTEGER NOT NULL, PRIMARY KEY(room_id, user_id));
    CREATE TABLE IF NOT EXISTS playback (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, item TEXT, state TEXT NOT NULL, received_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS recommendations (id TEXT PRIMARY KEY, room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL, sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, item TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS requests (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, key TEXT NOT NULL, result_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(user_id, key));
    CREATE INDEX IF NOT EXISTS recommendations_room ON recommendations(room_id, sender_id, active, created_at);`);
  db.exec(readFileSync(new URL('../hosting/sharflower-api/drizzle/0001_reactions.sql', import.meta.url), 'utf8').replaceAll('CREATE TABLE ', 'CREATE TABLE IF NOT EXISTS ').replaceAll('CREATE INDEX ', 'CREATE INDEX IF NOT EXISTS '));
  if (!db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'room_revision'").get()) {
    db.exec('BEGIN IMMEDIATE');
    try { db.exec(readFileSync(new URL('../hosting/sharflower-api/drizzle/0002_multiple_rooms.sql', import.meta.url), 'utf8')); db.exec('COMMIT'); }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  if (!db.prepare("SELECT 1 FROM pragma_table_info('playback') WHERE name = 'timing'").get()) db.exec(readFileSync(new URL('../hosting/sharflower-api/drizzle/0003_playback_timing.sql', import.meta.url), 'utf8'));
  const one = (sql, ...params) => db.prepare(sql).get(...params);
  const all = (sql, ...params) => db.prepare(sql).all(...params);
  const run = (sql, ...params) => db.prepare(sql).run(...params);
  const sockets = new Map();
  const limits = new Map();
  let closing = false;
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function throttle(key, max = 90, period = 60_000) {
    const now = clock();
    let counter = limits.get(key);
    if (!counter || counter.until <= now) { counter = { count: 0, until: now + period }; limits.set(key, counter); }
    if (++counter.count > max) fail(429, '잠시 후 다시 시도해 주세요.');
  }
  function originAllowed(origin) {
    if (!origin) return true; // Authenticated CLI/native clients do not send Origin.
    if (/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return !extensionIds.length || extensionIds.includes(origin.slice(19));
    try { const u = new URL(origin); return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname); }
    catch { return false; }
  }
  function authenticate(token) {
    if (typeof token !== 'string' || token.length !== 64) fail(401, '다시 연결해 주세요.');
    const session = one('SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?', hashToken(token), clock());
    if (!session) fail(401, '연결 정보가 만료되었습니다. 다시 연결해 주세요.');
    return session;
  }
  const currentRoom = userId => one(`SELECT r.* FROM rooms r JOIN users u ON u.id = ? WHERE r.id = ${activeRoomExpression('u.id')}`, userId);
  const memberIds = roomId => all('SELECT user_id FROM members WHERE room_id = ?', roomId).map(row => row.user_id);
  const online = userId => [...(sockets.get(userId) || [])].some(ws => ws.readyState === WebSocket.OPEN && ws.seenAt > clock() - 65_000);
  const recommendation = row => row ? { id: row.id, roomId: row.room_id, senderId: row.sender_id, item: JSON.parse(row.item), createdAt: row.created_at } : null;
  function member(user, roomId = null, self = false) {
    const playback = one('SELECT * FROM playback WHERE user_id = ?', user.id);
    const storedTrack = playback?.item ? JSON.parse(playback.item) : null;
    const localVisible = storedTrack?.platform !== 'atelier' || playback.received_at > clock() - 65_000 && (self || online(user.id));
    const joined = roomId && one('SELECT joined_at FROM members WHERE room_id = ? AND user_id = ?', roomId, user.id);
    return {
      ...(self ? { receivedReactionVersion: one('SELECT COALESCE(MAX(seq), 0) AS version FROM reactions WHERE recipient_id = ?', user.id).version } : {}),
      id: user.id, displayName: user.name, avatarUrl: user.avatar,
      online: online(user.id), joinedAt: joined?.joined_at || 0,
      lastActiveAt: user.share_activity || self ? user.last_active : null,
      sharePlayback: Boolean(user.share_playback), shareLastActive: Boolean(user.share_activity),
      playback: user.share_playback && playback ? { track: localVisible ? storedTrack : null,
        state: localVisible && playback.received_at > clock() - 65_000 ? playback.state : 'unknown', receivedAt: playback.received_at, timing: localVisible && playback.timing ? JSON.parse(playback.timing) : null } : null,
      recommendation: roomId ? recommendation(one('SELECT * FROM recommendations WHERE room_id = ? AND sender_id = ? AND active = 1 ORDER BY created_at DESC LIMIT 1', roomId, user.id)) : null
    };
  }
  function snapshot(userId) {
    const user = one('SELECT * FROM users WHERE id = ?', userId);
    if (!user) return null;
    const room = currentRoom(userId);
    const rooms = all(joinedRoomsSql, userId).map(roomSummary);
    return { rooms, roomRevision: user.room_revision, self: member(user, room?.id, true),
      room: room ? { reactionCursor: one('SELECT COALESCE(MAX(seq), 0) AS cursor FROM reactions WHERE room_id = ?', room.id).cursor, id: room.id, code: room.code, name: room.name, ownerId: room.owner_id, hasPassword: Boolean(room.password_hash), createdAt: room.created_at } : null,
      members: room ? all('SELECT users.* FROM users JOIN members ON members.user_id = users.id WHERE members.room_id = ? ORDER BY members.joined_at', room.id).map(u => member(u, room.id)) : [],
      serverTime: clock() };
  }
  function sendState(userId) {
    const data = JSON.stringify({ type: 'snapshot', data: snapshot(userId) });
    for (const ws of sockets.get(userId) || []) if (ws.readyState === WebSocket.OPEN) ws.send(data);
  }
  function broadcast(ids) { for (const id of new Set(ids)) sendState(id); }
  const notify = userId => broadcast([userId, ...all('SELECT DISTINCT peers.user_id FROM members own JOIN members peers ON peers.room_id = own.room_id WHERE own.user_id = ?', userId).map(row => row.user_id)]);
  function requestKey(userId, body, prefix) {
    if (typeof body.requestId !== 'string' || !/^[\w-]{8,80}$/.test(body.requestId)) fail(400, '요청 식별자가 필요합니다.');
    const key = `${prefix}:${body.requestId}`;
    return { key, previous: one('SELECT result_id FROM requests WHERE user_id = ? AND key = ?', userId, key)?.result_id };
  }
  function remember(userId, key, id) { run('INSERT INTO requests VALUES (?, ?, ?, ?)', userId, key, id, clock()); }

  const assets = new Map([
    ['/', ['preview/index.html', 'text/html']], ['/preview', ['preview/index.html', 'text/html']],
    ['/preview.js', ['preview/preview.js', 'text/javascript']], ['/preview.css', ['preview/preview.css', 'text/css']],
    ['/i18n.js', ['extension/i18n.js', 'text/javascript']],
    ['/overlay.js', ['extension/overlay.js', 'text/javascript']]
  ]);
  const server = http.createServer(async (req, res) => {
    const json = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data)); };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      if (!originAllowed(req.headers.origin)) fail(403, '허용되지 않은 요청 출처입니다.');
      if (req.headers.origin) { res.setHeader('Access-Control-Allow-Origin', req.headers.origin); res.setHeader('Vary', 'Origin'); }
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS' });
        return res.end();
      }
      const url = new URL(req.url, 'http://localhost'), path = url.pathname;
      const reactionPost = req.method === 'POST' && path === '/v1/reactions';
      if (req.method === 'GET' && path === '/health') return json(200, { ok: true, service: 'sharflower', version: packageInfo.version, playbackTiming: true, atelierNativeProtocol: 1, platforms: ['youtube-music', 'spotify', 'apple-music', 'atelier'] });
      if (req.method === 'GET' && assets.has(path)) {
        const [file, mime] = assets.get(path);
        res.writeHead(200, { 'Content-Type': `${mime}; charset=utf-8`, 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; object-src 'none'; base-uri 'none'" });
        return res.end(await readFile(new URL(`../${file}`, import.meta.url)));
      }
      if (!reactionPost) throttle(`ip:${req.socket.remoteAddress}`, 180);
      const body = ['POST', 'PATCH'].includes(req.method) ? await bodyOf(req) : {};
      if (req.method === 'POST' && path === '/v1/session') {
        throttle(`session:${req.socket.remoteAddress}`, 10);
        const id = randomUUID(); const token = randomBytes(32).toString('hex');
        transaction(() => {
          run('INSERT INTO users (id, name, share_playback) VALUES (?, ?, 1)', id, nameOf(body.displayName) || '나');
          run('INSERT INTO sessions VALUES (?, ?, ?)', hashToken(token), id, clock() + 30 * 24 * 3600_000);
        });
        return json(201, { token, state: snapshot(id) });
      }
      const token = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
      const { user_id: userId } = authenticate(token);
      if (!reactionPost) throttle(`user:${userId}`);
      else throttle(`reaction-ip:${req.socket.remoteAddress}`, 1200);
      const reaction = await reactionRoute({ url, method: req.method, body, userId, one, all, run, throttle, now: clock(), newId: randomUUID, emit(event) {
        const data = JSON.stringify({ type: 'reaction', data: event });
        for (const id of memberIds(event.roomId)) for (const ws of sockets.get(id) || []) if (ws.readyState === WebSocket.OPEN) ws.send(data);
      } });
      if (reaction) return json(reaction.status, reaction.data);
      if (req.method === 'GET' && path === '/v1/state') return json(200, snapshot(userId));
      if (req.method === 'PATCH' && path === '/v1/me') {
        const user = one('SELECT * FROM users WHERE id = ?', userId);
        if (body.displayName !== undefined && !nameOf(body.displayName)) fail(400, '이름을 입력해 주세요.');
        const share = typeof body.sharePlayback === 'boolean' ? +body.sharePlayback : user.share_playback;
        run('UPDATE users SET name = ?, avatar = ?, share_playback = ?, share_activity = ?, last_active = ? WHERE id = ?',
          body.displayName === undefined ? user.name : nameOf(body.displayName),
          body.avatarUrl === undefined ? user.avatar : safeImage(body.avatarUrl, true), share,
          typeof body.shareLastActive === 'boolean' ? +body.shareLastActive : user.share_activity, clock(), userId);
        if (!share) run('DELETE FROM playback WHERE user_id = ?', userId);
        notify(userId); return json(200, snapshot(userId));
      }
      if (req.method === 'DELETE' && path === '/v1/me') {
        const ids = all('SELECT DISTINCT peers.user_id FROM members own JOIN members peers ON peers.room_id = own.room_id WHERE own.user_id = ?', userId).map(row => row.user_id);
        run("UPDATE reactions SET sender_name = '탈퇴한 사용자' WHERE sender_id = ?", userId);
        run('DELETE FROM users WHERE id = ?', userId);
        for (const ws of sockets.get(userId) || []) ws.close(4001, 'Account removed');
        broadcast(ids.filter(id => id !== userId)); return json(200, { ok: true });
      }
      const roomResult = await roomRoute({ path, method: req.method, body, userId, one, all, run,
        stmt: (sql, ...params) => ({ sql, params }), batch: statements => transaction(() => statements.map(s => run(s.sql, ...s.params))),
        snapshot, now: clock(), newId: randomUUID, newCode: () => randomBytes(6).toString('hex').toUpperCase(), passwordHash, passwordMatches, throttle, emit: broadcast });
      if (roomResult) return json(roomResult.status, roomResult.data);
      if (req.method === 'POST' && path === '/v1/playback') {
        const user = one('SELECT * FROM users WHERE id = ?', userId);
        if (!user.share_playback) { run('DELETE FROM playback WHERE user_id = ?', userId); return json(200, { ok: true }); }
        if (!['playing', 'paused', 'stopped', 'unknown'].includes(body.state)) fail(400, '재생 상태를 확인해 주세요.');
        const previous = one('SELECT item, state FROM playback WHERE user_id = ?', userId);
        let item = previous?.item || null;
        if (body.track && (body.state === 'playing' || body.updateTitle === true || body.updateMetadata === true)) {
          const track = await verifyMusicArtwork(validateMusic(body.track));
          if (body.state === 'playing' || body.state === 'paused' && body.updateMetadata === true && track.platform === 'atelier') item = JSON.stringify(track);
          else if (item && body.updateTitle === true) {
            const last = JSON.parse(item);
            // Language changes can rename the last played song without replacing it with an unplayed selection.
            if (last.sourceUrl === track.sourceUrl) item = JSON.stringify({ ...last, title: track.title });
          }
        }
        if (item && JSON.parse(item).platform === 'atelier' && (!['playing','paused'].includes(body.state) || !body.track || musicItem(body.track).platform !== 'atelier')) item = null;
        const timing = playbackTiming(body.timing);
        const boundTiming = timing && body.track && item && validateMusic(body.track).sourceUrl === JSON.parse(item).sourceUrl ? JSON.stringify(timing) : null;
        run('INSERT INTO playback (user_id, item, state, received_at, timing) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET item = excluded.item, state = excluded.state, received_at = excluded.received_at, timing = excluded.timing', userId, item, body.state, clock(), boundTiming);
        if (body.state === 'playing' || (['paused', 'stopped'].includes(body.state) && previous?.state !== body.state)) run('UPDATE users SET last_active = ? WHERE id = ?', clock(), userId);
        notify(userId); return json(200, { ok: true });
      }
      if (req.method === 'POST' && path === '/v1/recommendations') {
        const { key, previous } = requestKey(userId, body, 'recommendation');
        if (previous) return json(200, { id: previous });
        if ('recipientIds' in body || 'recipientId' in body) fail(400, '추천은 방 전체에 공유됩니다.');
        const room = currentRoom(userId);
        if (!room) fail(409, '먼저 방을 만들거나 참여해 주세요.');
        if (body.roomId !== undefined && body.roomId !== room.id) fail(409, '선택한 방이 변경되었습니다.');
        const item = validateMusic(body.item);
        if (item.platform === 'atelier') fail(400, 'atelier 로컬 곡은 추천 링크로 사용할 수 없어요.');
        const id = randomUUID();
        transaction(() => {
          run('UPDATE recommendations SET active = 0 WHERE room_id = ? AND sender_id = ?', room.id, userId);
          run('INSERT INTO recommendations VALUES (?, ?, ?, ?, 1, ?)', id, room.id, userId, JSON.stringify(item), clock());
          run('UPDATE users SET last_active = ? WHERE id = ?', clock(), userId); remember(userId, key, id);
        });
        notify(userId); return json(201, { id });
      }
      if (req.method === 'DELETE' && path.startsWith('/v1/recommendations/')) {
        run('UPDATE recommendations SET active = 0 WHERE id = ? AND sender_id = ?', path.slice(20), userId);
        notify(userId); return json(200, { ok: true });
      }
      if (req.method === 'GET' && path.startsWith('/v1/profiles/')) {
        const id = path.slice(13); const room = currentRoom(userId);
        if (id !== userId && (!room || !one('SELECT user_id FROM members WHERE room_id = ? AND user_id = ?', room.id, id))) fail(403, '같은 방의 프로필만 볼 수 있습니다.');
        const user = one('SELECT * FROM users WHERE id = ?', id);
        if (!user) fail(404, '프로필을 찾을 수 없습니다.');
        const history = id === userId ? all('SELECT * FROM recommendations WHERE sender_id = ? ORDER BY created_at DESC LIMIT 100', id) :
          all('SELECT * FROM recommendations WHERE sender_id = ? AND room_id = ? ORDER BY created_at DESC LIMIT 100', id, room.id);
        return json(200, { user: member(user, room?.id, id === userId), history: history.map(recommendation) });
      }
      fail(404, '요청한 기능을 찾을 수 없습니다.');
    } catch (error) { json(error.status || 500, { error: error.status ? error.message : '서버에서 요청을 처리하지 못했습니다.' }); }
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false });
  server.on('upgrade', (req, socket, head) => {
    try {
      if (new URL(req.url, 'http://localhost').pathname !== '/realtime' || !originAllowed(req.headers.origin)) throw new Error();
      throttle(`ws:${req.socket.remoteAddress}`, 30);
      wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws));
    } catch { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); }
  });
  wss.on('connection', ws => {
    const authTimer = setTimeout(() => ws.close(4001, 'Authentication required'), 5000);
    ws.on('error', () => {});
    ws.on('message', raw => {
      try {
        const message = JSON.parse(raw.toString());
        if (!ws.userId) {
          if (message.type !== 'auth') throw new Error();
          const session = authenticate(message.token); ws.userId = session.user_id; ws.expiresAt = session.expires_at;
          ws.seenAt = clock(); clearTimeout(authTimer);
          if (!sockets.has(ws.userId)) sockets.set(ws.userId, new Set());
          sockets.get(ws.userId).add(ws); notify(ws.userId);
        } else if (message.type === 'ping') {
          if (ws.expiresAt <= clock()) return ws.close(4001, 'Session expired');
          ws.seenAt = clock(); ws.send(JSON.stringify({ type: 'pong', serverTime: clock() }));
        } else throw new Error();
      } catch { ws.close(4001, 'Invalid session or message'); }
    });
    ws.on('close', () => {
      clearTimeout(authTimer);
      if (ws.userId) {
        sockets.get(ws.userId)?.delete(ws);
        if (!sockets.get(ws.userId)?.size) sockets.delete(ws.userId);
        if (!closing) notify(ws.userId);
      }
    });
  });
  const timer = setInterval(() => {
    for (const connections of sockets.values()) for (const ws of connections) {
      if (ws.seenAt <= clock() - 65_000) ws.terminate(); else sendState(ws.userId);
    }
    for (const [key, limit] of limits) if (limit.until <= clock()) limits.delete(key);
    run('DELETE FROM requests WHERE created_at < ?', clock() - 7 * 24 * 3600_000);
  }, 20_000);
  timer.unref();
  return { server, db, snapshot,
    async close() {
      closing = true; clearInterval(timer);
      for (const ws of wss.clients) ws.terminate();
      await new Promise(resolve => wss.close(resolve));
      await new Promise(resolve => server.close(resolve)); db.close();
    }
  };
}
