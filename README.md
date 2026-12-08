# Presensi — Aplikasi Presensi Peserta Event

Aplikasi presensi berbasis web untuk mengelola kehadiran peserta di berbagai event:
pindai QR di meja registrasi, kelola daftar peserta per event, pantau statistik
langsung, dan tarik laporan siap cetak atau ekspor CSV.

Dibangun dengan **Node.js + Express + MySQL**, antarmuka **Tailwind CSS v4** dan ikon
**Lucide**. Tanpa CDN eksternal — CSS di-*build* dan pustaka vendor disalin lokal saat
proses build, jadi aplikasi tetap jalan meski jaringan terbatas.

---

## Fitur

| Modul | Isi |
|---|---|
| **Dashboard** | Kartu statistik, grafik tren check-in per jam, cincin tingkat kehadiran, aktivitas terbaru |
| **Event** | Buat/ubah/hapus event, status draft–aktif–selesai, jadwal & lokasi, progres kehadiran |
| **Peserta** | Tabel dengan pencarian & filter, tambah/ubah/hapus, impor CSV massal, kode QR unik otomatis |
| **Pendaftaran mandiri** | QR publik per event — pengunjung memindai dengan HP, isi form, langsung jadi peserta. Poster A4 & A5 siap cetak |
| **Form pendaftaran custom** | Susun pertanyaan per event ala Google Form: teks singkat/panjang, pilihan ganda, kotak centang, dropdown, tanggal, dan tanda tangan di layar HP. Jawaban masuk ke laporan, cetak, dan CSV |
| **Check-in** | Pindai QR lewat kamera, input kode manual, dukungan barcode scanner USB, batalkan salah scan |
| **Mode Kiosk** | Layar penuh untuk meja registrasi: bingkai pindai, umpan balik besar, nada & getar, statistik langsung |
| **Laporan** | Rekap per event, rincian per tipe tiket, ekspor CSV, ekspor LPJ (daftar hadir berkop, PDF & Excel), halaman cetak dengan kolom tanda tangan |
| **Badge** | Halaman badge peserta siap cetak ukuran A6 lanskap |

Tambahan: tema terang/gelap, tata letak responsif sampai layar ponsel, dan kode
peserta yang sengaja menghindari karakter ambigu (`0/O`, `1/I`, `S/5`, `B/8`) supaya
mudah dibacakan lewat telepon.

---

## Menjalankan di lokal

**Prasyarat:** Node.js 20+ dan MySQL (XAMPP sudah cukup).

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
npm run build             # kompilasi Tailwind + salin vendor
npm run seed              # opsional: isi 3 event & ~105 peserta contoh
npm start
```

Buka <http://localhost:3000> lalu masuk dengan password dari `ADMIN_PASSWORD`
(bawaan: `admin123`).

Untuk pengembangan dengan *auto-reload* CSS dan server:

```bash
npm run dev
```

Database `presensi` dibuat otomatis kalau belum ada, begitu juga seluruh tabelnya —
tidak perlu impor file `.sql` secara manual.

### Catatan soal kamera

`getUserMedia` hanya diizinkan browser di **HTTPS atau `localhost`**. Saat diakses
lewat IP LAN (`http://192.168.x.x:3000`) kamera akan ditolak — gunakan input kode
manual, atau akses lewat domain Railway yang sudah HTTPS.

---

## Deploy ke Railway

1. **Push proyek ini ke GitHub**, lalu di Railway pilih *New Project → Deploy from GitHub repo*.

2. **Tambahkan database MySQL**: di dalam project, klik *New → Database → Add MySQL*.

3. **Hubungkan variabel database.** Buka service aplikasi → tab *Variables* → *Add
   Variable Reference*, lalu pilih `MYSQL_URL` dari service MySQL. Aplikasi membaca
   `MYSQL_URL` (atau `DATABASE_URL`) lebih dulu sebelum variabel terpisah.

4. **Set variabel aplikasi:**

   | Variabel | Nilai |
   |---|---|
   | `ADMIN_PASSWORD` | password admin yang Anda pilih |
   | `SESSION_SECRET` | string acak panjang, mis. hasil `openssl rand -hex 32` |
   | `NODE_ENV` | `production` |

   `PORT` diisi Railway secara otomatis — tidak perlu diset sendiri.

