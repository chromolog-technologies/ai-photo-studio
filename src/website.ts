// Wedding websites: every booking gets a 6-digit website code. The couple uses it to build their own
// wedding site in 7 steps (names/date/venue, design, opening, music, story/schedule/gifts, RSVP), then
// shares /w/<slug> with guests. Guest RSVPs land back here for the couple and the studio.
import { createHash, randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "./db.js";
import { getProject } from "./crm.js";
import { loadStudio } from "./kb.js";

db.exec(`
CREATE TABLE IF NOT EXISTS wedding_sites (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  data_json TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS rsvps (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  attending TEXT NOT NULL,          -- yes | no | maybe
  guests INTEGER NOT NULL DEFAULT 1,
  dietary TEXT,
  blessing TEXT,
  answers_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

type Row = Record<string, any>;
const one = (sql: string, ...p: any[]) => db.prepare(sql).get(...p) as Row | undefined;
const all = (sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const run = (sql: string, ...p: any[]) => db.prepare(sql).run(...p);
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

// ------------------------------------------------------------------ what a site holds

const str = (max: number) => z.string().trim().max(max).optional().default("");
const httpUrl = z.union([z.literal(""), z.string().trim().max(500).regex(/^https?:\/\/\S+$/i, "Links must start with https://")]).optional().default("");

export const THEMES = ["kasavu", "marigold", "lotus", "monsoon", "midnight"] as const;
export const FONTS = ["script", "classic", "engraved", "modern"] as const;
export const OPENINGS = ["doors", "curtain", "petals", "envelope", "none"] as const;

export const SiteData = z.object({
  partner1: str(60), partner2: str(60),
  date: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional().default(""),
  venue: str(200), city: str(80),
  theme: z.enum(THEMES).optional().default("kasavu"),
  font: z.enum(FONTS).optional().default("script"),
  opening: z.enum(OPENINGS).optional().default("doors"),
  music: z.object({
    track: z.string().max(40).optional().default("none"),     // a track id from studio.json → website.music, "custom" or "none"
    custom_url: httpUrl,
    start: z.coerce.number().int().min(0).max(600).optional().default(0),
    plays: z.enum(["opening_and_site", "opening_only"]).optional().default("opening_and_site"),
  }).optional().default({ track: "none", custom_url: "", start: 0, plays: "opening_and_site" }),
  story: str(3000),
  hashtag: str(60),
  schedule: z.array(z.object({ name: z.string().trim().min(1).max(80), date: str(10), time: str(5), venue: str(200), map_url: httpUrl })).max(12).optional().default([]),
  gifts: z.object({ message: str(600), upi: str(80), registry_url: httpUrl }).optional().default({ message: "", upi: "", registry_url: "" }),
  faqs: z.array(z.object({ q: z.string().trim().min(1).max(200), a: z.string().trim().max(1000) })).max(15).optional().default([]),
  dress_code: str(400),
  rsvp: z.object({
    enabled: z.boolean().optional().default(true),
    deadline: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional().default(""),
    whatsapp: str(20),
    password_protected: z.boolean().optional().default(false),
    attendance: z.boolean().optional().default(true),
    guest_count: z.boolean().optional().default(true),
    blessing: z.boolean().optional().default(true),
    dietary: z.enum(["off", "optional", "required"]).optional().default("optional"),
    questions: z.array(z.string().trim().min(1).max(200)).max(5).optional().default([]),
  }).optional().default({} as any),
});
export type SiteData = z.infer<typeof SiteData>;

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 40) || "our-wedding";

/** A sensible first draft from the booking: names, first event date/venue and the event schedule. */
function draftFrom(projectId: string): SiteData {
  const p = getProject(projectId)!;
  const [a, b] = String(p.client_name).split(/\s*&\s*|\s+and\s+/i);
  const events = p.events as Row[];
  const main = events.find((e) => /wedding|muhurtham|nikah|church|ceremony/i.test(e.name) && e.date) ?? events.find((e) => e.date) ?? events[0];
  return SiteData.parse({
    partner1: a?.trim() ?? "", partner2: b?.trim() ?? "",
    date: main?.date ?? "", venue: main?.venue ?? "",
    schedule: events.map((e) => ({ name: e.name, date: e.date ?? "", time: e.start_time ?? "", venue: e.venue ?? "", map_url: "" })),
    rsvp: { whatsapp: p.client_phone ?? "" },
  });
}

function uniqueSlug(base: string, projectId: string) {
  let slug = slugify(base), n = 1;
  while (one("SELECT 1 FROM wedding_sites WHERE slug = ? AND project_id != ?", slug, projectId)) slug = `${slugify(base)}-${++n}`;
  return slug;
}
function newCode() {
  for (;;) { const c = String(randomInt(100000, 1_000_000)); if (!one("SELECT 1 FROM wedding_sites WHERE code = ?", c)) return c; }
}

// ------------------------------------------------------------------ studio side

/** Make sure a booking has a website record (code + draft). Returns the studio's view of it. */
export function ensureSite(projectId: string) {
  if (!getProject(projectId)) return null;
  if (!one("SELECT 1 FROM wedding_sites WHERE project_id = ?", projectId)) {
    const d = draftFrom(projectId);
    run("INSERT INTO wedding_sites (project_id, code, slug, data_json) VALUES (?, ?, ?, ?)",
      projectId, newCode(), uniqueSlug([d.partner1, d.partner2].filter(Boolean).join(" and "), projectId), JSON.stringify(d));
  }
  return studioView(projectId);
}

export function studioView(projectId: string) {
  const s = one("SELECT * FROM wedding_sites WHERE project_id = ?", projectId);
  if (!s) return null;
  return { code: s.code, slug: s.slug, published: !!s.published, updated_at: s.updated_at, has_password: !!s.password_hash, data: JSON.parse(s.data_json) as SiteData, rsvp: rsvpSummary(projectId) };
}

export function resetCode(projectId: string) { run("UPDATE wedding_sites SET code = ? WHERE project_id = ?", newCode(), projectId); }
export function setPublished(projectId: string, on: boolean) { run("UPDATE wedding_sites SET published = ?, updated_at = datetime('now') WHERE project_id = ?", on ? 1 : 0, projectId); }

export function rsvpSummary(projectId: string) {
  const list = all("SELECT * FROM rsvps WHERE project_id = ? ORDER BY created_at DESC", projectId).map((r): Row => ({ ...r, answers: r.answers_json ? JSON.parse(r.answers_json) : [], answers_json: undefined }));
  const yes = list.filter((r) => r.attending === "yes");
  const dietary: Record<string, number> = {};
  for (const r of yes) if (r.dietary) dietary[r.dietary] = (dietary[r.dietary] ?? 0) + r.guests;
  return { responses: list.length, attending: yes.length, guests: yes.reduce((t, r) => t + r.guests, 0), declined: list.filter((r) => r.attending === "no").length, maybe: list.filter((r) => r.attending === "maybe").length, dietary, list };
}

export function rsvpCsv(projectId: string) {
  const s = studioView(projectId);
  const qs = s?.data.rsvp.questions ?? [];
  const cell = (v: unknown) => { let t = v == null ? "" : String(v); if (/^(=|@|\t|[+-](?![\d ]))/.test(t)) t = "'" + t; return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ["created_at", "name", "phone", "attending", "guests", "dietary", "blessing", ...qs];
  const rows = (s?.rsvp.list ?? []).map((r: Row) => [r.created_at, r.name, r.phone, r.attending, r.guests, r.dietary, r.blessing, ...qs.map((_, i) => r.answers[i] ?? "")].map(cell).join(","));
  return [head.map(cell).join(","), ...rows].join("\n");
}

// ------------------------------------------------------------------ couple side (builder, logged in with the code)

export function projectForCode(code: string): string | null {
  if (!/^\d{6}$/.test(code)) return null;
  const s = one("SELECT w.project_id FROM wedding_sites w JOIN projects p ON p.id = w.project_id WHERE w.code = ? AND p.status != 'cancelled'", code);
  return s?.project_id ?? null;
}

/** Everything the builder needs: the draft, the options and the studio's music list. */
export function builderView(projectId: string) {
  const s = studioView(projectId)!;
  return { slug: s.slug, published: s.published, has_password: s.has_password, data: s.data, rsvp: s.rsvp, options: options() };
}

export function options() {
  const w = (loadStudio() as any).website ?? {};
  return { music: (w.music ?? []) as { id: string; name: string; style: string; url?: string }[], studio: loadStudio().studio.name };
}

export function saveSite(projectId: string, data: SiteData, opts: { slug?: string; password?: string | null; publish?: boolean }) {
  const s = one("SELECT * FROM wedding_sites WHERE project_id = ?", projectId);
  if (!s) throw new Error("Not found");
  if (opts.slug !== undefined && opts.slug !== s.slug) {
    const want = slugify(opts.slug);
    if (one("SELECT 1 FROM wedding_sites WHERE slug = ? AND project_id != ?", want, projectId)) throw new Error("That web address is taken. Try another.");
    run("UPDATE wedding_sites SET slug = ? WHERE project_id = ?", want, projectId);
  }
  if (opts.password !== undefined) run("UPDATE wedding_sites SET password_hash = ? WHERE project_id = ?", opts.password ? sha(projectId + ":" + opts.password) : null, projectId);
  if (data.rsvp.password_protected && !opts.password && !s.password_hash) throw new Error("Set a password for guests, or turn password protection off.");
  run("UPDATE wedding_sites SET data_json = ?, updated_at = datetime('now') WHERE project_id = ?", JSON.stringify(data), projectId);
  if (opts.publish !== undefined) setPublished(projectId, opts.publish);
}

// ------------------------------------------------------------------ guests (public site)

export function siteBySlug(slug: string) {
  return one("SELECT w.*, p.status FROM wedding_sites w JOIN projects p ON p.id = w.project_id WHERE w.slug = ?", slug);
}

/** What guests see. Locked sites only show the names until the password is given. */
export function publicView(slug: string, password?: string, preview = false) {
  const s = siteBySlug(slug);
  if (!s || s.status === "cancelled" || (!s.published && !preview)) return null;
  const data = JSON.parse(s.data_json) as SiteData;
  const locked = !preview && data.rsvp.password_protected && !!s.password_hash && sha(s.project_id + ":" + (password ?? "")) !== s.password_hash;
  const music = data.music.track === "custom" ? data.music.custom_url : options().music.find((m) => m.id === data.music.track)?.url ?? "";
  const studio = loadStudio().studio;
  const base = { slug: s.slug, partner1: data.partner1, partner2: data.partner2, theme: data.theme, font: data.font, opening: data.opening, studio: { name: studio.name, whatsapp: studio.whatsapp } };
  if (locked) return { ...base, locked: true };
  return { ...base, locked: false, ...data, music: { ...data.music, url: music, custom_url: undefined }, rsvp: { ...data.rsvp, whatsapp: data.rsvp.whatsapp } };
}

export const RsvpBody = z.object({
  password: z.string().max(100).optional(),
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(20).optional().default(""),
  attending: z.enum(["yes", "no", "maybe"]).optional().default("yes"),
  guests: z.coerce.number().int().min(0).max(30).optional().default(1),
  dietary: z.string().trim().max(60).optional().default(""),
  blessing: z.string().trim().max(1000).optional().default(""),
  answers: z.array(z.string().trim().max(500)).max(5).optional().default([]),
  website: z.string().max(0).optional(), // honeypot
});

export function addRsvp(slug: string, b: z.infer<typeof RsvpBody>) {
  const v = publicView(slug, b.password);
  if (!v) throw new Error("Not found");
  if (v.locked || !("rsvp" in v)) throw new Error("Please enter the password from your invitation.");
  const r = v.rsvp;
  if (!r.enabled) throw new Error("RSVPs are closed for this wedding.");
  if (r.deadline && new Date().toISOString().slice(0, 10) > r.deadline) throw new Error("RSVPs closed on " + r.deadline + ". Please message the couple directly.");
  if (r.dietary === "required" && b.attending !== "no" && !b.dietary) throw new Error("Please choose a food preference.");
  const s = siteBySlug(slug)!;
  // One answer per phone number: a second RSVP from the same number updates the first.
  const key = b.phone.replace(/\D/g, "").slice(-10);
  const prev = key.length === 10 ? all("SELECT id, phone FROM rsvps WHERE project_id = ?", s.project_id).find((x) => String(x.phone ?? "").replace(/\D/g, "").slice(-10) === key) : undefined;
  const id = prev?.id ?? randomUUID();
  const vals = [b.name, b.phone || null, r.attendance ? b.attending : "yes", b.attending === "no" ? 0 : r.guest_count ? Math.max(1, b.guests) : 1,
    r.dietary === "off" ? null : b.dietary || null, r.blessing ? b.blessing || null : null, JSON.stringify(b.answers.slice(0, r.questions.length))];
  if (prev) run("UPDATE rsvps SET name = ?, phone = ?, attending = ?, guests = ?, dietary = ?, blessing = ?, answers_json = ?, created_at = datetime('now') WHERE id = ?", ...vals, id);
  else run("INSERT INTO rsvps (name, phone, attending, guests, dietary, blessing, answers_json, id, project_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", ...vals, id, s.project_id);
  return { id, updated: !!prev, project_id: s.project_id as string };
}

/** Public blessings wall (first names only, attending guests who wrote something). */
export function blessings(slug: string) {
  const s = siteBySlug(slug);
  if (!s) return [];
  return all("SELECT name, blessing FROM rsvps WHERE project_id = ? AND blessing IS NOT NULL AND blessing != '' ORDER BY created_at DESC LIMIT 30", s.project_id)
    .map((r) => ({ name: String(r.name).split(/\s+/)[0], text: r.blessing }));
}

/** One line for the chatbot about a booked couple's website. */
export function websiteBrief(projectId: string, baseUrl: string): string {
  const s = studioView(projectId) ?? ensureSite(projectId)!;
  const link = `${baseUrl}/w/${s.slug}`;
  return `Wedding website: ${s.published ? `live at ${link}` : "not published yet"}. Builder: ${baseUrl}/website.html (website code ${s.code}, also in their client portal). RSVPs so far: ${s.rsvp.attending} attending (${s.rsvp.guests} guests), ${s.rsvp.declined} can't come.`;
}
