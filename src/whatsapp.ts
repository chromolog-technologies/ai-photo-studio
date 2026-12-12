// WhatsApp Business Cloud API (Meta): receive messages on a webhook, reply as the bot.
// Setup: Meta developer app -> WhatsApp -> configure webhook URL https://YOUR-SERVER/webhooks/whatsapp
// with WHATSAPP_VERIFY_TOKEN, subscribe to "messages", and set the env vars in .env.example.
import { createHmac, timingSafeEqual } from "node:crypto";

const API_VERSION = process.env.WHATSAPP_API_VERSION ?? "v23.0";

export const whatsappEnabled = () => Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);

/** Check Meta's X-Hub-Signature-256 header against the raw request body. */
export function validSignature(rawBody: Buffer, header: string | undefined): boolean {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) return true; // not configured: accept (set it in production)
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(header.slice(7)), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type IncomingMessage = { from: string; id: string; name?: string; text: string };

/** Pull the customer text messages out of a webhook payload. Non-text messages get a short note. */
export function parseWebhook(body: any): IncomingMessage[] {
  const out: IncomingMessage[] = [];
  for (const entry of body?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      const value = change?.value;
      const names = new Map<string, string>((value?.contacts ?? []).map((c: any) => [c.wa_id, c.profile?.name]));
      for (const m of value?.messages ?? []) {
        let text: string | undefined;
        if (m.type === "text") text = m.text?.body;
        else if (m.type === "button") text = m.button?.text;
        else if (m.type === "interactive") text = m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title;
        else text = `[The customer sent a ${m.type} message, which the assistant can't open. Ask them to type their question.]`;
        if (text) out.push({ from: m.from, id: m.id, name: names.get(m.from), text });
      }
    }
  }
  return out;
}

async function graph(path: string, payload: unknown) {
  const res = await fetch(`https://graph.facebook.com/${API_VERSION}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) console.error(`[whatsapp] ${path} failed ${res.status}: ${await res.text()}`);
}

export const markRead = (messageId: string) =>
  graph("messages", { messaging_product: "whatsapp", status: "read", message_id: messageId });

export const sendText = (to: string, body: string) =>
  graph("messages", { messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: true, body: body.slice(0, 4096) } });
