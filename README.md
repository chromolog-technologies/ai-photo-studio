# AI Photo Studio: wedding studio website + AI enquiry assistant (Chromolog)

A complete website for a wedding photography studio with an AI assistant that answers enquiries on the
website and WhatsApp, captures leads, and alerts the photographer. Plan and roadmap: `PLAN.md`.

**Client demo:** https://chromolog-technologies.github.io/ai-photo-studio/ (scripted replies, browser-only inbox)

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
- **Enquiries page** (`/admin`): search, status/channel filters, "needs me" view, private studio notes,
  mark handoffs handled, WhatsApp/call buttons, CSV export.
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
- Enquiries: http://localhost:3000/admin (any username + ADMIN_PASSWORD)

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
`npm run build:demo` turns `public/index.html` + the data files into `docs/index.html` (data inlined, scripted
replies, an in-browser inbox). Pushing `docs/` to `main` redeploys GitHub Pages automatically.

## WhatsApp setup
1. Meta developer app → add WhatsApp → note the phone number ID and a permanent access token.
2. Set `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` in `.env`.
3. Webhook URL `https://YOUR-SERVER/webhooks/whatsapp`, verify token as above, subscribe to `messages`.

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
src/server.ts        routes: website API, chat, contact form, WhatsApp webhook, admin
src/bot.ts           Claude conversation + tools
src/whatsapp.ts      WhatsApp Cloud API
src/db.ts            SQLite (node:sqlite)
src/kb.ts            studio data, availability, portfolio search
src/limits.ts        rate limits, per-conversation queue
src/notify.ts        photographer alerts (webhook)
public/              index.html (site), admin.html, widget.js, portfolio/
scripts/build-demo.mjs  builds docs/index.html
```
Requires Node 22.13+.
