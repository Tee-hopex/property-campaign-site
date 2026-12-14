/* Back office single-page app (no build step). Routes live in the URL hash, e.g. #/bookings */
(() => {
"use strict";
const app = document.getElementById("app");

/* ======================= Utilities ======================= */
const h = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const naira = n => "₦" + Math.round(Number(n) || 0).toLocaleString("en-NG");
const num = n => (Number(n) || 0).toLocaleString("en-NG");
const pct = (a, b) => b ? (Math.round(a / b * 1000) / 10) + "%" : "–";
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayYMD = () => ymd(new Date());
const parseYMD = s => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseYMD(s); d.setDate(d.getDate() + n); return ymd(d); };
const fmtDate = (s, opts = {}) => s ? parseYMD(s).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", ...opts }) : "";
const fmtDT = iso => iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "–";
const relDay = s => { const t = todayYMD(); return s === t ? "Today" : s === addDays(t, 1) ? "Tomorrow" : s === addDays(t, -1) ? "Yesterday" : ""; };
const slugify = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const codeify = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);
const waNum = p => String(p || "").replace(/\D/g, "");
const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const clone = o => JSON.parse(JSON.stringify(o));
const fill = (tpl, vals) => String(tpl || "").replace(/\{(\w+)\}/g, (m, k) => k in vals ? vals[k] : m);
const LOGO = window.LOGO || "/brand/logo.svg";
const initials = n => String(n || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase();
const greeting = () => { const hr = new Date().getHours(); return hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening"; };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const STATUSES = ["New", "Confirmed", "Completed", "No-show", "Cancelled"];
const PROP_STATUSES = ["For sale", "For rent", "Coming soon", "Reserved", "Sold"];
const CHANNELS = ["SMS (MTN BrandX)", "SMS (other)", "WhatsApp", "Instagram", "Facebook", "X (Twitter)", "TikTok", "Google Ads", "Email", "Radio", "Flyer / QR code", "Billboard", "Other"];

async function api(method, url, body, { raw } = {}) {
  const opts = { method, headers: { "X-Requested-With": "backoffice" }, credentials: "same-origin" };
  if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
  let res;
  try { res = await fetch("/api/admin" + url, opts); }
  catch { throw new Error("Can't reach the server. Check your connection."); }
  if (res.status === 401 && !url.startsWith("/login") && !url.startsWith("/setup")) { state.me = null; renderLogin(); throw new Error("Please sign in again."); }
  if (raw) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}
const GET = u => api("GET", u), POST = (u, b) => api("POST", u, b ?? {}), PUT = (u, b) => api("PUT", u, b ?? {}), DEL = u => api("DELETE", u);

function toast(msg, type = "") {
  const t = document.createElement("div");
  t.className = "toast " + type; t.textContent = msg;
  document.getElementById("toasts").appendChild(t);
  setTimeout(() => t.remove(), type === "error" ? 6000 : 3000);
}
const fail = e => toast(e.message || String(e), "error");

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast("Copied"); }
  catch { prompt("Copy this:", text); }
}

/* ---------- Overlays (modal + drawer) ---------- */
function overlay({ title, sub = "", body, footer = "", kind = "dialog", onClose }) {
  const ov = document.createElement("div");
  ov.className = "ov" + (kind === "dialog" ? " center" : "");
  ov.innerHTML = `<div class="${kind}" role="dialog" aria-modal="true" aria-label="${h(title)}">
    <div class="dh"><div><h2>${h(title)}</h2>${sub ? `<div class="muted small">${sub}</div>` : ""}</div><button class="x" type="button" data-x aria-label="Close">×</button></div>
    <div class="db">${body}</div>${footer ? `<div class="df">${footer}</div>` : ""}</div>`;
  const prev = document.activeElement;
  const close = () => { ov.remove(); document.removeEventListener("keydown", onKey); prev?.focus?.(); onClose?.(); };
  const onKey = e => { if (e.key === "Escape") close(); };
  ov.addEventListener("mousedown", e => { if (e.target === ov) close(); });
  ov.querySelector("[data-x]").addEventListener("click", close);
  document.addEventListener("keydown", onKey);
  document.body.appendChild(ov);
  setTimeout(() => (ov.querySelector("input:not([type=hidden]),select,textarea") || ov.querySelector("[data-x]")).focus(), 30);
  return { el: ov, close, $: s => ov.querySelector(s), $$: s => [...ov.querySelectorAll(s)] };
}
function confirmBox(message, { ok = "Confirm", danger = false, title = "Are you sure?" } = {}) {
  return new Promise(resolve => {
    let done = false;
    const m = overlay({ title, body: `<p>${h(message)}</p>`,
      footer: `<button class="btn" data-no>Cancel</button><button class="btn ${danger ? "danger" : "dark"}" data-yes>${h(ok)}</button>`,
      onClose: () => { if (!done) resolve(false); } });
    m.$("[data-no]").onclick = () => m.close();
    m.$("[data-yes]").onclick = () => { done = true; m.close(); resolve(true); };
  });
}

/* ======================= State & router ======================= */
const state = { me: null, properties: [], team: [], settings: null };
const can = area => state.me?.rights?.includes(area);
let leaveGuard = null, lastHash = location.hash;

