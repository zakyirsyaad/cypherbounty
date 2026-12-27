# Escrow V3: hadiah dihitung kontrak dari data terenkripsi

Disetujui 27 Desember 2026. Dikerjakan di branch lokal `feat/v3-escrow`, tanpa push dan tanpa transaksi testnet.

## Tujuan

Di V2 customer mengetik sendiri jumlah hadiah, sehingga enkripsi hanya menyembunyikan angka dari publik. V3 menggabungkan dua rahasia dari dua pihak: tabel hadiah milik customer dan tingkat keparahan dari triager. Kontrak memilih dan mengunci hadiahnya tanpa melihat keduanya.

Alasan memakai FHE: jumlah hadiah bug bounty membocorkan tingkat keparahan bug yang mungkin belum ditambal.

Sasaran:

- Peneliti melihat bukti publik bahwa program punya dana untuk satu hadiah tertinggi sebelum mengirim laporan.
- Laporan yang diterima langsung mengunci hadiah. Customer tidak perlu mengirim transaksi dan tidak bisa menolaknya.
- Hadiah tidak pernah dipotong diam-diam.
- Beberapa hadiah bisa diproses bersamaan.
- V1 dan V2 tetap berjalan, dan bytecode keduanya tidak berubah.

Bukan sasaran: arbitrase sengketa, hak veto customer, deploy ke mainnet, pembayaran otomatis tanpa transaksi klaim.

Kegagalan walau tesnya lulus: publik bisa membaca tingkat keparahan atau jumlah hadiah, dana bisa terkunci permanen, atau UI menjanjikan dana yang tidak terbukti.

## Pendekatan yang dipertimbangkan

1. Kontrak pemeriksa dana terpisah untuk V2. Risiko rendah, tetapi customer tetap menentukan jumlah.
2. **V3 dengan tabel hadiah terenkripsi (dipilih).** Perubahan lebih besar, tetapi enkripsi menjadi inti mekanismenya.
3. Bayar langsung saat laporan diterima. Transaksi lebih sedikit, tetapi pemulihan saat dana kurang atau transfer parsial melemah.

## Kontrak

`backend/contracts/src/ProgramEscrowV3.sol`. Nama getter V2 (`pendingId`, `pendingOperation`, `pendingAward`, `resultHandle`, `statusOf`, `available`, dan lainnya), posisi enum, tanda tangan event, dan format persetujuan EIP-712 dipertahankan. Pembaca yang memakai ABI V2 tetap bisa membaca V3.

### Konstruktor

`(token, triager, maxReward, settlementWindow, policyHash, uint64[4] minimums)`. Urutan tingkat: 0 Low, 1 Medium, 2 High, 3 Critical. Syarat: `0 < minimums[0] <= ... <= minimums[3] <= maxReward`. Chain yang diterima: 97, 56, dan 31337. Aplikasi tetap hanya memakai 97.

### Membuka program

`open(externalEuint64[4] table, externalEuint64 deposit, bytes proof)`, customer saja, fase Draft. Hasil publiknya satu bit. Nilainya 1 hanya jika semua ini benar:

- tiap hadiah memenuhi minimum publik tingkatnya
- tabel tidak menurun dari Low ke Critical, dan Critical tidak melebihi `maxReward`
- saldo setelah transfer cukup untuk satu hadiah Critical

Jika syarat gagal sebelum transfer, kontrak memindahkan nol token. Tabel boleh dikirim ulang selama Draft dan tidak bisa diubah setelah terbuka. Pembukaan yang sukses sekaligus menjadi bukti dana pertama. `minimums()` dan `rewards()` mengembalikan keempat tingkat sekaligus. Isi `rewards()` hanya bisa didekripsi customer.

### Menerima laporan

`authorizeAward(awardId, recipient, nonce, deadline, signature, externalEuint8 severity, bytes proof)`, triager saja, dengan pemeriksaan persetujuan yang sama seperti V2. Kontrak:

