// Property landing page + back office
// Start: npm start   →  site on http://localhost:4000, back office on http://localhost:4000/admin
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const sharp = require("sharp");
const nodemailer = require("nodemailer");
const { db, now, getSettings, saveSettings, DEFAULT_SETTINGS, EMPTY_PROPERTY_DATA, audit, rowToProperty, photosFor } = require("./lib/db");
const auth = require("./lib/auth");

const PORT = process.env.PORT || 4000;
const PUBLIC_DIR = path.join(__dirname, "public");
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(PUBLIC_DIR, "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});

/* ================= Helpers ================= */
const TZ_OFFSET_H = 1; // Lagos (WAT, UTC+1, no daylight saving)
const lagosToday = () => new Date(Date.now() + TZ_OFFSET_H * 3600e3).toISOString().slice(0, 10);
const addDays = (ymd, n) => { const d = new Date(ymd + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dayOfWeek = ymd => new Date(ymd + "T00:00:00Z").getUTCDay();
const lagosStartUTC = ymd => new Date(ymd + "T00:00:00+01:00").toISOString();
const isYMD = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const escHtml = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cleanSource = s => (String(s || "direct").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40) || "direct");
const str = (v, max = 500) => String(v ?? "").trim().slice(0, max);
const naira = n => "₦" + Math.round(Number(n) || 0).toLocaleString("en-NG");

function normPhone(v) {
  let d = String(v || "").replace(/\D/g, "");
  if (d.startsWith("234")) d = d.slice(3);
  if (d.startsWith("0")) d = d.slice(1);
  return /^[789][01]\d{8}$/.test(d) ? "+234" + d : null;
}
function newRef() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let r = "";
  for (const b of crypto.randomBytes(6)) r += abc[b % abc.length];
  return "BK-" + r;
}
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* ================= Public site ================= */
const TEMPLATE_PATH = path.join(PUBLIC_DIR, "index.html");
const HOME_TEMPLATE_PATH = path.join(PUBLIC_DIR, "home.html");
const toJsonScript = obj => JSON.stringify(obj).replace(/</g, "\\u003c").replace(/[\u2028\u2029]/g, c => "\\u" + c.charCodeAt(0).toString(16));
function fillTemplate(file, vals, data) {
  let html = fs.readFileSync(file, "utf8");
  for (const [k, v] of Object.entries(vals)) html = html.split("{{" + k + "}}").join(escHtml(v));
  return html.replace("/*__SITE_DATA__*/null", () => toJsonScript(data));
}
const companyPublic = s => ({ name: s.company.name, tagline: s.company.tagline, rc: s.company.rc, address: s.company.address,
  privacyEmail: s.company.privacyEmail, privacyNotice: s.company.privacyNotice.replace("{privacyEmail}", s.company.privacyEmail), disclaimer: s.company.disclaimer });

function publicProperty(row) {
  const p = rowToProperty(row);
  const photos = photosFor(p.id);
  return {
    ...p,
    photos: photos.filter(x => x.kind === "photo").map(x => ({ src: "/uploads/" + x.file, thumb: "/uploads/" + x.thumb, label: x.label })),
    floorPlan: photos.filter(x => x.kind === "floorplan").map(x => ({ src: "/uploads/" + x.file, label: x.label }))
  };
}

function fullSlots(propertyId, settings) {
  const rows = db.prepare(`SELECT date, time, COUNT(*) AS n FROM bookings
    WHERE property_id = ? AND date >= ? AND status NOT IN ('Cancelled') GROUP BY date, time`).all(propertyId, lagosToday());
  const full = {};
  for (const r of rows) if (r.n >= settings.booking.capacity) (full[r.date] ||= []).push(r.time);
  return full;
}

function simplePage(res, status, title, body, settings) {
  const c = settings?.contact || {};
  res.status(status).type("html").send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escHtml(title)}</title><style>body{font:16px/1.55 system-ui,sans-serif;color:#111;max-width:520px;margin:12vh auto;padding:0 20px}h1{font-size:1.6rem;line-height:1.2}p{color:#555}a{color:#111;font-weight:600}</style></head>
<body><h1>${escHtml(title)}</h1><p>${escHtml(body)}</p>${c.callDisplay ? `<p>Call <a href="tel:${escHtml(c.callNumber)}">${escHtml(c.callDisplay)}</a></p>` : ""}</body></html>`);
}

function renderSite(req, res, slug) {
  const settings = getSettings();
  const user = auth.currentUser(req);
  const preview = !!user && req.query.preview === "1";
  if (settings.site.maintenance && !preview) return simplePage(res, 503, settings.company.name, settings.site.maintenanceText, settings);

  let row;
  if (slug) row = db.prepare("SELECT * FROM properties WHERE slug = ?").get(slug);
  else row = db.prepare("SELECT * FROM properties WHERE published = 1 ORDER BY featured DESC, updated_at DESC LIMIT 1").get();
  if (!row || (!row.published && !preview))
    return simplePage(res, 404, "Property not found", "This listing is no longer available. Please contact us for similar properties.", settings);

  const property = publicProperty(row);
  const b = settings.booking;
  const site = {
    property,
    company: companyPublic(settings),
    contact: { ...settings.contact, whatsappGreeting: property.whatsappGreeting || settings.contact.whatsappGreeting },
    booking: { enabled: b.enabled && property.bookingEnabled !== false && !/sold/i.test(property.status), days: b.days, slots: b.slots,
      leadDays: b.leadDays, windowDays: b.windowDays, blocked: b.blocked, visitTypes: b.visitTypes, intro: b.intro, successText: b.successText,
      today: lagosToday(), full: fullSlots(property.id, settings) },
    site: { announcement: settings.site.announcementEnabled ? settings.site.announcement : "",
      gaId: settings.site.gaId, preview: !row.published || preview }
  };

  const title = property.seoTitle || `${property.title}, ${property.area}`;
  const desc = property.seoDescription || `${property.title} in ${property.area}. ${naira(property.price)}. Book a viewing today.`;
  const og = property.photos[0] ? `${req.protocol}://${req.get("host")}${property.photos[0].src}` : "";
  res.setHeader("Cache-Control", "no-store");
  res.type("html").send(fillTemplate(TEMPLATE_PATH, { TITLE: title, DESCRIPTION: desc, OG_IMAGE: og }, site));
}

// Company home page. Old campaign links (/?src=code) still go straight to their property.
function renderHome(req, res) {
  const settings = getSettings();
  const user = auth.currentUser(req);
  if (settings.site.maintenance && !(user && req.query.preview === "1")) return simplePage(res, 503, settings.company.name, settings.site.maintenanceText, settings);

  const src = req.query.src ? cleanSource(req.query.src) : "";
  if (src) {
    const camp = db.prepare("SELECT property_id FROM campaigns WHERE source = ?").get(src);
    if (camp) {
      const prop = (camp.property_id && db.prepare("SELECT slug FROM properties WHERE id = ? AND published = 1").get(camp.property_id))
        || db.prepare("SELECT slug FROM properties WHERE published = 1 ORDER BY featured DESC, updated_at DESC LIMIT 1").get();
      if (prop) return res.redirect(302, `/p/${encodeURIComponent(prop.slug)}?src=${src}`);
    }
  }

  const rows = db.prepare("SELECT * FROM properties WHERE published = 1 ORDER BY featured DESC, updated_at DESC LIMIT 24").all();
  const properties = rows.map(r => {
    const p = publicProperty(r);
    return { id: p.id, slug: p.slug, title: p.title, status: p.status, featured: p.featured, area: p.area, price: p.price, priceNote: p.priceNote,
      specs: p.specs.slice(0, 4), about: p.about[0] || "", photo: p.photos[0]?.src || "", photos: p.photos.slice(0, 4).map(x => x.src),
      // the hero background never uses sample photos from the demo data (files named demo_*)
      heroPhoto: p.photos.find(x => !x.src.startsWith("/uploads/demo_"))?.src || "" };
  });
  const lines = t => String(t || "").split("\n").map(x => x.trim()).filter(Boolean);
  const pairs = t => lines(t).map(l => { const [title, ...rest] = l.split("|"); return { title: title.trim(), text: rest.join("|").trim() }; });
  const list = t => String(t || "").split(",").map(x => x.trim()).filter(Boolean);
  const h = settings.home, c = settings.contact;
  const data = {
    company: companyPublic(settings),
    contact: { callNumber: c.callNumber, callDisplay: c.callDisplay, whatsapp: c.whatsapp, email: c.email, otherPhones: list(c.otherPhones), otherEmails: list(c.otherEmails) },
    home: { eyebrow: h.heroEyebrow, title: lines(h.heroTitle), text: h.heroText, services: pairs(h.services), approach: pairs(h.approach),
      aboutTitle: h.aboutTitle, about: String(h.about || "").split(/\n\s*\n/).map(x => x.trim()).filter(Boolean), contactTitle: h.contactTitle },
    properties,
    site: { announcement: settings.site.announcementEnabled ? settings.site.announcement : "", gaId: settings.site.gaId, preview: !!user }
  };
  const base = `${req.protocol}://${req.get("host")}`;
  const title = settings.company.tagline ? `${settings.company.name} | ${settings.company.tagline}` : settings.company.name;
  res.setHeader("Cache-Control", "no-store");
  res.type("html").send(fillTemplate(HOME_TEMPLATE_PATH,
    { TITLE: title, DESCRIPTION: h.heroText || settings.company.tagline, OG_IMAGE: base + (properties[0]?.photo || "/brand/logo.svg") }, data));
}

// Health check for the host (Render): confirms the server and database respond
app.get("/healthz", (req, res) => {
  try { db.prepare("SELECT 1").get(); res.json({ ok: true }); }
  catch { res.status(503).json({ ok: false }); }
});

app.get("/", renderHome);

// All published properties, with filters on the page
function renderListing(req, res) {
  const settings = getSettings();
  const user = auth.currentUser(req);
  if (settings.site.maintenance && !(user && req.query.preview === "1")) return simplePage(res, 503, settings.company.name, settings.site.maintenanceText, settings);
  const rows = db.prepare("SELECT * FROM properties WHERE published = 1 ORDER BY featured DESC, updated_at DESC").all();
  const num = v => { const n = parseInt(String(v).replace(/[^\d]/g, ""), 10); return Number.isFinite(n) ? n : null; };
  const properties = rows.map(r => {
    const p = publicProperty(r);
    const spec = re => p.specs.find(s => re.test(s.label));
    return { id: p.id, slug: p.slug, title: p.title, status: p.status, featured: p.featured, area: p.area, price: p.price, priceNote: p.priceNote,
      specs: p.specs.slice(0, 4), about: p.about[0] || "", created: p.created_at,
      beds: spec(/bed/i) ? num(spec(/bed/i).value) : null,
      photos: p.photos.slice(0, 5).map(x => ({ src: x.src, thumb: x.thumb, label: x.label })), photoCount: p.photos.length };
  });
  const c = settings.contact, list = t => String(t || "").split(",").map(x => x.trim()).filter(Boolean);
  const data = {
    company: companyPublic(settings),
    contact: { callNumber: c.callNumber, callDisplay: c.callDisplay, whatsapp: c.whatsapp, email: c.email, otherPhones: list(c.otherPhones), otherEmails: list(c.otherEmails) },
    properties,
    site: { announcement: settings.site.announcementEnabled ? settings.site.announcement : "", gaId: settings.site.gaId, preview: !!user }
  };
  const base = `${req.protocol}://${req.get("host")}`;
  res.setHeader("Cache-Control", "no-store");
  res.type("html").send(fillTemplate(path.join(PUBLIC_DIR, "properties.html"), {
    TITLE: `Properties for sale and rent | ${settings.company.name}`,
    DESCRIPTION: `Homes, land and offices for sale and rent in Lagos from ${settings.company.name}. See photos and prices, and book a viewing online.`,
    OG_IMAGE: base + (properties[0]?.photos[0]?.src || "/brand/logo.svg")
  }, data));
}
app.get(["/properties", "/properties/"], renderListing);
app.get("/p/:slug", (req, res) => renderSite(req, res, req.params.slug));
app.use("/uploads", express.static(UPLOAD_DIR, { maxAge: "30d", immutable: true }));
app.use("/brand", express.static(path.join(PUBLIC_DIR, "brand"), { maxAge: "5m" })); // logo: short cache so changes show quickly
app.use(express.static(PUBLIC_DIR, { index: false, maxAge: "1h" }));

/* ---------- Public API: tracking ---------- */
const EVENTS = new Set(["home_view", "listing_view", "page_view", "booking_open", "whatsapp_click", "call_click", "map_open", "photo_view", "floorplan_view"]);
app.post("/api/event", auth.rateLimit({ windowMs: 60e3, max: 120 }), express.text({ type: "*/*", limit: "4kb" }), (req, res) => {
  let d = {};
  try { d = JSON.parse(req.body || "{}"); } catch {}
  if (!EVENTS.has(d.event)) return res.status(204).end();
  const visitor = String(d.visitor || "").replace(/[^a-z0-9]/gi, "").slice(0, 40) || null;
  db.prepare("INSERT INTO events(ts, event, source, property_id, visitor, detail) VALUES(?,?,?,?,?,?)")
    .run(now(), d.event, cleanSource(d.source), Number(d.propertyId) || null, visitor, d.detail ? str(d.detail, 120) : null);
  res.status(204).end();
});

/* ---------- Public API: booking ---------- */
app.post("/api/book", auth.rateLimit({ windowMs: 10 * 60e3, max: 8 }), express.json({ limit: "8kb" }), wrap(async (req, res) => {
  const b = req.body || {};
  if (b.website) return res.json({ ok: true, ref: "BK-OK" }); // honeypot: bots fill hidden fields
  const settings = getSettings();
  const cfg = settings.booking;
  const row = db.prepare("SELECT * FROM properties WHERE id = ? AND published = 1").get(Number(b.propertyId));
  if (!row) return res.status(400).json({ error: "This property is no longer available." });
  const p = rowToProperty(row);
  if (!cfg.enabled || p.bookingEnabled === false || /sold/i.test(p.status)) return res.status(400).json({ error: "Viewings are not being booked for this property right now." });

  const errors = {};
  const name = str(b.name, 80);
  if (name.length < 2) errors.name = "Please enter your name.";
  const phone = normPhone(b.phone);
  if (!phone) errors.phone = "Please enter a valid Nigerian phone number.";
  const visitType = cfg.visitTypes.includes(b.visitType) ? b.visitType : null;
  if (!visitType) errors.visitType = "Please choose how you'd like to view it.";
  const today = lagosToday();
  const date = isYMD(b.date) ? b.date : "";
  if (!date || date < addDays(today, cfg.leadDays) || date > addDays(today, cfg.windowDays) || !cfg.days.includes(dayOfWeek(date)) || cfg.blocked.includes(date))
    errors.date = "That date isn't available. Please pick another.";
  if (!cfg.slots.includes(b.time)) errors.time = "Please pick a time.";
  if (!b.consent) errors.consent = "Please tick to continue.";
  if (Object.keys(errors).length) return res.status(400).json({ error: "Please check the form.", errors });

  const taken = db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE property_id = ? AND date = ? AND time = ? AND status != 'Cancelled'").get(p.id, date, b.time).n;
  if (taken >= cfg.capacity) return res.status(409).json({ error: "That time has just been booked. Please pick another time.", errors: { time: "Fully booked" } });

  const ref = newRef();
  db.prepare(`INSERT INTO bookings(ref, property_id, name, phone, visit_type, date, time, source, status, origin, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?,?, 'New', 'website', ?, ?)`).run(ref, p.id, name, phone, visitType, date, b.time, cleanSource(b.source), now(), now());
  res.json({ ok: true, ref, date, time: b.time, phone });

  notifyBooking({ ref, name, phone, visitType, date, time: b.time, source: cleanSource(b.source), property: p.title }, settings)
    .catch(err => console.error("Booking email failed:", err.message));
}));

function mailer(n) {
  return nodemailer.createTransport({ host: n.smtpHost, port: Number(n.smtpPort) || 587, secure: !!n.smtpSecure,
    auth: n.smtpUser ? { user: n.smtpUser, pass: n.smtpPass } : undefined });
}
async function notifyBooking(bk, settings) {
  const n = settings.notifications;
  if (!n.emailEnabled || !n.to || !n.smtpHost) return;
  await mailer(n).sendMail({
    from: n.from || n.smtpUser, to: n.to,
    subject: `New viewing booking ${bk.ref}: ${bk.name} (${bk.date} ${bk.time})`,
    text: `Property: ${bk.property}\nName: ${bk.name}\nPhone: ${bk.phone}\nType: ${bk.visitType}\nDate: ${bk.date} at ${bk.time}\nSource: ${bk.source}\nRef: ${bk.ref}\n\nWhatsApp: https://wa.me/${bk.phone.replace(/\D/g, "")}`
  });
}

/* ================= Back office ================= */
const ADMIN_DIR = path.join(__dirname, "admin");
app.get(["/admin", "/admin/"], (req, res) => { res.setHeader("Cache-Control", "no-store"); res.sendFile(path.join(ADMIN_DIR, "index.html")); });
app.use("/admin", express.static(ADMIN_DIR, { index: false }));

const api = express.Router();
api.use(express.json({ limit: "1mb" }));

/* ---------- Setup & session ---------- */
const userCount = () => db.prepare("SELECT COUNT(*) AS n FROM users").get().n;
api.get("/setup-status", (req, res) => { const c = getSettings().company; res.json({ needsSetup: userCount() === 0, company: c.name, tagline: c.tagline }); });
api.post("/setup", auth.rateLimit({ windowMs: 15 * 60e3, max: 10 }), (req, res) => {
  if (userCount() > 0) return res.status(400).json({ error: "Setup is already complete." });
  const { name, email, password } = req.body || {};
  if (str(name).length < 2 || !/^\S+@\S+\.\S+$/.test(email || "") || String(password || "").length < 8)
    return res.status(400).json({ error: "Enter a name, a valid email and a password of at least 8 characters." });
  const r = db.prepare("INSERT INTO users(name, email, pass_hash, role, created_at) VALUES(?,?,?, 'admin', ?)")
    .run(str(name, 80), String(email).toLowerCase().trim(), auth.hashPassword(password), now());
  auth.createSession(res, req, r.lastInsertRowid);
  audit({ id: r.lastInsertRowid, name }, "setup", "user", r.lastInsertRowid, "Created first admin account");
  res.json({ ok: true });
});
api.post("/login", auth.rateLimit({ windowMs: 15 * 60e3, max: 10 }), (req, res) => {
  const { email, password } = req.body || {};
  const u = db.prepare("SELECT * FROM users WHERE email = ?").get(String(email || "").toLowerCase().trim());
  if (!u || !u.active || !auth.verifyPassword(String(password || ""), u.pass_hash))
    return res.status(401).json({ error: "Wrong email or password." });
  db.prepare("UPDATE users SET last_login = ? WHERE id = ?").run(now(), u.id);
  auth.createSession(res, req, u.id);
  audit(u, "login", "user", u.id);
  res.json({ ok: true });
});
api.post("/logout", (req, res) => { auth.destroySession(req, res); res.json({ ok: true }); });

api.use(auth.requireUser);
api.get("/me", (req, res) => {
  const s = getSettings();
  res.json({ ...req.user, rights: auth.ROLE_RIGHTS[req.user.role] || [], company: s.company.name, tagline: s.company.tagline, slots: s.booking.slots, visitTypes: s.booking.visitTypes });
});
api.post("/me/password", (req, res) => {
  const { current, password } = req.body || {};
  const u = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
  if (!auth.verifyPassword(String(current || ""), u.pass_hash)) return res.status(400).json({ error: "Your current password is wrong." });
  if (String(password || "").length < 8) return res.status(400).json({ error: "New password must be at least 8 characters." });
  db.prepare("UPDATE users SET pass_hash = ? WHERE id = ?").run(auth.hashPassword(password), u.id);
  audit(req.user, "change password", "user", u.id);
  res.json({ ok: true });
});

/* ---------- Dashboard stats ---------- */
api.get("/stats", auth.requireRight("dashboard"), (req, res) => {
  const today = lagosToday();
  const to = isYMD(req.query.to) ? req.query.to : today;
  const from = isYMD(req.query.from) ? req.query.from : addDays(to, -29);
  const pid = Number(req.query.property) || null;
  const a = lagosStartUTC(from), z = lagosStartUTC(addDays(to, 1));
  const pf = pid ? " AND property_id = " + pid : "";
  const localDay = col => `date(${col}, '+${TZ_OFFSET_H} hours')`;

  const ev = db.prepare(`SELECT event, COUNT(*) AS n, COUNT(DISTINCT visitor) AS v FROM events WHERE ts >= ? AND ts < ?${pf} GROUP BY event`).all(a, z);
  const evMap = Object.fromEntries(ev.map(r => [r.event, r]));
  const bookingsMade = db.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE created_at >= ? AND created_at < ?${pf}`).get(a, z).n;
  const totals = {
    visitors: evMap.page_view?.v || 0, pageViews: evMap.page_view?.n || 0,
    bookingOpens: evMap.booking_open?.n || 0, whatsapp: evMap.whatsapp_click?.n || 0, calls: evMap.call_click?.n || 0,
    maps: evMap.map_open?.n || 0, bookings: bookingsMade,
    homeVisitors: db.prepare("SELECT COUNT(DISTINCT visitor) AS v FROM events WHERE event = 'home_view' AND ts >= ? AND ts < ?").get(a, z).v
  };

  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push({ date: d, visitors: 0, whatsapp: 0, calls: 0, bookings: 0 });
  const dayIdx = Object.fromEntries(days.map((d, i) => [d.date, i]));
  for (const r of db.prepare(`SELECT ${localDay("ts")} AS d, event, COUNT(*) AS n, COUNT(DISTINCT visitor) AS v FROM events
      WHERE ts >= ? AND ts < ? AND event IN ('page_view','whatsapp_click','call_click')${pf} GROUP BY d, event`).all(a, z)) {
    const row = days[dayIdx[r.d]]; if (!row) continue;
    if (r.event === "page_view") row.visitors = r.v; else if (r.event === "whatsapp_click") row.whatsapp = r.n; else row.calls = r.n;
  }
  for (const r of db.prepare(`SELECT ${localDay("created_at")} AS d, COUNT(*) AS n FROM bookings WHERE created_at >= ? AND created_at < ?${pf} GROUP BY d`).all(a, z)) {
    const row = days[dayIdx[r.d]]; if (row) row.bookings = r.n;
  }

  const sources = {};
  const src = s => (sources[s] ||= { source: s, visitors: 0, whatsapp: 0, calls: 0, bookings: 0 });
  for (const r of db.prepare(`SELECT source, event, COUNT(*) AS n, COUNT(DISTINCT visitor) AS v FROM events WHERE ts >= ? AND ts < ?${pf} GROUP BY source, event`).all(a, z)) {
    if (r.event === "page_view") src(r.source).visitors = r.v;
    if (r.event === "whatsapp_click") src(r.source).whatsapp = r.n;
    if (r.event === "call_click") src(r.source).calls = r.n;
  }
  for (const r of db.prepare(`SELECT source, COUNT(*) AS n FROM bookings WHERE created_at >= ? AND created_at < ?${pf} GROUP BY source`).all(a, z)) src(r.source).bookings = r.n;
  const names = Object.fromEntries(db.prepare("SELECT source, name FROM campaigns").all().map(c => [c.source, c.name]));
  const bySource = Object.values(sources).map(s => ({ ...s, name: names[s.source] || "" })).sort((x, y) => y.visitors - x.visitors);

  const status = db.prepare(`SELECT status, COUNT(*) AS n FROM bookings WHERE 1=1${pf} GROUP BY status`).all();
  const upcoming = db.prepare(`SELECT b.*, p.title AS property FROM bookings b LEFT JOIN properties p ON p.id = b.property_id
    WHERE b.date >= ? AND b.status IN ('New','Confirmed')${pid ? " AND b.property_id = " + pid : ""} ORDER BY b.date, b.time LIMIT 8`).all(today);
  const needAction = db.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE status = 'New'${pf}`).get().n;
  res.json({ from, to, today, totals, days, bySource, status, upcoming, needAction });
});

