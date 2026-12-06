CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, avatar TEXT NOT NULL DEFAULT '', share_playback INTEGER NOT NULL DEFAULT 0, share_activity INTEGER NOT NULL DEFAULT 1, last_active INTEGER, last_seen INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE rooms (id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, password_hash TEXT, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE members (room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE, user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE, joined_at INTEGER NOT NULL, PRIMARY KEY(room_id, user_id));
--> statement-breakpoint
CREATE TABLE playback (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, item TEXT, state TEXT NOT NULL, received_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE recommendations (id TEXT PRIMARY KEY, room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL, sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, item TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE requests (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, key TEXT NOT NULL, result_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(user_id, key));
--> statement-breakpoint
CREATE TABLE rate_limits (key TEXT PRIMARY KEY, window INTEGER NOT NULL, count INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX recommendations_room ON recommendations(room_id, sender_id, active, created_at);
