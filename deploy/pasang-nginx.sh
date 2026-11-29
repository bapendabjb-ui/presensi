#!/usr/bin/env bash
#
# Hubungkan alamat http://<situs>/presensi ke aplikasi lewat Nginx aaPanel.
# (Langkah 3 docs/deploy-server-kantor.md, tanpa menyunting konfigurasi manual.)
#
#   cd /www/wwwroot/36.91.46.42/presensi && bash deploy/pasang-nginx.sh
#   bash deploy/pasang-nginx.sh nama-situs     (bila situsnya bukan 36.91.46.42)
#
# Yang dikerjakan:
#   1. membuat cadangan konfigurasi Nginx situs;
#   2. menyisipkan blok "location ^~ /presensi/" tepat sebelum baris
#      #PHP-INFO-START (atau "include enable-php-…"), sekali saja;
#   3. memeriksa konfigurasi dengan "nginx -t" — bila gagal, cadangan langsung
#      dikembalikan sehingga situs lain (SIP, EPBB) tidak terganggu;
#   4. me-reload Nginx dan memeriksa /presensi/healthz.

set -euo pipefail

cd "$(dirname "$0")/.."

SITUS="${1:-36.91.46.42}"
KONF="${KONF:-/www/server/panel/vhost/nginx/${SITUS}.conf}"
NGINX="${NGINX:-/www/server/nginx/sbin/nginx}"
[ -x "$NGINX" ] || NGINX="$(command -v nginx || true)"

nilai_env() { { grep -E "^$1=" .env || true; } | tail -1 | cut -d= -f2- | sed -E "s/^[\"'](.*)[\"']$/\1/"; }

if [ ! -f .env ]; then
  echo "File .env belum ada. Jalankan dulu: bash deploy/pasang.sh" >&2
  exit 1
fi
PORT_APP="$(nilai_env PORT)"
BASE="$(nilai_env BASE_PATH)"
if [ -z "$PORT_APP" ] || [ -z "$BASE" ]; then
  echo "PORT atau BASE_PATH belum ada di .env. Jalankan dulu: bash deploy/pasang.sh" >&2
  exit 1
fi
if [ ! -f "$KONF" ]; then
  echo "Konfigurasi Nginx situs tidak ditemukan: $KONF" >&2
  echo "Konfigurasi yang ada:" >&2
  ls -1 "$(dirname "$KONF")"/*.conf >&2 2>/dev/null || true
  echo "Jalankan dengan nama situs yang benar: bash deploy/pasang-nginx.sh <nama-situs>" >&2
  exit 1
fi
if [ -z "$NGINX" ]; then
  echo "Program nginx tidak ditemukan." >&2
  exit 1
fi

echo "==> Aplikasi"
if curl -fsS "http://127.0.0.1:${PORT_APP}${BASE}/healthz" >/dev/null 2>&1; then
  echo "Aplikasi menjawab di 127.0.0.1:${PORT_APP}${BASE}/"
else
  echo "Aplikasi TIDAK menjawab di 127.0.0.1:${PORT_APP}${BASE}/healthz." >&2
  echo "Periksa: pm2 status   lalu   pm2 logs presensi --lines 50" >&2
  echo "Bila belum pernah selesai dipasang: bash deploy/pasang.sh" >&2
  exit 1
fi

echo "==> Konfigurasi Nginx: $KONF"
CADANGAN=""
if grep -qF "location ^~ ${BASE}/" "$KONF"; then
  echo "Blok ${BASE} sudah ada - tidak disisipkan lagi."
else
  if ! grep -qE '#PHP-INFO-START|include[[:space:]]+enable-php' "$KONF"; then
    echo "Tidak menemukan baris #PHP-INFO-START / include enable-php di $KONF." >&2
    echo "Sisipkan blok secara manual (Langkah 3 docs/deploy-server-kantor.md)." >&2
    exit 1
  fi

  CADANGAN="${KONF}.cadangan-$(date +%Y%m%d-%H%M%S)"
  cp -p "$KONF" "$CADANGAN"
  echo "Cadangan: $CADANGAN"

  BLOK="$(mktemp)"
  cat > "$BLOK" <<NGINX
    # ---- Presensi (Node.js, PM2 "presensi") - dipasang deploy/pasang-nginx.sh ----
    location = ${BASE} { return 301 ${BASE}/; }
    location ^~ ${BASE}/ {
        proxy_pass http://127.0.0.1:${PORT_APP};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        client_max_body_size 10m;
    }
    # ---- akhir Presensi ----

NGINX

  # Sisipkan sebelum baris penanda pertama saja.
  awk -v blok="$BLOK" '
    !sisip && /#PHP-INFO-START|include[[:space:]]+enable-php/ {
      while ((getline baris < blok) > 0) print baris
      sisip = 1
    }
    { print }
  ' "$CADANGAN" > "$KONF"
  rm -f "$BLOK"
fi

echo "==> Periksa konfigurasi (nginx -t)"
if ! "$NGINX" -t; then
  if [ -n "$CADANGAN" ]; then
    cp -p "$CADANGAN" "$KONF"
    echo "Konfigurasi bermasalah - cadangan dikembalikan, tidak ada yang berubah." >&2
  fi
  exit 1
fi

echo "==> Reload Nginx"
"$NGINX" -s reload
sleep 1

if curl -fsS -H "Host: ${SITUS}" "http://127.0.0.1${BASE}/healthz" >/dev/null 2>&1; then
  echo
  echo "=============================================================="
  echo " Selesai. Buka: http://${SITUS}${BASE}/"
  echo "=============================================================="
else
  echo "Nginx sudah di-reload, tetapi http://${SITUS}${BASE}/healthz belum menjawab." >&2
  echo "Periksa apakah situs ${SITUS} di aaPanel memang melayani alamat ini." >&2
  exit 1
fi
