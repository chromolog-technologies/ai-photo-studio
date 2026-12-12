import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { handleMessage } from "./bot.js";
import { loadPortfolio, loadStudio } from "./kb.js";
import { listConversations, listLeads, loadMessages, setLeadStatus } from "./db.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = Fastify({ logger: { level: "info" } });

app.register(fastifyStatic, { root: path.join(here, "..", "public") });

// Allow the widget to be embedded on the studio's own website.
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? "*").split(",").map((s) => s.trim());
app.addHook("onRequest", async (req, reply) => {
  if (!req.url.startsWith("/api/chat")) return;
  const origin = req.headers.origin;
  if (origin && (allowedOrigins.includes("*") || allowedOrigins.includes(origin))) {
    reply.header("access-control-allow-origin", origin);
    reply.header("access-control-allow-headers", "content-type");
    reply.header("access-control-allow-methods", "POST, OPTIONS");
  }
  if (req.method === "OPTIONS") return reply.code(204).send();
});

const ChatBody = z.object({
  sessionId: z.string().min(8).max(100),
  message: z.string().trim().min(1).max(2000),
});

app.post("/api/chat", async (req, reply) => {
  const parsed = ChatBody.safeParse(req.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid message" });
  const text = await handleMessage("web", parsed.data.sessionId, parsed.data.message);
  return { reply: text };
});

app.get("/api/portfolio", async () => ({ studioName: loadStudio().studio.name, ...loadPortfolio() }));

// ---- Studio-side (enquiries list). Protected with a simple password. ----
function checkAdmin(header: string | undefined): boolean {
  const pass = process.env.ADMIN_PASSWORD;
  if (!pass || !header?.startsWith("Basic ")) return false;
  const given = Buffer.from(header.slice(6), "base64").toString().split(":").slice(1).join(":");
  const a = Buffer.from(given), b = Buffer.from(pass);
  return a.length === b.length && timingSafeEqual(a, b);
}
app.addHook("onRequest", async (req, reply) => {
  if (!req.url.startsWith("/admin") && !req.url.startsWith("/api/admin")) return;
  if (!checkAdmin(req.headers.authorization)) {
    reply.header("www-authenticate", 'Basic realm="Studio"').code(401).send("Login required");
  }
});

app.get("/admin", (_req, reply) => reply.sendFile("admin.html"));
app.get("/api/admin/leads", async () => listLeads());
app.get("/api/admin/conversations", async () => listConversations());
app.get<{ Params: { id: string } }>("/api/admin/conversations/:id", async (req) => {
  // Return only the readable text of each turn.
  return loadMessages(req.params.id).flatMap((m) => {
    const blocks = Array.isArray(m.content) ? (m.content as { type: string; text?: string }[]) : [];
    const text = blocks.filter((b) => b.type === "text" && b.text).map((b) => b.text).join("\n");
    return text ? [{ role: m.role, text }] : [];
  });
});
const StatusBody = z.object({ status: z.enum(["new", "contacted", "quoted", "booked", "lost"]) });
app.post<{ Params: { id: string } }>("/api/admin/leads/:id/status", async (req, reply) => {
  const parsed = StatusBody.safeParse(req.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid status" });
  setLeadStatus(req.params.id, parsed.data.status);
  return { ok: true };
});

const port = Number(process.env.PORT ?? 3000);
app.listen({ port, host: "0.0.0.0" }).then(() => {
  console.log(`\n  Demo site:  http://localhost:${port}/demo.html\n  Portfolio:  http://localhost:${port}/portfolio.html\n  Enquiries:  http://localhost:${port}/admin\n`);
});
