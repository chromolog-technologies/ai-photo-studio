# AI Enquiry Assistant for a Wedding Photography Studio (by Chromolog)

## Goal
Reply instantly to customer enquiries on the studio's **website** and **WhatsApp**, answer common
questions (packages, pricing, availability, deliverables), collect lead details, and hand hot
leads to the photographer.

## Architecture

```
 Website visitor ──► Chat widget (JS snippet) ──┐
                                                 ├──► Backend API ──► Claude (LLM)
 WhatsApp user ──► WhatsApp Cloud API webhook ──┘        │             with tools:
                                                          │              - get_packages
                                                          │              - check_availability
                                                          │              - save_lead
                                                          │              - handoff_to_photographer
                                                          ▼
                                     Database (leads, conversations, bookings/blocked dates)
                                                          │
                                     Photographer notified (WhatsApp / email) + simple admin page
```

### Components
1. **Chat widget**: small embeddable `<script>` that adds a chat bubble to any site (WordPress, Wix, custom).
2. **WhatsApp**: Meta WhatsApp Business Cloud API (official). Needs a Meta Business account, a phone
   number not already used on the WhatsApp app, and a verified business.
3. **Backend**: one API service handling both channels with shared conversation logic.
4. **LLM**: Claude (Sonnet 5.5 for replies: good quality, fast, affordable; Haiku 5.5 as a cheaper option).
   Uses tool calls for packages, availability, and lead capture so it never invents prices.
5. **Knowledge base**: packages, pricing, add-ons, FAQs, policies kept in an editable file/DB table.
6. **Availability**: Google Calendar of the photographer, or a simple "booked dates" list.
7. **Lead capture + handoff**: name, phone, event date, venue/city, event type, budget. Photographer gets
   an instant WhatsApp/email alert; bot hands over when customer asks for a human or is ready to book.
8. **Admin page**: view leads and chats, edit packages/FAQ, mark dates booked.

## Suggested stack (default)
- Node.js + TypeScript (Fastify or Next.js API routes)
- PostgreSQL (Supabase or Neon free tier)
- Anthropic Claude API
- Hosting: Vercel / Railway / Render (cheap, easy)

## Phases
1. MVP: website widget + Claude + knowledge base + lead capture + email/WhatsApp alert.
2. WhatsApp Cloud API channel.
3. Calendar availability + admin page.
4. Extras: Malayalam/Hindi replies, portfolio links, follow-up reminders, multi-client (sell to other studios via Chromolog).

## Info needed from the studio
- Business name, website URL, city/areas served
- Packages and prices (incl. add-ons: drone, pre-wedding, albums, videos)
- Booking process (advance amount, contract), delivery timelines
- Languages customers use
- WhatsApp number to use for the bot
- Where leads should go (photographer's WhatsApp, email, Google Sheet)
- Website platform (WordPress, Wix, custom...)

---

## Added: Studio dashboard + client portal (from the reference video)

Concept (seen in stills of the reference video, a studio tool with a client portal): the chatbot is
the front door, and every enquiry becomes a project the studio and the couple both follow in one place.

### Studio side (photographer's dashboard)
- **Enquiries**: every chatbot lead (website + WhatsApp) lands here with chat history; one click converts it to a project
- **Projects**: list with type (wedding, pre-wedding), first event date, status, completeness, contract status
- **Project detail**: event schedule (multiple events: reception, wedding...), payment schedule
  (advance / balance / on-delivery %), quote, contract, deliverables, team assignment
- **Calendar/dates, team, finances, client requests**
- **AI assistant inside the dashboard**: "who still owes balance?", "draft a quote for Arjun & Neha"

### Client side (couple's portal)
- Login with phone OTP (no password), branded with the studio's name
- Dashboard: total amount, amount paid / due, days to the wedding
- Quote & payments, contract to read and sign online
- Event schedule (couple fills in times/venues, studio confirms)
- Moodboard: Pinterest board link + reference image uploads
- Team: who's covering their wedding, with WhatsApp buttons
- Deliverables tracker: traditional photos, candid, highlight video, documentary video, album (with status and download links)
- Documents, and a link to the WhatsApp group

### How the chatbot ties in
1. Chatbot answers, collects details, creates an Enquiry
2. Photographer sends quote from the dashboard; couple accepts in the portal
3. Bot keeps working after booking: answers "when will my album be ready?", sends payment reminders and event-day reminders on WhatsApp using portal data

### Revised phases
1. Chatbot MVP (website) + Enquiries list. Data model built for projects from day one
2. WhatsApp channel
3. Projects, payments schedule, event schedule (studio dashboard)
4. Client portal (OTP login, contract e-sign, moodboard, deliverables)
5. Multi-studio SaaS under Chromolog (each studio gets its own branding and bot)

---

## Added: Wedding website builder for couples (from the second reference video)

Concept (seen in stills of a reel for a planner's "make your wedding website yourself" tool): the planner gives the
couple a 6-digit code, and the couple builds their own wedding website in 7 steps: names/date/venue, pick a design,
choose an opening animation, add music, story/schedule/gifts, then turn on RSVP (password, attendance, guest count,
blessing, dietary preference, custom questions, WhatsApp). It closes with "Know someone just engaged? Send it".

How it fits here (our own designs and names, not copied):
- Every booking in the CRM gets a website code; the studio sends it on WhatsApp in one tap, and it's in the portal.
- Builder at `/website.html` with a live phone preview; public site at `/w/<slug>`.
- RSVPs flow back to the CRM (totals, food counts, CSV) and the couple's portal.
- Growth loop: each wedding site credits the studio and lets guests share it or ask about their own wedding.
- The chatbot sells it ("a wedding website comes with every booking") and serves booked couples their code/link.

Later ideas: photo gallery on the site after delivery (link the online gallery), WhatsApp reminders to guests who
haven't replied, Malayalam text option, custom domain for premium packages.