const NAV = [
  { r: "dashboard", t: "Dashboard", right: "dashboard", i: "M3 13h8V3H3zm0 8h8v-6H3zm10 0h8V11h-8zm0-18v6h8V3z" },
  { r: "bookings", t: "Bookings", right: "bookings", i: "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", pill: true },
  { r: "schedule", t: "Viewing schedule", right: "bookings", i: "M12 7v5l3 3M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z" },
  { r: "properties", t: "Properties", right: "properties", i: "M3 10.5 12 3l9 7.5V21H3zM9 21v-6h6v6" },
  { r: "campaigns", t: "Campaign links", right: "campaigns", i: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" },
  { r: "settings", t: "Settings", right: "settings", i: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 14H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" },
  { r: "users", t: "Users", right: "users", i: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" },
  { r: "activity", t: "Activity log", right: "audit", i: "M22 12h-4l-3 9L9 3l-3 9H2" }
];
const icon = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

function shell() {
  if (document.querySelector(".shell")) return;
  app.innerHTML = `<div class="shell">
    <nav class="side" aria-label="Main">
      <a class="logo" href="#/"><span class="tile"><img src="${h(LOGO)}" alt=""></span><span><b>${h(state.me.company || "Back office")}</b><small>Back office</small></span></a>
      ${NAV.filter(n => can(n.right)).map(n => `<a href="#/${n.r}" data-r="${n.r}">${icon(n.i)}${h(n.t)}${n.pill ? '<span class="pill hide" id="newPill"></span>' : ""}</a>`).join("")}
      <div class="sep"></div>
      <a href="/" target="_blank" rel="noopener">${icon("M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3")}View live site</a>
      <a href="#/account" data-r="account">${icon("M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z")}My account</a>
      <a href="#" id="logout">${icon("M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9")}Sign out</a>
      <div class="grow"></div>
      <div class="who"><span class="av">${h(initials(state.me.name))}</span><span><b>${h(state.me.name)}</b>${h(state.me.email)} · ${h(state.me.role)}</span></div>
    </nav>
    <div>
      <div class="topm"><button type="button" id="menuBtn" aria-label="Menu">${icon("M3 6h18M3 12h18M3 18h18")}</button><span class="tile"><img src="${h(LOGO)}" alt=""></span><b>${h(state.me.company || "Back office")}</b></div>
      <main class="content" id="view"></main>
    </div></div>`;
  document.getElementById("logout").onclick = async e => { e.preventDefault(); await POST("/logout").catch(() => {}); location.hash = ""; state.me = null; renderLogin(); };
  document.getElementById("menuBtn").onclick = () => document.querySelector(".shell").classList.toggle("menu");
  document.querySelector(".shell").addEventListener("click", e => { if (e.target.closest(".side a")) document.querySelector(".shell").classList.remove("menu"); });
}
const view = () => document.getElementById("view");

function route() {
  if (!state.me) return;
  const [r, id] = location.hash.replace(/^#\/?/, "").split("/");
  const first = NAV.find(n => can(n.right))?.r || "account";
  const name = r || first;
  shell();
  document.querySelectorAll(".side a[data-r]").forEach(a => a.classList.toggle("on", a.dataset.r === name));
  leaveGuard = null;
  window.scrollTo(0, 0);
  const views = { dashboard: vDashboard, bookings: vBookings, schedule: vSchedule, properties: id ? vPropertyEdit : vProperties,
    campaigns: vCampaigns, settings: vSettings, users: vUsers, activity: vActivity, account: vAccount };
  const nav = NAV.find(n => n.r === name);
  if (!views[name] || (nav && !can(nav.right))) { view().innerHTML = `<div class="empty">Page not found.</div>`; return; }
  view().innerHTML = `<div class="muted">Loading…</div>`;
  Promise.resolve(views[name](id)).catch(fail);
  refreshPill();
}
window.addEventListener("hashchange", () => {
  if (leaveGuard && leaveGuard() && location.hash !== lastHash) {
    if (!confirm("You have unsaved changes. Leave without saving?")) { history.replaceState(null, "", lastHash || "#/"); return; }
  }
  lastHash = location.hash; route();
});
window.addEventListener("beforeunload", e => { if (leaveGuard && leaveGuard()) { e.preventDefault(); e.returnValue = ""; } });

async function refreshPill() {
  if (!can("bookings")) return;
  try {
    const d = await GET("/bookings?status=New&size=1");
    const p = document.getElementById("newPill");
    if (p) { p.textContent = d.total; p.classList.toggle("hide", !d.total); }
  } catch {}
}
async function loadProperties() { state.properties = await GET("/properties"); return state.properties; }
async function loadTeam() { state.team = await GET("/team"); return state.team; }
const propOptions = (sel, allLabel) => (allLabel ? `<option value="">${h(allLabel)}</option>` : "") +
  state.properties.map(p => `<option value="${p.id}"${String(sel) === String(p.id) ? " selected" : ""}>${h(p.title)}${p.published ? "" : " (draft)"}</option>`).join("");

/* ======================= Login / setup ======================= */
async function renderLogin() {
  const { needsSetup, company = "", tagline = "" } = await fetch("/api/admin/setup-status").then(r => r.json()).catch(() => ({}));
  app.innerHTML = `<div class="login">
    <aside class="brandside">
      <img class="mark" src="${h(LOGO)}" alt="">
      <div><span class="tile"><img src="${h(LOGO)}" alt=""></span>
        <h2>${h(company || "Back office")}</h2><p>${h(tagline)}</p></div>
      <div class="foot">Staff back office · bookings, properties and campaigns</div>
    </aside>
    <div class="formside"><form class="form-grid" id="lf" novalidate>
    <div><span class="eyebrow">Back office</span><h1>${needsSetup ? "Create your admin account" : "Welcome back"}</h1>
    <p class="muted" style="margin-top:6px">${needsSetup ? "This is the first time the back office has been opened. This account will have full access." : "Sign in to manage bookings, properties and the website."}</p></div>
    ${needsSetup ? `<div class="f"><label for="n">Your name</label><input type="text" id="n" autocomplete="name" required></div>` : ""}
    <div class="f"><label for="e">Email</label><input type="email" id="e" autocomplete="username" required></div>
    <div class="f"><label for="p">Password</label><input type="password" id="p" autocomplete="${needsSetup ? "new-password" : "current-password"}" required>
      ${needsSetup ? '<span class="hint">At least 8 characters.</span>' : ""}</div>
    <div class="err" id="le" role="alert"></div>
    <button class="btn dark" type="submit">${needsSetup ? "Create account" : "Sign in"}</button></form></div></div>`;
  const f = document.getElementById("lf");
  f.querySelector("input").focus();
  f.onsubmit = async e => {
    e.preventDefault();
    const btn = f.querySelector("button"); btn.disabled = true;
    try {
      const body = { email: f.querySelector("#e").value, password: f.querySelector("#p").value };
      if (needsSetup) await POST("/setup", { ...body, name: f.querySelector("#n").value });
      else await POST("/login", body);
      await boot();
    } catch (err) { document.getElementById("le").textContent = err.message; btn.disabled = false; }
  };
}

async function boot() {
  try { state.me = await GET("/me"); }
  catch { return; }
  await Promise.all([loadProperties().catch(() => {}), loadTeam().catch(() => {})]);
  app.innerHTML = "";
  route();
}

/* ======================= Dashboard ======================= */
let dash = { range: "30", property: "" };
async function vDashboard() {
  const to = todayYMD();
  const from = dash.range === "month" ? to.slice(0, 8) + "01" : addDays(to, -(Number(dash.range) - 1));
  const s = await GET(`/stats?from=${from}&to=${to}${dash.property ? "&property=" + dash.property : ""}`);
  const t = s.totals, leads = t.bookings + t.whatsapp + t.calls;
  const maxV = Math.max(1, ...s.days.map(d => d.visitors));
  const maxL = Math.max(1, ...s.days.map(d => d.bookings + d.whatsapp + d.calls));
  const axis = s.days.length ? `<div class="axis"><span>${fmtDate(s.days[0].date, { weekday: undefined })}</span><span>${fmtDate(s.days[Math.floor(s.days.length / 2)].date, { weekday: undefined })}</span><span>${fmtDate(s.days.at(-1).date, { weekday: undefined })}</span></div>` : "";
  const funnelRow = (label, n, base) => `<div class="row"><span>${h(label)}</span><div class="track"><i style="width:${base ? Math.max(n ? 1.5 : 0, n / base * 100) : 0}%"></i></div><b class="num right">${num(n)}</b></div>`;
  const statusCount = Object.fromEntries(s.status.map(x => [x.status, x.n]));

  view().innerHTML = `
  <div class="ph"><div><div class="hello">${greeting()}, ${h(String(state.me.name).split(" ")[0])}</div><h1>Dashboard</h1><p>${fmtDate(s.from, { year: "numeric" })} – ${fmtDate(s.to, { year: "numeric" })}${dash.property ? "" : ` · ${num(t.homeVisitors || 0)} visited the company home page`}</p></div>
    <div class="acts">
      <select id="dRange" aria-label="Date range"><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="month">This month</option></select>
      <select id="dProp" aria-label="Property">${propOptions(dash.property, "All properties")}</select>
    </div></div>
  ${s.needAction ? `<a class="alert" href="#/bookings" data-new>
     <span><span class="dot"></span><b>${s.needAction} new booking${s.needAction > 1 ? "s" : ""}</b> waiting to be confirmed</span><span class="btn sm red">Review</span></a>` : ""}
  <div class="kpis">
    <div class="kpi"><span>Visitors</span><b>${num(t.visitors)}</b><small>${num(t.pageViews)} page views</small></div>
    <div class="kpi dark"><span>Total leads</span><b>${num(leads)}</b><small>${pct(leads, t.visitors)} of visitors</small></div>
    <div class="kpi"><span>Viewings booked</span><b>${num(t.bookings)}</b><small>${pct(t.bookings, t.visitors)} conversion</small></div>
    <div class="kpi"><span>WhatsApp chats</span><b>${num(t.whatsapp)}</b><small>taps on WhatsApp</small></div>
    <div class="kpi"><span>Calls</span><b>${num(t.calls)}</b><small>taps on Call</small></div>
    <div class="kpi"><span>Opened booking form</span><b>${num(t.bookingOpens)}</b><small>${pct(t.bookings, t.bookingOpens)} completed it</small></div>
  </div>
  <div class="g g2">
    <div class="card"><div class="ch"><h2>Visitors per day</h2></div>
      <div class="chart">${s.days.map(d => `<div class="col"><i style="height:${d.visitors / maxV * 100}%"></i><span class="tip">${fmtDate(d.date)}: ${d.visitors} visitors</span></div>`).join("")}</div>${axis}</div>
    <div class="card"><div class="ch"><h2>Leads per day</h2><div class="legend"><span><i></i>Bookings</span><span><i class="b"></i>WhatsApp + calls</span></div></div>
      <div class="chart">${s.days.map(d => `<div class="col"><i class="b" style="height:${(d.whatsapp + d.calls) / maxL * 100}%"></i><i style="height:${d.bookings / maxL * 100}%;border-radius:0"></i>
        <span class="tip">${fmtDate(d.date)}: ${d.bookings} bookings, ${d.whatsapp} WhatsApp, ${d.calls} calls</span></div>`).join("")}</div>${axis}</div>
  </div>
  <div class="g g2" style="margin-top:14px">
    <div class="card funnel"><div class="ch"><h2>Visitor journey</h2></div>
      ${funnelRow("Visited the page", t.visitors, t.visitors)}
      ${funnelRow("Opened booking form", t.bookingOpens, t.visitors)}
      ${funnelRow("Booked a viewing", t.bookings, t.visitors)}
      ${funnelRow("Tapped WhatsApp", t.whatsapp, t.visitors)}
      ${funnelRow("Tapped Call", t.calls, t.visitors)}
      ${funnelRow("Opened the map", t.maps, t.visitors)}
      <p class="muted small" style="margin-top:8px">Bookings by status (all time): ${STATUSES.map(x => `${x} <b>${statusCount[x] || 0}</b>`).join(" · ")}</p>
    </div>
    <div class="card"><div class="ch"><h2>Upcoming viewings</h2><a class="btn sm" href="#/schedule">Full schedule</a></div>
      ${s.upcoming.length ? s.upcoming.map(b => `<div class="slot" data-bk="${b.id}"><span class="t">${h(b.time)}<br><small class="muted">${relDay(b.date) || fmtDate(b.date)}</small></span>
        <span class="who">${h(b.name)}<small>${h(b.visit_type)} · ${h(b.property || "")}</small></span><span class="badge ${h(b.status)}">${h(b.status)}</span></div>`).join("")
        : `<div class="empty">No upcoming viewings.</div>`}
    </div>
  </div>
  <div class="card" style="margin-top:14px"><div class="ch"><h2>Where visitors came from</h2>${can("campaigns") ? '<a class="btn sm" href="#/campaigns">Campaign links</a>' : ""}</div>
    ${s.bySource.length ? `<div class="tw" style="border:0"><table><thead><tr><th>Source</th><th class="num">Visitors</th><th class="num">Bookings</th><th class="num">WhatsApp</th><th class="num">Calls</th><th class="num">Conversion</th></tr></thead><tbody>
    ${s.bySource.map(x => `<tr><td><b>${h(x.name || x.source)}</b>${x.name ? `<div class="muted small">${h(x.source)}</div>` : ""}</td><td class="num">${num(x.visitors)}</td><td class="num">${num(x.bookings)}</td><td class="num">${num(x.whatsapp)}</td><td class="num">${num(x.calls)}</td><td class="num">${pct(x.bookings + x.whatsapp + x.calls, x.visitors)}</td></tr>`).join("")}
    </tbody></table></div>` : `<div class="empty">No visits in this period yet. Share a campaign link to start tracking.</div>`}
    <p class="muted small" style="margin-top:10px">Conversion = bookings + WhatsApp + calls, divided by visitors. "direct" means the link had no tracking code.</p>
  </div>`;
  const r = document.getElementById("dRange"); r.value = dash.range;
  r.onchange = () => { dash.range = r.value; vDashboard().catch(fail); };
  document.getElementById("dProp").onchange = e => { dash.property = e.target.value; vDashboard().catch(fail); };
  view().querySelector("[data-new]")?.addEventListener("click", () => { bq = { ...bq, status: "New", when: "all", page: 1 }; });
  view().querySelectorAll("[data-bk]").forEach(el => el.onclick = () => openBooking(Number(el.dataset.bk), () => vDashboard().catch(fail)));
}

/* ======================= Bookings ======================= */
let bq = { q: "", status: "", when: "upcoming", property: "", page: 1, sort: "" };
const bqs = () => new URLSearchParams(Object.entries(bq).filter(([, v]) => v !== "" && v != null)).toString();

async function vBookings() {
  view().innerHTML = `
  <div class="ph"><div><h1>Bookings</h1><p>Every viewing request from the website, plus ones you add by hand.</p></div>
    <div class="acts"><a class="btn" id="csv" href="#">Export CSV</a><button class="btn dark" id="newBk">+ New booking</button></div></div>
  <div class="bar">
    <input type="search" id="bSearch" placeholder="Search name, phone or ref" value="${h(bq.q)}" style="max-width:260px">
    <select id="bWhen" aria-label="When"><option value="upcoming">Upcoming</option><option value="past">Past</option><option value="all">All dates</option></select>
    <select id="bStatus" aria-label="Status"><option value="">All statuses</option>${STATUSES.map(s => `<option>${s}</option>`).join("")}</select>
    <select id="bProp" aria-label="Property">${propOptions(bq.property, "All properties")}</select>
    <select id="bSort" aria-label="Sort"><option value="">Sort by viewing date</option><option value="created">Newest requests first</option></select>
  </div>
  <div id="bList"><div class="muted">Loading…</div></div>`;
  const set = (id, k) => { const el = document.getElementById(id); el.value = bq[k] || ""; el.onchange = () => { bq[k] = el.value; bq.page = 1; loadBookings(); }; };
  set("bWhen", "when"); set("bStatus", "status"); set("bProp", "property"); set("bSort", "sort");
  if (!bq.when) document.getElementById("bWhen").value = "all";
  document.getElementById("bSearch").oninput = debounce(e => { bq.q = e.target.value.trim(); bq.page = 1; loadBookings(); });
  document.getElementById("csv").onclick = e => { e.preventDefault(); location.href = "/api/admin/bookings.csv?" + bqs(); };
  document.getElementById("newBk").onclick = () => openBooking(null, loadBookings);
  await loadBookings();
}
async function loadBookings() {
  const box = document.getElementById("bList"); if (!box) return;
  const d = await GET("/bookings?" + bqs() + "&size=50");
  if (!d.rows.length) { box.innerHTML = `<div class="tw"><div class="empty">No bookings match these filters.</div></div>`; return; }
  const PHONE = "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z";
  const CHAT = "M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2-5.4A8.4 8.4 0 1 1 21 11.5z";
  box.innerHTML = `<div class="tw bk"><table><thead><tr><th>Viewing</th><th>Name</th><th>Phone</th><th>Property</th><th>Source</th><th>Status</th><th>Assigned</th><th></th></tr></thead><tbody>
  ${d.rows.map(b => `<tr class="click" data-id="${b.id}">
    <td class="nowrap c-when"><b>${relDay(b.date) || fmtDate(b.date)}</b><div class="muted small">${h(b.time)}${relDay(b.date) ? " · " + fmtDate(b.date) : ""}</div></td>
    <td class="c-name nowrap"><b>${h(b.name)}</b><div class="muted small">${h(b.ref)}</div></td>
    <td class="nowrap c-phone">${h(b.phone)}</td>
    <td class="small c-prop">${h(b.property || "–")}<div class="muted">${h(b.visit_type)}</div></td>
    <td class="small c-src">${h(b.source)}</td>
    <td class="c-meta">${h(b.visit_type)} · ${h(b.property || "–")}${b.assigned_name ? " · " + h(b.assigned_name) : ""}</td>
    <td class="c-status"><select class="stSel" data-id="${b.id}" data-st="${h(b.status)}" aria-label="Status" style="min-height:32px;padding:4px 8px;font-size:13px;width:auto">${STATUSES.map(s => `<option${s === b.status ? " selected" : ""}>${s}</option>`).join("")}</select></td>
    <td class="small c-assign">${h(b.assigned_name || "–")}</td>
    <td class="nowrap c-acts"><a class="btn sm ghost" href="tel:${h(b.phone)}" title="Call ${h(b.name)}" aria-label="Call ${h(b.name)}" data-stop>${icon(PHONE)}<span>Call</span></a><a class="btn sm ghost" href="https://wa.me/${waNum(b.phone)}" target="_blank" rel="noopener" title="WhatsApp ${h(b.name)}" aria-label="WhatsApp ${h(b.name)}" data-stop>${icon(CHAT)}<span>WhatsApp</span></a></td>
  </tr>`).join("")}</tbody></table></div>
  <div class="pager"><span>${num(d.total)} booking${d.total === 1 ? "" : "s"}</span><span>
    <button class="btn sm" id="pPrev" ${d.page <= 1 ? "disabled" : ""}>Previous</button>
    Page ${d.page} of ${Math.max(1, Math.ceil(d.total / d.size))}
    <button class="btn sm" id="pNext" ${d.page * d.size >= d.total ? "disabled" : ""}>Next</button></span></div>`;
  box.querySelectorAll("tr.click").forEach(tr => tr.onclick = e => {
    if (e.target.closest("[data-stop],select")) return;
    openBooking(Number(tr.dataset.id), loadBookings);
  });
  box.querySelectorAll(".stSel").forEach(s => s.onchange = async () => {
    try { await PUT("/bookings/" + s.dataset.id, { status: s.value }); s.dataset.st = s.value; toast("Status updated"); refreshPill(); } catch (e) { fail(e); }
  });
  document.getElementById("pPrev").onclick = () => { bq.page--; loadBookings(); };
  document.getElementById("pNext").onclick = () => { bq.page++; loadBookings(); };
}

async function openBooking(id, after) {
  let b;
  if (id) {
    try { b = await GET("/bookings/" + id); } catch (e) { return fail(e); }
  } else {
    const featured = state.properties.find(p => p.featured) || state.properties[0];
    b = { name: "", phone: "", visit_type: state.me.visitTypes?.[0] || "In-person inspection", date: addDays(todayYMD(), 1), time: state.me.slots?.[0] || "", status: "Confirmed", notes: "", property_id: featured?.id || "", assigned_to: state.me.id, source: "manual" };
  }
  const slots = [...new Set([...(state.me.slots || []), b.time].filter(Boolean))];
  const types = [...new Set([...(state.me.visitTypes || []), b.visit_type].filter(Boolean))];
  const confirmMsg = b.id ? `Hi ${b.name.split(" ")[0]}, this is ${state.me.company} confirming your viewing of the ${b.property || "property"} on ${fmtDate(b.date, { weekday: "long", month: "long" })} at ${b.time}. Please reply to confirm you're still coming.` : "";
  const m = overlay({
    kind: "drawer", title: b.id ? b.name : "New booking",
    sub: b.id ? `${h(b.ref)} · requested ${fmtDT(b.created_at)} · via ${h(b.origin)} · source <b>${h(b.source)}</b>` : "Add a viewing booked by phone, WhatsApp or walk-in.",
    body: `
      ${b.id ? `<div class="inline"><a class="btn sm" href="tel:${h(b.phone)}">Call ${h(b.phone)}</a>
        <a class="btn sm" href="https://wa.me/${waNum(b.phone)}?text=${encodeURIComponent(confirmMsg)}" target="_blank" rel="noopener">Send WhatsApp confirmation</a>
        <button class="btn sm ghost" type="button" data-copy>Copy phone</button></div>` : ""}
      <div class="g g2"><div class="f"><label>Status</label><select id="bkStatus">${STATUSES.map(s => `<option${s === b.status ? " selected" : ""}>${s}</option>`).join("")}</select></div>
        <div class="f"><label>Assigned to</label><select id="bkAssign"><option value="">Nobody</option>${state.team.map(u => `<option value="${u.id}"${u.id === b.assigned_to ? " selected" : ""}>${h(u.name)}</option>`).join("")}</select></div></div>
      <div class="g g2"><div class="f"><label>Date</label><input type="date" id="bkDate" value="${h(b.date)}"></div>
        <div class="f"><label>Time</label><select id="bkTime">${slots.map(s => `<option${s === b.time ? " selected" : ""}>${h(s)}</option>`).join("")}</select></div></div>
      <div class="f"><label>Viewing type</label><select id="bkType">${types.map(s => `<option${s === b.visit_type ? " selected" : ""}>${h(s)}</option>`).join("")}</select></div>
      <div class="g g2"><div class="f"><label>Name</label><input type="text" id="bkName" value="${h(b.name)}"></div>
        <div class="f"><label>Phone</label><input type="tel" id="bkPhone" value="${h(b.phone)}" placeholder="0803 000 0000"></div></div>
      <div class="f"><label>Property</label><select id="bkProp"><option value="">–</option>${propOptions(b.property_id)}</select></div>
      ${b.id ? "" : `<div class="f"><label>Source</label><input type="text" id="bkSource" value="manual"><span class="hint">Where this lead came from, e.g. phone, walk_in, mtn_brandx.</span></div>`}
      <div class="f"><label>Notes</label><textarea id="bkNotes" placeholder="Budget, questions, follow-up…">${h(b.notes)}</textarea></div>`,
    footer: `${b.id && can("settings") ? '<button class="btn danger" data-del>Delete</button>' : ""}<span class="grow"></span><button class="btn" data-x2>Cancel</button><button class="btn dark" data-save>${b.id ? "Save changes" : "Add booking"}</button>`
  });
  m.$("[data-copy]")?.addEventListener("click", () => copy(b.phone));
  m.$("[data-x2]").onclick = m.close;
  m.$("[data-save]").onclick = async () => {
    const body = { status: m.$("#bkStatus").value, assigned_to: m.$("#bkAssign").value || null, date: m.$("#bkDate").value, time: m.$("#bkTime").value,
      visit_type: m.$("#bkType").value, name: m.$("#bkName").value, phone: m.$("#bkPhone").value, property_id: m.$("#bkProp").value || null, notes: m.$("#bkNotes").value };
    if (!b.id) body.source = m.$("#bkSource").value || "manual";
    try {
      if (b.id) await PUT("/bookings/" + b.id, body); else await POST("/bookings", body);
      toast(b.id ? "Booking saved" : "Booking added"); m.close(); refreshPill(); after?.();
    } catch (e) { fail(e); }
  };
  m.$("[data-del]")?.addEventListener("click", async () => {
    if (!await confirmBox(`Delete the booking for ${b.name}? This can't be undone. To keep a record, set the status to Cancelled instead.`, { ok: "Delete", danger: true })) return;
    try { await DEL("/bookings/" + b.id); toast("Booking deleted"); m.close(); refreshPill(); after?.(); } catch (e) { fail(e); }
  });
}

/* ======================= Schedule ======================= */
let schedDays = 14;
async function vSchedule() {
  const from = todayYMD(), to = addDays(from, schedDays - 1);
  const d = await GET(`/bookings?from=${from}&to=${to}&size=200`);
  const rows = d.rows.filter(b => b.status !== "Cancelled");
  const byDay = {};
  for (const b of rows) (byDay[b.date] ||= []).push(b);
  const toMin = t => { const m = /(\d+):(\d+)\s*(AM|PM)?/i.exec(t) || []; let hh = Number(m[1]) || 0; if (/pm/i.test(m[3]) && hh < 12) hh += 12; if (/am/i.test(m[3]) && hh === 12) hh = 0; return hh * 60 + (Number(m[2]) || 0); };
  const dates = Object.keys(byDay).sort();
  view().innerHTML = `
  <div class="ph"><div><h1>Viewing schedule</h1><p>${rows.length} viewing${rows.length === 1 ? "" : "s"} in the next ${schedDays} days</p></div>
    <div class="acts"><select id="sDays" aria-label="Period"><option value="7">Next 7 days</option><option value="14">Next 14 days</option><option value="30">Next 30 days</option></select>
    <button class="btn" onclick="window.print()">Print</button><button class="btn dark" id="sNew">+ New booking</button></div></div>
  ${dates.length ? dates.map(dt => `<div class="day"><h3><b>${relDay(dt) || fmtDate(dt)}</b>${relDay(dt) ? fmtDate(dt) : ""} · ${byDay[dt].length} viewing${byDay[dt].length > 1 ? "s" : ""}</h3>
    ${byDay[dt].sort((a, b) => toMin(a.time) - toMin(b.time)).map(b => `<div class="slot" data-id="${b.id}"><span class="t">${h(b.time)}</span>
      <span class="who"><b>${h(b.name)}</b> · ${h(b.phone)}<small>${h(b.visit_type)} · ${h(b.property || "")}${b.assigned_name ? " · with " + h(b.assigned_name) : ""}${b.notes ? " · " + h(b.notes.slice(0, 80)) : ""}</small></span>
      <span class="badge ${h(b.status)}">${h(b.status)}</span></div>`).join("")}</div>`).join("")
    : `<div class="card empty">No viewings booked in this period.</div>`}`;
  const sd = document.getElementById("sDays"); sd.value = String(schedDays);
  sd.onchange = () => { schedDays = Number(sd.value); vSchedule().catch(fail); };
  document.getElementById("sNew").onclick = () => openBooking(null, () => vSchedule().catch(fail));
  view().querySelectorAll(".slot").forEach(el => el.onclick = () => openBooking(Number(el.dataset.id), () => vSchedule().catch(fail)));
}

/* ======================= Properties list ======================= */
async function vProperties() {
  const list = await loadProperties();
  view().innerHTML = `
  <div class="ph"><div><h1>Properties</h1><p>The homepage shows the property marked <b>Homepage</b>. Each property also has its own link.</p></div>
    <div class="acts"><button class="btn dark" id="pNew">+ New property</button></div></div>
  ${list.length ? `<div class="plist">${list.map(p => `<div class="pcard">
    <div class="cv">${p.cover ? `<img src="${h(p.cover)}" alt="">` : "No photos yet"}
      <div class="tags"><span class="badge ${p.published ? "pub" : "draft"}">${p.published ? "Published" : "Draft"}</span>${p.featured ? '<span class="badge" style="background:#111;color:#fff;border-color:#111">Homepage</span>' : ""}</div></div>
    <div class="bd"><b>${h(p.title)}</b><span class="muted small">${h(p.area || "No location set")} · ${h(p.status)}</span>
      <span>${p.price ? naira(p.price) : '<span class="muted">No price set</span>'}</span>
      <span class="muted small">${p.photo_count} photo${p.photo_count === 1 ? "" : "s"} · ${p.booking_count} booking${p.booking_count === 1 ? "" : "s"} · updated ${fmtDT(p.updated_at)}</span></div>
    <div class="ft"><a class="btn sm dark" href="#/properties/${p.id}">Edit</a><a class="btn sm" href="/p/${h(p.slug)}?preview=1" target="_blank" rel="noopener">View</a>
      <button class="btn sm ghost" data-dup="${p.id}">Duplicate</button><button class="btn sm ghost" data-del="${p.id}" style="margin-left:auto;color:var(--danger)">Delete</button></div>
  </div>`).join("")}</div>` : `<div class="card empty">No properties yet. Add your first one.</div>`}`;
  document.getElementById("pNew").onclick = () => {
    const m = overlay({ title: "New property", body: `<div class="f"><label for="npT">Title</label><input type="text" id="npT" placeholder="e.g. 4-Bedroom Duplex, Ikoyi"><span class="hint">It starts as a draft, so nobody sees it until you publish it.</span></div>`,
      footer: `<button class="btn" data-c>Cancel</button><button class="btn dark" data-ok>Create</button>` });
    m.$("[data-c]").onclick = m.close;
    const go = async () => { try { const r = await POST("/properties", { title: m.$("#npT").value }); m.close(); await loadProperties(); location.hash = "#/properties/" + r.id; } catch (e) { fail(e); } };
    m.$("[data-ok]").onclick = go; m.$("#npT").onkeydown = e => { if (e.key === "Enter") go(); };
  };
  view().querySelectorAll("[data-dup]").forEach(b => b.onclick = async () => {
    try { const r = await POST(`/properties/${b.dataset.dup}/duplicate`); toast("Copy created as a draft (photos aren't copied)"); location.hash = "#/properties/" + r.id; } catch (e) { fail(e); }
  });
  view().querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    const p = list.find(x => x.id === Number(b.dataset.del));
    if (!await confirmBox(`Delete "${p.title}" and all its photos? Its bookings are kept. This can't be undone.`, { ok: "Delete property", danger: true })) return;
    try { await DEL("/properties/" + p.id); toast("Property deleted"); vProperties().catch(fail); } catch (e) { fail(e); }
  });
}

/* ======================= Property editor ======================= */
const TABS = [["basics", "Basics"], ["photos", "Photos"], ["description", "Description"], ["features", "Features & details"], ["pricing", "Price & payment plans"], ["location", "Location"], ["sharing", "SEO & sharing"]];
let pe = null; // { orig, data, tab, dirty, photos }

async function vPropertyEdit(id) {
  const p = await GET("/properties/" + id);
  const { photos, ...data } = p;
  pe = { id: p.id, orig: clone(data), data, photos, tab: pe?.id === p.id ? pe.tab : "basics", dirty: false };
  leaveGuard = () => pe?.dirty;
  view().innerHTML = `
    <div class="ph"><div><a href="#/properties" class="muted small" style="text-decoration:none">← All properties</a><h1 id="peTitle">${h(p.title)}</h1>
      <p><span class="badge ${p.published ? "pub" : "draft"}" id="pePub">${p.published ? "Published" : "Draft"}</span> <span class="muted small">/p/${h(p.slug)}</span></p></div>
      <div class="acts"><a class="btn" href="/p/${h(p.slug)}?preview=1" target="_blank" rel="noopener" id="peView">Preview</a></div></div>
    <div class="tabs" role="tablist" id="peTabs"></div>
    <div id="peBody"></div>
    <div class="savebar" id="peSave"><span class="msg" id="peMsg">All changes saved</span>
      <button class="btn" id="peUndo" disabled>Discard changes</button><button class="btn dark" id="peSaveBtn" disabled>Save</button></div>`;
  renderTabs(); renderTab();
  const body = document.getElementById("peBody");
  body.addEventListener("input", onBind); body.addEventListener("change", onBind);
  body.addEventListener("click", onRepeat);
  document.getElementById("peSaveBtn").onclick = saveProperty;
  document.getElementById("peUndo").onclick = async () => { if (await confirmBox("Discard all unsaved changes?", { ok: "Discard", danger: true })) { pe.data = clone(pe.orig); setDirty(false); renderTab(); } };
  document.addEventListener("keydown", saveShortcut);
}
function saveShortcut(e) {
  if (!document.getElementById("peSaveBtn")) return document.removeEventListener("keydown", saveShortcut);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (pe.dirty) saveProperty(); }
}
function renderTabs() {
  document.getElementById("peTabs").innerHTML = TABS.map(([k, t]) => `<button type="button" role="tab" data-tab="${k}" class="${pe.tab === k ? "on" : ""}">${t}${k === "photos" && !pe.photos.filter(x => x.kind === "photo").length ? '<span class="dot" title="No photos yet"></span>' : ""}</button>`).join("");
  document.querySelectorAll("#peTabs button").forEach(b => b.onclick = () => { pe.tab = b.dataset.tab; renderTabs(); renderTab(); });
}
function setDirty(v) {
  pe.dirty = v;
  const bar = document.getElementById("peSave"); if (!bar) return;
  bar.classList.toggle("dirty", v);
  document.getElementById("peMsg").textContent = v ? "You have unsaved changes" : "All changes saved";
  document.getElementById("peSaveBtn").disabled = !v; document.getElementById("peUndo").disabled = !v;
}
// path helpers: "specs.0.value"
const getPath = (o, p) => p.split(".").reduce((a, k) => a?.[k], o);
const setPath = (o, p, v) => { const ks = p.split("."); const last = ks.pop(); const t = ks.reduce((a, k) => a[k], o); t[last] = v; };
function onBind(e) {
  const el = e.target.closest("[data-b]"); if (!el) return;
  let v = el.type === "checkbox" ? el.checked : el.value;
  if (el.dataset.num !== undefined) v = el.value === "" ? 0 : Number(String(el.value).replace(/[^\d.]/g, ""));
  setPath(pe.data, el.dataset.b, v);
  if (el.dataset.b === "title" && !pe.orig.slugTouched && pe.orig.title === "New property") { pe.data.slug = slugify(v); const s = document.querySelector('[data-b="slug"]'); if (s) s.value = pe.data.slug; }
  setDirty(true);
  if (el.dataset.rerender !== undefined && e.type === "change") renderTab();
  liveBits();
}
function onRepeat(e) {
  const b = e.target.closest("[data-rep]"); if (!b) return;
  const list = getPath(pe.data, b.dataset.list), i = Number(b.dataset.i);
  const blank = { specs: { value: "", label: "" }, about: "", features: "", details: { label: "", value: "" }, nearby: { place: "", time: "" },
    plans: { name: "", note: "", type: "instalment", deposit: 30, months: 6, premium: 0, discount: 0 } }[b.dataset.list];
  if (b.dataset.rep === "add") list.push(clone(blank));
  if (b.dataset.rep === "del") list.splice(i, 1);
  if (b.dataset.rep === "up" && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
  if (b.dataset.rep === "down" && i < list.length - 1) [list[i + 1], list[i]] = [list[i], list[i + 1]];
  setDirty(true); renderTab();
  if (b.dataset.rep === "add") { const all = document.querySelectorAll(`[data-b^="${b.dataset.list}.${list.length - 1}"]`); all[0]?.focus(); }
}
const ctl = (list, i, n) => `<div class="ctl"><button type="button" class="btn icon sm ghost" data-rep="up" data-list="${list}" data-i="${i}" aria-label="Move up" ${i === 0 ? "disabled" : ""}>↑</button>
  <button type="button" class="btn icon sm ghost" data-rep="down" data-list="${list}" data-i="${i}" aria-label="Move down" ${i === n - 1 ? "disabled" : ""}>↓</button>
  <button type="button" class="btn icon sm ghost" data-rep="del" data-list="${list}" data-i="${i}" aria-label="Remove" style="color:var(--danger)">×</button></div>`;
const addBtn = (list, label) => `<button type="button" class="btn sm add" data-rep="add" data-list="${list}">+ ${label}</button>`;
const inp = (b, v, attrs = "") => `<input type="text" data-b="${b}" value="${h(v)}" ${attrs}>`;

function planCalc(pl, price) {
  if (!price) return "Set the price to see the amounts.";
  if (pl.type === "outright") return `Pays ${naira(price * (1 - (pl.discount || 0) / 100))} in one payment`;
  const total = price * (1 + (pl.premium || 0) / 100), dep = total * (pl.deposit || 0) / 100, months = Math.max(1, pl.months || 1);
  return `${naira(dep)} deposit, then ${naira((total - dep) / months)}/month for ${months} months (total ${naira(total)})`;
}
function liveBits() {
  document.querySelectorAll("[data-calc]").forEach(el => { el.textContent = planCalc(pe.data.plans[Number(el.dataset.calc)], pe.data.price); });
  const pp = document.getElementById("pricePreview"); if (pp) pp.textContent = pe.data.price ? naira(pe.data.price) : "–";
  const sl = document.getElementById("slugPreview"); if (sl) sl.textContent = location.origin + "/p/" + (slugify(pe.data.slug) || "…");
  const sc = document.getElementById("shareCard"); if (sc) renderShare();
  const cl = document.getElementById("checklist"); if (cl) cl.innerHTML = checklist();
}
function checklist() {
  const d = pe.data, photos = pe.photos.filter(x => x.kind === "photo").length;
  const items = [[!!d.title && d.title !== "New property", "Title"], [photos >= 3, `At least 3 photos (${photos} now)`], [d.price > 0, "Price"], [!!d.area, "Area / location"],
    [d.about.length > 0, "Description"], [d.specs.length > 0, "Key specs (bedrooms, size…)"], [d.features.length > 0, "Features"]];
  return items.map(([ok, t]) => `<div class="chk" style="cursor:default"><span style="width:18px;text-align:center;font-weight:700">${ok ? "✓" : "○"}</span><span class="${ok ? "" : "muted"}">${h(t)}</span></div>`).join("");
}
function renderShare() {
  const d = pe.data, cover = pe.photos.find(x => x.kind === "photo");
  document.getElementById("shareCard").innerHTML = `<div class="si">${cover ? `<img src="${h(cover.url)}" alt="">` : "First photo appears here"}</div>
    <div class="st"><span>${h(location.host)}</span><b>${h(d.seoTitle || `${d.title}, ${d.area}`)}</b><span>${h(d.seoDescription || `${d.title} in ${d.area}. ${naira(d.price)}. Book a viewing today.`)}</span></div>`;
}

function renderTab() {
  const d = pe.data, el = document.getElementById("peBody");
  const T = {
    basics: () => `<div class="g g2" style="align-items:start">
      <div class="card form-grid">
        <div class="f"><label>Title</label>${inp("title", d.title, 'maxlength="120"')}<span class="hint">Shown as the main heading, e.g. "3-Bedroom Apartment".</span></div>
        <div class="f"><label>Area</label>${inp("area", d.area, 'placeholder="Lekki Phase 1, Lagos"')}<span class="hint">Short location shown under the title.</span></div>
        <div class="g g2"><div class="f"><label>Status label</label><select data-b="status">${[...new Set([...PROP_STATUSES, d.status])].map(s => `<option${s === d.status ? " selected" : ""}>${h(s)}</option>`).join("")}</select><span class="hint">"Sold" turns off online booking.</span></div>
          <div class="f"><label>Web address</label>${inp("slug", d.slug)}<span class="hint" id="slugPreview">${h(location.origin)}/p/${h(d.slug)}</span></div></div>
        <label class="sw"><input type="checkbox" data-b="published" ${d.published ? "checked" : ""}><i></i>Published (visible to the public)</label>
        <label class="sw"><input type="checkbox" data-b="featured" ${d.featured ? "checked" : ""}><i></i>Show on the homepage</label>
        <label class="sw"><input type="checkbox" data-b="bookingEnabled" ${d.bookingEnabled !== false ? "checked" : ""}><i></i>Allow online viewing bookings</label>
      </div>
      <div class="card"><h2>Ready to publish?</h2><div class="form-grid" id="checklist">${checklist()}</div>
        <p class="muted small" style="margin-top:12px">Contact numbers, viewing times and the company name are shared by all properties. Change them in Settings.</p></div></div>`,

    photos: () => `<div class="card"><div class="ch"><h2>Photos</h2><span class="muted small">The first photo is the cover. Drag to reorder.</span></div>
        <div class="drop" data-drop="photo" tabindex="0" role="button"><b>Drop photos here</b> or click to choose<br><span class="small">JPG, PNG or WebP · up to 25 MB each. They're resized and compressed automatically.</span></div>
        <input type="file" accept="image/*" multiple class="hide" data-file="photo"><div class="progress hide" data-prog="photo"><i></i></div>
        <div class="photos" data-grid="photo"></div></div>
      <div class="card"><div class="ch"><h2>Floor plans</h2></div>
        <div class="drop" data-drop="floorplan" tabindex="0" role="button"><b>Drop floor plan images here</b> or click to choose</div>
        <input type="file" accept="image/*" multiple class="hide" data-file="floorplan"><div class="progress hide" data-prog="floorplan"><i></i></div>
        <div class="photos" data-grid="floorplan"></div></div>`,

    description: () => `<div class="card"><div class="ch"><h2>About this home</h2><span class="muted small">One box per paragraph. Keep it short: 2–3 paragraphs work best on phones.</span></div>
      <div class="rep">${d.about.map((p, i) => `<div class="it"><textarea data-b="about.${i}" rows="4">${h(p)}</textarea>${ctl("about", i, d.about.length)}</div>`).join("")}${addBtn("about", "Add paragraph")}</div></div>`,

    features: () => `<div class="card"><div class="ch"><h2>Key specs</h2><span class="muted small">The boxes under the price. Up to 6.</span></div>
        <div class="rep">${d.specs.map((s, i) => `<div class="it"><div class="flds g2 g">${inp(`specs.${i}.value`, s.value, 'placeholder="3"')}${inp(`specs.${i}.label`, s.label, 'placeholder="Bedrooms"')}</div>${ctl("specs", i, d.specs.length)}</div>`).join("")}
        ${d.specs.length < 6 ? addBtn("specs", "Add spec") : ""}</div></div>
      <div class="card"><div class="ch"><h2>Features & amenities</h2></div>
        <div class="rep">${d.features.map((f, i) => `<div class="it">${inp(`features.${i}`, f, 'placeholder="e.g. 24-hour security"')}${ctl("features", i, d.features.length)}</div>`).join("")}${addBtn("features", "Add feature")}</div></div>
      <div class="card"><div class="ch"><h2>Property details</h2><span class="muted small">Title document, completion, service charge…</span></div>
        <div class="rep">${d.details.map((x, i) => `<div class="it"><div class="flds g2 g">${inp(`details.${i}.label`, x.label, 'placeholder="Title"')}${inp(`details.${i}.value`, x.value, `placeholder="Governor's Consent"`)}</div>${ctl("details", i, d.details.length)}</div>`).join("")}${addBtn("details", "Add detail")}</div></div>`,

    pricing: () => `<div class="card form-grid"><div class="g g2">
        <div class="f"><label>Price (₦)</label><div class="prefix"><span>₦</span><input type="text" inputmode="numeric" data-b="price" data-num value="${d.price ? num(d.price) : ""}" placeholder="120,000,000"></div>
          <span class="hint">Shown as <b id="pricePreview">${d.price ? naira(d.price) : "–"}</b>. Leave empty to show "Price on request".</span></div>
        <div class="f"><label>Note under the price</label>${inp("priceNote", d.priceNote, 'placeholder="Flexible payment options available"')}</div></div></div>
      <div class="card"><div class="ch"><h2>Payment plans</h2><span class="muted small">Amounts are worked out from the price automatically.</span></div>
        <div class="rep">${d.plans.map((pl, i) => `<div class="it" style="border:1px solid var(--line);border-radius:10px;padding:12px"><div class="flds">
          <div class="g g3"><div class="f"><label class="small">Plan name</label>${inp(`plans.${i}.name`, pl.name, 'placeholder="6 months"')}</div>
            <div class="f"><label class="small">Type</label><select data-b="plans.${i}.type" data-rerender><option value="outright"${pl.type === "outright" ? " selected" : ""}>Outright (one payment)</option><option value="instalment"${pl.type !== "outright" ? " selected" : ""}>Instalments</option></select></div>
            <div class="f"><label class="small">Short note</label>${inp(`plans.${i}.note`, pl.note, 'placeholder="40% deposit, no interest"')}</div></div>
          ${pl.type === "outright"
            ? `<div class="g g3"><div class="f"><label class="small">Discount %</label><input type="number" min="0" max="100" step="0.5" data-b="plans.${i}.discount" data-num value="${pl.discount || 0}"></div></div>`
            : `<div class="g g3"><div class="f"><label class="small">Deposit %</label><input type="number" min="0" max="100" step="1" data-b="plans.${i}.deposit" data-num value="${pl.deposit || 0}"></div>
               <div class="f"><label class="small">Months</label><input type="number" min="1" max="240" step="1" data-b="plans.${i}.months" data-num value="${pl.months || 1}"></div>
               <div class="f"><label class="small">Premium % (added to price)</label><input type="number" min="0" max="200" step="0.5" data-b="plans.${i}.premium" data-num value="${pl.premium || 0}"></div></div>`}
          <div class="note" data-calc="${i}">${h(planCalc(pl, d.price))}</div></div>${ctl("plans", i, d.plans.length)}</div>`).join("")}
        ${addBtn("plans", "Add payment plan")}</div></div>`,

    location: () => `<div class="card form-grid">
        <div class="f"><label>Full address</label>${inp("address", d.address, 'placeholder="Admiralty Way, Lekki Phase 1, Lagos"')}</div>
        <div class="f"><label>Google Maps search</label>${inp("mapQuery", d.mapQuery, 'placeholder="Same as address, or a landmark / plus code"')}
          <span class="hint">What the "Open in Google Maps" button searches for. Leave empty to use the address.</span></div>
        <div><a class="btn sm" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d.mapQuery || d.address)}">Test the map link</a></div></div>
      <div class="card"><div class="ch"><h2>Nearby places</h2><span class="muted small">With drive times.</span></div>
        <div class="rep">${d.nearby.map((n, i) => `<div class="it"><div class="flds g g2">${inp(`nearby.${i}.place`, n.place, 'placeholder="Lekki Toll Gate"')}${inp(`nearby.${i}.time`, n.time, 'placeholder="5 mins"')}</div>${ctl("nearby", i, d.nearby.length)}</div>`).join("")}${addBtn("nearby", "Add place")}</div></div>`,

    sharing: () => `<div class="g g2" style="align-items:start"><div class="card form-grid">
        <div class="f"><label>Page title (for Google and link previews)</label>${inp("seoTitle", d.seoTitle, `placeholder="${h(`${d.title}, ${d.area}`)}" maxlength="120"`)}</div>
        <div class="f"><label>Description</label><textarea data-b="seoDescription" rows="3" maxlength="300" placeholder="Shown under the title in WhatsApp and Google previews">${h(d.seoDescription)}</textarea></div>
        <div class="f"><label>WhatsApp opening message (optional)</label><textarea data-b="whatsappGreeting" rows="3" placeholder="Leave empty to use the default from Settings">${h(d.whatsappGreeting)}</textarea>
          <span class="hint">You can use {title}, {area} and {price}.</span></div></div>
      <div class="card"><h2>Link preview</h2><p class="muted small" style="margin-bottom:10px">Roughly how the link looks when shared on WhatsApp.</p><div class="share" id="shareCard"></div></div></div>`
  };
  el.innerHTML = T[pe.tab]();
  if (pe.tab === "sharing") renderShare();
  if (pe.tab === "photos") setupPhotos();
}

async function saveProperty() {
  const btn = document.getElementById("peSaveBtn"); btn.disabled = true;
  try {
    const r = await PUT("/properties/" + pe.id, pe.data);
    pe.data.slug = r.slug; pe.orig = clone(pe.data); setDirty(false);
    document.getElementById("peTitle").textContent = pe.data.title;
    const pub = document.getElementById("pePub"); pub.textContent = pe.data.published ? "Published" : "Draft"; pub.className = "badge " + (pe.data.published ? "pub" : "draft");
    document.getElementById("peView").href = `/p/${pe.data.slug}?preview=1`;
    toast("Saved. Changes are live on the site.");
    loadProperties().catch(() => {});
  } catch (e) { fail(e); btn.disabled = false; }
}

/* ---------- Photos ---------- */
function setupPhotos() {
  for (const kind of ["photo", "floorplan"]) {
    const drop = document.querySelector(`[data-drop="${kind}"]`), file = document.querySelector(`[data-file="${kind}"]`);
    drop.onclick = () => file.click();
    drop.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); file.click(); } };
    drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
    drop.ondragleave = () => drop.classList.remove("over");
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove("over"); uploadFiles(kind, e.dataTransfer.files); };
    file.onchange = () => { uploadFiles(kind, file.files); file.value = ""; };
    renderPhotoGrid(kind);
  }
}
function renderPhotoGrid(kind) {
  const grid = document.querySelector(`[data-grid="${kind}"]`); if (!grid) return;
  const list = pe.photos.filter(x => x.kind === kind);
  grid.innerHTML = list.length ? list.map((ph, i) => `<div class="photo" draggable="true" data-id="${ph.id}">
    <div class="im"><img src="${h(ph.thumbUrl)}" alt="${h(ph.label)}" loading="lazy"></div>
    ${i === 0 && kind === "photo" ? '<span class="badge cover" style="background:#111;color:#fff;border-color:#111">Cover</span>' : ""}
    <div class="pb"><input type="text" value="${h(ph.label)}" placeholder="Caption, e.g. Living room" data-label="${ph.id}" aria-label="Caption">
      <div class="pa"><span>
        <button type="button" class="btn icon sm ghost" data-mv="-1" data-id="${ph.id}" aria-label="Move left" ${i === 0 ? "disabled" : ""}>←</button>
        <button type="button" class="btn icon sm ghost" data-mv="1" data-id="${ph.id}" aria-label="Move right" ${i === list.length - 1 ? "disabled" : ""}>→</button>
        ${kind === "photo" && i > 0 ? `<button type="button" class="btn sm ghost" data-cover="${ph.id}">Make cover</button>` : ""}</span>
        <button type="button" class="btn icon sm ghost" data-rm="${ph.id}" aria-label="Delete photo" style="color:var(--danger)">×</button></div>
      <span class="muted small">${ph.width}×${ph.height} · ${Math.round(ph.bytes / 1024)} KB</span></div></div>`).join("")
    : `<div class="muted small">None yet.</div>`;

  grid.querySelectorAll("[data-label]").forEach(inp => inp.onchange = async () => {
    try { await PUT("/photos/" + inp.dataset.label, { label: inp.value }); pe.photos.find(x => x.id === Number(inp.dataset.label)).label = inp.value; toast("Caption saved"); } catch (e) { fail(e); }
  });
  grid.querySelectorAll("[data-rm]").forEach(b => b.onclick = async () => {
    if (!await confirmBox("Delete this photo from the site?", { ok: "Delete", danger: true })) return;
    try { await DEL("/photos/" + b.dataset.rm); pe.photos = pe.photos.filter(x => x.id !== Number(b.dataset.rm)); renderPhotoGrid(kind); renderTabs(); liveBits(); toast("Photo deleted"); } catch (e) { fail(e); }
  });
  const move = (id, to) => {
    const ids = list.map(x => x.id), from = ids.indexOf(id);
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    savePhotoOrder(kind, ids);
  };
  grid.querySelectorAll("[data-mv]").forEach(b => b.onclick = () => { const id = Number(b.dataset.id); move(id, list.findIndex(x => x.id === id) + Number(b.dataset.mv)); });
  grid.querySelectorAll("[data-cover]").forEach(b => b.onclick = () => move(Number(b.dataset.cover), 0));
  // drag & drop reorder
  let dragId = null;
  grid.querySelectorAll(".photo").forEach(card => {
    card.ondragstart = e => { dragId = Number(card.dataset.id); card.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; };
    card.ondragend = () => card.classList.remove("dragging");
    card.ondragover = e => { if (dragId == null) return; e.preventDefault(); card.classList.add("over"); };
    card.ondragleave = () => card.classList.remove("over");
    card.ondrop = e => { e.preventDefault(); card.classList.remove("over"); if (dragId == null) return; const to = list.findIndex(x => x.id === Number(card.dataset.id)); move(dragId, to); dragId = null; };
  });
}
async function savePhotoOrder(kind, ids) {
  const others = pe.photos.filter(x => x.kind !== kind);
  pe.photos = [...others, ...ids.map(id => pe.photos.find(x => x.id === id))];
  renderPhotoGrid(kind);
  try { await PUT(`/properties/${pe.id}/photos/order`, { ids }); } catch (e) { fail(e); }
}
function uploadFiles(kind, files) {
  const imgs = [...files].filter(f => f.type.startsWith("image/"));
  if (!imgs.length) return toast("Please choose image files (JPG, PNG or WebP).", "error");
  const fd = new FormData(); imgs.forEach(f => fd.append("files", f));
  const prog = document.querySelector(`[data-prog="${kind}"]`), bar = prog.querySelector("i");
  prog.classList.remove("hide"); bar.style.width = "2%";
  const xhr = new XMLHttpRequest();
  xhr.open("POST", `/api/admin/properties/${pe.id}/photos?kind=${kind}`);
  xhr.setRequestHeader("X-Requested-With", "backoffice");
  xhr.upload.onprogress = e => { if (e.lengthComputable) bar.style.width = Math.max(2, e.loaded / e.total * 90) + "%"; };
  xhr.onload = async () => {
    bar.style.width = "100%"; setTimeout(() => prog.classList.add("hide"), 400);
    let r = {}; try { r = JSON.parse(xhr.responseText); } catch {}
    if (xhr.status >= 400) return toast(r.error || "Upload failed", "error");
    toast(`${r.added} image${r.added === 1 ? "" : "s"} added${r.failed?.length ? `. Couldn't read: ${r.failed.join(", ")}` : ""}`, r.failed?.length ? "error" : "");
    const fresh = await GET("/properties/" + pe.id); pe.photos = fresh.photos;
    renderPhotoGrid(kind); renderTabs(); loadProperties().catch(() => {});
  };
  xhr.onerror = () => { prog.classList.add("hide"); toast("Upload failed. Check your connection.", "error"); };
  xhr.send(fd);
}

/* ======================= Campaign links ======================= */
const campaignUrl = c => {
  const p = state.properties.find(x => x.id === c.property_id);
  const target = p || state.properties.find(x => x.featured) || state.properties[0];
  return `${location.origin}${target ? "/p/" + target.slug : "/"}?src=${c.source}${c.open_booking ? "#book" : ""}`;
};
async function vCampaigns() {
  const [list] = await Promise.all([GET("/campaigns"), loadProperties()]);
  view().innerHTML = `
  <div class="ph"><div><h1>Campaign links</h1><p>Create a tracked link for each ad, SMS blast or post, so you can see which one brings visitors and bookings.</p></div>
    <div class="acts"><button class="btn dark" id="cNew">+ New campaign link</button></div></div>
  ${list.length ? `<div class="tw"><table><thead><tr><th>Campaign</th><th>Link</th><th class="num">Visitors</th><th class="num">Bookings</th><th class="num">WhatsApp</th><th class="num">Calls</th><th class="num">Conversion</th><th></th></tr></thead><tbody>
    ${list.map(c => `<tr><td><b>${h(c.name)}</b><div class="muted small">${h(c.channel || "–")}${c.property ? " · " + h(c.property) : ""}</div></td>
      <td style="min-width:240px"><div class="linkbox"><code>${h(campaignUrl(c))}</code><button class="btn sm" data-copy="${h(campaignUrl(c))}">Copy</button></div></td>
      <td class="num">${num(c.visitors)}</td><td class="num">${num(c.bookings)}</td><td class="num">${num(c.whatsapp)}</td><td class="num">${num(c.calls)}</td>
      <td class="num">${pct(c.bookings + c.whatsapp + c.calls, c.visitors)}</td>
      <td class="nowrap"><button class="btn sm ghost" data-edit="${c.id}">Edit</button><button class="btn sm ghost" data-del="${c.id}" style="color:var(--danger)">Delete</button></td></tr>`).join("")}
    </tbody></table></div>` : `<div class="card empty">No campaign links yet. Create one for the MTN BrandX message first.</div>`}
  <p class="muted small" style="margin-top:12px">Tip: SMS messages are short. If the link is too long, use your own short domain, or a link shortener that keeps the <b>?src=</b> part.</p>`;
  document.getElementById("cNew").onclick = () => editCampaign(null);
  view().querySelectorAll("[data-copy]").forEach(b => b.onclick = () => copy(b.dataset.copy));
  view().querySelectorAll("[data-edit]").forEach(b => b.onclick = () => editCampaign(list.find(c => c.id === Number(b.dataset.edit))));
  view().querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    const c = list.find(x => x.id === Number(b.dataset.del));
    if (!await confirmBox(`Delete "${c.name}"? Its past visits and bookings stay in the reports under the code "${c.source}".`, { ok: "Delete", danger: true })) return;
    try { await DEL("/campaigns/" + c.id); toast("Deleted"); vCampaigns().catch(fail); } catch (e) { fail(e); }
  });
}
function editCampaign(c) {
  const isNew = !c;
  c = c || { name: "", source: "", channel: CHANNELS[0], property_id: (state.properties.find(p => p.featured) || {}).id || "", open_booking: 0, notes: "" };
  let codeTouched = !isNew;
  const m = overlay({ title: isNew ? "New campaign link" : "Edit campaign link", body: `
    <div class="f"><label>Campaign name</label><input type="text" id="cName" value="${h(c.name)}" placeholder="MTN BrandX – December"></div>
    <div class="f"><label>Tracking code</label><input type="text" id="cSrc" value="${h(c.source)}" placeholder="mtn_brandx_dec"><span class="hint">Letters, numbers, _ and - only. Appears in reports and in the link.</span></div>
    <div class="g g2"><div class="f"><label>Channel</label><select id="cCh">${[...new Set([...CHANNELS, c.channel].filter(Boolean))].map(x => `<option${x === c.channel ? " selected" : ""}>${h(x)}</option>`).join("")}</select></div>
      <div class="f"><label>Property</label><select id="cProp">${propOptions(c.property_id)}</select></div></div>
    <label class="chk"><input type="checkbox" id="cOpen" ${c.open_booking ? "checked" : ""}><span>Open the booking form straight away<small>Visitors land on the page with the booking pop-up already open.</small></span></label>
    <div class="f"><label>Notes</label><textarea id="cNotes" rows="2" placeholder="Budget, audience, send date…">${h(c.notes)}</textarea></div>
    <div class="f"><span class="lbl">Your link</span><div class="linkbox"><code id="cUrl"></code><button class="btn sm" type="button" id="cCopy">Copy</button></div><span class="hint" id="cLen"></span></div>`,
    footer: `<button class="btn" data-c>Cancel</button><button class="btn dark" data-ok>${isNew ? "Create link" : "Save"}</button>` });
  const upd = () => {
    if (!codeTouched) m.$("#cSrc").value = codeify(m.$("#cName").value);
    const url = campaignUrl({ source: codeify(m.$("#cSrc").value) || "code", property_id: Number(m.$("#cProp").value), open_booking: m.$("#cOpen").checked });
    m.$("#cUrl").textContent = url; m.$("#cLen").textContent = `${url.length} characters`;
  };
  m.$("#cSrc").oninput = () => { codeTouched = true; upd(); };
  ["#cName", "#cProp", "#cOpen"].forEach(s => m.$(s).addEventListener(s === "#cName" ? "input" : "change", upd));
  m.$("#cCopy").onclick = () => copy(m.$("#cUrl").textContent);
  m.$("[data-c]").onclick = m.close;
  m.$("[data-ok]").onclick = async () => {
    const body = { name: m.$("#cName").value, source: codeify(m.$("#cSrc").value || m.$("#cName").value), channel: m.$("#cCh").value,
      property_id: m.$("#cProp").value || null, open_booking: m.$("#cOpen").checked, notes: m.$("#cNotes").value };
    try { if (isNew) await POST("/campaigns", body); else await PUT("/campaigns/" + c.id, body); toast("Saved"); m.close(); vCampaigns().catch(fail); } catch (e) { fail(e); }
  };
  upd();
}

