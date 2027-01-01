# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Hushbug is a bug bounty app with confidential rewards, on BSC Testnet (chain 97) only. Each program is one escrow contract. Zama FHE hides reward amounts on chain, and OpenPGP hides report contents from the server. Use synthetic reports and test tokens only.

## Commands

There is one `package.json`, at the root. Run every npm command from there.

```sh
npm ci --ignore-scripts --no-audit --no-fund

npm run web:dev                        # http://127.0.0.1:3097
npm run web:build && npm run web:start # production build, same port
npm run web:db                         # start the private PostgreSQL cluster and run migrations
npm run web:db:stop

npm run web:types && npm run web:lint && npm run test:web   # after frontend/ or backend/server changes
npm test                                                    # contracts, ABI parity, replay fixtures, chain client
```

`npm test` runs nothing from `frontend/tests`, but its demo and privacy steps import `lib/seal.ts` and `server/envelope.ts`, so run it after changing those too. `web:types` and `web:lint` do not cover `frontend/tests` or the `.mjs` scripts.

One web test file, or one named test (the tsconfig supplies the import aliases):

```sh
npx tsx --tsconfig frontend/tsconfig.json --test frontend/tests/draft.test.mjs
npx tsx --tsconfig frontend/tsconfig.json --test --test-name-pattern='mint and wrap' frontend/tests/wrapping.test.mjs
```

One Solidity test:

```sh
npm run test:contracts -- --match-contract ProgramEscrowV2Test --match-test test_GuidedDemoV2 -vv
```

### What each test suite needs

| Script | Needs |
| --- | --- |
| `test:web`, `test:client`, `test:benchmark` | Nothing running |
| `test:contracts`, `demo:v3`, `test:privacy` | Foundry 1.7.1 (runs offline once solc 0.8.30 is cached) |
| `test:web:db`, `test:recovery` | `web:db` (`test:recovery` also needs Foundry) |
| `test:web:offline` | `web:build`, Chrome. Starts its own server on 3102, no database |
| `test:web:disclosure` | `web:db`, `web:build`, Chrome. Starts its own server on 3098 |
| `test:web:v2`, `test:web:v3` | `web:db`, Foundry, Chrome. Each starts its own dev server on 3099, so run them one at a time. Each takes a few minutes and can time out on a busy machine |
| `test:web:roles`, `test:web:payment` | App running on 3097, Chrome |
| `test:web:guide`, `test:web:smoke` | App running on 3097, `web:db`, Chrome |
| `test:web:browser` | As above, plus public BSC Testnet RPC and a report key for the Sandbox triager (see below) |
| `test:web:lab`, `test:web:release` | App on 3097, `web:db`, Chrome, public RPC, plus `web:seed:lab` or `web:seed:release` |

- Test scripts list their files by hand. Add a new `frontend/tests/*.test.mjs` to a script in `package.json`, and check that `.github/workflows/ci.yml` calls that script. CI does not run `test:web:browser`, `lab`, `release`, `bootstrap`, `test:recovery`, `test:fork` or `test:relayer`.
- On a fresh database the wallet test in `public.test.mjs` ("wrong network, SIWE…") times out waiting for "No reports yet", because the page shows "Waiting for triager". No script creates that key. The Sandbox triager has to register it in the app.
- An axe `color-contrast` failure on `div[data-title=""]` is a toast caught mid-fade. Rerun before investigating.
- If `web:db` fails on macOS with "postmaster became multithreaded during startup", the shell has no locale. Run `LC_ALL=C npm run web:db`.
- Leave `CIPHERBOUNTY_DATABASE_URL` unset for tests. `isolatedDatabase()` creates a temporary `cb_test_*` database in the private cluster and refuses to run otherwise.
- `PLAYWRIGHT_CHANNEL=chromium` uses Playwright's own browser instead of Chrome.

`testnet:deploy`, `testnet:fund`, `testnet:claim`, `testnet:v3:run`, `testnet:v3:shortfall` and `testnet:v3:browser` broadcast real testnet transactions with keys stored in `~/.local/share/cipherbounty/`. Do not run them unless asked. The `testnet:verify*` scripts only read. `testnet:v3:check` simulates V3 on live testnet state without wallets or gas.

## Architecture

- `backend/contracts`: Solidity escrows, V1 (`ProgramEscrow`), V2 (`ProgramEscrowV2`) and V3 (`ProgramEscrowV3`).
- `backend/packages/chain`: generated ABIs and bytecode, the Zama client, deployment manifests. A plain folder, not an npm package.
- `backend/server`: API handlers. They run inside Next.js: `frontend/src/app/api/[...path]/route.ts` only re-exports `GET` and `POST` from `backend/server/api.ts`.
- `backend/shared`: code used by both browser and server.
- `frontend/src`: Next.js App Router. Pages in `app/` are thin server components that render client components from `components/`.

Aliases are `@` (`frontend/src`), `@chain`, `@shared` and `@server`, defined only in `frontend/tsconfig.json`. Client code must not import `@server`, and lint does not catch it. `backend/server/db.ts` and everything in `backend/packages/chain` must use relative imports, because scripts and tests load them without that tsconfig.