5. **Deploy.** `railway.json` sudah mengatur build (`npm run build`), start
   (`npm start`), dan health check ke `/healthz`.

6. **Buka domain** dari tab *Settings → Networking → Generate Domain*.

Skema tabel dibuat otomatis pada boot pertama. Untuk mengisi data contoh di
produksi, jalankan `railway run npm run seed`.

---

## Deploy ke server kantor (aaPanel)

Aplikasi bisa dipasang di sub-folder server aaPanel kantor, berdampingan dengan SIP dan
EPBB: `http://36.91.46.42/presensi`. Satu perintah di Terminal aaPanel menyiapkan `.env`,
database, build, dan PM2:

```bash
cd /www/wwwroot/36.91.46.42 && { [ -d presensi/.git ] || git clone https://github.com/bapendabjb-ui/presensi.git presensi; } && cd presensi && git pull --ff-only && bash deploy/pasang.sh
```

**Memperbarui** ke versi terbaru setelah ada perubahan yang di-*push* ke GitHub (ambil kode,
install, build, reload PM2, lalu cek kesehatan):

```bash
cd /www/wwwroot/36.91.46.42/presensi && bash deploy/perbarui.sh
```

Setelah pemasangan pertama, satu blok Nginx perlu ditambahkan. Panduan lengkap, termasuk batasan kamera di
alamat `http://`: **[docs/deploy-server-kantor.md](docs/deploy-server-kantor.md)**.

### Variabel opsional

| Variabel | Contoh | Fungsi |
|---|---|---|
| `BASE_PATH` | `/presensi` | Pasang di sub-folder. Semua halaman, aset, API, dan cookie ikut berawalan ini. Kosong = akar domain |
| `HOST` | `127.0.0.1` | Alamat yang didengarkan. `127.0.0.1` = hanya lewat reverse proxy |
| `DB_TIMEZONE` | `+08:00` | Zona waktu sesi MySQL. Menentukan jam check-in yang tercatat dan batas "hadir hari ini" |
| `REGISTER_LIMIT` | `60` | Batas pendaftaran mandiri per 10 menit per IP. Kosong = tanpa batas (bawaan) |

---

## Struktur proyek

```
server/
  index.js              Express app, static, routing halaman
  env.js                Pemuat .env tanpa dependensi
  base.js               BASE_PATH — awalan alamat bila dipasang di sub-folder
  db.js                 Koneksi MySQL + skema (auto-migrate)
  auth.js               Sesi cookie bertanda tangan HMAC
  util.js               Kode peserta, slug, parser & penulis CSV
  routes/
    events.js           CRUD event + agregat peserta/hadir
    participants.js     CRUD peserta, impor CSV, QR PNG
    checkin.js          Proses scan, batalkan, riwayat
    public.js           Pendaftaran mandiri (publik)
    reports.js          Ringkasan, tren, rincian, ekspor CSV
src/input.css           Design token & komponen Tailwind v4
public/
  login.html            Halaman masuk
  app.html              Shell panel admin (router hash)
  kiosk.html            Layar meja registrasi
  report.html           Pratinjau cetak laporan
  badge.html            Badge peserta siap cetak
  register.html         Pendaftaran mandiri (dibuka pengunjung dari HP)
  poster.html           Poster QR pendaftaran, siap cetak A4 & A5 — 8 gaya: Pita, Bingkai, Gelap,
                        Resmi, Resmi Gelap, Merah Putih, Meriah, Hitam Putih
  img/lambang.webp      Lambang Kota Banjarbaru di poster, PDF & laporan cetak — ganti berkas
                        ini (nama sama) untuk memakai lambang lain
  js/
    ui.js               API client, format, toast, modal, grafik SVG
    app.js              Router + seluruh tampilan panel
    kiosk.js            Logika layar kiosk
    register.js         Logika halaman pendaftaran mandiri
    pdf.js              Ekspor PDF daftar hadir (kop, kolom, ukuran)
    scanner.js          Pemindai QR (BarcodeDetector / jsQR)
    theme.js            Pengalih tema
scripts/
  copy-vendor.js        Salin lucide & jsQR ke public/vendor
  seed.js               Data contoh
deploy/
  pasang.sh             Pemasangan pertama di server kantor (.env, database, PM2)
  pasang-nginx.sh       Sisipkan blok Nginx /presensi ke situs aaPanel (dengan cadangan & nginx -t)
  perbarui.sh           Tarik kode terbaru, build, reload
  ecosystem.config.cjs  Konfigurasi PM2
docs/
  deploy-server-kantor.md  Panduan aaPanel langkah demi langkah
```

