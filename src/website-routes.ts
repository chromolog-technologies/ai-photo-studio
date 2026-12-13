// Routes for wedding websites:
//   /w/<slug>                 the couple's public wedding site (guests)
//   /website.html             the 7-step builder (couple, logs in with the 6-digit website code)
//   /api/wedding/*            public data + RSVP
//   /api/builder              builder load/save (header x-website-code)
//   /api/admin/projects/:id/website*   studio side (password protected in server.ts)
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import * as web from "./website.js";
import { rateLimiter } from "./limits.js";
import { notifyPhotographer } from "./notify.js";

const bad = (reply: FastifyReply, err: z.ZodError | string) => reply.code(400).send({ error: typeof err === "string" ? err : err.issues[0]?.message ?? "Invalid input" });
type S = { Params: { slug: string } };
type P = { Params: { id: string } };

export function registerWebsiteRoutes(app: FastifyInstance) {
  // ------------------------------------------------------------ guests
  const viewPerIp = rateLimiter(120, 10 * 60_000);
  const unlockPerIp = rateLimiter(20, 15 * 60_000);
  const rsvpPerIp = rateLimiter(20, 60 * 60_000);

  app.get<S>("/w/:slug", (_req, reply) => reply.sendFile("wedding.html"));
  app.post<S>("/api/wedding/:slug", async (req, reply) => {
    const pw = z.object({ password: z.string().max(100).optional() }).safeParse(req.body ?? {});
    if (!viewPerIp(req.ip) || (pw.data?.password && !unlockPerIp(req.ip))) return reply.code(429).send({ error: "Too many tries. Please wait a few minutes." });
    const v = web.publicView(req.params.slug, pw.data?.password);
    if (!v) return reply.code(404).send({ error: "This wedding website isn't available." });
    if (pw.data?.password && v.locked) return reply.code(401).send({ error: "That password didn't work. It's on your invitation." });
    return { ...v, blessings: v.locked ? [] : web.blessings(req.params.slug) };
  });
  app.post<S>("/api/wedding/:slug/rsvp", async (req, reply) => {
    const b = web.RsvpBody.safeParse(req.body);
    if (!b.success) return bad(reply, b.error.issues[0]?.path[0] === "name" ? "Please add your name." : b.error);
    if (!rsvpPerIp(req.ip)) return reply.code(429).send({ error: "Too many replies from this connection. Please message the couple." });
    try {
      const r = web.addRsvp(req.params.slug, b.data);
      await notifyPhotographer("wedding_rsvp", { projectId: r.project_id, name: b.data.name, attending: b.data.attending, guests: b.data.guests });
      return { ok: true, updated: r.updated };
    } catch (e) { return bad(reply, (e as Error).message); }
  });

  // ------------------------------------------------------------ couple (builder)
  const codePerIp = rateLimiter(15, 15 * 60_000);
  const savesPerSite = rateLimiter(120, 60 * 60_000);
  const byCode = (req: FastifyRequest, reply: FastifyReply): string | null => {
    const code = String(req.headers["x-website-code"] ?? "").trim();
    const id = web.projectForCode(code);
    if (!id) {
      if (!codePerIp(req.ip)) reply.code(429).send({ error: "Too many tries. Please wait 15 minutes." });
      else reply.code(401).send({ error: "That code didn't work. Ask your photographer for your 6-digit website code." });
      return null;
    }
    return id;
  };
  app.get("/api/builder", async (req, reply) => { const id = byCode(req, reply); if (!id) return; return web.builderView(id); });
  const SaveBody = z.object({
    data: web.SiteData,
    slug: z.string().trim().min(3).max(40).optional(),
    password: z.union([z.null(), z.string().trim().min(4, "Use at least 4 characters for the guest password").max(60)]).optional(),
    publish: z.boolean().optional(),
  });
  app.put("/api/builder", async (req, reply) => {
    const id = byCode(req, reply); if (!id) return;
    if (!savesPerSite(id)) return reply.code(429).send({ error: "Lots of saves in a short time. Try again in a while." });
    const b = SaveBody.safeParse(req.body);
    if (!b.success) return bad(reply, b.error);
    const before = web.studioView(id)!;
    try { web.saveSite(id, b.data.data, { slug: b.data.slug, password: b.data.password, publish: b.data.publish }); } catch (e) { return bad(reply, (e as Error).message); }
    if (b.data.publish && !before.published) await notifyPhotographer("wedding_site_published", { projectId: id, slug: web.studioView(id)!.slug });
    return web.builderView(id);
  });

  // ------------------------------------------------------------ studio
  app.get<P>("/api/admin/projects/:id/website", async (req, reply) => web.ensureSite(req.params.id) ?? reply.code(404).send({ error: "Not found" }));
  app.post<P>("/api/admin/projects/:id/website/code", async (req, reply) => {
    if (!web.ensureSite(req.params.id)) return reply.code(404).send({ error: "Not found" });
    web.resetCode(req.params.id); return web.studioView(req.params.id);
  });
  app.patch<P>("/api/admin/projects/:id/website", async (req, reply) => {
    const b = z.object({ published: z.boolean() }).safeParse(req.body);
    if (!b.success) return bad(reply, b.error);
    if (!web.ensureSite(req.params.id)) return reply.code(404).send({ error: "Not found" });
    web.setPublished(req.params.id, b.data.published); return web.studioView(req.params.id);
  });
  app.get<P>("/api/admin/projects/:id/rsvps.csv", async (req, reply) =>
    reply.header("content-type", "text/csv; charset=utf-8").header("content-disposition", `attachment; filename="rsvps.csv"`).send("﻿" + web.rsvpCsv(req.params.id)));
}
