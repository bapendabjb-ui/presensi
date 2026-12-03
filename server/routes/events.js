import { Router } from "express";
import QRCode from "qrcode";
import { all, one, run } from "../db.js";
import { requireAuth } from "../auth.js";
import { url } from "../base.js";
import { slugify, toMysqlDate, makeToken } from "../util.js";
import { parseConfig, sanitizeConfig, FormError } from "../form.js";

const router = Router();
router.use(requireAuth);

const SELF_MODES = ["off", "daftar", "hadir"];
/** Status event. "nonaktif" = pendaftaran mandiri ditutup sementara oleh panitia. */
const STATUSES = ["draft", "aktif", "nonaktif", "selesai"];

/**
 * Token pendaftaran publik dibuat saat pendaftaran mandiri pertama kali
 * dinyalakan, lalu dipertahankan selamanya — QR yang sudah terlanjur
 * dicetak dan ditempel di lokasi acara harus tetap berfungsi.
 */
function resolveToken(mode, existingToken) {
  if (mode === "off") return existingToken ?? null;
  return existingToken || makeToken();
}

const STATS = `
  SELECT e.*,
         (SELECT COUNT(*) FROM participants p WHERE p.event_id = e.id) AS total_peserta,
         (SELECT COUNT(*) FROM checkins c WHERE c.event_id = e.id)     AS total_hadir
  FROM events e`;

