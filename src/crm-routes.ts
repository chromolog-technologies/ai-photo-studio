// HTTP routes for the studio CRM (/api/admin/*, password protected in server.ts)
// and the client portal (/api/portal/*, one-time-code login + HttpOnly cookie).
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import * as crm from "./crm.js";
import { ensureSite } from "./website.js";
import { loadPortfolio, loadStudio } from "./kb.js";
import { rateLimiter } from "./limits.js";
import { notifyPhotographer } from "./notify.js";
import { sendText, whatsappEnabled } from "./whatsapp.js";

const date = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional();
const time = z.union([z.literal(""), z.string().regex(/^\d{2}:\d{2}$/)]).optional();
const url = z.union([z.literal(""), z.string().trim().url().max(500).refine((u) => /^https?:\/\//i.test(u), "http(s) only")]).optional();
const EventIn = z.object({ name: z.string().trim().min(1).max(80), date, venue: z.string().trim().max(200).optional() });

const ConvertBody = z.object({ package_id: z.string().max(40).optional(), total_amount: z.number().int().min(0).max(1e8).optional(), events: z.array(EventIn).max(10).optional() });
const NewProjectBody = ConvertBody.extend({
  client_name: z.string().trim().min(2).max(120), client_phone: z.string().trim().max(20).optional(),
  client_email: z.union([z.literal(""), z.string().trim().email()]).optional(), title: z.string().trim().max(120).optional(),
});
const ProjectPatch = z.object({
  title: z.string().trim().min(1).max(120), client_name: z.string().trim().min(1).max(120), client_phone: z.string().trim().max(20),
  client_email: z.string().trim().max(200), package: z.string().trim().max(80), total_amount: z.number().int().min(0).max(1e8),
  status: z.enum(["active", "completed", "cancelled"]), contract_text: z.string().max(20000),
  whatsapp_group_url: url, pinterest_url: url, studio_notes: z.string().max(4000),
}).partial();
const EventBody = z.object({
  id: z.string().uuid().optional(), name: z.string().trim().min(1).max(80).optional(), date, start_time: time, end_time: time,
  venue: z.string().trim().max(200).optional(), notes: z.string().trim().max(1000).optional(),
  client_confirmed: z.boolean().optional(), team: z.array(z.string().max(40)).max(12).optional(),
});
const PaymentBody = z.object({
  id: z.string().uuid().optional(), label: z.string().trim().min(1).max(80).optional(), amount: z.number().int().min(0).max(1e8).optional(),
  due_date: date, method: z.string().trim().max(40).optional(), paid: z.boolean().optional(), paid_at: date,
});
const DeliverableBody = z.object({
  id: z.string().uuid().optional(), name: z.string().trim().min(1).max(120).optional(),
  status: z.enum(["pending", "in_progress", "ready", "delivered"]).optional(), eta: date, link: url,
});
const MoodBody = z.object({ kind: z.enum(["link", "note"]), url, note: z.string().trim().max(1000).optional() })
  .refine((m) => (m.kind === "link" ? !!m.url : !!m.note), "Add a link or a note");

type P = { Params: { id: string; sub?: string } };
const bad = (reply: FastifyReply, err: z.ZodError | string) => reply.code(400).send({ error: typeof err === "string" ? err : err.issues[0]?.message ?? "Invalid input" });
const exists = (id: string) => !!crm.getProject(id);

export function registerCrmRoutes(app: FastifyInstance) {
  // ------------------------------------------------------------ studio
  app.get("/crm", (_req, reply) => reply.sendFile("crm.html"));
  app.get("/api/admin/dashboard", async () => crm.dashboard());
  app.get("/api/admin/team", async () => loadPortfolio().team.map((t) => ({ id: t.id, name: t.name, role: t.role, phone: t.phone ?? null })));
  app.get("/api/admin/packages", async () => loadStudio().packages.map((p) => ({ id: p.id, name: p.name, price: p.price })));
  app.get("/api/admin/projects", async () => crm.listProjects());
  app.get<P>("/api/admin/projects/:id", async (req, reply) => crm.getProject(req.params.id) ?? reply.code(404).send({ error: "Not found" }));
  app.get<{ Querystring: { from?: string; to?: string } }>("/api/admin/calendar", async (req) => {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from ?? "") ? req.query.from! : new Date().toISOString().slice(0, 10);
    const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to ?? "") ? req.query.to! : "9999-12-31";
    return crm.calendar(from, to);
  });

  app.post<P>("/api/admin/leads/:id/convert", async (req, reply) => {
    const b = ConvertBody.safeParse(req.body ?? {});
    if (!b.success) return bad(reply, b.error);
    try { return { id: crm.convertLead(req.params.id, b.data) }; } catch (e) { return reply.code(404).send({ error: (e as Error).message }); }
  });
  app.post("/api/admin/projects", async (req, reply) => {
    const b = NewProjectBody.safeParse(req.body);
    if (!b.success) return bad(reply, b.error);
    return { id: crm.createProject({ ...b.data, client_email: b.data.client_email || undefined }) };
  });
  app.patch<P>("/api/admin/projects/:id", async (req, reply) => {
    const b = ProjectPatch.safeParse(req.body);
    if (!b.success) return bad(reply, b.error);
    if (!exists(req.params.id)) return reply.code(404).send({ error: "Not found" });
    crm.updateProject(req.params.id, b.data);
    return { ok: true };
  });

  const child = <T extends z.ZodTypeAny>(path: string, schema: T, save: (pid: string, body: z.infer<T>) => string, del: (pid: string, id: string) => void) => {
    app.post<P>(`/api/admin/projects/:id/${path}`, async (req, reply) => {
      const b = schema.safeParse(req.body);
      if (!b.success) return bad(reply, b.error);
      if (!exists(req.params.id)) return reply.code(404).send({ error: "Not found" });
      try { return { id: save(req.params.id, b.data) }; } catch (e) { return bad(reply, (e as Error).message); }
    });
    app.delete<P>(`/api/admin/projects/:id/${path}/:sub`, async (req) => { del(req.params.id, req.params.sub!); return { ok: true }; });
  };
  child("events", EventBody, (pid, b) => crm.saveEvent(pid, b, "studio"), crm.deleteEvent);
  child("payments", PaymentBody, crm.savePayment, crm.deletePayment);
  child("deliverables", DeliverableBody, crm.saveDeliverable, crm.deleteDeliverable);
  child("moodboard", MoodBody, (pid, b) => crm.addMoodboard(pid, b, "studio"), (pid, id) => crm.deleteMoodboard(pid, id));
  app.patch<P>("/api/admin/projects/:id/requests/:sub", async (req, reply) => {
    const b = z.object({ status: z.enum(["open", "done"]) }).safeParse(req.body);
    if (!b.success) return bad(reply, b.error);
    crm.setRequestStatus(req.params.id, req.params.sub!, b.data.status);
    return { ok: true };
  });

  // ------------------------------------------------------------ client portal
  const COOKIE = "gfw_portal";
  const otpPerIp = rateLimiter(10, 60 * 60_000);
  const otpPerPhone = rateLimiter(4, 60 * 60_000);
  const verifyPerIp = rateLimiter(30, 60 * 60_000);
  const portalWrites = rateLimiter(60, 60 * 60_000);

  const token = (req: FastifyRequest) =>
    (req.headers.cookie ?? "").split(";").map((c) => c.trim().split("=")).find(([k]) => k === COOKIE)?.[1];
  const phoneOf = (req: FastifyRequest) => crm.sessionPhone(token(req));
  /** The project id from the URL, but only if it belongs to the logged-in couple. */
  const own = (req: FastifyRequest<P>, reply: FastifyReply): string | null => {
    const phone = phoneOf(req);
    if (!phone) { reply.code(401).send({ error: "Please log in again" }); return null; }
    if (!crm.projectsForPhone(phone).includes(req.params.id)) { reply.code(404).send({ error: "Not found" }); return null; }
    if (req.method !== "GET" && !portalWrites(phone)) { reply.code(429).send({ error: "Too many changes, try again later" }); return null; }
    return req.params.id;
  };
  const secure = process.env.PUBLIC_URL?.startsWith("https://") ? "; Secure" : "";

  app.post("/api/portal/otp/request", async (req, reply) => {
    const b = z.object({ phone: z.string().trim().regex(/^\+?[\d\s-]{10,20}$/) }).safeParse(req.body);
    if (!b.success) return bad(reply, "Enter your phone number with country code");
    const key = crm.phoneKey(b.data.phone);
    if (!otpPerIp(req.ip) || !otpPerPhone(key)) return reply.code(429).send({ error: "Too many codes requested. Try again in an hour." });
    const code = crm.createOtp(b.data.phone);
    const res: Record<string, unknown> = { ok: true, message: "If this number has a booking with us, a code is on its way on WhatsApp." };
    if (code) {
      const studio = loadStudio().studio.name;
      if (whatsappEnabled()) {
        sendText(b.data.phone.replace(/\D/g, ""), `${code} is your ${studio} client portal code. It expires in 10 minutes. Don't share it with anyone.`)
          .catch((e) => req.log.error(e, "otp send failed"));
      }
      if (process.env.OTP_DEBUG === "1") res.demo_code = code; // local testing only
      req.log.info({ phone: "…" + key.slice(-4) }, "portal code issued");
    }
    return res; // same answer either way, so the form can't be used to find out who is a client
  });
  app.post("/api/portal/otp/verify", async (req, reply) => {
    const b = z.object({ phone: z.string().trim().max(20), code: z.string().trim().regex(/^\d{6}$/) }).safeParse(req.body);
    if (!b.success) return bad(reply, "Enter the 6-digit code");
    if (!verifyPerIp(req.ip)) return reply.code(429).send({ error: "Too many attempts. Try again later." });
    const t = crm.verifyOtp(b.data.phone, b.data.code);
    if (!t) return reply.code(401).send({ error: "That code didn't work. Check it or ask for a new one." });
    reply.header("set-cookie", `${COOKIE}=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}${secure}`);
    return { ok: true };
  });
  app.post("/api/portal/logout", async (req, reply) => {
    crm.endSession(token(req));
    reply.header("set-cookie", `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
    return { ok: true };
  });
  app.get("/api/portal/me", async (req, reply) => {
    const phone = phoneOf(req);
    if (!phone) return reply.code(401).send({ error: "Not logged in" });
    return { projects: crm.projectsForPhone(phone).map((id) => {
      const v = crm.portalView(id); if (!v) return null;
      const w = ensureSite(id)!;
      return { ...v, website: { code: w.code, slug: w.slug, published: w.published, rsvp: { responses: w.rsvp.responses, attending: w.rsvp.attending, guests: w.rsvp.guests, declined: w.rsvp.declined } } };
    }).filter(Boolean) };
  });

  app.post<P>("/api/portal/projects/:id/contract/sign", async (req, reply) => {
    const id = own(req, reply); if (!id) return;
    const b = z.object({ name: z.string().trim().min(3).max(120), agree: z.literal(true) }).safeParse(req.body);
    if (!b.success) return bad(reply, "Type your full name and tick the box to sign");
    crm.signContract(id, b.data.name, req.ip);
    await notifyPhotographer("contract_signed", { projectId: id, name: b.data.name });
    return { ok: true };
  });
  app.post<P>("/api/portal/projects/:id/events/:sub", async (req, reply) => {
    const id = own(req, reply); if (!id) return;
    const b = EventBody.pick({ start_time: true, end_time: true, venue: true, notes: true, client_confirmed: true }).safeParse(req.body);
    if (!b.success) return bad(reply, b.error);
    try { crm.saveEvent(id, { ...b.data, id: req.params.sub }, "client"); } catch (e) { return bad(reply, (e as Error).message); }
    await notifyPhotographer("client_updated_event", { projectId: id, eventId: req.params.sub, ...b.data });
    return { ok: true };
  });
  app.post<P>("/api/portal/projects/:id/moodboard", async (req, reply) => {
    const id = own(req, reply); if (!id) return;
    const b = MoodBody.safeParse(req.body);
    if (!b.success) return bad(reply, b.error);
    return { id: crm.addMoodboard(id, b.data, "client") };
  });
  app.delete<P>("/api/portal/projects/:id/moodboard/:sub", async (req, reply) => {
    const id = own(req, reply); if (!id) return;
    crm.deleteMoodboard(id, req.params.sub!, "client");
    return { ok: true };
  });
  app.post<P>("/api/portal/projects/:id/requests", async (req, reply) => {
    const id = own(req, reply); if (!id) return;
    const b = z.object({ text: z.string().trim().min(2).max(1000) }).safeParse(req.body);
    if (!b.success) return bad(reply, b.error);
    const rid = crm.addRequest(id, b.data.text);
    await notifyPhotographer("client_request", { projectId: id, text: b.data.text });
    return { id: rid };
  });
}

/** Hourly: tell the studio about payments falling due, and nudge the couple on WhatsApp if it's connected. */
export function startPaymentReminders(log: { info: (o: object, m: string) => void; error: (o: unknown, m: string) => void }) {
  const tick = async () => {
    for (const p of crm.paymentsNeedingReminder()) {
      try {
        await notifyPhotographer("payment_due", { projectId: p.project_id, client: p.client_name, label: p.label, amount: p.amount, due_date: p.due_date });
        if (whatsappEnabled() && p.client_phone) {
          const amt = "₹" + Number(p.amount).toLocaleString("en-IN");
          await sendText(p.client_phone.replace(/\D/g, ""), `Hi ${p.client_name}, a gentle reminder from ${loadStudio().studio.name}: ${p.label} of ${amt} is due on ${p.due_date}. You can see all details in your client portal. Thank you!`);
        }
        crm.markReminded(p.id);
        log.info({ payment: p.id }, "payment reminder sent");
      } catch (e) { log.error(e, "payment reminder failed"); }
    }
  };
  setTimeout(tick, 15_000);
  return setInterval(tick, 60 * 60_000);
}
