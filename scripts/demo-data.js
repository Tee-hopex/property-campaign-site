// Demo data for trying out the site and back office.
//
//   npm run demo:add     fill the database with realistic sample data
//   npm run demo:clear   remove every piece of demo data again
//   or, on a live site: Back office → Settings → Website → Demo data (admins only)
//
// Everything added is tagged so "clear" removes only demo data:
//   bookings → origin 'demo' · events → detail 'demo' · campaigns → notes start with '[demo]'
//   users → emails ending @demo.local · photos → files starting 'demo_' · properties → slug starting 'demo-'
// Your own account, the main property's text and anything you created yourself are never touched,
// except that "add" fills the main property's photos if it has none.
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const sharp = require("sharp");
const { db, now, getSettings, saveSettings, rowToProperty } = require("../lib/db");
const { hashPassword } = require("../lib/auth");

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, "..", "public", "uploads");
// Set by whoever calls add()/clear(): the command line below, or the back office button (server.js)
let live = false;
let log = console.log;

/* ---------------- helpers ---------------- */
let seed = 20261214;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }; // repeatable randomness
const pick = a => a[Math.floor(rnd() * a.length)];
const chance = p => rnd() < p;
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const lagosToday = () => new Date(Date.now() + 3600e3).toISOString().slice(0, 10);
const addDays = (ymd, n) => { const d = new Date(ymd + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dow = ymd => new Date(ymd + "T00:00:00Z").getUTCDay();
// a moment on a Lagos-local day, weighted towards daytime and evening, as ISO UTC
const momentOn = ymd => {
  const hour = pick([7, 8, 9, 10, 11, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 20, 21, 21, 22, 23]);
  return new Date(`${ymd}T${String(hour).padStart(2, "0")}:${String(int(0, 59)).padStart(2, "0")}:${String(int(0, 59)).padStart(2, "0")}+01:00`).toISOString();
};
const ref = () => { const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let r = "BK-"; for (let i = 0; i < 6; i++) r += a[int(0, a.length - 1)]; return r; };
const visitorId = () => "demo" + crypto.randomBytes(6).toString("hex");

const FIRST = ["Adaeze", "Chinedu", "Tunde", "Folake", "Emeka", "Ngozi", "Babajide", "Aisha", "Ibrahim", "Kemi", "Oluwaseun", "Chiamaka", "Yusuf", "Funmilayo", "Obinna", "Zainab", "Segun", "Ifeoma", "Musa", "Temitope", "Uche", "Halima", "Kunle", "Amaka", "Bolaji", "Nkechi", "Tobi", "Hauwa", "Damilola", "Ikenna", "Bisola", "Femi", "Ebere", "Sadiq", "Yetunde", "Kelechi"];
const LAST = ["Okafor", "Adeyemi", "Balogun", "Eze", "Ogunleye", "Nwosu", "Abubakar", "Okonkwo", "Adebayo", "Ibekwe", "Lawal", "Olawale", "Chukwu", "Bello", "Ajayi", "Nnamdi", "Salami", "Obi", "Akinola", "Danjuma", "Uzor", "Afolabi"];
const PREFIX = ["803", "806", "813", "816", "703", "706", "903", "906", "810", "814", "805", "807", "802", "808", "701", "902", "809", "817"];
const phone = () => "+234" + pick(PREFIX) + String(int(1000000, 9999999));
const NOTES_PAST = ["Liked the kitchen. Asking about the 12-month plan.", "Came with spouse. Will decide after Christmas.", "Budget is a bit lower; offered the 2-bed alternative.", "Very interested. Sent payment plan on WhatsApp.", "Asked for the title documents. Shared copies.", "Wants a ground-floor unit if one comes up.", "Diaspora buyer, brother attended on his behalf.", "Comparing with a property in Ikate.", "Paid commitment fee of ₦5M.", "Didn't pick calls on the day."];
const NOTES_FUTURE = ["Called to confirm. Coming with an agent.", "Prefers a video call on WhatsApp.", "Asked about parking for 3 cars.", "First-time buyer, wants to discuss mortgage options.", "Will bring his lawyer.", ""];

/* ---------------- photos ---------------- */
const ROOMS = [
  ["Building exterior", ["#c9d6df", "#7d8f99"]], ["Living room", ["#efe6da", "#b9a58c"]], ["Kitchen", ["#f2f0eb", "#a9a49a"]],
  ["Master bedroom", ["#ebe3d6", "#9f8f7a"]], ["Bathroom", ["#e8eef0", "#97a7ad"]], ["Second bedroom", ["#e9e4dc", "#a39886"]],
  ["Balcony view", ["#d8e4ea", "#7f97a3"]], ["Rooftop pool", ["#d3e6ec", "#6f97a6"]]
];
async function makeImage(label, [c1, c2], w, h, small) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <rect x="${w * 0.08}" y="${h * 0.62}" width="${w * 0.84}" height="${h * 0.3}" fill="#000" opacity=".06"/>
    <rect x="${w * 0.64}" y="${h * 0.08}" width="${w * 0.26}" height="${h * 0.24}" fill="#fff" opacity=".35"/>
    <text x="50%" y="46%" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${small ? 34 : 88}" font-weight="700" fill="#222" opacity=".8">${label}</text>
    <text x="50%" y="${small ? 62 : 56}%" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${small ? 18 : 38}" fill="#333" opacity=".6">Sample photo</text></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: small ? 70 : 80, mozjpeg: true }).toBuffer();
}
async function makeFloorPlan() {
  const w = 2000, h = 1300, s = "#222";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#fff"/>
    <g fill="none" stroke="${s}" stroke-width="10"><rect x="100" y="100" width="1800" height="1100"/>
    <line x1="800" y1="100" x2="800" y2="1200"/><line x1="100" y1="650" x2="800" y2="650"/><line x1="1350" y1="100" x2="1350" y2="700"/>
    <line x1="800" y1="700" x2="1900" y2="700"/><line x1="1350" y1="700" x2="1350" y2="1200"/></g>
    <g font-family="Arial" font-size="44" fill="#333" text-anchor="middle">
    <text x="450" y="390">Living / dining</text><text x="450" y="940">Kitchen</text><text x="1075" y="410">Master bedroom</text>
    <text x="1625" y="410">Bedroom 2</text><text x="1075" y="960">Bedroom 3</text><text x="1625" y="960">Bathrooms</text></g>
    <text x="1000" y="1265" font-family="Arial" font-size="32" fill="#888" text-anchor="middle">Sample floor plan · 165 sqm</text></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer();
}
async function addPhotos(propertyId, rooms) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  let sort = 0;
  for (const [label, colours] of rooms) {
    const base = "demo_" + crypto.randomBytes(8).toString("hex");
    const big = await makeImage(label, colours, 1600, 1200, false), small = await makeImage(label, colours, 480, 360, true);
    fs.writeFileSync(path.join(UPLOAD_DIR, base + ".jpg"), big);
    fs.writeFileSync(path.join(UPLOAD_DIR, base + "_t.jpg"), small);
    db.prepare("INSERT INTO photos(property_id, kind, file, thumb, label, width, height, bytes, sort, created_at) VALUES(?, 'photo', ?, ?, ?, 1600, 1200, ?, ?, ?)")
      .run(propertyId, base + ".jpg", base + "_t.jpg", label, big.length, ++sort, now());
  }
}

