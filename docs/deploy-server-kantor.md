# Memasang Presensi di Server Kantor (aaPanel)

Panduan memasang Presensi di server aaPanel kantor, server yang juga menjalankan SIP, EPBB,
dan Sensus Pajak. Hasil akhirnya:

```
http://36.91.46.42/presensi
```

Alamat ini berdampingan dengan `/sip` dan `/epbb`. Ikuti urutannya dan jangan lompat langkah.

---

## Gambaran

|                 | Nilai                                                                 |
| --------------- | --------------------------------------------------------------------- |
| Alamat          | `http://36.91.46.42/presensi`                                         |
| Folder aplikasi | `/www/wwwroot/36.91.46.42/presensi`, berdampingan dengan folder SIP   |
| Proses          | PM2, nama `presensi`, mendengarkan `127.0.0.1:4100` *(port dipilih otomatis)* |
| Database        | MariaDB aaPanel, database & user `presensi`                           |
| Penghubung      | Blok `location ^~ /presensi/` di konfigurasi Nginx situs `36.91.46.42` |

Berbeda dengan SIP (PHP), Presensi adalah Node.js yang berjalan sebagai proses sendiri, dan
foldernya berisi `.env` (password admin & database). Folder itu tetap aman berada di dalam
folder situs karena:

- blok Nginx di Langkah 3 meneruskan **semua** alamat `/presensi/…` ke aplikasi, sehingga Nginx
  tidak pernah menyajikan berkas dari folder itu secara langsung;
- aplikasinya sendiri hanya menyajikan isi subfolder `public/`;
- konfigurasi bawaan aaPanel juga menolak akses ke `.env` dan `.git`.

> ⚠️ **Jangan hapus blok Nginx Presensi** selama folder aplikasi ada di dalam folder situs. Tanpa
> blok itu, isi folder (kode, `node_modules`) bisa dibuka langsung lewat browser.

---

## ⚠️ Batasan: kamera tidak bisa dipakai di alamat `http://`

Browser hanya mengizinkan kamera di halaman **HTTPS**, dan sertifikat HTTPS hanya bisa dibuat
untuk **nama domain**, bukan alamat IP. Akibatnya, di `http://36.91.46.42/presensi`:

| Fitur                                             | Jalan? |
| ------------------------------------------------- | ------ |
| Panel admin, event, peserta, laporan, badge        | ✅     |
| Pendaftaran mandiri: pengunjung memindai poster QR dengan kamera HP | ✅ (yang dipakai aplikasi kamera HP, bukan browser) |
| Check-in dengan **barcode scanner USB**            | ✅     |
| Check-in dengan **mengetik kode** peserta          | ✅     |
| Check-in dengan **kamera** di halaman Check-in / Kiosk | ❌ ditolak browser |

**Bila kamera tetap dibutuhkan**, ada dua jalan:

1. **Cepat, hanya di perangkat petugas:** di Chrome (laptop atau Android), buka
   `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, isi `http://36.91.46.42`, pilih
   **Enabled**, lalu **Relaunch**. Kamera di halaman Check-in dan Kiosk akan berfungsi di perangkat
   itu saja. Ulangi di setiap perangkat petugas.
