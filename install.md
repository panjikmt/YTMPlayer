# Panduan Instalasi & Deployment — YTM Player

Dokumen ini menjelaskan cara menginstal, menjalankan, dan mengelola **YTM Player** di komputer lokal maupun server VPS/Cloud (termasuk dengan **PM2**).

---

## 1. Prasyarat Minimum

Pastikan di mesin/server Anda sudah terpasang:
- **Node.js v18 atau lebih baru** (disarankan v20 / v22 LTS) beserta **npm**.
- Koneksi internet pada saat startup pertama (untuk mengunduh dependensi npm, binary `yt-dlp`, dan `ffmpeg` statis bila belum tersedia di sistem).

> **Catatan:** Anda **tidak perlu** menginstal Python atau `yt-dlp` secara manual. Jika belum ada di sistem, skrip startup `npm start` akan mendeteksi sistem operasi & arsitektur lalu mengunduh binary standalone (`yt-dlp_linux`, `yt-dlp_linux_aarch64`, `yt-dlp_macos`, atau `yt-dlp.exe`) secara otomatis ke folder `./bin/`.

---

## 2. Quick Start (Otomatis Cek & Instal Requirements)

Masuk ke direktori proyek, lalu jalankan langsung:

```bash
npm start
```

Saat dijalankan, `npm start` (`scripts/bootstrap-and-start.mjs`) otomatis melakukan langkah-langkah berikut secara berurutan:

1. **Verifikasi Node.js**: Memastikan versi Node.js minimal `v18+`.
2. **Inisialisasi `.env` & Folder Data**: Membuat file `.env` dari `.env.example` (jika `.env` belum ada) serta menyiapkan folder `./bin/` dan `./.ytm-data/`.
3. **Cek & Instal Paket npm**: Memeriksa kelengkapan `node_modules` (termasuk `express`, `vite`, `react`, `tsx`, dll). Jika ada yang belum terpasang, otomatis menjalankan `npm ci` / `npm install`.
4. **Cek & Unduh `yt-dlp`**: Memeriksa `./bin/yt-dlp` atau `yt-dlp` global di `PATH`. Jika tidak ada, otomatis mengunduh rilis resmi terbaru dari GitHub ke `./bin/` (memilih binary standalone bila Python tidak terpasang).
5. **Cek & Unduh `ffmpeg`**: Memeriksa `./bin/ffmpeg` atau `ffmpeg` di `PATH`. Jika belum ada, otomatis mencoba mengunduh binary statis `ffmpeg` untuk konversi download MP3 (opsional; streaming audio tetap berjalan tanpa `ffmpeg`).
6. **Build Frontend Produksi**: Memeriksa apakah `dist/index.html` belum ada atau sudah tertinggal dari perubahan terbaru di `src/`, `public/`, `index.html`, `vite.config.ts`, atau `package.json`. Jika perlu, otomatis menjalankan `npm run build`.
7. **Menjalankan Server Produksi**: Menjalankan `server.ts` dengan `NODE_ENV=production` dan meneruskan sinyal `SIGINT`/`SIGTERM` untuk shutdown yang bersih.

Jika Anda hanya ingin mengecek dan mengunduh semua kebutuhan tanpa langsung menyalakan server (misalnya saat provisioning awal):

```bash
npm run preflight
```

---

## 3. Menjalankan dengan PM2 (Recommended untuk VPS / Server)

### Instalasi PM2 (jika belum ada)

```bash
npm install -g pm2
```

### Opsi A — Menggunakan `ecosystem.config.cjs` (Direkomendasikan)

Proyek ini sudah menyertakan konfigurasi PM2 siap pakai (`ecosystem.config.cjs`) dengan mode `fork`, `instances: 1`, `autorestart: true`, batas memori `750M`, dan `NODE_ENV=production`:

```bash
pm2 start ecosystem.config.cjs
```

### Opsi B — Langsung via Perintah PM2 + `npm start`

```bash
pm2 start npm --name "ytm-player" -- start
```

> **Penting:** Tetap gunakan `instances: 1` (fork mode, bukan cluster mode) karena cache stream `yt-dlp`, cookie YouTube lokal (`./.ytm-data/cookies.txt`), dan fallback signing secret berada di memori/storage proses tunggal.

### Agar PM2 Otomatis Jalan Setelah Server Reboot

```bash
pm2 save
pm2 startup
```

