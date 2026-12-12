// Builds the static client demo (docs/index.html) from the real website (public/index.html).
// The demo has the studio data inlined, scripted/Claude replies, and a browser-only inbox.
// Run: npm run build:demo
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const studio = JSON.parse(readFileSync("data/studio.json", "utf8"));
const portfolio = JSON.parse(readFileSync("data/portfolio.json", "utf8"));
delete studio._note; delete portfolio._note;
// The demo draws its own placeholder photos; real photo files aren't bundled.
for (const a of portfolio.albums) { a.images = []; delete a.cover; }
for (const t of portfolio.team) delete t.photo;

const json = JSON.stringify({ studio, portfolio }).replace(/</g, "\\u003c");
const page = readFileSync("public/index.html", "utf8");
const marker = '<script id="data" type="application/json">null</script>';
if (!page.includes(marker)) throw new Error("data marker not found in public/index.html");
mkdirSync("docs", { recursive: true });
writeFileSync("docs/index.html", page.replace(marker, `<script id="data" type="application/json">${json}</script>`));
console.log("Wrote docs/index.html");