1. mengambil dua bit terendah dari `severity`, jadi indeks selalu 0 sampai 3 dan tidak ada keadaan "tidak valid" yang bocor
2. memilih hadiah dari tabel dan menyimpannya sebagai `amount`
3. mengunci penuh jika saldo cukup, atau nol jika kurang
4. menerbitkan satu bit hasil

`amount` bisa dibaca customer sejak langkah ini, dan peneliti baru setelah hadiahnya terkunci. Kalau peneliti bisa membacanya lebih awal, triager yang memakai wallet kedua bisa memeriksa isi tabel tanpa biaya. Triager tidak bisa membacanya. Customer dapat menyimpulkan tingkat keparahan dari jumlahnya, kecuali dua tingkat memakai hadiah yang sama.

Tingkat keparahan tidak bisa dikoreksi setelah dikirim. UI meminta konfirmasi terpisah sebelum mengirim.

Hasil 0 mengubah status ke `NeedsFunds` (posisi enum yang sama dengan `NeedsRevision`). Setelah deposit ditambah, `reserve(awardId)` mencoba lagi dengan jumlah yang sama. Tiap percobaan menerbitkan satu perbandingan dengan saldo, jadi pemanggilnya dibatasi: customer, triager yang aktif, dan peneliti terkait selama triager yang menerima laporannya masih bertugas. Setelah triager diganti, peneliti perlu bantuan salah satu pihak aktif. Tanpa batas ini, laporan yang diterima triager curang bisa menghabiskan setiap deposit berikutnya. `unfundedAwards()` menghitung hadiah diterima yang belum terkunci.

### Klaim

`claim(awardId)` boleh dipanggil siapa pun. Token hanya bisa masuk ke `recipient`. Percobaan ulang untuk transfer parsial sama dengan V2.

### Operasi tertunda

- Satu slot program untuk `Open`, `Fund`, `Refund`, dan `Coverage` (`pendingId`). `Coverage` yang belum dijawab boleh diganti operasi lain. ID lamanya lalu ditolak dengan `InvalidOperation`.
- Satu operasi per hadiah untuk `Reserve` dan `Claim` (`operationOf(awardId)`), tidak saling menunggu dan tidak menunggu slot program.
- `finalize(operationId, result, proof)` mencari operasi lewat ID. Aman karena saldo sudah dipindah atau dikunci pada transaksi request.

### Bukti dana

`proveFunds()`, customer saja, menerbitkan satu bit `Critical <= available`. `fundsProven()` bernilai true hanya jika bukti sukses terakhir dibuat setelah percobaan penguncian terakhir. Setiap `authorizeAward`, `reserve`, dan `refundAvailable` membuat bukti lama tidak berlaku. Bukti yang diminta sebelum penguncian tetapi difinalisasi sesudahnya juga tidak berlaku. Nilainya juga false selama masih ada hadiah diterima yang belum terkunci, dan di luar masa review. Bukti yang basi hanya menampilkan peringatan. Peneliti tetap bisa mengirim laporan.

### Penutupan

`closeIntake` dan `refundAvailable` sama dengan V2, dengan dua tambahan: `fund` dan `reserve` tetap boleh sampai refund selesai agar hadiah `NeedsFunds` bisa dilunasi, dan `refundAvailable` boleh dipakai di Draft jika saldo pernah terisi. Jalur Draft hanya berguna saat token memindahkan kurang dari yang diminta, jadi UI tidak menampilkannya. `authorizeAward` dan `proveFunds` hanya berlaku selama masa review.

### Yang terlihat publik

Dompet, waktu, jumlah laporan yang diotorisasi, minimum dan batas atas hadiah, serta bit hasil. Hasil `NeedsFunds` memberi tahu publik bahwa hadiah itu lebih besar dari saldo. Bukti dana memberi batas bawah saldo relatif terhadap hadiah Critical yang tersembunyi.

Tiga kebocoran lain yang tidak bisa ditutup kontrak:

