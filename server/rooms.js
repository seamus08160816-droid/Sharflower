const roomFail = (status, message) => { throw Object.assign(new Error(message), { status }); };
// Only call with a SQL column expression from this module's callers, never client input.
export const activeRoomExpression = user => `COALESCE((SELECT a.room_id FROM active_rooms a WHERE a.user_id = ${user}), (SELECT m.room_id FROM members m WHERE m.user_id = ${user} ORDER BY m.joined_at, m.room_id LIMIT 1))`;
export const joinedRoomsSql = 'SELECT r.*, m.joined_at, (SELECT COUNT(*) FROM members peers WHERE peers.room_id = r.id) AS member_count FROM rooms r JOIN members m ON m.room_id = r.id WHERE m.user_id = ? ORDER BY m.joined_at, r.id';
export const roomSummary = room => ({ id: room.id, code: room.code, name: room.name, ownerId: room.owner_id, hasPassword: Boolean(room.password_hash), createdAt: room.created_at, joinedAt: room.joined_at, memberCount: room.member_count });
export async function roomSelection(one, userId) {
  const choice = await one(`SELECT u.room_revision AS revision, ${activeRoomExpression('u.id')} AS room_id FROM users u WHERE u.id = ?`, userId);
  return { revision: choice?.revision || 0, room: choice?.room_id ? await one('SELECT * FROM rooms WHERE id = ?', choice.room_id) : null };
}

