# Hushbug

[Judge guide](frontend/docs/judges.md) · [Testnet evidence](backend/docs/testnet.md) · [Mainnet readiness](backend/docs/readiness.md) · [Bahasa Indonesia](README.id.md)

Locking a reward before the fix protects the researcher. Doing it in public tells attackers how serious the bug is. Hushbug locks an encrypted reward instead, and anyone can check that it was paid.

The project was called CipherBounty until 31 December 2026. The deployed contracts, the testnet programs other than the built-in Sandbox, and the wallet prompt for reward consent still show that name, because it can't be changed after deployment.

The [V3 escrow](backend/contracts/src/ProgramEscrowV3.sol) computes the reward from two encrypted inputs using Zama fully homomorphic encryption (FHE). The customer commits a reward for each severity when the program opens. The triager later sends only an encrypted severity. The contract picks the reward and locks it in full, or marks the award as waiting for funds. Once the triager sets a severity, the customer can't hold the reward back if the balance covers it. A reward that is waiting for funds isn't guaranteed, because nothing forces the customer to add them. The customer may also control the triager wallet, and the contract can't detect that. Neither input is published.

Before the first report, the contract also proves that every reward meets its public minimum and that the balance covers one Critical reward. A separate OpenPGP envelope protects the technical report, which the customer can't open. Once the severity is set, the triager can send the customer an encrypted summary of the bug.

A plain token could lock the maximum for every report and hide the severity that way. Each open report would then tie up the maximum, and the final payout would be public. A zero-knowledge proof would need someone who knows both the reward table and the severity. With FHE the contract combines the two itself, so the triager never sees an amount and the customer doesn't have to come online. The judge guide covers [these alternatives and what FHE costs](frontend/docs/judges.md#why-not-something-simpler).

