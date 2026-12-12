// Studio CRM: booked projects, events, payments, team, deliverables, contract, moodboard,
// client requests, and the client portal's one-time-code login.
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { db } from "./db.js";
import { loadPortfolio, loadStudio } from "./kb.js";

db.exec(`
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  lead_id TEXT,
  title TEXT NOT NULL,
  client_name TEXT NOT NULL,
  client_phone TEXT,
  client_email TEXT,
  package TEXT,
  total_amount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',          -- active | completed | cancelled
  contract_text TEXT,
  contract_signed_at TEXT,
  contract_signed_name TEXT,
  contract_signed_ip TEXT,
  whatsapp_group_url TEXT,
  pinterest_url TEXT,
  studio_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS project_events (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  date TEXT,
  start_time TEXT,
  end_time TEXT,
  venue TEXT,
  notes TEXT,
  client_confirmed INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT
);
CREATE TABLE IF NOT EXISTS event_team (
  event_id TEXT NOT NULL REFERENCES project_events(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL,
  PRIMARY KEY (event_id, member_id)
);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  amount INTEGER NOT NULL,
  due_date TEXT,
  paid_at TEXT,
  method TEXT,
  reminder_sent_at TEXT,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS deliverables (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',        -- pending | in_progress | ready | delivered
  eta TEXT,
  link TEXT,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS moodboard (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                            -- link | note
  url TEXT,
  note TEXT,
  added_by TEXT NOT NULL,                        -- client | studio
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS client_requests (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',           -- open | done
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS otp_codes (
  phone TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS client_sessions (
  token_hash TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
`);
db.exec("PRAGMA foreign_keys = ON");

