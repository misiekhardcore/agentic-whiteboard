import type { DatabaseSync } from "node:sqlite";

/**
 * The canvas service keeps one room per SQLite file. The lease lives in that
 * same file, so a claim is visible to every process that opens it and a
 * restart does not forget who held the room. DDL and SQL stay in this package;
 * the service only calls these functions.
 */

export function ensureCanvasLeaseTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS canvas_room_lease (
      room_id TEXT PRIMARY KEY,
      holder TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
  `);
}

export function clearExpiredCanvasLeases(db: DatabaseSync, now: number): void {
  db.prepare("DELETE FROM canvas_room_lease WHERE expires_at <= ?").run(now);
}

export function findCanvasLeaseHolder(db: DatabaseSync, roomId: string): string | null {
  const row = db.prepare("SELECT holder FROM canvas_room_lease WHERE room_id = ?").get(roomId) as
    { holder?: string } | undefined;

  return row?.holder ?? null;
}

export function claimCanvasLease(
  db: DatabaseSync,
  roomId: string,
  holder: string,
  expiresAt: number,
): void {
  db.prepare(
    "INSERT INTO canvas_room_lease (room_id, holder, expires_at) VALUES (?, ?, ?) ON CONFLICT(room_id) DO UPDATE SET holder = excluded.holder, expires_at = excluded.expires_at",
  ).run(roomId, holder, expiresAt);
}

export function releaseCanvasLease(db: DatabaseSync, roomId: string, holder: string): void {
  db.prepare("DELETE FROM canvas_room_lease WHERE room_id = ? AND holder = ?").run(roomId, holder);
}