### Naming

The app was renamed from CipherBounty to Hushbug on 31 December 2026. The old name stays in the EIP-712 domain, the `policyHash` and disclosure digest prefixes, testnet program titles, `CIPHERBOUNTY_*` variables, the database schema, `~/.local/share/cipherbounty` and browser storage keys. Changing any of them breaks deployed contracts or stored data. Signed statements use the current `wording` in `backend/shared/program.ts`, and stored signatures are checked against the earlier ones too.

"Customer" in the UI and as a role is `owner` in the contract and in `Project`, and `sponsor` in contract comments, database columns, scripts and some API fields. They are the same party.

### Payments take two transactions

A contract cannot branch on an encrypted comparison. `fund`, `reserve`, `claim` and `refundAvailable` therefore move or lock the encrypted funds in a request transaction and store an encrypted outcome (0 failed or declined, 1 success, 2 partial; `reserve` is never partial). Anyone can then call `finalize` with Zama's signed proof. It moves no tokens, but only it opens the program, sets an award to `Reserved` or `Paid`, and settles the refund.

- A zero, over-cap or over-budget reservation locks encrypted zero, and `finalize` sets the award to `NeedsRevision`. Both transactions succeed, so after finalizing read the `Finalized` event or `statusOf`, never `receipt.status` alone.
- Funds move in the request. If a proof is late, resume the same operation ID. Never resend.
- V1 and V2 escrows have one pending slot. While it is occupied, other fund operations, closing intake and triager changes are blocked. V3 differs, see below.
- In the UI, all on-chain writes to an existing program go through `run()` in `components/transactions.tsx`. It saves the pending hash to localStorage, so after a reload other writes stay locked until the user clicks "Check receipt". Its third argument says what the write waits for (`ActionScope` in `lib/wallet-actions.ts`).

### Versions

`project.version` is 2 or 3, and a missing version means V1. The built-in Sandbox and the Lab example are V1, Relay is V2, and every program created in the UI is V3, as are the demos in `bsc-v3.json`, `bsc-v3-shortfall.json` and `bsc-v3-browser.json`. Never compare the number directly:

- `rotates(project)` (V2 and V3): triager rotation (`triagerEpoch`, `nominee`), partial-payout retry, private earnings.
- `automatic(project)` (V3): the contract picks the reward from the customer's encrypted table and the triager's encrypted severity.

V3 keeps V2's getters, enum positions and event signatures, so `escrowAt` (V2 ABI) reads all versions. Use `escrowV3At` for V3-only functions and guard them with `automatic`. In `packages/chain`, `createEscrow` serves V1 and V2 with the V1 ABI, and `createEscrowV3` serves V3.

What V3 changes for callers:

- `program.pending` holds only the customer's operation (opening, deposit, funds proof, refund). Each award has its own, read with `operationOf(awardId)` into `award.operation`. Use `programBusy()` and `fundsBusy()` instead of testing `program.pending`.
- There is no reward amount form. `authorizeAward` picks and locks the reward. Status 3 is `NeedsRevision` in V1 and V2 but `NeedsFunds` in V3. Label it with `awardLabel()`.
- Anyone can send `claim`. The tokens still go only to the recipient.
- The triager's note to the customer is `brief` (text only), not `recommendation`. `noteKinds(project)` in `backend/shared/correspondence.ts` decides, and `006_note_kinds.sql` has the database constraint.
- The server must never receive the reward table, a severity or an amount. The V3 integration test fails if a request has a field with one of those names.

The Sandbox is hardcoded in `backend/shared/program.ts` and has no `programs` row, but its reports, keys and receipts are in the database, so do not inner-join `programs`. It is also exempt from customer approval of the triager key. It owns the short URLs (`/reports`, `/api/reports`), while other programs use `/programs/{vault}/...`. Build paths with `programPath()` and `programApi()`.

### Authorization

Public GETs (`programs`, `program`, `activity`, `disclosures`, `demo/receipts`, `demo/access`) are answered in `publicRead()` and skip authorization. They are rate limited when `CIPHERBOUNTY_CLIENT_IP_HEADER` is set. Program status and activity syncs are shared for five seconds (`server/shared-reads.ts`), and every POST on a program drops both. A status read that sends `x-cb-account` with a valid session is always fresh and renews the shared copy, so use one after a transaction. A private request passes three separate checks, and new private endpoints need all of them:

1. `session()`: the cookie, origin and `x-cb-account` header must match one SIWE session.
2. `requireRole()`: the active role (`researcher`, `customer`, `triager`). Users pick it themselves, so it grants nothing.
3. The handler compares the wallet with the program owner, current triager or report author. This is the real authority.

For V2 and V3, `getProgram()` re-reads the triager from chain on private routes and returns 409 unless the head and three-confirmation blocks agree. That is deliberate. Do not bypass it with `verifyRole=false`.

`api.ts` routes by string matching with no route table. On the client, `loginForPath()` in `lib/roles.ts` gates a page by its last URL segment only, so a new private page needs an entry there and an `AuthGate`.

