#!/usr/bin/env bash
#
# Pasang Presensi di server kantor dari nol, di alamat http://<ip-server>/presensi
# (berdampingan dengan /sip dan /epbb). Panduan lengkap: docs/deploy-server-kantor.md
#
#   cd /www/wwwroot/36.91.46.42/presensi && bash deploy/pasang.sh
#
# Yang dikerjakan:
#   1. membuat .env: password admin & SESSION_SECRET dibuat acak, port kosong
#      dipilih otomatis (mulai 4100); bila .env sudah ada, dipakai apa adanya;
#   2. npm ci + build CSS/vendor;
#   3. membuat database `presensi` + user-nya (menanyakan password root MySQL),
#      dilewati bila .env sudah menunjuk ke database. Tabel dibuat aplikasi
#      sendiri saat pertama kali jalan;
#   4. menjalankan aplikasi dengan PM2 lalu memeriksa /presensi/healthz.
#
# Aman dijalankan ulang bila berhenti di tengah: langkah yang sudah selesai
# tidak diulang dengan cara yang merusak, dan data tidak pernah ditimpa.

set -euo pipefail

cd "$(dirname "$0")/.."

NAMA_DB="${NAMA_DB:-presensi}"
NAMA_USER="${NAMA_USER:-presensi}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"

for perintah in node npm pm2 mysql openssl curl ss; do
  if ! command -v "$perintah" >/dev/null 2>&1; then
    echo "Perintah '$perintah' belum terpasang." >&2
    echo "Node.js 24 & PM2: lihat Langkah 2 panduan migrasi Sensus Pajak." >&2
    exit 1
  fi
done

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Node.js $(node -v) terlalu lama. Dibutuhkan versi 20 atau lebih baru (disarankan 24)." >&2
  exit 1
fi

# Ambil nilai dari .env (tanpa tanda kutip pembungkus). Kosong bila kuncinya tidak ada.
nilai_env() { { grep -E "^$1=" .env || true; } | tail -1 | cut -d= -f2- | sed -E "s/^[\"'](.*)[\"']$/\1/"; }

PASSWORD_ADMIN_BARU=""

echo "==> [1/4] Menyiapkan .env"
if [ -f .env ] && grep -q 'ganti-dengan' .env; then
  echo ".env masih berisi nilai contoh dari .env.example." >&2
  echo "Hapus dulu (rm .env) lalu jalankan ulang, supaya .env dibuat otomatis." >&2
  exit 1
elif [ -f .env ]; then
  echo ".env sudah ada - dipakai apa adanya."
else
  # Port pertama yang kosong mulai 4100 (Sensus Pajak memakai 4000).
  PORT_APP=""
  for p in $(seq 4100 4120); do
    if ! ss -ltnH "sport = :$p" | grep -q .; then PORT_APP="$p"; break; fi
  done
  if [ -z "$PORT_APP" ]; then
    echo "Tidak ada port kosong di 4100-4120. Buat .env secara manual." >&2
    exit 1
  fi

  PASSWORD_ADMIN_BARU="$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | head -c 16)"
  SECRET="$(openssl rand -hex 32)"

  umask 077
  cat > .env <<ENV
NODE_ENV=production

# Password awal akun admin. Setelah diganti lewat menu "Ganti password" di panel,
# nilai ini tidak dipakai lagi. Lupa password: npm run reset-password
ADMIN_PASSWORD=${PASSWORD_ADMIN_BARU}
# Penanda tangan cookie login. Bila diganti, semua yang sedang login keluar.
SESSION_SECRET=${SECRET}

# Hanya bisa dicapai lewat Nginx aaPanel. Jangan buka port ini di firewall.
HOST=127.0.0.1
PORT=${PORT_APP}

# Alamat aplikasi: http://<ip-server>/presensi. Kosongkan bila nanti memakai
# subdomain sendiri (lihat docs/deploy-server-kantor.md).
BASE_PATH=/presensi

# Jam check-in dicatat dalam WITA.
DB_TIMEZONE=+08:00

# Diisi otomatis oleh langkah database di bawah.
MYSQL_URL=
ENV
  umask 022
  echo ".env dibuat (port ${PORT_APP})."
fi

echo "==> [2/4] Install dependensi & build"
npm ci --include=dev
npm run build

echo "==> [3/4] Database"
if [ -n "$(nilai_env MYSQL_URL)" ] || [ -n "$(nilai_env MYSQLHOST)" ]; then
  echo ".env sudah menunjuk ke database - tidak dibuat ulang."
