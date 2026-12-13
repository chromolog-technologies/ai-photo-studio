import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { handleMessage } from "./bot.js";
import { getOrCreateConversation, appendMessage, leadsCsv, listConversations, listLeads, loadMessages, setLeadSource, updateLead, upsertLead } from "./db.js";
import { publicSite } from "./kb.js";
import { notifyPhotographer } from "./notify.js";
import { rateLimiter } from "./limits.js";
import { registerCrmRoutes, startPaymentReminders } from "./crm-routes.js";
import { registerWebsiteRoutes } from "./website-routes.js";
import { markRead, parseWebhook, sendText, validSignature, whatsappEnabled } from "./whatsapp.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" }, trustProxy: true, bodyLimit: 256 * 1024 });

// Keep the raw body for WhatsApp signature checks.
app.addContentTypeParser("application/json", { parseAs: "buffer" }, (req, body, done) => {
  (req as unknown as { rawBody: Buffer }).rawBody = body as Buffer;
  try { done(null, (body as Buffer).length ? JSON.parse((body as Buffer).toString("utf8")) : {}); }
  catch (err) { done(err as Error, undefined); }
});

app.register(fastifyStatic, { root: path.join(here, "..", "public") });

// Basic security headers for the pages we serve.
app.addHook("onSend", async (_req, reply, payload) => {
  reply.header("x-content-type-options", "nosniff");
  reply.header("referrer-policy", "strict-origin-when-cross-origin");
  return payload;
});

// Allow the widget to be embedded on the studio's own website.
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? "*").split(",").map((s) => s.trim());
app.addHook("onRequest", async (req, reply) => {
  if (!req.url.startsWith("/api/chat") && !req.url.startsWith("/api/enquiry")) return;
  const origin = req.headers.origin;
  if (origin && (allowedOrigins.includes("*") || allowedOrigins.includes(origin))) {
    reply.header("access-control-allow-origin", origin);
    reply.header("access-control-allow-headers", "content-type");
    reply.header("access-control-allow-methods", "POST, OPTIONS");
  }
  if (req.method === "OPTIONS") return reply.code(204).send();
});

// ---- Public website ----
app.get("/api/site", async () => publicSite());
// Old links: the portfolio now lives on the main page.
app.get("/portfolio.html", (_req, reply) => reply.redirect("/#portfolio"));
app.get("/demo.html", (_req, reply) => reply.redirect("/"));

// ---- Website chat ----
const chatPerIp = rateLimiter(40, 10 * 60_000);       // 40 messages / 10 min per IP
const chatPerSession = rateLimiter(15, 60_000);        // 15 messages / min per chat
const ChatBody = z.object({
  sessionId: z.string().regex(/^[\w-]{8,100}$/),
  message: z.string().trim().min(1).max(1000),
});
app.post("/api/chat", async (req, reply) => {
  const parsed = ChatBody.safeParse(req.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid message" });
  if (!chatPerIp(req.ip) || !chatPerSession(parsed.data.sessionId))
    return reply.code(429).send({ reply: "You're sending messages very quickly. Please wait a minute, or call us on the number below." });
  const text = await handleMessage("web", parsed.data.sessionId, parsed.data.message);
  return { reply: text };
});

// ---- Contact form (for people who prefer a form to chat) ----
const formPerIp = rateLimiter(5, 60 * 60_000);
const EnquiryBody = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().regex(/^\+?[\d\s-]{8,20}$/),
  email: z.union([z.literal(""), z.string().trim().email().max(200)]).optional(),
  event_date: z.string().trim().max(40).optional(),
  venue_city: z.string().trim().max(120).optional(),
  package_interest: z.string().trim().max(120).optional(),
  events: z.string().trim().max(200).optional(),
  guest_count: z.coerce.number().int().min(0).max(100000).optional().catch(undefined),
  budget: z.string().trim().max(60).optional(),
  message: z.string().trim().max(2000).optional(),
  website: z.string().max(0).optional(), // honeypot: real people leave it empty
});
app.post("/api/enquiry", async (req, reply) => {
  const parsed = EnquiryBody.safeParse(req.body);
  if (!parsed.success) return reply.code(400).send({ error: "Please check your name and phone number." });
  if (!formPerIp(req.ip)) return reply.code(429).send({ error: "Too many enquiries from this connection. Please call or WhatsApp us." });
  const { message, website: _hp, events, ...fields } = parsed.data;
  if (events) (fields as Record<string, unknown>).event_type = events;
  const conversationId = getOrCreateConversation("form", randomUUID());
  appendMessage(conversationId, "user", [{ type: "text", text: `[Contact form] ${message || "(no message)"}` }]);
  const { id } = upsertLead(conversationId, { ...fields, email: fields.email || undefined, notes: message });
  setLeadSource(conversationId, "form");
  await notifyPhotographer("new_lead", { leadId: id, channel: "form", ...fields, notes: message });
  return { ok: true };
});

