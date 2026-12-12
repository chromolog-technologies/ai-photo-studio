// Local SQLite store using Node's built-in driver (no native deps).
// Tables are shaped so they can move to Postgres later, and so leads can
// become "projects" in the studio dashboard / client portal phase.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";

mkdirSync("./var", { recursive: true });
const db = new DatabaseSync(process.env.DB_PATH ?? "./var/studio.db");

db.exec(`
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL,            -- 'web' | 'whatsapp'
  external_id TEXT,                 -- browser session id or WhatsApp phone
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  handoff_requested INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS conv_ext ON conversations(channel, external_id);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  role TEXT NOT NULL,               -- 'user' | 'assistant'
  content_json TEXT NOT NULL,       -- exact API content blocks, appended, never edited
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL UNIQUE REFERENCES conversations(id),
  name TEXT, phone TEXT, email TEXT,
  event_type TEXT, event_date TEXT, venue_city TEXT,
  guest_count INTEGER, budget TEXT, package_interest TEXT, notes TEXT,
  status TEXT NOT NULL DEFAULT 'new', -- new | contacted | quoted | booked | lost
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

export function getOrCreateConversation(channel: string, externalId: string): string {
  const row = db
    .prepare("SELECT id FROM conversations WHERE channel = ? AND external_id = ?")
    .get(channel, externalId) as { id: string } | undefined;
  if (row) return row.id;
  const id = randomUUID();
  db.prepare("INSERT INTO conversations (id, channel, external_id) VALUES (?, ?, ?)").run(id, channel, externalId);
  return id;
}

export function loadMessages(conversationId: string): { role: "user" | "assistant"; content: unknown }[] {
  const rows = db
    .prepare("SELECT role, content_json FROM messages WHERE conversation_id = ? ORDER BY id")
    .all(conversationId) as { role: "user" | "assistant"; content_json: string }[];
  return rows.map((r) => ({ role: r.role, content: JSON.parse(r.content_json) }));
}

export function appendMessage(conversationId: string, role: "user" | "assistant", content: unknown) {
  db.prepare("INSERT INTO messages (conversation_id, role, content_json) VALUES (?, ?, ?)").run(
    conversationId, role, JSON.stringify(content),
  );
  db.prepare("UPDATE conversations SET updated_at = datetime('now') WHERE id = ?").run(conversationId);
}

export type LeadFields = {
  name?: string; phone?: string; email?: string; event_type?: string; event_date?: string;
  venue_city?: string; guest_count?: number; budget?: string; package_interest?: string; notes?: string;
};
const LEAD_COLS = ["name", "phone", "email", "event_type", "event_date", "venue_city", "guest_count", "budget", "package_interest", "notes"] as const;

/** Insert or merge lead details for a conversation. Empty values never overwrite saved ones. */
export function upsertLead(conversationId: string, fields: LeadFields) {
  const existing = db.prepare("SELECT id FROM leads WHERE conversation_id = ?").get(conversationId) as { id: string } | undefined;
  const id = existing?.id ?? randomUUID();
  if (!existing) db.prepare("INSERT INTO leads (id, conversation_id) VALUES (?, ?)").run(id, conversationId);
  for (const col of LEAD_COLS) {
    const v = fields[col];
    if (v === undefined || v === null || v === "") continue;
    db.prepare(`UPDATE leads SET ${col} = ?, updated_at = datetime('now') WHERE id = ?`).run(v as string | number, id);
  }
  return { id, isNew: !existing };
}

export function markHandoff(conversationId: string) {
  db.prepare("UPDATE conversations SET handoff_requested = 1 WHERE id = ?").run(conversationId);
}

export function listLeads() {
  return db.prepare(`
    SELECT l.*, c.channel, c.handoff_requested,
      (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
    FROM leads l JOIN conversations c ON c.id = l.conversation_id
    ORDER BY l.updated_at DESC`).all();
}

export function listConversations() {
  return db.prepare(`
    SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count,
      (SELECT name FROM leads l WHERE l.conversation_id = c.id) AS lead_name
    FROM conversations c ORDER BY c.updated_at DESC LIMIT 200`).all();
}

export function setLeadStatus(id: string, status: string) {
  db.prepare("UPDATE leads SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, id);
}
