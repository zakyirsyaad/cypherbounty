# CipherBounty architecture

Each program has one escrow. The escrow address separates view sessions, report keys, policies, decryption permissions, reward consents and history. A SIWE session authenticates the wallet on the app's origin. Every private route checks the role and the wallet's place in the program and report again.

```mermaid
flowchart LR
  A[Researcher] --> B[Browser and wallet]
  T[Triager] --> B
  S[Customer] --> B
  B -->|SIWE, public keys, encrypted messages| API[Next.js API]
  API -->|Parameterized SQL| DB[(Local PostgreSQL)]
  API -->|Status and receipts| RPC[BSC Testnet 97 RPC]
  RPC -->|Confirmed logs| I[Indexer]
  I -->|Events and checkpoints| DB
  B -->|Signed transactions| V[ProgramEscrow V1, V2 or V3]
  B -->|Inputs and decryption permits| Z[Zama SDK and relayer]
  V -->|FHE operations and ACL| F[FHEVM]
  V -->|Confidential transfers| C[cUSDCMock]
  Z -->|Result proof for the caller| B
  B -->|Finalize with the proof| V
  API -->|Optional, repository and PR number| G[GitHub REST]
```

## Payment in V3

New programs use V3. The customer sets an encrypted reward table once, when the program opens. The triager sends an encrypted severity. The contract picks and locks the reward without a customer transaction.

```mermaid
sequenceDiagram
  participant S as Customer
  participant T as Triager
  participant R as Researcher
  participant E as Escrow V3
  participant Z as Zama
  S->>E: open (four rewards and a deposit, encrypted)
  S->>Z: Request the result proof
  S->>E: finalize opening
  Note over E: The public learns that each reward meets its minimum<br/>and that the deposit covers one Critical reward
  T->>E: authorizeAward (encrypted severity)
  Note over E: Pick the reward from the table, lock all of it or nothing
  T->>Z: Request the result proof
  T->>E: finalize reservation
  alt Balance too low
    Note over E: NeedsFunds
    S->>E: fund, then finalize deposit
    S->>E: reserve, then finalize reservation
  end
  R->>E: claim (anyone can send it)
  R->>Z: Request the result proof
  R->>E: finalize claim
```

The opening, deposit, funds proof and refund share one program slot. Each reward has its own operation, so locks and claims never wait for each other. The contract updates the balance and the locked amounts in the request transaction, so the finalizations are safe in any order.

## From report to payment in V2

```mermaid
sequenceDiagram
  participant R as Researcher
  participant API as Local API
  participant T as Triager
  participant S as Customer
  participant E as Escrow
  participant Z as Zama
  S->>E: Fund with an encrypted input
  S->>Z: Request the result proof
  S->>E: Finalize deposit
  T->>API: Signed public key
  S->>API: Approve the fingerprint and assignment
  R->>API: Encrypted report and attachments + EIP-712 consent
  API->>T: Envelope for the active triager
  T->>API: Review, decision, separate notes
  T->>E: Authorize the award with the researcher's consent
  S->>E: Reserve with an encrypted input
  S->>Z: Request the result proof
  S->>E: Finalize reservation
  R->>E: Claim
  R->>Z: Request the result proof
  R->>E: Finalize claim
  opt The researcher opts in
    R->>E: Record one verified payout
    R->>Z: Read the private total with a wallet permit
  end
  S->>E: Close intake
  Note over S,E: Wait until refundAfter
  S->>E: Refund the balance that isn't reserved
  S->>Z: Request the result proof
  S->>E: Finalize refund
```

## Decisions and funds

- A report's status follows `Submitted → In review → Accepted → Remediated → Closed`. From `In review`, the triager can also choose `Rejected` or `Duplicate`. The customer records the fix and the researcher confirms the closure. Each transition stores the revision and the history in one SQL statement. For imported data, the history starts at the known status.
- The right to funds follows `statusOf` in the escrow. An Accepted decision doesn't guarantee a reservation. Changes to remediation, disclosure and reputation don't touch the right to claim. In V1 and V2 each escrow has only one active fund operation. A caller can resume a finalization with a KMS proof for the same handle and operation number.
- The result of the token transfer decides how much moved. A zero result doesn't reduce what is owed. V2 counts partial payments cumulatively, and the next claim requests only the difference. The available balance excludes reserved amounts. After `refundAfter` no new reservations start, and earlier ones can still be claimed.
- V1 stays reproducible for the Sandbox and Lab. V2 stores the first triager in the policy commitment. The customer nominates a replacement, and the replacement accepts the role. The app checks the contract identity and the assignment at the latest block and at a block with three confirmations. If they differ, it holds back private access. Every change increases the assignment number and cancels the earlier key approval.
- The author chooses, per report, whether to share it again. The browser opens the author's own copy, checks the new key and signs a new envelope. The old triager can't fetch the report through the API. Files they already downloaded and earlier decrypted copies can stay on their device.
- V2 and V3 reputation is a private total per program, made of the payments the recipient chooses to count. The contract accepts each Paid reference once, adds up base units in a `euint128` and lets the recipient decrypt the sum. The chain shows the opt-in and the wallet. There is no leaderboard.