/* ---------- Bookings ---------- */
const STATUSES = ["New", "Confirmed", "Completed", "No-show", "Cancelled"];
function bookingQuery(q) {
  const where = [], args = [];
  if (q.status && STATUSES.includes(q.status)) { where.push("b.status = ?"); args.push(q.status); }
  if (q.property) { where.push("b.property_id = ?"); args.push(Number(q.property)); }
  if (q.source) { where.push("b.source = ?"); args.push(cleanSource(q.source)); }
  if (isYMD(q.from)) { where.push("b.date >= ?"); args.push(q.from); }
  if (isYMD(q.to)) { where.push("b.date <= ?"); args.push(q.to); }
  if (q.when === "upcoming") { where.push("b.date >= ?"); args.push(lagosToday()); }
  if (q.when === "past") { where.push("b.date < ?"); args.push(lagosToday()); }
  if (q.q) { where.push("(b.name LIKE ? OR b.phone LIKE ? OR b.ref LIKE ?)"); const s = `%${str(q.q, 60)}%`; args.push(s, s, s); }
  const order = q.sort === "created" ? "b.created_at DESC" : q.when === "past" ? "b.date DESC, b.time DESC" : "b.date ASC, b.time ASC";
  const sql = `FROM bookings b LEFT JOIN properties p ON p.id = b.property_id LEFT JOIN users u ON u.id = b.assigned_to
    ${where.length ? "WHERE " + where.join(" AND ") : ""}`;
  return { sql, args, order };
}
api.get("/bookings", auth.requireRight("bookings"), (req, res) => {
  const { sql, args, order } = bookingQuery(req.query);
  const size = Math.min(200, Number(req.query.size) || 50), page = Math.max(1, Number(req.query.page) || 1);
  const total = db.prepare(`SELECT COUNT(*) AS n ${sql}`).get(...args).n;
  const rows = db.prepare(`SELECT b.*, p.title AS property, u.name AS assigned_name ${sql} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args, size, (page - 1) * size);
  res.json({ total, page, size, rows });
});
api.get("/bookings.csv", auth.requireRight("bookings"), (req, res) => {
  const { sql, args, order } = bookingQuery(req.query);
  const rows = db.prepare(`SELECT b.*, p.title AS property, u.name AS assigned_name ${sql} ORDER BY ${order}`).all(...args);
  const cols = ["ref", "status", "date", "time", "name", "phone", "visit_type", "property", "source", "assigned_name", "notes", "origin", "created_at"];
  const cell = v => { const s = String(v ?? ""); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s; };
  const csv = [cols.join(","), ...rows.map(r => cols.map(c => cell(r[c])).join(","))].join("\r\n");
  audit(req.user, "export", "bookings", null, `${rows.length} rows`);
  res.setHeader("Content-Disposition", `attachment; filename="bookings-${lagosToday()}.csv"`);
  res.type("text/csv").send("﻿" + csv);
});
api.get("/bookings/:id", auth.requireRight("bookings"), (req, res) => {
  const b = db.prepare(`SELECT b.*, p.title AS property, u.name AS assigned_name FROM bookings b
    LEFT JOIN properties p ON p.id = b.property_id LEFT JOIN users u ON u.id = b.assigned_to WHERE b.id = ?`).get(Number(req.params.id));
  if (!b) return res.status(404).json({ error: "Booking not found." });
  res.json(b);
});
function validateBookingFields(b, partial) {
  const out = {}, errors = [];
  if (!partial || "name" in b) { out.name = str(b.name, 80); if (out.name.length < 2) errors.push("Name is required."); }
  if (!partial || "phone" in b) { out.phone = normPhone(b.phone); if (!out.phone) errors.push("Enter a valid Nigerian phone number."); }
  if (!partial || "date" in b) { if (!isYMD(b.date)) errors.push("Pick a valid date."); out.date = b.date; }
  if (!partial || "time" in b) { out.time = str(b.time, 20); if (!out.time) errors.push("Pick a time."); }
  if (!partial || "visit_type" in b) out.visit_type = str(b.visit_type, 60) || "In-person inspection";
  if ("status" in b) { if (!STATUSES.includes(b.status)) errors.push("Unknown status."); out.status = b.status; }
  if ("notes" in b) out.notes = str(b.notes, 4000);
  if ("assigned_to" in b) out.assigned_to = b.assigned_to ? Number(b.assigned_to) : null;
  if ("property_id" in b) out.property_id = b.property_id ? Number(b.property_id) : null;
  if ("source" in b) out.source = cleanSource(b.source);
  return { out, errors };
}
api.post("/bookings", auth.requireRight("bookings"), (req, res) => {
  const { out, errors } = validateBookingFields(req.body || {}, false);
  if (errors.length) return res.status(400).json({ error: errors.join(" ") });
  const ref = newRef();
  const r = db.prepare(`INSERT INTO bookings(ref, property_id, name, phone, visit_type, date, time, source, status, notes, assigned_to, origin, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?, 'manual', ?, ?)`).run(ref, out.property_id ?? null, out.name, out.phone, out.visit_type, out.date, out.time,
    out.source || "manual", out.status || "Confirmed", out.notes || "", out.assigned_to ?? null, now(), now());
  audit(req.user, "create", "booking", ref, `${out.name} ${out.date} ${out.time}`);
  res.json({ ok: true, id: r.lastInsertRowid, ref });
});
api.put("/bookings/:id", auth.requireRight("bookings"), (req, res) => {
  const bk = db.prepare("SELECT * FROM bookings WHERE id = ?").get(Number(req.params.id));
  if (!bk) return res.status(404).json({ error: "Booking not found." });
  const { out, errors } = validateBookingFields(req.body || {}, true);
  if (errors.length) return res.status(400).json({ error: errors.join(" ") });
  const keys = Object.keys(out);
  if (!keys.length) return res.json({ ok: true });
  db.prepare(`UPDATE bookings SET ${keys.map(k => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).run(...keys.map(k => out[k]), now(), bk.id);
  const changes = keys.filter(k => String(bk[k] ?? "") !== String(out[k] ?? "")).map(k => k === "notes" ? "notes" : `${k}: ${bk[k] ?? "—"} → ${out[k] ?? "—"}`);
  if (changes.length) audit(req.user, "update", "booking", bk.ref, changes.join("; "));
  res.json({ ok: true });
});
api.delete("/bookings/:id", auth.requireRight("settings"), (req, res) => {
  const bk = db.prepare("SELECT * FROM bookings WHERE id = ?").get(Number(req.params.id));
  if (!bk) return res.status(404).json({ error: "Booking not found." });
  db.prepare("DELETE FROM bookings WHERE id = ?").run(bk.id);
  audit(req.user, "delete", "booking", bk.ref, `${bk.name} ${bk.date} ${bk.time}`);
  res.json({ ok: true });
});

/* ---------- Properties ---------- */
const slugify = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
function uniqueSlug(base, exceptId) {
  let s = slugify(base) || "property", i = 2;
  while (db.prepare("SELECT id FROM properties WHERE slug = ? AND id != ?").get(s, exceptId || 0)) s = `${slugify(base)}-${i++}`;
  return s;
}
function cleanPropertyData(d) {
  const arr = (v, f, max = 60) => (Array.isArray(v) ? v : []).slice(0, max).map(f).filter(Boolean);
  const num = (v, max = 1e13) => Math.max(0, Math.min(max, Number(v) || 0));
  return {
    area: str(d.area, 120), address: str(d.address, 200), mapQuery: str(d.mapQuery, 200),
    price: num(d.price), priceNote: str(d.priceNote, 160),
    specs: arr(d.specs, s => s && (str(s.value, 20) || str(s.label, 30)) ? { value: str(s.value, 20), label: str(s.label, 30) } : null, 8),
    about: arr(d.about, p => str(p, 1500) || null, 10),
    features: arr(d.features, f => str(f, 100) || null),
    details: arr(d.details, x => x && str(x.label, 60) ? { label: str(x.label, 60), value: str(x.value, 120) } : null),
    plans: arr(d.plans, p => p && str(p.name, 60) ? { name: str(p.name, 60), note: str(p.note, 120), type: p.type === "outright" ? "outright" : "instalment",
      discount: num(p.discount, 100), deposit: num(p.deposit, 100), months: Math.round(num(p.months, 240)), premium: num(p.premium, 200) } : null, 8),
    nearby: arr(d.nearby, n => n && str(n.place, 80) ? { place: str(n.place, 80), time: str(n.time, 30) } : null, 20),
    seoTitle: str(d.seoTitle, 120), seoDescription: str(d.seoDescription, 300),
    whatsappGreeting: str(d.whatsappGreeting, 500), bookingEnabled: d.bookingEnabled !== false
  };
}
const photoOut = x => ({ ...x, url: "/uploads/" + x.file, thumbUrl: "/uploads/" + x.thumb });

api.get("/properties", (req, res) => {
  const rows = db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM photos WHERE property_id = p.id AND kind = 'photo') AS photo_count,
    (SELECT thumb FROM photos WHERE property_id = p.id AND kind = 'photo' ORDER BY sort, id LIMIT 1) AS cover,
    (SELECT COUNT(*) FROM bookings WHERE property_id = p.id) AS booking_count
    FROM properties p ORDER BY p.featured DESC, p.updated_at DESC`).all();
  res.json(rows.map(r => { const p = rowToProperty(r); return { id: p.id, slug: p.slug, title: p.title, status: p.status, published: p.published, featured: p.featured,
    area: p.area, price: p.price, updated_at: p.updated_at, photo_count: r.photo_count, booking_count: r.booking_count, cover: r.cover ? "/uploads/" + r.cover : null }; }));
});
api.get("/properties/:id", auth.requireRight("properties"), (req, res) => {
  const p = rowToProperty(db.prepare("SELECT * FROM properties WHERE id = ?").get(Number(req.params.id)));
  if (!p) return res.status(404).json({ error: "Property not found." });
  res.json({ ...p, photos: photosFor(p.id).map(photoOut) });
});
api.post("/properties", auth.requireRight("properties"), (req, res) => {
  const title = str(req.body?.title, 120) || "New property";
  const slug = uniqueSlug(req.body?.slug || title);
  const r = db.prepare("INSERT INTO properties(slug, title, status, published, featured, data, created_at, updated_at) VALUES(?,?, 'For sale', 0, 0, ?, ?, ?)")
    .run(slug, title, JSON.stringify(EMPTY_PROPERTY_DATA), now(), now());
  audit(req.user, "create", "property", r.lastInsertRowid, title);
  res.json({ ok: true, id: r.lastInsertRowid });
});
api.put("/properties/:id", auth.requireRight("properties"), (req, res) => {
  const id = Number(req.params.id);
  const old = rowToProperty(db.prepare("SELECT * FROM properties WHERE id = ?").get(id));
  if (!old) return res.status(404).json({ error: "Property not found." });
  const b = req.body || {};
  const title = str(b.title, 120);
  if (!title) return res.status(400).json({ error: "Title is required." });
  const slug = slugify(b.slug || title);
  if (!slug) return res.status(400).json({ error: "Web address (slug) is required." });
  if (db.prepare("SELECT id FROM properties WHERE slug = ? AND id != ?").get(slug, id)) return res.status(400).json({ error: `The web address "${slug}" is already used by another property.` });
  const data = cleanPropertyData(b);
  const featured = !!b.featured;
  if (featured) db.prepare("UPDATE properties SET featured = 0 WHERE id != ?").run(id);
  db.prepare("UPDATE properties SET slug = ?, title = ?, status = ?, published = ?, featured = ?, data = ?, updated_at = ? WHERE id = ?")
    .run(slug, title, str(b.status, 40) || "For sale", b.published ? 1 : 0, featured ? 1 : 0, JSON.stringify(data), now(), id);
  const changed = [];
  if (old.title !== title) changed.push(`title → ${title}`);
  if (old.published !== !!b.published) changed.push(b.published ? "published" : "unpublished");
  if (old.status !== b.status) changed.push(`status → ${b.status}`);
  if (old.price !== data.price) changed.push(`price ${naira(old.price)} → ${naira(data.price)}`);
  if (old.slug !== slug) changed.push(`address /p/${slug}`);
  audit(req.user, "update", "property", id, changed.join("; ") || "content edited");
  res.json({ ok: true, slug });
});
api.post("/properties/:id/duplicate", auth.requireRight("properties"), (req, res) => {
  const src = db.prepare("SELECT * FROM properties WHERE id = ?").get(Number(req.params.id));
  if (!src) return res.status(404).json({ error: "Property not found." });
  const title = src.title + " (copy)";
  const r = db.prepare("INSERT INTO properties(slug, title, status, published, featured, data, created_at, updated_at) VALUES(?,?,?,0,0,?,?,?)")
    .run(uniqueSlug(src.slug + "-copy"), title, src.status, src.data, now(), now());
  audit(req.user, "duplicate", "property", r.lastInsertRowid, `from ${src.title}`);
  res.json({ ok: true, id: r.lastInsertRowid });
});
api.delete("/properties/:id", auth.requireRight("properties"), (req, res) => {
  const id = Number(req.params.id);
  const p = db.prepare("SELECT * FROM properties WHERE id = ?").get(id);
  if (!p) return res.status(404).json({ error: "Property not found." });
  for (const ph of photosFor(id)) removeFiles(ph);
  db.prepare("DELETE FROM properties WHERE id = ?").run(id);
  audit(req.user, "delete", "property", id, p.title);
  res.json({ ok: true });
});

/* ---------- Photos ---------- */
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 30 },
  fileFilter: (req, f, cb) => cb(null, /^image\/(jpeg|png|webp|gif|avif|heic|heif|tiff)$/.test(f.mimetype)) });
function removeFiles(ph) {
  for (const f of [ph.file, ph.thumb]) { try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(f))); } catch {} }
}
api.post("/properties/:id/photos", auth.requireRight("properties"), upload.array("files", 30), wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare("SELECT id FROM properties WHERE id = ?").get(id)) return res.status(404).json({ error: "Property not found." });
  const kind = req.query.kind === "floorplan" ? "floorplan" : "photo";
  if (!req.files?.length) return res.status(400).json({ error: "No images received. Use JPG, PNG or WebP files." });
  let sort = db.prepare("SELECT COALESCE(MAX(sort), 0) AS s FROM photos WHERE property_id = ? AND kind = ?").get(id, kind).s;
  const added = [], failed = [];
  for (const f of req.files) {
    try {
      const base = crypto.randomBytes(10).toString("hex");
      const img = sharp(f.buffer, { failOn: "none" }).rotate();
      const big = await img.clone().resize({ width: kind === "floorplan" ? 2000 : 1600, height: 1600, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: kind === "floorplan" ? 85 : 78, mozjpeg: true }).toBuffer({ resolveWithObject: true });
      const small = await img.clone().resize({ width: 480, height: 360, fit: "cover" }).jpeg({ quality: 70, mozjpeg: true }).toBuffer();
      fs.writeFileSync(path.join(UPLOAD_DIR, base + ".jpg"), big.data);
      fs.writeFileSync(path.join(UPLOAD_DIR, base + "_t.jpg"), small);
      const label = str(path.parse(f.originalname).name.replace(/[-_]+/g, " ").replace(/\b(img|dsc|photo|whatsapp image)\b.*$/i, "").trim(), 80);
      const r = db.prepare("INSERT INTO photos(property_id, kind, file, thumb, label, width, height, bytes, sort, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
        .run(id, kind, base + ".jpg", base + "_t.jpg", kind === "floorplan" ? (label || "Floor plan") : label, big.info.width, big.info.height, big.data.length, ++sort, now());
      added.push(r.lastInsertRowid);
    } catch (e) { failed.push(f.originalname); }
  }
  db.prepare("UPDATE properties SET updated_at = ? WHERE id = ?").run(now(), id);
  audit(req.user, "upload", "photos", id, `${added.length} ${kind}(s)${failed.length ? `, failed: ${failed.join(", ")}` : ""}`);
  res.json({ ok: true, added: added.length, failed });
}));
api.put("/properties/:id/photos/order", auth.requireRight("properties"), (req, res) => {
  const ids = (req.body?.ids || []).map(Number);
  const st = db.prepare("UPDATE photos SET sort = ? WHERE id = ? AND property_id = ?");
  ids.forEach((pid, i) => st.run(i + 1, pid, Number(req.params.id)));
  res.json({ ok: true });
});
api.put("/photos/:id", auth.requireRight("properties"), (req, res) => {
  db.prepare("UPDATE photos SET label = ? WHERE id = ?").run(str(req.body?.label, 80), Number(req.params.id));
  res.json({ ok: true });
});
api.delete("/photos/:id", auth.requireRight("properties"), (req, res) => {
  const ph = db.prepare("SELECT * FROM photos WHERE id = ?").get(Number(req.params.id));
  if (!ph) return res.status(404).json({ error: "Photo not found." });
  removeFiles(ph);
  db.prepare("DELETE FROM photos WHERE id = ?").run(ph.id);
  audit(req.user, "delete", "photo", ph.property_id, ph.label || ph.file);
  res.json({ ok: true });
});

/* ---------- Campaign links ---------- */
api.get("/campaigns", auth.requireRight("campaigns"), (req, res) => {
  const rows = db.prepare(`SELECT c.*, p.title AS property, p.slug AS property_slug,
    (SELECT COUNT(DISTINCT visitor) FROM events e WHERE e.source = c.source AND e.event = 'page_view') AS visitors,
    (SELECT COUNT(*) FROM events e WHERE e.source = c.source AND e.event = 'whatsapp_click') AS whatsapp,
    (SELECT COUNT(*) FROM events e WHERE e.source = c.source AND e.event = 'call_click') AS calls,
    (SELECT COUNT(*) FROM bookings b WHERE b.source = c.source) AS bookings
    FROM campaigns c LEFT JOIN properties p ON p.id = c.property_id ORDER BY c.created_at DESC`).all();
  res.json(rows);
});
function campaignFields(b) {
  const name = str(b.name, 80);
  const source = cleanSource(b.source || name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
  if (!name) throw Object.assign(new Error("Campaign name is required."), { status: 400 });
  return { name, source, channel: str(b.channel, 40), property_id: b.property_id ? Number(b.property_id) : null, open_booking: b.open_booking ? 1 : 0, notes: str(b.notes, 1000) };
}
api.post("/campaigns", auth.requireRight("campaigns"), (req, res) => {
  const c = campaignFields(req.body || {});
  if (db.prepare("SELECT id FROM campaigns WHERE source = ?").get(c.source)) return res.status(400).json({ error: `The tracking code "${c.source}" is already used.` });
  const r = db.prepare("INSERT INTO campaigns(name, source, channel, property_id, open_booking, notes, created_at) VALUES(?,?,?,?,?,?,?)")
    .run(c.name, c.source, c.channel, c.property_id, c.open_booking, c.notes, now());
  audit(req.user, "create", "campaign", r.lastInsertRowid, `${c.name} (${c.source})`);
  res.json({ ok: true, id: r.lastInsertRowid });
});
api.put("/campaigns/:id", auth.requireRight("campaigns"), (req, res) => {
  const c = campaignFields(req.body || {});
  if (db.prepare("SELECT id FROM campaigns WHERE source = ? AND id != ?").get(c.source, Number(req.params.id))) return res.status(400).json({ error: `The tracking code "${c.source}" is already used.` });
  db.prepare("UPDATE campaigns SET name = ?, source = ?, channel = ?, property_id = ?, open_booking = ?, notes = ? WHERE id = ?")
    .run(c.name, c.source, c.channel, c.property_id, c.open_booking, c.notes, Number(req.params.id));
  audit(req.user, "update", "campaign", req.params.id, c.name);
  res.json({ ok: true });
});
api.delete("/campaigns/:id", auth.requireRight("campaigns"), (req, res) => {
  const c = db.prepare("SELECT * FROM campaigns WHERE id = ?").get(Number(req.params.id));
  if (!c) return res.status(404).json({ error: "Campaign not found." });
  db.prepare("DELETE FROM campaigns WHERE id = ?").run(c.id);
  audit(req.user, "delete", "campaign", c.id, c.name);
  res.json({ ok: true });
});

/* ---------- Settings ---------- */
api.get("/settings", auth.requireRight("settings"), (req, res) => {
  const s = getSettings();
  s.notifications = { ...s.notifications, hasPass: !!s.notifications.smtpPass, smtpPass: "" };
  res.json(s);
});
api.put("/settings/:section", auth.requireRight("settings"), (req, res) => {
  const section = req.params.section;
  if (!DEFAULT_SETTINGS[section]) return res.status(404).json({ error: "Unknown settings section." });
  const current = getSettings()[section], b = req.body || {}, next = {};
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS[section])) {
    const v = k in b ? b[k] : current[k];
    if (typeof def === "boolean") next[k] = !!v;
    else if (typeof def === "number") next[k] = Math.max(0, Number(v) || 0);
    else if (Array.isArray(def)) next[k] = (Array.isArray(v) ? v : []).map(x => typeof def[0] === "number" ? Number(x) : str(x, 200)).filter(x => x !== "" && !Number.isNaN(x));
    else next[k] = str(v, 2000);
  }
  if (section === "notifications" && !b.smtpPass && !b.clearPass) next.smtpPass = current.smtpPass;
  if (section === "booking") {
    if (!next.slots.length) return res.status(400).json({ error: "Add at least one viewing time." });
    if (!next.days.length) return res.status(400).json({ error: "Choose at least one viewing day." });
    if (!next.visitTypes.length) return res.status(400).json({ error: "Add at least one viewing type." });
    next.capacity = Math.max(1, next.capacity);
    next.blocked = next.blocked.filter(isYMD).sort();
  }
  if (section === "contact") next.whatsapp = next.whatsapp.replace(/\D/g, "");
  saveSettings(section, next);
  audit(req.user, "update", "settings", section);
  res.json({ ok: true });
});
api.post("/settings/test-email", auth.requireRight("settings"), wrap(async (req, res) => {
  const n = getSettings().notifications;
  if (!n.smtpHost || !n.to) return res.status(400).json({ error: "Save the email server and recipient first." });
  try {
    await mailer(n).sendMail({ from: n.from || n.smtpUser, to: n.to, subject: "Test email from your property back office", text: "Booking alerts are working." });
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: "Sending failed: " + e.message }); }
}));

/* ---------- Demo data (admins only) ---------- */
// Same data as `npm run demo:add`, for hosts without a command line (e.g. Render's free plan)
let demoBusy = false;
api.get("/demo", auth.requireRight("settings"), (req, res) => res.json({ loaded: require("./scripts/demo-data").hasDemo() }));
api.post("/demo", auth.requireRight("settings"), wrap(async (req, res) => {
  if (demoBusy) return res.status(409).json({ error: "Already working on it. Please wait a moment." });
  demoBusy = true;
  try {
    const r = await require("./scripts/demo-data").addDemo();
    if (r.already) return res.status(400).json({ error: "Demo data is already loaded." });
    audit(req.user, "load", "demo data", null, `${r.bookings} bookings, ${r.events} events`);
    res.json({ ok: true, password: r.password, bookings: r.bookings, events: r.events });
  } finally { demoBusy = false; }
}));
api.delete("/demo", auth.requireRight("settings"), (req, res) => {
  const r = require("./scripts/demo-data").clearDemo();
  audit(req.user, "remove", "demo data", null, Object.entries(r).map(([k, v]) => `${v} ${k}`).join(", "));
  res.json({ ok: true, removed: r });
});

/* ---------- Users ---------- */
api.get("/users", auth.requireRight("users"), (req, res) =>
  res.json(db.prepare("SELECT id, name, email, role, active, created_at, last_login FROM users ORDER BY name").all()));
api.get("/team", (req, res) => res.json(db.prepare("SELECT id, name FROM users WHERE active = 1 ORDER BY name").all()));
api.post("/users", auth.requireRight("users"), (req, res) => {
  const { name, email, role, password } = req.body || {};
  if (str(name).length < 2 || !/^\S+@\S+\.\S+$/.test(email || "")) return res.status(400).json({ error: "Enter a name and a valid email." });
  if (String(password || "").length < 8) return res.status(400).json({ error: "Password must be at least 8 characters." });
  if (!auth.ROLE_RIGHTS[role]) return res.status(400).json({ error: "Choose a role." });
  const em = String(email).toLowerCase().trim();
  if (db.prepare("SELECT id FROM users WHERE email = ?").get(em)) return res.status(400).json({ error: "That email already has an account." });
  const r = db.prepare("INSERT INTO users(name, email, pass_hash, role, created_at) VALUES(?,?,?,?,?)").run(str(name, 80), em, auth.hashPassword(password), role, now());
  audit(req.user, "create", "user", r.lastInsertRowid, `${name} (${role})`);
  res.json({ ok: true });
});
api.put("/users/:id", auth.requireRight("users"), (req, res) => {
  const id = Number(req.params.id), u = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  if (!u) return res.status(404).json({ error: "User not found." });
  const b = req.body || {};
  const role = auth.ROLE_RIGHTS[b.role] ? b.role : u.role;
  const active = "active" in b ? (b.active ? 1 : 0) : u.active;
  if (id === req.user.id && (role !== "admin" || !active)) return res.status(400).json({ error: "You can't remove your own admin access." });
  if (b.password && String(b.password).length < 8) return res.status(400).json({ error: "Password must be at least 8 characters." });
  db.prepare("UPDATE users SET name = ?, role = ?, active = ? WHERE id = ?").run(str(b.name, 80) || u.name, role, active, id);
  if (b.password) {
    db.prepare("UPDATE users SET pass_hash = ? WHERE id = ?").run(auth.hashPassword(b.password), id);
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
  }
  if (!active) db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
  audit(req.user, "update", "user", id, `${u.name}: role ${role}, ${active ? "active" : "disabled"}${b.password ? ", password reset" : ""}`);
  res.json({ ok: true });
});
api.delete("/users/:id", auth.requireRight("users"), (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: "You can't delete your own account." });
  const u = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  if (!u) return res.status(404).json({ error: "User not found." });
  db.prepare("DELETE FROM users WHERE id = ?").run(id);
  audit(req.user, "delete", "user", id, u.name);
  res.json({ ok: true });
});

/* ---------- Activity log ---------- */
api.get("/audit", auth.requireRight("audit"), (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1), size = 50;
  const where = req.query.entity ? "WHERE entity = ?" : "", args = req.query.entity ? [str(req.query.entity, 30)] : [];
  const total = db.prepare(`SELECT COUNT(*) AS n FROM audit ${where}`).get(...args).n;
  res.json({ total, page, size, rows: db.prepare(`SELECT * FROM audit ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, size, (page - 1) * size) });
});

app.use("/api/admin", api);

/* ---------- Errors ---------- */
app.use((err, req, res, next) => {
  const status = err.status || (err.code === "LIMIT_FILE_SIZE" ? 400 : 500);
  if (status === 500) console.error(err);
  const msg = err.code === "LIMIT_FILE_SIZE" ? "One of the images is over 25 MB." : status === 500 ? "Something went wrong. Please try again." : err.message;
  if (req.path.startsWith("/api/")) return res.status(status).json({ error: msg });
  res.status(status).type("text").send(msg);
});

app.listen(PORT, () => {
  console.log(`Site:        http://localhost:${PORT}`);
  console.log(`Back office: http://localhost:${PORT}/admin`);
  if (userCount() === 0) console.log("No accounts yet: open the back office to create the first admin.");
});
