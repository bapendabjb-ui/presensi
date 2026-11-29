import "./env.js";

import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cookieParser from "cookie-parser";

import "./async-errors.js"; // galat handler async -> error handler, bukan proses mati
import { BASE_PATH, url } from "./base.js";
import { initDb, dbInfo } from "./db.js";
import { checkPassword, issueSession, clearSession, currentUser, requirePage, requireAuth, initAuth } from "./auth.js";
import accountRouter from "./routes/account.js";
import eventsRouter from "./routes/events.js";
import participantsRouter from "./routes/participants.js";
import checkinRouter from "./routes/checkin.js";
import reportsRouter from "./routes/reports.js";
import publicRouter from "./routes/public.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "..", "public");

const app = express();
app.set("trust proxy", 1); // di belakang proxy Railway / Nginx aaPanel
app.use(express.json({ limit: "8mb" })); // muat untuk impor CSV besar
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());

/**
 * Seluruh halaman, aset, dan API dipasang di bawah BASE_PATH. Dengan
 * BASE_PATH=/presensi, alamatnya menjadi /presensi/, /presensi/api/…, dst.
 * Tanpa BASE_PATH, semuanya tetap di akar seperti sebelumnya.
 */
const site = express.Router();

/* ------------------------------ Versi aset -------------------------------- */
/**
 * Sidik jari isi seluruh CSS, JS, & gambar. Nilainya ditempelkan sebagai ?v= pada
 * setiap tautan aset di HTML, sehingga satu deploy baru otomatis mengubah
 * URL-nya. Tanpa ini, browser yang sudah menyimpan app.js lama akan terus
 * memakainya sampai cache kedaluwarsa — perubahan tidak muncul di layar.
 */
function computeAssetVersion() {
  const hash = crypto.createHash("sha1");
  for (const dir of ["css", "js", "vendor", "img"]) {
    const full = path.join(PUBLIC_DIR, dir);
    let entries = [];
    try {
      entries = fs.readdirSync(full).sort();
    } catch {
      continue; // folder vendor belum ada sebelum `npm run build`
    }
    for (const name of entries) {
      try {
        hash.update(name).update(fs.readFileSync(path.join(full, name)));
      } catch { /* lewati berkas yang tidak terbaca */ }
    }
  }
  return hash.digest("hex").slice(0, 10);
}

const ASSET_VERSION = computeAssetVersion();

/* --------------------------------- Static --------------------------------- */
const IS_PROD = process.env.NODE_ENV === "production";

site.use(
  express.static(PUBLIC_DIR, {
    index: false,
    // Aman menyimpan lama karena URL sudah bertanda versi.
    maxAge: IS_PROD ? "365d" : 0,
    setHeaders(res, filePath) {
      if (filePath.endsWith(".html")) res.setHeader("Cache-Control", "no-cache");
      else if (IS_PROD) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    },
  })
);

/**
 * Menyiapkan HTML sebelum dikirim:
 *  - setiap href="/…" dan src="/…" diberi awalan BASE_PATH;
 *  - tautan /css, /js, /vendor, /img diberi ?v=<versi aset>;
 *  - <meta name="base-path"> disisipkan, dibaca ui.js & login.js untuk
 *    membentuk URL dari JavaScript.
 * Isi <script> inline tidak disentuh: URL di dalamnya dibentuk lewat
 * UI.appUrl(), jadi mengubahnya di sini akan membuat awalan ganda.
 */
const ASSET_PATH = /^\/(?:css|js|vendor|img)\//;

