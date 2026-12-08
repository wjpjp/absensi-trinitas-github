# Absensi Digital SMA Trinitas Bandung

Aplikasi absensi sekolah berbasis GPS dengan akun siswa, orang tua, guru, wali kelas, guru BK, dan administrator. Frontend dan backend berjalan dalam satu aplikasi Node.js tanpa proses build.

## Status data saat ini

- Database aktif: `data/absensi.db`
- Hanya ada **satu akun siswa** yang bisa login, yaitu akun uji `Siswa Test` (NIS `269001`, kelas `XII-4`). Tidak ada siswa contoh lain untuk memenuhi daftar; daftar siswa akan bertambah hanya lewat menu admin atau impor.
- Akun pendamping akun uji: 1 orang tua, 1 wali kelas XII-4, dan 1 guru BK. Data siswa/staf asli dapat ditambahkan lewat menu admin.
- Data demo tidak dimuat ulang (`SEED_DEMO=false`).
- Nonaktifkan atau hapus akun uji sebelum dipakai produksi.
- Login administrator: `admin@test.local` / `Admin#12345`
  Ganti password ini sebelum server dibuka ke publik.
- Login akun uji: siswa `siswa.test@student.trinitas.sch.id` / `Siswa#12345`, orang tua `ortu.test@email.com` / `Ortu#12345`, wali kelas `wali.xii4@trinitas.sch.id` / `Staf#12345`, guru BK `bk@trinitas.sch.id` / `Staf#12345`.

## Menjalankan di komputer lokal

Prasyarat: **Node.js 24 atau lebih baru**.

```bash
npm install
npm start
```

Buka `http://localhost:3100`.

Konfigurasi ada di `.env`. File tersebut tidak ikut ter-commit dan harus disertakan saat mengunggah ke server trial.

## Mengisi daftar siswa

Masuk sebagai administrator, lalu buka **Pengguna**.

- **Tambah akun** untuk satu siswa.
- **Impor siswa** untuk banyak siswa sekaligus.

Format impor:

```csv
Nama,Email,NIS,Kelas,Telepon,Password
Nama Siswa,siswa@student.trinitas.sch.id,262001,X-1,08123456789,Siswa#12345
```

Kolom `Telepon` dan `Password` boleh dikosongkan. Maksimal 150 siswa per impor. Password kosong akan dibuat otomatis oleh sistem dan dapat diunduh setelah impor.

Setelah siswa masuk, orang tua dapat membuat akun sendiri menggunakan NIS anak, atau admin dapat membuatkannya.

## Mengisi akun staf sekolah

Masuk sebagai administrator, buka **Pengguna → Tambah akun**, lalu pilih peran **Guru**, **Wali Kelas**, atau **Guru BK**. Wali kelas wajib diisi nama kelas yang diampu.

Staf juga dapat mendaftar sendiri melalui halaman **Daftar** menggunakan `STAFF_CODE` yang ada di `.env`. Setelah itu admin dapat menyesuaikan peran atau kelasnya.

## Koreksi kehadiran (siswa lupa absen)

Administrator dan wali kelas dapat mengoreksi siswa yang sebenarnya sudah datang tetapi lupa absen:

1. Buka **Rekap Harian**.
2. Klik tombol **Hadir** pada baris siswa.
3. Pilih **Hadir** atau **Terlambat**, isi jam kedatangan sebenarnya, dan tulis alasan.
4. Simpan.

Koreksi disimpan dengan metode **manual/staf**, bukan GPS, dan tercatat di audit log. Sistem menolak kombinasi yang tidak konsisten (misalnya status Hadir dengan jam setelah jam masuk). Guru dan guru BK hanya dapat mencatat Izin, Sakit, atau Alpa; koreksi Hadir/Terlambat khusus admin dan wali kelas.

## GPS dan validasi lokasi

- Absensi siswa hanya tersimpan bila koordinat perangkat berada di dalam radius sekolah (default **150 m**) dan akurasi GPS tidak lebih buruk dari `MAX_ACCURACY_M` (default **120 m**).
- Akurasi **0 m** dianggap tidak wajar karena biasanya berasal dari lokasi simulasi/DevTools, sehingga ditolak dengan HTTP 422 dan tidak membuat catatan absensi.
- Halaman Absen menampilkan koordinat perangkat, jarak, dan akurasi GPS agar siswa dapat memeriksa apakah lokasinya benar. Jika koordinat menunjuk ke sekolah padahal siswa sedang di rumah, biasanya browser masih memakai lokasi simulasi atau perkiraan Wi-Fi yang meleset.
- Pemeriksaan radius dan akurasi dilakukan **di server**, jadi hasil absensi tidak dapat dipalsukan hanya dengan mengubah JavaScript di browser. Lokasi browser sendiri tetap dapat dimanipulasi lewat DevTools; karena itu laporkan kejanggalan ke wali kelas/BK untuk diverifikasi.