Sign-in, private reads and all POSTs accept only `localhost:3097` or `127.0.0.1:3097` unless `CIPHERBOUNTY_ORIGIN` is set. With any origin other than localhost, sign-in also needs `CIPHERBOUNTY_CLIENT_IP_HEADER` and returns 503 without it. On localhost it needs `CIPHERBOUNTY_BIND`, which `web:dev` and `web:start` set. `backend/docs/operations.md` lists the hosting variables. Public GETs do not check the host, so on another port the catalog loads but sign-in returns 403.

### Sources of truth

- **Chain:** deployment, triager, phase, award status, payment. Clients submit only a transaction hash and the server derives the outcome from the confirmed receipt.
- **PostgreSQL:** policy text (checked against the on-chain hash), public keys, ciphertext, consents, review state.
- **Browser only:** OpenPGP private keys, report plaintext, encrypted drafts, unfinished unwrap requests (`cb-unwrap:97:*` in localStorage). Zama decryption permits live in memory for one wallet (`lib/credentials.ts`). The server checks an envelope's structure and recipients but cannot open it. It never receives reward amounts.

In server code, throw `Problem(status, message)` for errors the user should read. Zod and JSON parse errors become a generic 400, and anything else a 503 with a reference that `fail()` also writes to the log. Never log error messages, which can hold RPC parameters. In the browser, use `Notice`.

## Changes that break more than they appear to

- **Deployed contracts are frozen.** Any edit to `ProgramEscrow.sol`, `ProgramEscrowV2.sol` or `ProgramEscrowV3.sol`, even a comment, changes the bytecode. So do the compiler settings and remappings in `foundry.toml`, Solidity dependency versions, and the `backend/node_modules` symlink. The server registers a program only if its deploy calldata matches the checked-in bytecode. Any edit first fails `npm test` because the generated bytecode is stale. After `npm run abi`, a V2 edit fails `test:web`, but a V1 or V3 edit passes every offline test and fails only `testnet:verify` and `testnet:verify:lab` (V1) or `testnet:verify:v3` (V3). New contract behavior needs a new version.
- **Generated files:** `abi*.ts` and `bytecode*.ts` in `backend/packages/chain/src` come from `npm run abi`. `demo-v3.json`, which the guided demo and playground display, comes from `npm run demo:v3 -- --write`, and `privacy-v2.json` from `npm run test:privacy -- --write`.
- **Solidity test names and log labels are matched by Node scripts** (`demo-v3.mjs`, `privacy-v2.mjs`, `v2-chain.mjs`, `v3-chain.mjs`, `benchmark.mjs`, `benchmark-measures.mjs`) and by `test:recovery`. `forge` exits 0 when no test matches, so renaming the test that `test:recovery` names makes that step pass without running anything.
- **Enum order** in the contracts is mirrored by position in `backend/shared/program.ts` and `backend/packages/chain/src/escrow.ts`, and as bare numbers in `backend/server` (`receipts.ts`, `indexer.ts`, `chain.ts`), `backend/shared/demo.ts`, `lib/transactions.ts` and `components/playground.tsx`.
- **Signed text is a stored contract.** Rewording `keyStatement`, `approvalStatement`, the publication statement or the `policyHash` input invalidates existing signatures or rows. When you reword one, add the old text to `earlierWordings`. `lockStatement` and `lockSecret` in `lib/wallet-lock.ts` have no such list: changing them locks users out of their report keys.
- **Schemas are reapplied to stored data on read.** Tightening `policySchema` can break the whole catalog. Tightening `fields` in `lib/seal.ts` or `contents` in `backend/shared/correspondence.ts` makes existing encrypted reports and notes unreadable, and the server cannot migrate them.
- **Migrations have no ledger.** Every file in `backend/db/migrations` reruns on each `web:db`, so each must be safe to repeat. `003_lifecycle.sql` recreates the report state and ciphertext size constraints, so change those there too.
- **A new contract event** must be added to `decodeActivity` (`server/chain.ts`), `indexReceipt` (`server/receipts.ts`) and the event list in `transactions.tsx`.
- **Most UI test fixtures fail on unexpected API calls.** When a page reads something new, extend its fixture. Some, such as `my-work`, let unlisted calls reach the running server instead.

## Next.js and docs

- This Next.js version differs from older releases. Read the relevant guide in `node_modules/next/dist/docs/` before writing Next.js code. `next dev` maintains `frontend/AGENTS.md`, so leave its generated blocks in place.
- Start the app with `web:dev` or `web:build`, not `next` directly. They copy the Zama worker to `frontend/public/fhe-worker.js`.
- UI text and the files in `backend/docs` and `frontend/docs` are English. `README.id.md` is the Indonesian version of `README.md`, so update both.
- Details: `backend/docs/architecture.md` (who can read what), `backend/docs/operations.md` (recovery, retention), `backend/docs/hosting.md` (the files in `hosting/`), `frontend/docs/web.md` (user flows, API routes).
