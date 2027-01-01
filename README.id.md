# Hushbug

[English](README.md) · [Panduan juri](frontend/docs/judges.md) · [Kesiapan mainnet](backend/docs/readiness.md)

Mengunci reward sebelum bug diperbaiki melindungi researcher. Jika dilakukan secara terbuka, penyerang tahu seberapa serius bug itu. Hushbug mengunci reward terenkripsi, dan siapa pun bisa memeriksa bahwa reward itu dibayar.

Proyek ini bernama CipherBounty sampai 31 Desember 2026. Kontrak yang sudah di-deploy, program testnet selain Sandbox bawaan, dan permintaan tanda tangan persetujuan reward di wallet masih menampilkan nama itu, karena tidak bisa diubah setelah deploy.

[Escrow V3](backend/contracts/src/ProgramEscrowV3.sol) menghitung reward dari dua input terenkripsi dengan Zama FHE. Customer menetapkan reward untuk tiap tingkat keparahan saat program dibuka. Triager kemudian hanya mengirim tingkat keparahan terenkripsi. Kontrak memilih reward lalu menguncinya secara penuh, atau menandainya menunggu dana. Setelah triager mengirim tingkat keparahan, customer tidak bisa menahan reward itu jika saldonya cukup. Reward yang masih menunggu dana belum terjamin, karena tidak ada yang memaksa customer menambah dana. Customer bisa saja juga memegang wallet triager, dan kontrak tidak bisa mendeteksinya. Kedua input tidak pernah dipublikasikan.

Sebelum laporan pertama, kontrak juga membuktikan bahwa tiap reward memenuhi minimum publiknya dan saldo cukup untuk satu reward Critical. Laporan teknis dilindungi envelope OpenPGP terpisah yang tidak bisa dibuka customer. Setelah tingkat keparahan ditetapkan, triager bisa mengirim ringkasan bug terenkripsi kepada customer.

