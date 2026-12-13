# AI Photo Studio: wedding studio website + AI enquiry assistant (Chromolog)

A complete website for a wedding photography studio with an AI assistant that answers enquiries on the
website and WhatsApp, captures leads, and alerts the photographer. Plan and roadmap: `PLAN.md`.

**Client demo:** https://chromolog-technologies.github.io/ai-photo-studio/ (website + chatbot, studio CRM at `crm.html`, client portal at `portal.html`, wedding website builder at `website.html` with code 112233, a sample couple's site at `wedding.html?w=anjali-rahul`; sample data stays in your browser)

## Features
- **Studio website** (`public/index.html`): featured-wedding slideshow, about, services, recent weddings, wedding
  films (YouTube, plays in a lightbox), "moments" photo mosaic, packages with what's included and add-ons, a price
  estimator that pre-fills the quote form, how booking works, testimonials (shown once you add real ones), FAQ,
  detailed quote form (events, guests, budget), WhatsApp button, social links, map link, back-to-top, and
  schema.org business details for Google. Mobile-friendly, light/dark.
- **Album stories**: each album opens with the story of the day, its film, and a "plan a wedding like this" button.
- **Team portfolio** (`/#portfolio`): team profiles, albums filtered by type or photographer, full-screen viewer.
  Every album has a link (`/#album-<id>`).
- **AI assistant** (`src/bot.ts`, Claude): answers from the studio's data, checks dates, shares albums,
  saves leads and hands over to the photographer. Same brain on the website chat, the embeddable widget and WhatsApp.
- **WhatsApp Business** (`src/whatsapp.ts`): Cloud API webhook with signature check; replies as the assistant;
  the customer's number and profile name are saved automatically.
- **Studio CRM** (`/crm`, `src/crm.ts`): dashboard (open enquiries, chats waiting, booked value, collected,
  outstanding, overdue and upcoming payments, next 30 days of shoots, what's missing, client requests, editing
  queue); enquiries with search, filters, notes, chat history and one-click **convert to booking**; bookings with
  event schedule and team assignment, payment schedule (mark paid, WhatsApp reminder), deliverables tracker,
  agreement, moodboard, client requests, WhatsApp group and Pinterest links, and a portal invite; month calendar.
  A new booking gets the payment plan, deliverables and agreement from `crm` in `data/studio.json`.
- **Client portal** (`/portal.html`): couples log in with their WhatsApp number and a one-time code, then see a
  countdown, payments due, sign the agreement online, confirm or update event details, add to the moodboard,
  message their team on WhatsApp, follow album and film progress, join the WhatsApp group and send requests.
- **Wedding website builder** (`/website.html`, `src/website.ts`): every booking gets a 6-digit website code. The couple
  builds their own wedding site in 7 steps: names, date and venue (and their web address); colours and lettering; an
  opening (temple doors, curtain, invitation card, flower shower or none); music (studio tracks or their own MP3);
  story, hashtag and schedule (pre-filled from the booking); dress code, gifts (UPI, gift list) and FAQ; and RSVP
  (password protection, attendance, guest count, blessings, food preference off/optional/required, up to 5 own
  questions, reply-by date, WhatsApp). Live phone preview while they edit. Guests open `/w/<slug>`, RSVP (one reply
  per phone number, editable), and blessings show on the site. The footer credits the studio with "Know someone just
  engaged? Send them this", so every wedding site is also an ad. The studio sees code, status, RSVP totals, food counts,
  every reply and a CSV export on the booking page; the couple sees it in their portal; the chatbot gives booked
  couples their code and link on WhatsApp and tells new enquiries a website comes with every booking. Music tracks
  live in `data/studio.json` → `website.music` (put licensed MP3s in `public/music/`; a track without a file plays a
  soft built-in tune).