## Who can read what

| Artifact | Who can read the content | Metadata and limits |
| --- | --- | --- |
| Report and attachments | Researcher and the receiving triager | The API knows the wallet, time, size, random ID and status. File names are inside the ciphertext. |
| Feedback | Sending triager and researcher | One message per assignment. |
| Recommendation (V1, V2) | Sending triager and customer | Severity, suggested amount and reasons are encrypted. A suggestion never moves funds by itself. |
| Bug summary (V3) | Sending triager and customer | One message per assignment, only for an `Accepted` report. The interface waits until the severity has been sent, unless the researcher's consent expired or the review window ended. The server and the contract don't enforce this order. |
| Reward table (V3) | Customer | The minimum per severity and the maximum are public. |
| Final severity (V3) | Nobody | The contract gives nobody permission to decrypt it, not even the triager. The triager knows what they sent. The researcher can't check it. The customer can work it out from the amount, unless two severities share one reward. |
| GitHub evidence | The parties to the report | The public PR URL, SHA and merge time are stored as metadata. Verifying the merge doesn't prove that the fix is correct. |
| Disclosure draft | Researcher and customer | The API stores the ciphertext, the version number, a digest with a random salt inside the message, and the wallet approvals. |
| Published summary | Program visitors | The public endpoint returns only the text and the time. The approved text is sent when someone publishes it. |
| Available balance | Customer | Minting, approving, wrapping and unwrapping the ordinary token show the amounts. The wrapped amount minus what is unwrapped later reveals the total of the rewards. V3's proof of funds says that the balance covers one Critical reward, so the rewards locked so far add up to no more than the deposits minus one Critical reward. If the public wraps show that the deposits are below twice the Critical minimum, a proof that passes after one locked reward shows that the finding wasn't Critical. A deposit of at least twice that minimum avoids this certainty. A deposit equal to the wrapped amount reveals the balance. |
| Reserved amount | Customer, and the recipient once the reservation succeeds | The maximum reward and the reservation result are public. A failed reservation tells the public that the amount is above the balance. In V3, two different results at the same balance reveal which severity is higher. A reward that locks after a top-up lies between the old balance and the new one. |
| Transferred amount | Customer and recipient | The result code, action, addresses and time are public. |
| Private total per escrow | The researcher who opts in | The opt-in transaction is public. The customer can read each payout and add them up. |

Before it shows a message, the app checks that the message belongs to this escrow, report, sender, recipient and version. To publish, each party signs the digest of the same revision. A new revision removes the earlier approvals. When someone publishes, the server locks the row, checks both signatures and compares the digest with the submitted text. An approval can be withdrawn before publication.

## Trust limits

- In V3 the triager's decision locks money directly. A dishonest triager can use up the deposit. The deposit size, the maximum reward and the option to replace the triager limit the damage.
- In V2 and V3 the customer can appoint their own second wallet as triager. The contract can't detect it. Researchers need to judge who triages a program.
- A customer who leaves a reward in `NeedsFunds` until `refundAfter` can still withdraw the remaining funds. The reward can't be cancelled, so the program's proof of funds stays invalid until it is funded. After a triager change, only the customer or the new triager can retry the lock for an older reward that waits for funds.
- Tokens sent directly to the escrow aren't in its accounting and can't be withdrawn.

## Confirmed history

`npm run web:index` can be run again safely. The [indexer](../server/indexer.ts) processes at most 4,500 blocks per range and stores the position and hash of the last block. The event key is the chain, transaction hash and log index. Only a finalization event of a successful claim creates a payment reference. If the checkpoint hash changes, the indexer rebuilds the public projection for that program. It never writes report or key data.

The public status of one program takes about ten RPC calls, so the server shares it with all visitors for five seconds ([status.ts](../server/status.ts)). Before and after a transaction, the app reads the status with a session header. That read is always fresh and renews the shared copy. Every POST for the program removes the copy of its status and activity sync. Private routes don't use this copy, and they check the session before they read the chain.

The app processes one more range when someone opens the history. If the archive RPC is unavailable, the first page combines stored results with receipts it can verify and marks the data as incomplete. Use the [BNB Chain RPC list](https://docs.bnbchain.org/bnb-smart-chain/developers/json_rpc/json-rpc-endpoint/) to find an endpoint that keeps historical logs. The UI always checks the payment status through the contract.