Jalankan perintah output yang diberikan oleh `pm2 startup` bila diminta di terminal.

### Perintah Monitoring & Pengelolaan PM2

```bash
pm2 status                  # Cek status proses
pm2 logs ytm-player         # Lihat log realtime & proses bootstrap
pm2 restart ytm-player      # Restart server (otomatis cek ulang requirements & rebuild jika ada update kode)
pm2 stop ytm-player         # Hentikan server
pm2 delete ytm-player       # Hapus dari daftar PM2
```

---

## 4. Konfigurasi Environment (`.env`)

Saat pertama kali dijalankan, `.env` dibuat dari `.env.example`. Sesuaikan nilainya sesuai kebutuhan deployment Anda:

| Variabel | Wajib | Default / Contoh | Keterangan |
| :--- | :--- | :--- | :--- |
| `PORT` | Tidak | `3000` | Port HTTP tempat Express server berjalan (`0.0.0.0:PORT`). |
| `APP_URL` | Opsional | `https://domain-anda.com` | URL publik aplikasi Anda. |
| `BILLING_SIGNING_SECRET` | Disarankan (Prod) | string acak >= 16 karakter | Kunci HMAC untuk menandatangani token entitlement `YTM Pro`. Jika kosong, server membuat secret acak sementara per restart (user Pro perlu restore purchase setelah server restart). |
| `ALLOW_BILLING_PREVIEW` | Opsional | `true` (saat Play belum diset) | Set `"false"` di produksi setelah Google Play Billing aktif agar mode preview checkout dinonaktifkan. |
| `GOOGLE_PLAY_PACKAGE_NAME` | Untuk Play Billing | `com.example.ytmplayer` | Application ID aplikasi Android / TWA di Google Play Console. |
| `GOOGLE_PLAY_SHA256_CERT_FINGERPRINTS` | Untuk Play Billing | `AA:BB:CC:...` | SHA-256 fingerprint (pisahkan dengan koma jika lebih dari satu) untuk endpoint verifikasi TWA `/.well-known/assetlinks.json`. |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | Untuk Play Billing | JSON / Base64 JSON | Kredensial Service Account Google Cloud yang memiliki izin Android Publisher API (`androidpublisher`) untuk memverifikasi purchase token di server. |
| `GOOGLE_PLAY_BILLING_SKUS` | Opsional | `ytm_pro_monthly,ytm_pro_yearly,ytm_pro_lifetime` | Daftar SKU produk/langganan Google Play yang terdaftar. |

---

## 5. Mengatasi Pembatasan IP Datacenter / Cookies YouTube

Jika aplikasi dijalankan di VPS/Cloud dengan IP datacenter dan YouTube meminta verifikasi *"Sign in to confirm you're not a bot"*:

1. Ekspor `cookies.txt` dari browser Anda menggunakan ekstensi Netscape cookies pada sesi YouTube yang login.
2. Buka menu **Settings** di web YTM Player, lalu tempel isi `cookies.txt` ke bagian Cookies YouTube dan simpan. Server menyimpannya di `./.ytm-data/cookies.txt`.

---

## 6. Daftar Skrip NPM

| Perintah | Fungsi |
| :--- | :--- |
| `npm start` | Cek & instal seluruh requirements, build frontend bila perlu, lalu jalankan server produksi (`NODE_ENV=production`). |
| `npm run preflight` | Hanya cek/instal requirements dan build `dist/` tanpa menyalakan server (`--check-only`). |
| `npm run dev` | Menjalankan server Express + Vite dev middleware untuk pengembangan lokal. |
| `npm run build` | Membangun bundle frontend produksi ke folder `dist/` termasuk Service Worker PWA. |
| `npm run lint` | Pemeriksaan tipe TypeScript (`tsc --noEmit`). |
| `npm run clean` | Menghapus folder hasil build `dist/`. |

---

## 7. Verifikasi Setelah Server Berjalan

Setelah server aktif, Anda dapat memastikan layanan berjalan normal melalui endpoint berikut:

- **Web App**: `http://localhost:3000/`
- **Health Check**: `GET http://localhost:3000/api/health` → mengembalikan `{ ok: true, ytdlp: true, cookies: ... }`
- **Billing Status**: `GET http://localhost:3000/api/billing/status`
- **TWA Asset Links**: `GET http://localhost:3000/.well-known/assetlinks.json`
