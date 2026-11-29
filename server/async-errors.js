/**
 * Express 4 tidak menangkap galat dari handler async: promise yang gagal
 * menjadi "unhandled rejection", dan Node 20+ mematikan seluruh proses
 * karenanya — satu galat MySQL di satu permintaan menghentikan aplikasi
 * untuk semua orang. Modul ini meneruskan galat itu ke error handler di
 * server/index.js (cara kerja yang sama dengan paket express-async-errors).
 *
 * Diimpor sekali di server/index.js sebelum router mana pun dipakai.
 */
import Layer from "express/lib/router/layer.js";

Layer.prototype.handle_request = function handle(req, res, next) {
  const fn = this.handle;
  if (fn.length > 3) return next(); // error handler (err, req, res, next) — bukan giliran di sini

  try {
    const hasil = fn(req, res, next);
    if (hasil && typeof hasil.catch === "function") hasil.catch(next);
  } catch (err) {
    next(err);
  }
};
