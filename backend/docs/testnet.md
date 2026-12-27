# Bukti uji BSC Testnet

Semua kontrak ini berjalan di chain 97. Setiap transaksi di tabel dapat diperiksa melalui BscScan. Perintah di bawah membaca RPC tanpa wallet. Verifikasi publik memeriksa receipt dan hasil yang diizinkan kontrak untuk dilihat umum. Nominal sintetis pada uji escrow dicatat dari dekripsi privat oleh wallet demo saat pengujian. Transaksi mint, approve dan wrap pada token dasar memperlihatkan jumlahnya.

```sh
npm run testnet:verify
npm run testnet:verify:web
npm run testnet:verify:lab
npm run testnet:verify:release
npm run testnet:verify:v3
```

## CipherBounty Severity V3

Pada 27 Desember 2026 [skrip V3](../scripts/testnet-v3.mjs) menjalankan satu program dari deploy sampai satu reward dibayar dengan tiga wallet uji baru. [Manifest](../packages/chain/deployments/bsc-v3.json) memuat 13 transaksi. [Verifier](../scripts/verify-v3.mjs) mencocokkan bytecode, kebijakan, pengirim, target, urutan operasi, hasil KMS, biaya dan status akhir tanpa wallet.

| Tahap | Bukti BscScan | Hasil |
| --- | --- | --- |
| Deploy | [Blok 150897220](https://testnet.bscscan.com/tx/0xee77cb1cd5da99aad83a193bfcc22bd569c160b45a4afd7421d3eecbc2b76c48) | [Escrow V3](https://testnet.bscscan.com/address/0xa840917B42093bD7b523f42420f3d29A1Ba5Cb7E) dengan batas 5 cUSDCMock dan minimum publik 0,25, 0,5, 1 dan 3. |
| Persiapan | [Mint](https://testnet.bscscan.com/tx/0x18239a1b616379f0b59ae3b5310f28617e90c1df27f34aa880c7c06b6e257932) · [Approve](https://testnet.bscscan.com/tx/0xce24dd9361bbdf6dd4b027ac5312bf2786929afb66386188e7334715941a9c8e) · [Wrap](https://testnet.bscscan.com/tx/0x6068b15d70df23d0d1a25b96eeefec6ff460402788357bdacc0db8b8f6947009) | 10 USDCMock menjadi 10 cUSDCMock. |
| Pembukaan | [Izin operator](https://testnet.bscscan.com/tx/0x7336f882ca2c3b9e3470430a8e9622fc6a4adb8d35a16798c994f423582fba6d) · [Open](https://testnet.bscscan.com/tx/0x9020b59a520118bbe936f8ea32853eb81f1179122e5447397aa78cf8f13747d9) · [Cabut izin](https://testnet.bscscan.com/tx/0xeef370326b7b14004969de3b1ec2ee0650e8e92a8ca3a8f6be07a7bac65b0013) · [Finalisasi](https://testnet.bscscan.com/tx/0x7772751aebe07a35b96052ff26f35031996213b05858cddc1cce269438e63cbf) | Empat reward terenkripsi dan deposit lolos pemeriksaan kontrak. Program terbuka. |
| Otorisasi | [Gas triager](https://testnet.bscscan.com/tx/0x34021a86a71fd199906733040e6230b85ffc81154f5c4b057791e7917b1be47a) · [Severity terenkripsi](https://testnet.bscscan.com/tx/0x632f17765e38824e24f19ef9520141fe0cbfff09d1d6679ffa866e1ffe21659b) · [Finalisasi](https://testnet.bscscan.com/tx/0x3a2398deb4df02db01751052f85559bd7f2dab3055e222a6fadfa454b56a3534) | Kontrak memilih dan mengunci reward High sebesar 2. Customer tidak mengisi nominal. |
| Klaim | [Klaim oleh sponsor](https://testnet.bscscan.com/tx/0xc9dbb6407f7d3480178144ad399c77eeede8702ebead1a0bb48b3f96ea4224af) · [Finalisasi](https://testnet.bscscan.com/tx/0x82ff5f0ec0f1afc33b43d6bbc37dd98390ad6a826d9316b17b4824b1fb8d51ad) | `Paid`. Transfer aktual dan kenaikan saldo penerima sama-sama 2. Saldo tersedia 8. |

Dari otorisasi sampai `Paid` tercatat 31 detik dalam empat transaksi. Angka ini berasal dari skrip, jadi tidak setara dengan alur Relay lewat browser. Pada akhir uji, wallet penerima punya 0 tBNB dan belum pernah mengirim transaksi. Biaya gas total **0,0009007762 tBNB**, di luar 0,0003 tBNB yang dikirim ke triager. Nominal dan severity di atas adalah nilai sintetis yang tertulis di skrip. Event dan calldata hanya memuat bentuk terenkripsinya.

Program tetap `Open`. Rotasi triager dan alur lewat browser diuji di [Browser V3](#cipherbounty-browser-v3).

## CipherBounty Shortfall V3

Program kedua pada hari yang sama menguji dana kurang sampai refund dengan wallet yang sama. [Manifest](../packages/chain/deployments/bsc-v3-shortfall.json) memuat 26 transaksi, dan `npm run testnet:verify:v3` memeriksa semua program V3.

| Tahap | Bukti BscScan | Hasil |
| --- | --- | --- |
| Pembukaan | [Deploy](https://testnet.bscscan.com/tx/0x00dfcd8dc9859f56f259f68d7e3076241b3fb8ac70f50fb26f83a47567205aaf) · [Wrap](https://testnet.bscscan.com/tx/0x73d90ee33c5f1e5839bfdfa175d86f14371a5b4c1cb7aceb5fc0970d98646dc3) · [Open](https://testnet.bscscan.com/tx/0x5736a6b06a5ef772085acd399006ee30df00ad26116c62dda244bdfcc6290a8e) · [Finalisasi](https://testnet.bscscan.com/tx/0xec6ee586163ecaafbe4639b7a89a607cd0d425dfe58c351e00f495985c10c6a2) | [Escrow V3](https://testnet.bscscan.com/address/0x42501b9FFD94887EF58659C356bB1f3edBA8Fc10) terbuka dengan deposit 5, cukup untuk satu reward Critical. |
| Dua reward sekaligus | [High](https://testnet.bscscan.com/tx/0xc808ee71de27ddab8c855250dce06d2bcae09ea2cb5ec6db0047edfa5aa8f051) · [Critical](https://testnet.bscscan.com/tx/0x84120611de96bb971f2387f5e5afa9d036eb58bf6ced29541909bcd33b9ecfbc) | Keduanya diajukan sebelum ada yang difinalisasi. High mengunci 2, sehingga tersisa 3. |
| Dana kurang | [Finalisasi Critical](https://testnet.bscscan.com/tx/0xe705966c1356028bb1eafbba790a447e79e53c2602035bf363d592fbc7839d8c) · [Finalisasi High](https://testnet.bscscan.com/tx/0xcd9c8cacda6fbc8ba1e807d133bc71b7ad997198251f1632775216d79055df45) | Permintaan kedua difinalisasi lebih dulu dan berstatus `NeedsFunds`. Kontrak tidak memotong reward 5 menjadi 3. High berstatus `Reserved`. |
| Tambah dana | [Top-up](https://testnet.bscscan.com/tx/0x627377ced70cca9f95c50190ec6ef91f9c9c8c5cf252c6e733ddc5776b33adee) · [Finalisasi](https://testnet.bscscan.com/tx/0x9b5d3e06f84f35cfe18dbb667717a6ef0546684fd5e14ef38a0fa4653aae6124) · [Coba lagi](https://testnet.bscscan.com/tx/0x1e1f7e756674704ce5c8b79e8c426577423408061060e65e3236949d700d29bc) · [Finalisasi](https://testnet.bscscan.com/tx/0x98f496127dc2cf8f97d7dcab0a32b3f4e58d09a8f7bf64255297ff855374e6a3) | Deposit 4 menaikkan saldo menjadi 7. Reward Critical terkunci penuh sebesar 5. |
| Klaim | [Klaim High](https://testnet.bscscan.com/tx/0x6ff13e8544c828fbc1a30a7e907546818ac8fa727dca7c4632dfd22af97fd748) · [Klaim Critical](https://testnet.bscscan.com/tx/0x3aad6d0d95937f9ab3dcfa722bea05190e3a6a90687c59de5caa2913948fe1e4) · [Finalisasi Critical](https://testnet.bscscan.com/tx/0x5bfe8c3433dbbe833ab7d911b85711f59f10ee2345020b82e944c95a89e3a16a) · [Finalisasi High](https://testnet.bscscan.com/tx/0xf82c7b12aa0c740fbd0fcb79d682104e474d73b9eed9583a641a470787dc9802) | Keduanya `Paid` dan difinalisasi dalam urutan terbalik. Saldo penerima naik 7. |
| Penutupan | [Tutup intake](https://testnet.bscscan.com/tx/0x79b4a0e353b998bac0df5466903d09e1233d7c4875c40d10580d60e820dd56b0) · [Refund](https://testnet.bscscan.com/tx/0xa3fd3ec21ad5a5f8f27616f198454ec7c45b6fcc3906b562d895d8054ebd65c9) · [Finalisasi](https://testnet.bscscan.com/tx/0x2ce2baf4162c3969e613f4b28f5543be8476962470275d558ddbeb6085bb45e3) | Setelah jendela lima menit, saldo sponsor naik 2. Saldo tersedia 0 dan fase `Settled`. |

Hasil `Failed` pada reservasi terlihat publik. Orang luar tahu saldo tidak menutup reward itu, tetapi kontrak tidak menerbitkan nominal, saldo atau severity-nya. Mint, approve dan wrap memperlihatkan total 9 USDCMock. Skrip menyetor semuanya, jadi saldo program ini bisa ditebak dari wrap itu. Hal yang sama berlaku untuk dua program V3 lainnya, yang menyetor 10 dari 10. Biaya gas total **0,0014764386 tBNB**, di luar 0,0003 tBNB untuk triager. Nominal di tabel adalah nilai sintetis dari skrip dan sudah dicocokkan lewat dekripsi oleh wallet yang berhak.

## CipherBounty Browser V3

Program ketiga pada hari yang sama berjalan lewat aplikasi web, bukan lewat pemanggilan kontrak langsung. [Skrip browser](../scripts/testnet-v3-browser.mjs) membuka Chrome dengan satu profil per wallet lalu menekan tombol yang sama dengan pengguna. Enkripsi, dekripsi dan konfirmasi blok memakai layanan Zama dan BSC Testnet yang asli. Kunci wallet uji tetap di proses skrip, dan halaman hanya menerima antarmuka EIP-1193. Tidak ada orang yang memakai ekstensi wallet dalam uji ini.

[Manifest](../packages/chain/deployments/bsc-v3-browser.json) memuat 22 transaksi dari empat wallet.

| Tahap | Bukti BscScan | Hasil |
| --- | --- | --- |
| Pembukaan | [Deploy](https://testnet.bscscan.com/tx/0xa7a8a2de5ca6762e45773bdbe2525e2272eb2af6f2cc60873d166a0a40543678) · [Wrap](https://testnet.bscscan.com/tx/0x0a9ad81ba45b9d867fa6b947cfd9236ad7e68d894d4a1d648f4ca4f751bd176f) · [Open](https://testnet.bscscan.com/tx/0x34d5b0e569bedc69aa2f539e50b8e8369c08e06dd0417962dd8c72c070ee809e) · [Finalisasi](https://testnet.bscscan.com/tx/0x0fe6862bb7a3162e4973a3ce4e114bb122519c136b2802ac73d0a575b9fd988d) | [Escrow V3](https://testnet.bscscan.com/address/0xc62C1e5Fd314F804B7F11f3efFf32cd1c2c9f9CF) terbuka dengan deposit 10. Aplikasi mengenkripsi empat reward dan deposit di browser. |
| Laporan pertama | [Severity terenkripsi](https://testnet.bscscan.com/tx/0x24393f5515e02b6a9464498a24a2a141d6049786787b8ac0fe75062877ade68a) · [Finalisasi](https://testnet.bscscan.com/tx/0x49f46cc599b58f7303f94b7af053ae13ca8b542661ec123ad9cecfc9630aec42) · [Klaim](https://testnet.bscscan.com/tx/0xc8b17f7a3053ecad4e7ee8c9355ab9c8d957b0a79dd0be3fc2da22085e45c0c1) · [Finalisasi](https://testnet.bscscan.com/tx/0x7b0f7c120c9d6c08eb325125313deb3205498af44076caccd82170013382a81d) | Triager pertama memilih High. Reward 2 terkunci dan dibayar. Peneliti mengirim klaimnya sendiri. |
| Ganti triager | [Nominasi](https://testnet.bscscan.com/tx/0x7e5ec0b606c8ecb5bbb6a6abb6a6601adedab9b6ce03ee964ac5326157a3a073) · [Terima peran](https://testnet.bscscan.com/tx/0xc0cd99fea629e4cc60143af978eff192c63350fa9e8f43c3bcaecbdadf03be24) | Penugasan versi 2 aktif. Customer menyetujui kunci laporan triager baru di aplikasi. |
| Laporan kedua | [Severity terenkripsi](https://testnet.bscscan.com/tx/0xe6f9fd6e8022c8fb953df53ecbc2990e5da201514d16686cfed10d701790e637) · [Finalisasi](https://testnet.bscscan.com/tx/0x616335c082bb7220d0ac5792e98d79bbbd98a9bd76c7be54d04cbf41a319dbbe) · [Klaim](https://testnet.bscscan.com/tx/0x0048414d6a409786b9dccf47c4ef4b53194f57d5bd511596c24275ce8de9b9fe) · [Finalisasi](https://testnet.bscscan.com/tx/0xbac7f7fab4318299f62df345642040cdb2398d80c07e6947f2313d28e26b97e7) | Triager kedua memilih Medium. Reward 1 terkunci dan dibayar. |
| Bukti dana | [Permintaan](https://testnet.bscscan.com/tx/0xe19d387b13f28cd94dd8e9d8b5b9f333f827ce08d05f5ed547a173ccb4106df4) · [Finalisasi](https://testnet.bscscan.com/tx/0x590272738f87299169aad868be343182d930295d0b36ccb06c0e9fe3bd372ca9) | Saldo 7 masih menutup satu reward Critical sebesar 5. |

Dari severity terkirim sampai `Paid` tercatat 48 detik untuk laporan pertama dan 44 detik untuk laporan kedua. Skrip juga memeriksa setiap POST ke server dan akan gagal jika ada field reward, severity atau nominal. Biaya gas total **0,0012087469 tBNB**, di luar dua kiriman 0,0003 tBNB untuk peneliti dan triager baru. Nominal dan severity di tabel adalah nilai sintetis.

Program tetap `Open` dengan jendela penyelesaian satu hari. Laporan dan kunci publiknya hanya ada di database tempat uji dijalankan. Pada database baru, `npm run web:seed:v3` menampilkan programnya, tetapi triager harus mendaftarkan kunci lagi dan customer harus menyetujuinya sebelum program itu menerima laporan.

## CipherBounty Relay V2

[Manifest Relay](../packages/chain/deployments/bsc-release.json) memuat 22 transaksi, alamat, hash kebijakan, hash creation data, hash runtime, versi ABI dan [commit kontrak](https://github.com/zakyirsyaad/cypherbounty/commit/a944dd33c724069373f573f799f8280de8199d43). [Verifier](../scripts/verify-release.mjs) mencocokkan bytecode hasil build dan parameter constructor, memeriksa pengirim, target, urutan operasi, konfirmasi, hasil KMS, pencabutan operator, status akhir dan biaya. Jalankan `npm test` untuk membandingkan hasil kompilasi dengan bytecode di paket TypeScript.

| Tahap | Bukti BscScan | Hasil |
| --- | --- | --- |
| Buat program | [Blok 149428052](https://testnet.bscscan.com/tx/0x28d7c742b1fa2c0d1c3f961dd0595d8c496e5fa2809e2d420ecc3d3f290abcec) | [Escrow Relay](https://testnet.bscscan.com/address/0x95eac5E045B0131B9e2ae81D82e2EE1A04dA22AB) dengan batas 3 cUSDCMock per reward dan jendela demo 300 detik. |
| Persiapan | [Mint](https://testnet.bscscan.com/tx/0x5b109e62ea3b9ae1b9845294036130d9ea8d5ad557965050f3ae20cae4197822) · [Approve](https://testnet.bscscan.com/tx/0x555258b3ee3ef6359c0e72dd181c97d936f77fb163b35d4182418183b4d9d8c5) · [Wrap](https://testnet.bscscan.com/tx/0x65309944668454fb5229fb9132b7d848a934a991a729a3f218e028d2ee6c2983) | 5 USDCMock menjadi 5 cUSDCMock, sisa allowance nol. |
| Pendanaan | [Izin operator](https://testnet.bscscan.com/tx/0xfb61ab19f6f73ef219e76baf73aeb6a70c3f6c50e0ed4bdc6ed7056b216b7f90) · [Deposit](https://testnet.bscscan.com/tx/0x75fe5467145ad27d086ff1f946b24ff4c902632e357964b992569c8e128d01b6) · [Finalisasi](https://testnet.bscscan.com/tx/0x520074d5b51f155a02def67a268f157c1c7d4603ac86296ee3087d49c6dc3258) | Saldo tersedia 3. Intake terbuka. |
| Top-up | [Tambah dana](https://testnet.bscscan.com/tx/0xe9978ffd1f34058aec824eaf703072e7f83d8de13910e4cb6822ec1aa30dbcfb) · [Cabut izin](https://testnet.bscscan.com/tx/0x2361055136086e3b1276463642fed5efea48a292b3c2b430db43bde4d0e0679a) · [Finalisasi](https://testnet.bscscan.com/tx/0x38c2b0dae8c642ff957f3f6386be7063b9ec33385405ae8a19b463a2d1154983) | Saldo tersedia naik menjadi 5. Operator tidak lagi aktif. |
| Penggantian triager | [Gas akun uji](https://testnet.bscscan.com/tx/0xa3fa56e10d3442391564ed4a2eeb3e9a306fb900d58eda2a83809000ac5363fa) · [Nominasi](https://testnet.bscscan.com/tx/0x16ef40c4f9ae078ffe71200c4dc4af0b24a5035514f1eb01fe7ca893f7587659) · [Penerimaan](https://testnet.bscscan.com/tx/0x7fbefd78c06a4648cd1970043c2cb23566039d39615ee14d83ce6d3d8bf5b3d9) | Penugasan kedua aktif. Sponsor harus menyetujui fingerprint baru. |
| Reward | [Otorisasi](https://testnet.bscscan.com/tx/0x3d07b05df4271b44ce6b2e5bdf8e5ecb933dc8204fe7c2624f77736fedc206d3) · [Reservasi](https://testnet.bscscan.com/tx/0x45b7edf1fb46dd101bf9c93e8f83b9d879abc3aad572351e1868b8dfcfe6421b) · [Finalisasi](https://testnet.bscscan.com/tx/0x0c4c6ca1781ed41b092c7a0bd1ba5f4ab3ad7f5bf9c046e500bc6fa2d47425b9) | Reward 1 dicadangkan. Saldo tersedia turun ke 4. |
| Klaim | [Klaim](https://testnet.bscscan.com/tx/0x64318eea7a721982ac41dbd7e8e5738774d05ed54b6df6ffafdf62badc3e62c1) · [Finalisasi](https://testnet.bscscan.com/tx/0x9dfea40f706553dead27edc31ea50ad671660cf18c316f6cbc85f3f7c5ecc84c) | `Paid`. Transfer aktual dan kenaikan saldo wallet penerima sama-sama 1. |
| Reputasi | [Pilihan penerima](https://testnet.bscscan.com/tx/0x1bb0676ab797b10bfcdb0959dba8c2a1ec0e66a76d1ec7c5250ac2e61aaf3dd6) | Total privat untuk program ini terbaca 1 oleh pemilik. Keikutsertaan terlihat di chain. |
| Penutupan | [Tutup intake](https://testnet.bscscan.com/tx/0xb2ec81c7c74e74fa2c1e9d3557c7da58894ae70e45a87d76ecb00a85a47fc21e) · [Refund](https://testnet.bscscan.com/tx/0x1db4647ea7f3e5978d580bd5367aa75feb39f5055a2d84813ec3ec80cb9b2871) · [Finalisasi](https://testnet.bscscan.com/tx/0x6d340d3b9baa64709025b552a2913a6dbee8e82e8a20cdda12c0f8dd49226bd1) | Setelah jendela penyelesaian, saldo sponsor naik 4. Saldo tersedia 0, operasi pending 0, fase `Settled`. |

Biaya gas total **0,0010219077 tBNB**. Transfer dana gas ke akun triager pengganti sebesar **0,00012 tBNB** dicatat terpisah. Sandbox dan Lab tetap `Open`.

### Yang diperiksa di aplikasi lokal

1. Researcher mengirim laporan sintetis beserta satu lampiran terenkripsi 100.047 byte. Sponsor tidak bisa mengambil laporan teknis. Triager awal dapat membukanya.
2. Setelah rotasi, API menolak akses triager lama. Inbox baru kosong sampai sponsor menyetujui fingerprint dan penulis menyetujui pembagian ulang. Salinan hasil dekripsi dari akun baru identik dengan file awal.
3. Triager mengirim feedback kepada penulis dan rekomendasi kepada sponsor. Setiap penerima hanya melihat pesan untuk perannya. Setelah pembayaran, sponsor menandai perbaikan simulasi dan penulis menutup laporan.
4. Sponsor dan penulis menyetujui draf ringkas. Perubahan teks membatalkan kedua persetujuan. Setelah dua tanda tangan baru dan tindakan terbit, endpoint publik lokal hanya mengembalikan teks yang disetujui beserta waktu publikasi.
5. Verifikasi merge GitHub diuji terpisah menggunakan PR publik yang telah digabung. Laporan sintetis Relay tidak dikaitkan dengan perubahan kode pihak lain.

Status privat di atas tidak dapat dibangun ulang dari log blockchain. `npm run test:web:disclosure` menguji ulang alur persetujuan di tiga browser dengan data sintetis. `npm run test:web:bootstrap` membangun ulang katalog dan riwayat di database sementara dua kali. Hasil yang diharapkan adalah 8 event Sandbox, 4 Lab dan 10 Relay dengan 4 bukti pembayaran. Jumlah event aplikasi berbeda dari jumlah transaksi karena halaman riwayat hanya mencantumkan keputusan dan hasil akhir operasi escrow.

## CipherBounty Lab melalui Create program

Pada 19 Desember 2026, tiga sesi browser menggunakan akun demo yang sama dengan Sandbox. Sponsor membuat [CipherBounty Lab](http://127.0.0.1:3097/programs/0x9282869FBF95097F7821F6A2a4a1358B02C75580) dengan [escrow tersendiri](https://testnet.bscscan.com/address/0x9282869FBF95097F7821F6A2a4a1358B02C75580). Kontrak menyimpan hash kebijakan, batas 5 cUSDCMock per laporan dan masa penyelesaian dua hari setelah intake ditutup. Sponsor menyetujui fingerprint kunci triager khusus Lab. Laporan sintetis hanya dibuka dengan kunci milik researcher dan triager. Akses sponsor ke inbox menghasilkan HTTP 403.

| Tahap | Bukti BscScan | Hasil pengujian |
| --- | --- | --- |
| Create program | [Deploy di blok 149415275](https://testnet.bscscan.com/tx/0x06ce312ddc25f1cacce2dc23e9b629ee11503943fe6f2f987a8a200f494a73b6) | Aplikasi memeriksa transaksi deployment dan mencatat program dalam status `Draft`. |
| Pendanaan | [Wrap](https://testnet.bscscan.com/tx/0x2a3eaf45392da24885c6cde548cb6bde3a349240b0ff9d23665d09bfd05db2b5) · [Deposit](https://testnet.bscscan.com/tx/0xa7802da0ff8e5c0c4818fd73aaf364d3582aaaa4bbf505febe5f365a516c531e) · [Cabut izin](https://testnet.bscscan.com/tx/0x09415b602ddf56b059478b11e6649b974cea1e055e1026b3b5aa089fc4c1b3fb) · [Finalisasi](https://testnet.bscscan.com/tx/0xacd9a7dc8a5664b6b49764e0269d19bb370f8b3e05c326f643140be633743f2a) | Setelah persiapan token lewat skrip, sponsor mendanai program lewat browser. Saldo awal 5 cUSDCMock dan status `Open`. |
| Reward | [Otorisasi](https://testnet.bscscan.com/tx/0x41c904d215ff1c43361d1fe93ab8fad69bdaccab0c6ede437638fb5931e8ff35) · [Reservasi](https://testnet.bscscan.com/tx/0xe65863230773609315862b4d81ee7a2dd96d0815dfcf79be12db46af223972e6) · [Finalisasi](https://testnet.bscscan.com/tx/0x0432f6c56e8c3acb32bff5d289f3ac08cdeece40dbcd2b00ce9439b72ec40ced) | Triager mengesahkan wallet penulis. Sponsor mencadangkan 1 cUSDCMock. |
| Payout | [Claim](https://testnet.bscscan.com/tx/0xa314e937148060e6204519b4e4667bd439511d999b898bf727fe38015dfd70b7) · [Finalisasi di blok 149419092](https://testnet.bscscan.com/tx/0xf09dd9a2abb69a28aa19f3ab8b5b600f4e13fd51114b137f39f56ab48fcd237a) | Status `Paid`. Researcher memeriksa hasil transfer 1 cUSDCMock, sponsor memeriksa sisa 4. |

Biaya total [13 transaksi Lab](../packages/chain/deployments/bsc-lab.json) adalah **0,000696474 tBNB**. Jalankan `npm run testnet:verify:lab` untuk memeriksa deployment, urutan, pengirim, tujuan, event Zama dan escrow, biaya, status akhir serta penerima tanpa wallet. Nominal sintetis di tabel berasal dari verifikasi privat Zama saat demo. Pemeriksaan publik tidak mendekripsi nominal. Semua transaksi diarahkan ke kontrak baru atau token uji. Fase, referensi saldo tersedia dan operasi tertunda Sandbox tetap sama.

## Pembayaran kedua Sandbox melalui browser

Pada 19 Desember 2026, tiga sesi Chrome terpisah memakai wallet demo di chain 97. Researcher mengirim laporan sintetis bertanda tangan yang terenkripsi untuk dua penerima. Triager membukanya, memulai review, menerima laporan, dan mengotorisasi penerima. Sponsor hanya memperoleh metadata pembayaran. Percobaan sponsor membaca inbox triager menghasilkan HTTP 403.

| Tahap | Bukti BscScan | Hasil pengecekan |
| --- | --- | --- |
| Otorisasi | [Authorize](https://testnet.bscscan.com/tx/0xb14f69c89d9762845342404adc0775291360d7a8e60040c206a0c204a96e303d) | Reward kedua menjadi `Eligible`. |
| Anggaran kurang | [Reserve](https://testnet.bscscan.com/tx/0x19639e2e02835115c5d845d82537f12d6741e89bf7e06a6ac8f3425e50794cee) · [Finalisasi](https://testnet.bscscan.com/tx/0xa663bda9799b4b2abc9254ca5b8c6ae0117843c3ab6c989c20731511714a8d22) | Transaksi finalisasi berhasil. Setelah memverifikasi hasil Zama, escrow menolak reservasi 70 dan menetapkan `NeedsRevision`. Saldo tersedia tetap 60. |
| Revisi | [Reserve](https://testnet.bscscan.com/tx/0xd5440500c834ff315c51094cc2c6408818d5cdfd7c8d8bb44906f945912740bc) · [Finalisasi](https://testnet.bscscan.com/tx/0x74afd258da54026404822d390faa92f22cc161669c5025666ac59cc802d008ed) | Reward yang sama menjadi `Reserved`. Penerima membuka nominal 1. |
| Pembayaran | [Claim](https://testnet.bscscan.com/tx/0x5f527f153c4a69af7b4449c9e95c0b40748e1019ac103db0a67b5b8de8cdfc28) · [Finalisasi](https://testnet.bscscan.com/tx/0xb6ace56f92dbf0a724e493d2643a5951ac4d1f3d54736bb85cd2483f5188cb8a) | `Paid` di blok 149405302. Transfer aktual 1, saldo penerima 41, dan saldo tersedia 59 cUSDCMock. |

[Manifest web](../packages/chain/deployments/bsc-web.json) mencatat tujuh transaksi dengan gas total **0,000340755 tBNB**. Jalankan `npm run testnet:verify:web` untuk membaca receipt dari RPC BNB Chain, memeriksa pengirim, kontrak, pasangan event, hasil dan status publik. Pengujian memakai saldo dari deposit pertama. Tidak ada deposit, persetujuan token atau penutupan baru. Nominal demo sengaja diungkap setelah verifikasi privat melalui Zama. Event escrow memuat referensi dan hasil tanpa nominal reward. Aktivitas mint dan wrap token dasar dapat memperlihatkan dana awal.

## Deposit dan pembayaran pertama Sandbox melalui skrip

Pada 19 Desember 2026, [ProgramEscrow](https://testnet.bscscan.com/address/0xA2cefB955364b91a5dd725B53aD9d98bc0D02ceD) menjalankan satu payout dengan tiga wallet terpisah. [Manifest publik](../packages/chain/deployments/bsc-testnet.json) memuat alamat, ID reward acak, hash bytecode dan 15 hash transaksi. Total biaya gas dari seluruh receipt adalah 0,0007057134 tBNB.

| Langkah | Bukti BscScan | Hasil |
| --- | --- | --- |
| Deploy | [Blok 149399569](https://testnet.bscscan.com/tx/0x0aad34f086a538be4fa4034004cd36cdb6953da37175a2bffd68ba4db42e8717) | Owner, triager, cUSDCMock, batas 100 dan masa penyelesaian dua hari sesuai konfigurasi. |
| Deposit | [Fund](https://testnet.bscscan.com/tx/0x0816ee25edc66133499ea73c7740bcab3189323743b9245772e60835bc14b882) · [Finalisasi](https://testnet.bscscan.com/tx/0x6f54c745a3c769bf77c63e776f2e60cf99998f48033bae50a6b3fee1ac1ffb79) | Program terbuka. Sponsor memeriksa 100 cUSDCMock tersedia. Izin operator dicabut. |
| Otorisasi dan reservasi | [Otorisasi](https://testnet.bscscan.com/tx/0x8ae1db6ee166543c4d741fda7ed1c350047a2858bba5b34cbc36b5eb2a4e2b71) · [Reservasi](https://testnet.bscscan.com/tx/0xb47d3ea0e33e52effddd05b483cc01f1a1e934cb98570e2b83caf3574b90dfd0) · [Finalisasi](https://testnet.bscscan.com/tx/0x224980f61a516711a2629d901991c4df5e75bf0ede05a65ecb77f5b8988cc6b0) | Triager memproses persetujuan EIP-712. Penerima membuka nominal reward 40 cUSDCMock. |
| Klaim | [Claim](https://testnet.bscscan.com/tx/0x2ca3b4a50ff5d565d18891034f66d27b8bb3073e570751520981c505fbc084bd) · [Finalisasi di blok 149399928](https://testnet.bscscan.com/tx/0xb89a07ee2b1dea5f49e5dc7cf1821dfd4b15bda56faa12fb0052bacf4ff547b6) | Status `Paid`. Saldo token penerima naik dari 0 ke 40. Sponsor memeriksa sisa anggaran 60. Program tetap terbuka. |

Nominal di atas adalah nilai sintetis yang sengaja dicantumkan untuk demo. [Skrip alur](../scripts/demo-flow.ts) memeriksa nominal lewat dekripsi privat Zama untuk saldo escrow, reward, jumlah transfer aktual dan saldo token penerima. Izin untuk kontrak token terpisah dari izin untuk escrow. BscScan dan pemeriksaan publik hanya mengonfirmasi transaksi, identitas akun, event dan status. Verifikasi build dilakukan dengan membandingkan data pembuatan kontrak dengan transaksi deploy serta hash bytecode aktif dengan manifest.
