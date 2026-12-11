// Password hashing (scrypt), cookie sessions and role checks
const crypto = require("crypto");
const { db, now } = require("./db");

const COOKIE = "bo_session";
const SESSION_DAYS = 7;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(pw, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}
function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored).split(":");
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, salt, 64);
  const real = Buffer.from(hash, "hex");
  return real.length === test.length && crypto.timingSafeEqual(real, test);
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function createSession(res, req, userId) {
  const token = crypto.randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  db.prepare("INSERT INTO sessions(token, user_id, expires) VALUES(?,?,?)").run(token, userId, expires);
  db.prepare("DELETE FROM sessions WHERE expires < ?").run(now());
  const secure = req.secure ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${secure}`);
}
function destroySession(req, res) {
  const t = parseCookies(req)[COOKIE];
  if (t) db.prepare("DELETE FROM sessions WHERE token = ?").run(t);
  res.setHeader("Set-Cookie", `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}

function currentUser(req) {
  const t = parseCookies(req)[COOKIE];
  if (!t) return null;
  const row = db.prepare(`SELECT u.id, u.name, u.email, u.role, u.active FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires > ?`).get(t, now());
  return row && row.active ? row : null;
}

// What each role can do
const ROLE_RIGHTS = {
  admin:  ["dashboard", "bookings", "properties", "campaigns", "settings", "users", "audit"],
  editor: ["dashboard", "bookings", "properties", "campaigns"],
  sales:  ["dashboard", "bookings"]
};
const can = (user, area) => !!user && (ROLE_RIGHTS[user.role] || []).includes(area);

function requireUser(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: "Please sign in." });
  // Simple CSRF guard: state-changing admin calls must come from our own JS
  if (req.method !== "GET" && req.get("X-Requested-With") !== "backoffice")
    return res.status(403).json({ error: "Bad request origin." });
  req.user = user;
  next();
}
const requireRight = area => (req, res, next) =>
  can(req.user, area) ? next() : res.status(403).json({ error: "You don't have access to this." });

// Very small in-memory rate limiter
function rateLimit({ windowMs, max, key = req => req.ip }) {
  const hits = new Map();
  return (req, res, next) => {
    const k = key(req), t = Date.now();
    const list = (hits.get(k) || []).filter(x => t - x < windowMs);
    list.push(t); hits.set(k, list);
    if (hits.size > 5000) hits.clear();
    if (list.length > max) return res.status(429).json({ error: "Too many requests. Please wait a moment and try again." });
    next();
  };
}

module.exports = { hashPassword, verifyPassword, createSession, destroySession, currentUser, requireUser, requireRight, can, ROLE_RIGHTS, rateLimit };
