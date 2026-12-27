# Operasional demo lokal

[Panduan pemulihan dan kesiapan mainnet](readiness.md) memuat skenario gangguan, batas verifikasi, dan kriteria sebelum penggunaan dana riil. `npm run test:recovery` menguji pemulihan database sintetis, percobaan ulang saat relayer pulih, dan finalisasi tertunda tanpa mengirim transaksi.

## Lingkungan

- Jalankan aplikasi dari root. `npm run web:db` menyiapkan cluster privat dan menerapkan migrasi tanpa menghapus laporan. `npm run web:db:stop` menghentikan cluster itu. Untuk menyalakannya lagi jalankan `npm run web:db`.
- Pengaturan bawaan memakai `127.0.0.1:3097` serta socket PostgreSQL lokal dengan autentikasi peer. `CIPHERBOUNTY_DATABASE_URL` mengganti target migrasi dan koneksi web. Pastikan variabel tersebut kosong untuk tes database terisolasi dan perintah retensi. `CIPHERBOUNTY_ORIGIN` mengikat sesi ke satu origin. Isi saat menjalankan aplikasi di alamat selain `127.0.0.1:3097` atau `localhost:3097`.
- `CIPHERBOUNTY_LOG_RPC` hanya mengganti penyedia log historis untuk indexer. Gunakan sumber chain 97 yang dapat membaca rentang blok historis serta hash blok. Jangan merekam URL yang memuat kredensial.
- `npm run web:build` menyalin worker dari paket SDK lokal lalu membuat build produksi. Gunakan `npm run web:start` setelah build. Jika mengubah source, hentikan server sebelum membangun ulang. `npm run web:dev` dapat digunakan selama pengembangan.
- Tes menggunakan Chrome. Pilih `PLAYWRIGHT_CHANNEL=chromium` bila Chromium Playwright sudah terpasang. `CB_SCREENSHOTS` dapat menunjuk direktori privat di luar repo. Hindari menyimpan tangkapan layar passphrase, signature, laporan atau saldo privat saat membuat bukti publik.

## Menjalankan di server

Aplikasi belum di-hosting. Bagian ini menjelaskan pengaturan yang dibutuhkan bila demo dijalankan di balik proxy HTTPS.

| Variabel | Isi |
| --- | --- |
| `CIPHERBOUNTY_ORIGIN` | Origin publik lengkap, misalnya `https://demo.example`. Cookie sesi menjadi `Secure` dan permintaan dari host lain ditolak. |
| `CIPHERBOUNTY_CLIENT_IP_HEADER` | Header yang diisi proxy dengan alamat pengunjung, misalnya `x-forwarded-for`. Wajib jika origin bukan localhost. Server memakai alamat terakhir di header itu, jadi proxy harus menambahkan atau menggantinya di setiap permintaan, dan aplikasi tidak boleh bisa diakses tanpa lewat proxy. Jika tidak, pengunjung bisa mengisi header itu sendiri dan melewati batas login serta batas pembacaan API. Tanpa pengaturan ini login mengembalikan 503. Jika sudah diatur tetapi permintaan datang tanpa header itu, login dan semua pembacaan API publik mengembalikan 503, jadi arahkan pemeriksaan kesehatan lewat proxy atau ke halaman biasa. |
| `CIPHERBOUNTY_BIND`, `PORT` | Alamat dan port untuk `npm run web:start`. Bawaannya `127.0.0.1` dan `3097`. Jika alamatnya bukan loopback, isi juga `CIPHERBOUNTY_ORIGIN`. Tanpa itu login mengembalikan 503. Hal yang sama terjadi jika `next` dijalankan langsung tanpa `CIPHERBOUNTY_BIND`, karena Next mendengarkan di semua alamat. |
| `CIPHERBOUNTY_DATABASE_URL` | Koneksi PostgreSQL. Jalankan migrasi lewat `npm run web:db` dengan variabel yang sama. Jangan isi saat menjalankan tes. |
| `CIPHERBOUNTY_RPC` | RPC chain 97 untuk status, peran, receipt dan pemeriksaan demo di server. Indexer aktivitas memakai `CIPHERBOUNTY_LOG_RPC`. Dua RPC publik menjadi cadangan. Harus berupa alamat HTTP. Nilainya tidak masuk ke kode browser atau log server, tetapi skrip `testnet:verify` juga memakainya dan bisa mencetaknya saat gagal. Browser tetap memakai RPC publik. |
| `CIPHERBOUNTY_LOG_RPC` | RPC chain 97 dengan log historis, bila RPC publik tidak cukup. |

