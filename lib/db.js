// SQLite storage (built into Node 22.13+). One file: data/site.db
const path = require("path");
const fs = require("fs");
const { DatabaseSync } = require("node:sqlite");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, "site.db"));
db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS properties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'For sale',
  published INTEGER NOT NULL DEFAULT 0,
  featured INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'photo',          -- photo | floorplan
  file TEXT NOT NULL,
  thumb TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  width INTEGER, height INTEGER, bytes INTEGER,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT UNIQUE NOT NULL,
  property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  visit_type TEXT NOT NULL,
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'direct',
  status TEXT NOT NULL DEFAULT 'New',          -- New | Confirmed | Completed | No-show | Cancelled
  notes TEXT NOT NULL DEFAULT '',
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
  origin TEXT NOT NULL DEFAULT 'website',      -- website | manual
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS bookings_date ON bookings(date, time);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  event TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'direct',
  property_id INTEGER,
  visitor TEXT,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS events_ts ON events(ts);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  pass_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'sales',          -- admin | editor | sales
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  last_login TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  source TEXT UNIQUE NOT NULL,
  channel TEXT NOT NULL DEFAULT '',
  property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
  open_booking INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  user_id INTEGER,
  user_name TEXT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  detail TEXT
);
`);

/* ---------------- Settings with defaults ---------------- */
const DEFAULT_SETTINGS = {
  company: {
    name: "Leye Adepoju & Co.",
    tagline: "Estate Surveyors & Valuers, Arbitrators, Town & Country Planners and Project Managers",
    rc: "",
    address: "Tangerine House, Block 114, Plot 8, Akinogun Road, by Oniru Market Road, Lekki Phase 1, Lagos",
    privacyEmail: "leyeadepoju2011@gmail.com",
    privacyNotice: "We collect your name and phone number only to arrange your viewing and follow up on your enquiry, in line with the Nigeria Data Protection Act 2023. To have your data deleted, contact {privacyEmail}.",
    disclaimer: "Prices and availability may change without notice. Images may be artist's impressions."
  },
  contact: {
    callNumber: "+2348033712526",
    callDisplay: "0803 371 2526",
    otherPhones: "0809 056 2979, 0803 301 6834",
    email: "leyeadepoju2011@gmail.com",
    otherEmails: "leyeadepoju2002@yahoo.com",
    whatsapp: "2348033712526",
    whatsappGreeting: "Hi, I'm interested in the {title} in {area} ({price}). Please send me more information."
  },
  booking: {
    enabled: true,
    days: [1, 2, 3, 4, 5, 6],                    // 0 = Sunday
    slots: ["10:00 AM", "12:00 PM", "2:00 PM", "4:00 PM"],
    capacity: 2,                                  // bookings allowed per time slot
    leadDays: 1,                                  // earliest = today + leadDays
    windowDays: 60,                               // latest = today + windowDays
    blocked: ["2026-12-25", "2026-12-26", "2027-01-01"],
    visitTypes: ["In-person inspection", "Video call tour"],
    intro: "We'll call you to confirm, usually within an hour (Mon–Sat, 9am–6pm).",
    successText: "We'll call {phone} to confirm your viewing."
  },
  notifications: {
    emailEnabled: false,
    to: "",
    smtpHost: "", smtpPort: 587, smtpSecure: false, smtpUser: "", smtpPass: "", from: ""
  },
  home: {
    heroEyebrow: "Estate Surveyors & Valuers · Lekki Phase 1, Lagos",
    heroTitle: "Property advice\nyou can build on.",
    heroText: "Valuation, sales and lettings, town planning, arbitration and project management, handled by one experienced Lagos firm.",
    services: [
      "Valuation | Independent, reasoned valuations for sale and purchase, mortgage, insurance, probate and company accounts.",
      "Sales & lettings | We market homes, offices and land, arrange viewings, negotiate and see the paperwork through.",
      "Estate management | Rent collection, tenant care, maintenance and clear reporting for landlords and investors.",
      "Town & country planning | Planning advice, layouts and approvals, so your land is used well and lawfully.",
      "Project management | Budgets, contractors and timelines kept on track from first drawing to handover.",
      "Arbitration | Fair, informed resolution of property disputes between landlords, tenants, partners and families."
    ].join("\n"),
    approach: [
      "Tell us what you need | A short call or visit to understand the property, your goals and your timeline.",
      "We inspect and research | We visit, measure and study the market, title and planning position.",
      "Clear advice in writing | You get a plain report with our recommendation and the numbers behind it.",
      "We see it through | From marketing to negotiation, approvals or site meetings, we stay with you to the end."
    ].join("\n"),
    aboutTitle: "A firm built on trust and careful work.",
    about: "Leye Adepoju & Co. is a firm of Estate Surveyors & Valuers, Arbitrators, Town & Country Planners and Project Managers, working from Tangerine House in Lekki Phase 1, Lagos.\n\nWe help individuals, families, companies and institutions buy, sell, let, value, plan and develop property with confidence, with independent advice at every step.",
    contactTitle: "Let's talk about your property."
  },
  site: {
    announcementEnabled: false,
    announcement: "",
    gaId: "",
    maintenance: false,
    maintenanceText: "This page is being updated. Please check back shortly or call us."
  }
};

function getSettings() {
  const out = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  for (const row of db.prepare("SELECT key, value FROM settings").all()) {
    try { out[row.key] = { ...(out[row.key] || {}), ...JSON.parse(row.value) }; } catch {}
  }
  return out;
}
function saveSettings(section, value) {
  db.prepare("INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(section, JSON.stringify(value));
}

/* ---------------- Property defaults & seed ---------------- */
const EMPTY_PROPERTY_DATA = {
  area: "", address: "", mapQuery: "",
  price: 0, priceNote: "",
  specs: [], about: [], features: [], details: [], plans: [], nearby: [],
  seoTitle: "", seoDescription: "", whatsappGreeting: "", bookingEnabled: true
};

const now = () => new Date().toISOString();

function seed() {
  const count = db.prepare("SELECT COUNT(*) AS n FROM properties").get().n;
  if (count) return;
  const data = {
    area: "Lekki Phase 1, Lagos",
    address: "Admiralty Way, Lekki Phase 1, Lagos",
    mapQuery: "Admiralty Way, Lekki Phase 1, Lagos",
    price: 120000000,
    priceNote: "Flexible payment options available",
    specs: [{ value: "3", label: "Bedrooms" }, { value: "3", label: "Bathrooms" }, { value: "165", label: "Sqm" }, { value: "2", label: "Parking" }],
    about: [
      "A bright 3-bedroom apartment on the 4th floor of a newly completed 6-storey building, two minutes from Admiralty Way.",
      "Every bedroom is en-suite, the kitchen is fully fitted, and there is a boys' quarters (BQ) with its own entrance. The building has 24-hour power and security."
    ],
    features: ["All bedrooms en-suite", "Guest toilet", "Fitted kitchen", "Boys' quarters (BQ)", "24/7 power (inverter + generator)", "Treated water", "24-hour security & CCTV", "Elevator", "2 parking spaces", "Fibre internet ready"],
    details: [
      { label: "Property type", value: "Apartment (4th floor)" }, { label: "Title", value: "Governor's Consent" },
      { label: "Completion", value: "Ready to move in" }, { label: "Service charge", value: "₦1,500,000 / year" }
    ],
    plans: [
      { name: "Outright payment", note: "5% discount", type: "outright", discount: 5 },
      { name: "6 months", note: "40% deposit, no interest", type: "instalment", deposit: 40, months: 6, premium: 0 },
      { name: "12 months", note: "30% deposit, 10% premium", type: "instalment", deposit: 30, months: 12, premium: 10 }
    ],
    nearby: [{ place: "Lekki Toll Gate", time: "5 mins" }, { place: "Victoria Island", time: "15 mins" }, { place: "Shopping mall", time: "7 mins" }, { place: "Schools", time: "5–10 mins" }, { place: "Airport", time: "45 mins" }],
    seoTitle: "", seoDescription: "3-bedroom apartment for sale in Lekki Phase 1, Lagos. Flexible payment options. Book a viewing today.",
    whatsappGreeting: "", bookingEnabled: true
  };
  db.prepare("INSERT INTO properties(slug, title, status, published, featured, data, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?)")
    .run("lekki-3-bedroom", "3-Bedroom Apartment", "For sale", 1, 1, JSON.stringify(data), now(), now());
}
seed();

/* ---------------- Helpers ---------------- */
function audit(user, action, entity, entityId, detail) {
  db.prepare("INSERT INTO audit(ts, user_id, user_name, action, entity, entity_id, detail) VALUES(?,?,?,?,?,?,?)")
    .run(now(), user?.id ?? null, user?.name ?? "system", action, entity ?? null, entityId == null ? null : String(entityId), detail ? String(detail).slice(0, 1000) : null);
}

function rowToProperty(r) {
  if (!r) return null;
  let data = {};
  try { data = JSON.parse(r.data); } catch {}
  return { id: r.id, slug: r.slug, title: r.title, status: r.status, published: !!r.published, featured: !!r.featured,
    created_at: r.created_at, updated_at: r.updated_at, ...EMPTY_PROPERTY_DATA, ...data };
}

function photosFor(propertyId) {
  return db.prepare("SELECT * FROM photos WHERE property_id = ? ORDER BY kind, sort, id").all(propertyId);
}

module.exports = { db, now, getSettings, saveSettings, DEFAULT_SETTINGS, EMPTY_PROPERTY_DATA, audit, rowToProperty, photosFor, DATA_DIR };