// ---- WhatsApp Business webhook ----
app.get("/webhooks/whatsapp", async (req, reply) => {
  const q = req.query as Record<string, string>;
  if (q["hub.mode"] === "subscribe" && process.env.WHATSAPP_VERIFY_TOKEN && q["hub.verify_token"] === process.env.WHATSAPP_VERIFY_TOKEN)
    return reply.type("text/plain").send(q["hub.challenge"]);
  return reply.code(403).send("Forbidden");
});
const seenWa = new Set<string>();
app.post("/webhooks/whatsapp", async (req, reply) => {
  if (!validSignature((req as unknown as { rawBody: Buffer }).rawBody, req.headers["x-hub-signature-256"] as string | undefined))
    return reply.code(401).send("Bad signature");
  reply.code(200).send("ok"); // answer Meta fast; work continues below
  if (!whatsappEnabled()) return;
  for (const m of parseWebhook(req.body)) {
    if (seenWa.has(m.id)) continue; // Meta retries deliveries
    seenWa.add(m.id); if (seenWa.size > 5000) seenWa.clear();
    markRead(m.id).catch(() => {});
    handleMessage("whatsapp", m.from, m.text, { name: m.name })
      .then((text) => sendText(m.from, text.replace(/\[\[album:[a-z0-9-]+\]\]/g, "")))
      .catch((err) => req.log.error(err, "whatsapp reply failed"));
  }
});

// ---- Studio side (enquiries). Protected with a password. ----
function checkAdmin(header: string | undefined): boolean {
  const pass = process.env.ADMIN_PASSWORD;
  if (!pass || !header?.startsWith("Basic ")) return false;
  const given = Buffer.from(header.slice(6), "base64").toString().split(":").slice(1).join(":");
  const a = Buffer.from(given), b = Buffer.from(pass);
  return a.length === b.length && timingSafeEqual(a, b);
}
const adminFails = rateLimiter(20, 15 * 60_000);
app.addHook("onRequest", async (req, reply) => {
  if (!req.url.startsWith("/admin") && !req.url.startsWith("/api/admin") && !req.url.startsWith("/crm")) return;
  if (checkAdmin(req.headers.authorization)) return;
  if (req.headers.authorization && !adminFails(req.ip)) return reply.code(429).send("Too many attempts. Try again later.");
  return reply.header("www-authenticate", 'Basic realm="Studio"').code(401).send("Login required");
});

app.get("/admin", (_req, reply) => reply.redirect("/crm"));
app.get("/api/admin/leads", async () => listLeads());
app.get("/api/admin/leads.csv", async (_req, reply) =>
  reply.header("content-type", "text/csv; charset=utf-8")
    .header("content-disposition", `attachment; filename="enquiries-${new Date().toISOString().slice(0, 10)}.csv"`)
    .send("﻿" + leadsCsv()));
app.get("/api/admin/conversations", async () => listConversations());
app.get<{ Params: { id: string } }>("/api/admin/conversations/:id", async (req) => {
  // Only the readable text of each turn.
  return loadMessages(req.params.id).flatMap((m) => {
    const blocks = Array.isArray(m.content) ? (m.content as { type: string; text?: string }[]) : [];
    const text = blocks.filter((b) => b.type === "text" && b.text).map((b) => b.text).join("\n");
    return text ? [{ role: m.role, text }] : [];
  });
});
const LeadPatch = z.object({
  status: z.enum(["new", "contacted", "quoted", "booked", "lost"]).optional(),
  studio_notes: z.string().max(4000).optional(),
  handoff_done: z.boolean().optional(),
});
app.patch<{ Params: { id: string } }>("/api/admin/leads/:id", async (req, reply) => {
  const parsed = LeadPatch.safeParse(req.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid update" });
  updateLead(req.params.id, parsed.data);
  return { ok: true };
});

registerCrmRoutes(app);
registerWebsiteRoutes(app);
startPaymentReminders(app.log);
app.get("/portal", (_req, reply) => reply.redirect("/portal.html"));

const port = Number(process.env.PORT ?? 3000);
app.listen({ port, host: "0.0.0.0" }).then(() => {
  console.log(`\n  Website:    http://localhost:${port}/\n  Studio CRM: http://localhost:${port}/crm\n  Client portal: http://localhost:${port}/portal.html\n  Wedding website builder: http://localhost:${port}/website.html\n  WhatsApp:   ${whatsappEnabled() ? "enabled" : "off (set WHATSAPP_* in .env)"}\n`);
});
