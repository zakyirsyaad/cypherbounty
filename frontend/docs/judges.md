# Reviewing CipherBounty

Can a contract pick and pay a bug bounty reward without publishing the severity or the amount?

## How V3 picks a reward

New programs use [V3](../../backend/contracts/src/ProgramEscrowV3.sol), where the contract computes the reward. The customer encrypts a reward for each severity when the program opens. The triager encrypts a severity. The contract selects the matching reward with `FHE.select` and locks it in the same transaction, so authorizing a reward and reserving it are one step. If the balance covers the reward, that step needs nothing from the customer. See [authorization](../../backend/contracts/src/ProgramEscrowV3.sol#L294-L318) and [the lock](../../backend/contracts/src/ProgramEscrowV3.sol#L471-L478).

| | V2 | V3 |
| --- | --- | --- |
| Who sets the reward | The customer, per report | The contract, from the encrypted table and severity |
| Can the customer hold back an accepted reward | Yes | Only by leaving the balance too low |
| What researchers know before reporting | The maximum | The minimum per severity, and whether the latest proof shows that the balance covers one Critical reward |
| Balance too low | The customer enters a new amount | The amount stays fixed and waits for funds |
| Transactions per award | 5, with 2 from the customer | 4, with none from the customer if the balance covers the reward |
| Awards in progress | One operation per program | One per award, finalized in any order |

On 27 December 2026 [one V3 program](../../backend/docs/testnet.md#cipherbounty-severity-v3) ran on BSC Testnet. Zama's coprocessor accepted the encrypted opening and severity, and the award is paid. `npm run testnet:verify:v3` checks it without a wallet. A [second program](../../backend/docs/testnet.md#cipherbounty-shortfall-v3) had two awards pending at once. The Critical reward stayed whole and waited for a top-up, then both awards were paid and the rest was refunded. A triager change in V3 has run only in local tests. `npm run test:web:v3` drives three browser sessions through one program, and [44 contract tests](../../backend/contracts/test/ProgramEscrowV3.t.sol) cover exact limits, out-of-order results and conservation of funds.

A triager's decision moves money directly in V3. A dishonest triager can spend the deposit, up to the ceiling per report. The customer limits this through the deposit size and by replacing the triager. The contract can't tell whether the customer also controls the triager wallet, so researchers still have to judge who reviews their reports.

An accepted reward can't be cancelled. If the customer never funds one that is waiting, the program's proof of funds stays out of date for good. Changing that needs a new contract version.

## How V2 checks a reward

In V2 the customer enters the amount for each report. The escrow receives it as a Zama encrypted input and runs three checks. The requested amount must be positive, no higher than the public reward ceiling and no greater than the encrypted available balance. `FHE.select` chooses the request or encrypted zero. The contract subtracts that selection and requests a signed outcome. It never publishes the inputs to the comparison. See [reserve and claim](../../backend/contracts/src/ProgramEscrowV2.sol#L225-L265) and [finalization](../../backend/contracts/src/ProgramEscrowV2.sol#L287-L317).

## A short walkthrough

The guided demo and the playground replay V2. V3 has no wallet-free replay yet. Its evidence is the two testnet programs above and the local tests.

Follow the [local setup](../../README.md#run-the-guided-demo). No login, test funds or report keys are needed. If you are reading on GitHub without the app, the links in the [evidence table](../../README.md#review-without-a-wallet) open the relevant transactions.

1. On the [overview](http://127.0.0.1:3097/#privacy), switch from **Public** to **Customer**, **Triager**, then **Researcher**. Compare access to the Severity V3 payout. The values are the synthetic ones that the script disclosed. No report was filed in that run, so the report row shows only who could read one. It does not log in as any wallet.
2. In the [guided demo](http://127.0.0.1:3097/demo), start with a deposit of 100 and an earlier payment of 40. Choose **Review the next report**. The triager authorizes the recipient. The customer decides the amount.
3. Choose **Check 70 cUSDCMock**. The public ceiling is 100. The hidden balance is 60, so the reservation goes to `NeedsRevision` and still leaves 60. A claim at this point fails. An outside observer sees a decline and neither private amount. The contract gives no reason, but a customer has little cause to exceed the public ceiling, so an observer can infer that the request was above the balance.
4. Choose **Reserve 1 cUSDCMock** and **Claim 1 cUSDCMock**. It is the same award. The available budget becomes 59 on reservation and stays 59 on payout. The contract checks the actual transfer before reporting `Paid`.
5. Open [testnet receipts](http://127.0.0.1:3097/demo#receipts) and select **Verify receipts**. Seven links cover two public deployments. Each hash opens BscScan. Check the escrow's `Finalized` event. A transaction can succeed at the EVM level and record an unsuccessful business outcome.

![Local V2 replay showing a declined reservation and unchanged balance](images/v2-replay.png)

## Try the boundary yourself

Open the [privacy playground](http://127.0.0.1:3097/demo/playground). Each trial starts from the same 60 cUSDCMock balance. Reserving exactly 60 succeeds and leaves zero. Trying 70 fits the public limit but fails the private balance check. Trying 120 also exceeds the public limit. Both failures leave the same public status and preserve the balance. Choose **Customer** to see the remaining budget. Switch to **Public** to see which values stay private.

The four presets come from [Foundry tests](../../backend/contracts/test/ProgramEscrowV2.t.sol). Custom amounts run a six-decimal browser calculation. No encryption or wallet impersonation happens on this page. Run `npm run test:privacy` to check the [saved results](../../backend/packages/chain/privacy-v2.json) against fresh local executions. The access table always refers to the fixed 10-token case even when the interactive amount changes.

![A declined request in the privacy playground and the results of 24 role checks](images/playground.png)

The contract test verifies exact decrypted values and expects a specific permission error for each excluded wallet. The [message test](../../backend/scripts/privacy-v2.mjs) creates four disposable identities, checks the two intended recipients of each encrypted envelope, opens the signed report and attachment, and independently checks the suggested reward. It fails if an unrelated key can open either message. An outage cannot stand in for an access decision.

## Follow one award through V2

With the [full app prerequisites](../../README.md#run-the-full-app), Foundry and Chrome installed, run `npm run web:assets`, `npm run web:db` and `npm run test:web:v2`. Leave port 3099 free and unset `CIPHERBOUNTY_DATABASE_URL`. The test uses a disposable database and a separate copy of the app.

The [three browser sessions](../tests/v2-integration.test.mjs) exercise report encryption, review, a recommendation of 70, authorization, refusal, revision to 1, payout, opt-in earnings, remediation and joint publication. The small revision tests the same award through a successful claim. The customer chooses the revised amount.

The browser's signed consent and award ID enter a single [V2 execution in Foundry](../../backend/contracts/test/BrowserAwardV2.t.sol). The [test adapter](../tests/v2-chain.mjs) advances the observed state only when the actor and calldata agree with the recorded contract step. It checks eight operations and joins the confirmed payout to the submitted report. The researcher also opens and hides the reservation, payout and opt-in earnings. Each read must match the wallet and encrypted handle from that step. This is local integration evidence. RPC transport, wallet submission, SDK responses and block confirmations are simulated. The public transactions below cover separate runs.

## Where the evidence comes from

| Evidence | How to reproduce | What it establishes |
| --- | --- | --- |
| [Local V2 replay](../../backend/contracts/test/ProgramEscrowV2.t.sol) | `npm run demo:v2` | Runs the contract with the Foundry FHEVM simulator and compares the signed-result flow and wallet-readable amounts with the [fixture](../../backend/packages/chain/demo-v2.json). The walkthrough explains the offchain review around it. |
| [Access checks](../../backend/contracts/test/ProgramEscrowV2.t.sol) | `npm run test:contracts -- --match-contract ProgramEscrowV2Test -vv` | Exercises the inherited amount permissions as well as V2 opt-in earnings. An unrelated wallet cannot read rewards, and the researcher cannot open the budget. |
| [Wrapper integration](../../backend/contracts/fork/BscToken.t.sol) | `npm run test:fork` | Uses a local chain-97 fork with the deployed token contracts and simulated FHEVM. A separate `npm run test:relayer` obtains a fresh testnet SDK input proof and checks it against the verifier on a fork. |
| [Relay V2](../../backend/packages/chain/deployments/bsc-release.json) | `npm run testnet:verify:release` | Checks the registered escrow, bytecode, public transaction order and final state across 22 transactions. The live payout and refund succeeded. Relay has settled. |
| [Severity V3](../../backend/packages/chain/deployments/bsc-v3.json) | `npm run testnet:verify:v3` | Checks the build, 13 public transactions and the paid award. The customer's wallet sent the claim, so the researcher needed no gas. A script ran this program, not three browsers. |
| [Shortfall V3](../../backend/packages/chain/deployments/bsc-v3-shortfall.json) | `npm run testnet:verify:v3` | Checks 26 transactions: two awards in progress together, one refused reservation, a top-up, a retry, two payments and the refund after the review window. A script ran this program too. |
| [Sandbox V1](../../backend/packages/chain/deployments/bsc-web.json) | `npm run testnet:verify` and `npm run testnet:verify:web` | Checks the original payout and the subsequent live decline, revision and payout. These transactions belong to V1. |
| [Lab V1](../../backend/packages/chain/deployments/bsc-lab.json) | `npm run testnet:verify:lab` | Verifies the browser-created program and its independent history. |
| [Dashboard access](../tests/my-work.test.mjs) | `npm run test:web:roles` | Checks role selection, wallet changes, invitations and dashboard access with browser fixtures on port 3097. |
| [Three-party workflow](../tests/disclosure.test.mjs) | `npm run test:web:disclosure` | Exercises encryption, feedback and publication consent with three local browser sessions, a temporary database and simulated contract state. |
| [One V2 award](../tests/v2-integration.test.mjs) | `npm run test:web:v2` | Matches the three browser roles to the same Solidity execution through revision, payout and publication. |
| [Timing results](../../backend/docs/benchmarks.md) | `npm run benchmark` | Measures contention and local recovery. The optional live run separately times SDK preparation and reads existing Relay blocks. |

The [browser verifier](../../backend/server/demo.ts) checks a fixed list of transaction hashes, chain ID, confirmation depth, block hashes, escrow addresses, operation, award references and outcomes. Missing RPC data stays unavailable. A different result is flagged as a mismatch. It does not obtain private balances or rerun decryption. The local V2 rejection is a reproducible simulation. No new V2 rejection was broadcast for this walkthrough.

## Decryption permissions

| Data | Readers and timing |
| --- | --- |
| Report, severity and attachments | Author and assigned triager who received the encrypted envelope. A replacement needs a new key approval and the author's explicit re-sharing. Old copies cannot be recalled. |
| Feedback | Sending triager and author. |
| Suggested reward (V1 and V2) | Sending triager and customer. It does not set the final amount. |
| Reward per severity (V3) | Customer. The minimum per severity and the maximum reward are public. |
| Final severity (V3) | Nobody gets permission to decrypt it. The triager knows what they sent, and the customer can work it out from the amount unless two severities share one. |
| Available escrow balance | Customer through Zama permissions. |
| Reserved amount | Customer and, after a successful reservation, the designated researcher. |
| Actual payout | Customer and recipient. A zero transfer is retryable. V2 and V3 track partial transfers cumulatively. |
| Opt-in earnings | The recipient alone can read the total for that escrow. The inclusion transaction is public. |
| Public disclosure | Both parties approve the same text revision and then one publishes it. Editing the draft clears prior approvals. |

**Observable metadata.** Wallets, timing, award references, the maximum reward, V3's minimum per severity and status codes remain visible. So do the amounts in every mint, approval, wrap and unwrap. The API sees participant addresses, message sizes and workflow metadata. CipherBounty does not offer anonymity. Only publish synthetic data in this demo.

## What observers can work out

Encrypted amounts can still be narrowed down from public facts:

- **Wrapped minus unwrapped.** If the customer wraps tokens only for one program and unwraps the refund, the difference is the total paid. With one award, that is the exact reward. A researcher who unwraps a single reward publishes its amount.
- **Needs funds.** The reward is larger than the balance. Two different results at the same balance also show which award has the higher severity.
- **Proof of funds.** A proof that passes means that the rewards locked so far add up to no more than the deposits minus one Critical reward. If the public wraps show that the deposits are below twice the Critical minimum, a proof that passes after one locked reward shows that the finding wasn't Critical. A deposit of at least twice that minimum avoids this certainty.
- **Authorization.** `AwardAuthorized` shows that a valid finding exists and which wallet reported it, possibly before the fix ships.

## Try a new program

This optional exercise sends permanent transactions to BSC Testnet. It requires the [full local app](../../README.md#run-the-full-app), three separate browser profiles with disposable wallets and testnet gas. Keep each profile on the same application origin. Do not share private keys or backups.

1. **Customer** opens [Create program](http://127.0.0.1:3097/programs/new) and enters the triager address, minimum rewards of 0.25, 0.5, 1 and 3, and a maximum of 5. Select **Use a five-minute window for a test run**. Sign in, review the V3 deployment and deploy. Share the workspace link with the triager.
2. **Triager** opens the link, signs in with the assigned wallet and creates a report key in **Encryption**. Back it up. The customer checks the full fingerprint through a trusted channel and approves the key.
3. **Customer** mints, approves and wraps 5 USDCMock in **Funding** and grants the temporary operator permission. Enter rewards of 0.5, 1, 2 and 5 and a first deposit of 5, then open the program and finalize. The contract refuses the opening if a reward misses its minimum or the deposit can't cover one Critical reward. Revoke the operator permission when finished.
4. **Researcher** submits a synthetic report, backs up their key and signs the reward consent. **Triager** starts review, accepts the report, sets the final severity to High and finalizes the reservation. The contract locks 2 cUSDCMock. Nobody entered an amount for this report.
5. **Researcher** reveals the reward, claims it, finalizes and checks the payment. The customer can send the claim instead and pay its gas.
6. To see a shortfall, repeat step 4 with a second report and set it to Critical. The balance is 3 and the reward is 5, so the award shows **Needs funds** and the amount stays at 5. The customer wraps and deposits 2 more, finalizes, then selects **Try to lock reward** in **Rewards** and finalizes again.
7. **Optional closure** is permanent. Closing intake starts the settlement window. After the deadline the customer can refund only unreserved funds. Existing reservations remain payable.

For help with interrupted operations, read [recovery and mainnet readiness](../../backend/docs/readiness.md). For the recorded runs, see [transaction-by-transaction evidence](../../backend/docs/testnet.md).