/** Slug unik: tambahkan sufiks angka bila bentrok. */
async function uniqueSlug(name, ignoreId = null) {
  const base = slugify(name);
  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? base : `${base}-${i + 1}`;
    const clash = await one(
      "SELECT id FROM events WHERE slug = ? AND (? IS NULL OR id <> ?) LIMIT 1",
      [candidate, ignoreId, ignoreId]
    );
    if (!clash) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

router.get("/", async (req, res) => {
  const { q = "", status = "" } = req.query;
  const where = [];
  const params = [];
  if (q) { where.push("(e.name LIKE ? OR e.location LIKE ?)"); params.push(`%${q}%`, `%${q}%`); }
  if (status) { where.push("e.status = ?"); params.push(status); }
  const sql = `${STATS} ${where.length ? "WHERE " + where.join(" AND ") : ""}
               ORDER BY COALESCE(e.starts_at, e.created_at) DESC, e.id DESC`;
  res.json(await all(sql, params));
});

router.get("/:id", async (req, res) => {
  const event = await one(`${STATS} WHERE e.id = ?`, [req.params.id]);
  if (!event) return res.status(404).json({ error: "Event tidak ditemukan." });
  res.json(event);
});

router.post("/", async (req, res) => {
  const { name, description, location, starts_at, ends_at, status, color, self_register } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: "Nama event wajib diisi." });

  const mode = SELF_MODES.includes(self_register) ? self_register : "off";

  const result = await run(
    `INSERT INTO events (name, slug, description, location, starts_at, ends_at,
                         status, color, self_register, public_token)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      name.trim(),
      await uniqueSlug(name),
      description?.trim() || null,
      location?.trim() || null,
      toMysqlDate(starts_at),
      toMysqlDate(ends_at),
      STATUSES.includes(status) ? status : "aktif",
      color || "brand",
      mode,
      resolveToken(mode, null),
    ]
  );
  res.status(201).json(await one(`${STATS} WHERE e.id = ?`, [result.insertId]));
});

router.put("/:id", async (req, res) => {
  const existing = await one("SELECT * FROM events WHERE id = ?", [req.params.id]);
  if (!existing) return res.status(404).json({ error: "Event tidak ditemukan." });

  const { name, description, location, starts_at, ends_at, status, color, self_register } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: "Nama event wajib diisi." });

  const mode = SELF_MODES.includes(self_register) ? self_register : existing.self_register;

  await run(
    `UPDATE events
        SET name = ?, slug = ?, description = ?, location = ?,
            starts_at = ?, ends_at = ?, status = ?, color = ?,
            self_register = ?, public_token = ?
      WHERE id = ?`,
    [
      name.trim(),
      name.trim() === existing.name ? existing.slug : await uniqueSlug(name, existing.id),
      description?.trim() || null,
      location?.trim() || null,
      toMysqlDate(starts_at),
      toMysqlDate(ends_at),
      STATUSES.includes(status) ? status : existing.status,
      color || existing.color,
      mode,
      resolveToken(mode, existing.public_token),
      req.params.id,
    ]
  );
  res.json(await one(`${STATS} WHERE e.id = ?`, [req.params.id]));
});

/* ------------------------- Susunan form pendaftaran ------------------------- */
router.get("/:id/form", async (req, res) => {
  const event = await one(
    `SELECT id, name, self_register, public_token, form_config FROM events WHERE id = ?`,
    [req.params.id]
  );
  if (!event) return res.status(404).json({ error: "Event tidak ditemukan." });

  const { jawaban } = await one(
    "SELECT COUNT(*) AS jawaban FROM participants WHERE event_id = ? AND answers IS NOT NULL",
    [event.id]
  );

  res.json({
    event: {
      id: event.id,
      name: event.name,
      self_register: event.self_register,
      public_token: event.public_token,
    },
    config: parseConfig(event.form_config),
    jawaban: Number(jawaban) || 0,
  });
});

router.put("/:id/form", async (req, res) => {
  let config;
  try {
    config = sanitizeConfig(req.body);
  } catch (err) {
    if (err instanceof FormError) return res.status(400).json({ error: err.message, field: err.field });
    throw err;
  }

  const result = await run("UPDATE events SET form_config = ? WHERE id = ?", [
    JSON.stringify(config),
    req.params.id,
  ]);
  if (!result.affectedRows) return res.status(404).json({ error: "Event tidak ditemukan." });
  res.json({ ok: true, config });
});

/* ------------------- Tautan pendek (bit.ly / s.id / dsb.) ------------------- */
/**
 * Ikuti pengalihan tautan pendek sampai ketemu tautan pendaftaran event ini.
 * Berhenti begitu path-nya ".../daftar/<token>" — alamat itu sendiri tidak
 * dipanggil, karena server sering tidak bisa memanggil IP publiknya sendiri.
 */
async function cekTujuan(shortUrl, token) {
  const target = "/daftar/" + token;
  let current = shortUrl;
  for (let hop = 0; hop < 6; hop++) {
    if (new URL(current).pathname.endsWith(target)) return { status: "cocok", tujuan: current };
    let res;
    try {
      res = await fetch(current, {
        redirect: "manual",
        signal: AbortSignal.timeout(6000),
        headers: { "User-Agent": "Presensi (pemeriksa tautan)" },
      });
    } catch {
      return { status: "tak-terjangkau" };
    }
    const lokasi = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && lokasi) {
      current = new URL(lokasi, current).href;
      continue;
    }
    return { status: "tidak-cocok", tujuan: current };
  }
  return { status: "tidak-cocok", tujuan: current };
}

router.put("/:id/short-url", async (req, res) => {
  const event = await one("SELECT id, public_token FROM events WHERE id = ?", [req.params.id]);
  if (!event) return res.status(404).json({ error: "Event tidak ditemukan." });

  const masukan = String(req.body?.short_url ?? "").trim();
  if (!masukan) {
    await run("UPDATE events SET short_url = NULL WHERE id = ?", [event.id]);
    return res.json({ short_url: null });
  }
  if (!event.public_token) {
    return res.status(400).json({ error: "Nyalakan pendaftaran mandiri dulu." });
  }

  // "bit.ly/Abc" tanpa skema juga diterima (dianggap https://). Skema lain
  // (ftp:, javascript:, dsb.) ditolak, dan nama host harus bertitik (bit.ly, s.id).
  const tidakValid = () =>
    res.status(400).json({ error: "Tautan tidak valid. Contoh: https://bit.ly/UndianPajak" });
  const adaSkema = /^[a-z][a-z0-9+.-]*:/i.test(masukan) && !/^[^:/]+:\d+(\/|$)/.test(masukan);
  let parsed;
  try {
    parsed = new URL(adaSkema ? masukan : "https://" + masukan);
  } catch {
    return tidakValid();
  }
  if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname.includes(".")) return tidakValid();
  const shortUrl = parsed.href;
  if (shortUrl.length > 255) return tidakValid();

  // Tautan apa pun tetap disimpan (domain sendiri, tautan lain, dsb.);
  // hasil pemeriksaan hanya menjadi peringatan, bukan penolakan.
  const cek = await cekTujuan(shortUrl, event.public_token);
  let peringatan = null;
  if (cek.status === "tidak-cocok") {
    peringatan = "Tersimpan, tetapi tautan ini tidak mengarah ke tautan pendaftaran event ini" +
      (cek.tujuan && cek.tujuan !== shortUrl ? " (tujuannya: " + cek.tujuan + ")" : "") +
      ". QR tetap memakai tautan ini — pastikan memang itu yang diinginkan.";
  } else if (cek.status === "tak-terjangkau") {
    peringatan = "Tersimpan, tetapi tujuannya tidak bisa diperiksa dari server. Pastikan dengan membukanya di HP.";
  }

  await run("UPDATE events SET short_url = ? WHERE id = ?", [shortUrl, event.id]);
  res.json({ short_url: shortUrl, peringatan });
});

/**
 * QR berisi tautan pendaftaran mandiri — untuk poster di pintu masuk.
 * Isinya URL penuh, jadi kamera bawaan HP bisa langsung membukanya.
 */
router.get("/:id/register-qr.png", async (req, res) => {
  const event = await one("SELECT public_token, short_url FROM events WHERE id = ?", [req.params.id]);
  if (!event?.public_token) {
    return res.status(404).send("Pendaftaran mandiri belum dinyalakan untuk event ini.");
  }

  const origin = `${req.protocol}://${req.get("host")}`;
  const size = Math.min(1200, Math.max(160, Number(req.query.size) || 480));
  // Tautan pendek (bila diisi) membuat QR lebih sederhana & alamat IP tak terlihat.
  const isi = event.short_url || `${origin}${url("/daftar/")}${event.public_token}`;

  const png = await QRCode.toBuffer(isi, {
    width: size,
    margin: 1,
    errorCorrectionLevel: "M", // toleran terhadap cetakan yang sedikit kotor
    color: { dark: "#101014", light: "#ffffff" },
  });
  res.type("png").set("Cache-Control", "no-store").send(png);
});

router.delete("/:id", async (req, res) => {
  const result = await run("DELETE FROM events WHERE id = ?", [req.params.id]);
  if (!result.affectedRows) return res.status(404).json({ error: "Event tidak ditemukan." });
  res.json({ ok: true });
});

export default router;