/* ======================= Settings ======================= */
const STABS = [["company", "Company & legal"], ["home", "Homepage"], ["contact", "Contact & WhatsApp"], ["booking", "Viewings"], ["notifications", "Email alerts"], ["site", "Website"]];
let sTab = "company", sDraft = null;
async function vSettings() {
  state.settings = await GET("/settings");
  sDraft = clone(state.settings);
  leaveGuard = () => sDraft && JSON.stringify(sDraft[sTab]) !== JSON.stringify(state.settings[sTab]);
  view().innerHTML = `<div class="ph"><div><h1>Settings</h1><p>These apply to the whole site and every property.</p></div></div>
    <div class="tabs" id="sTabs"></div><div id="sBody"></div>`;
  renderSettings();
}
function renderSettings() {
  document.getElementById("sTabs").innerHTML = STABS.map(([k, t]) => `<button type="button" data-t="${k}" class="${k === sTab ? "on" : ""}">${t}</button>`).join("");
  document.querySelectorAll("#sTabs button").forEach(b => b.onclick = async () => {
    if (leaveGuard() && !await confirmBox("You have unsaved changes on this tab. Leave without saving?", { ok: "Leave", danger: true })) return;
    sDraft[sTab] = clone(state.settings[sTab]); sTab = b.dataset.t; renderSettings();
  });
  const s = sDraft[sTab], body = document.getElementById("sBody");
  const txt = (k, label, hint = "", attrs = "") => `<div class="f"><label>${label}</label><input type="text" data-s="${k}" value="${h(s[k])}" ${attrs}>${hint ? `<span class="hint">${hint}</span>` : ""}</div>`;
  const area = (k, label, hint = "", rows = 3) => `<div class="f"><label>${label}</label><textarea data-s="${k}" rows="${rows}">${h(s[k])}</textarea>${hint ? `<span class="hint">${hint}</span>` : ""}</div>`;
  const sw = (k, label) => `<label class="sw"><input type="checkbox" data-s="${k}" ${s[k] ? "checked" : ""}><i></i>${label}</label>`;
  const chips = (k, label, hint, inputType = "text", ph = "") => `<div class="f"><span class="lbl">${label}</span>
    <div class="chips">${s[k].map((v, i) => `<span class="chip">${h(k === "blocked" ? fmtDate(v, { year: "numeric" }) : v)}<button type="button" data-chipdel="${k}" data-i="${i}" aria-label="Remove">×</button></span>`).join("") || '<span class="muted small">None</span>'}</div>
    <div class="inline"><input type="${inputType}" data-chipnew="${k}" placeholder="${h(ph)}" style="max-width:220px"><button type="button" class="btn sm" data-chipadd="${k}">Add</button></div>
    ${hint ? `<span class="hint">${hint}</span>` : ""}</div>`;
  const F = {
    company: () => `<div class="card form-grid" style="max-width:720px">
      ${txt("name", "Company name", "Shown at the top of the page and in the footer.")}
      ${txt("tagline", "What the company does", "Shown under the name, e.g. Estate Surveyors & Valuers, Arbitrators, Town & Country Planners and Project Managers")}
      <div class="g g2">${txt("rc", "RC number", "", 'placeholder="RC 1234567"')}${txt("privacyEmail", "Privacy contact email")}</div>
      ${txt("address", "Office address")}
      ${area("privacyNotice", "Privacy notice", "Shown in the footer and the booking form. {privacyEmail} is replaced with the email above.", 4)}
      ${area("disclaimer", "Footer disclaimer", "", 2)}</div>`,
    home: () => `<div class="card form-grid" style="max-width:720px">
      <div class="note">The text on the company homepage (${h(location.origin)}/). Property pages are edited under Properties. <a href="/" target="_blank" rel="noopener">Open the homepage</a></div>
      ${txt("heroEyebrow", "Small line above the headline")}
      ${area("heroTitle", "Headline", "Each line here becomes a line on the page. Keep it short: 2 lines of 2–4 words work best.", 2)}
      ${area("heroText", "Text under the headline", "", 2)}
      ${area("services", "Services", "One service per line, written as: Title | short description. The first 6 look best.", 7)}
      ${area("approach", "How we work (steps)", "One step per line, written as: Title | short description.", 5)}
      ${txt("aboutTitle", "About: opening sentence", "Shown large, and lights up word by word as visitors scroll.")}
      ${area("about", "About: text", "Leave an empty line between paragraphs. The first paragraph joins the large opening sentence.", 6)}
      ${txt("contactTitle", "Contact section headline")}</div>`,
    contact: () => `<div class="card form-grid" style="max-width:720px">
      <div class="g g2">${txt("callNumber", "Phone number to dial", "International format, e.g. +2348031234567", 'inputmode="tel"')}${txt("callDisplay", "Phone number as shown", "How it's written on the page, e.g. 0803 123 4567")}</div>
      ${txt("otherPhones", "Other phone numbers", "Listed on the homepage. Separate with commas.")}
      <div class="g g2">${txt("email", "Main email", "", 'inputmode="email"')}${txt("otherEmails", "Other emails", "Separate with commas.")}</div>
      ${txt("whatsapp", "WhatsApp number", "Digits only, with country code: 2348031234567", 'inputmode="numeric"')}
      ${area("whatsappGreeting", "WhatsApp opening message", "Pre-filled when a visitor taps WhatsApp. You can use {title}, {area} and {price}. Each property can override it.")}
      <div class="inline"><a class="btn sm" id="testWa" target="_blank" rel="noopener">Test WhatsApp link</a><a class="btn sm" id="testCall">Test call link</a></div></div>`,
    booking: () => `<div class="card form-grid" style="max-width:760px">
      ${sw("enabled", "Accept viewing bookings on the website")}
      <div class="f"><span class="lbl">Viewing days</span><div class="days">${[1, 2, 3, 4, 5, 6, 0].map(d => `<label><input type="checkbox" data-day="${d}" ${s.days.includes(d) ? "checked" : ""}><span>${DAYS[d]}</span></label>`).join("")}</div></div>
      ${chips("slots", "Viewing times", "Visitors pick one of these. Written exactly as you want them shown.", "text", "e.g. 11:00 AM")}
      <div class="g g3"><div class="f"><label>Bookings per time slot</label><input type="number" min="1" max="50" data-s="capacity" data-n value="${s.capacity}"><span class="hint">When full, the slot shows as booked.</span></div>
        <div class="f"><label>Earliest booking</label><input type="number" min="0" max="30" data-s="leadDays" data-n value="${s.leadDays}"><span class="hint">Days from today (0 = same day).</span></div>
        <div class="f"><label>Latest booking</label><input type="number" min="1" max="365" data-s="windowDays" data-n value="${s.windowDays}"><span class="hint">Days ahead.</span></div></div>
      ${chips("blocked", "Closed dates", "Public holidays or days the team is away.", "date")}
      ${chips("visitTypes", "Viewing types", "", "text", "e.g. Virtual tour")}
      ${txt("intro", "Text at the top of the booking form")}
      ${txt("successText", "Message after booking", "{phone} is replaced with the visitor's number.")}</div>`,
    notifications: () => `<div class="card form-grid" style="max-width:720px">
      ${sw("emailEnabled", "Email the team when a viewing is booked")}
      ${txt("to", "Send alerts to", "Separate several emails with commas.", 'placeholder="sales@company.com, manager@company.com"')}
      <div class="note">Uses your email provider's SMTP details. For Gmail, use <b>smtp.gmail.com</b>, port <b>465</b> with SSL, and an <b>app password</b> (not your normal password).</div>
      <div class="g g3">${txt("smtpHost", "SMTP server", "", 'placeholder="smtp.gmail.com"')}<div class="f"><label>Port</label><input type="number" data-s="smtpPort" data-n value="${s.smtpPort}"></div>
        <div class="f"><span class="lbl">&nbsp;</span>${sw("smtpSecure", "Use SSL")}</div></div>
      <div class="g g2">${txt("smtpUser", "Username")}<div class="f"><label>Password</label><input type="password" data-s="smtpPass" autocomplete="new-password" placeholder="${state.settings.notifications.hasPass ? "Saved (leave empty to keep)" : ""}"></div></div>
      ${txt("from", "Send from", "Usually the same as the username.")}
      <div><button type="button" class="btn sm" id="testMail">Send test email</button> <span class="muted small">Save first.</span></div></div>`,
    site: () => `<div class="card form-grid" style="max-width:720px">
      ${sw("announcementEnabled", "Show an announcement bar")}
      ${txt("announcement", "Announcement text", "e.g. December offer: 5% off outright payment. Ends 31 Dec.")}
      ${txt("gaId", "Google Analytics ID (optional)", "e.g. G-XXXXXXX. The back office tracks visits on its own, so this is only needed if you use Google Analytics too.")}
      ${sw("maintenance", "Maintenance mode (hide the site from the public)")}
      ${txt("maintenanceText", "Maintenance message")}</div>`
  };
  body.innerHTML = F[sTab]() + `<div class="savebar" style="max-width:${sTab === "booking" ? 760 : 720}px"><span class="msg" id="sMsg"></span><button class="btn" id="sReset">Discard</button><button class="btn dark" id="sSave">Save</button></div>`;
  if (sTab === "site") demoCard(body);
  const dirtyUI = () => { const d = leaveGuard(); document.getElementById("sMsg").textContent = d ? "You have unsaved changes" : "All changes saved"; document.querySelector("#sBody .savebar").classList.toggle("dirty", d); };
  dirtyUI();
  body.oninput = body.onchange = e => {
    const el = e.target;
    if (el.dataset.s) { s[el.dataset.s] = el.type === "checkbox" ? el.checked : el.dataset.n !== undefined ? Number(el.value) : el.value; }
    if (el.dataset.day) { const d = Number(el.dataset.day); s.days = el.checked ? [...new Set([...s.days, d])] : s.days.filter(x => x !== d); }
    dirtyUI(); testLinks();
  };
  body.onclick = e => {
    const add = e.target.closest("[data-chipadd]"), del = e.target.closest("[data-chipdel]");
    if (add) { const k = add.dataset.chipadd, inp = body.querySelector(`[data-chipnew="${k}"]`), v = inp.value.trim(); if (v && !s[k].includes(v)) { s[k].push(v); if (k === "blocked") s[k].sort(); } renderSettings(); body.querySelector(`[data-chipnew="${k}"]`)?.focus(); }
    if (del) { s[del.dataset.chipdel].splice(Number(del.dataset.i), 1); renderSettings(); }
  };
  body.querySelectorAll("[data-chipnew]").forEach(i => i.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); body.querySelector(`[data-chipadd="${i.dataset.chipnew}"]`).click(); } });
  function testLinks() {
    const wa = document.getElementById("testWa"); if (wa) wa.href = `https://wa.me/${waNum(s.whatsapp)}?text=${encodeURIComponent(fill(s.whatsappGreeting, { title: "3-Bedroom Apartment", area: "Lekki", price: "₦120,000,000" }))}`;
    const cl = document.getElementById("testCall"); if (cl) cl.href = "tel:" + s.callNumber;
  }
  testLinks();
  document.getElementById("sReset").onclick = () => { sDraft[sTab] = clone(state.settings[sTab]); renderSettings(); };
  document.getElementById("sSave").onclick = async () => {
    try {
      await PUT("/settings/" + sTab, s);
      state.settings = await GET("/settings"); sDraft[sTab] = clone(state.settings[sTab]);
      if (sTab === "booking" || sTab === "company") state.me = await GET("/me");
      toast("Settings saved"); renderSettings();
    } catch (e) { fail(e); }
  };
  document.getElementById("testMail")?.addEventListener("click", async () => {
    try { await POST("/settings/test-email"); toast("Test email sent"); } catch (e) { fail(e); }
  });
}

