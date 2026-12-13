// Tell the photographer about new leads and handoff requests.
// For now: console log + optional webhook (e.g. a Zapier/Make hook that sends
// WhatsApp or email). Direct WhatsApp alerts arrive with the WhatsApp phase.
export async function notifyPhotographer(event: "new_lead" | "lead_updated" | "handoff" | "contract_signed" | "client_updated_event" | "client_request" | "payment_due" | "wedding_rsvp" | "wedding_site_published", payload: Record<string, unknown>) {
  console.log(`[notify] ${event}`, JSON.stringify(payload));
  const url = process.env.NOTIFY_WEBHOOK_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ event, ...payload, at: new Date().toISOString() }),
    });
  } catch (err) {
    console.error("[notify] webhook failed", err);
  }
}
