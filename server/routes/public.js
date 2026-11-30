/* ============================================================
   Pendaftaran mandiri — endpoint publik, TANPA autentikasi.
   Pengunjung memindai QR event, mengisi form, lalu langsung
   terdaftar (dan opsional tercatat hadir).
   ============================================================ */
import { Router } from "express";
import QRCode from "qrcode";
import { one, pool } from "../db.js";
import { makeCode } from "../util.js";
import { parseConfig, parseAnswers, validateAnswers, guestName, FormError } from "../form.js";

const router = Router();

/* ------------------------- Pembatas laju (opsional) ------------------------- */
/**
 * Bawaan: TANPA batas. Di acara, banyak tamu tersambung ke Wi-Fi yang sama
 * (atau berbagi IP operator seluler), sehingga terlihat sebagai satu IP —
 * batas per IP akan menolak tamu sungguhan.
 *
 * Bila tautan pendaftaran tersebar dan mulai disalahgunakan, nyalakan lewat
 * .env, mis. REGISTER_LIMIT=60 (maksimal 60 pendaftaran per 10 menit per IP),
 * lalu reload aplikasi. Hitungan disimpan di memori proses.
 */
const MAX_PER_WINDOW = Math.max(0, Math.floor(Number(process.env.REGISTER_LIMIT) || 0));
const WINDOW_MS = 10 * 60 * 1000; // 10 menit
const hits = new Map();

function clientIp(req) {
  return req.ip || req.socket.remoteAddress || "unknown";
}

function rateLimit(req, res, next) {
  if (!MAX_PER_WINDOW) return next();

  const key = clientIp(req);
  const now = Date.now();
  const entry = hits.get(key);

  if (!entry || now > entry.resetAt) {
    hits.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return next();
  }

  if (entry.count >= MAX_PER_WINDOW) {
    const menit = Math.ceil((entry.resetAt - now) / 60000);
    return res.status(429).json({
      error: `Terlalu banyak pendaftaran dari perangkat ini. Coba lagi dalam ${menit} menit, atau hubungi petugas.`,
    });
  }

  entry.count++;
  next();
}

// Buang entri kedaluwarsa supaya Map tidak tumbuh terus di acara panjang.
if (MAX_PER_WINDOW) {
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (now > entry.resetAt) hits.delete(key);
  }, WINDOW_MS).unref();
}

/* ------------------------------- Pembantu -------------------------------- */
/**
 * Event yang pendaftarannya masih terbuka. Dipakai untuk membuka halaman
 * maupun memproses kiriman form — jadi tautan yang sudah tertutup juga
 * menolak kiriman yang dibuat langsung tanpa halaman.
 *
 * Tertutup bila: pendaftaran mandiri "Tidak aktif", status event "Tidak
 * aktif" / "Selesai", atau jadwalnya lewat — jam selesai acara, atau akhir
 * hari tanggal mulai bila jam selesai kosong. Waktu dibandingkan oleh MySQL
 * (NOW() mengikuti DB_TIMEZONE, mis. WITA), sama dengan zona waktu jadwal.
 */
async function findOpenEvent(token) {
  const event = await one(
    `SELECT id, name, description, location, starts_at, ends_at, status,
            self_register, public_token, form_config,
            COALESCE(ends_at, TIMESTAMP(DATE(starts_at), '23:59:59')) < NOW() AS lewat
       FROM events
      WHERE public_token = ? LIMIT 1`,
    [token]
  );
  if (!event) return { error: "Tautan pendaftaran tidak dikenal." };
  if (event.self_register === "off") {
    return { error: "Pendaftaran mandiri untuk event ini sedang ditutup." };
  }
  if (event.status === "nonaktif") {
    return { error: "Pendaftaran untuk event ini sedang tidak aktif." };
  }
  if (event.status === "selesai" || Number(event.lewat) === 1) {
    return { error: "Pendaftaran sudah ditutup karena acara telah selesai." };
  }
  return { event };
}

async function uniqueCode() {
  for (let i = 0; i < 20; i++) {
    const code = makeCode();
    const clash = await one("SELECT id FROM participants WHERE code = ? LIMIT 1", [code]);
    if (!clash) return code;
  }
  return `PRS-${Date.now().toString(36).toUpperCase()}`;
}

/* ---------------------------- Info event publik --------------------------- */
router.get("/event/:token", async (req, res) => {
  const { event, error } = await findOpenEvent(req.params.token);
  if (error) return res.status(404).json({ error });

  // Sengaja hanya mengirim field yang aman dipajang di halaman publik.
  res.json({
    name: event.name,
    description: event.description,
    location: event.location,
    starts_at: event.starts_at,
    ends_at: event.ends_at,
    mode: event.self_register, // "daftar" | "hadir"
    form: parseConfig(event.form_config),
  });
});