## Izin/Sakit di luar area sekolah

Jika siswa terdeteksi di luar radius sekolah, halaman Absen menampilkan pilihan **Ajukan Izin** dan **Ajukan Sakit** (bukan hanya menolak absensi).

1. Siswa memilih status, menulis keterangan, lalu mengirim pengajuan. Pengajuan tersimpan sebagai **menunggu konfirmasi** dan tidak langsung membuat catatan absensi.
2. Wali kelas, guru BK, dan admin menerima notifikasi. Menu **Konfirmasi Izin** menampilkan antrean pengajuan beserta tombol WhatsApp ke siswa dan orang tua agar kehadiran dapat dikonfirmasi langsung.
3. Wali kelas/BK/admin menyetujui atau menolak pengajuan. Persetujuan membuat catatan absensi Izin/Sakit; penolakan tidak membuat catatan dan siswa dapat mencoba absensi GPS atau mengajukan ulang.
4. Siswa dan orang tua mendapat notifikasi keputusan, termasuk alasan bila pengajuan ditolak.

Demo statis tidak mengirim WhatsApp otomatis; tombol WhatsApp hanya membuka tautan `wa.me` berisi pesan siap kirim. Pengiriman pesan tetap dilakukan oleh staf melalui WhatsApp.

## Peran dan akses

| Peran | Akses utama |
| --- | --- |
| `siswa` | Absen GPS, riwayat pribadi, notifikasi |
| `ortu` | Riwayat dan notifikasi anak |
| `guru`, `wali`, `bk` | Rekap, pembinaan, ekspor CSV |
| `admin` | Semua data, pengguna, pengaturan sekolah, audit |

Wali kelas, guru BK, dan admin juga dapat mengelola antrean **Konfirmasi Izin** untuk memverifikasi pengajuan Izin/Sakit siswa lewat WhatsApp.

Pendaftaran akun staf membutuhkan `STAFF_CODE` yang ada di `.env`.

## Privasi papan publik

Papan publik hanya menampilkan **nama, kelas, jam, dan status**. NIS, koordinat GPS, jarak, dan catatan staf hanya dapat diakses akun berwenang. Pembatasan dilakukan di server.

## Upload ke server trial

1. Gunakan VPS/server yang mendukung **Node.js 24**.
2. Salin seluruh folder proyek, termasuk `.env` dan `data/absensi.db`.
3. Jalankan `npm install --omit=dev`.
4. Sesuaikan `.env`:
   - `NODE_ENV=production`
   - `TRUST_PROXY=1` jika memakai Nginx/Caddy
   - `COOKIE_SECURE=true` setelah HTTPS aktif
   - `JWT_SECRET` diganti dengan string acak minimal 32 karakter
   - `ADMIN_PASSWORD` diganti
5. Jalankan `node server.js` lewat systemd/PM2 agar tetap hidup.
6. Pasang HTTPS. GPS browser hanya berfungsi di HTTPS, kecuali `localhost`.

Contoh konfigurasi tersedia di folder [`deploy/`](deploy/).

> Catatan: `ADMIN_PASSWORD` di `.env` hanya dipakai saat akun admin pertama kali dibuat. Jika database sudah berisi admin, ganti password melalui halaman **Akun Saya**.

## Perintah penting

```bash
npm start       # jalankan server
npm run dev     # jalankan dengan watch mode
npm test        # 22 tes integrasi API
npm run seed    # muat data demo (perlu SEED_DEMO=true dan database kosong)
```

## Backup

Database SQLite berada di `data/absensi.db`. Hentikan server sebelum menyalin file `.db`, atau gunakan fitur backup dari halaman admin. Simpan salinan di luar folder aplikasi.

## Struktur singkat

```text
server.js              Entry point
src/                   Backend Express, SQLite, autentikasi, API
public/                Frontend SPA (HTML, CSS, JavaScript)
data/                  Database SQLite
deploy/                Contoh konfigurasi Nginx, Caddy, dan systemd
tests/                 Tes integrasi API
```