---

## Pendaftaran mandiri (pengunjung umum)

Selain daftar tertutup yang disiapkan panitia, tiap event bisa membuka **pendaftaran
mandiri**: pengunjung memindai satu QR di pintu masuk, mengisi nama dan kontak, lalu
langsung terdaftar sebagai peserta.

### Cara mengaktifkan

1. Menu **Event** → klik ikon pensil pada event yang dituju
2. Pada **Pendaftaran mandiri**, pilih salah satu mode:

   | Mode | Perilaku |
   |---|---|
   | **Tidak aktif** | Hanya panitia yang bisa mendaftarkan peserta (bawaan) |
   | **Daftar dan langsung hadir** | Pengunjung terdaftar **dan** langsung tercatat hadir — untuk QR yang dipasang di lokasi acara |
   | **Daftar saja** | Pengunjung terdaftar, tetapi kehadirannya masih perlu di-scan terpisah saat masuk — untuk pra-pendaftaran sebelum hari-H |

3. Simpan. Kartu event kini punya tombol **QR** — klik untuk melihat tautan,
   menyalinnya, atau mencetak **poster A4** yang siap ditempel di pintu masuk. Tombol **Cetak A5**
   memenuhi satu lembar F4/Folio atau Legal dengan dua poster (16,5 × 21,6 cm di F4, 17,8 × 21,6 cm
   di Legal). Pilih kertasnya saat tombol diklik; cetak dengan skala 100% dan margin Tidak ada. Tepi
   3–5 mm tetap putih bila printer tidak mendukung cetak tanpa batas (*borderless*).

### Menyusun pertanyaan form

Klik ikon **daftar centang** pada kartu event (atau **Atur form** di jendela QR) untuk membuka
penyusun form. Nama, Email, Nomor Telepon, dan Alamat tersedia sebagai pertanyaan bawaan. Tiap
pertanyaan bawaan bisa dihapus dengan ikon tempat sampah — sampai tidak tersisa satu pun — dan
dikembalikan lewat tombol di bawah **Tambah pertanyaan**:

| Pertanyaan bawaan | Bisa diatur |
|---|---|
| Nama Lengkap | Selalu wajib selama ditampilkan |
| Email | Saklar **Wajib** (bawaan: tidak wajib) |
| Nomor Telepon | Saklar **Wajib** (bawaan: wajib) |
| Alamat | Judul bisa diganti (mis. “Asal sekolah”), saklar **Wajib** |

Email/nomor telepon yang diisi tamu dipakai mengenali tamu yang memindai QR dua kali. Bila
keduanya dihapus atau dikosongkan tamu, pindai ulang akan tercatat sebagai tamu baru. Bila Nama
lengkap dihapus, nama peserta diambil dari pertanyaan Teks singkat yang judulnya diawali “Nama”
(mis. “Nama tamu”); bila tidak ada, peserta tercatat sebagai “Tamu” beserta kodenya. Form minimal
berisi satu pertanyaan. Tambahkan hingga 30 pertanyaan sendiri:

| Jenis | Keterangan |
|---|---|
| Teks singkat / Teks panjang | Isian bebas, mis. Jabatan, Keperluan |
| Pilihan ganda / Dropdown | Pilih satu dari daftar |
| Kotak centang | Boleh pilih lebih dari satu |
| Tanggal | Pemilih tanggal bawaan HP |
| Tanda tangan | Tamu menggambar dengan jari; gambarnya otomatis mengisi kolom tanda tangan di laporan cetak, PDF & Excel |
| Jenis kelamin | Pilihan ganda siap pakai (Laki-laki / Perempuan) |

Tiap pertanyaan bisa dijadikan wajib, diberi keterangan, diurutkan, dan diduplikat. Jawaban
tampil di menu **Laporan** (di bawah nama tamu), di tombol **Lihat jawaban** pada tabel peserta,
dan menjadi satu kolom per pertanyaan di ekspor CSV. Tamu yang memindai ulang dengan email atau
nomor telepon yang sama tidak tercatat ganda, dan jawaban pertamanya tidak tertimpa.

### Ekspor LPJ (daftar hadir PDF / Excel)

