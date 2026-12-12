# AI Photo Studio: wedding enquiry assistant (Chromolog)

An AI assistant that answers wedding photography enquiries on the studio's website,
captures leads, and alerts the photographer. WhatsApp and the studio dashboard / client
portal come next (see `PLAN.md`).

## Client demo
`docs/index.html` is a self-contained demo (studio website + chat, team portfolio, studio inbox) that GitHub Pages
serves automatically on every push to `main` (see `.github/workflows/pages.yml`). On Pages the chat uses
scripted replies; the full AI version runs from the Node server below.

## What's in the MVP
- **Website chat widget** (`public/widget.js`): one `<script>` tag adds a chat bubble to any site.
- **Claude-powered replies** (`src/bot.ts`): answers from the studio's packages, policies and FAQ, checks dates, collects details.
  - Tools: `check_availability`, `save_lead`, `request_handoff`.
- **Knowledge base** (`data/studio.json`): packages, add-ons, policies, FAQs, booked dates. **Currently sample data.**
- **Team portfolio** (`/portfolio.html`): team profiles, albums filtered by type or photographer, full-screen photo viewer. Every album has a shareable link (`/portfolio.html#album=<id>`), and the chatbot sends matching albums when customers ask to see work. **Currently sample placeholders.**
- **Enquiries page** (`/admin`): leads with wedding details, chat transcripts, status (new → contacted → quoted → booked/lost).
- **Photographer alerts** (`src/notify.ts`): console log + optional webhook (e.g. Zapier → WhatsApp/email).

## Run it locally
```bash
npm install
cp .env.example .env        # set ADMIN_PASSWORD
ant auth login              # or put ANTHROPIC_API_KEY in .env
npm run dev
```
- Demo website with the widget: http://localhost:3000/demo.html
- Portfolio: http://localhost:3000/portfolio.html
- Enquiries: http://localhost:3000/admin (any username + ADMIN_PASSWORD)

No API key yet? Set `MOCK_LLM=1` in `.env` to try the widget and enquiries page with canned replies.

## Add it to the studio's website
```html
<script src="https://YOUR-SERVER/widget.js" data-title="Studio Name" data-color="#8b5e3c" defer></script>
```
WordPress: paste it into a "Custom HTML" footer block or a header/footer plugin. Wix: Settings → Custom Code.

## Adding real photos
1. Put photos in `public/portfolio/<album-id>/` (web-sized JPGs, about 2000px on the long side).
2. In `data/portfolio.json`, edit the team and albums and list each photo under `images` as `{ "src": "/portfolio/<album-id>/01.jpg", "caption": "Ceremony" }`. Set `cover` to the best one.
3. Delete `public/portfolio/samples/` once nothing points to it.

## Model and cost
Default model is `claude-opus-5-5` at low effort (`CHAT_MODEL`, `CHAT_EFFORT` in `.env`). For lower cost,
switch to `claude-sonnet-5-5` or `claude-haiku-5-5`. Studio info is prompt-cached so repeat turns are cheaper.
Server-side refusal fallback is on (`fallbacks: "default"`).

## Layout
```
data/studio.json   knowledge base (edit me)
data/portfolio.json team + albums (edit me)
src/server.ts      HTTP server, widget API, admin API
src/bot.ts         Claude conversation + tools
src/db.ts          SQLite (node:sqlite) - conversations, messages, leads
src/kb.ts          studio data + availability
src/notify.ts      photographer alerts
public/            widget.js, demo.html, portfolio.html, admin.html
```
Requires Node 22.13+.