type Row = Record<string, any>;
const all = (sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const one = (sql: string, ...p: any[]) => db.prepare(sql).get(...p) as Row | undefined;
const run = (sql: string, ...p: any[]) => db.prepare(sql).run(...p);
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (date: string, n: number) => { const d = new Date(date + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const isDate = (s?: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
export const phoneKey = (p?: string | null) => (p ?? "").replace(/\D/g, "").slice(-10);
const touch = (projectId: string) => run("UPDATE projects SET updated_at = datetime('now') WHERE id = ?", projectId);
const money = (n: number) => "₹" + Number(n).toLocaleString("en-IN");

// ---------------------------------------------------------------- create

export type NewProject = {
  lead_id?: string; client_name: string; client_phone?: string; client_email?: string;
  title?: string; package_id?: string; total_amount?: number;
  events?: { name: string; date?: string; venue?: string }[];
};

/** Create a booked project with the package's payment plan, deliverables and contract. */
export function createProject(input: NewProject): string {
  const studio = loadStudio();
  const pkg = studio.packages.find((p) => p.id === input.package_id) ?? studio.packages[1] ?? studio.packages[0];
  const total = Math.max(0, Math.round(input.total_amount ?? pkg.price));
  const id = randomUUID();
  const events = (input.events?.length ? input.events : [{ name: "Wedding" }]).map((e) => ({ ...e, date: isDate(e.date) ? e.date : undefined }));
  const contract = ((studio as any).crm?.contract_template ?? "")
    .replaceAll("{studio}", studio.studio.name).replaceAll("{client}", input.client_name)
    .replaceAll("{package}", pkg.name).replaceAll("{total}", money(total));

  run(`INSERT INTO projects (id, lead_id, title, client_name, client_phone, client_email, package, total_amount, contract_text)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, input.lead_id ?? null, input.title || input.client_name, input.client_name, input.client_phone ?? null,
    input.client_email ?? null, pkg.name, total, contract);

  for (const e of events) run("INSERT INTO project_events (id, project_id, name, date, venue) VALUES (?, ?, ?, ?, ?)", randomUUID(), id, e.name, e.date ?? null, e.venue ?? null);

  const dates = events.map((e) => e.date).filter(isDate).sort() as string[];
  const first = dates[0], last = dates[dates.length - 1];
  const plan: { label: string; percent: number; due: string }[] = (studio as any).crm?.payment_plan ?? [{ label: "Full payment", percent: 100, due: "booking" }];
  let allocated = 0;
  plan.forEach((p, i) => {
    const amount = i === plan.length - 1 ? total - allocated : Math.round((total * p.percent) / 100);
    allocated += amount;
    let due: string | null = today();
    if (p.due.startsWith("-")) due = first ? addDays(first, -Number(p.due.slice(1))) : null;
    else if (p.due.startsWith("+")) due = last ? addDays(last, Number(p.due.slice(1))) : null;
    run("INSERT INTO payments (id, project_id, label, amount, due_date, sort) VALUES (?, ?, ?, ?, ?, ?)", randomUUID(), id, `${p.label} (${p.percent}%)`, amount, due, i);
  });

  const delivNames: string[] = (studio as any).crm?.deliverables?.[pkg.id] ?? ["Online gallery"];
  delivNames.forEach((name, i) => {
    const eta = /pre-wedding/i.test(name) ? (first ? addDays(first, -14) : null) : last ? addDays(last, /sneak/i.test(name) ? 3 : /gallery/i.test(name) ? 28 : /teaser/i.test(name) ? 14 : 70) : null;
    run("INSERT INTO deliverables (id, project_id, name, eta, sort) VALUES (?, ?, ?, ?, ?)", randomUUID(), id, name, eta, i);
  });
  return id;
}

/** Convert an enquiry into a booked project and mark the enquiry as booked. */
export function convertLead(leadId: string, opts: { package_id?: string; total_amount?: number; events?: NewProject["events"] }) {
  const lead = one("SELECT * FROM leads WHERE id = ?", leadId);
  if (!lead) throw new Error("Enquiry not found");
  const existing = one("SELECT id FROM projects WHERE lead_id = ?", leadId);
  if (existing) return existing.id as string;
  const studio = loadStudio();
  const guessPkg = studio.packages.find((p) => (lead.package_interest ?? "").toLowerCase().includes(p.name.toLowerCase()));
  const id = createProject({
    lead_id: leadId, client_name: lead.name || "New client", client_phone: lead.phone, client_email: lead.email,
    package_id: opts.package_id ?? guessPkg?.id, total_amount: opts.total_amount,
    events: opts.events?.length ? opts.events : [{ name: lead.event_type || "Wedding", date: lead.event_date, venue: lead.venue_city }],
  });
  run("UPDATE leads SET status = 'booked', updated_at = datetime('now') WHERE id = ?", leadId);
  return id;
}

// ---------------------------------------------------------------- read

function teamById() { return new Map(loadPortfolio().team.map((t: any) => [t.id, t])); }

export function getProject(id: string): Row | null {
  const p = one("SELECT * FROM projects WHERE id = ?", id);
  if (!p) return null;
  const team = teamById();
  const events: Row[] = all("SELECT * FROM project_events WHERE project_id = ? ORDER BY date IS NULL, date, start_time", id).map((e): Row => ({
    ...e, client_confirmed: !!e.client_confirmed,
    team: all("SELECT member_id FROM event_team WHERE event_id = ?", e.id).map((r) => r.member_id).filter((m) => team.has(m)),
  }));
  const payments = all("SELECT * FROM payments WHERE project_id = ? ORDER BY sort, due_date", id);
  const deliverables = all("SELECT * FROM deliverables WHERE project_id = ? ORDER BY sort", id);
  const moodboard = all("SELECT * FROM moodboard WHERE project_id = ? ORDER BY created_at DESC", id);
  const requests = all("SELECT * FROM client_requests WHERE project_id = ? ORDER BY created_at DESC", id);
  const paid = payments.filter((x) => x.paid_at).reduce((t, x) => t + x.amount, 0);
  const nextDue = payments.find((x) => !x.paid_at) ?? null;
  return { ...p, events, payments, deliverables, moodboard, requests, paid, due: p.total_amount - paid, next_due: nextDue };
}

export function listProjects() {
  return all("SELECT id FROM projects ORDER BY updated_at DESC").map((r) => {
    const p = getProject(r.id)!;
    const firstEvent = p.events.find((e: Row) => e.date)?.date ?? null;
    const done = p.deliverables.filter((d: Row) => d.status === "delivered").length;
    return {
      id: p.id, title: p.title, client_name: p.client_name, client_phone: p.client_phone, package: p.package, status: p.status,
      total_amount: p.total_amount, paid: p.paid, due: p.due, next_due: p.next_due, first_event: firstEvent,
      contract_signed: !!p.contract_signed_at, deliverables_done: done, deliverables_total: p.deliverables.length,
      open_requests: p.requests.filter((q: Row) => q.status === "open").length,
      missing: [!p.contract_signed_at && "contract", p.events.some((e: Row) => !e.date || !e.venue) && "event details", p.events.some((e: Row) => !e.team.length) && "team"].filter(Boolean),
    };
  });
}

export function dashboard() {
  const t = today(), in30 = addDays(t, 30);
  const projects = listProjects().filter((p) => p.status !== "cancelled");
  const active = projects.filter((p) => p.status === "active");
  const overdue = all(`SELECT pay.*, p.title FROM payments pay JOIN projects p ON p.id = pay.project_id
    WHERE pay.paid_at IS NULL AND pay.due_date IS NOT NULL AND pay.due_date < ? AND p.status = 'active' ORDER BY pay.due_date`, t);
  const dueSoon = all(`SELECT pay.*, p.title FROM payments pay JOIN projects p ON p.id = pay.project_id
    WHERE pay.paid_at IS NULL AND pay.due_date BETWEEN ? AND ? AND p.status = 'active' ORDER BY pay.due_date`, t, in30);
  const leads = all("SELECT status, handoff_requested, l.created_at FROM leads l JOIN conversations c ON c.id = l.conversation_id");
  return {
    enquiries_open: leads.filter((l) => ["new", "contacted", "quoted"].includes(l.status)).length,
    enquiries_new_week: leads.filter((l) => l.created_at >= addDays(t, -7)).length,
    need_you: leads.filter((l) => l.handoff_requested).length,
    projects_active: active.length,
    booked_value: projects.reduce((s, p) => s + p.total_amount, 0),
    collected: projects.reduce((s, p) => s + p.paid, 0),
    outstanding: active.reduce((s, p) => s + p.due, 0),
    overdue, due_soon: dueSoon,
    upcoming: calendar(t, in30),
    deliverables_in_progress: all(`SELECT d.*, p.title FROM deliverables d JOIN projects p ON p.id = d.project_id
      WHERE d.status IN ('in_progress','ready') AND p.status = 'active' ORDER BY d.eta`),
    open_requests: all(`SELECT r.*, p.title FROM client_requests r JOIN projects p ON p.id = r.project_id WHERE r.status = 'open' ORDER BY r.created_at DESC`),
  };
}

export function calendar(from: string, to: string) {
  const team = teamById();
  return all(`SELECT e.*, p.title, p.id AS project_id FROM project_events e JOIN projects p ON p.id = e.project_id
    WHERE e.date BETWEEN ? AND ? AND p.status != 'cancelled' ORDER BY e.date, e.start_time`, from, to).map((e) => ({
    ...e, team: all("SELECT member_id FROM event_team WHERE event_id = ?", e.id).map((r) => team.get(r.member_id)?.name).filter(Boolean),
  }));
}

/** Dates that already have a booked event (used for availability checks). */
export function bookedDates(): string[] {
  return all(`SELECT DISTINCT e.date FROM project_events e JOIN projects p ON p.id = e.project_id WHERE e.date IS NOT NULL AND p.status = 'active'`).map((r) => r.date);
}

// ---------------------------------------------------------------- update (studio)

const PROJECT_FIELDS = ["title", "client_name", "client_phone", "client_email", "package", "total_amount", "status", "contract_text", "whatsapp_group_url", "pinterest_url", "studio_notes"];
export function updateProject(id: string, patch: Row) {
  for (const k of PROJECT_FIELDS) if (k in patch) run(`UPDATE projects SET ${k} = ? WHERE id = ?`, patch[k] ?? null, id);
  touch(id);
}

const EVENT_FIELDS = ["name", "date", "start_time", "end_time", "venue", "notes"];
export function saveEvent(projectId: string, e: Row, by: "studio" | "client" = "studio") {
  const id = e.id ?? randomUUID();
  if (!e.id) run("INSERT INTO project_events (id, project_id, name) VALUES (?, ?, ?)", id, projectId, e.name || "Event");
  else if (!one("SELECT id FROM project_events WHERE id = ? AND project_id = ?", id, projectId)) throw new Error("Event not found");
  for (const k of EVENT_FIELDS) if (k in e) run(`UPDATE project_events SET ${k} = ? WHERE id = ?`, e[k] || null, id);
  if ("client_confirmed" in e) run("UPDATE project_events SET client_confirmed = ? WHERE id = ?", e.client_confirmed ? 1 : 0, id);
  run("UPDATE project_events SET updated_by = ? WHERE id = ?", by, id);
  if (Array.isArray(e.team) && by === "studio") {
    run("DELETE FROM event_team WHERE event_id = ?", id);
    for (const m of e.team) run("INSERT OR IGNORE INTO event_team (event_id, member_id) VALUES (?, ?)", id, String(m));
  }
  touch(projectId);
  return id;
}
export function deleteEvent(projectId: string, id: string) { run("DELETE FROM project_events WHERE id = ? AND project_id = ?", id, projectId); touch(projectId); }

export function savePayment(projectId: string, x: Row) {
  const id = x.id ?? randomUUID();
  if (!x.id) run("INSERT INTO payments (id, project_id, label, amount, sort) VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(sort),0)+1 FROM payments WHERE project_id = ?))", id, projectId, x.label || "Payment", Math.round(x.amount || 0), projectId);
  for (const k of ["label", "amount", "due_date", "method"]) if (k in x) run(`UPDATE payments SET ${k} = ? WHERE id = ? AND project_id = ?`, k === "amount" ? Math.round(x[k] || 0) : x[k] || null, id, projectId);
  if ("paid" in x) run("UPDATE payments SET paid_at = ? WHERE id = ? AND project_id = ?", x.paid ? (x.paid_at || today()) : null, id, projectId);
  touch(projectId);
  return id;
}
export function deletePayment(projectId: string, id: string) { run("DELETE FROM payments WHERE id = ? AND project_id = ?", id, projectId); touch(projectId); }

export function saveDeliverable(projectId: string, d: Row) {
  const id = d.id ?? randomUUID();
  if (!d.id) run("INSERT INTO deliverables (id, project_id, name, sort) VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort),0)+1 FROM deliverables WHERE project_id = ?))", id, projectId, d.name || "Deliverable", projectId);
  for (const k of ["name", "status", "eta", "link"]) if (k in d) run(`UPDATE deliverables SET ${k} = ? WHERE id = ? AND project_id = ?`, d[k] || null, id, projectId);
  touch(projectId);
  return id;
}
export function deleteDeliverable(projectId: string, id: string) { run("DELETE FROM deliverables WHERE id = ? AND project_id = ?", id, projectId); touch(projectId); }

export function addMoodboard(projectId: string, item: { kind: "link" | "note"; url?: string; note?: string }, by: "client" | "studio") {
  const id = randomUUID();
  run("INSERT INTO moodboard (id, project_id, kind, url, note, added_by) VALUES (?, ?, ?, ?, ?, ?)", id, projectId, item.kind, item.url ?? null, item.note ?? null, by);
  touch(projectId);
  return id;
}
export function deleteMoodboard(projectId: string, id: string, by?: "client") {
  run(`DELETE FROM moodboard WHERE id = ? AND project_id = ?${by ? " AND added_by = 'client'" : ""}`, id, projectId); touch(projectId);
}

export function addRequest(projectId: string, text: string) { const id = randomUUID(); run("INSERT INTO client_requests (id, project_id, text) VALUES (?, ?, ?)", id, projectId, text); touch(projectId); return id; }
export function setRequestStatus(projectId: string, id: string, status: "open" | "done") { run("UPDATE client_requests SET status = ? WHERE id = ? AND project_id = ?", status, id, projectId); touch(projectId); }

export function signContract(projectId: string, name: string, ip: string) {
  const p = one("SELECT contract_signed_at FROM projects WHERE id = ?", projectId);
  if (!p) throw new Error("Not found");
  if (p.contract_signed_at) return;
  run("UPDATE projects SET contract_signed_at = datetime('now'), contract_signed_name = ?, contract_signed_ip = ? WHERE id = ?", name, ip, projectId);
  touch(projectId);
}

// ---------------------------------------------------------------- client portal login

export function projectsForPhone(phone: string) {
  const key = phoneKey(phone);
  if (key.length < 10) return [];
  return all("SELECT id, client_phone FROM projects WHERE status != 'cancelled'").filter((p) => phoneKey(p.client_phone) === key).map((p) => p.id as string);
}

/** Make a 6-digit code for a phone number that has a booked project. Returns null otherwise. */
export function createOtp(phone: string): string | null {
  const key = phoneKey(phone);
  if (!projectsForPhone(key).length) return null;
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  run("INSERT OR REPLACE INTO otp_codes (phone, code_hash, expires_at, attempts) VALUES (?, ?, ?, 0)", key, sha(key + ":" + code), Date.now() + 10 * 60_000);
  return code;
}

/** Check a code. On success returns a session token (store it in an HttpOnly cookie). */
export function verifyOtp(phone: string, code: string): string | null {
  const key = phoneKey(phone);
  const row = one("SELECT * FROM otp_codes WHERE phone = ?", key);
  if (!row || row.expires_at < Date.now() || row.attempts >= 5) return null;
  run("UPDATE otp_codes SET attempts = attempts + 1 WHERE phone = ?", key);
  const a = Buffer.from(sha(key + ":" + String(code).trim())), b = Buffer.from(row.code_hash);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  run("DELETE FROM otp_codes WHERE phone = ?", key);
  const token = randomBytes(32).toString("base64url");
  run("INSERT INTO client_sessions (token_hash, phone, expires_at) VALUES (?, ?, ?)", sha(token), key, Date.now() + 30 * 86_400_000);
  return token;
}

export function sessionPhone(token?: string): string | null {
  if (!token) return null;
  const row = one("SELECT phone, expires_at FROM client_sessions WHERE token_hash = ?", sha(token));
  return row && row.expires_at > Date.now() ? row.phone : null;
}
export function endSession(token?: string) { if (token) run("DELETE FROM client_sessions WHERE token_hash = ?", sha(token)); }

/** What the couple sees in their portal (no internal notes). */
export function portalView(projectId: string) {
  const p = getProject(projectId);
  if (!p) return null;
  const team = teamById();
  const memberIds = [...new Set(p.events.flatMap((e: Row) => e.team))];
  const studio = loadStudio();
  return {
    id: p.id, title: p.title, client_name: p.client_name, package: p.package, total_amount: p.total_amount, paid: p.paid, due: p.due,
    next_due: p.next_due && { label: p.next_due.label, amount: p.next_due.amount, due_date: p.next_due.due_date },
    contract: { text: p.contract_text, signed_at: p.contract_signed_at, signed_name: p.contract_signed_name },
    events: p.events.map((e: Row) => ({ id: e.id, name: e.name, date: e.date, start_time: e.start_time, end_time: e.end_time, venue: e.venue, notes: e.notes, client_confirmed: e.client_confirmed, team: e.team.map((m: string) => team.get(m)?.name).filter(Boolean) })),
    payments: p.payments.map((x: Row) => ({ id: x.id, label: x.label, amount: x.amount, due_date: x.due_date, paid_at: x.paid_at })),
    deliverables: p.deliverables.map((d: Row) => ({ id: d.id, name: d.name, status: d.status, eta: d.eta, link: d.status === "delivered" || d.status === "ready" ? d.link : null })),
    moodboard: p.moodboard.map((m: Row) => ({ id: m.id, kind: m.kind, url: m.url, note: m.note, added_by: m.added_by })),
    pinterest_url: p.pinterest_url,
    requests: p.requests.map((r: Row) => ({ id: r.id, text: r.text, status: r.status, created_at: r.created_at })),
    team: memberIds.map((m) => team.get(m)).filter(Boolean).map((t: any) => ({ name: t.name, role: t.role, phone: t.phone ?? null })),
    whatsapp_group_url: p.whatsapp_group_url,
    studio: { name: studio.studio.name, phone: studio.studio.phone, whatsapp: studio.studio.whatsapp, email: studio.studio.email },
  };
}

// ---------------------------------------------------------------- chatbot + reminders

/** A short brief about a booked client, given to the chatbot when they message in. */
export function clientBrief(phone?: string | null): string | null {
  const ids = phone ? projectsForPhone(phone) : [];
  if (!ids.length) return null;
  return ids.map((id) => {
    const p = getProject(id)!;
    const ev = p.events.map((e: Row) => `${e.name} ${e.date ?? "date TBC"}${e.start_time ? " " + e.start_time : ""}${e.venue ? " at " + e.venue : ""}`).join("; ");
    const pays = p.payments.map((x: Row) => `${x.label}: ${money(x.amount)} ${x.paid_at ? "paid " + x.paid_at : "due " + (x.due_date ?? "TBC")}`).join("; ");
    const del = p.deliverables.map((d: Row) => `${d.name}: ${d.status.replace("_", " ")}${d.eta && d.status !== "delivered" ? " (expected " + d.eta + ")" : ""}`).join("; ");
    return `BOOKED CLIENT: ${p.client_name} (${p.package}, total ${money(p.total_amount)}, paid ${money(p.paid)}, balance ${money(p.due)}). Contract ${p.contract_signed_at ? "signed" : "not signed yet"}. Events: ${ev}. Payments: ${pays}. Deliverables: ${del}.`;
  }).join("\n") + `\nThis person is an existing client, not a new enquiry: greet them by name, answer questions about their events, payments and deliverables from the facts above, and point them to their client portal for details. Don't share another client's information. Hand over to the photographer for changes, complaints, or anything not covered.`;
}

/** Unpaid payments due in the next 3 days (or overdue) that haven't had a reminder in 3 days. */
export function paymentsNeedingReminder() {
  const soon = addDays(today(), 3), cutoff = new Date(Date.now() - 3 * 86_400_000).toISOString().replace("T", " ").slice(0, 19);
  return all(`SELECT pay.*, p.client_name, p.client_phone, p.title FROM payments pay JOIN projects p ON p.id = pay.project_id
    WHERE pay.paid_at IS NULL AND pay.due_date IS NOT NULL AND pay.due_date <= ? AND p.status = 'active'
      AND (pay.reminder_sent_at IS NULL OR pay.reminder_sent_at < ?)`, soon, cutoff);
}
export function markReminded(paymentId: string) { run("UPDATE payments SET reminder_sent_at = datetime('now') WHERE id = ?", paymentId); }