Tombol **LPJ PDF** dan **LPJ Excel** di menu **Peserta** dan **Laporan** mengunduh daftar hadir A4
berkop BPPRD, mengikuti filter status (dan pencarian, di menu Peserta). Versi PDF siap cetak;
versi Excel (.xlsx) berisi kop, tabel, dan gambar tanda tangan yang sama, tetapi bisa disunting —
di bawah peserta disediakan 10 baris kosong berbingkai untuk tambahan manual, dan baris baru bisa
disisipkan (tanda tangan ikut bergeser). Saat dicetak dari Excel, judul tabel diulang di tiap
halaman. Kolom diisi dari form:

| Kolom | Sumber |
|---|---|
| Nama | Nama peserta |
| Instansi/Alamat | Pertanyaan yang judulnya memuat mis. “instansi”, “jabatan”, “unit kerja”, atau “asal” — digabung dengan “ / ”. Bila tidak ada, kolom Alamat |
| Jenis Kelamin | Pertanyaan yang judulnya memuat “kelamin” atau “gender” |
| Tanda Tangan | Pertanyaan jenis Tanda tangan |

Kolom tanpa jawaban dikosongkan untuk diisi manual; event tanpa peserta menghasilkan formulir
kosong 15 baris. Teks kop dan ukuran tabel (PDF & Excel) ada di `public/js/pdf.js`.

### Tautan pendek (bit.ly / s.id)

Di jendela **QR** event, salin tautan pendaftaran, buat tautan pendeknya di bit.ly atau
s.id, lalu tempel ke kolom **Tautan pendek / tautan lain**. Tautan apa pun (termasuk domain
sendiri) langsung disimpan; server tetap memeriksa tujuannya dan memberi peringatan bila
tidak mengarah ke pendaftaran event ini, tetapi tidak menolaknya. Sejak itu QR di jendela
dan di poster berisi tautan pendek, dan tautan itu tampil di bawah QR poster. Tanpa tautan
pendek, poster hanya berisi QR (tanpa tautan). Tautan panjang tetap berlaku.

Setelah dipindai, browser tetap berakhir di alamat aslinya — layanan pemendek hanya
meneruskan. Untuk alamat resmi di browser, pakai subdomain `.go.id` (lihat panduan server).

### Yang dilihat pengunjung

Setelah memindai, HP mereka membuka halaman pendaftaran (mobile-first, tanpa perlu
login atau pasang aplikasi). Setelah mengisi form, muncul layar berisi nama, **kode
peserta**, dan **QR pribadi** mereka untuk disimpan sebagai tangkapan layar.

### Pengamanan

Endpoint ini terbuka untuk umum, jadi ada beberapa lapis pelindung:

- **Tautan tak bisa ditebak** — tiap event memakai token acak 128-bit, bukan nomor
  urut atau slug. Orang tidak bisa menemukan halaman pendaftaran event lain dengan
  menerka URL.
- **Tanpa batas laju (bawaan)** — tamu di satu Wi-Fi terlihat sebagai satu IP, jadi batas per IP
  akan menolak tamu sungguhan. Bila tautan tersebar dan disalahgunakan, nyalakan dengan
  `REGISTER_LIMIT=60` di `.env` (maksimal 60 pendaftaran per 10 menit per IP).
- **Anti-duplikat** — pendaftar dengan email atau nomor telepon yang sama pada event
  yang sama dikembalikan ke kode lamanya, tidak dibuatkan baris baru. Ini juga yang
  menangani orang yang tidak sengaja memindai QR dua kali.
- **Umpan honeypot** — field tersembunyi yang biasanya diisi bot, tapi tidak terlihat
  manusia.
- **Otomatis tertutup** saat jam *Selesai* acara lewat (bila kosong: pukul 23.59 pada tanggal
  mulai; event tanpa tanggal tetap terbuka), atau bila status event **Tidak aktif** / **Selesai**,
  atau pendaftaran mandiri **Tidak aktif**. Penutupan berlaku di server — kiriman langsung tanpa
  halaman juga ditolak. Status **Tidak aktif** dipakai untuk menutup sementara; kembalikan ke
  **Aktif** untuk membuka lagi dengan tautan & QR yang sama.

Token pendaftaran **tidak berubah** meskipun mode dimatikan lalu dinyalakan lagi —
poster yang sudah terlanjur dicetak tetap berfungsi.

