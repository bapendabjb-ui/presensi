"use strict";

/**
 * Konfigurasi PM2 untuk server kantor (aaPanel).
 *
 *   pm2 start deploy/ecosystem.config.cjs   (pertama kali — dikerjakan deploy/pasang.sh)
 *   pm2 reload presensi                     (setelah pembaruan — lihat deploy/perbarui.sh)
 *   pm2 save                                (agar ikut hidup lagi setelah server reboot)
 *
 * Berakhiran .cjs karena package.json memakai "type": "module".
 * Semua pengaturan aplikasi dibaca dari .env di root repo; di sini hanya cara
 * menjalankan prosesnya. Satu instance saja: pembatas laju pendaftaran mandiri
 * (bila REGISTER_LIMIT dinyalakan) menyimpan hitungannya di memori proses.
 */

const path = require("path");

module.exports = {
  apps: [
    {
      name: "presensi",
      cwd: path.join(__dirname, ".."),
      script: "server/index.js",
      instances: 1,
      exec_mode: "fork",
      env: { NODE_ENV: "production" },
      max_memory_restart: "300M",
      time: true,
    },
  ],
};
