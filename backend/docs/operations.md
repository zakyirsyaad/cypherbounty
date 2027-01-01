# Operating the demo

The [recovery and mainnet readiness guide](readiness.md) covers failure scenarios, the limits of verification and the criteria before anyone uses real funds. `npm run test:recovery` tests restoring a synthetic database, retrying once the relayer recovers, and a delayed finalization. It sends no transactions.

## Environment

- Run the app from the root. `npm run web:db` prepares a private cluster and applies the migrations without deleting reports. `npm run web:db:stop` stops that cluster. Run `npm run web:db` to start it again.
- The defaults are `127.0.0.1:3097` and a local PostgreSQL socket with peer authentication. `CIPHERBOUNTY_DATABASE_URL` changes the target of the migrations and the web connection. Leave it empty for the isolated database tests and the retention command. `CIPHERBOUNTY_ORIGIN` binds sessions to one origin. Set it when the app runs at an address other than `127.0.0.1:3097` or `localhost:3097`.
- `CIPHERBOUNTY_LOG_RPC` changes only the historical log provider for the indexer. Use a chain 97 source that can read historical block ranges and block hashes. Don't record a URL that contains credentials.
- `npm run web:build` copies the worker from the local SDK package and makes a production build. Run `npm run web:start` after it. If you change the source, stop the server before you rebuild. Use `npm run web:dev` during development.
- The tests use Chrome. Set `PLAYWRIGHT_CHANNEL=chromium` if Playwright's Chromium is installed. `CB_SCREENSHOTS` can point to a private directory outside the repository. Don't keep screenshots of passphrases, signatures, reports or private balances when you make public evidence.

## Run it on a server

[Put Hushbug online](hosting.md) has the steps and the files for a server with Docker and Nginx. This section lists the settings the demo needs behind an HTTPS proxy.

| Variable | Value |
| --- | --- |
| `CIPHERBOUNTY_ORIGIN` | The full public origin, for example `https://demo.example`. The session cookie becomes `Secure`, and requests from other hosts are refused. |
| `CIPHERBOUNTY_CLIENT_IP_HEADER` | The header in which the proxy puts the visitor's address, for example `x-real-ip`. Next fills in `x-forwarded-for` by itself when it is missing, which hides a proxy that doesn't send it. Required if the origin isn't localhost. The server uses the last address in the header, so the proxy must add or replace it on every request, and nobody may reach the app without going through the proxy. Otherwise visitors can fill in the header themselves and get around the sign-in limit and the API request limit. Without this setting, sign-in returns 503. If it is set but a request arrives without the header, every API request returns 503, so send health checks through the proxy or to an ordinary page. |
| `CIPHERBOUNTY_BIND`, `PORT` | Address and port for `npm run web:start`. The defaults are `127.0.0.1` and `3097`. If the address isn't loopback, set `CIPHERBOUNTY_ORIGIN` too. Without it, sign-in returns 503. The same happens if you run `next` directly without `CIPHERBOUNTY_BIND`, because Next listens on every address. |
| `CIPHERBOUNTY_DATABASE_URL` | The PostgreSQL connection. Run the migrations through `npm run web:db` with the same variable. Don't set it while running tests. The app sets `search_path` through the connection's startup options, which some connection poolers refuse. Use a direct connection in that case. |
| `CIPHERBOUNTY_RPC` | Chain 97 RPC for status, roles, receipts and the demo checks on the server. The activity indexer uses `CIPHERBOUNTY_LOG_RPC`. Two public RPCs are the fallback. It must be an HTTP address. Its value never reaches browser code or the server log, but the `testnet:verify` scripts use it too and can print it when they fail. Browsers keep using the public RPCs. |
| `CIPHERBOUNTY_LOG_RPC` | Chain 97 RPC with historical logs, if the public RPC isn't enough. |

When the server starts, it checks these settings and writes one line to the log for each one that would make requests fail later, such as `Check the server settings: CIPHERBOUNTY_CLIENT_IP_HEADER must name …`. It never prints a value. The server still starts, because the public pages work without most settings. The check doesn't connect to the database or the RPC.

There is no health endpoint. Use `/` to check that the server answers, and `/api/programs` to check that it reaches the database.

### Limits

| What | Limit | Where it is counted |
| --- | --- | --- |
| Sign-in requests | 30 a minute per network | Database |
| All API requests, public and signed-in | 300 a minute per network | Memory of one process |
| New reports | 5 a minute per wallet | Database |
| Reports that wait for a decision | 10 per researcher and 500 in total, per program | Database |

- The sign-in limit counts the visitor's network, not the wallet, so nobody can block someone else's wallet from signing in. The database stores only a digest of the address.
- The API limit works only if `CIPHERBOUNTY_CLIENT_IP_HEADER` is set. It resets when the server restarts, each process counts separately, and it doesn't count page views. Add a limit at the proxy.
- The limit on waiting reports keeps strangers from growing one program without end, because only a triager's decision frees a place. A reporter with many wallets can still fill a program's 500 places. The triager can reject those reports to reopen it.
- A triager change starts a new count. Reports that authors share again with the new triager come on top of it.
- Someone who runs their own program can keep deciding on their own reports and store more, so watch the size of the database.
- The report lists have no page limit. They grow past the numbers above only when a triager decides on reports or the customer changes the triager.
- The program status is shared with all visitors for five seconds. If you run several processes, each has its own copy and its own counts.

### Failure log

An unexpected error writes one JSON line to the server log: `reference`, the method, the route, and the name, code, HTTP status and underlying cause of the error, where they exist. Escrow addresses and report IDs are replaced with placeholders. Error messages, wallets and request contents are never logged. The user sees the same `Reference` on screen, so ask for it when you investigate.

