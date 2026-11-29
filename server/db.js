import mysql from "mysql2/promise";

/**
 * Konfigurasi koneksi.
 * Prioritas: MYSQL_URL / DATABASE_URL (dipakai Railway) -> variabel terpisah -> default XAMPP.
 */
function buildConfig() {
  const url = process.env.MYSQL_URL || process.env.DATABASE_URL;
  const base = {
    charset: "utf8mb4",
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    dateStrings: true,
    timezone: "Z",
  };

  if (url) {
    const u = new URL(url);
    return {
      ...base,
      host: u.hostname,
      port: Number(u.port || 3306),
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      database: u.pathname.replace(/^\//, ""),
    };
  }

  return {
    ...base,
    host: process.env.MYSQLHOST || "localhost",
    port: Number(process.env.MYSQLPORT || 3306),
    user: process.env.MYSQLUSER || "root",
    password: process.env.MYSQLPASSWORD ?? "",
    database: process.env.MYSQLDATABASE || "presensi",
  };
}

const config = buildConfig();
export let pool;

/** Buat database bila belum ada (berguna di lokal/XAMPP). */
async function ensureDatabase() {
  const { database, ...rest } = config;
  let conn;
  try {
    conn = await mysql.createConnection({ ...rest, multipleStatements: true });
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${database}\`
       CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } catch (err) {
    // Di hosting terkelola user biasanya tidak punya hak CREATE DATABASE —
    // abaikan saja karena database-nya sudah disiapkan penyedia.
    if (!["ER_DBACCESS_DENIED_ERROR", "ER_SPECIFIC_ACCESS_DENIED_ERROR"].includes(err.code)) {
      if (err.code === "ECONNREFUSED" || err.code === "ENOTFOUND") throw err;
    }
  } finally {
    if (conn) await conn.end();
  }
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS events (
     id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
     name        VARCHAR(180) NOT NULL,
     slug        VARCHAR(190) NOT NULL,
     description TEXT NULL,
     location    VARCHAR(190) NULL,
     starts_at   DATETIME NULL,
     ends_at     DATETIME NULL,
     status      ENUM('draft','aktif','nonaktif','selesai') NOT NULL DEFAULT 'aktif',
     self_register ENUM('off','daftar','hadir') NOT NULL DEFAULT 'off',
     public_token  VARCHAR(32) NULL,
     form_config MEDIUMTEXT NULL,
     short_url   VARCHAR(255) NULL,
     color       VARCHAR(16) NOT NULL DEFAULT 'brand',
     created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
     PRIMARY KEY (id),
     UNIQUE KEY uq_events_slug (slug),
     UNIQUE KEY uq_events_public_token (public_token),
     KEY idx_events_status (status)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS participants (
     id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
     event_id    INT UNSIGNED NOT NULL,
     code        VARCHAR(24) NOT NULL,
     name        VARCHAR(180) NOT NULL,
     email       VARCHAR(190) NULL,
     phone       VARCHAR(40) NULL,
     org         VARCHAR(190) NULL,
     ticket_type VARCHAR(60) NOT NULL DEFAULT 'Reguler',
     source      ENUM('panitia','mandiri') NOT NULL DEFAULT 'panitia',
     note        VARCHAR(255) NULL,
     answers     MEDIUMTEXT NULL,
     created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
     PRIMARY KEY (id),
     UNIQUE KEY uq_participants_code (code),
     KEY idx_participants_event (event_id),
     KEY idx_participants_name (name),
     CONSTRAINT fk_participants_event FOREIGN KEY (event_id)
       REFERENCES events (id) ON DELETE CASCADE
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS checkins (
     id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
     participant_id INT UNSIGNED NOT NULL,
     event_id       INT UNSIGNED NOT NULL,
     checked_in_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
     method         ENUM('qr','manual','kode') NOT NULL DEFAULT 'qr',
     operator       VARCHAR(80) NULL,
     PRIMARY KEY (id),
     UNIQUE KEY uq_checkins_participant (participant_id),
     KEY idx_checkins_event_time (event_id, checked_in_at),
     CONSTRAINT fk_checkins_participant FOREIGN KEY (participant_id)
       REFERENCES participants (id) ON DELETE CASCADE,
     CONSTRAINT fk_checkins_event FOREIGN KEY (event_id)
       REFERENCES events (id) ON DELETE CASCADE
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* Pengaturan aplikasi: hash password admin & versi sesi (lihat server/auth.js). */
  `CREATE TABLE IF NOT EXISTS settings (
     name       VARCHAR(64) NOT NULL,
     value      TEXT NOT NULL,
     updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
     PRIMARY KEY (name)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* Gambar tanda tangan dari form pendaftaran (lihat server/form.js). */
  `CREATE TABLE IF NOT EXISTS signatures (
     participant_id INT UNSIGNED NOT NULL,
     field_id       VARCHAR(16) NOT NULL,
     image          MEDIUMBLOB NOT NULL,
     created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
     PRIMARY KEY (participant_id, field_id),
     CONSTRAINT fk_signatures_participant FOREIGN KEY (participant_id)
       REFERENCES participants (id) ON DELETE CASCADE
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

/**
 * Kolom yang ditambahkan setelah rilis awal.
 * CREATE TABLE IF NOT EXISTS tidak menyentuh tabel yang sudah ada, jadi
 * kolom baru perlu ditambahkan lewat ALTER secara terpisah.
 */
const MIGRATIONS = [
  {
    table: "events",
    column: "self_register",
    ddl: `ALTER TABLE events
            ADD COLUMN self_register ENUM('off','daftar','hadir')
            NOT NULL DEFAULT 'off' AFTER status`,
  },
  {
    table: "events",
    column: "public_token",
    ddl: `ALTER TABLE events
            ADD COLUMN public_token VARCHAR(32) NULL AFTER self_register,
            ADD UNIQUE KEY uq_events_public_token (public_token)`,
  },
  {
    table: "participants",
    column: "source",
    ddl: `ALTER TABLE participants
            ADD COLUMN source ENUM('panitia','mandiri') NOT NULL DEFAULT 'panitia'
            AFTER ticket_type`,
  },
  {
    table: "events",
    column: "form_config",
    ddl: `ALTER TABLE events ADD COLUMN form_config MEDIUMTEXT NULL AFTER public_token`,
  },
  {
    table: "events",
    column: "short_url",
    ddl: `ALTER TABLE events ADD COLUMN short_url VARCHAR(255) NULL AFTER form_config`,
  },
  {
    table: "participants",
    column: "answers",
    ddl: `ALTER TABLE participants ADD COLUMN answers MEDIUMTEXT NULL AFTER note`,
  },
];

async function hasColumn(table, column) {
  const row = await one(
    `SELECT 1 AS ada FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
    [config.database, table, column]
  );
  return Boolean(row);
}

/**
 * Nilai ENUM yang ditambahkan setelah rilis awal. Kolomnya sudah ada, jadi
 * yang diperiksa isi COLUMN_TYPE-nya, bukan keberadaan kolom.
 */
const ENUM_MIGRATIONS = [
  {
    table: "events",
    column: "status",
    value: "nonaktif",
    ddl: `ALTER TABLE events
            MODIFY COLUMN status ENUM('draft','aktif','nonaktif','selesai') NOT NULL DEFAULT 'aktif'`,
  },
];

async function columnType(table, column) {
  const row = await one(
    `SELECT COLUMN_TYPE AS jenis FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
    [config.database, table, column]
  );
  return row ? String(row.jenis) : "";
}

async function migrate() {
  for (const { table, column, ddl } of MIGRATIONS) {
    if (await hasColumn(table, column)) continue;
    await pool.query(ddl);
    console.log(`  migrasi: ${table}.${column} ditambahkan`);
  }
  for (const { table, column, value, ddl } of ENUM_MIGRATIONS) {
    if ((await columnType(table, column)).includes(`'${value}'`)) continue;
    await pool.query(ddl);
    console.log(`  migrasi: ${table}.${column} menerima '${value}'`);
  }
}

/**
 * Zona waktu sesi MySQL, mis. DB_TIMEZONE=+08:00 (WITA).
 * Jam check-in diisi oleh CURRENT_TIMESTAMP milik MySQL dan ditampilkan apa
 * adanya, jadi zona waktu sesi menentukan jam yang terlihat di layar dan
 * batas "hadir hari ini". Kosong = ikut pengaturan server MySQL.
 */
const DB_TIMEZONE = (process.env.DB_TIMEZONE || "").trim();
if (DB_TIMEZONE && !/^[+-]\d{2}:\d{2}$/.test(DB_TIMEZONE)) {
  throw new Error(`DB_TIMEZONE tidak valid: "${DB_TIMEZONE}". Contoh: +08:00 (WITA), +07:00 (WIB).`);
}

export async function initDb() {
  await ensureDatabase();
  pool = mysql.createPool(config);
  if (DB_TIMEZONE) {
    // Dijalankan sekali pada setiap koneksi baru di pool, sebelum query lain.
    pool.on("connection", (conn) => conn.query("SET time_zone = ?", [DB_TIMEZONE]));
  }
  for (const stmt of SCHEMA) await pool.query(stmt);
  await migrate();
  return pool;
}

/** SELECT banyak baris. */
export async function all(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

/** SELECT satu baris (atau undefined). */
export async function one(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows[0];
}

/** INSERT/UPDATE/DELETE — mengembalikan { insertId, affectedRows }. */
export async function run(sql, params = []) {
  const [res] = await pool.query(sql, params);
  return res;
}

export function dbInfo() {
  return { host: config.host, port: config.port, database: config.database };
}