else
  # Masuk sebagai root dicoba berurutan:
  #   1. socket lokal tanpa password (MariaDB dengan auth unix_socket);
  #   2. socket lokal dengan password - sebagian server hanya mengizinkan
  #      root@localhost, bukan root@127.0.0.1;
  #   3. TCP 127.0.0.1 dengan password.
  # Cara yang berhasil dipakai untuk semua perintah berikutnya.
  lewat_socket_tanpa_pwd() { env -u MYSQL_PWD mysql --protocol=socket -u root -N -B -e "$1"; }
  lewat_socket() { mysql --protocol=socket -u root -N -B -e "$1"; }
  lewat_tcp() { mysql -h "$DB_HOST" -P "$DB_PORT" -u root -N -B -e "$1"; }

  CARA=""
  if lewat_socket_tanpa_pwd "SELECT 1" >/dev/null 2>&1; then
    CARA=lewat_socket_tanpa_pwd
    echo "Masuk ke MySQL sebagai root lewat socket lokal (tanpa password)."
  else
    echo "Password root MySQL ada di aaPanel -> Databases -> Root password."
    echo "Salin dari sana lalu tempel (klik kanan) - saat ditempel memang tidak ada yang tampil."
    read -rsp "Password root MySQL: " MYSQL_PWD
    echo
    # Spasi/baris baru yang ikut tersalin membuat password salah.
    MYSQL_PWD="$(printf '%s' "$MYSQL_PWD" | tr -d '\r\n' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
    export MYSQL_PWD
    if lewat_socket "SELECT 1" >/dev/null 2>&1; then
      CARA=lewat_socket
    elif lewat_tcp "SELECT 1" >/dev/null 2>&1; then
      CARA=lewat_tcp
    fi
  fi

  if [ -z "$CARA" ]; then
    echo >&2
    echo "Gagal masuk ke MySQL sebagai root (lewat socket lokal maupun ${DB_HOST})." >&2
    echo "Hampir pasti passwordnya tidak cocok:" >&2
    echo "  - salin ulang dari aaPanel -> Databases -> Root password, jangan diketik ulang;" >&2
    echo "  - JANGAN mengganti password root bila SIP/EPBB memakai akun root." >&2
    echo "Setelah itu jalankan lagi: bash deploy/pasang.sh" >&2
    exit 1
  fi
  sql() { "$CARA" "$1"; }
  if [ "$(sql "SELECT COUNT(*) FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='${NAMA_DB}'")" != "0" ]; then
    echo "Database '${NAMA_DB}' sudah ada. Tidak ada yang diubah." >&2
    echo "Pakai nama lain: NAMA_DB=presensi2 NAMA_USER=presensi2 bash deploy/pasang.sh" >&2
    exit 1
  fi
  if [ "$(sql "SELECT COUNT(*) FROM mysql.user WHERE User='${NAMA_USER}'")" != "0" ]; then
    echo "User MySQL '${NAMA_USER}' sudah ada. Tidak ada yang diubah." >&2
    echo "Pakai nama lain: NAMA_DB=presensi2 NAMA_USER=presensi2 bash deploy/pasang.sh" >&2
    exit 1
  fi

  # Heksadesimal saja, supaya aman ditaruh di URL tanpa perlu di-encode.
  PASS_DB="$(openssl rand -hex 16)"

  # User dibuat untuk 'localhost' (socket) dan '127.0.0.1' (TCP, dipakai aplikasi),
  # karena MySQL yang memakai skip-name-resolve tidak menyamakan keduanya.
  if ! sql "
CREATE DATABASE \`${NAMA_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER '${NAMA_USER}'@'localhost' IDENTIFIED BY '${PASS_DB}';
CREATE USER '${NAMA_USER}'@'127.0.0.1' IDENTIFIED BY '${PASS_DB}';
GRANT ALL PRIVILEGES ON \`${NAMA_DB}\`.* TO '${NAMA_USER}'@'localhost';
GRANT ALL PRIVILEGES ON \`${NAMA_DB}\`.* TO '${NAMA_USER}'@'127.0.0.1';
FLUSH PRIVILEGES;"; then
    # Keduanya terbukti belum ada (dicek di atas), jadi apa pun yang sempat
    # terbuat sebelum galat aman dihapus lagi.
    echo "Gagal membuat database. Yang sempat terbuat dihapus kembali." >&2
    sql "DROP DATABASE IF EXISTS \`${NAMA_DB}\`;
         DROP USER IF EXISTS '${NAMA_USER}'@'localhost', '${NAMA_USER}'@'127.0.0.1';" || true
    exit 1
  fi
  unset MYSQL_PWD

  URL="mysql://${NAMA_USER}:${PASS_DB}@${DB_HOST}:${DB_PORT}/${NAMA_DB}"
  if grep -q '^MYSQL_URL=' .env; then
    sed -i "s|^MYSQL_URL=.*|MYSQL_URL=${URL}|" .env
  else
    printf '\nMYSQL_URL=%s\n' "$URL" >> .env
  fi
  chmod 600 .env
  echo "Database '${NAMA_DB}' dibuat. Password user-nya hanya tersimpan di .env (MYSQL_URL)."
fi

echo "==> [4/4] Menjalankan aplikasi"
if pm2 describe presensi >/dev/null 2>&1; then
  pm2 reload presensi --update-env
else
  pm2 start deploy/ecosystem.config.cjs
fi
pm2 save

PORT_APP="$(nilai_env PORT)"
BASE="$(nilai_env BASE_PATH)"
for _ in $(seq 1 15); do
  if curl -fsS "http://127.0.0.1:${PORT_APP:-3000}${BASE}/healthz" >/dev/null 2>&1; then
    echo
    echo "=============================================================="
    echo " Presensi berjalan di http://127.0.0.1:${PORT_APP:-3000}${BASE}/"
    if [ -n "$PASSWORD_ADMIN_BARU" ]; then
      echo
      echo " Password admin : ${PASSWORD_ADMIN_BARU}"
      echo
      echo " CATAT password ini sekarang, lalu ganti lewat menu"
      echo " \"Ganti password\" di panel setelah masuk."
    fi
    echo
    echo " Langkah berikutnya: pasang blok Nginx untuk ${BASE:-/} (port ${PORT_APP})"
    echo " - lihat Langkah 3 di docs/deploy-server-kantor.md"
    echo "=============================================================="
    exit 0
  fi
  sleep 2
done

echo "Aplikasi tidak menjawab ${BASE}/healthz. Lihat log: pm2 logs presensi --lines 50" >&2
exit 1