/* ---------------- add ---------------- */
const hasDemo = () => db.prepare("SELECT COUNT(*) n FROM bookings WHERE origin = 'demo'").get().n > 0;

async function add() {
  if (hasDemo()) {
    log("Demo data is already there. Remove it first if you want fresh data.");
    return { already: true };
  }
  seed = 20261214;
  const settings = getSettings();
  const slots = settings.booking.slots, days = settings.booking.days, types = settings.booking.visitTypes;
  const today = lagosToday();

  // Main property: give it photos and a floor plan if it has none
  const main = db.prepare("SELECT * FROM properties WHERE published = 1 ORDER BY featured DESC, id LIMIT 1").get();
  if (!main) throw new Error("No published property found.");
  if (!db.prepare("SELECT COUNT(*) n FROM photos WHERE property_id = ?").get(main.id).n) {
    await addPhotos(main.id, ROOMS);
    const fp = await makeFloorPlan(), base = "demo_" + crypto.randomBytes(8).toString("hex");
    fs.writeFileSync(path.join(UPLOAD_DIR, base + ".jpg"), fp);
    fs.writeFileSync(path.join(UPLOAD_DIR, base + "_t.jpg"), await sharp(fp).resize(480, 360, { fit: "cover" }).jpeg({ quality: 70 }).toBuffer());
    db.prepare("INSERT INTO photos(property_id, kind, file, thumb, label, width, height, bytes, sort, created_at) VALUES(?, 'floorplan', ?, ?, 'Floor plan', 2000, 1300, ?, 1, ?)")
      .run(main.id, base + ".jpg", base + "_t.jpg", fp.length, now());
    log(`Added 8 photos and a floor plan to "${main.title}".`);
  }

  // A second property, left as a draft, to show how several properties look
  const draftData = {
    area: "Ikate, Lekki, Lagos", address: "Ikate Elegushi, Lekki, Lagos", mapQuery: "Ikate Elegushi, Lekki, Lagos",
    price: 185000000, priceNote: "Off-plan price: completion Q3 2027",
    specs: [{ value: "4", label: "Bedrooms" }, { value: "5", label: "Bathrooms" }, { value: "290", label: "Sqm" }, { value: "3", label: "Parking" }],
    about: ["A 4-bedroom terrace duplex with a private family lounge, a rooftop terrace and a room for live-in staff, in a gated estate of 12 homes."],
    features: ["All rooms en-suite", "Family lounge", "Rooftop terrace", "BQ", "Gated estate", "Solar-ready"],
    details: [{ label: "Title", value: "C of O" }, { label: "Completion", value: "Q3 2027" }],
    plans: [{ name: "Outright payment", note: "7% discount", type: "outright", discount: 7, deposit: 0, months: 0, premium: 0 },
      { name: "18 months", note: "30% deposit", type: "instalment", deposit: 30, months: 18, premium: 12, discount: 0 }],
    nearby: [{ place: "Lekki Phase 1", time: "10 mins" }, { place: "Victoria Island", time: "20 mins" }],
    seoTitle: "", seoDescription: "", whatsappGreeting: "", bookingEnabled: true
  };
  const d2 = db.prepare("INSERT INTO properties(slug, title, status, published, featured, data, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?)")
    .run("demo-4-bedroom-terrace-ikate", "4-Bedroom Terrace Duplex", "Coming soon", 0, 0, JSON.stringify(draftData), now(), now());
  await addPhotos(d2.lastInsertRowid, [ROOMS[0], ROOMS[1], ROOMS[3]]);
  log('Added a draft property: "4-Bedroom Terrace Duplex" (not public).');

  // A few published sample listings, so the properties page has something to filter
  const base = { address: "", mapQuery: "", features: [], details: [], plans: [], nearby: [], seoTitle: "", seoDescription: "", whatsappGreeting: "", bookingEnabled: true };
  const LISTINGS = [
    ["demo-5-bedroom-detached-ikoyi", "5-Bedroom Detached Duplex", "For sale", { area: "Ikoyi, Lagos", price: 650000000, priceNote: "Governor's Consent",
      specs: [{ value: "5", label: "Bedrooms" }, { value: "6", label: "Bathrooms" }, { value: "520", label: "Sqm" }, { value: "4", label: "Parking" }],
      about: ["A detached family home on a quiet close in Old Ikoyi, with a pool, a cinema room and a two-room staff quarters."] },
      [["Front view", ["#d9e2d4", "#7f9a78"]], ["Living room", ["#efe6da", "#b9a58c"]], ["Pool", ["#d3e6ec", "#6f97a6"]], ["Master bedroom", ["#ebe3d6", "#9f8f7a"]]], 3],
    ["demo-2-bedroom-apartment-yaba", "2-Bedroom Apartment", "For rent", { area: "Yaba, Lagos", price: 4500000, priceNote: "Per year, plus service charge",
      specs: [{ value: "2", label: "Bedrooms" }, { value: "2", label: "Bathrooms" }, { value: "95", label: "Sqm" }, { value: "1", label: "Parking" }],
      about: ["A newly renovated 2-bedroom flat close to the University of Lagos, with prepaid meter, water treatment and 24-hour security."] },
      [["Building", ["#e3dccf", "#a08f73"]], ["Living room", ["#f0e9df", "#bba98f"]], ["Kitchen", ["#f2f0eb", "#a9a49a"]]], 6],
    ["demo-serviced-plot-ibeju-lekki", "Serviced Plot of Land", "For sale", { area: "Ibeju-Lekki, Lagos", price: 25000000, priceNote: "600 sqm · C of O · Pay over 12 months",
      specs: [{ value: "600", label: "Sqm" }, { value: "C of O", label: "Title" }],
      about: ["Dry, serviced plots in a gated estate with good road access, five minutes from the Lekki Free Trade Zone."] },
      [["Estate gate", ["#dfe6d2", "#8ea06f"]], ["Plot", ["#e7e1cc", "#a7996b"]], ["Estate road", ["#dad8d0", "#8f8b80"]]], 9],
    ["demo-office-floor-victoria-island", "Open-plan Office Floor", "For rent", { area: "Victoria Island, Lagos", price: 38000000, priceNote: "Per year",
      specs: [{ value: "420", label: "Sqm" }, { value: "10", label: "Parking" }, { value: "24/7", label: "Power" }],
      about: ["A full open-plan floor in a Grade A office building on Adeola Odeku, with fibre, backup power and lift access."] },
      [["Office floor", ["#e1e6ea", "#8d9aa5"]], ["Reception", ["#ece7e0", "#a69a8a"]], ["Meeting room", ["#e4e8e6", "#8fa39a"]]], 12],
    ["demo-4-bedroom-semi-detached-magodo", "4-Bedroom Semi-detached Duplex", "Reserved", { area: "Magodo GRA, Lagos", price: 210000000, priceNote: "Reserved: back-up offers welcome",
      specs: [{ value: "4", label: "Bedrooms" }, { value: "5", label: "Bathrooms" }, { value: "300", label: "Sqm" }, { value: "3", label: "Parking" }],
      about: ["A bright semi-detached duplex in Magodo Phase 2 with a fitted kitchen, a family lounge and a boys' quarters."] },
      [["Front view", ["#e6dccd", "#a58e6f"]], ["Living room", ["#efe6da", "#b9a58c"]], ["Bedroom", ["#e9e4dc", "#a39886"]]], 15]
  ];
  for (const [slug, title, status, data, rooms, ageDays] of LISTINGS) {
    const when = new Date(Date.now() - ageDays * 864e5).toISOString();
    const r = db.prepare("INSERT INTO properties(slug, title, status, published, featured, data, created_at, updated_at) VALUES(?,?,?,1,0,?,?,?)")
      .run(slug, title, status, JSON.stringify({ ...base, ...data, address: data.area, mapQuery: data.area }), when, when);
    await addPhotos(r.lastInsertRowid, rooms);
  }
  log(`Added ${LISTINGS.length} published sample listings for the properties page.`);

  // Team members. Locally the password is demo12345; on a live site it's random,
  // because a known password on a public site would let anyone into the back office.
  const plain = live ? crypto.randomBytes(9).toString("base64url") : "demo12345";
  const pass = hashPassword(plain);
  const team = [["Bisi Adewale", "bisi@demo.local", "sales"], ["Chidi Okeke", "chidi@demo.local", "sales"], ["Funke Ola", "funke@demo.local", "editor"]];
  const teamIds = team.map(([n, e, r]) => db.prepare("INSERT INTO users(name, email, pass_hash, role, created_at, last_login) VALUES(?,?,?,?,?,?)")
    .run(n, e, pass, r, now(), momentOn(addDays(today, -int(0, 3)))).lastInsertRowid);
  const salesIds = teamIds.slice(0, 2);
  log(`Added 3 team members (2 sales, 1 editor). Password for each: ${plain}`);
  if (live) log("  (Random because this is a live site. Note it down now; it isn't stored anywhere you can read it.)");

  // Campaign links
  const camps = [
    ["MTN BrandX: December blast", "mtn_brandx_dec", "SMS (MTN BrandX)", 1, -12],
    ["Instagram: carousel ad", "instagram_carousel", "Instagram", 0, -30],
    ["WhatsApp status", "whatsapp_status", "WhatsApp", 0, -30],
    ["Site hoarding QR code", "hoarding_qr", "Flyer / QR code", 0, -30]
  ];
  for (const [name, src, ch, open] of camps)
    db.prepare("INSERT INTO campaigns(name, source, channel, property_id, open_booking, notes, created_at) VALUES(?,?,?,?,?,?,?)")
      .run(name, src, ch, main.id, open, "[demo] Sample campaign", momentOn(addDays(today, -32)));
  log("Added 4 campaign links.");

  // Visits, taps and bookings for the last 30 days
  const insEvent = db.prepare("INSERT INTO events(ts, event, source, property_id, visitor, detail) VALUES(?,?,?,?,?, 'demo')");
  const insBooking = db.prepare(`INSERT INTO bookings(ref, property_id, name, phone, visit_type, date, time, source, status, notes, assigned_to, origin, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?, 'demo', ?, ?)`);
  const taken = {}; // date|time → count, to respect slot capacity for future dates
  const bookableAfter = (created, maxAhead) => {
    for (let tries = 0; tries < 30; tries++) {
      const dt = addDays(created, int(1, maxAhead));
      if (!days.includes(dow(dt)) || settings.booking.blocked.includes(dt)) continue;
      const tm = pick(slots), key = dt + "|" + tm;
      if ((taken[key] || 0) >= settings.booking.capacity) continue;
      taken[key] = (taken[key] || 0) + 1;
      return [dt, tm];
    }
    return null;
  };
  let nEvents = 0, nBookings = 0;
  const mtnStart = -10;
  db.exec("BEGIN");
  for (let back = 29; back >= 0; back--) {
    const date = addDays(today, -back);
    const weekend = [0, 6].includes(dow(date)) ? 0.8 : 1;
    const daysSinceMtn = -back - mtnStart;
    const visitorsBySource = {
      direct: Math.round(int(6, 14) * weekend),
      instagram_carousel: Math.round(int(8, 18) * weekend),
      whatsapp_status: int(2, 7),
      hoarding_qr: int(1, 4),
      mtn_brandx_dec: daysSinceMtn >= 0 ? Math.round(420 * Math.pow(0.62, daysSinceMtn) + int(3, 10)) : 0
    };
    for (const [source, count] of Object.entries(visitorsBySource)) {
      const quality = source === "mtn_brandx_dec" ? 1 : source === "instagram_carousel" ? 0.8 : source === "hoarding_qr" ? 1.4 : 1.1;
      for (let i = 0; i < count; i++) {
        const v = visitorId(), t0 = momentOn(date);
        const at = minutes => new Date(new Date(t0).getTime() + minutes * 60e3).toISOString();
        const ev = (event, m, detail) => { insEvent.run(at(m), event, source, main.id, v); nEvents++; };
        ev("page_view", 0);
        if (chance(0.25)) ev("page_view", int(60, 2000));          // came back later
        if (chance(0.45)) ev("photo_view", 1);
        if (chance(0.10 * quality)) ev("map_open", 2);
        if (chance(0.07 * quality)) ev("whatsapp_click", 3);
        if (chance(0.025 * quality)) ev("call_click", 3);
        if (chance(0.085 * quality)) {
          ev("booking_open", 2);
          if (chance(0.5)) {
            const when = bookableAfter(date, 7);
            if (!when) continue;
            const [vd, vt] = when;
            const past = vd < today, isToday = vd === today;
            let status;
            if (past) status = pick(["Completed", "Completed", "Completed", "Completed", "No-show", "No-show", "Cancelled", "Confirmed"]);
            else status = isToday ? "Confirmed" : pick(["New", "New", "Confirmed", "Confirmed", "Confirmed", "Cancelled"]);
            const name = `${pick(FIRST)} ${pick(LAST)}`;
            const notes = past && status !== "Cancelled" ? (chance(0.6) ? pick(NOTES_PAST) : "") : status === "Confirmed" && chance(0.5) ? pick(NOTES_FUTURE) : "";
            const assigned = status === "New" ? null : pick(salesIds);
            const created = at(4);
            insBooking.run(ref(), main.id, name, phone(), chance(0.8) ? types[0] : (types[1] || types[0]), vd, vt, source, status, notes, assigned, created, created);
            nBookings++;
          }
        }
      }
    }
  }
  // A few bookings taken by phone / walk-in
  for (let i = 0; i < 4; i++) {
    const created = addDays(today, -int(1, 15)), when = bookableAfter(created, 10);
    if (!when) continue;
    const ts = momentOn(created);
    insBooking.run(ref(), main.id, `${pick(FIRST)} ${pick(LAST)}`, phone(), types[0], when[0], when[1], pick(["phone", "walk_in"]),
      when[0] < today ? "Completed" : "Confirmed", "Booked by phone.", pick(salesIds), ts, ts);
    nBookings++;
  }
  db.exec("COMMIT");
  log(`Added ${nEvents.toLocaleString()} visitor events and ${nBookings} bookings over the last 30 days.`);
  log(`\nDone. Open the back office to look around. Remove it all again with:  npm run demo:clear${live ? " -- --live" : ""}`);
  if (live) log("IMPORTANT: clear the demo data before the real campaign goes out, or the fake visits and bookings will mix with real ones.");
  return { already: false, password: plain, events: nEvents, bookings: nBookings };
}