function rewriteAttrs(html) {
  return html.replace(/(\s(?:href|src)=)(["'])(\/(?!\/)[^"']*)\2/g, (m, attr, quote, link) => {
    let out = url(link);
    if (ASSET_PATH.test(link) && !link.includes("?")) out += "?v=" + ASSET_VERSION;
    return attr + quote + out + quote;
  });
}

function prepareHtml(raw) {
  const html = raw
    // Bagian ganjil hasil split = blok <script>…</script>; hanya tag pembukanya
    // (yang memuat src) yang ditulis ulang.
    .split(/(<script\b[^>]*>[\s\S]*?<\/script>)/i)
    .map((part, i) => {
      if (i % 2 === 0) return rewriteAttrs(part);
      const end = part.indexOf(">") + 1;
      return rewriteAttrs(part.slice(0, end)) + part.slice(end);
    })
    .join("");

  return html.replace(/<head>/i, `<head>\n  <meta name="base-path" content="${BASE_PATH}" />`);
}

/** Menyajikan halaman HTML. Hasilnya disimpan di memori — berkasnya tidak berubah selama proses berjalan. */
const pageCache = new Map();

function page(name) {
  return (req, res) => {
    let html = pageCache.get(name);

    if (html === undefined) {
      html = prepareHtml(fs.readFileSync(path.join(PUBLIC_DIR, name), "utf8"));
      pageCache.set(name, html);
    }

    res.type("html").set("Cache-Control", "no-cache").send(html);
  };
}

/* ---------------------------------- Auth ---------------------------------- */
site.get("/healthz", (req, res) =>
  res.json({ ok: true, db: dbInfo().database, assets: ASSET_VERSION, base: BASE_PATH || "/" })
);

site.get("/login", (req, res) => {
  if (currentUser(req)) return res.redirect(url("/"));
  page("login.html")(req, res);
});

site.post("/api/login", async (req, res) => {
  if (!(await checkPassword(req.body?.password))) {
    return res.status(401).json({ error: "Password salah." });
  }
  issueSession(res);
  res.json({ ok: true });
});

site.post("/api/logout", (req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

site.get("/api/me", requireAuth, (req, res) => res.json({ user: req.user }));

/* ---------------------------------- API ----------------------------------- */
site.use("/api/account", accountRouter);
site.use("/api/events", eventsRouter);
site.use("/api/participants", participantsRouter);
site.use("/api/checkin", checkinRouter);
site.use("/api/reports", reportsRouter);
site.use("/api/public", publicRouter); // tanpa autentikasi — pendaftaran mandiri

/* --------------------------------- Halaman -------------------------------- */
site.get("/", requirePage, page("app.html"));
site.get("/kiosk", requirePage, page("kiosk.html"));
site.get("/badge/:id", requirePage, page("badge.html"));
site.get("/laporan/:id", requirePage, page("report.html"));
site.get("/poster/:id", requirePage, page("poster.html"));

/* Halaman pendaftaran mandiri — publik, dibuka pengunjung lewat QR. */
site.get("/daftar/:token", page("register.html"));

if (BASE_PATH) {
  // Router di-mount di "/presensi", jadi "/presensi" tanpa garis miring juga
  // masuk ke halaman utama. Arahkan ke bentuk bergaris miring supaya alamatnya
  // seragam. (Di balik Nginx, Nginx yang biasanya sudah mengerjakan ini.)
  app.get(BASE_PATH, (req, res, next) =>
    req.originalUrl === BASE_PATH ? res.redirect(301, url("/")) : next()
  );
  // Dibuka langsung tanpa sub-folder (mis. saat uji di lokal) -> ke halaman utama.
  app.get("/", (req, res) => res.redirect(url("/")));
}
app.use(BASE_PATH || "/", site);

/* --------------------------- 404 & error handler -------------------------- */
app.use((req, res) => {
  if (req.originalUrl.startsWith(url("/api/"))) {
    return res.status(404).json({ error: "Endpoint tidak ditemukan." });
  }
  res.status(404);
  page("404.html")(req, res);
});

app.use((err, req, res, next) => {
  // Galat permintaan dari body-parser (JSON rusak, terlalu besar) membawa
  // status 4xx sendiri — itu salah kiriman, bukan galat server.
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error("[error]", err);

  const message =
    status === 413
      ? "Data yang dikirim terlalu besar."
      : status !== 500
        ? "Permintaan tidak valid."
        : err.code === "ER_DUP_ENTRY"
          ? "Data sudah ada (duplikat)."
          : err.code === "ECONNREFUSED"
            ? "Tidak bisa terhubung ke MySQL. Pastikan servernya jalan."
            : err.message || "Terjadi kesalahan pada server.";
  if (res.headersSent) return next(err);
  res.status(status).json({ error: message });
});

/* ---------------------------------- Boot ---------------------------------- */
const PORT = Number(process.env.PORT) || 3000;
// HOST=127.0.0.1 di server kantor: aplikasi hanya bisa dicapai lewat Nginx.
const HOST = process.env.HOST || undefined;

try {
  await initDb();
  await initAuth();
  const { host, database } = dbInfo();
  app.listen(PORT, HOST, () => {
    console.log(`\n  Presensi siap`);
    console.log(`  → http://${HOST || "localhost"}:${PORT}${url("/")}`);
    console.log(`  → MySQL ${host}/${database}\n`);
  });
} catch (err) {
  console.error("\n  Gagal terhubung ke MySQL:", err.message);
  console.error("  Periksa MYSQL_URL atau MYSQLHOST/MYSQLUSER/MYSQLPASSWORD di .env\n");
  process.exit(1);
}
