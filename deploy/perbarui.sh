#!/usr/bin/env bash
#
# Perbarui Presensi di server kantor ke versi terbaru dari GitHub.
#
#   cd /www/wwwroot/36.91.46.42/presensi && bash deploy/perbarui.sh
#
# Urutannya: amankan suntingan langsung -> ambil kode -> install -> build -> reload.
# Berhenti di langkah pertama yang gagal; aplikasi lama tetap berjalan sampai
# langkah reload. Tabel baru (bila ada) ditambahkan aplikasi sendiri saat start.

# Seluruh isi skrip ada di dalam satu blok { ... }: bash membaca blok itu utuh
# sebelum menjalankannya. Tanpanya, git pull di bawah yang mengganti file ini
# di tengah jalan bisa membuat bash membaca sisa langkahnya dari posisi yang salah.
{
  set -euo pipefail

  cd "$(dirname "$0")/.."

  if [ ! -f .env ]; then
    echo "File .env belum ada. Jalankan dulu: bash deploy/pasang.sh" >&2
    exit 1
  fi

  echo "==> Periksa suntingan langsung di server"
  # Kode yang disunting di luar Git (mis. lewat menu Files aaPanel) membuat
  # git pull gagal. Suntingannya disimpan sebagai patch, lalu kode dikembalikan
  # ke versi Git. .env, node_modules, dan hasil build tidak dilacak Git, jadi
  # tidak tersentuh.
  if ! git diff --quiet HEAD; then
    FOLDER="$HOME/presensi-suntingan"
    PATCH="$FOLDER/$(date +%Y-%m-%d_%H%M%S).patch"
    mkdir -p "$FOLDER"
    chmod 700 "$FOLDER"
    git diff --binary HEAD > "$PATCH"
    echo "PERINGATAN: berkas berikut disunting langsung di server dan dikembalikan ke versi Git:"
    git diff --name-only HEAD | sed 's/^/  - /'
    echo "  Salinan suntingannya: $PATCH"
    git reset --quiet --hard HEAD
  fi

  echo "==> Ambil kode terbaru"
  git pull --ff-only

  echo "==> Install dependensi"
  npm ci --include=dev

  echo "==> Build CSS & vendor"
  npm run build

  echo "==> Reload aplikasi"
  if pm2 describe presensi >/dev/null 2>&1; then
    pm2 reload presensi --update-env
  else
    pm2 start deploy/ecosystem.config.cjs
  fi
  pm2 save

  echo "==> Cek kesehatan"
  nilai_env() { { grep -E "^$1=" .env || true; } | tail -1 | cut -d= -f2- | sed -E "s/^[\"'](.*)[\"']$/\1/"; }
  PORT_APP="$(nilai_env PORT)"
  BASE="$(nilai_env BASE_PATH)"
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    if curl -fsS "http://127.0.0.1:${PORT_APP:-3000}${BASE}/healthz" >/dev/null 2>&1; then
      echo "Selesai - aplikasi berjalan."
      exit 0
    fi
    sleep 2
  done
  echo "Aplikasi tidak menjawab ${BASE}/healthz. Lihat log: pm2 logs presensi --lines 50" >&2
  exit 1
}
