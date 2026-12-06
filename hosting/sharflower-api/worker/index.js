import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';

const POLL_MS = 3000, LEASE = 65_000, SESSION = 30 * 86400_000;
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const hash = value => createHash('sha256').update(value).digest('hex');
const nameOf = value => String(value || '').trim().slice(0, 30);
const derive = (password, salt) => new Promise((resolve, reject) => scrypt(password, salt, 64, (error, key) => error ? reject(error) : resolve(key)));
async function passwordHash(password) {
  if (!password) return null;
  if (typeof password !== 'string' || password.length < 8 || password.length > 64 || !password.trim()) fail(400, '비밀번호는 8~64자로 입력해 주세요.');
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(password, salt)).toString('hex')}`;
}
async function passwordMatches(password, stored) {
  if (!stored) return true;
  if (typeof password !== 'string' || password.length > 64) return false;
  const [salt, encoded] = stored.split(':');
  return timingSafeEqual(await derive(password, salt), Buffer.from(encoded, 'hex'));
}
function safeImage(value, avatar = false) {
  if (typeof value !== 'string') return '';
  if (avatar && value.length <= 128_000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) return value;
  try { const u = new URL(value); if (u.protocol === 'https:' && /(^|\.)(ytimg\.com|googleusercontent\.com|ggpht\.com)$/.test(u.hostname)) return u.href; } catch {}
  return '';
}
function musicItem(value) {
  if (!value || typeof value !== 'object') fail(400, '음악 정보를 확인해 주세요.');
  let url; try { url = new URL(value.sourceUrl); } catch { fail(400, '음악 링크를 확인해 주세요.'); }
  if (url.protocol !== 'https:' || !['music.youtube.com', 'www.youtube.com', 'youtube.com'].includes(url.hostname)) fail(400, '유튜브 뮤직 링크를 입력해 주세요.');
  const type = value.type === 'album' ? 'album' : 'track';
  if (type === 'track') {
    const id = url.searchParams.get('v');
    if (url.pathname !== '/watch' || !/^[\w-]{11}$/.test(id || '')) fail(400, '올바른 곡 링크가 아닙니다.');
    url.hostname = 'music.youtube.com'; url.search = new URLSearchParams({ v: id }).toString();
  } else if (url.hostname !== 'music.youtube.com' || !((url.pathname.startsWith('/browse/') && /^[\w-]+$/.test(url.pathname.slice(8))) || (url.pathname === '/playlist' && /^[\w-]{8,200}$/.test(url.searchParams.get('list') || '')))) fail(400, '앨범 링크를 확인해 주세요.');
  url.hash = '';
  const title = String(value.title || '').trim().slice(0, 200);
  if (!title) fail(400, '곡 또는 앨범 이름을 입력해 주세요.');
  return { type, title, artist: String(value.artist || '').trim().slice(0, 200), sourceUrl: url.href, coverUrl: safeImage(value.coverUrl) };
}
async function bodyOf(request) {
  if (Number(request.headers.get('content-length')) > 256_000) fail(413, '요청이 너무 큽니다.');
  const reader = request.body?.getReader(); if (!reader) return {};
  let size = 0; const chunks = [];
  for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 256_000) { await reader.cancel(); fail(413, '요청이 너무 큽니다.'); } chunks.push(value); }
  const bytes = new Uint8Array(size); let at = 0; for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.length; }
  try { const body = JSON.parse(new TextDecoder().decode(bytes) || '{}'); if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error(); return body; } catch { fail(400, '요청 형식을 확인해 주세요.'); }
}
const page = `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sharflower 공유 서버</title><style>*{box-sizing:border-box}body{margin:0;background:#fffcf0;color:#29281e;font:17px/1.7 system-ui,sans-serif}main{max-width:680px;margin:12vh auto;padding:32px}.mark{display:inline-grid;place-items:center;background:#ffe447;border-radius:24px;width:80px;height:80px;font-size:52px}h1{font-size:48px;letter-spacing:-2px;margin:20px 0 0}h2{font-size:22px;margin-top:44px}p{color:#6c6755}li{padding:6px 0}code{overflow-wrap:anywhere}small{display:block;margin-top:40px;color:#79725b}</style><main><span class="mark" aria-hidden="true">✳</span><h1>sharflower</h1><h2>설치 및 연결 방법</h2><ol><li>Chrome에 Sharflower 확장 프로그램을 설치해 주세요.</li><li>확장 프로그램에서 이름을 입력하고 연결하세요.</li><li>방을 만들고 친구에게 방 코드와 비밀번호를 공유하세요.</li><li>유튜브 뮤직에서 음악을 재생하세요. 재생 정보 공유는 기본으로 켜져 있으며 설정에서 끌 수 있어요.</li></ol><p>공유 서버가 준비되어 있습니다. 개인 컴퓨터에서 별도로 서버를 실행할 필요가 없습니다.</p><small>방 코드가 없는 사람에게 프로필과 음악을 공개하지 않습니다.<br>접속 정보는 각 Chrome 프로필에 저장됩니다.</small></main></html>`;
const rec = row => row ? { id: row.id, roomId: row.room_id, senderId: row.sender_id, item: JSON.parse(row.item), createdAt: row.created_at } : null;

export async function handleRequest(request, env, { now = Date.now() } = {}) {
  const url = new URL(request.url), method = request.method, path = url.pathname;
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  const json = (status, data) => new Response(JSON.stringify(data), { status, headers });
  try {
    const origin = request.headers.get('origin');
    if (origin) {
      let allowed = origin === url.origin || /^chrome-extension:\/\/[a-p]{32}$/.test(origin);
      try { const u = new URL(origin); allowed ||= u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname); } catch {}
      if (!allowed) fail(403, '허용되지 않은 요청 출처입니다.');
      headers.set('Access-Control-Allow-Origin', origin); headers.set('Vary', 'Origin');
    }
    if (method === 'OPTIONS') { headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type'); headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS'); return new Response(null, { status: 204, headers }); }
    if (method === 'GET' && path === '/') { headers.set('Content-Type', 'text/html; charset=utf-8'); headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"); return new Response(page, { headers }); }
    if (method === 'GET' && path === '/health') return json(env.DB ? 200 : 503, { ok: Boolean(env.DB), service: 'sharflower', version: '0.5.2', transport: 'polling', pollIntervalMs: POLL_MS });
    if (!path.startsWith('/v1/')) fail(404, '요청한 기능을 찾을 수 없습니다.');
    if (!env.DB) fail(503, '공유 서버를 준비하고 있습니다.');
    const db = env.DB.withSession ? env.DB.withSession('first-primary') : env.DB;
    const stmt = (sql, ...params) => db.prepare(sql).bind(...params);
    const one = (sql, ...params) => stmt(sql, ...params).first();
    const all = async (sql, ...params) => (await stmt(sql, ...params).all()).results;
    const run = (sql, ...params) => stmt(sql, ...params).run();
    async function throttle(key, max = 120) {
      const window = Math.floor(now / 60_000);
      const row = await one('INSERT INTO rate_limits VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET window = excluded.window, count = CASE WHEN rate_limits.window = excluded.window THEN rate_limits.count + 1 ELSE 1 END RETURNING count', key, window);
      if (row.count > max) fail(429, '잠시 후 다시 시도해 주세요.');
    }
    const currentRoom = id => one('SELECT rooms.* FROM rooms JOIN members ON members.room_id = rooms.id WHERE members.user_id = ?', id);
    function member(user, self = false) {
      return { id: user.id, displayName: user.name, avatarUrl: user.avatar, online: user.last_seen > now - LEASE, joinedAt: user.joined_at || 0,
        lastActiveAt: user.share_activity || self ? user.last_active : null, sharePlayback: Boolean(user.share_playback), shareLastActive: Boolean(user.share_activity),
        playback: user.share_playback && user.state ? { track: user.play_item ? JSON.parse(user.play_item) : null, state: user.received_at > now - LEASE && user.last_seen > now - LEASE ? user.state : 'unknown', receivedAt: user.received_at } : null,
        recommendation: user.rec_id ? rec({ id: user.rec_id, room_id: user.room_id, sender_id: user.id, item: user.rec_item, created_at: user.rec_at }) : null };
    }
    const memberSql = 'SELECT u.*, m.joined_at, m.room_id, p.item AS play_item, p.state, p.received_at, r.id AS rec_id, r.item AS rec_item, r.created_at AS rec_at FROM users u LEFT JOIN members m ON m.user_id = u.id LEFT JOIN playback p ON p.user_id = u.id LEFT JOIN recommendations r ON r.sender_id = u.id AND r.room_id = m.room_id AND r.active = 1';
    async function snapshot(userId) {
      const room = await currentRoom(userId);
      const rows = await all(`${memberSql} WHERE ${room ? 'm.room_id' : 'u.id'} = ? ORDER BY m.joined_at, u.id`, room?.id || userId);
      const user = rows.find(u => u.id === userId);
      if (!user) fail(401, '다시 연결해 주세요.');
      return { self: member(user, true), room: room ? { id: room.id, code: room.code, name: room.name, ownerId: room.owner_id, hasPassword: Boolean(room.password_hash), createdAt: room.created_at } : null,
        members: room ? rows.map(u => member(u)) : [], serverTime: now, transport: 'polling', pollIntervalMs: POLL_MS };
    }
    async function requestKey(userId, body, prefix) {
      if (typeof body.requestId !== 'string' || !/^[\w-]{8,80}$/.test(body.requestId)) fail(400, '요청 식별자가 필요합니다.');
      const key = `${prefix}:${body.requestId}`;
      return { key, previous: (await one('SELECT result_id FROM requests WHERE user_id = ? AND key = ?', userId, key))?.result_id };
    }
    const body = ['POST', 'PATCH'].includes(method) ? await bodyOf(request) : {};
    if (method === 'POST' && path === '/v1/session') {
      await throttle(`signup:${hash(request.headers.get('cf-connecting-ip') || 'local')}`, 10);
      const id = randomUUID(), token = randomBytes(32).toString('hex');
      await db.batch([stmt('INSERT INTO users (id, name, share_playback, last_seen) VALUES (?, ?, 1, ?)', id, nameOf(body.displayName) || '나', now), stmt('INSERT INTO sessions VALUES (?, ?, ?)', hash(token), id, now + SESSION)]);
      return json(201, { token, state: await snapshot(id) });
    }
    const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('authorization') || '')?.[1];
    if (!token) fail(401, '다시 연결해 주세요.');
    const session = await one('SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?', hash(token), now);
    if (!session) fail(401, '연결 정보가 만료되었습니다. 다시 연결해 주세요.');
    const userId = session.user_id;
    await throttle(`user:${userId}`);
    if (method === 'GET' && path === '/v1/state') return json(200, await snapshot(userId));
    if (method === 'POST' && path === '/v1/presence') {
      await db.batch([stmt('UPDATE users SET last_seen = ? WHERE id = ?', body.online === false ? 0 : now, userId), stmt('UPDATE sessions SET expires_at = ? WHERE token_hash = ?', now + SESSION, hash(token))]);
      return json(200, { ok: true });
    }
    if (method === 'PATCH' && path === '/v1/me') {
      const user = await one('SELECT * FROM users WHERE id = ?', userId);
      if (body.displayName !== undefined && !nameOf(body.displayName)) fail(400, '이름을 입력해 주세요.');
      const share = typeof body.sharePlayback === 'boolean' ? +body.sharePlayback : user.share_playback;
      const updates = [stmt('UPDATE users SET name = ?, avatar = ?, share_playback = ?, share_activity = ?, last_active = ?, last_seen = ? WHERE id = ?', body.displayName === undefined ? user.name : nameOf(body.displayName), body.avatarUrl === undefined ? user.avatar : safeImage(body.avatarUrl, true), share, typeof body.shareLastActive === 'boolean' ? +body.shareLastActive : user.share_activity, now, now, userId)];
      if (!share) updates.push(stmt('DELETE FROM playback WHERE user_id = ?', userId));
      await db.batch(updates); return json(200, await snapshot(userId));
    }
    if (method === 'DELETE' && path === '/v1/me') { await run('DELETE FROM users WHERE id = ?', userId); return json(200, { ok: true }); }
    if (method === 'POST' && path === '/v1/rooms') {
      const { key, previous } = await requestKey(userId, body, 'room');
      if (previous) return json(200, await snapshot(userId));
      if (!nameOf(body.name)) fail(400, '방 이름을 입력해 주세요.');
      if (await currentRoom(userId)) fail(409, '현재 방에서 먼저 나와 주세요.');
      const secret = await passwordHash(body.password), id = randomUUID(), code = randomBytes(6).toString('hex').toUpperCase();
      try { await db.batch([stmt('INSERT INTO rooms VALUES (?, ?, ?, ?, ?, ?)', id, code, nameOf(body.name), userId, secret, now), stmt('INSERT INTO members VALUES (?, ?, ?)', id, userId, now), stmt('INSERT INTO requests VALUES (?, ?, ?, ?)', userId, key, id, now)]); }
      catch (error) { if ((await requestKey(userId, body, 'room')).previous) return json(200, await snapshot(userId)); if (await currentRoom(userId)) fail(409, '현재 방에서 먼저 나와 주세요.'); throw error; }
      return json(201, await snapshot(userId));
    }
    if (method === 'POST' && path === '/v1/rooms/join') {
      await throttle(`join:${userId}`, 8);
      const room = await one('SELECT * FROM rooms WHERE code = ?', String(body.code || '').trim().toUpperCase());
      if (!room || !await passwordMatches(body.password, room.password_hash)) fail(403, '방 코드 또는 비밀번호를 확인해 주세요.');
      const current = await currentRoom(userId);
      if (current?.id === room.id) return json(200, await snapshot(userId));
      if (current) fail(409, '현재 방에서 먼저 나와 주세요.');
      const result = await run('INSERT INTO members SELECT id, ?, ? FROM rooms WHERE id = ? AND password_hash IS ? AND (SELECT count(*) FROM members WHERE room_id = ?) < 50 AND NOT EXISTS (SELECT 1 FROM members WHERE user_id = ?)', userId, now, room.id, room.password_hash, room.id, userId);
      if (!result.meta.changes) fail(409, '방이 변경되었거나 정원이 찼습니다. 다시 시도해 주세요.');
      return json(200, await snapshot(userId));
    }
    if (method === 'POST' && path === '/v1/rooms/leave') {
      await db.batch([stmt('DELETE FROM rooms WHERE owner_id = ?', userId), stmt('DELETE FROM members WHERE user_id = ?', userId)]);
      return json(200, await snapshot(userId));
    }
    if (method === 'PATCH' && path === '/v1/rooms/current') {
      const room = await currentRoom(userId);
      if (!room || room.owner_id !== userId) fail(403, '방장만 변경할 수 있습니다.');
      const secret = body.password === undefined ? room.password_hash : await passwordHash(body.password);
      const result = await run('UPDATE rooms SET password_hash = ? WHERE id = ? AND owner_id = ?', secret, room.id, userId);
      if (!result.meta.changes) fail(409, '방 상태가 변경되었습니다.');
      return json(200, await snapshot(userId));
    }
    if (method === 'POST' && path === '/v1/playback') {
      const user = await one('SELECT * FROM users WHERE id = ?', userId);
      if (!user.share_playback) { await run('DELETE FROM playback WHERE user_id = ?', userId); return json(200, { ok: true }); }
      if (!['playing', 'paused', 'stopped', 'unknown'].includes(body.state)) fail(400, '재생 상태를 확인해 주세요.');
      const previous = await one('SELECT item, state FROM playback WHERE user_id = ?', userId);
      let item = previous?.item || null;
      if (body.track && (body.state === 'playing' || body.updateTitle === true)) {
        const track = musicItem(body.track);
        if (body.state === 'playing') item = JSON.stringify(track);
        else if (item && body.updateTitle === true) {
          const last = JSON.parse(item);
          if (last.sourceUrl === track.sourceUrl) item = JSON.stringify({ ...last, title: track.title });
        }
      }
      const updates = [stmt('INSERT INTO playback VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET item = excluded.item, state = excluded.state, received_at = excluded.received_at', userId, item, body.state, now)];
      if (body.state === 'playing' || (['paused', 'stopped'].includes(body.state) && previous?.state !== body.state)) updates.push(stmt('UPDATE users SET last_active = ? WHERE id = ?', now, userId));
      await db.batch(updates); return json(200, { ok: true });
    }
    if (method === 'POST' && path === '/v1/recommendations') {
      const { key, previous } = await requestKey(userId, body, 'recommendation');
      if (previous) return json(200, { id: previous });
      if ('recipientIds' in body || 'recipientId' in body) fail(400, '추천은 방 전체에 공유됩니다.');
      const room = await currentRoom(userId); if (!room) fail(409, '먼저 방을 만들거나 참여해 주세요.');
      const item = musicItem(body.item), id = randomUUID();
      try { await db.batch([stmt('UPDATE recommendations SET active = 0 WHERE room_id = ? AND sender_id = ?', room.id, userId), stmt('INSERT INTO recommendations SELECT ?, room_id, user_id, ?, 1, ? FROM members WHERE room_id = ? AND user_id = ?', id, JSON.stringify(item), now, room.id, userId), stmt('INSERT INTO requests SELECT ?, ?, id, ? FROM recommendations WHERE id = ?', userId, key, now, id), stmt('UPDATE users SET last_active = ? WHERE id = ?', now, userId)]); }
      catch (error) { const existing = (await requestKey(userId, body, 'recommendation')).previous; if (existing) return json(200, { id: existing }); throw error; }
      if (!await one('SELECT id FROM recommendations WHERE id = ?', id)) fail(409, '방에서 나갔거나 방이 종료되었습니다.');
      return json(201, { id });
    }
    if (method === 'DELETE' && /^\/v1\/recommendations\/[\w-]+$/.test(path)) { await run('UPDATE recommendations SET active = 0 WHERE id = ? AND sender_id = ?', path.slice(20), userId); return json(200, { ok: true }); }
    if (method === 'GET' && /^\/v1\/profiles\/[\w-]+$/.test(path)) {
      const id = path.slice(13), room = await currentRoom(userId);
      if (id !== userId && (!room || !await one('SELECT user_id FROM members WHERE room_id = ? AND user_id = ?', room.id, id))) fail(403, '같은 방의 프로필만 볼 수 있습니다.');
      const user = await one(`${memberSql} WHERE u.id = ?`, id); if (!user) fail(404, '프로필을 찾을 수 없습니다.');
      const history = id === userId ? await all('SELECT * FROM recommendations WHERE sender_id = ? ORDER BY created_at DESC LIMIT 100', id) : await all('SELECT * FROM recommendations WHERE sender_id = ? AND room_id = ? ORDER BY created_at DESC LIMIT 100', id, room.id);
      return json(200, { user: member(user, id === userId), history: history.map(rec) });
    }
    fail(404, '요청한 기능을 찾을 수 없습니다.');
  } catch (error) { if (!error.status) console.error('Sharflower request failed:', error.message); return json(error.status || 500, { error: error.status ? error.message : '서버에서 요청을 처리하지 못했습니다.' }); }
}
export default { fetch: handleRequest };