/* ---------- Demo data card (Settings → Website) ---------- */
async function demoCard(body) {
  const card = document.createElement("div");
  card.className = "card"; card.style.cssText = "max-width:720px;margin-top:20px";
  card.innerHTML = `<h2>Demo data</h2>
    <p class="muted small" style="margin-bottom:12px">Fills the site with sample photos, about 2,000 visitors over 30 days, around 90 bookings, 4 campaign links,
      5 sample listings for the properties page, a draft property and 3 demo team members, so you can see how everything looks in use. Your own account and the property's text aren't changed.</p>
    <div id="demoState" class="muted small">Checking…</div>`;
  body.appendChild(card);
  const st = card.querySelector("#demoState");
  const show = loaded => {
    st.className = "";
    st.innerHTML = loaded
      ? `<div class="warnbox" style="margin-bottom:10px">Demo data is loaded. <b>Remove it before the real campaign goes out</b>, or the sample visits and bookings will mix with real ones.</div>
         <button class="btn danger" id="demoDel">Remove demo data</button>`
      : `<button class="btn dark" id="demoAdd">Load demo data</button>`;
    st.querySelector("#demoAdd")?.addEventListener("click", async e => {
      if (!await confirmBox("Add sample photos, visitors, bookings, campaign links and demo team members to the site? You can remove all of it again with one click.", { ok: "Load demo data", title: "Load demo data?" })) return;
      e.target.disabled = true; e.target.textContent = "Loading… (about 10 seconds)";
      try {
        const r = await POST("/demo");
        show(true);
        st.insertAdjacentHTML("afterbegin", `<div class="note" style="margin-bottom:10px">Added ${num(r.bookings)} bookings and ${num(r.events)} visitor events.<br>
          Demo team sign-ins: <b>bisi@demo.local</b>, <b>chidi@demo.local</b> (Sales) and <b>funke@demo.local</b> (Editor).<br>
          Password for all three, <b>shown only once</b>: <code style="font-size:14px">${h(r.password)}</code> <button class="btn sm" type="button" id="demoCopy">Copy</button></div>`);
        st.querySelector("#demoCopy").onclick = () => copy(r.password);
        toast("Demo data loaded");
        loadProperties().catch(() => {}); loadTeam().catch(() => {}); refreshPill();
      } catch (err) { fail(err); show(false); }
    });
    st.querySelector("#demoDel")?.addEventListener("click", async e => {
      if (!await confirmBox("Remove all demo photos, visitors, bookings, campaign links, the sample listings, the draft property and the demo team accounts? Real data isn't touched.", { ok: "Remove demo data", danger: true, title: "Remove demo data?" })) return;
      e.target.disabled = true; e.target.textContent = "Removing…";
      try { await DEL("/demo"); toast("Demo data removed"); show(false); loadProperties().catch(() => {}); loadTeam().catch(() => {}); refreshPill(); }
      catch (err) { fail(err); show(true); }
    });
  };
  try { show((await GET("/demo")).loaded); } catch (e) { st.textContent = e.message; }
}