2. **Permanen:** minta subdomain ke Diskominfo, sama seperti Sensus Pajak, lalu pasang HTTPS.
   Lihat [Pindah ke subdomain](#nanti-pindah-ke-subdomain--https).

---

## Langkah 1 — Periksa Node.js dan PM2

Buka **aaPanel → Terminal**, lalu jalankan:

```bash
node -v    # harus v20 atau lebih baru (server kantor: v24)
pm2 -v
```

Keduanya sudah terpasang untuk Sensus Pajak. Bila salah satu belum ada, ikuti *Langkah 2* di
panduan migrasi Sensus Pajak (`docs/migrasi-server-kantor.md` di repo Sensus Pajak).

---

## Langkah 2 — Pasang aplikasi (satu perintah)

Salin satu baris ini ke Terminal:

```bash
cd /www/wwwroot/36.91.46.42 && { [ -d presensi/.git ] || git clone https://github.com/bapendabjb-ui/presensi.git presensi; } && cd presensi && git pull --ff-only && bash deploy/pasang.sh
```

Skrip [`deploy/pasang.sh`](../deploy/pasang.sh) hanya menanyakan **password root MySQL**
(aaPanel → **Databases** → **Root password**). Saat diketik, memang tidak ada yang tampil.

Sisanya dikerjakan sendiri: membuat `.env` (password admin acak, port kosong mulai 4100,
`BASE_PATH=/presensi`, jam WITA), install, build, membuat database dan user `presensi`, lalu
menjalankan aplikasi dengan PM2. Hasil akhirnya seperti ini:

```
==============================================================
 Presensi berjalan di http://127.0.0.1:4100/presensi/

 Password admin : xxxxxxxxxxxxxxxx

 CATAT password ini sekarang. ...

 Langkah berikutnya: pasang blok Nginx untuk /presensi (port 4100)
==============================================================
```

**Catat password admin dan nomor port-nya.** Keduanya dipakai di langkah berikutnya.

Bila skrip berhenti karena galat, perbaiki penyebabnya lalu salin baris yang sama sekali lagi.
`.env` yang sudah ada dipakai apa adanya, dan database yang sudah ada tidak pernah ditimpa.

**Daftarkan database ke aaPanel** supaya bisa di-backup (Langkah 5): aaPanel → **Databases** →
**Get DB from server**. Database `presensi` akan muncul di daftar.

---

## Langkah 3 — Hubungkan `/presensi` lewat Nginx

**Cara cepat (disarankan):** di Terminal, jalankan

```bash
cd /www/wwwroot/36.91.46.42/presensi && bash deploy/pasang-nginx.sh
```

Skrip ini membuat cadangan konfigurasi situs, menyisipkan blok di bawah di tempat yang tepat,
memeriksanya dengan `nginx -t` (bila gagal, cadangan langsung dikembalikan — SIP & EPBB tidak
terganggu), lalu me-reload Nginx. Aman dijalankan ulang; bloknya tidak akan tersisip dua kali.

**Cara manual**, bila ingin menyunting sendiri:

> **Jangan** memakai tab *Reverse proxy* aaPanel dengan direktori `/` pada situs `36.91.46.42`.
> Cara itu meneruskan **semua** alamat, termasuk SIP dan EPBB, ke Presensi.

1. aaPanel → **Website** → klik situs **`36.91.46.42`** → **Config** (*Configuration file*).
2. Cari baris yang diawali `#PHP-INFO-START`. Bila tidak ada, cari baris
   `include enable-php-…conf;`.
3. Tempelkan blok ini **tepat di atas** baris tersebut. Ganti `4100` bila skrip memilih port lain:

   ```nginx
       # ---- Presensi (Node.js, PM2 "presensi") ----
       location = /presensi { return 301 /presensi/; }
       location ^~ /presensi/ {
           proxy_pass http://127.0.0.1:4100;
           proxy_http_version 1.1;
           proxy_set_header Host $host;
           proxy_set_header X-Real-IP $remote_addr;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
           client_max_body_size 10m;
       }
       # ---- akhir Presensi ----
   ```

4. Klik **Save**. aaPanel memeriksa konfigurasi sebelum menyimpan. Bila muncul pesan galat,
   periksa apakah blok tertempel utuh dan berada di dalam `server { … }`.

Beberapa hal tentang blok di atas:

- **`^~`** membuat semua alamat `/presensi/…`, termasuk berkas `.js` dan `.css`, diteruskan ke
  aplikasi. Tanpa `^~`, aturan cache bawaan aaPanel untuk `.js`/`.css` mengambil alih dan
  tampilannya rusak.
- **`proxy_pass` tanpa garis miring di akhir**, supaya awalan `/presensi` tetap diteruskan.
  Aplikasi memang mengharapkannya, karena `BASE_PATH=/presensi`.
- **`X-Forwarded-For`** meneruskan IP asli pengunjung ke aplikasi. Header ini dibutuhkan bila
  batas pendaftaran (`REGISTER_LIMIT`) suatu saat dinyalakan. Tanpa header ini, semua
  pengunjung terlihat berasal dari satu IP.

**Periksa dari Terminal:**

```bash
curl -s -H "Host: 36.91.46.42" http://127.0.0.1/presensi/healthz
```

| Hasil                                         | Artinya                                                        |
| --------------------------------------------- | -------------------------------------------------------------- |
| `{"ok":true,…,"base":"/presensi"}`            | Berhasil. Lanjut ke Langkah 4.                                 |
| Halaman HTML 404 / 403 dari Nginx             | Blok belum aktif atau salah tempat. Ulangi Langkah 3.          |
| `502 Bad Gateway`                             | Aplikasi mati atau port salah. `pm2 status`, cocokkan `PORT` di `.env`. |

---

## Langkah 4 — Coba dari laptop

1. Buka `http://36.91.46.42/presensi` di browser, lalu masuk dengan password dari Langkah 2.
2. Buat satu event uji, tambahkan satu peserta, lalu lakukan check-in dengan **mengetik kodenya**
   di menu Check-in.
3. Periksa jam check-in di daftar aktivitas. Jam harus sesuai jam dinding (WITA).
4. Edit event → nyalakan **Pendaftaran mandiri** → klik tombol **QR**. Tautan yang tampil harus
   diawali `http://36.91.46.42/presensi/daftar/`. Pindai QR-nya dari HP dan coba mendaftar.
5. Hapus event uji itu.

---

## Langkah 5 — Backup terjadwal (wajib)

aaPanel → **Cron** → **Add task**:

| Task type       | Isian                                   | Jadwal            |
| --------------- | --------------------------------------- | ----------------- |
| Backup database | Database `presensi`, simpan 14 salinan  | Setiap hari 23.15 |

Bila `presensi` tidak muncul di pilihan database, ulangi **Get DB from server** di Langkah 2.
Sesekali salin hasil backup ke tempat lain, misalnya harddisk kantor.

---

## Memperbarui aplikasi

Setelah ada perubahan kode yang sudah di-*push* ke GitHub:

```bash
cd /www/wwwroot/36.91.46.42/presensi && bash deploy/perbarui.sh
```

Skrip ini mengambil kode terbaru, install, build, lalu me-*reload* aplikasi. Bila satu langkah
gagal, skrip berhenti dan aplikasi lama tetap berjalan.

**Jangan menyunting kode langsung di server** (menu Files aaPanel, `nano`, dan sejenisnya).
`perbarui.sh` akan mengembalikan berkas yang disunting ke versi Git. Suntingannya tidak hilang,
tetapi disimpan sebagai patch di `~/presensi-suntingan/`. `.env` tidak tersentuh.

---

## Perintah sehari-hari

| Keperluan                         | Perintah                                                   |
| --------------------------------- | ---------------------------------------------------------- |
| Lihat status                      | `pm2 status`                                               |
| Lihat log                         | `pm2 logs presensi --lines 100`                            |
| Ganti password admin              | di panel: menu **Ganti password** (sidebar, di atas Keluar) |
| Lupa password admin               | `cd /www/wwwroot/36.91.46.42/presensi && npm run reset-password && pm2 reload presensi` — password baru (acak) tampil di layar |
| Cek kesehatan                     | `curl -s http://127.0.0.1:4100/presensi/healthz`           |

---

## Pemecahan masalah

| Gejala                                                  | Penyebab & jalan keluar                                                                                     |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Yang muncul halaman SIP / 404 Nginx                     | Blok Nginx belum aktif atau berada di bawah aturan lain. Ulangi Langkah 3 dan pemeriksaan `curl`.           |
| Tampilan berantakan (tanpa warna/ikon)                  | Blok Nginx tidak memakai `^~`, sehingga `.css`/`.js` dicari di folder situs. Perbaiki sesuai Langkah 3.      |
| `502 Bad Gateway`                                       | `pm2 status`. Bila `errored`, lihat `pm2 logs presensi --lines 50`.                                          |
| Log: `Gagal terhubung ke MySQL`                         | `MYSQL_URL` di `.env` berubah atau rusak. Jangan ubah baris itu secara manual.                               |
| Login berhasil tapi kembali ke halaman login            | Biasanya cache browser lama. Coba jendela *Incognito*. Bila tetap, lihat `pm2 logs presensi`.               |
| Tombol kamera: *izin kamera ditolak*                    | Batasan HTTP. Lihat [bagian batasan](#️-batasan-kamera-tidak-bisa-dipakai-di-alamat-http).                   |
| Pengunjung: *Terlalu banyak pendaftaran dari perangkat ini* | Hanya muncul bila `REGISTER_LIMIT` diisi di `.env`. Banyak HP di satu Wi-Fi terlihat sebagai satu IP. Naikkan angkanya atau kosongkan (tanpa batas), lalu `pm2 reload presensi --update-env`. |
| Jam check-in meleset 8 jam                              | `DB_TIMEZONE=+08:00` hilang dari `.env`. Tambahkan lagi, lalu `pm2 reload presensi --update-env`.             |

---

## Nanti: pindah ke subdomain + HTTPS

Setelah Diskominfo mengaktifkan subdomain (misalnya `presensi.banjarbarukota.go.id`):

1. aaPanel → **Website** → **Add site** untuk subdomain itu. Pilih *Static*, tanpa database, dan
   biarkan folder situs bawaan aaPanel.
2. Tab **SSL** → **Let's Encrypt** → **Apply** → aktifkan **Force HTTPS**.
3. Tab **Reverse proxy** situs **baru** itu → target `http://127.0.0.1:4100`, *Send domain*
   `$host`.
4. Di `.env`, kosongkan `BASE_PATH=`, lalu `pm2 reload presensi --update-env`.
5. Hapus blok Presensi dari konfigurasi situs `36.91.46.42` (Langkah 3).

**Cetak ulang semua poster QR pendaftaran.** Poster lama berisi alamat `http://36.91.46.42/presensi/…`,
yang tidak berlaku lagi setelah pindah.
