// Knowledge base: the studio's packages, prices, policies and booked dates.
// Edit data/studio.json to change what the bot knows (re-read on every request).
import { readFileSync } from "node:fs";

export type Studio = {
  studio: {
    name: string; city: string; areas_served: string[]; phone: string; email: string; languages: string[];
    social?: Record<string, string>; map_url?: string;
    tagline?: string; whatsapp?: string; address?: string; hours?: string; founded?: number; about?: string;
    highlights?: { title: string; text: string }[];
  };
  booking_steps?: { title: string; text: string }[];
  services?: { id: string; title: string; text: string; portfolio?: string; go?: string }[];
  deliverables?: { title: string; text: string }[];
  films?: { title: string; length?: string; album?: string; youtube?: string }[];
  testimonials?: { couple: string; text: string; event?: string }[];
  currency: string;
  packages: { id: string; name: string; price: number; best_for: string; includes: string[] }[];
  add_ons: { name: string; price: number }[];
  policies: Record<string, string>;
  faqs: { q: string; a: string }[];
  booked_dates: string[];
};

export function loadStudio(): Studio {
  return JSON.parse(readFileSync(process.env.STUDIO_FILE ?? "./data/studio.json", "utf8"));
}

export function checkAvailability(date: string, extraBooked: string[] = []) {
  const s = loadStudio();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { date, error: "Use YYYY-MM-DD format." };
  const today = new Date().toISOString().slice(0, 10);
  if (date < today) return { date, available: false, reason: "That date is in the past." };
  const booked = s.booked_dates.includes(date) || extraBooked.includes(date);
  return {
    date,
    available: !booked,
    note: booked
      ? "Already booked. Offer to check a nearby date or pass the enquiry to the photographer, who sometimes sends a second team."
      : "Looks free right now. It is only reserved after the agreement and advance.",
  };
}

// ---- Portfolio: team profiles + albums (data/portfolio.json) ----
export type Portfolio = {
  team: { id: string; name: string; role: string; bio: string; specialties?: string[]; instagram?: string; photo: string; phone?: string }[];
  albums: { id: string; title: string; category: string; location: string; date: string; team: string[]; description?: string; story?: string; featured?: boolean; cover?: string; images: { src: string; caption?: string }[] }[];
};

export function loadPortfolio(): Portfolio {
  return JSON.parse(readFileSync(process.env.PORTFOLIO_FILE ?? "./data/portfolio.json", "utf8"));
}

export function publicUrl(): string {
  return (process.env.PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 3000}`).replace(/\/$/, "");
}

/** Albums matching an optional category / photographer / free-text query, with shareable links. */
export function findPortfolio(opts: { category?: string; photographer?: string; query?: string }) {
  const p = loadPortfolio();
  const base = `${publicUrl()}/#portfolio`;
  const lc = (s?: string) => (s ?? "").toLowerCase();
  const member = opts.photographer
    ? p.team.find((t) => t.id === lc(opts.photographer) || lc(t.name).includes(lc(opts.photographer)))
    : undefined;
  const q = lc(opts.query);
  const albums = p.albums
    .filter((a) => !opts.category || lc(a.category) === lc(opts.category))
    .filter((a) => !member || a.team.includes(member.id))
    .filter((a) => !q || [a.title, a.location, a.description, a.category].some((f) => lc(f).includes(q)))
    .slice(0, 4)
    .map((a) => ({
      title: a.title, category: a.category, location: a.location, date: a.date, description: a.description,
      captured_by: a.team.map((id) => p.team.find((t) => t.id === id)?.name).filter(Boolean),
      id: a.id,
      link: `${publicUrl()}/#album-${a.id}`,
    }));
  return {
    portfolio_page: base,
    photographer: member?.name,
    team: p.team.map((t) => ({ name: t.name, role: t.role, specialties: t.specialties })),
    albums,
    categories: [...new Set(p.albums.map((a) => a.category))],
  };
}

/** Everything the public website needs (no booked dates or internal notes). */
export function publicSite() {
  const { booked_dates: _hidden, _note: _n1, ...studio } = loadStudio() as Studio & { _note?: string };
  const { _note: _n2, ...portfolio } = loadPortfolio() as Portfolio & { _note?: string };
  const { crm: _crm, ...publicStudio } = studio as typeof studio & { crm?: unknown };
  // Team phone numbers are only shown to booked clients in their portal.
  portfolio.team = portfolio.team.map(({ phone: _p, ...t }) => t as Portfolio["team"][number]);
  return { studio: publicStudio, portfolio };
}
