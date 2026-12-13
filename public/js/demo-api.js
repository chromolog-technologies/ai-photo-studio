// Demo only: answers the CRM and client portal's /api/* calls inside the browser,
// so the static demo works without a server. Data lives in localStorage.
// Needs window.DEMO_SITE (studio + portfolio), written by scripts/build-demo.mjs.
(() => {
  const SITE = window.DEMO_SITE;
  const KEY = "gfw_crm_v1", SESSION = "gfw_portal_session";
  const ls = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : "x" + Math.random().toString(36).slice(2) + Date.now().toString(36));
  const today = () => new Date().toISOString().slice(0, 10);
  const addDays = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const now = () => new Date().toISOString().replace("T", " ").slice(0, 19);
  const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().replace("T", " ").slice(0, 19);
  const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");
  const phoneKey = (p) => String(p || "").replace(/\D/g, "").slice(-10);
  const money = (n) => "₹" + Number(n).toLocaleString("en-IN");
  const studioJson = SITE.studio, studio = studioJson.studio, team = SITE.portfolio.team, crmCfg = studioJson.crm || {};

  // Sample enquiries (same as the website demo's inbox).
  const SEED = [
    { id: "s1", name: "Anjali & Rahul", phone: "+91 98470 11223", event_type: "Wedding + reception", event_date: "2027-01-31", venue_city: "Thrissur", guest_count: 600, budget: "₹1.5L", package_interest: "Gold + drone", status: "quoted", handoff: false, channel: "WhatsApp", ago: 26,
      chat: [["me", "Hi, do you have Gold package for 31 Jan in Thrissur?"], ["bot", "Hi! Congratulations. 31 January 2027 is open right now. Gold starts from ₹1,45,000 and covers wedding + reception with a highlight film. Would you like drone coverage too?"], ["me", "Yes drone also. My number 98470 11223"], ["bot", "Lovely. I've passed this to our lead photographer, who'll send a full quote on WhatsApp today."]] },
    { id: "s2", name: "Maria & Joel", phone: "+91 90370 44556", event_type: "Church wedding", event_date: "2027-02-14", venue_city: "Kochi", guest_count: 350, budget: "Around ₹2L", package_interest: "Platinum, pre-wedding shoot", status: "new", handoff: true, handoff_reason: "Ready to book Platinum, wants a call", channel: "Website", ago: 0.1,
      chat: [["me", "We want Platinum for Valentine's day wedding. Can we book?"], ["bot", "14 February 2027 is free at the moment. Platinum starts from ₹2,40,000 and includes a pre-wedding shoot and drone. The date is held once the agreement and 30% advance are done."], ["me", "Great, please ask the photographer to call. 9037044556"], ["bot", "Done. Sara, who shoots most of our church weddings, will call you today."]] },
    { id: "s3", name: "Fathima", phone: "", event_type: "Nikah", event_date: "2027-03", venue_city: "Kozhikode", package_interest: "Silver", status: "new", handoff: false, channel: "Website", ago: 2,
      chat: [["me", "Price for nikah photography?"], ["bot", "Our Silver package starts from ₹75,000 for one event with candid and traditional coverage, 400+ edited photos and an album. When is the nikah?"], ["me", "March, not fixed yet"]] },
  ];
  const CH = { WhatsApp: "whatsapp", Website: "web", "Contact form": "form" };

  // ------------------------------------------------------------ sample bookings
  function seedState() {
    const t = today();
    const P = (o) => ({ id: uid(), status: "active", contract_text: contractFor(o.client_name, o.package, o.total_amount), contract_signed_at: null, contract_signed_name: null,
      whatsapp_group_url: "", pinterest_url: "", studio_notes: "", client_email: null, lead_id: null, created_at: daysAgo(30), updated_at: daysAgo(1), events: [], payments: [], deliverables: [], moodboard: [], requests: [], ...o });
    const ev = (name, date, start_time, end_time, venue, tm = [], extra = {}) => ({ id: uid(), name, date, start_time, end_time, venue, notes: "", client_confirmed: false, updated_by: "studio", team: tm, ...extra });
    const pay = (label, amount, due_date, paid_at = null) => ({ id: uid(), label, amount, due_date, paid_at, method: paid_at ? "UPI" : null, reminder_sent_at: null });
    const del = (name, status, eta, link = null) => ({ id: uid(), name, status, eta, link });
    const projects = [
      P({ lead_id: "s1", title: "Anjali & Rahul", client_name: "Anjali & Rahul", client_phone: "+91 98470 11223", package: "Gold", total_amount: 160000,
        contract_signed_at: "2026-11-20 10:42:00", contract_signed_name: "Anjali Menon", whatsapp_group_url: "https://chat.whatsapp.com/", pinterest_url: "https://www.pinterest.com/",
        studio_notes: "Added drone for the wedding (₹15,000). Mother of the bride wants family group photos before the muhurtham.",
        events: [ev("Wedding", "2027-01-31", "06:30", "10:00", "Guruvayur Temple & Sreevalsam Auditorium", ["arjun", "neha", "faiz"], { client_confirmed: true }), ev("Reception", "2027-01-31", "18:00", "22:00", "Lulu Convention Centre, Thrissur", ["sara", "faiz"])],
        payments: [pay("Advance to confirm the date (30%)", 48000, "2026-11-20", "2026-11-20"), pay("Before the first event (50%)", 80000, "2027-01-24"), pay("On delivery (20%)", 32000, "2027-04-01")],
        deliverables: (crmCfg.deliverables?.gold || ["Online gallery"]).map((n) => del(n, "pending", addDays("2027-01-31", /sneak/i.test(n) ? 3 : /gallery/i.test(n) ? 28 : 70))),
        moodboard: [{ id: uid(), kind: "link", url: "https://www.pinterest.com/search/pins/?q=kerala%20temple%20wedding%20candid", note: "Love these candid temple shots", added_by: "client", created_at: daysAgo(6) },
          { id: uid(), kind: "note", url: null, note: "Please capture my grandmother tying the thali thread. She's been waiting for this!", added_by: "client", created_at: daysAgo(4) },
          { id: uid(), kind: "note", url: null, note: "Sunset portraits at the reception venue garden around 5:45 PM, 20 minutes.", added_by: "studio", created_at: daysAgo(3) }],
        requests: [{ id: uid(), text: "Can we add drone coverage for the reception too? What would it cost?", status: "open", created_at: daysAgo(1) }] }),
      P({ title: "Nikhil & Divya", client_name: "Nikhil & Divya", client_phone: "+91 99610 22334", package: "Platinum", total_amount: 240000,
        contract_signed_at: daysAgo(60), contract_signed_name: "Divya Nair", whatsapp_group_url: "https://chat.whatsapp.com/",
        events: [ev("Engagement", addDays(t, 9), "17:00", "21:00", "Crowne Plaza, Kochi", ["sara", "faiz"], { client_confirmed: true }), ev("Wedding", addDays(t, 16), "10:30", "13:30", "Bolgatty Palace, Kochi", ["arjun", "neha", "faiz"]), ev("Reception", addDays(t, 16), "18:30", "22:30", "Bolgatty Palace lawns", [])],
        payments: [pay("Advance to confirm the date (30%)", 72000, addDays(t, -60), addDays(t, -60)), pay("Before the first event (50%)", 120000, addDays(t, 2)), pay("On delivery (20%)", 48000, addDays(t, 76))],
        deliverables: (crmCfg.deliverables?.platinum || ["Online gallery"]).map((n, i) => i === 0 ? del(n, "delivered", addDays(t, -10), "index.html#album-diya-karthik-prewed") : del(n, "pending", addDays(t, 16 + (/sneak/i.test(n) ? 3 : /gallery/i.test(n) ? 28 : /teaser/i.test(n) ? 14 : 70)))),
        moodboard: [{ id: uid(), kind: "link", url: "https://www.pinterest.com/search/pins/?q=backwater%20wedding%20portraits", note: "Backwater portraits like these", added_by: "client", created_at: daysAgo(12) }] }),
      P({ title: "Ann & Thomas", client_name: "Ann & Thomas", client_phone: "+91 94470 55667", package: "Silver", total_amount: 85000,
        contract_signed_at: daysAgo(120), contract_signed_name: "Ann Mathew",
        events: [ev("Church wedding", addDays(t, -40), "11:00", "15:00", "St. Francis Church, Fort Kochi", ["sara", "neha"], { client_confirmed: true })],
        payments: [pay("Advance to confirm the date (30%)", 25500, addDays(t, -120), addDays(t, -119)), pay("Before the first event (50%)", 42500, addDays(t, -47), addDays(t, -45)), pay("On delivery (20%)", 17000, addDays(t, 20))],
        deliverables: [del("Sneak peek photos", "delivered", addDays(t, -37), "index.html#album-maria-joel"), del("Online gallery", "ready", addDays(t, -12), "index.html#album-maria-joel"), del("Premium album", "in_progress", addDays(t, 30))],
        requests: [{ id: uid(), text: "We've sent our album photo selection on WhatsApp.", status: "done", created_at: daysAgo(8) }] }),
      P({ title: "Shahana & Irfan", client_name: "Shahana & Irfan", client_phone: "+91 97450 88990", package: "Gold", total_amount: 145000,
        events: [ev("Nikah", addDays(t, 25), "11:00", "14:00", "", []), ev("Reception", addDays(t, 26), "", "", "Calicut Trade Centre", [])],
        payments: [pay("Advance to confirm the date (30%)", 43500, addDays(t, -6)), pay("Before the first event (50%)", 72500, addDays(t, 18)), pay("On delivery (20%)", 29000, addDays(t, 86))],
        deliverables: (crmCfg.deliverables?.gold || ["Online gallery"]).map((n) => del(n, "pending", addDays(t, 26 + (/sneak/i.test(n) ? 3 : /gallery/i.test(n) ? 28 : 70)))) }),
    ];
    const st = { projects, leadExtra: { s1: { status: "booked" } }, otp: {}, websites: {}, rsvps: [] };
    // Sample wedding website for Anjali & Rahul (live, with some RSVPs) and a draft for Nikhil & Divya.
    const ar = ensureSite(st, projects[0]);
    Object.assign(ar.data, { theme: "marigold", font: "script", opening: "doors", city: "Thrissur", hashtag: "#AnjaliWedsRahul",
      story: "We met at a college fest in Thrissur and argued about music all evening. Seven years, two cities and one very patient set of parents later, we're getting married at Guruvayur.",
      music: { track: "nadaswaram", custom_url: "", start: 0, plays: "opening_and_site" }, dress_code: "Traditional wear. Kasavu and pastels for the wedding, anything festive for the reception.",
      gifts: { message: "Your blessings are the best gift. If you'd still like to give something, a contribution to our first home would mean a lot.", upi: "anjalirahul@upi", registry_url: "" },
      faqs: [{ q: "Is there parking at the temple?", a: "Parking is limited. Please use the Sreevalsam Auditorium lot; a shuttle runs every 15 minutes from 5:30 AM." }, { q: "Where can out-of-town guests stay?", a: "We've blocked rooms at Hotel Elite, Guruvayur. Mention our names at the desk." }] });
    ar.data.schedule[0].time = "06:30"; ar.data.schedule[1].time = "18:00";
    Object.assign(ar.data.rsvp, { deadline: addDays(t, 30), questions: ["Will you need a room?"] });
    ar.published = true; ar.slug = "anjali-rahul"; ar.code = "112233";
    const R = (name, phone, attending, guests, dietary, blessing, ago) => st.rsvps.push({ id: uid(), project_id: projects[0].id, name, phone, attending, guests, dietary, blessing, answers: [], created_at: daysAgo(ago) });
    R("Meera Krishnan", "+91 98765 43210", "yes", 3, "Vegetarian", "So happy for you both! Can't wait to dance at the reception.", 3);
    R("Thomas Varghese", "+91 94470 11122", "yes", 2, "Non-vegetarian", "", 2);
    R("Lakshmi Aunty", "", "yes", 4, "Vegetarian", "Blessings to the lovely couple. May you always be this happy.", 1.5);
    R("Arun", "+91 90000 22211", "maybe", 1, "", "", 1);
    R("Sneha & Vivek", "+91 99999 12345", "no", 0, "", "Sorry we'll miss it. Sending all our love from Dubai!", 0.4);
    ensureSite(st, projects[1]).code = "445566";
    return st;
  }
  function contractFor(client, pkgName, total) {
    return String(crmCfg.contract_template || "Agreement between {studio} and {client} for the {package} package, total {total}.")
      .replaceAll("{studio}", studio.name).replaceAll("{client}", client).replaceAll("{package}", pkgName).replaceAll("{total}", money(total));
  }

  let S = ls.get(KEY, null);
  if (!S || !Array.isArray(S.projects) || !S.websites) { S = seedState(); ls.set(KEY, S); }
  const save = () => ls.set(KEY, S);
  const proj = (id) => S.projects.find((p) => p.id === id);
  const touch = (p) => { p.updated_at = now(); };

  // ------------------------------------------------------------ enquiries
  function leads() {
    const mine = ls.get("gfw_leads", []);
    const rows = [...mine.map((l) => ({ ...l, ago: (Date.now() - Number(String(l.id).slice(1)) || 0) / 86400000 })), ...SEED.map((s) => ({ ...s, status: ls.get("gfw_status_" + s.id, s.status) }))];
    return rows.map((l) => {
      const x = S.leadExtra[l.id] || {};
      const ts = isFinite(l.ago) && l.ago >= 0 ? daysAgo(l.ago) : now();
      return { id: l.id, conversation_id: l.id, name: l.name || "", phone: l.phone || "", email: l.email || "", event_type: l.event_type || "", event_date: l.event_date || "", venue_city: l.venue_city || "",
        guest_count: l.guest_count || null, budget: l.budget || "", package_interest: l.package_interest || "", notes: [l.notes, l.handoff_reason && "Handoff: " + l.handoff_reason].filter(Boolean).join("\n"),
        status: x.status || l.status || "new", channel: CH[l.channel] || "web", handoff_requested: l.handoff && !x.handoff_done ? 1 : 0, studio_notes: x.studio_notes || "",
        created_at: ts, updated_at: x.updated_at || ts, project_id: S.projects.find((p) => p.lead_id === l.id)?.id || null, _chat: l.chat || [] };
    });
  }
  function patchLead(id, b) {
    const x = (S.leadExtra[id] ||= {});
    for (const k of ["status", "studio_notes", "handoff_done"]) if (k in b) x[k] = b[k];
    x.updated_at = now();
    if ("status" in b) { // keep the website demo's inbox in step
      const mine = ls.get("gfw_leads", []); const l = mine.find((m) => m.id === id);
      if (l) { l.status = b.status; ls.set("gfw_leads", mine); } else ls.set("gfw_status_" + id, b.status);
    }
    save();
  }

  // ------------------------------------------------------------ bookings
  function createProject(input) {
    const pkg = studioJson.packages.find((p) => p.id === input.package_id) || studioJson.packages[1] || studioJson.packages[0];
    const total = Math.max(0, Math.round(input.total_amount ?? pkg.price));
    const events = (input.events?.length ? input.events : [{ name: "Wedding" }]).map((e) => ({ id: uid(), name: e.name, date: isDate(e.date) ? e.date : null, start_time: null, end_time: null, venue: e.venue || null, notes: null, client_confirmed: false, updated_by: "studio", team: [] }));
    const dates = events.map((e) => e.date).filter(Boolean).sort(), first = dates[0], last = dates[dates.length - 1];
    const plan = crmCfg.payment_plan || [{ label: "Full payment", percent: 100, due: "booking" }];
    let allocated = 0;
    const payments = plan.map((p, i) => {
      const amount = i === plan.length - 1 ? total - allocated : Math.round((total * p.percent) / 100); allocated += amount;
      let due = today(); if (p.due.startsWith("-")) due = first ? addDays(first, -Number(p.due.slice(1))) : null; else if (p.due.startsWith("+")) due = last ? addDays(last, Number(p.due.slice(1))) : null;
      return { id: uid(), label: `${p.label} (${p.percent}%)`, amount, due_date: due, paid_at: null, method: null, reminder_sent_at: null };
    });
    const deliverables = (crmCfg.deliverables?.[pkg.id] || ["Online gallery"]).map((name) => ({ id: uid(), name, status: "pending", eta: /pre-wedding/i.test(name) ? (first ? addDays(first, -14) : null) : last ? addDays(last, /sneak/i.test(name) ? 3 : /gallery/i.test(name) ? 28 : /teaser/i.test(name) ? 14 : 70) : null, link: null }));
    const p = { id: uid(), lead_id: input.lead_id || null, title: input.title || input.client_name, client_name: input.client_name, client_phone: input.client_phone || null, client_email: input.client_email || null,
      package: pkg.name, total_amount: total, status: "active", contract_text: contractFor(input.client_name, pkg.name, total), contract_signed_at: null, contract_signed_name: null,
      whatsapp_group_url: "", pinterest_url: "", studio_notes: "", created_at: now(), updated_at: now(), events, payments, deliverables, moodboard: [], requests: [] };
    S.projects.unshift(p); save(); return p.id;
  }
  const sortEv = (a, b) => (a.date ? 0 : 1) - (b.date ? 0 : 1) || String(a.date).localeCompare(String(b.date)) || String(a.start_time || "").localeCompare(String(b.start_time || ""));
  function full(p) {
    const events = [...p.events].sort(sortEv).map((e) => ({ ...e, team: e.team.filter((m) => team.some((t) => t.id === m)) }));
    const paid = p.payments.filter((x) => x.paid_at).reduce((t, x) => t + x.amount, 0);
    return { ...p, events, moodboard: [...p.moodboard].sort((a, b) => b.created_at.localeCompare(a.created_at)), requests: [...p.requests].sort((a, b) => b.created_at.localeCompare(a.created_at)), paid, due: p.total_amount - paid, next_due: p.payments.find((x) => !x.paid_at) || null };
  }
  function listProjects() {
    return [...S.projects].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map((raw) => {
      const p = full(raw);
      return { id: p.id, title: p.title, client_name: p.client_name, client_phone: p.client_phone, package: p.package, status: p.status, total_amount: p.total_amount, paid: p.paid, due: p.due, next_due: p.next_due,
        first_event: p.events.find((e) => e.date)?.date || null, contract_signed: !!p.contract_signed_at, deliverables_done: p.deliverables.filter((d) => d.status === "delivered").length, deliverables_total: p.deliverables.length,
        open_requests: p.requests.filter((q) => q.status === "open").length,
        missing: [!p.contract_signed_at && "contract", p.events.some((e) => !e.date || !e.venue) && "event details", p.events.some((e) => !e.team.length) && "team"].filter(Boolean) };
    });
  }
  function calendar(from, to) {
    return S.projects.filter((p) => p.status !== "cancelled").flatMap((p) => p.events.filter((e) => e.date && e.date >= from && e.date <= to).map((e) => ({ ...e, title: p.title, project_id: p.id, team: e.team.map((m) => team.find((t) => t.id === m)?.name).filter(Boolean) }))).sort(sortEv);
  }
  function dashboard() {
    const t = today(), in30 = addDays(t, 30), L = leads(), projects = listProjects().filter((p) => p.status !== "cancelled"), active = S.projects.filter((p) => p.status === "active");
    const pays = active.flatMap((p) => p.payments.filter((x) => !x.paid_at && x.due_date).map((x) => ({ ...x, project_id: p.id, title: p.title }))).sort((a, b) => a.due_date.localeCompare(b.due_date));
    return {
      enquiries_open: L.filter((l) => ["new", "contacted", "quoted"].includes(l.status)).length, enquiries_new_week: L.filter((l) => l.created_at >= daysAgo(7)).length, need_you: L.filter((l) => l.handoff_requested).length,
      projects_active: projects.filter((p) => p.status === "active").length, booked_value: projects.reduce((s, p) => s + p.total_amount, 0), collected: projects.reduce((s, p) => s + p.paid, 0),
      outstanding: projects.filter((p) => p.status === "active").reduce((s, p) => s + p.due, 0),
      overdue: pays.filter((x) => x.due_date < t), due_soon: pays.filter((x) => x.due_date >= t && x.due_date <= in30), upcoming: calendar(t, in30),
      deliverables_in_progress: active.flatMap((p) => p.deliverables.filter((d) => ["in_progress", "ready"].includes(d.status)).map((d) => ({ ...d, project_id: p.id, title: p.title }))),
      open_requests: active.flatMap((p) => p.requests.filter((r) => r.status === "open").map((r) => ({ ...r, project_id: p.id, title: p.title }))),
    };
  }
  function saveChild(p, kind, b, by = "studio") {
    const list = p[kind]; let item = b.id && list.find((x) => x.id === b.id);
    if (b.id && !item) throw new Error("Not found");
    if (!item) {
      item = kind === "events" ? { id: uid(), name: b.name || "Event", date: null, start_time: null, end_time: null, venue: null, notes: null, client_confirmed: false, updated_by: by, team: [] }
        : kind === "payments" ? { id: uid(), label: b.label || "Payment", amount: 0, due_date: null, paid_at: null, method: null, reminder_sent_at: null }
        : { id: uid(), name: b.name || "Deliverable", status: "pending", eta: null, link: null };
      list.push(item);
    }
    const fields = { events: ["name", "date", "start_time", "end_time", "venue", "notes"], payments: ["label", "amount", "due_date", "method"], deliverables: ["name", "status", "eta", "link"] }[kind];
    for (const k of fields) if (k in b) item[k] = k === "amount" ? Math.round(Number(b[k]) || 0) : b[k] || null;
    if (kind === "events") { if ("client_confirmed" in b) item.client_confirmed = !!b.client_confirmed; item.updated_by = by; if (Array.isArray(b.team) && by === "studio") item.team = [...new Set(b.team)]; }
    if (kind === "payments" && "paid" in b) item.paid_at = b.paid ? b.paid_at || today() : null;
    touch(p); save(); return item.id;
  }

  // ------------------------------------------------------------ portal
  const session = () => ls.get(SESSION, null);
  const projectsForPhone = (phone) => { const k = phoneKey(phone); return k.length < 10 ? [] : S.projects.filter((p) => p.status !== "cancelled" && phoneKey(p.client_phone) === k).map((p) => p.id); };
  function portalView(id) {
    const p = full(proj(id)); const ids = [...new Set(p.events.flatMap((e) => e.team))];
    return { id: p.id, title: p.title, client_name: p.client_name, package: p.package, total_amount: p.total_amount, paid: p.paid, due: p.due,
      next_due: p.next_due && { label: p.next_due.label, amount: p.next_due.amount, due_date: p.next_due.due_date },
      contract: { text: p.contract_text, signed_at: p.contract_signed_at, signed_name: p.contract_signed_name },
      events: p.events.map((e) => ({ id: e.id, name: e.name, date: e.date, start_time: e.start_time, end_time: e.end_time, venue: e.venue, notes: e.notes, client_confirmed: e.client_confirmed, team: e.team.map((m) => team.find((t) => t.id === m)?.name).filter(Boolean) })),
      payments: p.payments.map((x) => ({ id: x.id, label: x.label, amount: x.amount, due_date: x.due_date, paid_at: x.paid_at })),
      deliverables: p.deliverables.map((d) => ({ id: d.id, name: d.name, status: d.status, eta: d.eta, link: ["ready", "delivered"].includes(d.status) ? d.link : null })),
      moodboard: p.moodboard.map((m) => ({ id: m.id, kind: m.kind, url: m.url, note: m.note, added_by: m.added_by })), pinterest_url: p.pinterest_url,
      requests: p.requests.map((r) => ({ id: r.id, text: r.text, status: r.status, created_at: r.created_at })),
      team: ids.map((m) => team.find((t) => t.id === m)).filter(Boolean).map((t) => ({ name: t.name, role: t.role, phone: t.phone || null })),
      whatsapp_group_url: p.whatsapp_group_url, studio: { name: studio.name, phone: studio.phone, whatsapp: studio.whatsapp, email: studio.email } };
  }

  // ------------------------------------------------------------ wedding websites
  function ensureSite(st, p) {
    if (st.websites[p.id]) return st.websites[p.id];
    const [a, b] = String(p.client_name).split(/\s*&\s*|\s+and\s+/i);
    const main = p.events.find((e) => /wedding|muhurtham|nikah|church|ceremony/i.test(e.name) && e.date) || p.events.find((e) => e.date) || p.events[0] || {};
    const slugBase = [a, b].filter(Boolean).join(" and ").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "our-wedding";
    let slug = slugBase, n = 1; while (Object.values(st.websites).some((w) => w.slug === slug)) slug = `${slugBase}-${++n}`;
    let code; do { code = String(100000 + Math.floor(Math.random() * 900000)); } while (Object.values(st.websites).some((w) => w.code === code));
    return (st.websites[p.id] = { project_id: p.id, code, slug, published: false, password: null, updated_at: now(), data: {
      partner1: (a || "").trim(), partner2: (b || "").trim(), date: main.date || "", venue: main.venue || "", city: "", theme: "kasavu", font: "script", opening: "doors",
      music: { track: "none", custom_url: "", start: 0, plays: "opening_and_site" }, story: "", hashtag: "",
      schedule: p.events.map((e) => ({ name: e.name, date: e.date || "", time: e.start_time || "", venue: e.venue || "", map_url: "" })),
      gifts: { message: "", upi: "", registry_url: "" }, faqs: [], dress_code: "",
      rsvp: { enabled: true, deadline: "", whatsapp: p.client_phone || "", password_protected: false, attendance: true, guest_count: true, blessing: true, dietary: "optional", questions: [] } } });
  }
  const siteFor = (pid) => { S.websites ||= {}; S.rsvps ||= []; const p = proj(pid); if (!p) return null; const w = ensureSite(S, p); save(); return w; };
  function rsvpSummary(pid) {
    const list = (S.rsvps || []).filter((r) => r.project_id === pid).sort((a, b) => b.created_at.localeCompare(a.created_at));
    const yes = list.filter((r) => r.attending === "yes"), dietary = {};
    yes.forEach((r) => { if (r.dietary) dietary[r.dietary] = (dietary[r.dietary] || 0) + r.guests; });
    return { responses: list.length, attending: yes.length, guests: yes.reduce((t, r) => t + r.guests, 0), declined: list.filter((r) => r.attending === "no").length, maybe: list.filter((r) => r.attending === "maybe").length, dietary, list };
  }
  const studioSite = (w) => ({ code: w.code, slug: w.slug, published: w.published, updated_at: w.updated_at, has_password: !!w.password, data: w.data, rsvp: rsvpSummary(w.project_id) });
  const musicList = () => (studioJson.website?.music || []);
  const builderView = (w) => ({ slug: w.slug, published: w.published, has_password: !!w.password, data: w.data, rsvp: rsvpSummary(w.project_id), options: { music: musicList(), studio: studio.name } });
  const byCode = (code) => { S.websites ||= {}; const w = Object.values(S.websites).find((x) => x.code === String(code || "").trim()); if (!w || proj(w.project_id)?.status === "cancelled") throw new E(401, "That code didn't work. Ask your photographer for your 6-digit website code."); return w; };
  function publicSite(slug, password) {
    S.websites ||= {}; const w = Object.values(S.websites).find((x) => x.slug === slug);
    if (!w || !w.published || proj(w.project_id)?.status === "cancelled") throw new E(404, "This wedding website isn't available.");
    const d = w.data, locked = d.rsvp.password_protected && w.password && password !== w.password;
    const base = { slug: w.slug, partner1: d.partner1, partner2: d.partner2, theme: d.theme, font: d.font, opening: d.opening, studio: { name: studio.name, whatsapp: studio.whatsapp } };
    if (locked) { if (password) throw new E(401, "That password didn't work. It's on your invitation."); return { ...base, locked: true, blessings: [] }; }
    const url = d.music.track === "custom" ? d.music.custom_url : musicList().find((m) => m.id === d.music.track)?.url || "";
    const blessings = (S.rsvps || []).filter((r) => r.project_id === w.project_id && r.blessing).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 30).map((r) => ({ name: r.name.split(/\s+/)[0], text: r.blessing }));
    return { ...base, locked: false, ...d, music: { ...d.music, url, custom_url: undefined }, blessings, _w: w };
  }

  // ------------------------------------------------------------ router
  class E extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  const need = (p) => { if (!p) throw new E(404, "Not found"); return p; };
  const okUrl = (u) => !u || /^https?:\/\/\S+$/i.test(u);
  const routes = [
    ["GET", /^\/api\/site$/, () => SITE],
    ["GET", /^\/api\/admin\/dashboard$/, () => dashboard()],
    ["GET", /^\/api\/admin\/team$/, () => team.map((t) => ({ id: t.id, name: t.name, role: t.role, phone: t.phone || null }))],
    ["GET", /^\/api\/admin\/packages$/, () => studioJson.packages.map((p) => ({ id: p.id, name: p.name, price: p.price }))],
    ["GET", /^\/api\/admin\/leads$/, () => leads().map(({ _chat, ...l }) => l)],
    ["PATCH", /^\/api\/admin\/leads\/([^/]+)$/, (m, b) => { patchLead(m[1], b); return { ok: true }; }],
    ["GET", /^\/api\/admin\/conversations\/([^/]+)$/, (m) => (leads().find((l) => l.id === m[1])?._chat || []).map(([w, t]) => ({ role: w === "me" ? "user" : "assistant", text: String(t) }))],
    ["POST", /^\/api\/admin\/leads\/([^/]+)\/convert$/, (m, b) => {
      const l = need(leads().find((x) => x.id === m[1])); const ex = S.projects.find((p) => p.lead_id === l.id); if (ex) return { id: ex.id };
      const id = createProject({ lead_id: l.id, client_name: l.name || "New client", client_phone: l.phone, client_email: l.email, package_id: b.package_id, total_amount: b.total_amount, events: b.events?.length ? b.events : [{ name: l.event_type || "Wedding", date: l.event_date, venue: l.venue_city }] });
      patchLead(l.id, { status: "booked" }); return { id };
    }],
    ["GET", /^\/api\/admin\/projects$/, () => listProjects()],
    ["POST", /^\/api\/admin\/projects$/, (m, b) => { if (!b.client_name || b.client_name.trim().length < 2) throw new E(400, "Add the client's name"); return { id: createProject(b) }; }],
    ["GET", /^\/api\/admin\/projects\/([^/]+)$/, (m) => full(need(proj(m[1])))],
    ["PATCH", /^\/api\/admin\/projects\/([^/]+)$/, (m, b) => {
      const p = need(proj(m[1]));
      if (("whatsapp_group_url" in b && !okUrl(b.whatsapp_group_url)) || ("pinterest_url" in b && !okUrl(b.pinterest_url))) throw new E(400, "Links must start with https://");
      for (const k of ["title", "client_name", "client_phone", "client_email", "package", "total_amount", "status", "contract_text", "whatsapp_group_url", "pinterest_url", "studio_notes"]) if (k in b) p[k] = b[k];
      touch(p); save(); return { ok: true };
    }],
    ["POST", /^\/api\/admin\/projects\/([^/]+)\/(events|payments|deliverables)$/, (m, b) => { if ("link" in b && !okUrl(b.link)) throw new E(400, "Links must start with https://"); return { id: saveChild(need(proj(m[1])), m[2], b) }; }],
    ["DELETE", /^\/api\/admin\/projects\/([^/]+)\/(events|payments|deliverables|moodboard)\/([^/]+)$/, (m) => { const p = need(proj(m[1])); p[m[2]] = p[m[2]].filter((x) => x.id !== m[3]); touch(p); save(); return { ok: true }; }],
    ["POST", /^\/api\/admin\/projects\/([^/]+)\/moodboard$/, (m, b) => { const p = need(proj(m[1])); if (!okUrl(b.url)) throw new E(400, "Links must start with https://"); const id = uid(); p.moodboard.push({ id, kind: b.kind, url: b.url || null, note: b.note || null, added_by: "studio", created_at: now() }); touch(p); save(); return { id }; }],
    ["PATCH", /^\/api\/admin\/projects\/([^/]+)\/requests\/([^/]+)$/, (m, b) => { const p = need(proj(m[1])); const r = p.requests.find((x) => x.id === m[2]); if (r) r.status = b.status; touch(p); save(); return { ok: true }; }],
    ["GET", /^\/api\/admin\/projects\/([^/]+)\/website$/, (m) => studioSite(need(siteFor(m[1])))],
    ["PATCH", /^\/api\/admin\/projects\/([^/]+)\/website$/, (m, b) => { const w = need(siteFor(m[1])); w.published = !!b.published; save(); return studioSite(w); }],
    ["POST", /^\/api\/admin\/projects\/([^/]+)\/website\/code$/, (m) => { const w = need(siteFor(m[1])); let c; do { c = String(100000 + Math.floor(Math.random() * 900000)); } while (Object.values(S.websites).some((x) => x.code === c)); w.code = c; save(); return studioSite(w); }],
    ["GET", /^\/api\/builder$/, (m, b, q, method, h) => builderView(byCode(h["x-website-code"]))],
    ["PUT", /^\/api\/builder$/, (m, b, q, method, h) => {
      const w = byCode(h["x-website-code"]); const d = b.data;
      if (!d || !d.rsvp) throw new E(400, "Invalid input");
      if (b.slug !== undefined) { const want = String(b.slug).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40); if (want.length < 3) throw new E(400, "Use at least 3 letters for your web address"); if (Object.values(S.websites).some((x) => x.slug === want && x !== w)) throw new E(400, "That web address is taken. Try another."); w.slug = want; }
      if (b.password !== undefined) { if (b.password && b.password.length < 4) throw new E(400, "Use at least 4 characters for the guest password"); w.password = b.password || null; }
      if (d.rsvp.password_protected && !w.password) throw new E(400, "Set a password for guests, or turn password protection off.");
      for (const u of [d.music.custom_url, d.gifts.registry_url, ...d.schedule.map((e) => e.map_url)]) if (!okUrl(u)) throw new E(400, "Links must start with https://");
      w.data = d; if (b.publish !== undefined) w.published = !!b.publish; w.updated_at = now(); save(); return builderView(w);
    }],
    ["POST", /^\/api\/wedding\/([^/]+)\/rsvp$/, (m, b) => {
      if (b.website) throw new E(400, "Invalid input");
      const v = publicSite(decodeURIComponent(m[1]), b.password); if (v.locked) throw new E(400, "Please enter the password from your invitation.");
      const r = v.rsvp, name = String(b.name || "").trim();
      if (name.length < 2) throw new E(400, "Please add your name.");
      if (!r.enabled) throw new E(400, "RSVPs are closed for this wedding.");
      if (r.deadline && today() > r.deadline) throw new E(400, "RSVPs closed on " + r.deadline + ". Please message the couple directly.");
      if (r.dietary === "required" && b.attending !== "no" && !b.dietary) throw new E(400, "Please choose a food preference.");
      const pid = v._w.project_id, key = phoneKey(b.phone);
      const prev = key.length === 10 ? S.rsvps.find((x) => x.project_id === pid && phoneKey(x.phone) === key) : null;
      const row = { name, phone: b.phone || "", attending: r.attendance ? b.attending || "yes" : "yes", guests: b.attending === "no" ? 0 : r.guest_count ? Math.max(1, Math.min(30, Number(b.guests) || 1)) : 1,
        dietary: r.dietary === "off" ? "" : b.dietary || "", blessing: r.blessing ? String(b.blessing || "").slice(0, 1000) : "", answers: (b.answers || []).slice(0, r.questions.length), created_at: now() };
      if (prev) Object.assign(prev, row); else S.rsvps.push({ id: uid(), project_id: pid, ...row });
      save(); return { ok: true, updated: !!prev };
    }],
    ["POST", /^\/api\/wedding\/([^/]+)$/, (m, b) => { const { _w, ...v } = publicSite(decodeURIComponent(m[1]), b.password); return v; }],
    ["GET", /^\/api\/admin\/calendar$/, (m, b, q) => calendar(q.get("from") || today(), q.get("to") || "9999-12-31")],

    ["POST", /^\/api\/portal\/otp\/request$/, (m, b) => {
      if (!/^\+?[\d\s-]{10,20}$/.test(String(b.phone || "").trim())) throw new E(400, "Enter your phone number with country code");
      const res = { ok: true, message: "If this number has a booking with us, a code is on its way on WhatsApp." };
      if (projectsForPhone(b.phone).length) { const code = String(Math.floor(Math.random() * 1e6)).padStart(6, "0"); S.otp[phoneKey(b.phone)] = { code, exp: Date.now() + 600000, tries: 0 }; save(); res.demo_code = code; }
      return res;
    }],
    ["POST", /^\/api\/portal\/otp\/verify$/, (m, b) => {
      const k = phoneKey(b.phone), o = S.otp[k];
      if (!o || o.exp < Date.now() || o.tries >= 5) throw new E(401, "That code didn't work. Check it or ask for a new one.");
      o.tries++; save();
      if (String(b.code).trim() !== o.code) throw new E(401, "That code didn't work. Check it or ask for a new one.");
      delete S.otp[k]; save(); ls.set(SESSION, k); return { ok: true };
    }],
    ["POST", /^\/api\/portal\/logout$/, () => { localStorage.removeItem(SESSION); return { ok: true }; }],
    ["GET", /^\/api\/portal\/me$/, () => { const ph = session(); if (!ph) throw new E(401, "Not logged in"); return { projects: projectsForPhone(ph).map((id) => { const w = siteFor(id), r = rsvpSummary(id); return { ...portalView(id), website: { code: w.code, slug: w.slug, published: w.published, rsvp: { responses: r.responses, attending: r.attending, guests: r.guests, declined: r.declined } } }; }) }; }],
    ["*", /^\/api\/portal\/projects\/([^/]+)\/(.*)$/, (m, b, q, method) => {
      const ph = session(); if (!ph) throw new E(401, "Please log in again");
      if (!projectsForPhone(ph).includes(m[1])) throw new E(404, "Not found");
      const p = proj(m[1]), rest = m[2];
      if (method === "POST" && rest === "contract/sign") { if (!b.agree || String(b.name || "").trim().length < 3) throw new E(400, "Type your full name and tick the box to sign"); if (!p.contract_signed_at) { p.contract_signed_at = now(); p.contract_signed_name = b.name.trim(); } touch(p); save(); return { ok: true }; }
      let mm;
      if (method === "POST" && (mm = rest.match(/^events\/([^/]+)$/))) { const pick = {}; for (const k of ["start_time", "end_time", "venue", "notes", "client_confirmed"]) if (k in b) pick[k] = b[k]; saveChild(p, "events", { ...pick, id: mm[1] }, "client"); return { ok: true }; }
      if (method === "POST" && rest === "moodboard") { if (b.kind === "link" ? !b.url : !b.note) throw new E(400, "Add a link or a note"); if (!okUrl(b.url)) throw new E(400, "Links must start with https://"); const id = uid(); p.moodboard.push({ id, kind: b.kind, url: b.url || null, note: b.note || null, added_by: "client", created_at: now() }); touch(p); save(); return { id }; }
      if (method === "DELETE" && (mm = rest.match(/^moodboard\/([^/]+)$/))) { p.moodboard = p.moodboard.filter((x) => !(x.id === mm[1] && x.added_by === "client")); touch(p); save(); return { ok: true }; }
      if (method === "POST" && rest === "requests") { if (String(b.text || "").trim().length < 2) throw new E(400, "Write a short message"); const id = uid(); p.requests.push({ id, text: b.text.trim(), status: "open", created_at: now() }); touch(p); save(); return { id }; }
      throw new E(404, "Not found");
    }],
  ];

  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    const at = url.pathname.indexOf("/api/");
    if (at < 0) return realFetch(input, init);
    const path = url.pathname.slice(at), method = (init.method || "GET").toUpperCase();
    let body = {}; try { body = init.body ? JSON.parse(init.body) : {}; } catch {}
    const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
    await new Promise((r) => setTimeout(r, 120)); // feel like a network call
    S = ls.get(KEY, S); // another tab (website / portal) may have changed things
    for (const [m, re, fn] of routes) {
      const match = path.match(re);
      if (match && (m === method || m === "*")) {
        const h = {}; new Headers(init.headers || {}).forEach((v, k) => { h[k] = v; });
        try { return reply(200, fn(match, body, url.searchParams, method, h)); }
        catch (e) { return reply(e.status || 500, { error: e.message || "Something went wrong" }); }
      }
    }
    return reply(404, { error: "Not available in the demo" });
  };
  window.DEMO_API = { websiteCodes: () => { S.websites ||= {}; S.projects.slice(0, 2).forEach((p) => siteFor(p.id)); return S.projects.slice(0, 2).map((p) => S.websites[p.id].code); }, reset() { localStorage.removeItem(KEY); localStorage.removeItem(SESSION); S = seedState(); save(); } };
})();