/* ======================= Users ======================= */
const ROLES = { admin: "Admin: everything, including settings and users", editor: "Editor: properties, campaigns and bookings", sales: "Sales: dashboard and bookings only" };
async function vUsers() {
  const list = await GET("/users");
  view().innerHTML = `<div class="ph"><div><h1>Users</h1><p>People who can sign in to this back office.</p></div><div class="acts"><button class="btn dark" id="uNew">+ Add user</button></div></div>
    <div class="tw"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Last sign-in</th><th></th></tr></thead><tbody>
    ${list.map(u => `<tr><td><b>${h(u.name)}</b>${u.id === state.me.id ? ' <span class="muted small">(you)</span>' : ""}</td><td>${h(u.email)}</td><td>${h(u.role)}</td>
      <td>${u.active ? '<span class="badge pub">Active</span>' : '<span class="badge draft">Disabled</span>'}</td><td class="small">${fmtDT(u.last_login)}</td>
      <td class="nowrap"><button class="btn sm ghost" data-edit="${u.id}">Edit</button>${u.id !== state.me.id ? `<button class="btn sm ghost" data-del="${u.id}" style="color:var(--danger)">Delete</button>` : ""}</td></tr>`).join("")}
    </tbody></table></div>
    <div class="card" style="margin-top:14px"><h2>Roles</h2>${Object.values(ROLES).map(r => `<p class="small">${h(r)}</p>`).join("")}</div>`;
  document.getElementById("uNew").onclick = () => editUser(null);
  view().querySelectorAll("[data-edit]").forEach(b => b.onclick = () => editUser(list.find(u => u.id === Number(b.dataset.edit))));
  view().querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    const u = list.find(x => x.id === Number(b.dataset.del));
    if (!await confirmBox(`Delete ${u.name}'s account? They won't be able to sign in. To pause access instead, edit and disable it.`, { ok: "Delete", danger: true })) return;
    try { await DEL("/users/" + u.id); toast("User deleted"); vUsers().catch(fail); loadTeam(); } catch (e) { fail(e); }
  });
}
function editUser(u) {
  const isNew = !u; u = u || { name: "", email: "", role: "sales", active: 1 };
  const m = overlay({ title: isNew ? "Add user" : `Edit ${u.name}`, body: `
    <div class="f"><label>Name</label><input type="text" id="uN" value="${h(u.name)}"></div>
    <div class="f"><label>Email</label><input type="email" id="uE" value="${h(u.email)}" ${isNew ? "" : "disabled"}></div>
    <div class="f"><label>Role</label><select id="uR">${Object.entries(ROLES).map(([k, t]) => `<option value="${k}"${k === u.role ? " selected" : ""}>${h(t)}</option>`).join("")}</select></div>
    ${isNew ? "" : `<label class="sw"><input type="checkbox" id="uA" ${u.active ? "checked" : ""}><i></i>Account active</label>`}
    <div class="f"><label>${isNew ? "Password" : "Reset password"}</label><input type="text" id="uP" autocomplete="off" placeholder="${isNew ? "At least 8 characters" : "Leave empty to keep the current password"}">
      <span class="hint">Share it with them privately. They can change it under My account.</span>
      <button type="button" class="btn sm" id="uGen" style="justify-self:start">Generate a password</button></div>`,
    footer: `<button class="btn" data-c>Cancel</button><button class="btn dark" data-ok>${isNew ? "Add user" : "Save"}</button>` });
  m.$("#uGen").onclick = () => { const a = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"; m.$("#uP").value = Array.from(crypto.getRandomValues(new Uint32Array(12)), x => a[x % a.length]).join(""); };
  m.$("[data-c]").onclick = m.close;
  m.$("[data-ok]").onclick = async () => {
    const body = { name: m.$("#uN").value, role: m.$("#uR").value, password: m.$("#uP").value };
    try {
      if (isNew) await POST("/users", { ...body, email: m.$("#uE").value });
      else await PUT("/users/" + u.id, { ...body, active: m.$("#uA").checked });
      toast("Saved"); m.close(); vUsers().catch(fail); loadTeam();
    } catch (e) { fail(e); }
  };
}

/* ======================= Activity log ======================= */
let aq = { page: 1, entity: "" };
async function vActivity() {
  const d = await GET(`/audit?page=${aq.page}${aq.entity ? "&entity=" + aq.entity : ""}`);
  view().innerHTML = `<div class="ph"><div><h1>Activity log</h1><p>Who changed what, and when.</p></div>
    <div class="acts"><select id="aEnt" aria-label="Filter"><option value="">Everything</option>${["booking", "property", "photos", "photo", "campaign", "settings", "user", "bookings"].map(x => `<option value="${x}"${x === aq.entity ? " selected" : ""}>${x}</option>`).join("")}</select></div></div>
    <div class="tw"><table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>What</th><th>Details</th></tr></thead><tbody>
    ${d.rows.map(r => `<tr><td class="nowrap small">${fmtDT(r.ts)}</td><td>${h(r.user_name || "–")}</td><td>${h(r.action)}</td><td class="small">${h(r.entity || "")} ${h(r.entity_id || "")}</td><td class="small">${h(r.detail || "")}</td></tr>`).join("")
      || `<tr><td colspan="5" class="empty">Nothing yet.</td></tr>`}</tbody></table></div>
    <div class="pager"><span>${num(d.total)} entries</span><span><button class="btn sm" id="aPrev" ${d.page <= 1 ? "disabled" : ""}>Newer</button>
      <button class="btn sm" id="aNext" ${d.page * d.size >= d.total ? "disabled" : ""}>Older</button></span></div>`;
  document.getElementById("aEnt").onchange = e => { aq = { page: 1, entity: e.target.value }; vActivity().catch(fail); };
  document.getElementById("aPrev").onclick = () => { aq.page--; vActivity().catch(fail); };
  document.getElementById("aNext").onclick = () => { aq.page++; vActivity().catch(fail); };
}

/* ======================= My account ======================= */
function vAccount() {
  view().innerHTML = `<div class="ph"><div><h1>My account</h1><p>${h(state.me.name)} · ${h(state.me.email)} · ${h(state.me.role)}</p></div></div>
    <form class="card form-grid" id="pw" style="max-width:440px"><h2>Change password</h2>
      <div class="f"><label>Current password</label><input type="password" id="pc" autocomplete="current-password"></div>
      <div class="f"><label>New password</label><input type="password" id="pn" autocomplete="new-password"><span class="hint">At least 8 characters.</span></div>
      <div class="f"><label>Repeat new password</label><input type="password" id="pr" autocomplete="new-password"></div>
      <button class="btn dark" type="submit" style="justify-self:start">Update password</button></form>`;
  document.getElementById("pw").onsubmit = async e => {
    e.preventDefault();
    const pn = document.getElementById("pn").value;
    if (pn !== document.getElementById("pr").value) return toast("The new passwords don't match.", "error");
    try { await POST("/me/password", { current: document.getElementById("pc").value, password: pn }); toast("Password updated"); e.target.reset(); } catch (err) { fail(err); }
  };
}

/* ======================= Start ======================= */
(async () => {
  try {
    const r = await fetch("/api/admin/me", { credentials: "same-origin" });
    if (r.ok) { await boot(); return; }
  } catch {}
  renderLogin();
})();
})();