Batas permintaan login dihitung per jaringan pengunjung, bukan per wallet, supaya orang lain tidak bisa memblokir login wallet tertentu. Database hanya menyimpan digest alamat itu.

Pembacaan API publik dibatasi 300 per menit per jaringan. Hitungannya ada di memori proses, jadi tidak menambah beban database, tetapi hilang saat server dimulai ulang dan tidak dibagi antarproses. Batas ini hanya aktif jika `CIPHERBOUNTY_CLIENT_IP_HEADER` diisi, dan tidak menghitung tampilan halaman. Status program dibagi ke semua pengunjung selama lima detik. Jika memakai beberapa proses, tiap proses punya salinan dan hitungan sendiri.

Kesalahan yang tidak terduga menghasilkan satu baris JSON di log server: `reference`, metode, rute, nama error dan kodenya. Alamat escrow dan ID laporan diganti penanda. Pesan error, wallet dan isi permintaan tidak dicatat. Pengguna melihat `Reference` yang sama di layar, jadi minta kode itu saat menelusuri masalah.

## Sinkronisasi dan pemulihan

1. Jalankan `npm run web:index` dan periksa checkpoint per alamat. Rentang log berukuran maksimal 4.500 blok. Setiap batch memeriksa chain, hash blok, identitas escrow dan tiga konfirmasi. Hanya log klaim dengan hasil sukses yang berhak menandai bukti payout.
2. Program menyimpan pointer receipt jika browser menerima konfirmasi lebih dulu. Saat sebuah rentang melewatkan receipt yang masih kanonis, sinkronisasi menahan checkpoint dan mempertahankan pointer. Ulangi dari checkpoint dengan sumber log lengkap. Bila hash checkpoint berubah, proyeksi event untuk escrow itu dibangun ulang.
3. Saat RPC status gagal, detail publik tetap menampilkan kebijakan dan mencoba memuat riwayat. Daftar parsial diberi label. Workspace privat V2 dan V3 memerlukan kesepakatan penugasan pada head dan blok dengan tiga konfirmasi. Hindari memproses informasi triase yang belum dikonfirmasi.
4. Bila transaksi telah terkirim, baca hash asli dan `pendingId`. Di V3 `pendingId` hanya mencakup operasi customer, jadi baca `operationOf(awardId)` untuk reward atau klaim. Gunakan finalisasi operasi yang sama. Periksa `statusOf`, penerima dan event final sebelum menyimpulkan payout telah selesai. Jangan mengirim dana pengganti hanya berdasarkan timeout.
5. `web:seed:lab` dan `web:seed:release` hanya memulihkan metadata publik contoh. Untuk program sendiri, simpan policy lengkap, hash deploy, alamat escrow dan cadangan PostgreSQL terenkripsi. Log blockchain tidak berisi isi laporan, persetujuan kunci atau naskah kebijakan. Pulihkan database ke cluster lokal terpisah, periksa versi dan jalankan ulang migrasi serta indexer sebelum beralih.

## Kunci dan akses tim

Tiap wallet memiliki satu kunci laporan per escrow. Gunakan passphrase unik. Simpan file `.asc` terenkripsi dan passphrase di tempat terpisah dengan akses terbatas. Tim perlu menentukan penjaga cadangan dan cara menyetujui pemulihan sebelum memakai suatu wallet. Aplikasi tidak menyediakan pemulihan terpusat atau pembagian rahasia antarpemegang kunci.