Peserta yang mendaftar sendiri diberi tanda **Mandiri** di tabel peserta, jadi panitia
bisa membedakannya dari yang diinput manual atau lewat impor CSV.

---

## Format CSV impor

Baris pertama adalah header. Hanya kolom **nama** yang wajib; pemisah koma maupun
titik koma sama-sama dikenali.

```csv
nama,email,telepon,alamat,tipe
Budi Santoso,budi@email.com,081234567890,Jl. Merdeka No. 10 Banjarbaru,VIP
"Wijaya, Ahmad",ahmad@email.com,081298765432,"Jl. Ahmad Yani Km 33, Banjarbaru",Reguler
```

Nama kolom yang dikenali otomatis:

| Field | Alias yang diterima |
|---|---|
| nama | `nama`, `name`, `nama peserta`, `nama lengkap`, `fullname` |
| email | `email`, `e-mail`, `surel` |
| telepon | `phone`, `telepon`, `nomor telepon`, `no telepon`, `no hp`, `hp`, `whatsapp`, `wa`, `telp` |
| alamat | `alamat`, `address`, `org`, `instansi`, `organisasi`, `perusahaan`, `asal`, `company` |
| tipe tiket | `tipe`, `tipe tiket`, `kategori`, `ticket`, `jenis` |
| catatan | `note`, `catatan`, `keterangan` |

Kode QR dibuat otomatis untuk setiap baris yang berhasil diimpor.

---

## Ringkasan API

Semua endpoint butuh sesi login, kecuali `POST /api/login` dan gambar QR peserta
(sengaja terbuka supaya bisa disematkan di email undangan).

| Method | Endpoint | Keterangan |
|---|---|---|
| `POST` | `/api/login` · `/api/logout` | Autentikasi admin |
| `GET/POST/PUT/DELETE` | `/api/events[/:id]` | CRUD event |
| `GET/POST/PUT/DELETE` | `/api/participants[/:id]` | CRUD peserta |
| `POST` | `/api/participants/import` | Impor CSV |
| `GET` | `/api/participants/:id/qr.png` | Gambar QR (publik) |
| `POST` | `/api/checkin/scan` | Proses satu kode |
| `DELETE` | `/api/checkin/:participantId` | Batalkan check-in |
| `GET` | `/api/checkin/recent` | Aktivitas terbaru |
| `GET` | `/api/reports/summary` · `/trend` | Data dashboard |
| `GET` | `/api/reports/event/:id` | Rincian laporan |
| `GET` | `/api/reports/event/:id/export.csv` | Unduh CSV |
| `GET` | `/api/events/:id/register-qr.png` | QR poster pendaftaran mandiri |

Endpoint publik (tanpa login, dipakai halaman pendaftaran mandiri):

| Method | Endpoint | Keterangan |
|---|---|---|
| `GET` | `/daftar/:token` | Halaman pendaftaran untuk pengunjung |
| `GET` | `/api/public/event/:token` | Info event yang boleh dipajang |
| `POST` | `/api/public/register/:token` | Proses pendaftaran (dibatasi laju) |
| `GET` | `/api/public/qr/:code.png` | QR pribadi peserta |

`POST /api/checkin/scan` selalu membalas HTTP 200 dengan field `result` bernilai
`ok`, `duplicate`, `wrong_event`, `unknown`, atau `invalid` — supaya layar kiosk bisa
membedakan tiap kondisi tanpa menangani error HTTP.

---

## Keamanan

Aplikasi memakai **satu akun admin**. Password awalnya diambil dari `ADMIN_PASSWORD`;
setelah diganti lewat menu **Ganti password** di panel, password disimpan sebagai hash
scrypt di tabel `settings` dan nilai `.env` tidak dipakai lagi. Mengganti password
membuat semua perangkat lain yang sedang login otomatis keluar.

Lupa password: `npm run reset-password` (password acak baru tampil di layar) atau
`npm run reset-password -- PasswordBaru`, lalu muat ulang aplikasi (`pm2 reload presensi`).

Sesi disimpan pada cookie `httpOnly` yang ditandatangani HMAC-SHA256 (berlaku 12 jam).
Bila nanti perlu banyak akun panitia dengan peran berbeda, tabel `users` perlu ditambahkan.

Pastikan `SESSION_SECRET` diganti dengan string acak di produksi.
