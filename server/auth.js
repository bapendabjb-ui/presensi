import crypto from "node:crypto";
import { promisify } from "node:util";
import { BASE_PATH, url } from "./base.js";
import { one, run } from "./db.js";

const scrypt = promisify(crypto.scrypt);

const COOKIE = "presensi_sid";
const COOKIE_PATH = BASE_PATH || "/";
const MAX_AGE_MS = 1000 * 60 * 60 * 12; // 12 jam

export const PASSWORD_MIN = 8;
const PASSWORD_MAX = 200;

/* ------------------------------ Pengaturan ------------------------------ */
/* Tabel settings: pasangan nama -> nilai (lihat server/db.js). */
async function getSetting(name) {
  const row = await one("SELECT value FROM settings WHERE name = ?", [name]);
  return row ? row.value : null;
}

async function setSetting(name, value) {
  await run(
    "INSERT INTO settings (name, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)",
    [name, String(value)]
  );
}

/* ------------------------------ Sesi (cookie) ------------------------------ */
function secret() {
  return process.env.SESSION_SECRET || "presensi-dev-secret-ganti-di-produksi";
}

/**
 * Nomor versi sesi. Setiap token membawa nomor ini; begitu password diganti,
 * nomornya naik dan semua token lama (di perangkat lain) tidak berlaku lagi.
 * Disimpan di memori proses (aplikasi berjalan satu proses) dan di database.
 */
let sessionVersion = 0;

/** Muat versi sesi dari database. Dipanggil sekali saat aplikasi start. */
export async function initAuth() {
  sessionVersion = Number(await getSetting("session_version")) || 0;
}

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = crypto.createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${mac}`;
}

function verify(token) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const [body, mac] = token.split(".");
  const expected = crypto.createHmac("sha256", secret()).update(body).digest("base64url");
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    if (!payload.exp || payload.exp < Date.now()) return null;
    // Token dari sebelum fitur ini tidak membawa v -> dianggap versi 0.
    if ((payload.v || 0) !== sessionVersion) return null;
    return payload;
  } catch {
    return null;
  }
}

/* -------------------------------- Password -------------------------------- */
/** Hash scrypt: "scrypt$N$r$p$garam$hash" (base64url). */
async function hashPassword(password) {
  const N = 16384, r = 8, p = 1;
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 32, { N, r, p });
  return ["scrypt", N, r, p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

async function verifyHash(password, stored) {
  const [alg, N, r, p, salt, hash] = String(stored).split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const key = await scrypt(password, Buffer.from(salt, "base64url"), expected.length, {
    N: Number(N), r: Number(r), p: Number(p),
  });
  return crypto.timingSafeEqual(key, expected);
}

/**
 * Periksa password admin. Bila password sudah pernah diganti lewat panel, yang
 * berlaku hash di database; bila belum, ADMIN_PASSWORD dari .env.
 */
export async function checkPassword(input) {
  const password = String(input ?? "");
  if (password.length > PASSWORD_MAX) return false;

  const stored = await getSetting("admin_password_hash");
  if (stored) return verifyHash(password, stored);

  const expected = Buffer.from(process.env.ADMIN_PASSWORD || "admin123");
  const given = Buffer.from(password);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

/** Validasi password baru. Mengembalikan pesan galat, atau null bila sah. */
export function passwordProblem(password) {
  if (password.length < PASSWORD_MIN) return `Password baru minimal ${PASSWORD_MIN} karakter.`;
  if (password.length > PASSWORD_MAX) return `Password baru maksimal ${PASSWORD_MAX} karakter.`;
  if (!password.trim()) return "Password baru tidak boleh hanya berisi spasi.";
  return null;
}

/**
 * Simpan password admin baru (hash) dan naikkan versi sesi, sehingga semua
 * perangkat yang sedang login harus masuk ulang.
 */
export async function setAdminPassword(password) {
  await setSetting("admin_password_hash", await hashPassword(password));
  sessionVersion += 1;
  await setSetting("session_version", sessionVersion);
}

/* ------------------------------ Cookie & guard ------------------------------ */
export function issueSession(res, name = "Admin") {
  const token = sign({ name, exp: Date.now() + MAX_AGE_MS, v: sessionVersion });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    // Ikuti protokol permintaan, bukan NODE_ENV: di server kantor yang masih
    // http://, cookie ber-flag Secure akan dibuang browser dan login tidak
    // pernah "menempel". Di balik HTTPS (Railway / Let's Encrypt) req.secure
    // bernilai true lewat X-Forwarded-Proto, karena "trust proxy" aktif.
    secure: res.req.secure,
    maxAge: MAX_AGE_MS,
    path: COOKIE_PATH,
  });
}

export function clearSession(res) {
  res.clearCookie(COOKIE, { path: COOKIE_PATH });
}

export function currentUser(req) {
  return verify(req.cookies?.[COOKIE]);
}

/** Guard untuk endpoint API — balas 401 JSON. */
export function requireAuth(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: "Sesi berakhir. Silakan masuk lagi." });
  req.user = user;
  next();
}

/** Guard untuk halaman — arahkan ke /login. */
export function requirePage(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.redirect(url("/login") + "?next=" + encodeURIComponent(req.originalUrl));
  req.user = user;
  next();
}
