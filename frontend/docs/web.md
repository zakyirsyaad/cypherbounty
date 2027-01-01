# Run Hushbug for a demo

## See the results without a wallet

1. Follow the [local setup](../../README.md#run-the-full-app). The [home page](http://127.0.0.1:3097/), [guided demo](http://127.0.0.1:3097/demo), [playground](http://127.0.0.1:3097/demo/playground) and example catalog work without PostgreSQL. For the live registry and the workspaces, run `npm run web:db`. PostgreSQL uses a private Unix socket in `~/.local/share/cipherbounty/web-db` on port 5497. The script applies the [migrations](../../backend/db/migrations) in order and can be run again.
2. Choose [Browse programs](http://127.0.0.1:3097/programs) at the top right, or directly on the home page on a phone. Search for a program by name, address or scope. When the registry is available, use **Version** to filter V1, V2 or V3 and **Sort by → Highest reward** to compare the limit per reward in cUSDCMock. The catalog checks up to eight escrows per page. **My programs** shows the programs that the active wallet manages.
3. Open **CipherBounty Relay** after `npm run web:seed:release`. **Overview** shows the customer and the triager change. **Rules** contains the policy commitment. **Onchain activity** links the result of each operation to BscScan. Check the two deposits, the triager change, the claim marked **Paid** and the refund.
4. The seed restores public metadata only. Reports and offchain approvals from another installation stay in that installation. To watch the review flow run automatically without buying tokens, run `npm run test:web:disclosure` after a production build. The test uses three browsers, a temporary local server on 3098, synthetic identities, a separate PostgreSQL database and simulated escrow status.

**Open** means the program is ready for reports. If the customer hasn't funded the escrow, the triager hasn't registered a key, or the customer hasn't approved the key, the program page explains who needs to act. Choose **Check again** to load the latest status. The older Sandbox needs only funding and a triager key.

Choose **Open only** to check the whole catalog for readiness, including programs on later pages. If some checks fail, choose **Retry** before you conclude that a program is closed. The URL stores the search, version, sort order, page and detail tab. Don't type private information into the public search.

## Log in by role

1. On the home page, choose **Log in** or open [**Log in as**](http://127.0.0.1:3097/login).
2. Choose **Researcher**, **Customer** or **Triager**. The wallet list appears only after you choose a role.
3. Choose a wallet on BSC Testnet, then click **Sign in** to sign the login message without gas. The right to manage a program follows the wallet address registered in the escrow.

If you open a form or a report link first, the page already knows its role: **Log in as Researcher** (or Customer, or Triager) opens the wallets directly and keeps you on that page. You can select **Choose another role** before you connect a wallet. [`/workspace`](http://127.0.0.1:3097/workspace) and [`/work`](http://127.0.0.1:3097/work) serve several roles, so they still ask with **Choose role**. The same tab can restore the connection after a reload. **Disconnect** clears the saved choice.

| Role and login link | Dashboard | Tasks |
| --- | --- | --- |
| [Researcher](http://127.0.0.1:3097/login/researcher) | [`/dashboard`](http://127.0.0.1:3097/dashboard) | Continue drafts, follow reports across programs and claim rewards. |
| [Customer](http://127.0.0.1:3097/login/customer) | [`/customer`](http://127.0.0.1:3097/customer) for the Sandbox or `/programs/{vault}/customer` | Create programs, fund the escrow, approve the triager key and set rewards. |
| [Triager](http://127.0.0.1:3097/login/triager) | [`/triage`](http://127.0.0.1:3097/triage) for the Sandbox or `/programs/{vault}/triage` | Open **Report inbox**, review reports and authorize the reward recipient. |

Replace `{vault}` with the escrow address. The **Customer** is the program owner (`owner`), called the sponsor in the [contract comments](../../backend/contracts/src/ProgramEscrowV2.sol#L11). New messages that approve a triager key or a publication use the name Customer. The app still verifies older stored approvals that use the name Sponsor.

After you create a program, choose **Open customer dashboard**. **Program setup** lists what is done, what you can do now and what waits for the triager. The list goes away once researchers can submit reports. The link from **Copy workspace link** still opens the invitation that matches the receiving wallet's assignment.

The **My work** menu and [`/work`](http://127.0.0.1:3097/work) follow the active role. Researchers go straight to the report dashboard. Customers see their own programs. Triagers see their assignments and invitations. If only one program matches, the app opens it directly.

To change roles with the same wallet, choose **My work** → **Choose another role**. While the session is valid, you only pick the new role, without a second signature. A link to another role's page asks for confirmation before it shows the content. If the role changes in another tab, check the active role before you continue.

The links [`/workspace`](http://127.0.0.1:3097/workspace) and `/programs/{vault}/workspace` still work for triager invitations and old links. Only a Triager can accept an invitation, and only from the invited wallet. Choosing a role in the app doesn't change the assignment in the escrow. Check the program's name and short address before you continue.

On the researcher dashboard, five dots beside each report show how far it is: sent, in review, accepted, reward locked and paid. Choose a report ID to open its details, **Renew consent** to renew the permission or **Claim reward** to review the claim. From the report or reward page of one program, choose **All my programs** to go back.

To test the role choice, the **My work** menu and the three dashboards with simulated wallets, run `npm run test:web:roles` while the app runs on port 3097.

### If you can't log in

If a phone browser doesn't detect a wallet, choose **Copy page link** and paste the link into the wallet app's built-in browser. The link contains only the page address. Drafts, the session, the report ID in the URL fragment and key files don't move with it. The local address `127.0.0.1` opens only on the device that runs the app.

Match the full site address, including `http://` and the port, with the tab you have open. The login message is valid for five minutes and needs no gas. If a request is still waiting, finish or cancel it in the wallet before you try again. If the session isn't saved, check the cookie permission for that address. Use the same address throughout the test, because `localhost` and `127.0.0.1` have separate sessions.

If **No programs yet** appears, choose **Create program** or connect the program owner's wallet. If **No triage assignments** appears, check which wallet was invited, then choose **Check assignments**. If **No assignment for this wallet** appears, open **My work** to choose another program, or connect the assigned wallet.

## Create your own program

If the guest draft and the wallet draft differ, pick a version in **Choose a draft**. Both are stored separately in this tab. **Review program** marks every field that has a problem and moves the focus to the first one to fix. If the registry is unavailable, keep filling in the draft and wait for the connection to recover before you deploy. Use **Check gas balance** to check your tBNB on chain 97. A cUSDCMock balance can't pay for gas.

Prepare **three separate testnet wallets** for the customer, triager and researcher. Use separate browser profiles so their cookies don't replace each other. Give each wallet tBNB for the gas of its own transactions. Use the origin `http://127.0.0.1:3097` throughout. SIWE, key approval, reward consent, disclosure signatures and decryption permits need no gas.

1. The **Customer** opens [Create program](http://127.0.0.1:3097/programs/new) and enters the name, the description, up to 12 scope items, the rules, the triager wallet, the minimum rewards for Low, Medium, High and Critical, and the limit per reward with up to six decimal places. All of these fields are public. The actual rewards are set when the program opens and stay encrypted. Choose 1 to 365 days or **Use a five-minute window for a test run**. When you turn the test option off, the previous number of days comes back. The count starts when intake closes.
2. Connect a wallet, choose **Sign in**, then **Review program**. Check chain 97, the addresses, the limits and the estimated gas fee. **Deploy program** creates a new V3 escrow in the `Draft` phase. The API waits for three confirmations and checks the CREATE transaction, code, token, roles and [policy commitment](../../backend/shared/policy.ts). Keep the policy text in the database, because the contract records only a hash.
3. The **Customer** chooses **Copy workspace link** and shares it with the triager. The **Triager** opens the link, signs in, creates a report key in **Encryption** and chooses **Save backup**. Choose **Copy fingerprint** and give the full fingerprint to the customer through a trusted channel. Store the backup file. If you chose a passphrase, keep it somewhere else.
4. The **Customer** matches the address and the full fingerprint in **Review key** → **Approve key**. In V2, this approval applies to the escrow and the current assignment. The customer key is optional for opening a program. In **Funding**, choose **Set up customer key** (V3) to receive bug summaries, or **Set up recommendation key** (V1, V2) to receive reward recommendations. The same key is used to approve a disclosure.
5. The **Customer** opens the program in **Funding**. Enter the reward for all four levels and the first deposit, then choose **Review opening** → **Open program** → **Finalize opening**. The contract checks that each reward meets its minimum, that the rewards don't decrease from Low to Critical, and that the deposit is enough for one Critical reward. If one of these checks fails, no tokens move and you can send the form again. Rewards can't be changed after the program opens. A V2 program opens with its first positive deposit. The report form is ready once the triager key is approved too. On the program dashboard, **My reports** and **Rewards**, check the **Program** selector so that you have the right escrow address.

## Deposits, top-ups and refunds

In **Funding** → **Prepare test tokens**, enter an amount of USDCMock, for example `5`. **Mint test tokens** adds only what your balance is missing. If you already have 2 tokens, you need to mint 3 more. Choose **Approve wrap**, then **Wrap tokens**. Each step has its own confirmation. The UI limit is 10 tokens per transaction. If an older allowance differs, choose **Clear allowance** or use the amount that is already approved. The amounts in these three steps are public. Wrap more than you plan to deposit, so the program balance can't be guessed from the wrapped amount. The app warns you again before you sign a deposit that equals what you just wrapped. If you revealed your wallet balance, it also warns you when you deposit all of it. If you already have cUSDCMock, go straight to the authorization step.

Choose **Authorize** to give the escrow operator permission for cUSDCMock for 30 minutes. Enter `3`, then choose **Review deposit** → **Deposit funds**. Wait for the confirmation and complete **Finalize deposit** with the Zama proof. Check **Available balance** → **Reveal**. Repeat with `2` for a top-up, and remove the operator permission with **Revoke** when you're done. A direct transfer to the escrow isn't added to the available balance.

In **Settings** → **Review closure**, check the program name, the settlement window and the number of accepted reports without a confirmed reservation. **Review rewards** opens the allocations. If the number isn't known yet, check again before you continue. **Close intake** permanently stops new reports. In V1 and V2, deposits stop too. In V3, the customer can still add funds until the refund is complete, so a reward that waits for funds can still be paid.

The deadline appears with its time zone and a countdown. Block time decides when reservations close and when **Review refund** can be used. After the deadline, **Accept without reward** only records the triager's decision. The refund request sends the available balance back to the customer, and **Finalize refund** settles the program. Rewards that are already reserved can still be claimed.

## Payments in V3

1. The **Triager** chooses **Accept report** → **Confirm acceptance**, then **Final severity** → **Review severity** → **Set severity and lock reward**. The browser encrypts the choice. The contract picks the reward from the encrypted table and locks it right away. The severity can't be changed after it's sent. The triager can then choose **Write bug summary** → **Send summary** to tell the customer what to fix. If the reward isn't locked yet, the app warns that the customer will learn about the bug first.
2. Anyone chooses **Finalize reservation** once the proof is available. The status becomes **Reserved**, or **Needs funds** if the balance is too low. The reward is never reduced.
3. For **Needs funds**, the customer adds funds, then chooses **Rewards** → **Try to lock reward**. **Reward to fund** → **Reveal** shows the amount needed. The current triager can also try to lock it. The researcher can try too, as long as the triager hasn't changed. After that the button is hidden, because the app can't read whether the old or the new triager accepted the report.
4. The **Researcher** chooses **Claim reward** → **Finalize claim**. The customer can also choose **Send reward to researcher** and pay the gas. The contract sends the tokens only to the researcher's wallet.

Each reward has its own proof, so several rewards and one customer operation can run at the same time. Overview shows **Proof of funds**. The status **Not current** means that since the last proof a reward was locked or is still waiting for funds. The customer renews it through **Funding** → **Prove funds** → **Publish result**. The dialog explains what a passed or failed proof tells everyone.

## Convert cUSDCMock to USDCMock

In **Rewards**, choose **Convert to USDCMock**, enter an amount, then choose **Review conversion** → **Convert publicly** → **Finish conversion**. Anyone can finish a conversion, but the tokens always go to your wallet. If someone else is first, the app tells you so. **This amount is public.** If you convert exactly one reward, people can find out what that reward was worth. If the bug isn't fixed yet, wait. An unfinished request is stored in this browser and appears again after a page reload. Don't clear the browser data before the conversion is finished. If the balance is too low, no tokens move.

## Report and pay in V1 and V2

The parts below about drafts, keys and sending reports also apply to V3.

**My reports** → **Resume draft** shows the local draft with the times it was saved and expires. After intake closes, the draft's owner can still unlock the key, check the attachments, download them or delete the draft. New submissions are locked.

In V3, **Reviews** → **Read note** shows the bug summary. In V1 and V2, open the triager's recommendation in **Reviews** and choose **Use suggested amount** to copy the amount into that report's reservation. You can open **Available balance** from **Rewards**. The selection and the temporary amount stay in memory while you switch tabs on the customer dashboard. Locking the report key, changing the wallet, leaving the program or reloading the page clears the temporary amount. Check the recipient in **Review reservation**.

Before you sign, check the reward limit and the reservation window. The consent allows the triager to name a wallet for one award. The customer decides the amount. The status **Eligible** means that the recipient is authorized, **Reserved** means that the escrow has set the funds aside, and **Paid** means that the transfer is confirmed. An accepted report doesn't guarantee payment.

Follow the five payment steps on the reward page. While an operation is pending, the app checks for the proof of the public result without signing a transaction. Choose **Finalize** once the proof is available. The wallet that finalizes pays the gas. If another operation blocks the claim, wait for its owner to finish it, then choose **Refresh**. The time on the screen counts from when the tab started watching that operation. The Relay comparison figure comes from one payment. After a reload, check the pending receipt before you send another action.

The report form stores an encrypted draft with its attachments in this browser, separately for each program and wallet. Wait for **Draft saved** before you close the tab. A draft expires 24 hours after the last save and is removed when the app or the draft is opened again. The key backup file doesn't move the draft to another device. To continue after **Lock** or after the session ends, use the same wallet and choose **Unlock key**. If the triager changed, check the recipient again and approve the change before you send.

Choose **Remove evidence** to remove an attachment that causes a problem, or **Discard draft** → **Delete draft** to delete the draft. After the submission succeeds, choose **View my reports** on the receipt. Match the short ID and unlock the key to read that report right away. The label **Needs action** marks a consent that needs renewal or a triager change.

| Who | Action | What to check |
| --- | --- | --- |
| Researcher | **Submit report** → **Sign in** → create and back up a key → fill in a synthetic report → **Encrypt & submit** | **Create key with wallet** asks for three signatures: one locks the key, the same one again checks that the wallet repeats it, and the last registers the public key. **Use a passphrase instead** locks it with a passphrase. For the report, the wallet signs an EIP-712 consent for one recipient and one award for 30 days. |
| Researcher | **My reports** → **Unlock key** → open the report | The content and the file names are decrypted only in the browser. **Lock** closes the view and releases the key from the component. |
| Triager | **Report inbox** → open the report → **Start review** → **Write feedback** | Only the author and the triager who sent it can read the feedback. **Confirm rejection** or **Confirm duplicate** ends the review without a reward. Check the report or choose **Cancel** before a final decision. |
| Triager (V1, V2) | **Accept report** → **Confirm acceptance** → **Recommend a reward** → **Authorize reward** | The encrypted recommendation for the customer is separate from the feedback. Check the recipient before you authorize it on chain. |
| Customer (V1, V2) | **Reviews** → **Read note** → **Review reward** → enter the amount → **Review reservation** → **Reserve reward** → **Finalize reservation** | Check the program, report ID, amount and full recipient address before you sign. If the status becomes **Needs revision**, correct the amount for the same award. **Show all rewards** goes back to the full list. |
| Researcher | **Rewards** → **Reveal** on the reserved reward → **Claim reward** → **Finalize claim** | Wait for **Paid**. Check the actual transfer and the token balance, each with its own decryption permit. |
| Researcher | **Add to private reputation** → **Include payout** | V2 and V3. This choice is permanent and visible to the public. **Private earnings** adds up the selected payouts in this escrow. Only the recipient wallet can open the total. |

Safe example data for a demo is a report about a synthetic confirmation label that hasn't changed after a page reload. Attach up to three non-empty files, 2 MiB in total. The accepted formats are PNG, JPEG, TXT, PDF, WebM and MP4. The file names and contents are inside the encrypted message. Don't open downloads that you don't trust.

## Change the triager

The customer chooses **Triager**, enters the new wallet and confirms **Review nomination** → **Nominate triager**. The customer can cancel the nomination until it's accepted. The new wallet opens **My work** → **Triager invitation** → **Accept triager role**. After three confirmations, the old assignment ends.

The new triager sets up a key and the customer repeats the fingerprint approval. For each older report that may be handed over, the author opens **My reports** → **Share with new triager**. Check the replacement address and choose **Re-encrypt and share**. The old API access is closed. Copies that were already downloaded can't be taken back. This step applies to V2 and V3. V1 uses a fixed triager.

## Confirm the fix and publish

Feedback, recommendations, bug summaries and public summaries that you're editing are stored encrypted in this tab for up to 24 hours. Save to the server or send before you close the tab. If the other party saves a new version, choose **Read latest revision** to compare the text. **Keep my text** keeps your local text so you can edit it. **Use latest revision** asks for confirmation before it discards your local edits. Saving a new version needs new approvals.

1. From **Reviews**, the customer can include a public PR URL in the form `https://github.com/owner/repository/pull/123` when they choose **Mark remediated**. The server checks the merge status, repository, number, time and commit through GitHub. The link is optional and stored as metadata. The author needs to check the fix themselves.
2. The author opens the report, checks the fix, then chooses **Confirm fix and close**. The status of the fix and the status of the reward are separate.
3. After `Remediated` or `Closed`, the author or the customer can choose **Draft summary**. Write a summary of 20 to 3,000 characters. Remove personal information, technical details, amounts and private links. Check **Public preview**, then choose **Save encrypted draft**.
4. Each party opens **Read encrypted draft** and chooses **Sign approval** on the same revision. Choosing **Edit summary** and saving a new revision removes both approvals. **Withdraw approval** is available before publication. Use **Sync review** to get the latest changes.
5. After two signatures, either party chooses **Review publication** → **Publish summary**. The local overview shows only the summary text and the publication time. The app doesn't post anything to social media.

## Recovery

| Situation | What to do |
| --- | --- |
| The deployment was already sent | Use **Check deployment** from the same wallet and origin. If needed, enter the original transaction hash. Don't deploy again just because the confirmation is slow. |
| The transaction doesn't appear yet | Check the hash on BscScan and choose **Check receipt**. If the transaction was sped up or cancelled, choose **Sped up or cancelled?** and enter the confirmed replacement hash. The app checks the sender and the nonce. If neither provider can verify the nonce of the old hash, the action stays locked to prevent a double submission. **Retry saving link** only repeats recording the receipt. |
| The consent expired | Before authorization, use **Renew consent in My reports** from Rewards. The customer doesn't get the author's private deadline, nonce or signature through the reward list. |
| The Zama proof is late | Check the operation number. Continue **Finalize** for the same ID once the relayer is ready. Anyone can bring a valid proof. If someone else already finalized it, refresh the status. |
| The claim transfer is zero or partial | A zero value returns the status to `Reserved`. In `Reconcile`, V2 and V3 offer **Claim remaining reward** for the rest. V1 has no function that pays the rest. |
| The consent expired | Choose **Renew expired consent** in **My reports** while the review window is still open and the award isn't authorized yet. |
| The connection dropped during submission | Open **My reports** → **Resume draft** with the same wallet and browser. Unlock the key so the app can check the submission ID. If the report was already received, the receipt appears. If not, use **Retry submission** with the same ID and consent while they're still valid. Don't delete the draft before you know the submission status. |
| The wallet can't lock a report key | Some smart accounts and shared-custody wallets sign the same message differently each time. Choose a passphrase, or **Make one for me**. |
| The key registration was interrupted | Choose **Sign and register key** with the same wallet, or enter the same passphrase if you chose one. **Start over** checks the registration and the local draft before it offers to delete a key that isn't registered. |
| The local key is lost | Choose **Use backup** or **Restore key**. Check the wallet and the program, then choose the `.asc` file. The app asks for the wallet signature or the passphrase that locked it. The server doesn't hold a recovery key. |
| You're asked for a decryption signature again | A decryption permit is stored only in the tab's memory, for at most one day and for one wallet. A reload, **Disconnect** or an ended session removes it. |
| The history is partial | Choose **Refresh** or run `npm run web:index`. If needed, use an RPC with the full log history through `CIPHERBOUNTY_LOG_RPC`. A program that isn't confirmed yet keeps the private workspace locked. |

## Application API

Program routes use the prefix `/api/programs/{vault}`. The Sandbox also answers on the short prefix `/api`. A private session needs an HttpOnly cookie, a matching `x-cb-account` and, for POST, a valid origin. Regular JSON is limited to 75,000 bytes. An authenticated submit or handoff with `x-cb-envelope: large` accepts up to 4,400,000 bytes and a ciphertext of at most 4,200,000 ASCII characters. [Operations](../../backend/docs/operations.md#limits) lists the request and report limits.

| Route | Purpose |
| --- | --- |
| `POST /api/auth/nonce`, `POST /api/auth/verify`, `GET /api/auth/session`, `POST /api/auth/logout` | Send `signature` and `role` during SIWE verification. The one-hour session stores the wallet and the active role. Older sessions without a role need a new login after migration 005. |
| `POST /api/auth/role` | Send `role` as `researcher`, `customer` or `triager`. Changing the role keeps the session's expiry time. |
| `GET /api/programs`, `POST /api/programs` | Public catalog, and deployment registration by the customer |
| `GET /api/dashboard` | Summary of the author's reports across programs after login, without content, amounts, keys or signatures. The reward reference is sent only after the report is accepted. |
| `GET /api/programs/{vault}` | Confirmed snapshot of the escrow and roles. Without a session, the answer can be up to five seconds old. |
| `GET /api/demo/receipts`, `GET /api/demo/access` | Checks of a fixed set of testnet receipts and of the decryption permissions for one reward, without a wallet |
| `GET /activity?page=0`, `POST /receipts` | At most 20 events per page, the `X-CB-Activity-More` or `X-CB-Activity-Partial` header, and verification of transaction pointers |
| `GET /keys`, `POST /keys`, `POST /keys/approve` | Public keys and fingerprint approval. The researcher uses `GET /keys?view=own` to restore a local draft after accepting a new assignment. Only the public key of that wallet is sent. |
| `POST /reports`, `GET /reports?view=mine` | Submission, and the author's own metadata |
| `GET /reports?view=inbox`, `GET /reports/{id}?view=inbox` | Metadata for the current triager and the ciphertext of one report. The author uses `view=mine` for its details. |
| `GET /reports?view=funding`, `GET /reports?view=rewards` | Metadata of eligible reports for the customer and the researcher. The UI reads the reward status from the contract. |
| `GET /reports/{id}/context` | History, notes for the caller, merge evidence and drafts, according to access rights |
| `POST /reports/{id}/decision`, `/consent`, `/handoff`, `/note` | Decision, new consent, re-sharing and notes |
| `POST /reports/{id}/remediate`, `/close`, `/disclosure` | Fix handling and disclosure revisions |
| `GET /disclosures` | The program's approved and published summaries |