- **Booked clients on WhatsApp**: the assistant recognises a booked couple's number and answers about their
  payments, events and album from the CRM (website chat never shows booking details). Payments due within 3 days
  trigger an alert to the studio and, with WhatsApp connected, a reminder to the couple.
- **Embeddable widget** (`public/widget.js`): add the chat to any other site with one script tag.
- **Protection**: per-IP and per-chat rate limits, contact-form honeypot, admin login lockout, ordered
  processing per conversation, very long chats handed to a person, CSV formula-injection guard.

## Run it locally
```bash
npm install
cp .env.example .env        # set ADMIN_PASSWORD (and PUBLIC_URL when deployed)
ant auth login              # or put ANTHROPIC_API_KEY in .env
npm run dev
```
- Website: http://localhost:3000/
- Studio CRM: http://localhost:3000/crm (any username + ADMIN_PASSWORD)
- Client portal: http://localhost:3000/portal.html (set `OTP_DEBUG=1` locally to see the login code on screen)
- Wedding website builder: http://localhost:3000/website.html (code is on each booking in the CRM)

No API key yet? Set `MOCK_LLM=1` to try everything with canned replies.

## Make it the real studio
- `data/studio.json`: name, contact, about, packages, add-ons, policies, booking steps, FAQs, booked dates,
  and `testimonials` (leave empty until you have real reviews).
- `data/studio.json` → `services`, `deliverables`, `social`, `map_url`, and `films` (put each film's YouTube video
  id in `youtube`; until then the card shows as a sample).
- `data/portfolio.json` + `public/portfolio/<album-id>/` (set `featured: true` for hero slides, `story` for the album intro): team and albums. List photos under `images` as
  `{ "src": "/portfolio/<album-id>/01.jpg", "caption": "Ceremony" }` (web-sized JPGs, ~2000px). Delete
  `public/portfolio/samples/` when nothing points to it.

## Client demo (GitHub Pages)
`npm run build:demo` turns `public/` + the data files into `docs/`: `index.html` (data inlined, scripted
replies), `crm.html` and `portal.html` (their API runs in the browser via `js/demo-api.js`, with sample bookings). Pushing `docs/` to `main` redeploys GitHub Pages automatically.

## WhatsApp setup
1. Meta developer app → add WhatsApp → note the phone number ID and a permanent access token.
2. Set `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` in `.env`.
3. Webhook URL `https://YOUR-SERVER/webhooks/whatsapp`, verify token as above, subscribe to `messages`.
4. Portal codes and payment reminders are sent as WhatsApp messages. WhatsApp only allows free-form messages
   within 24 hours of the customer's last message; for the rest, create approved message templates in Meta
   Business Manager (an "authentication" template for codes, a "utility" one for reminders) and switch
   `sendText` to template sends.

## Embed the widget elsewhere
```html
<script src="https://YOUR-SERVER/widget.js" data-title="Studio Name" data-color="#4a1528" defer></script>
```

## Model and cost
Default `claude-opus-5-5` at low effort (`CHAT_MODEL`, `CHAT_EFFORT`). Cheaper: `claude-sonnet-5-5` or
`claude-haiku-5-5`. Studio info is prompt-cached. Server-side refusal fallback is on.

## Layout
```
data/                studio.json, portfolio.json (edit these)
src/server.ts        routes: website API, chat, contact form, WhatsApp webhook, enquiries
src/crm.ts           bookings, payments, events, team, deliverables, agreement, portal login
src/crm-routes.ts    CRM + client portal API, payment reminders
src/bot.ts           Claude conversation + tools
src/whatsapp.ts      WhatsApp Cloud API
src/db.ts            SQLite (node:sqlite)
src/kb.ts            studio data, availability, portfolio search
src/limits.ts        rate limits, per-conversation queue
src/notify.ts        photographer alerts (webhook)
public/              index.html (site), crm.html, portal.html, widget.js, js/demo-api.js, portfolio/
scripts/build-demo.mjs  builds the demo in docs/
```
Requires Node 22.13+.