Token biasa juga bisa menyembunyikan tingkat keparahan dengan mengunci batas maksimum untuk setiap laporan. Namun setiap laporan terbuka akan menahan dana sebesar batas itu, dan pembayaran akhirnya tetap publik. Bukti zero-knowledge membutuhkan pihak yang mengetahui tabel reward sekaligus tingkat keparahannya. Dengan FHE, kontrak menggabungkan keduanya sendiri, jadi triager tidak pernah melihat nominal dan customer tidak perlu online. Panduan juri membahas [alternatif ini dan biaya FHE](frontend/docs/judges.md#why-not-something-simpler).

Program baru memakai V3. Pada 27 Desember 2026 [satu program V3](https://testnet.bscscan.com/address/0xa840917B42093bD7b523f42420f3d29A1Ba5Cb7E) berjalan di BSC Testnet dari deploy sampai [satu reward dibayar](https://testnet.bscscan.com/tx/0x82ff5f0ec0f1afc33b43d6bbc37dd98390ad6a826d9316b17b4824b1fb8d51ad). [Program kedua](https://testnet.bscscan.com/address/0x42501b9FFD94887EF58659C356bB1f3edBA8Fc10) menahan satu reward Critical sampai customer menambah dana, membayarnya penuh, lalu mengembalikan sisanya. [Program ketiga](https://testnet.bscscan.com/address/0xc62C1e5Fd314F804B7F11f3efFf32cd1c2c9f9CF) dijalankan lewat aplikasi web ini oleh skrip yang mengeklik untuk tiap peran. Program itu membayar dua laporan dari dua triager berbeda dan tetap terbuka. Periksa ketiganya dengan `npm run testnet:verify:v3`. Tabel di bawah juga memuat V1 dan V2, tempat customer mengisi nominal tiap reward dan kontrak memeriksanya terhadap saldo terenkripsi.

**Demo khusus chain 97 dengan cUSDCMock dan laporan sintetis.** Frontend dan PostgreSQL dijalankan lokal. Kontrak belum diaudit independen. Jangan gunakan dana mainnet, kunci produksi atau laporan kerentanan nyata.

[Panduan tiga peran](frontend/docs/web.md) · [Arsitektur](backend/docs/architecture.md) · [Bukti testnet](backend/docs/testnet.md) · [Kontrak dan SDK](backend/docs/contracts.md) · [Operasional](backend/docs/operations.md) · [Hosting](backend/docs/hosting.md) · [Asal komponen](THIRD_PARTY_NOTICES.md)

## Struktur proyek

- [frontend/](frontend/) berisi halaman Next.js, antarmuka wallet dan tes browser. Rute `/api/*` meneruskan permintaan ke [kode API di backend](backend/server/api.ts).
- [backend/](backend/) berisi API, modul bersama, klien Zama, kontrak Solidity dan migrasi PostgreSQL.

Pasang dependensi satu kali dan jalankan perintah npm dari root repo. Skrip kontrak menautkan dependensi ke `backend/` agar jalur sumber Solidity sama dengan yang dipakai saat deployment. Untuk menggunakan Forge secara langsung, jalankan `npm run forge:setup`, lalu `cd backend` untuk memakai [foundry.toml](backend/foundry.toml).

## Coba dari komputer sendiri

Untuk melihat [beranda](http://127.0.0.1:3097/) dan [guided demo](http://127.0.0.1:3097/demo), cukup jalankan instalasi npm, `npm run web:build` dan `npm run web:start`. Kedua halaman ini bisa dibuka tanpa wallet maupun PostgreSQL. Pilih peran untuk membandingkan akses, lalu ikuti dua reward V3 di guided demo. Reward kedua lebih besar dari saldo, menunggu tambahan dana, lalu dibayar penuh. Langkah **Finalize** menunjukkan mengapa tiap tahap pembayaran memerlukan dua transaksi. Tombol **Verify receipts** memeriksa dua belas transaksi publik dari dua program V3 dan Relay V2.

Di [Privacy playground](http://127.0.0.1:3097/demo/playground), pilih tingkat keparahan **Critical** dan saldo **35**, lalu lihat apa yang dilakukan kontrak. Kedua belas hasilnya direkam dari pengujian kontrak V3 lokal. Ganti peran untuk melihat apa yang boleh dibaca tiap pihak. Tabel di bawahnya menampilkan hasil uji dekripsi terpisah.

Pilih **Try the guided demo** di beranda untuk mengikuti simulasi dan melihat apa yang tampak bagi publik di tiap langkah. Di bawahnya, **Check permissions** membaca dari BSC Testnet siapa yang boleh mendekripsi satu reward asli. Pilih **Browse programs** untuk melihat daftar program. Saat registry tidak tersedia, katalog tetap menampilkan aturan, scope, dan tautan pembayaran Browser, Sandbox, Lab, dan Relay dari salinan data publik. Untuk membandingkan batas reward dan menyaring versi escrow, jalankan aplikasi lengkap lalu pilih **Retry registry**. Laporan hanya bisa dikirim ke program yang kunci triagernya terdaftar dan disetujui di database Anda, misalnya program yang Anda buat sendiri.

Untuk aplikasi lengkap, siapkan Node.js 22.13+ seri 22 atau 24+, npm dan PostgreSQL lokal. Pastikan `initdb`, `pg_ctl`, `pg_dump` dan `pg_restore` tersedia di PATH. Jalankan sebagai pengguna biasa di macOS atau Linux.

```sh
git clone https://github.com/zakyirsyaad/cypherbounty.git
cd cypherbounty
npm ci --ignore-scripts --no-audit --no-fund
npm run web:db
npm run web:seed:lab
npm run web:seed:release
npm run web:seed:v3
npm run web:index
npm run web:build
npm run web:start
```

Buka [Programs](http://127.0.0.1:3097/programs) dan pilih [Relay](http://127.0.0.1:3097/programs/0x95eac5E045B0131B9e2ae81D82e2EE1A04dA22AB) → **Onchain activity**. Alur ini hanya membaca testnet dan tidak memerlukan wallet. Perintah `seed` memeriksa deployment lalu memasukkan metadata dan bukti publik. Kunci pengguna, laporan dan ringkasan lokal tidak ikut tersalin.

Di beranda, pilih **Log in**, lalu [pilih peran](frontend/docs/web.md#log-in-by-role). **Researcher** mengirim laporan dan mengeklaim reward, **Customer** membuat dan mendanai program, dan **Triager** meninjau laporan yang ditugaskan kepadanya. Setelah memilih peran, hubungkan wallet dan konfirmasi pesan login.

Menu **My work** mengikuti peran aktif. Pilih **Choose another role** untuk berganti peran dengan wallet yang sama. Hanya sesi Customer yang dapat mendaftarkan program baru. Untuk mengelola program yang sudah ada, gunakan wallet yang terdaftar di escrow.

Untuk pengembangan cepat, jalankan `npm run web:dev` setelah `web:db`. Sandbox sudah tersedia dari manifest. Langkah `seed` dan `web:index` bersifat opsional untuk pengembangan. Untuk mencoba peran sendiri, buat [program baru](http://127.0.0.1:3097/programs/new) dengan wallet uji dan ikuti [panduan](frontend/docs/web.md). Perubahan kontrak memerlukan tBNB untuk gas.

## Bukti BSC Testnet

| Program | Versi | Hasil uji |
| --- | --- | --- |
| [Browser](https://testnet.bscscan.com/address/0xc62C1e5Fd314F804B7F11f3efFf32cd1c2c9f9CF) | V3 | Skrip menjalankan tiga peran dan satu triager pengganti lewat aplikasi web ini. [Dibuka](https://testnet.bscscan.com/tx/0x0fe6862bb7a3162e4973a3ce4e114bb122519c136b2802ac73d0a575b9fd988d), [reward pertama dibayar](https://testnet.bscscan.com/tx/0x7b0f7c120c9d6c08eb325125313deb3205498af44076caccd82170013382a81d), [triager diganti](https://testnet.bscscan.com/tx/0xc0cd99fea629e4cc60143af978eff192c63350fa9e8f43c3bcaecbdadf03be24), [reward kedua dibayar](https://testnet.bscscan.com/tx/0xbac7f7fab4318299f62df345642040cdb2398d80c07e6947f2313d28e26b97e7). Tetap `Open`. Pada database baru, program ini menerima laporan hanya setelah `npm run web:seed:v3`, kunci triager yang baru, dan persetujuan customer atas kunci itu. |
| [Severity](https://testnet.bscscan.com/address/0xa840917B42093bD7b523f42420f3d29A1Ba5Cb7E) | [V3](backend/contracts/src/ProgramEscrowV3.sol) | [Tabel reward dan deposit terenkripsi](https://testnet.bscscan.com/tx/0x9020b59a520118bbe936f8ea32853eb81f1179122e5447397aa78cf8f13747d9), [tingkat keparahan terenkripsi](https://testnet.bscscan.com/tx/0x632f17765e38824e24f19ef9520141fe0cbfff09d1d6679ffa866e1ffe21659b), [reward dikunci](https://testnet.bscscan.com/tx/0x3a2398deb4df02db01751052f85559bd7f2dab3055e222a6fadfa454b56a3534) dan [dibayar](https://testnet.bscscan.com/tx/0x82ff5f0ec0f1afc33b43d6bbc37dd98390ad6a826d9316b17b4824b1fb8d51ad). Customer tidak mengisi nominal. Tetap `Open`. |
| [Shortfall](https://testnet.bscscan.com/address/0x42501b9FFD94887EF58659C356bB1f3edBA8Fc10) | V3 | Dua reward berjalan bersamaan. Satu [menunggu dana](https://testnet.bscscan.com/tx/0xe705966c1356028bb1eafbba790a447e79e53c2602035bf363d592fbc7839d8c), customer [menambah dana](https://testnet.bscscan.com/tx/0x9b5d3e06f84f35cfe18dbb667717a6ef0546684fd5e14ef38a0fa4653aae6124), lalu nominal yang sama [dikunci](https://testnet.bscscan.com/tx/0x98f496127dc2cf8f97d7dcab0a32b3f4e58d09a8f7bf64255297ff855374e6a3) dan [dibayar](https://testnet.bscscan.com/tx/0x5bfe8c3433dbbe833ab7d911b85711f59f10ee2345020b82e944c95a89e3a16a). Sisanya [dikembalikan](https://testnet.bscscan.com/tx/0x2ce2baf4162c3969e613f4b28f5543be8476962470275d558ddbeb6085bb45e3). Fase `Settled`. |
| [Relay](https://testnet.bscscan.com/address/0x95eac5E045B0131B9e2ae81D82e2EE1A04dA22AB) | [V2](backend/contracts/src/ProgramEscrowV2.sol) | [Deposit 3](https://testnet.bscscan.com/tx/0x520074d5b51f155a02def67a268f157c1c7d4603ac86296ee3087d49c6dc3258) dan [top-up 2](https://testnet.bscscan.com/tx/0x38c2b0dae8c642ff957f3f6386be7063b9ec33385405ae8a19b463a2d1154983), [rotasi triager](https://testnet.bscscan.com/tx/0x7fbefd78c06a4648cd1970043c2cb23566039d39615ee14d83ce6d3d8bf5b3d9), [payout 1](https://testnet.bscscan.com/tx/0x9dfea40f706553dead27edc31ea50ad671660cf18c316f6cbc85f3f7c5ecc84c), [reputasi privat](https://testnet.bscscan.com/tx/0x1bb0676ab797b10bfcdb0959dba8c2a1ec0e66a76d1ec7c5250ac2e61aaf3dd6) dan [refund 4](https://testnet.bscscan.com/tx/0x6d340d3b9baa64709025b552a2913a6dbee8e82e8a20cdda12c0f8dd49226bd1). Saldo tersedia nol dan fase `Settled`. |
| [Lab](https://testnet.bscscan.com/address/0x9282869FBF95097F7821F6A2a4a1358B02C75580) | [V1](backend/contracts/src/ProgramEscrow.sol) | Pembuatan escrow terpisah lewat browser, deposit 5 dan payout 1. Tetap `Open`. |
| [Sandbox](https://testnet.bscscan.com/address/0xA2cefB955364b91a5dd725B53aD9d98bc0D02ceD) | V1 | Deposit 100, payout 40, [reservasi 70 ditolak](https://testnet.bscscan.com/tx/0xa663bda9799b4b2abc9254ca5b8c6ae0117843c3ab6c989c20731511714a8d22) saat tersedia 60, lalu payout 1. Tetap `Open`. |

Nominal sintetis itu sengaja dicantumkan dari hasil dekripsi oleh wallet yang berhak. Verifikasi publik Relay dapat diulang dengan `npm run testnet:verify:release`. [Manifest](backend/packages/chain/deployments/bsc-release.json) mencatat 22 transaksi dan gas total 0,0010219077 tBNB. [Rincian semua uji](backend/docs/testnet.md) mencakup keterbatasan verifikasi.

![Overview Hushbug dan tampilan publik satu payout uji V3](frontend/docs/images/overview.png)

## Cara kerjanya

- **Satu escrow per program.** Aplikasi mencocokkan transaksi pembuatan, bytecode dan komitmen kebijakan sebelum mendaftarkan program. Program baru menggunakan V3. V1 dan V2 tetap didukung tanpa mengubah kontrak yang sudah berjalan.
- **Laporan privat.** Browser memakai OpenPGP untuk judul, severity, catatan dan lampiran. Kunci triager diverifikasi terhadap wallet dan persetujuan customer. Setelah rotasi, penulis memilih laporan yang akan dibagikan ulang.
- **Pembayaran.** Triager mengotorisasi penerima berdasarkan persetujuan EIP-712. Di V3 triager juga mengirim tingkat keparahan terenkripsi dan kontrak langsung mengunci reward dari tabel milik customer. Di V1 dan V2 customer mengisi nominal, lalu kontrak memeriksa nominal positif, batas dan anggaran secara terenkripsi. Setiap perpindahan dana menunggu finalisasi dengan bukti Zama. Hanya transfer penuh yang menjadi `Paid`.
- **Setelah review.** Customer bisa mencatat PR GitHub yang sudah digabung. Researcher dapat mengonfirmasi perbaikan dan memilih untuk menghitung payout dalam total privat per program. Ringkasan publik perlu dua persetujuan untuk revisi yang sama dan langkah terbit tersendiri.

Alamat wallet, waktu, status, keikutsertaan reputasi, minimum dan batas reward, serta jumlah token saat wrapping dan unwrapping tetap terlihat. Reward yang menunggu dana memberi tahu publik bahwa nominalnya melebihi saldo. Bukti dana juga bisa menunjukkan bahwa sebuah temuan bukan Critical jika depositnya kecil. [Panduan juri](frontend/docs/judges.md#what-observers-can-work-out) merinci apa saja yang bisa disimpulkan pengamat. API mengetahui metadata laporan. Mengganti triager tidak menghapus file lama di perangkat orang lain. [Diagram dan tabel akses](backend/docs/architecture.md) menjelaskan batas tiap lapisan.

## Verifikasi

Pasang [Foundry](https://getfoundry.sh/introduction/installation/) dan Chrome untuk rangkaian tes lengkap. Jalankan dari root setelah setup di atas. `npm test` membandingkan ABI dan bytecode ketiga versi dengan build Solidity 0.8.30. [CI](.github/workflows/ci.yml) menggunakan Forge 1.7.1, Node 22, PostgreSQL dan browser dengan identitas sementara.

| Perintah | Pemeriksaan |
| --- | --- |
| `npm test` | Kontrak lokal, format, SDK, tipe, ABI dan bytecode |
| `npm run demo:v3` | Mencocokkan guided demo, dua belas hasil playground dan 36 pemeriksaan akses V3 dengan hasil uji kontrak baru |
| `npm run test:privacy` | Empat reservasi V2 dan 24 pemeriksaan akses V2 dengan cara yang sama |
| `npm run test:web:v2` | Satu award V2 dari persetujuan researcher hingga publikasi ringkasan bersama. Perlu PostgreSQL lokal, Forge, aset web dan port 3099. |
| `npm run test:web:v3` | Satu program V3 dari pembukaan terenkripsi hingga payout: reward yang belum tertutup saldo, top-up, percobaan ulang, klaim saat bukti dana masih tertunda, dan ringkasan bug terenkripsi dari triager. Chain dan SDK Zama disimulasikan. Kebutuhannya sama dengan V2. |
| `npm run test:web:offline` | Katalog saat PostgreSQL tidak tersedia, memakai build produksi dan port 3102 |
| `npm run test:web:payment` | Progres, persetujuan, penanganan proof yang terlambat dan pemulihan di port 3097 |
| `npm run benchmark` | Pengukuran klaim lokal, gangguan layanan simulasi dan pemulihan PostgreSQL. [Hasil benchmark](backend/docs/benchmarks.md) juga mencakup uji input proof melalui SDK. |
| `npm run test:web:guide` | Navigasi demo, perbandingan akses, keyboard, layout dan penanganan RPC. Tambahkan `CB_VERIFY_LIVE=1` untuk memeriksa receipt langsung. |
| `npm run test:web:roles` | Pilihan peran, tujuan setelah login, menu **My work** dan ketiga dashboard dengan wallet simulasi di port 3097 |
| `npm run test:recovery` | Pemulihan PostgreSQL sementara, gangguan relayer dan finalisasi klaim yang tertunda |
| `npm run web:types && npm run web:lint` | Tipe dan lint frontend serta API |
| `npm run test:web && npm run test:web:db` | Kebijakan, envelope, riwayat, hak akses dan perubahan bersamaan di database sementara |
| `npm run test:web:disclosure` | Tiga sesi browser, SIWE, catatan, perbaikan dan persetujuan ulang. Memerlukan build produksi dan port lokal 3098 yang kosong. |
| `npm run test:web:browser` | API, perubahan wallet, kesalahan RPC, navigasi dan layout di server lokal 3097 |
| `npm run test:web:lab && npm run test:web:release` | Navigasi lintas escrow dan status program terdaftar termasuk Relay saat RPC putus |
| `npm run test:web:bootstrap` | Dua putaran seed dan sinkronisasi riwayat dari testnet di database kosong |
| `npm run test:fork && npm run test:relayer` | Skenario token di fork lokal dan bukti input SDK pada verifier BSC |

Tes integrasi memerlukan jaringan. Semua perintah pada tabel berjalan tanpa private key pengguna dan tanpa mengirim transaksi testnet. Lihat [pedoman keamanan](SECURITY.md) untuk batas penggunaan dan pelaporan masalah.