| In the log | Meaning |
| --- | --- |
| `"name":"ConfigurationError"` | A setting is missing or wrong. `code` is its name. |
| `"code":"ECONNREFUSED"` | Nothing answers at the database or RPC address. |
| `"code":"DATABASE_POOL_TIMEOUT"` | All database connections were busy for three seconds. |
| `"status":429`, with `HttpRequestError` as `name` or `cause` | The RPC refused the request because of its quota. |
| `"task":"index activity"` | The activity sync failed. Visitors still see stored activity, marked as incomplete. |

## Synchronization and recovery

1. Run `npm run web:index` and check the checkpoint for each address. A log range is at most 4,500 blocks. Each batch checks the chain, the block hash, the escrow identity and three confirmations. Only a claim log with a successful result may mark a payout as proven.
2. The program stores a receipt pointer if the browser receives the confirmation first. If a range misses a receipt that is still canonical, the sync holds the checkpoint and keeps the pointer. Repeat from the checkpoint with a complete log source. If the checkpoint hash changes, the event projection for that escrow is rebuilt.
3. If the status RPC fails, the public page still shows the policy and tries to load the history. A partial list is labelled. The private V2 and V3 workspaces need the assignment to match at the head and at a block with three confirmations. Don't process triage information that isn't confirmed yet.
4. If a transaction was already sent, read the original hash and `pendingId`. In V3 `pendingId` covers only the customer's operation, so read `operationOf(awardId)` for a reward or claim. Finalize the same operation. Check `statusOf`, the recipient and the final event before you conclude that a payout is complete. Don't send replacement funds because of a timeout alone.
5. `web:seed:lab` and `web:seed:release` restore only the public metadata of the examples. For your own program, keep the full policy, the deploy hash, the escrow address and an encrypted PostgreSQL backup. The blockchain logs don't hold report contents, key approvals or the policy text. Restore the database to a separate local cluster, check the version and run the migrations and the indexer again before you switch over.

## Keys and team access

Each wallet has one report key per escrow. The browser encrypts that key in one of two ways:

- **With the wallet.** The app turns a signature into the secret that opens the key. The signature stays in the browser. The signed text contains a random lock ID that is only in the key file, so a site that doesn't have the file can't ask for the right signature. Someone with the file and the wallet can open the reports.
- **With a passphrase.** Use a unique one. Keep it and the encrypted `.asc` file in separate places with limited access.

A new device needs the `.asc` file in both cases. Don't edit that file: its comment line holds the lock ID. A wallet that later signs in another way, for example after an upgrade to a smart account, can no longer open the key. For reports that must stay readable for long, choose a passphrase. Before a team uses a wallet, it needs to decide who keeps the backup and how a recovery is approved. The app has no central recovery and doesn't split secrets between key holders.

Customers, triagers and researchers need an ordinary wallet. The server accepts only 65-byte signatures, and it checks key registrations and approvals against the wallet's own key. A multisig or another contract wallet can't complete those steps.

Test a recovery in a clean browser profile with the same escrow and wallet. After **Restore key**, compare the fingerprint, open a synthetic report and lock it again. If the backup, the wallet or the passphrase that opens it is lost, the server can't reset it. Changing the triager in V2 and V3 needs a new wallet, its acceptance of the role, the customer's key approval and re-sharing by the author. The customer wallet recorded in the escrow can't be changed. V1 also has a fixed triager.

## Retention and deletion

No report is deleted on a schedule. Before a cleanup, set a cutoff date for the program based on what the team needs. Review disputes, retention duties, copies on devices and backups. The local operator can protect a report by setting `reports.retention_hold` to `true` on the row that matches the `vault` and `id`, inside a database transaction. Verify that exactly one row is selected. Remove the protection with the responsible person's approval once the case is finished.

This command **only counts** candidates older than midnight UTC on the chosen date. The example uses a date from before the demo programs existed.

```sh
npm run web:retention -- 0x95eac5E045B0131B9e2ae81D82e2EE1A04dA22AB 2024-04-01
```

The [implementation](../server/retention.ts) limits candidates to `Rejected`, `Duplicate`, or `Closed` with indexed proof of payment. The consent must have expired before the cutoff. Cases with new notes, drafts, a publication or a hold are left out. The preview prints the number per status, and a digest if there are candidates. It never prints report identities.

**A permanent step, for the local operator only.** Only if the deletion is approved, run the same command with `--apply <digest-from-preview>` added. The process locks the related tables, counts the candidates again and refuses a digest that changed. The deletion covers the selected reports, their notes and their private history. Public keys, policies, chain events and external backups stay. This is a logical deletion from the active tables. It doesn't guarantee physical deletion from the WAL, backups or devices. The [retention test](../../frontend/tests/retention.test.mjs) runs on a temporary database.

## Disputes and incidents

- If a decision is disputed, protect the report from deletion and postpone publication. Use the revision history, the approvals and the public transactions to trace the order of events. The parties who may open the contents do a separate check. Don't put a technical report in a public issue.
- If you suspect that a key leaked, stop access to the local app, end the related sessions, secure the copies you need as evidence and check the operator permissions. Revoke permissions that are no longer needed with the authorized wallet. Weigh the reservation deadline before you decide to close intake for good.
- For a publication mistake, limit access to the local installation and coordinate with both parties. The UI can't undo a publication. Copies that were already downloaded may remain.
- An incident in the contract or a long KMS outage needs an independent investigation. Nobody has admin access to bypass a Zama proof, change a recipient or cancel a final transaction. The contract has no dispute arbitration.
- Before you accept real data, have the contract implementation and key management reviewed independently, test restoring a backup, set the retention policy, and prepare a private incident channel and an agreed dispute process.