New programs use V3. On 27 December 2026 [one V3 program](https://testnet.bscscan.com/address/0xa840917B42093bD7b523f42420f3d29A1Ba5Cb7E) ran on BSC Testnet from deployment to [a paid award](https://testnet.bscscan.com/tx/0x82ff5f0ec0f1afc33b43d6bbc37dd98390ad6a826d9316b17b4824b1fb8d51ad). [A second one](https://testnet.bscscan.com/address/0x42501b9FFD94887EF58659C356bB1f3edBA8Fc10) kept a Critical reward waiting until the customer added funds, paid it in full and refunded the rest. [A third](https://testnet.bscscan.com/address/0xc62C1e5Fd314F804B7F11f3efFf32cd1c2c9f9CF) ran through this web app, with a script clicking for each role. It paid two reports under different triagers and stays open. Check all three with `npm run testnet:verify:v3`. The table below also covers V1 and V2, where the customer enters each reward and the contract checks it against the encrypted balance.

**BSC Testnet only, chain 97.** V1, V2 and V3 contracts are deployed with cUSDCMock. The web app and PostgreSQL run locally. Use synthetic reports, disposable test accounts and test tokens only. The contracts have not been independently audited.

## Review without a wallet

| Evidence | What to check |
| --- | --- |
| [Browser V3](https://testnet.bscscan.com/address/0xc62C1e5Fd314F804B7F11f3efFf32cd1c2c9f9CF) | A script ran three roles and a replacement triager through this web app. [Opened](https://testnet.bscscan.com/tx/0x0fe6862bb7a3162e4973a3ce4e114bb122519c136b2802ac73d0a575b9fd988d), [first reward paid](https://testnet.bscscan.com/tx/0x7b0f7c120c9d6c08eb325125313deb3205498af44076caccd82170013382a81d), [triager changed](https://testnet.bscscan.com/tx/0xc0cd99fea629e4cc60143af978eff192c63350fa9e8f43c3bcaecbdadf03be24), [second reward paid](https://testnet.bscscan.com/tx/0xbac7f7fab4318299f62df345642040cdb2398d80c07e6947f2313d28e26b97e7). Still open. In a new database it accepts reports only after `npm run web:seed:v3`, a new triager key and the customer's approval of that key. |
| [Severity V3](https://testnet.bscscan.com/address/0xa840917B42093bD7b523f42420f3d29A1Ba5Cb7E) | [Encrypted rewards and deposit](https://testnet.bscscan.com/tx/0x9020b59a520118bbe936f8ea32853eb81f1179122e5447397aa78cf8f13747d9), [encrypted severity](https://testnet.bscscan.com/tx/0x632f17765e38824e24f19ef9520141fe0cbfff09d1d6679ffa866e1ffe21659b), [reward locked](https://testnet.bscscan.com/tx/0x3a2398deb4df02db01751052f85559bd7f2dab3055e222a6fadfa454b56a3534) and [paid](https://testnet.bscscan.com/tx/0x82ff5f0ec0f1afc33b43d6bbc37dd98390ad6a826d9316b17b4824b1fb8d51ad). The customer never entered an amount for this award. Still open. |
| [Shortfall V3](https://testnet.bscscan.com/address/0x42501b9FFD94887EF58659C356bB1f3edBA8Fc10) | Two awards in progress at once. One [waits for funds](https://testnet.bscscan.com/tx/0xe705966c1356028bb1eafbba790a447e79e53c2602035bf363d592fbc7839d8c), the customer [adds funds](https://testnet.bscscan.com/tx/0x9b5d3e06f84f35cfe18dbb667717a6ef0546684fd5e14ef38a0fa4653aae6124), and the same amount is [locked](https://testnet.bscscan.com/tx/0x98f496127dc2cf8f97d7dcab0a32b3f4e58d09a8f7bf64255297ff855374e6a3) and [paid](https://testnet.bscscan.com/tx/0x5bfe8c3433dbbe833ab7d911b85711f59f10ee2345020b82e944c95a89e3a16a). The rest is [refunded](https://testnet.bscscan.com/tx/0x2ce2baf4162c3969e613f4b28f5543be8476962470275d558ddbeb6085bb45e3). Settled. |
| [Relay V2](https://testnet.bscscan.com/address/0x95eac5E045B0131B9e2ae81D82e2EE1A04dA22AB) | [Top-up](https://testnet.bscscan.com/tx/0x38c2b0dae8c642ff957f3f6386be7063b9ec33385405ae8a19b463a2d1154983), [triager rotation](https://testnet.bscscan.com/tx/0x7fbefd78c06a4648cd1970043c2cb23566039d39615ee14d83ce6d3d8bf5b3d9), [claim paid](https://testnet.bscscan.com/tx/0x9dfea40f706553dead27edc31ea50ad671660cf18c316f6cbc85f3f7c5ecc84c), [opt-in earnings](https://testnet.bscscan.com/tx/0x1bb0676ab797b10bfcdb0959dba8c2a1ec0e66a76d1ec7c5250ac2e61aaf3dd6) and [refund](https://testnet.bscscan.com/tx/0x6d340d3b9baa64709025b552a2913a6dbee8e82e8a20cdda12c0f8dd49226bd1). Settled. |
| [Sandbox V1](https://testnet.bscscan.com/address/0xA2cefB955364b91a5dd725B53aD9d98bc0D02ceD) | The customer requested 70 with 60 left. [Declined](https://testnet.bscscan.com/tx/0xa663bda9799b4b2abc9254ca5b8c6ae0117843c3ab6c989c20731511714a8d22), [revised](https://testnet.bscscan.com/tx/0x74afd258da54026404822d390faa92f22cc161669c5025666ac59cc802d008ed), then [paid](https://testnet.bscscan.com/tx/0xb6ace56f92dbf0a724e493d2643a5951ac4d1f3d54736bb85cd2483f5188cb8a). |
| [V3 replay](backend/contracts/test/ProgramEscrowV3.t.sol) | A local Foundry test produces every amount in the guided demo and the playground. CI compares the [recorded values](backend/packages/chain/demo-v3.json) against a fresh run. |
| [Lab V1](https://testnet.bscscan.com/address/0x9282869FBF95097F7821F6A2a4a1358B02C75580) | Separate program created in the browser. Its [deployment manifest](backend/packages/chain/deployments/bsc-lab.json) records the funding and payout. |

Test amounts are deliberately disclosed by the demo participants. Public receipts verify outcomes. A successful transaction can still record a declined reservation.

Public facts can still narrow down a private amount. The judge guide lists [what observers can work out](frontend/docs/judges.md#what-observers-can-work-out).

## Project layout

- [frontend/](frontend/) contains the Next.js pages, wallet UI and browser tests. Its `/api/*` route forwards requests to the [backend handlers](backend/server/api.ts).
- [backend/](backend/) contains the API, shared modules, Zama client, Solidity contracts and PostgreSQL migrations.

Install dependencies once and run npm commands from the repository root. The contract scripts link the shared dependencies into `backend/` so Solidity keeps the same source paths as the deployed contracts. To use Forge directly, run `npm run forge:setup` first, then `cd backend` to use [foundry.toml](backend/foundry.toml).

## Run the guided demo

Use Node.js 22.13+ on the 22.x line or Node.js 24+, and npm. The overview and guided replay require no database, seed data, secrets or RPC connection. The optional **Verify receipts** button reads public BSC Testnet RPCs.

```sh
git clone https://github.com/zakyirsyaad/cypherbounty.git
cd cypherbounty
npm ci --ignore-scripts --no-audit --no-fund
npm run web:build
npm run web:start
```

1. Open [the overview](http://127.0.0.1:3097/) and compare Public, Customer, Triager and Researcher access to one sample payout.
2. Choose **[Try the guided demo](http://127.0.0.1:3097/demo)** to follow two V3 rewards. The second one is larger than the balance, waits for a top-up, then pays in full. **Finalize** shows why each payment step takes two transactions. Each step shows the test values next to what the public sees. Below the replay, **Check permissions** reads from BSC Testnet who may decrypt a real encrypted reward.
3. Try [the privacy playground](http://127.0.0.1:3097/demo/playground). Set the severity to **Critical** and the balance to **35**, then switch between **Customer** and **Public**. All twelve results come from local V3 contract tests. The table below them shows who could decrypt each private value.
4. Open [testnet receipts](http://127.0.0.1:3097/demo#receipts) and choose **Verify receipts**. Each row links to BscScan even if an RPC is unavailable.

Choose **Browse programs** to see the program directory. If the registry is unavailable, it shows read-only snapshots of Browser, Sandbox, Lab and Relay. Search the saved scope, inspect the rules and open a payout on BscScan. Start the full app to compare reward limits or filter by escrow version. Submitting a report also needs a program whose triager key is registered and approved in your database, such as one you create yourself.

![Hushbug overview and the public view of a V3 test payout](frontend/docs/images/overview.png)

## Run the full app

Use a second terminal at the repo root. Install PostgreSQL with `initdb`, `pg_ctl`, `pg_dump` and `pg_restore` on PATH. Run as an ordinary user on macOS or Linux. Leave `CIPHERBOUNTY_DATABASE_URL` unset for the private local cluster.

```sh
npm run web:db
npm run web:seed:lab
npm run web:seed:release
npm run web:seed:v3
npm run web:index
```

Open [Programs](http://127.0.0.1:3097/programs). Sandbox is built in. The optional seed and index commands validate public data over RPC and import public history for Lab and Relay. They cannot recover report contents, private keys or signed-in sessions.

On the homepage, select **Log in** and choose a role. A [Researcher](http://127.0.0.1:3097/login/researcher) submits reports and claims rewards, a [Customer](http://127.0.0.1:3097/login/customer) creates and funds programs and a [Triager](http://127.0.0.1:3097/login/triager) reviews assigned submissions. Then connect your wallet and sign the login message.

**My work** shows only the active role. Use **Choose another role** to switch with the same wallet. Only a Customer session can register a new program. Managing an existing program still requires the assigned wallet. The customer is the escrow `owner`, called the sponsor in the [contract comments](backend/contracts/src/ProgramEscrowV2.sol#L11).

To run a new case, follow [the three-role exercise](frontend/docs/judges.md#try-a-new-program) with your own test wallets. This path sends testnet transactions. You can inspect the existing examples without sending any.

## Test and reproduce

Install [Foundry](https://getfoundry.sh/introduction/installation/) with Forge 1.7.1 and Solidity 0.8.30, plus Chrome for browser tests. After downloading dependencies and the compiler, the local contract suite runs offline.

| Command | Coverage |
| --- | --- |
| `npm test` | Solidity, formatting, ABI and bytecode parity, FHEVM simulation, V3 replay consistency, TypeScript SDK |
| `npm run demo:v3` | Replay the guided demo, twelve playground results and 36 role checks, then compare them with the recorded values. Uses Foundry FHEVM and disposable OpenPGP keys. |
| `npm run test:privacy` | Check four V2 reservations and 24 V2 role checks the same way |
| `npm run test:web:v2` | One V2 award from browser consent to a jointly published summary. Requires the private PostgreSQL cluster, Foundry, web assets and free port 3099. |
| `npm run test:web:v3` | One V3 program from encrypted opening to payout: a reward the balance can't cover, a top-up, the retry, a claim that runs beside a pending funds proof, and the triager's encrypted bug summary. The chain and the Zama SDK are simulated. Same requirements as V2. |
| `npm run test:web:offline` | Check the catalog without PostgreSQL on port 3102 after a production build |
| `npm run test:web:payment` | Exercise pending proofs, resume, consent and payment status with browser fixtures on port 3097 |
| `npm run benchmark` | Measure local V2 contention, simulated service recovery and temporary database restores. See [timing results](backend/docs/benchmarks.md) for the optional live input-proof run. |
| `npm run web:types && npm run web:lint && npm run test:web` | Type checks, lint, encryption envelopes, program deployment and public receipt validation |
| `npm run test:web:guide` | Browser replay, role views, responsive layouts, accessibility and RPC failure states on port 3097 |
| `npm run test:web:roles` | Wallet routing, role selection, **My work** and all three dashboards with browser fixtures on port 3097 |
| `CB_VERIFY_LIVE=1 npm run test:web:guide` | Also check all twelve public receipts over RPC |
| `npm run test:recovery` | Dump and restore a temporary database, reopen signed evidence, retry a delayed proof and check settlement once |
| `npm run test:web:db && npm run test:web:disclosure` | Isolated SQL tests and three browser sessions for publication consent. Requires a build and a free port 3098. |
| `npm run test:web:browser` | Local API, wallet changes, outage recovery, review and payout screens on port 3097 |
| `npm run test:web:lab && npm run test:web:release` | Cross-program navigation and role checks after importing Lab and Relay |
| `npm run test:web:bootstrap` | Rebuild public history twice in a fresh database using RPC |
| `npm run test:fork && npm run test:relayer` | Local testnet fork, wrapper compatibility and a fresh SDK input proof |

The tests above do not broadcast transactions. See [CI](.github/workflows/ci.yml) for the automated subset. The [judge guide](frontend/docs/judges.md) covers decryption permissions, how to reproduce each proof and limitations. Additional implementation notes cover [architecture](backend/docs/architecture.md), [contract operations](backend/docs/contracts.md), [the browser workflow](frontend/docs/web.md), [recovery](backend/docs/operations.md) and [hosting](backend/docs/hosting.md).

[Security](SECURITY.md) · [Component origins and third-party notices](THIRD_PARTY_NOTICES.md)