/* ----------------------------- Proses pendaftaran ------------------------- */
router.post("/register/:token", rateLimit, async (req, res) => {
  const { event, error } = await findOpenEvent(req.params.token);
  if (error) return res.status(404).json({ error });

  // Umpan honeypot: bot mengisi semua field, manusia tidak melihat yang ini.
  if (req.body?.website) return res.status(400).json({ error: "Pendaftaran ditolak." });

  const config = parseConfig(event.form_config);
  // Pertanyaan bawaan yang dihapus panitia dari form diabaikan walau dikirim.
  const isian = (key) => (config[key].show ? String(req.body?.[key] ?? "").trim() : "");
  const name = isian("name");
  const email = isian("email");
  const phone = isian("phone");
  const org = isian("org");

  const tolak = (message, field) => res.status(400).json({ error: message, field });

  if (config.name.show && name.length < 3) return tolak("Nama minimal 3 huruf.", "name");
  if (name.length > 180) return tolak("Nama terlalu panjang.", "name");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return tolak("Format email tidak valid.", "email");
  if (email.length > 190) return tolak("Email terlalu panjang.", "email");
  if (phone.length > 40) return tolak("Nomor telepon terlalu panjang.", "phone");
  if (config.email.required && !email) return tolak("Email wajib diisi.", "email");
  if (config.phone.required && !phone) return tolak("Nomor telepon wajib diisi.", "phone");
  if (config.org.required && !org) return tolak(`"${config.org.label}" wajib diisi.`, "org");
  if (org.length > 190) return tolak(`"${config.org.label}" terlalu panjang.`, "org");

  let jawaban;
  try {
    jawaban = validateAnswers(config, req.body?.answers);
  } catch (err) {
    if (err instanceof FormError) return tolak(err.message, err.field);
    throw err;
  }
  const adaJawaban = Object.keys(jawaban.answers).length > 0;

  /* Peserta, jawaban, tanda tangan, dan check-in disimpan sekaligus:
     bila salah satu gagal, tidak ada yang tertinggal setengah jadi. */
  const conn = await pool.getConnection();
  try {
    const q = async (sql, params) => (await conn.query(sql, params))[0];
    await conn.beginTransaction();

    /* Pendaftar berulang: kembalikan data lama, jangan bikin baris kembar.
       Ini juga yang menangani orang yang memindai QR dua kali. */
    let participant = null;
    if (email) {
      [participant] = await q(
        "SELECT * FROM participants WHERE event_id = ? AND email = ? LIMIT 1 FOR UPDATE",
        [event.id, email]
      );
    }
    if (!participant && phone) {
      [participant] = await q(
        "SELECT * FROM participants WHERE event_id = ? AND phone = ? LIMIT 1 FOR UPDATE",
        [event.id, phone]
      );
    }

    const sudahTerdaftar = Boolean(participant);

    if (!participant) {
      const code = await uniqueCode();
      const nama = config.name.show ? name : guestName(config, jawaban.answers, code);
      const { insertId } = await q(
        `INSERT INTO participants (event_id, code, name, email, phone, org, ticket_type, source, answers)
         VALUES (?, ?, ?, ?, ?, ?, 'Reguler', 'mandiri', ?)`,
        [event.id, code, nama, email || null, phone || null, org || null,
         adaJawaban ? JSON.stringify(jawaban.answers) : null]
      );
      [participant] = await q("SELECT * FROM participants WHERE id = ?", [insertId]);
    } else if (adaJawaban) {
      // Sudah terdaftar (mis. diimpor panitia): jawaban baru hanya mengisi yang
      // masih kosong, tidak menimpa jawaban yang sudah ada.
      const gabungan = { ...jawaban.answers, ...parseAnswers(participant.answers) };
      await q("UPDATE participants SET answers = ? WHERE id = ?", [JSON.stringify(gabungan), participant.id]);
    }

    for (const s of jawaban.signatures) {
      await q(
        "INSERT IGNORE INTO signatures (participant_id, field_id, image) VALUES (?, ?, ?)",
        [participant.id, s.fieldId, s.image]
      );
    }

    /* Mode "hadir": pendaftaran sekaligus mencatat kehadiran. */
    let checkin = null;
    if (event.self_register === "hadir") {
      const [existing] = await q(
        "SELECT checked_in_at FROM checkins WHERE participant_id = ? LIMIT 1",
        [participant.id]
      );
      if (existing) {
        checkin = { at: existing.checked_in_at, baru: false };
      } else {
        await q(
          `INSERT INTO checkins (participant_id, event_id, method, operator)
           VALUES (?, ?, 'manual', 'Pendaftaran mandiri')`,
          [participant.id, event.id]
        );
        const [fresh] = await q(
          "SELECT checked_in_at FROM checkins WHERE participant_id = ? LIMIT 1",
          [participant.id]
        );
        checkin = { at: fresh?.checked_in_at, baru: true };
      }
    }

    await conn.commit();

    res.status(201).json({
      sudahTerdaftar,
      participant: {
        name: participant.name,
        code: participant.code,
        org: participant.org,
        ticket_type: participant.ticket_type,
      },
      event: { name: event.name, location: event.location, starts_at: event.starts_at },
      checkin,
    });
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
});

/* --------------------- QR pribadi peserta (berdasar kode) ------------------ */
router.get("/qr/:code.png", async (req, res) => {
  const code = String(req.params.code).toUpperCase();
  const participant = await one("SELECT id FROM participants WHERE code = ? LIMIT 1", [code]);
  if (!participant) return res.status(404).send("Not found");

  const size = Math.min(1024, Math.max(120, Number(req.query.size) || 320));
  const png = await QRCode.toBuffer(code, {
    width: size,
    margin: 1,
    errorCorrectionLevel: "M",
    color: { dark: "#101014", light: "#ffffff" },
  });
  res.type("png").set("Cache-Control", "public, max-age=86400").send(png);
});

export default router;
