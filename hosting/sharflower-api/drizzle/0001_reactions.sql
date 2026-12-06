CREATE TABLE reactions (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL,
  sender_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  sender_name TEXT NOT NULL,
  recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item TEXT NOT NULL,
  emoji TEXT NOT NULL,
  request_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(sender_id, request_id)
);
CREATE INDEX reactions_room ON reactions(room_id, seq);
CREATE INDEX reactions_recipient ON reactions(recipient_id, seq);
