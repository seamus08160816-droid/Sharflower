import { activeRoomExpression } from './rooms.js';
// Shared by the local WebSocket server and the hosted polling server.
export const REACTION_EMOJIS = Object.freeze({ heart: '❤️', exclamation: '❗', firework: '🎉', thumbsup: '👍', victory: '✌️', laugh: '😄' });
const reactionFail = (status, message) => { throw Object.assign(new Error(message), { status }); };
export const reactionEvent = row => ({ id: row.id, sequence: row.seq, roomId: row.room_id,
  sender: { id: row.sender_id, displayName: row.sender_name }, recipientId: row.recipient_id,
  item: JSON.parse(row.item), emoji: row.emoji, createdAt: row.created_at });

export async function reactionRoute({ url, method, body, userId, one, all, run, throttle, now, newId, emit = () => {} }) {
  const path = url.pathname;
  if (!['/v1/reactions', '/v1/reactions/received'].includes(path)) return null;
  const integer = (name, fallback = 0) => {
    const value = url.searchParams.get(name);
    if (value === null) return fallback;
    if (!/^\d{1,15}$/.test(value) || !Number.isSafeInteger(Number(value))) reactionFail(400, '반응 목록 위치를 확인해 주세요.');
    return Number(value);
  };
  if (method === 'GET' && path === '/v1/reactions/received') {
    const before = integer('before', Number.MAX_SAFE_INTEGER);
    const rows = await all('SELECT * FROM reactions WHERE recipient_id = ? AND seq < ? ORDER BY seq DESC LIMIT 51', userId, before);
    return { status: 200, data: { items: rows.slice(0, 50).map(reactionEvent), nextCursor: rows.length > 50 ? rows[49].seq : null } };
  }
  const room = await one(`SELECT ${activeRoomExpression('u.id')} AS room_id FROM users u WHERE u.id = ?`, userId);
  if (!room || room.room_id !== (method === 'GET' ? url.searchParams.get('roomId') : body.roomId)) reactionFail(409, '방이 변경되었습니다. 같은 방에서 반응을 보내 주세요.');
  if (method === 'GET') {
    const after = integer('after');
    const rows = await all('SELECT * FROM reactions WHERE room_id = ? AND seq > ? AND created_at > ? ORDER BY seq LIMIT 201', room.room_id, after, now - 15_000);
    const max = (await one('SELECT COALESCE(MAX(seq), 0) AS cursor FROM reactions WHERE room_id = ?', room.room_id)).cursor;
    const page = rows.slice(0, 200);
    return { status: 200, data: { events: page.map(reactionEvent), cursor: rows.length > 200 ? page.at(-1).seq : Math.max(after, max), hasMore: rows.length > 200 } };
  }
  if (method !== 'POST' || path !== '/v1/reactions') reactionFail(405, '지원하지 않는 반응 요청입니다.');
  if (!Object.hasOwn(REACTION_EMOJIS, body.emoji) || typeof body.requestId !== 'string' || !/^[\w-]{8,80}$/.test(body.requestId) || typeof body.recipientId !== 'string' || typeof body.sourceUrl !== 'string') reactionFail(400, '반응과 곡을 확인해 주세요.');
  if (body.recipientId === userId) reactionFail(400, '다른 친구의 곡에 반응을 보내 주세요.');
  const previous = await one('SELECT * FROM reactions WHERE sender_id = ? AND request_id = ?', userId, body.requestId);
  const retry = row => {
    if (row.room_id !== body.roomId || row.recipient_id !== body.recipientId || row.emoji !== body.emoji || JSON.parse(row.item).sourceUrl !== body.sourceUrl) reactionFail(409, '이미 사용한 반응 요청입니다.');
    return { status: 200, data: { event: reactionEvent(row) } };
  };
  if (previous) return retry(previous);
  // Separate budgets let repeated clicks work without starving playback/presence requests.
  await throttle(`reaction-second:${userId}`, 20, 1000);
  await throttle(`reaction-minute:${userId}`, 600);
  await throttle(`reaction-room:${room.room_id}`, 60, 1000);
  const id = newId();
  // Read the recipient's song and both memberships in the INSERT itself. A changed
  // song/private profile/room departure cannot be attributed to a stale client.
  await run(`INSERT INTO reactions (id, room_id, sender_id, sender_name, recipient_id, item, emoji, request_id, created_at)
    SELECT ?, sm.room_id, s.id, s.name, t.id, p.item, ?, ?, ? FROM users s
    JOIN members sm ON sm.user_id = s.id JOIN members tm ON tm.room_id = sm.room_id
    JOIN users t ON t.id = tm.user_id JOIN playback p ON p.user_id = t.id
    WHERE s.id = ? AND t.id = ? AND sm.room_id = ? AND t.share_playback = 1
    AND sm.room_id = ${activeRoomExpression('s.id')} AND json_extract(p.item, '$.sourceUrl') = ? ON CONFLICT(sender_id, request_id) DO NOTHING`,
    id, body.emoji, body.requestId, now, userId, body.recipientId, body.roomId, body.sourceUrl);
  const row = await one('SELECT * FROM reactions WHERE sender_id = ? AND request_id = ?', userId, body.requestId);
  if (!row) reactionFail(409, '친구의 곡이나 공개 상태가 변경되었습니다. 다시 선택해 주세요.');
  if (row.id !== id) return retry(row);
  await run('UPDATE users SET last_active = ? WHERE id = ?', now, userId);
  const event = reactionEvent(row); await emit(event);
  return { status: 201, data: { event } };
}
