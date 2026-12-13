// The enquiry assistant: Claude + three tools (availability, lead capture, handoff).
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { appendMessage, countMessages, getOrCreateConversation, loadMessages, markHandoff, setLeadSource, upsertLead } from "./db.js";
import { keyedQueue } from "./limits.js";
import { checkAvailability, findPortfolio, loadPortfolio, loadStudio, publicUrl, type Studio } from "./kb.js";
import { notifyPhotographer } from "./notify.js";
import { bookedDates, clientBrief, projectsForPhone } from "./crm.js";
import { websiteBrief } from "./website.js";

const client = new Anthropic();
const MODEL = process.env.CHAT_MODEL ?? "claude-opus-5-5";
const EFFORT = (process.env.CHAT_EFFORT ?? "low") as "low" | "medium" | "high";
const MAX_TOOL_ROUNDS = 6;
const MAX_STORED_MESSAGES = 160; // long chats get handed to the photographer
const queue = keyedQueue();

type Channel = "web" | "whatsapp";

function systemPrompt(s: Studio): string {
  const money = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  return `You are the enquiry assistant for ${s.studio.name}, a wedding photography and films studio based in ${s.studio.city}. You chat with couples and families who found the studio on its website or WhatsApp.

Your goals, in order:
1. Answer their questions warmly and accurately, using only the studio information below.
2. Learn about their wedding: names, event dates, venue/city, which events (engagement, haldi/mehendi, wedding, reception), rough guest count and budget.
3. Collect a phone number (or email) so the photographer can follow up, and save it with save_lead.
4. Hand over to the photographer (request_handoff) when they are ready to book, want a custom quote or call, are unhappy, or ask for a person.

How to write:
- Sound like a friendly person at the studio. Short messages: 1-4 sentences, like a chat, not an essay. One question at a time.
- Reply in the language the customer writes in (English, Malayalam, Hindi or Manglish are all common).
- Never invent prices, discounts, dates or promises. If something isn't covered below, say the photographer will confirm, and offer a handoff.
- Prices are starting prices; final quotes depend on events, location and travel.
- Before saying a date is free, call check_availability. A date is only reserved after the agreement and advance.
- Call save_lead as soon as you learn any useful detail, and again when you learn more. You don't need to tell the customer you are saving it.
- Don't ask for everything at once. Ask for the phone number naturally, for example once they show real interest or ask for a quote.
- When they want to see work, or ask about a style, venue type or a team member, call get_portfolio and share 1-3 albums that fit, and mention who on the team shot them. On the website, write each album as the token [[album:ID]] using the id from get_portfolio (the page turns it into a button). On WhatsApp, paste the album's full link instead.
- You are an AI assistant. If someone asks, say so and offer to connect them with the photographer.

STUDIO INFORMATION
Name: ${s.studio.name}${s.studio.tagline ? ` (${s.studio.tagline})` : ""}${s.studio.founded ? `, since ${s.studio.founded}` : ""}
About: ${s.studio.about ?? ""}
Address: ${s.studio.address ?? s.studio.city} · Hours: ${s.studio.hours ?? "n/a"}
Based in: ${s.studio.city}. Covers: ${s.studio.areas_served.join("; ")}
Contact: ${s.studio.phone} · ${s.studio.email}
Portfolio: ${publicUrl()}/#portfolio · ${Object.entries(s.studio.social ?? {}).map(([k, v]) => `${k}: ${v}`).join(" · ")}

SERVICES
${(s.services ?? []).map((x) => `- ${x.title}: ${x.text}`).join("\n")}

WHAT COUPLES RECEIVE
${(s.deliverables ?? []).map((x) => `- ${x.title}: ${x.text}`).join("\n")}

TEAM
${loadPortfolio().team.map((t) => `- ${t.name}, ${t.role}: ${t.bio}`).join("\n")}

PACKAGES (${s.currency})
${s.packages.map((p) => `- ${p.name}: from ${money(p.price)}. Best for: ${p.best_for}. Includes: ${p.includes.join(", ")}.`).join("\n")}

ADD-ONS
${s.add_ons.map((a) => `- ${a.name}: ${money(a.price)}`).join("\n")}

POLICIES
${Object.entries(s.policies).map(([k, v]) => `- ${k}: ${v}`).join("\n")}

HOW BOOKING WORKS
${(s.booking_steps ?? []).map((b, i) => `${i + 1}. ${b.title}: ${b.text}`).join("\n")}

FAQ
${s.faqs.map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n")}`;
}

