/**
 * Atur ulang password admin dari Terminal — untuk bila password lupa.
 *
 *   npm run reset-password                 (password baru dibuat acak)
 *   npm run reset-password -- PasswordKu   (password baru ditentukan sendiri)
 *
 * Password disimpan sebagai hash di database (sama seperti "Ganti password" di
 * panel) dan semua perangkat yang sedang login harus masuk ulang. Di server
 * kantor, setelah menjalankan ini: pm2 reload presensi
 */
import "../server/env.js";
import crypto from "node:crypto";
import { initDb, pool } from "../server/db.js";
import { initAuth, passwordProblem, setAdminPassword } from "../server/auth.js";

const diberikan = process.argv[2];
const password = diberikan ?? acak();

function acak() {
  const huruf = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  return Array.from(crypto.randomBytes(16), (b) => huruf[b % huruf.length]).join("");
}

const masalah = passwordProblem(password);
if (masalah) {
  console.error("\n  " + masalah + "\n");
  process.exit(1);
}

try {
  await initDb();
  await initAuth();
  await setAdminPassword(password);
  console.log("\n  Password admin sudah diatur ulang.");
  if (!diberikan) console.log("  Password baru : " + password + "\n  CATAT password ini sekarang.");
  console.log("\n  Agar perangkat yang sedang login ikut keluar, muat ulang aplikasi:");
  console.log("    pm2 reload presensi      (server kantor)\n");
} finally {
  await pool?.end();
}
