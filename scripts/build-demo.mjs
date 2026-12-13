// Builds the static client demo in docs/ from the real pages in public/:
//   docs/index.html   website + chatbot (data inlined, scripted/Claude replies)
//   docs/crm.html     studio CRM       } both answer their /api calls in the browser
//   docs/portal.html  client portal    } via js/demo-api.js, with sample bookings
//   docs/website.html wedding website builder (codes 112233 / 445566)
//   docs/wedding.html a couple's public wedding site (?w=anjali-rahul)
// Run: npm run build:demo
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";

const studio = JSON.parse(readFileSync("data/studio.json", "utf8"));
const portfolio = JSON.parse(readFileSync("data/portfolio.json", "utf8"));
delete studio._note; delete portfolio._note;
// The demo draws its own placeholder photos; real photo files aren't bundled.
for (const a of portfolio.albums) { a.images = []; delete a.cover; }
for (const t of portfolio.team) delete t.photo;

mkdirSync("docs/js", { recursive: true });

// Website: no CRM settings or team phone numbers.
const { crm: _c, ...publicStudio } = studio; // booked dates stay: the scripted demo checks availability in the browser
const publicPortfolio = { ...portfolio, team: portfolio.team.map(({ phone: _p, ...t }) => t) };
const json = JSON.stringify({ studio: publicStudio, portfolio: publicPortfolio }).replace(/</g, "\\u003c");
const page = readFileSync("public/index.html", "utf8");
const marker = '<script id="data" type="application/json">null</script>';
if (!page.includes(marker)) throw new Error("data marker not found in public/index.html");
writeFileSync("docs/index.html", page.replace(marker, `<script id="data" type="application/json">${json}</script>`));

// CRM + portal: same pages, plus the in-browser API.
writeFileSync("docs/js/demo-data.js", `window.DEMO_SITE = ${JSON.stringify({ studio, portfolio }).replace(/</g, "\\u003c")};\n`);
copyFileSync("public/js/demo-api.js", "docs/js/demo-api.js");
for (const name of ["crm.html", "portal.html", "website.html", "wedding.html"]) {
  const html = readFileSync(`public/${name}`, "utf8");
  if (!html.includes("</head>")) throw new Error(`no </head> in ${name}`);
  writeFileSync(`docs/${name}`, html.replace("</head>", '<script src="js/demo-data.js"></script>\n<script src="js/demo-api.js"></script>\n</head>'));
}
console.log("Wrote docs/index.html, crm.html, portal.html, website.html, wedding.html, js/");
