# Reviewing Hushbug

The project was called CipherBounty until 31 December 2026. The deployed contracts, the testnet programs other than the built-in Sandbox, and the wallet prompt for reward consent still show that name, because it can't be changed after deployment.

Can a contract pick and pay a bug bounty reward without publishing the severity or the amount?

If the customer pays only after the fix, the researcher has to trust them. Locking the reward earlier removes that risk, but a public amount tells attackers how serious an unfixed bug is. V3 locks the reward when the triager sets the severity and keeps both values encrypted.

## How V3 picks a reward

New programs use [V3](../../backend/contracts/src/ProgramEscrowV3.sol), where the contract computes the reward. The customer encrypts a reward for each severity when the program opens. The triager encrypts a severity. The contract selects the matching reward with `FHE.select` and locks it in the same transaction, so authorizing a reward and reserving it are one step. If the balance covers the reward, that step needs nothing from the customer. See [authorization](../../backend/contracts/src/ProgramEscrowV3.sol#L294-L318) and [the lock](../../backend/contracts/src/ProgramEscrowV3.sol#L471-L478).

| | V2 | V3 |
| --- | --- | --- |
| Who sets the reward | The customer, per report | The contract, from the encrypted table and severity |
| Can the customer hold back an accepted reward | Yes | Not if the balance covers it when the severity arrives. If it doesn't, the reward waits, and nothing forces the customer to fund it. |
| What researchers know before reporting | The maximum | The minimum per severity, and whether the latest proof shows that the balance covers one Critical reward |
| Balance too low | The customer enters a new amount | The amount stays fixed and waits for funds |
| Transactions per award | 5, with 2 from the customer | 4, with none from the customer if the balance covers the reward. Renewing the proof of funds afterwards takes 2 more, and the customer sends the first. |
| Awards in progress | One operation per program | One per award, finalized in any order |
| What the customer learns about the bug | A suggested reward with a rationale | An encrypted summary from the triager, once the severity is set |

On 27 December 2026 [one V3 program](../../backend/docs/testnet.md#cipherbounty-severity-v3) ran on BSC Testnet. Zama's coprocessor accepted the encrypted opening and severity, and the award is paid. `npm run testnet:verify:v3` checks it without a wallet. A [second program](../../backend/docs/testnet.md#cipherbounty-shortfall-v3) had two awards pending at once. The Critical reward stayed whole and waited for a top-up, then both awards were paid and the rest was refunded. A [third program](../../backend/docs/testnet.md#cipherbounty-browser-v3) ran through this web app, with a script clicking for each role: one researcher filed two reports, the triager was replaced between them, and both rewards were paid. Each role signed with its own wallet. `npm run test:web:v3` drives three browser sessions through one program with a simulated chain and SDK, and [47 contract tests](../../backend/contracts/test/ProgramEscrowV3.t.sol) cover exact limits, out-of-order results and conservation of funds.

A triager's decision moves money directly in V3. A dishonest triager can spend the deposit, up to the ceiling per report. The customer limits this through the deposit size and by replacing the triager. The contract can't tell whether the customer also controls the triager wallet, so researchers still have to judge who reviews their reports. The homepage and the reward consent say so. A researcher also can't check which severity the triager sent, because no wallet can decrypt it. They only see the amount.

The customer can't open the technical report. After setting the severity, the triager can send them one [encrypted summary](../../backend/shared/correspondence.ts) per assignment that says what to fix. The app waits for the severity so that the contract picks the reward first. It stops waiting when the researcher's consent expires or the review window ends, and it warns the triager if the reward can still be locked but isn't yet. Only the interface keeps this order. The server and the contract don't enforce it. The three testnet programs ran before this feature existed, so only local tests cover it.

A locked reward can't be cancelled and stays payable after the program closes. A waiting reward is weaker. The customer can close intake, wait for the review window to end and withdraw the balance without paying it. After a triager change, only the customer or the new triager can retry an older waiting reward, so a customer who controls both wallets can leave it unpaid even with enough balance. While a reward waits, the program's proof of funds stays out of date. Changing any of this needs a new contract version.

## Why not something simpler?

- **Pay after the fix.** The researcher has to trust the customer to pay for a bug they already know about.
- **Lock the public maximum for every report and settle later.** This hides the severity before the fix without FHE. It ties up the maximum for every open report, so the same deposit covers fewer reports, and an ordinary token publishes the final payout. V3 locks only the reward that is due. In exchange, a balance that is too low shows up as `NeedsFunds`.
- **Commit to a hash.** A hash hides a number, but the contract can't select a reward from it or compare it with the balance. Someone has to reveal the number first.
- **Prove it with zero knowledge.** The prover has to know the reward table, the balance and the severity. Either the triager learns the amounts, or the customer has to come online for each report and could stall it. In V3 the contract combines secrets from two wallets, and the triager never learns the amounts.

FHE has its own costs. Every operation that locks or moves funds, and every proof of funds, needs a second transaction with a signed result. Privacy and progress depend on Zama's coprocessor and key management service. The customer can also work out the severity from the amount.

## How V2 checks a reward

In V2 the customer enters the amount for each report. The escrow receives it as a Zama encrypted input and runs three checks. The requested amount must be positive, no higher than the public reward ceiling and no greater than the encrypted available balance. `FHE.select` chooses the request or encrypted zero. The contract subtracts that selection and requests a signed outcome. It never publishes the inputs to the comparison. See [reserve and claim](../../backend/contracts/src/ProgramEscrowV2.sol#L225-L265) and [finalization](../../backend/contracts/src/ProgramEscrowV2.sol#L287-L317).

## A short walkthrough

The guided demo and the playground replay a local V3 contract test with synthetic values. The testnet programs above are separate runs.

Follow the [local setup](../../README.md#run-the-guided-demo). No login, test funds or report keys are needed. If you are reading on GitHub without the app, the links in the [evidence table](../../README.md#review-without-a-wallet) open the relevant transactions.

1. On the [overview](http://127.0.0.1:3097/#privacy), switch from **Public** to **Customer**, **Triager**, then **Researcher**. Compare access to the first Browser V3 payout, then choose **Second report**. Public sees the same label for a High and a Medium report. The reports were synthetic and the values are disclosed for this page. Switching roles does not log in as any wallet.
2. In the [guided demo](http://127.0.0.1:3097/demo), start with the opening. The customer has encrypted four rewards and a deposit of 50. The contract opened the program because each reward meets its public minimum and 50 covers one Critical reward of 40. In every step, the last column shows what the public sees.
3. Choose **Review a High report**. The triager sends only an encrypted severity. The contract picks 15 and takes it out of the balance, which leaves 35. The customer entered no amount. The status is only `Reserving`, because the contract can't read whether the reward fit.
4. Choose **Send the signed result**. Zama decrypts only that result and signs it, and anyone can send it. The contract checks the signature and sets `Reserved`. No funds move in this second transaction. Every step that moves or locks funds works this way.
5. Choose **Review a Critical report**. The reward is 40 and only 35 is left. The contract locks nothing, keeps the full 40 on record and marks the award as `NeedsFunds`. A claim at this point fails. An observer can infer that the reward is above the balance.
6. Choose **Add 10 cUSDCMock** and **Claim 40 cUSDCMock**. The same amount is locked and paid, so the low balance did not reduce the reward. The contract checks the actual transfer before reporting `Paid`.
7. Under **An encrypted reward on chain**, choose **Check permissions**. The server reads one paid Browser V3 reward and Zama's access control contract on BSC Testnet. The customer and the researcher may decrypt that amount. The triager may not, and it isn't marked for public decryption. No wallet is needed, and nothing is decrypted.
8. Open [testnet receipts](http://127.0.0.1:3097/demo#receipts) and select **Verify receipts**. Twelve links cover two V3 programs and Relay V2. Each hash opens BscScan. Check the escrow's `Finalized` event. A transaction can succeed at the EVM level and record an unsuccessful business outcome.

![Local V3 replay in which a Critical reward waits for funds](images/v3-replay.png)

## Try the boundary yourself

Open the [privacy playground](http://127.0.0.1:3097/demo/playground). Choose a severity and one of three balances. With 50 available every severity is locked. With 35 a Critical reward waits. With 10 a High reward waits too. Choose **Customer** to see the amount and the balance, **Triager** to see the severity they chose and neither amount, and **Public** to see which values stay private.

All twelve results come from [Foundry tests](../../backend/contracts/test/ProgramEscrowV3.t.sol) of the deployed V3 source. The page computes none of them, and no encryption or wallet impersonation happens on it. Run `npm run demo:v3` to check the [saved results](../../backend/packages/chain/demo-v3.json) against a fresh local execution.

![A Critical reward waiting for funds in the privacy playground and the results of 36 role checks](images/playground.png)

The contract test verifies exact decrypted values and expects a specific permission error for each excluded wallet. It also tries the severity itself, which no wallet can decrypt, including the triager that sent it. The [report test](../../backend/scripts/envelopes.mjs) creates four disposable identities, checks the intended recipients of the encrypted report and of the bug summary, and opens the signed report and attachment. It fails if an unrelated key can open it. An outage cannot stand in for an access decision. `npm run test:privacy` repeats these checks for V2.

## Follow one award through V2

With the [full app prerequisites](../../README.md#run-the-full-app), Foundry and Chrome installed, run `npm run web:assets`, `npm run web:db` and `npm run test:web:v2`. Leave port 3099 free and unset `CIPHERBOUNTY_DATABASE_URL`. The test uses a disposable database and a separate copy of the app.

The [three browser sessions](../tests/v2-integration.test.mjs) exercise report encryption, review, a recommendation of 70, authorization, refusal, revision to 1, payout, opt-in earnings, remediation and joint publication. The small revision tests the same award through a successful claim. The customer chooses the revised amount.

The browser's signed consent and award ID enter a single [V2 execution in Foundry](../../backend/contracts/test/BrowserAwardV2.t.sol). The [test adapter](../tests/v2-chain.mjs) advances the observed state only when the actor and calldata agree with the recorded contract step. It checks eight operations and joins the confirmed payout to the submitted report. The researcher also opens and hides the reservation, payout and opt-in earnings. Each read must match the wallet and encrypted handle from that step. This is local integration evidence. RPC transport, wallet submission, SDK responses and block confirmations are simulated. The public transactions below cover separate runs.

## Where the evidence comes from

| Evidence | How to reproduce | What it establishes |
| --- | --- | --- |
| [Local V3 replay](../../backend/contracts/test/ProgramEscrowV3.t.sol) | `npm run demo:v3` | Runs the contract with the Foundry FHEVM simulator and compares the signed-result flow, twelve severity and balance pairs, and 36 role checks with the [fixture](../../backend/packages/chain/demo-v3.json) that the app displays. |
| [Access checks](../../backend/contracts/test/ProgramEscrowV2.t.sol) | `npm run test:contracts -- --match-contract ProgramEscrowV2Test -vv` | Exercises the inherited amount permissions as well as V2 opt-in earnings. An unrelated wallet cannot read rewards, and the researcher cannot open the budget. |
| [Wrapper integration](../../backend/contracts/fork/BscToken.t.sol) | `npm run test:fork` | Uses a local chain-97 fork with the deployed token contracts and simulated FHEVM. A separate `npm run test:relayer` obtains a fresh testnet SDK input proof and checks it against the verifier on a fork. |
| [Relay V2](../../backend/packages/chain/deployments/bsc-release.json) | `npm run testnet:verify:release` | Checks the registered escrow, bytecode, public transaction order and final state across 22 transactions. The live payout and refund succeeded. Relay has settled. |
| [Browser V3](../../backend/packages/chain/deployments/bsc-v3-browser.json) | `npm run testnet:verify:v3` | Checks 22 transactions from four wallets: the opening, two awards under different triagers, both payments and a renewed proof of funds. A [script](../../backend/scripts/testnet-v3-browser.mjs) clicked through this app in Chrome, with real encryption, decryption and confirmations. No person used a wallet extension. |
| [Severity V3](../../backend/packages/chain/deployments/bsc-v3.json) | `npm run testnet:verify:v3` | Checks the build, 13 public transactions and the paid award. The customer's wallet sent the claim, so the researcher needed no gas. A script ran this program, not three browsers. |
| [Shortfall V3](../../backend/packages/chain/deployments/bsc-v3-shortfall.json) | `npm run testnet:verify:v3` | Checks 26 transactions: two awards in progress together, one refused reservation, a top-up, a retry, two payments and the refund after the review window. A script ran this program too. |
| [Sandbox V1](../../backend/packages/chain/deployments/bsc-web.json) | `npm run testnet:verify` and `npm run testnet:verify:web` | Checks the original payout and the subsequent live decline, revision and payout. These transactions belong to V1. |
| [Lab V1](../../backend/packages/chain/deployments/bsc-lab.json) | `npm run testnet:verify:lab` | Verifies the browser-created program and its independent history. |
| [Dashboard access](../tests/my-work.test.mjs) | `npm run test:web:roles` | Checks role selection, wallet changes, invitations and dashboard access with browser fixtures on port 3097. |
| [Three-party workflow](../tests/disclosure.test.mjs) | `npm run test:web:disclosure` | Exercises encryption, feedback and publication consent with three local browser sessions, a temporary database and simulated contract state. |
| [One V2 award](../tests/v2-integration.test.mjs) | `npm run test:web:v2` | Matches the three browser roles to the same Solidity execution through revision, payout and publication. |
| [Timing results](../../backend/docs/benchmarks.md) | `npm run benchmark` | Measures contention and local recovery. The optional live run separately times SDK preparation and reads existing Relay blocks. |

The [browser verifier](../../backend/server/demo.ts) checks a fixed list of transaction hashes, chain ID, confirmation depth, block hashes, escrow addresses, operation, award references and outcomes. Missing RPC data stays unavailable. A different result is flagged as a mismatch. It does not obtain private balances or rerun decryption. The permission check compares the stored reference and four access rules with the [recorded values](../../backend/shared/demo.ts). The guided demo is a local simulation. Shortfall V3 shows the same waiting reward on BSC Testnet.

## Decryption permissions

| Data | Readers and timing |
| --- | --- |
| Report, severity and attachments | Author and assigned triager who received the encrypted envelope. A replacement needs a new key approval and the author's explicit re-sharing. Old copies cannot be recalled. |
| Feedback | Sending triager and author. |
| Suggested reward (V1 and V2) | Sending triager and customer. It does not set the final amount. |
| Bug summary (V3) | Sending triager and customer. The researcher is told before submitting that the triager may send one. |
| Reward per severity (V3) | Customer. The minimum per severity and the maximum reward are public. |
| Final severity (V3) | Nobody gets permission to decrypt it. The triager knows what they sent, and the customer can work it out from the amount unless two severities share one. |
| Available escrow balance | Customer through Zama permissions. |
| Reserved amount | Customer and, after a successful reservation, the designated researcher. |
| Actual payout | Customer and recipient. A zero transfer is retryable. V2 and V3 track partial transfers cumulatively. |
| Opt-in earnings | The recipient alone can decrypt the total for that escrow. The inclusion transaction is public. The customer can read each payout and add them up. |
| Public disclosure | Both parties approve the same text revision and then one publishes it. Editing the draft clears prior approvals. |

**Observable metadata.** Wallets, timing, award references, the maximum reward, V3's minimum per severity and status codes remain visible. So do the amounts in every mint, approval, wrap and unwrap. The API sees participant addresses, message sizes and workflow metadata. Hushbug does not offer anonymity. Only publish synthetic data in this demo.

## What observers can work out

Encrypted amounts can still be narrowed down from public facts:

- **Wrapped minus unwrapped.** If the customer wraps tokens only for one program and unwraps the refund, the difference is the total paid. With one award, that is the exact reward. A researcher who unwraps a single reward publishes its amount, and the public minimums then rule out every severity whose minimum is higher. V3 lets them claim and unwrap before the bug is fixed. The app asks them to wait, and nothing enforces it.
- **Equal amounts.** A customer who deposits exactly what they wrapped publishes the balance. The app asks them to wrap more than they deposit, and warns again before they sign a deposit that equals the wrap. The three V3 testnet programs ignored that advice: their scripts deposited everything they wrapped, so an observer can guess those balances.
- **Needs funds.** The reward is larger than the balance. Two different results at the same balance also show which award has the higher severity. If the reward locks after a top-up of a known size, it lies between the old balance and the new one.
- **Proof of funds.** A proof that passes means that the rewards locked so far add up to no more than the deposits minus one Critical reward. If the public wraps show that the deposits are below twice the Critical minimum, a proof that passes after one locked reward shows that the finding wasn't Critical. A deposit of at least twice that minimum avoids this certainty. A proof that fails publishes the opposite: the balance is below one Critical reward. The app explains both before the customer asks for a proof.
- **Authorization.** `AwardAuthorized` shows that a valid finding exists and which wallet reported it, possibly before the fix ships.

## Try a new program

This optional exercise sends permanent transactions to BSC Testnet. It requires the [full local app](../../README.md#run-the-full-app), three separate browser profiles with disposable wallets and testnet gas. Keep each profile on the same application origin. Do not share private keys or backups.

1. **Customer** opens [Create program](http://127.0.0.1:3097/programs/new) and enters the triager address, minimum rewards of 0.25, 0.5, 1 and 3, and a maximum of 5. Select **Use a five-minute window for a test run**. Sign in, review the V3 deployment and deploy. Share the workspace link with the triager.
2. **Triager** opens the link, signs in with the assigned wallet and creates a report key in **Encryption**. Back it up. The customer checks the full fingerprint through a trusted channel and approves the key.
3. **Customer** mints, approves and wraps 8 USDCMock in **Funding** and grants the temporary operator permission. Enter rewards of 0.5, 1, 2 and 5 and a first deposit of 5, then open the program and finalize. The other 3 stay in the wallet, so the public wrap doesn't give away the deposit. The contract refuses the opening if a reward misses its minimum or the deposit can't cover one Critical reward. Revoke the operator permission when finished.
4. **Researcher** submits a synthetic report, backs up their key and signs the reward consent. **Triager** starts review, accepts the report, sets the final severity to High and finalizes the reservation. The contract locks 2 cUSDCMock. Nobody entered an amount for this report. If the customer has created a key in **Reviews**, the triager can now choose **Write bug summary**.
5. **Researcher** reveals the reward, claims it, finalizes and checks the payment. The customer can send the claim instead and pay its gas.
6. To see a shortfall, repeat step 4 with a second report and set it to Critical. The balance is 3 and the reward is 5, so the award shows **Needs funds** and the amount stays at 5. The customer grants the operator permission again, deposits 2 of the 3 wrapped tokens, finalizes, then selects **Try to lock reward** in **Rewards** and finalizes again.
7. **Optional closure** is permanent. Closing intake starts the settlement window. After the deadline the customer can refund only unreserved funds. Existing reservations remain payable.

For help with interrupted operations, read [recovery and mainnet readiness](../../backend/docs/readiness.md). For the recorded runs, see [transaction-by-transaction evidence](../../backend/docs/testnet.md).