/* ---------------- clear ---------------- */
function clear() {
  const demoPhotos = db.prepare("SELECT * FROM photos WHERE file LIKE 'demo\\_%' ESCAPE '\\'").all();
  for (const p of demoPhotos) for (const f of [p.file, p.thumb]) { try { fs.unlinkSync(path.join(UPLOAD_DIR, f)); } catch {} }
  const r = {
    photos: db.prepare("DELETE FROM photos WHERE file LIKE 'demo\\_%' ESCAPE '\\'").run().changes,
    bookings: db.prepare("DELETE FROM bookings WHERE origin = 'demo'").run().changes,
    events: db.prepare("DELETE FROM events WHERE detail = 'demo'").run().changes,
    campaigns: db.prepare("DELETE FROM campaigns WHERE notes LIKE '[demo]%'").run().changes,
    properties: db.prepare("DELETE FROM properties WHERE slug LIKE 'demo-%'").run().changes
  };
  const demoUsers = db.prepare("SELECT id FROM users WHERE email LIKE '%@demo.local'").all().map(u => u.id);
  for (const id of demoUsers) {
    db.prepare("UPDATE bookings SET assigned_to = NULL WHERE assigned_to = ?").run(id);
    db.prepare("DELETE FROM users WHERE id = ?").run(id);
  }
  r.users = demoUsers.length;
  log("Removed demo data: " + Object.entries(r).map(([k, v]) => `${v} ${k}`).join(", "));
  return r;
}

/* ---------------- used by the back office button (server.js) ---------------- */
// Always treated as live there: the site is public, so demo accounts get a random password.
async function addDemo() {
  live = true; log = () => {};
  try { return await add(); }
  catch (e) { try { db.exec("ROLLBACK"); } catch {} throw e; }
}
function clearDemo() { log = () => {}; return clear(); }
module.exports = { addDemo, clearDemo, hasDemo };

/* ---------------- command line ---------------- */
if (require.main === module) {
  const cmd = process.argv[2];
  live = process.argv.includes("--live");
  if (process.env.DATA_DIR && !live) {
    console.error("DATA_DIR is set, so this looks like a live server. Demo data would mix with real bookings and statistics.");
    console.error("If you really mean it, add --live.");
    process.exit(1);
  }
  (async () => {
    if (cmd === "add") await add();
    else if (cmd === "clear") clear();
    else console.log("Usage: node scripts/demo-data.js add|clear [--live]");
  })().catch(e => { try { db.exec("ROLLBACK"); } catch {} console.error(e.message); process.exit(1); });
}
