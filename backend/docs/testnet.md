# BSC Testnet evidence

All these contracts run on chain 97. You can check every transaction in the tables on BscScan. The commands below read an RPC without a wallet. Public verification checks the receipts and the results that the contract makes public. The synthetic amounts in the escrow tests were recorded from private decryption by the demo wallets during testing. The mint, approve and wrap transactions on the underlying token show their amounts.

```sh
npm run testnet:verify
npm run testnet:verify:web
npm run testnet:verify:lab
npm run testnet:verify:release
npm run testnet:verify:v3
```

## CipherBounty Severity V3

On 27 December 2026 the [V3 script](../scripts/testnet-v3.mjs) ran one program from deployment to one paid reward with three new test wallets. The [manifest](../packages/chain/deployments/bsc-v3.json) holds 13 transactions. The [verifier](../scripts/verify-v3.mjs) matches the bytecode, policy, senders, targets, operation order, KMS results, fees and final status without a wallet.

| Stage | BscScan evidence | Result |
| --- | --- | --- |
| Deploy | [Block 150897220](https://testnet.bscscan.com/tx/0xee77cb1cd5da99aad83a193bfcc22bd569c160b45a4afd7421d3eecbc2b76c48) | [V3 escrow](https://testnet.bscscan.com/address/0xa840917B42093bD7b523f42420f3d29A1Ba5Cb7E) with a limit of 5 cUSDCMock and public minimums of 0.25, 0.5, 1 and 3. |
| Preparation | [Mint](https://testnet.bscscan.com/tx/0x18239a1b616379f0b59ae3b5310f28617e90c1df27f34aa880c7c06b6e257932) · [Approve](https://testnet.bscscan.com/tx/0xce24dd9361bbdf6dd4b027ac5312bf2786929afb66386188e7334715941a9c8e) · [Wrap](https://testnet.bscscan.com/tx/0x6068b15d70df23d0d1a25b96eeefec6ff460402788357bdacc0db8b8f6947009) | 10 USDCMock became 10 cUSDCMock. |
| Opening | [Operator permission](https://testnet.bscscan.com/tx/0x7336f882ca2c3b9e3470430a8e9622fc6a4adb8d35a16798c994f423582fba6d) · [Open](https://testnet.bscscan.com/tx/0x9020b59a520118bbe936f8ea32853eb81f1179122e5447397aa78cf8f13747d9) · [Revoke permission](https://testnet.bscscan.com/tx/0xeef370326b7b14004969de3b1ec2ee0650e8e92a8ca3a8f6be07a7bac65b0013) · [Finalize](https://testnet.bscscan.com/tx/0x7772751aebe07a35b96052ff26f35031996213b05858cddc1cce269438e63cbf) | Four encrypted rewards and the deposit passed the contract's checks. The program opened. |
| Authorization | [Triager gas](https://testnet.bscscan.com/tx/0x34021a86a71fd199906733040e6230b85ffc81154f5c4b057791e7917b1be47a) · [Encrypted severity](https://testnet.bscscan.com/tx/0x632f17765e38824e24f19ef9520141fe0cbfff09d1d6679ffa866e1ffe21659b) · [Finalize](https://testnet.bscscan.com/tx/0x3a2398deb4df02db01751052f85559bd7f2dab3055e222a6fadfa454b56a3534) | The contract selected and locked the High reward of 2. The customer entered no amount. |
| Claim | [Claim sent by the customer](https://testnet.bscscan.com/tx/0xc9dbb6407f7d3480178144ad399c77eeede8702ebead1a0bb48b3f96ea4224af) · [Finalize](https://testnet.bscscan.com/tx/0x82ff5f0ec0f1afc33b43d6bbc37dd98390ad6a826d9316b17b4824b1fb8d51ad) | `Paid`. The actual transfer and the increase in the recipient's balance were both 2. Available balance: 8. |

It took 31 seconds and four transactions to get from authorization to `Paid`. This figure comes from a script, so it isn't comparable with the Relay flow in the browser. At the end of the test, the recipient's wallet held 0 tBNB and had never sent a transaction. Gas cost **0.0009007762 tBNB** in total, not including the 0.0003 tBNB sent to the triager. The amounts and severity above are synthetic values written in the script. Events and calldata contain only their encrypted form.

The program is still `Open`. Triager rotation and the browser flow are tested in [Browser V3](#cipherbounty-browser-v3).

## CipherBounty Shortfall V3

A second program on the same day tested a shortfall through to the refund, with the same wallets. The [manifest](../packages/chain/deployments/bsc-v3-shortfall.json) holds 26 transactions, and `npm run testnet:verify:v3` checks all the V3 programs.

| Stage | BscScan evidence | Result |
| --- | --- | --- |
| Opening | [Deploy](https://testnet.bscscan.com/tx/0x00dfcd8dc9859f56f259f68d7e3076241b3fb8ac70f50fb26f83a47567205aaf) · [Wrap](https://testnet.bscscan.com/tx/0x73d90ee33c5f1e5839bfdfa175d86f14371a5b4c1cb7aceb5fc0970d98646dc3) · [Open](https://testnet.bscscan.com/tx/0x5736a6b06a5ef772085acd399006ee30df00ad26116c62dda244bdfcc6290a8e) · [Finalize](https://testnet.bscscan.com/tx/0xec6ee586163ecaafbe4639b7a89a607cd0d425dfe58c351e00f495985c10c6a2) | [V3 escrow](https://testnet.bscscan.com/address/0x42501b9FFD94887EF58659C356bB1f3edBA8Fc10) opened with a deposit of 5, enough for one Critical reward. |
| Two rewards at once | [High](https://testnet.bscscan.com/tx/0xc808ee71de27ddab8c855250dce06d2bcae09ea2cb5ec6db0047edfa5aa8f051) · [Critical](https://testnet.bscscan.com/tx/0x84120611de96bb971f2387f5e5afa9d036eb58bf6ced29541909bcd33b9ecfbc) | Both were submitted before either was finalized. High locked 2, which left 3. |
| Shortfall | [Finalize Critical](https://testnet.bscscan.com/tx/0xe705966c1356028bb1eafbba790a447e79e53c2602035bf363d592fbc7839d8c) · [Finalize High](https://testnet.bscscan.com/tx/0xcd9c8cacda6fbc8ba1e807d133bc71b7ad997198251f1632775216d79055df45) | The second request was finalized first and got the status `NeedsFunds`. The contract didn't cut the reward from 5 to 3. High became `Reserved`. |
| Add funds | [Top-up](https://testnet.bscscan.com/tx/0x627377ced70cca9f95c50190ec6ef91f9c9c8c5cf252c6e733ddc5776b33adee) · [Finalize](https://testnet.bscscan.com/tx/0x9b5d3e06f84f35cfe18dbb667717a6ef0546684fd5e14ef38a0fa4653aae6124) · [Retry](https://testnet.bscscan.com/tx/0x1e1f7e756674704ce5c8b79e8c426577423408061060e65e3236949d700d29bc) · [Finalize](https://testnet.bscscan.com/tx/0x98f496127dc2cf8f97d7dcab0a32b3f4e58d09a8f7bf64255297ff855374e6a3) | A deposit of 4 raised the balance to 7. The full Critical reward of 5 was locked. |
| Claim | [Claim High](https://testnet.bscscan.com/tx/0x6ff13e8544c828fbc1a30a7e907546818ac8fa727dca7c4632dfd22af97fd748) · [Claim Critical](https://testnet.bscscan.com/tx/0x3aad6d0d95937f9ab3dcfa722bea05190e3a6a90687c59de5caa2913948fe1e4) · [Finalize Critical](https://testnet.bscscan.com/tx/0x5bfe8c3433dbbe833ab7d911b85711f59f10ee2345020b82e944c95a89e3a16a) · [Finalize High](https://testnet.bscscan.com/tx/0xf82c7b12aa0c740fbd0fcb79d682104e474d73b9eed9583a641a470787dc9802) | Both are `Paid` and were finalized in reverse order. The recipient's balance rose by 7. |
| Closing | [Close intake](https://testnet.bscscan.com/tx/0x79b4a0e353b998bac0df5466903d09e1233d7c4875c40d10580d60e820dd56b0) · [Refund](https://testnet.bscscan.com/tx/0xa3fd3ec21ad5a5f8f27616f198454ec7c45b6fcc3906b562d895d8054ebd65c9) · [Finalize](https://testnet.bscscan.com/tx/0x2ce2baf4162c3969e613f4b28f5543be8476962470275d558ddbeb6085bb45e3) | After the five-minute window, the customer's balance rose by 2. The available balance is 0 and the phase is `Settled`. |

A `Failed` result on a reservation is public. Outsiders learn that the balance didn't cover that reward, but the contract doesn't publish its amount, the balance or the severity. The mint, approve and wrap show a total of 9 USDCMock. The script deposited all of it, so this program's balance can be guessed from that wrap. The same applies to the other two V3 programs, which deposited 10 out of 10. Gas cost **0.0014764386 tBNB** in total, not including 0.0003 tBNB for the triager. The amounts in the table are synthetic values from the script, and the authorized wallets confirmed them by decryption.

## CipherBounty Browser V3

A third program on the same day ran through the web app, not through direct contract calls. The [browser script](../scripts/testnet-v3-browser.mjs) opens Chrome with one profile per wallet, then clicks the same buttons as a user. Encryption, decryption and block confirmations use the real Zama services and BSC Testnet. The test wallet keys stay in the script's process, and the page receives only an EIP-1193 interface. No person used a wallet extension in this test.

The [manifest](../packages/chain/deployments/bsc-v3-browser.json) holds 22 transactions from four wallets.

| Stage | BscScan evidence | Result |
| --- | --- | --- |
| Opening | [Deploy](https://testnet.bscscan.com/tx/0xa7a8a2de5ca6762e45773bdbe2525e2272eb2af6f2cc60873d166a0a40543678) · [Wrap](https://testnet.bscscan.com/tx/0x0a9ad81ba45b9d867fa6b947cfd9236ad7e68d894d4a1d648f4ca4f751bd176f) · [Open](https://testnet.bscscan.com/tx/0x34d5b0e569bedc69aa2f539e50b8e8369c08e06dd0417962dd8c72c070ee809e) · [Finalize](https://testnet.bscscan.com/tx/0x0fe6862bb7a3162e4973a3ce4e114bb122519c136b2802ac73d0a575b9fd988d) | [V3 escrow](https://testnet.bscscan.com/address/0xc62C1e5Fd314F804B7F11f3efFf32cd1c2c9f9CF) opened with a deposit of 10. The app encrypted the four rewards and the deposit in the browser. |
| First report | [Encrypted severity](https://testnet.bscscan.com/tx/0x24393f5515e02b6a9464498a24a2a141d6049786787b8ac0fe75062877ade68a) · [Finalize](https://testnet.bscscan.com/tx/0x49f46cc599b58f7303f94b7af053ae13ca8b542661ec123ad9cecfc9630aec42) · [Claim](https://testnet.bscscan.com/tx/0xc8b17f7a3053ecad4e7ee8c9355ab9c8d957b0a79dd0be3fc2da22085e45c0c1) · [Finalize](https://testnet.bscscan.com/tx/0x7b0f7c120c9d6c08eb325125313deb3205498af44076caccd82170013382a81d) | The first triager chose High. The reward of 2 was locked and paid. The researcher sent their own claim. |
| Triager change | [Nominate](https://testnet.bscscan.com/tx/0x7e5ec0b606c8ecb5bbb6a6abb6a6601adedab9b6ce03ee964ac5326157a3a073) · [Accept role](https://testnet.bscscan.com/tx/0xc0cd99fea629e4cc60143af978eff192c63350fa9e8f43c3bcaecbdadf03be24) | Assignment version 2 is active. The customer approved the new triager's report key in the app. |
| Second report | [Encrypted severity](https://testnet.bscscan.com/tx/0xe6f9fd6e8022c8fb953df53ecbc2990e5da201514d16686cfed10d701790e637) · [Finalize](https://testnet.bscscan.com/tx/0x616335c082bb7220d0ac5792e98d79bbbd98a9bd76c7be54d04cbf41a319dbbe) · [Claim](https://testnet.bscscan.com/tx/0x0048414d6a409786b9dccf47c4ef4b53194f57d5bd511596c24275ce8de9b9fe) · [Finalize](https://testnet.bscscan.com/tx/0xbac7f7fab4318299f62df345642040cdb2398d80c07e6947f2313d28e26b97e7) | The second triager chose Medium. The reward of 1 was locked and paid. |
| Proof of funds | [Request](https://testnet.bscscan.com/tx/0xe19d387b13f28cd94dd8e9d8b5b9f333f827ce08d05f5ed547a173ccb4106df4) · [Finalize](https://testnet.bscscan.com/tx/0x590272738f87299169aad868be343182d930295d0b36ccb06c0e9fe3bd372ca9) | The balance of 7 still covers one Critical reward of 5. |

The time from sending the severity to `Paid` was 48 seconds for the first report and 44 seconds for the second. The script also checks every POST to the server and fails if one has a reward, severity or amount field. Gas cost **0.0012087469 tBNB** in total, not including two transfers of 0.0003 tBNB for the researcher and the new triager. The amounts and severities in the table are synthetic values.

The program is still `Open`, with a one-day settlement window. Its reports and public keys exist only in the database where the test ran. On a new database, `npm run web:seed:v3` lists the program, but the triager has to register a key again and the customer has to approve it before the program accepts reports.

## CipherBounty Relay V2

The [Relay manifest](../packages/chain/deployments/bsc-release.json) holds 22 transactions, addresses, the policy hash, the creation data hash, the runtime hash, the ABI version and the [contract commit](https://github.com/zakyirsyaad/cypherbounty/commit/a944dd33c724069373f573f799f8280de8199d43). The [verifier](../scripts/verify-release.mjs) matches the built bytecode and constructor parameters, and checks senders, targets, operation order, confirmations, KMS results, the operator revocation, final status and fees. Run `npm test` to compare the compiled output with the bytecode in the TypeScript package.

| Stage | BscScan evidence | Result |
| --- | --- | --- |
| Create program | [Block 149428052](https://testnet.bscscan.com/tx/0x28d7c742b1fa2c0d1c3f961dd0595d8c496e5fa2809e2d420ecc3d3f290abcec) | [Relay escrow](https://testnet.bscscan.com/address/0x95eac5E045B0131B9e2ae81D82e2EE1A04dA22AB) with a limit of 3 cUSDCMock per reward and a 300-second demo window. |
| Preparation | [Mint](https://testnet.bscscan.com/tx/0x5b109e62ea3b9ae1b9845294036130d9ea8d5ad557965050f3ae20cae4197822) · [Approve](https://testnet.bscscan.com/tx/0x555258b3ee3ef6359c0e72dd181c97d936f77fb163b35d4182418183b4d9d8c5) · [Wrap](https://testnet.bscscan.com/tx/0x65309944668454fb5229fb9132b7d848a934a991a729a3f218e028d2ee6c2983) | 5 USDCMock became 5 cUSDCMock, with zero allowance left. |
| Funding | [Operator permission](https://testnet.bscscan.com/tx/0xfb61ab19f6f73ef219e76baf73aeb6a70c3f6c50e0ed4bdc6ed7056b216b7f90) · [Deposit](https://testnet.bscscan.com/tx/0x75fe5467145ad27d086ff1f946b24ff4c902632e357964b992569c8e128d01b6) · [Finalize](https://testnet.bscscan.com/tx/0x520074d5b51f155a02def67a268f157c1c7d4603ac86296ee3087d49c6dc3258) | Available balance: 3. Intake opened. |
| Top-up | [Add funds](https://testnet.bscscan.com/tx/0xe9978ffd1f34058aec824eaf703072e7f83d8de13910e4cb6822ec1aa30dbcfb) · [Revoke permission](https://testnet.bscscan.com/tx/0x2361055136086e3b1276463642fed5efea48a292b3c2b430db43bde4d0e0679a) · [Finalize](https://testnet.bscscan.com/tx/0x38c2b0dae8c642ff957f3f6386be7063b9ec33385405ae8a19b463a2d1154983) | The available balance rose to 5. The operator is no longer active. |
| Triager replacement | [Test account gas](https://testnet.bscscan.com/tx/0xa3fa56e10d3442391564ed4a2eeb3e9a306fb900d58eda2a83809000ac5363fa) · [Nominate](https://testnet.bscscan.com/tx/0x16ef40c4f9ae078ffe71200c4dc4af0b24a5035514f1eb01fe7ca893f7587659) · [Accept](https://testnet.bscscan.com/tx/0x7fbefd78c06a4648cd1970043c2cb23566039d39615ee14d83ce6d3d8bf5b3d9) | The second assignment is active. The customer has to approve the new fingerprint. |
| Reward | [Authorize](https://testnet.bscscan.com/tx/0x3d07b05df4271b44ce6b2e5bdf8e5ecb933dc8204fe7c2624f77736fedc206d3) · [Reserve](https://testnet.bscscan.com/tx/0x45b7edf1fb46dd101bf9c93e8f83b9d879abc3aad572351e1868b8dfcfe6421b) · [Finalize](https://testnet.bscscan.com/tx/0x0c4c6ca1781ed41b092c7a0bd1ba5f4ab3ad7f5bf9c046e500bc6fa2d47425b9) | A reward of 1 was reserved. The available balance fell to 4. |
| Claim | [Claim](https://testnet.bscscan.com/tx/0x64318eea7a721982ac41dbd7e8e5738774d05ed54b6df6ffafdf62badc3e62c1) · [Finalize](https://testnet.bscscan.com/tx/0x9dfea40f706553dead27edc31ea50ad671660cf18c316f6cbc85f3f7c5ecc84c) | `Paid`. The actual transfer and the increase in the recipient's wallet balance were both 1. |
| Reputation | [Recipient opt-in](https://testnet.bscscan.com/tx/0x1bb0676ab797b10bfcdb0959dba8c2a1ec0e66a76d1ec7c5250ac2e61aaf3dd6) | The recipient read a private total of 1 for this program. Participation is visible on chain. |
| Closing | [Close intake](https://testnet.bscscan.com/tx/0xb2ec81c7c74e74fa2c1e9d3557c7da58894ae70e45a87d76ecb00a85a47fc21e) · [Refund](https://testnet.bscscan.com/tx/0x1db4647ea7f3e5978d580bd5367aa75feb39f5055a2d84813ec3ec80cb9b2871) · [Finalize](https://testnet.bscscan.com/tx/0x6d340d3b9baa64709025b552a2913a6dbee8e82e8a20cdda12c0f8dd49226bd1) | After the settlement window, the customer's balance rose by 4. Available balance 0, pending operation 0, phase `Settled`. |

Gas cost **0.0010219077 tBNB** in total. The gas transfer of **0.00012 tBNB** to the replacement triager's account is recorded separately. Sandbox and Lab are still `Open`.

### What was checked in the local app

1. The researcher sent a synthetic report with one encrypted attachment of 100,047 bytes. The customer couldn't fetch the technical report. The original triager could open it.
2. After the rotation, the API refused access to the old triager. The new inbox stayed empty until the customer approved the fingerprint and the author agreed to re-share. The copy decrypted by the new account was identical to the original file.
3. The triager sent feedback to the author and a recommendation to the customer. Each recipient saw only the messages for their role. After payment, the customer marked the simulated fix as done and the author closed the report.
4. The customer and the author approved a short draft. Changing the text cancelled both approvals. After two new signatures and the publish action, the local public endpoint returned only the approved text and its publication time.
5. GitHub merge verification was tested separately with a public PR that had been merged. The synthetic Relay report isn't linked to anyone else's code change.

The private state above can't be rebuilt from blockchain logs. `npm run test:web:disclosure` retests the approval flow in three browsers with synthetic data. `npm run test:web:bootstrap` rebuilds the catalog and history twice in a temporary database. The expected result is 8 Sandbox events, 4 for Lab and 10 for Relay, with 4 proofs of payment. The number of app events differs from the number of transactions because the history page lists only decisions and the final results of escrow operations.

## CipherBounty Lab through Create program

On 19 December 2026, three browser sessions used the same demo accounts as Sandbox. The customer created [CipherBounty Lab](http://127.0.0.1:3097/programs/0x9282869FBF95097F7821F6A2a4a1358B02C75580) with its [own escrow](https://testnet.bscscan.com/address/0x9282869FBF95097F7821F6A2a4a1358B02C75580). The contract stores the policy hash, a limit of 5 cUSDCMock per report and a settlement window of two days after intake closes. The customer approved the fingerprint of a triager key used only for Lab. Only the researcher's and triager's keys opened the synthetic report. The customer's attempt to access the inbox returned HTTP 403.

| Stage | BscScan evidence | Test result |
| --- | --- | --- |
| Create program | [Deployment in block 149415275](https://testnet.bscscan.com/tx/0x06ce312ddc25f1cacce2dc23e9b629ee11503943fe6f2f987a8a200f494a73b6) | The app checked the deployment transaction and recorded the program with status `Draft`. |
| Funding | [Wrap](https://testnet.bscscan.com/tx/0x2a3eaf45392da24885c6cde548cb6bde3a349240b0ff9d23665d09bfd05db2b5) · [Deposit](https://testnet.bscscan.com/tx/0xa7802da0ff8e5c0c4818fd73aaf364d3582aaaa4bbf505febe5f365a516c531e) · [Revoke permission](https://testnet.bscscan.com/tx/0x09415b602ddf56b059478b11e6649b974cea1e055e1026b3b5aa089fc4c1b3fb) · [Finalize](https://testnet.bscscan.com/tx/0xacd9a7dc8a5664b6b49764e0269d19bb370f8b3e05c326f643140be633743f2a) | After a script prepared the tokens, the customer funded the program through the browser. The initial balance was 5 cUSDCMock and the status `Open`. |
| Reward | [Authorize](https://testnet.bscscan.com/tx/0x41c904d215ff1c43361d1fe93ab8fad69bdaccab0c6ede437638fb5931e8ff35) · [Reserve](https://testnet.bscscan.com/tx/0xe65863230773609315862b4d81ee7a2dd96d0815dfcf79be12db46af223972e6) · [Finalize](https://testnet.bscscan.com/tx/0x0432f6c56e8c3acb32bff5d289f3ac08cdeece40dbcd2b00ce9439b72ec40ced) | The triager authorized the author's wallet. The customer reserved 1 cUSDCMock. |
| Payout | [Claim](https://testnet.bscscan.com/tx/0xa314e937148060e6204519b4e4667bd439511d999b898bf727fe38015dfd70b7) · [Finalized in block 149419092](https://testnet.bscscan.com/tx/0xf09dd9a2abb69a28aa19f3ab8b5b600f4e13fd51114b137f39f56ab48fcd237a) | Status `Paid`. The researcher checked the transfer of 1 cUSDCMock and the customer checked the remaining 4. |

The [13 Lab transactions](../packages/chain/deployments/bsc-lab.json) cost **0.000696474 tBNB** in total. Run `npm run testnet:verify:lab` to check the deployment, order, senders, targets, Zama and escrow events, fees, final status and recipient without a wallet. The synthetic amounts in the table come from private Zama verification during the demo. The public check doesn't decrypt amounts. Every transaction went to the new contract or a test token. Sandbox's phase, available balance reference and pending operation stayed the same.

## Second Sandbox payment through the browser

On 19 December 2026, three separate Chrome sessions used demo wallets on chain 97. The researcher sent a signed synthetic report encrypted for two recipients. The triager opened it, started the review, accepted the report and authorized the recipient. The customer received only payment metadata. The customer's attempt to read the triager's inbox returned HTTP 403.

| Stage | BscScan evidence | Check result |
| --- | --- | --- |
| Authorization | [Authorize](https://testnet.bscscan.com/tx/0xb14f69c89d9762845342404adc0775291360d7a8e60040c206a0c204a96e303d) | The second reward became `Eligible`. |
| Budget too low | [Reserve](https://testnet.bscscan.com/tx/0x19639e2e02835115c5d845d82537f12d6741e89bf7e06a6ac8f3425e50794cee) · [Finalize](https://testnet.bscscan.com/tx/0xa663bda9799b4b2abc9254ca5b8c6ae0117843c3ab6c989c20731511714a8d22) | The finalization transaction succeeded. After verifying the Zama result, the escrow refused the reservation of 70 and set `NeedsRevision`. The available balance stayed at 60. |
| Revision | [Reserve](https://testnet.bscscan.com/tx/0xd5440500c834ff315c51094cc2c6408818d5cdfd7c8d8bb44906f945912740bc) · [Finalize](https://testnet.bscscan.com/tx/0x74afd258da54026404822d390faa92f22cc161669c5025666ac59cc802d008ed) | The same reward became `Reserved`. The recipient revealed the amount of 1. |
| Payment | [Claim](https://testnet.bscscan.com/tx/0x5f527f153c4a69af7b4449c9e95c0b40748e1019ac103db0a67b5b8de8cdfc28) · [Finalize](https://testnet.bscscan.com/tx/0xb6ace56f92dbf0a724e493d2643a5951ac4d1f3d54736bb85cd2483f5188cb8a) | `Paid` in block 149405302. Actual transfer 1, recipient balance 41 and available balance 59 cUSDCMock. |

The [web manifest](../packages/chain/deployments/bsc-web.json) records seven transactions with a total gas cost of **0.000340755 tBNB**. Run `npm run testnet:verify:web` to read receipts from a BNB Chain RPC and check the sender, contract, event pairs, results and public status. The test used the balance from the first deposit. There was no new deposit, token approval or closing. The demo amounts were disclosed on purpose after private verification through Zama. Escrow events contain references and results without reward amounts. Mint and wrap activity on the underlying token can show the initial funds.

## First Sandbox deposit and payment through a script

On 19 December 2026, [ProgramEscrow](https://testnet.bscscan.com/address/0xA2cefB955364b91a5dd725B53aD9d98bc0D02ceD) ran one payout with three separate wallets. The [public manifest](../packages/chain/deployments/bsc-testnet.json) holds the addresses, a random award ID, bytecode hashes and 15 transaction hashes. The total gas cost across all receipts is 0.0007057134 tBNB.

| Step | BscScan evidence | Result |
| --- | --- | --- |
| Deploy | [Block 149399569](https://testnet.bscscan.com/tx/0x0aad34f086a538be4fa4034004cd36cdb6953da37175a2bffd68ba4db42e8717) | The owner, triager, cUSDCMock, limit of 100 and two-day settlement window match the configuration. |
| Deposit | [Fund](https://testnet.bscscan.com/tx/0x0816ee25edc66133499ea73c7740bcab3189323743b9245772e60835bc14b882) · [Finalize](https://testnet.bscscan.com/tx/0x6f54c745a3c769bf77c63e776f2e60cf99998f48033bae50a6b3fee1ac1ffb79) | The program opened. The customer checked that 100 cUSDCMock was available. The operator permission was revoked. |
| Authorization and reservation | [Authorize](https://testnet.bscscan.com/tx/0x8ae1db6ee166543c4d741fda7ed1c350047a2858bba5b34cbc36b5eb2a4e2b71) · [Reserve](https://testnet.bscscan.com/tx/0xb47d3ea0e33e52effddd05b483cc01f1a1e934cb98570e2b83caf3574b90dfd0) · [Finalize](https://testnet.bscscan.com/tx/0x224980f61a516711a2629d901991c4df5e75bf0ede05a65ecb77f5b8988cc6b0) | The triager processed the EIP-712 consent. The recipient revealed the reward amount of 40 cUSDCMock. |
| Claim | [Claim](https://testnet.bscscan.com/tx/0x2ca3b4a50ff5d565d18891034f66d27b8bb3073e570751520981c505fbc084bd) · [Finalized in block 149399928](https://testnet.bscscan.com/tx/0xb89a07ee2b1dea5f49e5dc7cf1821dfd4b15bda56faa12fb0052bacf4ff547b6) | Status `Paid`. The recipient's token balance rose from 0 to 40. The customer checked the remaining budget of 60. The program stayed open. |

The amounts above are synthetic values disclosed on purpose for the demo. The [flow script](../scripts/demo-flow.ts) checks amounts through private Zama decryption of the escrow balance, the reward, the actual transfer and the recipient's token balance. The permit for the token contract is separate from the permit for the escrow. BscScan and the public check confirm only transactions, account identities, events and status. The build is verified by comparing the contract creation data with the deployment transaction, and the live bytecode hash with the manifest.