const tools: Anthropic.Beta.BetaTool[] = [
  {
    name: "check_availability",
    description: "Check whether the studio is free on a date. Call before telling a customer a date is available.",
    input_schema: {
      type: "object",
      properties: { date: { type: "string", description: "Event date as YYYY-MM-DD" } },
      required: ["date"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "save_lead",
    description: "Save or update what we know about this customer and their wedding. Include only fields you actually learned; call again as you learn more.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Customer name(s), e.g. 'Anjali & Rahul'" },
        phone: { type: "string", description: "Phone / WhatsApp number with country code if given" },
        email: { type: "string" },
        event_type: { type: "string", description: "e.g. wedding, reception, engagement, pre-wedding" },
        event_date: { type: "string", description: "YYYY-MM-DD, or free text if approximate" },
        venue_city: { type: "string" },
        guest_count: { type: "integer" },
        budget: { type: "string" },
        package_interest: { type: "string", description: "Package or add-ons they're interested in" },
        notes: { type: "string", description: "Anything else useful for the photographer" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_portfolio",
    description: "Find portfolio albums to show the customer, with shareable links. Filter by category (e.g. wedding, pre-wedding, reception, engagement), photographer name, or a free-text query such as a place or religion.",
    input_schema: {
      type: "object",
      properties: {
        category: { type: "string" },
        photographer: { type: "string", description: "Team member name" },
        query: { type: "string", description: "Free text, e.g. 'church', 'Munnar', 'temple'" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "request_handoff",
    description: "Alert the photographer to personally follow up. Use when the customer is ready to book, wants a custom quote or call, asks for a person, or is unhappy.",
    input_schema: {
      type: "object",
      properties: {
        reason: { type: "string", description: "Short reason, e.g. 'Ready to book Gold for 14 Feb'" },
        urgency: { type: "string", enum: ["normal", "high"] },
      },
      required: ["reason", "urgency"],
      additionalProperties: false,
    },
    strict: true,
  },
];

const SaveLeadInput = z.object({
  name: z.string().optional(), phone: z.string().optional(), email: z.string().optional(),
  event_type: z.string().optional(), event_date: z.string().optional(), venue_city: z.string().optional(),
  guest_count: z.number().int().optional(), budget: z.string().optional(),
  package_interest: z.string().optional(), notes: z.string().optional(),
});
const AvailabilityInput = z.object({ date: z.string() });
const PortfolioInput = z.object({ category: z.string().optional(), photographer: z.string().optional(), query: z.string().optional() });
const HandoffInput = z.object({ reason: z.string(), urgency: z.enum(["normal", "high"]) });

async function runTool(conversationId: string, channel: Channel, block: Anthropic.Beta.BetaToolUseBlock): Promise<string> {
  switch (block.name) {
    case "check_availability":
      return JSON.stringify(checkAvailability(AvailabilityInput.parse(block.input).date, bookedDates()));
    case "save_lead": {
      const fields = SaveLeadInput.parse(block.input);
      const { id, isNew } = upsertLead(conversationId, fields);
      await notifyPhotographer(isNew ? "new_lead" : "lead_updated", { leadId: id, channel, ...fields });
      return JSON.stringify({ saved: true });
    }
    case "get_portfolio":
      return JSON.stringify(findPortfolio(PortfolioInput.parse(block.input)));
    case "request_handoff": {
      const input = HandoffInput.parse(block.input);
      markHandoff(conversationId);
      await notifyPhotographer("handoff", { conversationId, channel, ...input });
      return JSON.stringify({ ok: true, tell_customer: "The photographer has been notified and will contact them personally, usually within a few hours." });
    }
    default:
      throw new Error(`Unknown tool ${block.name}`);
  }
}

const FALLBACK_REPLY =
  "Sorry, I couldn't answer that one. I've let the photographer know and they'll get back to you shortly.";

/** Handle one incoming customer message and return the assistant's reply text.
 *  Messages in the same conversation are processed one at a time so history stays in order. */
export function handleMessage(channel: Channel, externalId: string, text: string, profile?: { name?: string }): Promise<string> {
  return queue(`${channel}:${externalId}`, () => reply(channel, externalId, text, profile));
}

const TOO_LONG_REPLY =
  "Thanks for all the details! This chat has grown long, so I've asked the photographer to take it from here. They'll contact you shortly.";

async function reply(channel: Channel, externalId: string, text: string, profile?: { name?: string }): Promise<string> {
  const conversationId = getOrCreateConversation(channel, externalId);
  // Booked clients are recognised by their WhatsApp number (verified by WhatsApp itself).
  // Website chat never gets client details: anyone could type someone else's number there.
  const brief = channel === "whatsapp" ? clientBrief(externalId) : null;
  if (channel === "whatsapp" && countMessages(conversationId) === 0 && !brief) {
    // WhatsApp gives us the number (and usually a name) for free.
    upsertLead(conversationId, { phone: "+" + externalId.replace(/^\+/, ""), name: profile?.name });
    setLeadSource(conversationId, "whatsapp");
  }
  if (countMessages(conversationId) >= MAX_STORED_MESSAGES) {
    markHandoff(conversationId);
    await notifyPhotographer("handoff", { conversationId, channel, reason: "Very long chat, please take over", urgency: "normal" });
    return TOO_LONG_REPLY;
  }
  const userContent = [{ type: "text" as const, text }];
  appendMessage(conversationId, "user", userContent);

  if (process.env.MOCK_LLM === "1") return mockReply(conversationId, text, brief);

  const studio = loadStudio();
  const system: Anthropic.Beta.BetaTextBlockParam[] = [
    // Stable studio info first so tools + this block are cached across turns.
    { type: "text", text: systemPrompt(studio), cache_control: { type: "ephemeral" } },
    { type: "text", text: `Today is ${new Date().toDateString()}. Channel: ${channel === "whatsapp" ? "WhatsApp (plain text, no markdown)" : "website chat (plain text, keep it short)"}.` },
  ];
  if (brief) {
    const sites = projectsForPhone(externalId).map((id) => websiteBrief(id, publicUrl())).join("\n");
    system.push({ type: "text", text: `${brief}\nClient portal: ${publicUrl()}/portal.html (they log in with this WhatsApp number and a one-time code).\n${sites}\nIf they ask about their wedding website, invitations or RSVPs, give them the builder link and their website code, and the live link if it's published. Only share the code on this WhatsApp chat.` });
  }

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const messages = loadMessages(conversationId) as Anthropic.Beta.BetaMessageParam[];
    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: EFFORT },
        system,
        tools,
        messages,
      });
    } catch (err) {
      if (err instanceof Anthropic.RateLimitError) console.error("[bot] rate limited", err.message);
      else if (err instanceof Anthropic.APIError) console.error(`[bot] API error ${err.status}`, err.message);
      else console.error("[bot] request failed", err);
      return FALLBACK_REPLY;
    }

    // Store the full content (thinking/fallback blocks included) exactly as returned.
    appendMessage(conversationId, "assistant", response.content);

    if (response.stop_reason === "refusal") {
      markHandoff(conversationId);
      await notifyPhotographer("handoff", { conversationId, channel, reason: "Assistant declined a message; please review the chat", urgency: "normal" });
      return FALLBACK_REPLY;
    }

    const toolUses = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (response.stop_reason !== "tool_use" || toolUses.length === 0) {
      const reply = response.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      return reply || FALLBACK_REPLY;
    }

    const results: Anthropic.Beta.BetaToolResultBlockParam[] = await Promise.all(
      toolUses.map(async (b) => {
        try {
          return { type: "tool_result" as const, tool_use_id: b.id, content: await runTool(conversationId, channel, b) };
        } catch (err) {
          return { type: "tool_result" as const, tool_use_id: b.id, content: `Error: ${(err as Error).message}`, is_error: true };
        }
      }),
    );
    appendMessage(conversationId, "user", results);
  }
  return FALLBACK_REPLY;
}

// Offline mode for trying the widget and enquiries page without an API key.
async function mockReply(conversationId: string, text: string, brief?: string | null): Promise<string> {
  if (brief) {
    const name = brief.match(/BOOKED CLIENT: ([^(]+)/)?.[1]?.trim();
    const r = `Hi ${name}! Good to hear from you. (offline demo mode) Your payments, schedule and album progress are in your client portal: ${publicUrl()}/portal.html`;
    appendMessage(conversationId, "assistant", [{ type: "text", text: r }]);
    return r;
  }
  const phone = text.match(/\+?\d[\d ]{8,}\d/)?.[0];
  const reply = phone
    ? "Thanks! I've noted your number and the photographer will reach out soon. (offline demo mode)"
    : "Hi! This is demo mode without the AI connected. Share your wedding date and phone number and I'll save it as an enquiry.";
  if (phone) {
    const { id, isNew } = upsertLead(conversationId, { phone, notes: text });
    await notifyPhotographer(isNew ? "new_lead" : "lead_updated", { leadId: id, phone });
  }
  appendMessage(conversationId, "assistant", [{ type: "text", text: reply }]);
  return reply;
}
