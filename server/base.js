import "./env.js";

/**
 * Awalan alamat bila aplikasi dipasang di sub-folder sebuah domain, mis.
 * BASE_PATH=/presensi untuk http://36.91.46.42/presensi (berdampingan dengan
 * /sip dan /epbb). Kosong = aplikasi berada di akar domain (Railway, lokal).
 */
function normalize(value) {
  const path = String(value ?? "").trim().replace(/\/+$/, "");
  if (!path) return "";

  const withSlash = path.startsWith("/") ? path : "/" + path;
  // Nilai ini ditulis ke HTML dan header Location — batasi ke karakter aman.
  if (!/^(\/[A-Za-z0-9._-]+)+$/.test(withSlash)) {
    throw new Error(`BASE_PATH tidak valid: "${value}". Contoh yang benar: /presensi`);
  }
  return withSlash;
}

export const BASE_PATH = normalize(process.env.BASE_PATH);

/** Path absolut aplikasi -> path lengkap. url("/login") -> "/presensi/login". */
export const url = (path = "/") => BASE_PATH + path;