- Pada saldo yang sama, hadiah yang terkunci dan hadiah yang `NeedsFunds` membuka urutan tingkat keparahannya.
- Jika customer membungkus W secara publik lalu mengembalikan sisa R secara publik, orang bisa menghitung W dikurangi R, yaitu total hadiah.
- Peneliti yang mengubah hadiah menjadi token biasa membuka jumlahnya.

### Batas kepercayaan

Keputusan triager langsung mengunci uang. Triager curang bisa menghabiskan deposit. Pembatasnya adalah besar deposit, `maxReward`, dan penggantian triager. Customer yang membiarkan hadiah berstatus `NeedsFunds` sampai masa penyelesaian habis tetap bisa menarik sisa dana.

Customer bisa menunjuk wallet keduanya sendiri sebagai triager, lalu menolak semua laporan. Ini juga berlaku di V2. Kontrak tidak bisa membedakan pemilik wallet, jadi peneliti perlu menilai siapa triagernya.

Token yang dikirim langsung ke alamat escrow tidak masuk pembukuan dan tidak bisa ditarik.

## Aplikasi dan server

- `Policy.version` menerima 3 dengan `minimums` (empat string jumlah). `policyHash` V3 memakai awalan `CipherBounty/3` dan menambahkan `minimums` di akhir. Input hash V1 dan V2 tidak berubah.
- Pemeriksaan `version === 2` untuk rotasi triager diganti fungsi bersama `rotates(project)`. Perilaku khusus V3 memakai `automatic(project)`.
- `snapshot()` untuk V3 juga mencocokkan `minimums` dan membaca `fundsProven`.
- Server tidak pernah menerima tabel hadiah, tingkat keparahan, atau jumlah.
- Program baru dari UI memakai V3. Program V2 yang deploy-nya belum terdaftar tetap bisa diselesaikan.
- Customer: form pembukaan (tabel dan deposit), tambah dana, bukti dana, dan percobaan ulang untuk hadiah yang kekurangan dana. Form jumlah hadiah tidak tampil di V3.
- Triager: pilihan tingkat keparahan saat otorisasi, lalu konfirmasi hasil.
- Halaman publik: rentang hadiah per tingkat dan status bukti dana.
- Rekomendasi jumlah dari triager tidak dipakai di V3 karena customer tidak lagi menentukan jumlah.

## Perbaikan lain di branch ini

1. Izin dekripsi dipakai ulang selama sesi, hanya di memori, untuk satu wallet dan paling lama satu hari. Izin dibuang saat logout, saat sesi habis, atau saat halaman dimuat ulang.
2. Unwrap dari halaman Rewards dengan peringatan bahwa jumlahnya menjadi publik. ID permintaannya disimpan di browser sampai token diterima, karena wrapper tidak menyimpan daftar per wallet.
3. Log error produksi dengan ID permintaan, tanpa isi permintaan, wallet, atau alamat database.
4. Batas `auth/nonce` tidak lagi bisa mengunci wallet orang lain.
5. Konfigurasi hosting: alamat bind, variabel lingkungan, dan panduan. Tidak ada deploy.
6. Koreksi klaim privasi: hasil "ditolak" di V2 memberi tahu bahwa saldo kurang dari permintaan, dan unwrap bersifat publik.

## Pengujian

- Foundry: alur penuh, batas tepat tiap tingkat, tabel tidak valid, dana kurang lalu ditambah, operasi paralel dan urutan finalisasi terbalik, bukti dana basi, izin baca per peran, klaim oleh pihak luar, transfer parsial, dan fuzz konservasi saldo.
- Biaya HCU diukur dengan `lastHCU()` dan dibandingkan dengan batas bawaan 20 juta per transaksi dan 5 juta kedalaman.
- Klien, server, dan UI: tes yang ada tetap lulus, ditambah kasus V3 di berkas tes masing-masing.

## Diserahkan ke pelaksana

Nama fungsi internal, tata letak form, dan pembagian berkas selama mengikuti pola yang ada.