export async function roomRoute({ path, method, body, userId, one, all, run, stmt, batch, snapshot, now, newId, newCode, passwordHash, passwordMatches, throttle, emit = () => {} }) {
  if (!/^\/v1\/rooms(?:\/(join|leave|current|switch|transfer|kick))?$/.test(path)) return null;
  const select = roomId => stmt('INSERT INTO active_rooms (user_id, room_id) SELECT user_id, room_id FROM members WHERE user_id = ? AND room_id = ? ON CONFLICT(user_id) DO UPDATE SET room_id = excluded.room_id WHERE active_rooms.room_id != excluded.room_id', userId, roomId);
  const ids = async roomId => (await all('SELECT user_id FROM members WHERE room_id = ?', roomId)).map(row => row.user_id);
  const finish = async (roomId, status = 200, peers) => { await emit([userId, ...(peers || await ids(roomId))]); return { status, data: await snapshot(userId) }; };
  const capacity = async () => { if ((await one('SELECT COUNT(*) AS n FROM members WHERE user_id = ?', userId)).n >= 5) roomFail(409, '방은 최대 5개까지 참여할 수 있습니다.'); };
  const limitedBatch = async statements => {
    try { return await batch(statements); }
    catch (error) { if (error.message?.includes('sharflower_membership_limit')) roomFail(409, '최대 5개 방까지 참여할 수 있으며 방 정원은 50명입니다.'); throw error; }
  };
  if (method === 'POST' && path === '/v1/rooms') {
    if (typeof body.requestId !== 'string' || !/^[\w-]{8,80}$/.test(body.requestId)) roomFail(400, '요청 식별자가 필요합니다.');
    const key = `room:${body.requestId}`;
    const previous = await one('SELECT result_id FROM requests WHERE user_id = ? AND key = ?', userId, key);
    if (previous) return { status: 200, data: await snapshot(userId) };
    const name = String(body.name || '').trim().slice(0, 30); if (!name) roomFail(400, '방 이름을 입력해 주세요.');
    await capacity();
    const secret = await passwordHash(body.password), id = newId();
    try { await limitedBatch([stmt('INSERT INTO rooms VALUES (?, ?, ?, ?, ?, ?)', id, newCode(), name, userId, secret, now), stmt('INSERT INTO members VALUES (?, ?, ?)', id, userId, now), select(id), stmt('INSERT INTO requests VALUES (?, ?, ?, ?)', userId, key, id, now)]); }
    catch (error) { if (await one('SELECT result_id FROM requests WHERE user_id = ? AND key = ?', userId, key)) return { status: 200, data: await snapshot(userId) }; throw error; }
    return finish(id, 201);
  }
  if (method === 'POST' && path === '/v1/rooms/join') {
    await throttle(`join:${userId}`, 8);
    const room = await one('SELECT * FROM rooms WHERE code = ?', String(body.code || '').trim().toUpperCase());
    if (!room || !await passwordMatches(body.password, room.password_hash)) roomFail(403, '방 코드 또는 비밀번호를 확인해 주세요.');
    if (!await one('SELECT 1 FROM members WHERE user_id = ? AND room_id = ?', userId, room.id)) await capacity();
    await limitedBatch([stmt('INSERT INTO members SELECT id, ?, ? FROM rooms WHERE id = ? AND password_hash IS ? ON CONFLICT(room_id, user_id) DO NOTHING', userId, now, room.id, room.password_hash), select(room.id)]);
    if (!await one('SELECT 1 FROM members WHERE user_id = ? AND room_id = ?', userId, room.id)) roomFail(409, '방이 변경되었습니다. 다시 참여해 주세요.');
    return finish(room.id);
  }
  if (method === 'POST' && path === '/v1/rooms/switch') {
    if (typeof body.roomId !== 'string' || !await one('SELECT 1 FROM members WHERE user_id = ? AND room_id = ?', userId, body.roomId)) roomFail(403, '참여 중인 방만 선택할 수 있습니다.');
    await batch([select(body.roomId)]);
    if ((await roomSelection(one, userId)).room?.id !== body.roomId) roomFail(409, '방이 종료되었거나 참여 상태가 변경되었습니다.');
    return finish(body.roomId, 200, []);
  }
  const { room } = await roomSelection(one, userId);
  if (!room) roomFail(409, '먼저 방을 만들거나 참여해 주세요.');
  if (body.roomId !== undefined && body.roomId !== room.id) roomFail(409, '선택한 방이 변경되었습니다. 다시 시도해 주세요.');
  if (method === 'POST' && path === '/v1/rooms/leave') {
    const peers = await ids(room.id);
    await batch([stmt(`DELETE FROM rooms WHERE id = ? AND owner_id = ? AND id = ${activeRoomExpression('rooms.owner_id')}`, room.id, userId), stmt(`DELETE FROM members WHERE room_id = ? AND user_id = ? AND room_id = ${activeRoomExpression('members.user_id')}`, room.id, userId)]);
    return finish(room.id, 200, peers);
  }
  if (method === 'POST' && path === '/v1/rooms/kick') {
    if (room.owner_id !== userId) roomFail(403, '방장만 참여자를 강퇴할 수 있습니다.');
    if (body.roomId !== room.id || typeof body.userId !== 'string' || !body.userId || body.userId === userId ||
        !Number.isSafeInteger(body.joinedAt)) roomFail(400, '강퇴할 참여자를 확인해 주세요.');
    // Bind confirmation to this membership, even if the account leaves and rejoins.
    const result = await run(`DELETE FROM members WHERE room_id = ? AND user_id = ? AND joined_at = ?
      AND EXISTS (SELECT 1 FROM rooms WHERE id = members.room_id AND owner_id = ?
        AND id = ${activeRoomExpression('rooms.owner_id')})`, room.id, body.userId, body.joinedAt, userId);
    if (!(result.meta?.changes ?? result.changes)) roomFail(409, '방장이나 참여 상태가 변경되었습니다.');
    return finish(room.id, 200, [body.userId, ...await ids(room.id)]);
  }
  if (method === 'POST' && path === '/v1/rooms/transfer') {
    if (room.owner_id !== userId) roomFail(403, '방장만 권한을 넘길 수 있습니다.');
    if (typeof body.userId !== 'string' || body.userId === userId) roomFail(400, '권한을 넘길 다른 참여자를 선택해 주세요.');
    const result = await run(`UPDATE rooms SET owner_id = ? WHERE id = ? AND owner_id = ? AND id = ${activeRoomExpression('rooms.owner_id')} AND EXISTS (SELECT 1 FROM members WHERE room_id = rooms.id AND user_id = ?)`, body.userId, room.id, userId, body.userId);
    if (!(result.meta?.changes ?? result.changes)) roomFail(409, '방장이나 참여 상태가 변경되었습니다.');
    return finish(room.id);
  }
  if (method === 'PATCH' && path === '/v1/rooms/current') {
    if (room.owner_id !== userId) roomFail(403, '방장만 변경할 수 있습니다.');
    const secret = body.password === undefined ? room.password_hash : await passwordHash(body.password);
    const result = await run(`UPDATE rooms SET password_hash = ? WHERE id = ? AND owner_id = ? AND id = ${activeRoomExpression('rooms.owner_id')}`, secret, room.id, userId);
    if (!(result.meta?.changes ?? result.changes)) roomFail(409, '방 상태가 변경되었습니다.');
    return finish(room.id);
  }
  roomFail(405, '지원하지 않는 방 요청입니다.');
}
