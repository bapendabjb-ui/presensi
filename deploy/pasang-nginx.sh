#!/usr/bin/env bash
#
# Hubungkan alamat http://<situs>/presensi ke aplikasi lewat Nginx aaPanel.
# (Langkah 3 docs/deploy-server-kantor.md, tanpa menyunting konfigurasi manual.)
#
#   cd /www/wwwroot/36.91.46.42/presensi && bash deploy/pasang-nginx.sh
#
# Konfigurasi situs dicari otomatis: berkas di /www/server/panel/vhost/nginx/
# yang "root"-nya folder induk aplikasi ini (mis. /www/wwwroot/36.91.46.42) —
# nama situs di aaPanel tidak harus sama dengan nama foldernya. Bila perlu,
# tunjuk langsung: bash deploy/pasang-nginx.sh 10.10.10.5   (nama berkas .conf)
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

VHOST_DIR="${VHOST_DIR:-/www/server/panel/vhost/nginx}"
NGINX="${NGINX:-/www/server/nginx/sbin/nginx}"
[ -x "$NGINX" ] || NGINX="$(command -v nginx || true)"

# Folder situs = folder induk aplikasi. Nama foldernya dipakai sebagai alamat
# untuk pemeriksaan akhir (mis. 36.91.46.42), kecuali diatur lewat HOST_PUBLIK.
SITE_ROOT="$(cd .. && pwd)"
HOST_PUBLIK="${HOST_PUBLIK:-$(basename "$SITE_ROOT")}"

# Berkas .conf yang memuat "root <SITE_ROOT>;" (garis miring di akhir diabaikan).
cari_konf() {
  awk -v r="$SITE_ROOT" '
    $1 == "root" { p = $2; sub(/;$/, "", p); sub(/\/$/, "", p); if (p == r) print FILENAME }
  ' "$VHOST_DIR"/*.conf 2>/dev/null | sort -u
}

if [ -n "${KONF:-}" ]; then
  :
elif [ -n "${1:-}" ]; then
  KONF="$VHOST_DIR/${1%.conf}.conf"
else
  CALON="$(cari_konf)"
  JUMLAH="$(printf '%s' "$CALON" | grep -c . || true)"
  if [ "$JUMLAH" = "1" ]; then
    KONF="$CALON"
  else
    if [ "$JUMLAH" = "0" ]; then
      echo "Tidak ada situs Nginx yang folder root-nya $SITE_ROOT." >&2
    else
      echo "Lebih dari satu situs memakai folder root $SITE_ROOT:" >&2
      printf '  %s\n' $CALON >&2
    fi
    echo "Daftar situs (berkas -> root / server_name):" >&2
    for f in "$VHOST_DIR"/*.conf; do
      r="$(awk '$1=="root"{print $2; exit}' "$f" 2>/dev/null)"
      s="$(awk '$1=="server_name"{$1=""; print; exit}' "$f" 2>/dev/null)"
      [ -n "$r$s" ] && printf '  %s -> %s /%s\n' "$(basename "$f" .conf)" "${r%;}" "${s%;}" >&2
    done
    echo "Tunjuk berkasnya langsung: bash deploy/pasang-nginx.sh <nama-berkas-tanpa-.conf>" >&2
    exit 1
  fi
fi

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

# Pemeriksaan dari dalam server. Situs yang "listen" ke IP tertentu (mis.
# 10.10.10.5) tidak terjangkau lewat 127.0.0.1, dan server sering tidak bisa
# memanggil IP publiknya sendiri (NAT) - jadi hasil gagal di sini belum tentu
# berarti salah. Konfigurasi sudah lolos nginx -t dan sudah aktif.
sukses=""
for alamat in "http://127.0.0.1${BASE}/healthz" "http://${HOST_PUBLIK}${BASE}/healthz"; do
  if curl -fsS -m 5 -H "Host: ${HOST_PUBLIK}" "$alamat" >/dev/null 2>&1; then sukses=1; break; fi
done
for ip in $(awk '$1=="listen" { sub(/;$/, "", $2); split($2, a, ":"); if (a[1] ~ /^[0-9.]+$/ && a[2] != "") print a[1] }' "$KONF"); do
  [ -n "$sukses" ] && break
  curl -fsS -m 5 -H "Host: ${HOST_PUBLIK}" "http://${ip}${BASE}/healthz" >/dev/null 2>&1 && sukses=1
done

echo
echo "=============================================================="
echo " Selesai. Buka: http://${HOST_PUBLIK}${BASE}/"
if [ -z "$sukses" ]; then
  echo
  echo " (Dari dalam server alamat itu tidak bisa diperiksa - wajar bila"
  echo "  situs memakai IP lokal/NAT. Pastikan dengan membukanya di browser.)"
fi
echo "=============================================================="
