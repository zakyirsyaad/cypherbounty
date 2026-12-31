# Contracts and Zama client

The contract tests need [Foundry](https://getfoundry.sh/introduction/installation/). The tested versions are Node.js 22.23.5, Forge 1.7.1 and Solidity 0.8.30 with EVM Cancun. The first build needs network access to download the dependencies and compiler if they aren't available yet. Run npm commands from the repo root. To call `forge` directly, run `npm run forge:setup` after installing, then change to the `backend/` folder.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run testnet:verify
npm run testnet:verify:web
npm run testnet:verify:lab
npm run testnet:verify:release
```

`npm test` compiles the contracts, checks that the ABI and bytecode match, checks TypeScript types and Solidity formatting, then runs the local tests. After changing a contract, run `npm run abi` and review the [ABI](../packages/chain/src/abi.ts) and [deployment bytecode](../packages/chain/src/bytecode.ts). The four verification commands need network access and run without a wallet. They check receipts, pairs of operation events, roles and award status. The [receipt reader](../packages/chain/src/history.ts) tries a second RPC when an old receipt isn't available from the first.

| Command | What it checks |
| --- | --- |
| `npm run test:contracts` | [Foundry scenarios](../contracts/test/ProgramEscrow.t.sol) with a simulated FHEVM and local KMS signatures, including a fuzz test of two rewards and a refund. |
| `npm run test:client` | Amount conversion, EIP-712 consent, wallet changes, ACL and recovery of pending operations, with simulated SDK and RPC responses. |
| `npm run test:fork` | [Customer token flow](../contracts/fork/BscToken.t.sol) on a local BSC Testnet fork. Uses the token contracts from chain 97 and the FHEVM and KMS simulation from Zama Foundry. |
| `npm run test:relayer` | A [Node script](../scripts/check-zama.ts) creates a temporary account, encrypts 1.25 through the SDK with the testnet relayer, then tests the calldata and EIP-712 digest on a [fork with the original verifier](../contracts/relayer/InputProof.t.sol). The test stops while the deposit is pending. |
| `npm run deploy:dry` | [Deployment simulation](../contracts/script/Deploy.s.sol) with a synthetic customer and triager, a reward limit of 100 cUSDCMock and a two-day settlement window. The simulated address can't be used as a public deployment address. |

The last three commands need network access. None of the commands above broadcasts a transaction or needs a user's private key. If a public RPC returns `missing trie node`, retry on a fresh fork or replace the `bnb_smart_chain_testnet` endpoint in [foundry.toml](../foundry.toml) with a chain 97 archive RPC. Don't store URLs that contain credentials in Git.

## Rerun the V1 flow with local demo accounts

To manage a V2 program, use the [browser workflow](../../frontend/docs/web.md). The scripts in this section keep the original V1 flow.

Once the first demo is complete and `run.json` stores its verified status, rerunning the flow checks the receipts and the amount of the first reward transfer. Wallet balances and the budget can change with later app transactions. For a public check without wallet access, use the `verify` commands above.

Run only one process at a time. The `prepare` command creates three test accounts if they don't exist yet, reads the token configuration and checks gas. The accounts are stored locally in an unencrypted file in `~/.local/share/cipherbounty/bsc-testnet/`, outside Git. The directory uses mode 0700 and the account file 0600. Don't share the account file, use it on mainnet or send anything of value to these addresses.

```sh
npm run testnet:prepare
```

For a new demo, [add tBNB for gas](https://docs.bnbchain.org/bnb-smart-chain/developers/faucet/) to the customer address that the script prints. The script checks for an initial balance of at least 0.005 tBNB before it deploys. **The next three commands can broadcast transactions to chain 97** and resume earlier stages when needed.

```sh
npm run testnet:deploy
npm run testnet:fund
npm run testnet:claim
```

The `claim` command also sends gas from the customer account: 0.0001 tBNB for the triager and 0.0005 tBNB for the recipient. The script uses one escrow and one reward per local session. It saves each transaction hash to `run.json` in the account directory before broadcasting. A rerun checks the same receipt. If a hash can't be found yet, check the network and nonce before you act. Don't delete the history to repeat a transfer. If the relayer is delayed, rerun the command that stopped to continue the finalization. The public manifest still refers to the original demo.

## Run the V3 flow

```sh
npm run testnet:v3:check
```

The `check` command runs both V3 flows through `eth_simulateV1` on the latest BSC Testnet state. Encryption uses the testnet relayer and the real Zama input verifier. The wallets are created in memory, with no gas and no broadcast. A simulation has no KMS proof, so writes to storage slots stand in for the result of `finalize`. That means `check` doesn't prove finalization. It covers a program with one reward and a program that runs short of funds, through to the refund. On 27 December 2026 both passed with totals of 7,774,689 and 11,580,333 gas, not including finalization.

```sh
npm run testnet:v3:prepare
npm run testnet:v3:run
npm run testnet:v3:shortfall
```

The `prepare` command creates three test accounts in the V1 directory if they don't exist yet, then prints their addresses and balances. **The `run` and `shortfall` commands broadcast transactions to chain 97.** `run` goes from deployment to one `Paid` reward. `shortfall` uses another escrow and continues to the refund, including the wait for the five-minute window. The customer needs at least 0.003 tBNB. The recipient needs no gas because the customer sends the claim. Hashes are saved to `run-v3.json` or `run-v3-shortfall.json` before broadcasting, and a rerun resumes the same transactions.

The flow through the web app uses separate commands. Start the app on port 3097 and run `npm run web:db` first, then run each stage in order.

```sh
npm run testnet:v3:browser -- open
npm run testnet:v3:browser -- award
npm run testnet:v3:browser -- rotate
npm run testnet:v3:browser -- prove
npm run testnet:v3:browser -- unwrap
```

**These five stages also broadcast transactions to chain 97**, with a total limit of 0.02 tBNB. The script only signs calls with the contracts, recipients and token amounts of this test. It saves hashes and signed transactions to `run-v3-browser.json` before broadcasting. On a rerun, the script checks the receipts already recorded, rebroadcasts the same bytes if a transaction hasn't reached the chain, then continues with the next step.

## How funds move on BSC Testnet

The [Zama test asset](https://www.zama.org/post/zama-developer-program-mainnet-season-6-build-confidential-finance-on-bnb-chain) configuration uses [USDCMock](https://testnet.bscscan.com/address/0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC) and [cUSDCMock](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78). The script checks chain 97, the ERC-7984 interface, the symbol, six decimals, the underlying asset and the 1 to 1 rate. The customer becomes `owner` at deployment. The initial triager address, the limit per reward in base units, the settlement window in seconds and the public policy hash are set at deployment.

1. **Funding.** The customer gives the wrapper a USDCMock allowance, then calls `wrap`. On the cUSDCMock token, grant a short-lived `setOperator(escrow, expiry)` permission. Use `fund` and finalize the result. A direct transfer to the escrow address doesn't enter the program's ledger. The first positive deposit opens the program. Only the amount that moves is recorded.
2. **Consent.** Create a random 32-byte `awardId`, separate from the report ID. The recipient signs `awardConsentTypedData` with the ID, their address, a single-use nonce and a Unix deadline in seconds. The EIP-712 domain binds the signature to CipherBounty version 1, chain 97 and the escrow address. The triager sends `authorizeAward`. This consent binds the recipient to the reward, while the customer sets the amount.
3. **Reservation.** The customer calls `reserve` with an encrypted input. The contract checks for a positive amount, the reward limit and the available balance. A failed result becomes `NeedsRevision` without reducing the balance. After a success, the recipient gets decryption access to the reward amount.
4. **Claim.** The recipient calls `claim`. Check `Finalized` for that operation and `statusOf(awardId)` before showing `Paid`. A zero transfer returns the status to `Reserved`, so the claim can be retried. A partial transfer goes to `Reconcile`. V1 has no function that pays the remainder. V2 adds up the actual payments and transfers only the remainder when the recipient claims again.
5. **Closing.** The customer calls `closeIntake`. The triager and customer can still complete authorizations and reservations while the block time is less than `refundAfter`. From that point, the customer can withdraw the unallocated balance through `refundAvailable`. A partial refund leaves the difference for the next attempt. Rewards that are already reserved can still be claimed after `Settled`.

The fork scenario starts with 100 tokens. A deposit of 101 fails, a deposit of 100 succeeds, then a payment of 40 leaves 60. The second reservation, for 70, is refused. The customer revises the same award to 1. After the claim, the recipient has a total of 41 and the customer withdraws 59. The simulator uses the public amount of the underlying asset as an upper bound on the wrapper's supply before the fork, through `forkUnknown`. This test doesn't reveal the confidential supply or users' historical balances.

## What V3 changes

[ProgramEscrowV3](../contracts/src/ProgramEscrowV3.sol) uses the same getters, enum positions, event signatures and consent domain as V2. Its constructor adds four public minimums: Low, Medium, High and Critical. The contract accepts chains 97, 56 and 31337, but the app uses only 97. [Three V3 programs](testnet.md#cipherbounty-severity-v3) have run on BSC Testnet.

| Function | Caller and timing | Result |
| --- | --- | --- |
| `open(table, deposit, proof)` | Customer, Draft phase | Stores the reward table and the deposit. Succeeds only if every minimum is met, no reward is lower than the one before it, Critical doesn't exceed the limit, and the balance covers one Critical reward. |
| `fund(input, proof)` | Customer, from opening until the refund is complete | Adds to the balance. |
| `proveFunds()` | Customer, during the review window | Publishes one bit: whether the balance covers one Critical reward. |
| `authorizeAward(..., severity, proof)` | Triager, during the review window | Selects the reward from the two lowest bits of the severity and locks all of it or nothing. |
| `reserve(awardId)` | Customer, current triager, or the recipient while the triager who accepted the report is still assigned | Retries a reward with status `NeedsFunds`. |
| `claim(awardId)` | Anyone | Sends the reward to the recipient. |
| `finalize(id, result, proof)` | Anyone | Records the result. Several operations can be finalized in any order. |

`operationOf(awardId)` returns the pending operation for one reward. `operations(id)` returns 0 once the operation is finished or replaced. `fundsProven()` is true only if there has been no lock attempt or refund since the last proof and `unfundedAwards()` is zero. An authorized reward can't be cancelled. If the customer never funds a waiting reward, `unfundedAwards()` doesn't return to zero and that program's proof of funds can't become valid again. Changing this needs a new contract version. The [V3 client](../packages/chain/src/escrowV3.ts) provides `prepareOpening`, `prepareAward`, `prepareFunding`, `prepareFinalization` and `decryptAmounts`.

These are the FHE costs on the local simulator, measured by `test_HomomorphicCostStaysWithinProtocolLimits`. The test uses limits of 20,000,000 HCU per transaction and 5,000,000 sequential HCU. The `HCULimit` contract on BSC Testnet used the same two limits when read on 27 December 2026. A Forge test is one transaction, so the sequential value also counts the depth that earlier calls left on the same encrypted values. That is why it can be higher than the total.

| Function | HCU per transaction | Sequential HCU |
| --- | --- | --- |
| `open` | 2,695,160 | 962,064 |
| `authorizeAward` | 727,064 | 1,154,032 |
| `proveFunds` | 149,032 | 1,303,064 |
| `claim` | 1,041,160 | 1,195,032 |

## Connect the client

The [client](../packages/chain/src/escrow.ts) prepares calldata for the app. Create one instance per wallet and escrow, with two viem clients on chain 97. In the browser, use the built-in relayer. In Node, pass `relayer: node()` from `@zama-fhe/sdk/node`, as in the [integration test](../scripts/check-zama.ts). This example assumes that the customer's wallet is connected and that the customer has set the escrow as an operator on cUSDCMock.

```ts
import { createEscrow } from "./backend/packages/chain/src/index.ts"

const client = createEscrow({ escrow, publicClient, walletClient })
const funding = await client.prepareFunding("100")
// The app checks the account, asks for wallet approval and waits for the receipt.
// Once the transaction is sent, use the ID from its Requested event.
```

- `parseAmount("1.25")` returns `1_250_000n`. The client rejects more than six decimal places and doesn't round.
- `prepareReservation(awardId, "40")` prepares a reservation. Other functions such as `authorizeAward`, `claim` and `refundAvailable` are available through `programEscrowAbi`. Use `programEscrowV2Abi` for `nominateTriager`, `acceptTriage`, `recordReputation` and `reputation`.
- For every `fund`, `reserve`, `claim` and `refundAvailable`, save the ID from `Requested`. Check `readPending()` and match the ID, operation type and award. Call `prepareFinalization(id)` to get `finalize` calldata with the Zama proof. Anyone may send the finalization. The contract checks the signature against the stored result handle.
- If the relayer is late, continue finalizing the same ID. If someone else has already finalized it, read the latest event and status. Don't resend a transfer just because the page reloaded. A V1 or V2 escrow processes only one fund operation at a time. In V3 each award has its own operation.
- `decryptAmount(handle)` uses a wallet permit. The customer can read the available balance. The recipient can read the amount of their own reward after a successful reservation. Stop the client with `client.dispose()` when the account or network changes.

## Privacy and readiness limits

- [Public decryption](https://docs.zama.org/protocol/solidity-guides/confidential-smart-contracts/public-decryption.md) reveals only an operation's outcome code: 0 failed, 1 success, 2 partial. Addresses, random IDs, timing, the reward limit, status and wrapping activity remain observable. Don't put report titles, severity, URLs or personal data in calldata or events.
- The testnet coprocessor doesn't process events from a local fork. The public demo tests a deposit, a reservation and a claim through finalization and private reads. Relay also finalized a refund on testnet. Partial transfers and their retries are tested in the Foundry simulation. A pending operation can hold up funds if its proof isn't available. A V2 recipient has to claim the remainder explicitly.
- [OpenZeppelin Confidential Contracts](https://docs.openzeppelin.com/confidential-contracts/token) 0.5.3 declares a peer dependency on `@fhevm/solidity` 0.11.1. The project overrides it to 0.14.9 so that the BSC configuration and [Zama Foundry](https://docs.zama.org/protocol/solidity-guides/foundry/quickstart) are consistent. Retest the integration when you change versions. Forge warns about the use of `block.timestamp` for the consent deadline and settlement window. These limits use block time.
- The separation into stages and the test scenarios were inspired by [wearelazydev-smart-contract at 72b618a](https://github.com/wearelazydev/wearelazydev-smart-contract/tree/72b618a). The CipherBounty contracts and client are newly written. These contracts are meant for testing with simulated assets.
