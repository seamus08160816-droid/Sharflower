ALTER TABLE users ADD COLUMN room_revision INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE TABLE members_multi (room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, joined_at INTEGER NOT NULL, PRIMARY KEY(room_id, user_id));
--> statement-breakpoint
INSERT INTO members_multi SELECT room_id, user_id, joined_at FROM members;
--> statement-breakpoint
DROP TABLE members;
--> statement-breakpoint
ALTER TABLE members_multi RENAME TO members;
--> statement-breakpoint
CREATE INDEX members_user ON members(user_id, joined_at, room_id);
--> statement-breakpoint
CREATE TABLE active_rooms (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, room_id TEXT NOT NULL, FOREIGN KEY(room_id, user_id) REFERENCES members(room_id, user_id) ON DELETE CASCADE);
--> statement-breakpoint
INSERT INTO active_rooms SELECT user_id, room_id FROM members;
--> statement-breakpoint
CREATE TRIGGER members_limit BEFORE INSERT ON members
WHEN NOT EXISTS (SELECT 1 FROM members WHERE user_id = NEW.user_id AND room_id = NEW.room_id)
AND ((SELECT COUNT(*) FROM members WHERE user_id = NEW.user_id) >= 5 OR (SELECT COUNT(*) FROM members WHERE room_id = NEW.room_id) >= 50)
BEGIN SELECT RAISE(ABORT, 'sharflower_membership_limit'); END;
--> statement-breakpoint
CREATE TRIGGER members_insert_revision AFTER INSERT ON members BEGIN UPDATE users SET room_revision = room_revision + 1 WHERE id = NEW.user_id; END;
--> statement-breakpoint
CREATE TRIGGER members_delete_revision AFTER DELETE ON members BEGIN UPDATE users SET room_revision = room_revision + 1 WHERE id = OLD.user_id; END;
--> statement-breakpoint
CREATE TRIGGER active_insert_revision AFTER INSERT ON active_rooms BEGIN UPDATE users SET room_revision = room_revision + 1 WHERE id = NEW.user_id; END;
--> statement-breakpoint
CREATE TRIGGER active_update_revision AFTER UPDATE ON active_rooms BEGIN UPDATE users SET room_revision = room_revision + 1 WHERE id = NEW.user_id; END;
--> statement-breakpoint
CREATE TRIGGER active_delete_revision AFTER DELETE ON active_rooms BEGIN UPDATE users SET room_revision = room_revision + 1 WHERE id = OLD.user_id; END;
--> statement-breakpoint
CREATE TRIGGER room_update_revision AFTER UPDATE ON rooms BEGIN UPDATE users SET room_revision = room_revision + 1 WHERE id IN (SELECT user_id FROM members WHERE room_id = NEW.id); END;
--> statement-breakpoint