Uji pemulihan dalam profil browser bersih dengan escrow dan wallet yang sama. Setelah **Restore key**, cocokkan fingerprint, buka laporan sintetis dan kunci lagi. Jika backup atau passphrase hilang, server tidak bisa melakukan reset. Pergantian triager pada V2 dan V3 memerlukan wallet baru, penerimaan peran, persetujuan kunci sponsor dan pembagian ulang oleh penulis. Kunci wallet sponsor kontrak tidak bisa diganti melalui aplikasi. V1 juga memiliki triager tetap.

## Retensi dan penghapusan

Tidak ada penghapusan laporan terjadwal. Sebelum melakukan pembersihan, tetapkan batas tanggal untuk program tersebut berdasarkan kebutuhan tim. Tinjau sengketa, kewajiban penyimpanan, salinan di perangkat dan backup. Operator lokal dapat melindungi laporan tertentu dengan menetapkan `reports.retention_hold` menjadi `true` pada baris yang sesuai dengan `vault` dan `id` dalam transaksi database. Verifikasi hanya satu baris terpilih. Lepas perlindungan dengan persetujuan penanggung jawab setelah kasus selesai.

Perintah ini **hanya menghitung** kandidat yang lebih lama dari tengah malam UTC tanggal pilihan. Contoh berikut memakai tanggal sebelum program demo dibuat.

```sh
npm run web:retention -- 0x95eac5E045B0131B9e2ae81D82e2EE1A04dA22AB 2024-04-01
```

[Implementasi](../server/retention.ts) membatasi kandidat ke `Rejected`, `Duplicate`, atau `Closed` dengan bukti pembayaran terindeks. Consent harus sudah kedaluwarsa sebelum batas. Kasus dengan catatan baru, draf, publikasi atau penahanan tidak disertakan. Preview mencetak jumlah per status dan digest jika ada kandidat. Identitas laporan tidak dicetak.

**Langkah permanen, khusus operator lokal.** Hanya jika penghapusan disetujui, jalankan perintah yang sama dengan tambahan `--apply <digest-dari-preview>`. Proses mengunci tabel terkait, menghitung ulang kandidat lalu menolak digest yang berubah. Penghapusan mencakup laporan terpilih, catatan terkait dan riwayat privatnya. Kunci publik, kebijakan, event chain dan backup eksternal tidak ikut dihapus. Ini penghapusan logis dari tabel aktif, tanpa jaminan penghapusan fisik dari WAL, backup atau perangkat. [Tes retensi](../../frontend/tests/retention.test.mjs) berjalan pada database sementara.

## Sengketa dan insiden

- Jika keputusan diperselisihkan, lindungi laporan dari penghapusan dan tunda publikasi. Gunakan riwayat revisi, persetujuan dan transaksi publik untuk menelusuri urutan kejadian. Pihak yang berhak membuka isi melakukan pemeriksaan terpisah. Jangan memasukkan laporan teknis ke issue publik.
- Bila kunci dicurigai bocor, hentikan akses aplikasi lokal, akhiri sesi terkait, amankan salinan bukti yang diperlukan dan periksa izin operator. Batalkan izin yang tidak lagi diperlukan dengan wallet berwenang. Nilai batas waktu reservasi sebelum memutuskan penutupan intake permanen.
- Untuk kesalahan publikasi, batasi akses ke instalasi lokal dan koordinasikan penanganan dengan kedua pihak. Setelah terbit, UI tidak mendukung pembatalan publikasi. Salinan yang sudah diunduh mungkin tetap ada.
- Insiden pada kontrak atau kegagalan KMS yang berkepanjangan memerlukan pemeriksaan independen. Tidak ada akses admin untuk melewati bukti Zama, mengubah penerima atau membatalkan transaksi yang final. Kontrak tidak menyediakan arbitrase sengketa.
- Sebelum menerima data nyata, tinjau implementasi kontrak dan pengelolaan kunci secara independen, uji pemulihan backup, tentukan kebijakan retensi, dan siapkan kanal insiden privat serta proses sengketa yang disepakati.
