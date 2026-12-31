# Hushbug login and dashboard verification

This check covers login, role changes and the local dashboards on BSC Testnet. The [user guide](web.md) explains how to open each role. The [implementation plan](superpowers/plans/2026-12-20-role-dashboards.md) records the design decisions.

## Results

This page records the run of 20 December 2026, before V3. The suites have changed since then.

The local production build, TypeScript, ESLint and `git diff --check` pass. All 153 tests in ten suites pass and none were skipped. Repeat runs of the same test count only once.

| Command | Passed |
| --- | ---: |
| `npm run test:web` | 31 |
| `npm run test:web:db` | 13 |
| `npm run test:web:roles` | 35 |
| `npm run test:web:browser` | 45 |
| `npm run test:web:lab` | 8 |
| `CB_VERIFY_LIVE=1 npm run test:web:guide` | 10 |
| `npm run test:web:release` | 8 |
| `npm run test:web:offline` | 1 |
| `npm run test:web:disclosure` | 1 |
| `npm run test:web:v2` | 1 |

## Tested flows

| Path | Interactions and results checked | Evidence you can run again |
| --- | --- | --- |
| Choose a role | Open Log in and check that the wallet options don't appear yet. Choose one of the three roles, connect Browser wallet, then match the URL and the dashboard menu. From a report link, check that Log in as Researcher opens the wallets for that role, that Choose another role still works and that the address stays intact. | [my-work](../tests/my-work.test.mjs) |
| Many programs | Choose Customer or Triager with two assignments. Open Lab, switch to the Sandbox, then return to Lab. Check the role, tab title and program address without an extra signature. | [lab](../tests/lab.test.mjs) |
| Old links | Choose Customer with a Triager wallet, reload, then check the recovery link. Open an invitation from the same workspace and check that the recipient can only review the assignment. | [my-work](../tests/my-work.test.mjs), [assignment-change](../tests/assignment-change.test.mjs) |
| Wallet session | Sign one local message, open Customer, Triager and Researcher, then Disconnect. Changing the role doesn't ask for a second signature. | [api](../tests/api.test.mjs) |
| Role limits | Test the owner wallet as a Researcher and the Triager wallet on the home page, catalog, menu, direct URLs and during a reload. Confirm that the Customer form stays closed if the session changes in another tab or a role change fails. | [my-work](../tests/my-work.test.mjs), [roles](../tests/roles.test.mjs) |
| Private API | Test all three roles on the Sandbox routes and on routes with an escrow address. Check program registration, access to reports, keys, decisions and transaction recording. Try to change the role after the session expires. | [api](../tests/api.test.mjs) |
| Access | Try another role's page, change the wallet, check an invitation that ended and reload after a triager change. The private tools disappear when the assignment ends. | [my-work](../tests/my-work.test.mjs), [assignment-change](../tests/assignment-change.test.mjs) |
| Customer | Open Funding, copy the invitation, open the triager settings, choose a report in Overview, fill in the allocation, go back to the report, and check the pending deposit, refund and payment history. | [customer-home](../tests/customer-home.test.mjs), [workflows](../tests/workflows.test.mjs) |
| Triager | Turn on encryption, open the inbox, choose a filter, start a review, check the history, separate the expired consents and lock the reports again. | [triage-home](../tests/triage-home.test.mjs) |
| Researcher | Choose Needs action, change the status filter, view Rewards and Private reputation, open Settings and Drafts, then restore access to local storage. | [research-home](../tests/research-home.test.mjs) |
| Approvals | Check the Customer text in two new messages. Load an old key approval. Combine an old and a new publication approval for the same revision. Check that a different digest is rejected. | [envelope](../tests/envelope.test.mjs), [lifecycle](../tests/lifecycle.test.mjs) |
| V2 | Restore a Researcher draft in read-only mode when the wallet becomes the Triager. Confirm that the content and attachments stay available without a send button. Also test report submission, review, reward revision, claim, private recording, fix confirmation and publication approval. | [v2-integration](../tests/v2-integration.test.mjs) |

The browser tests use Chrome with a local test wallet. The V2 flow uses a local Zama adapter and simulated transactions. The public tests read seven existing BSC Testnet transaction receipts. There were no new transactions, no deployment and no use of a personal wallet. Old approvals are only read to verify stored data.

An additional check outside the test count uses a [PostgreSQL recovery simulation](../../backend/scripts/benchmark-restore.mjs). All 20 restores kept the 128 synthetic reports and their history. Login sessions and signature challenges stay empty after a restore.

## Antislop check

The visual reference follows [Geist on Design Systems Surf](https://designsystems.surf/design-systems/vercel) and [Geist typography](https://vercel.com/geist/typography). The automated check uses [layout and axe](../tests/checks.mjs). The results apply to the screens and interactions tested in Chrome.

### Main requirements

- R-02 PASS. The new text in the login, navigation and dashboards was checked for em dashes.
- R-03 PASS. The page width checker tests element bounds and touch targets at 320 and 390 pixels. The program selector gets one full row.
- R-17 PASS. The report and authorization counts come from the status that the app reads. While the data is incomplete, numbers that aren't certain are hidden.
- R-18 PASS. The pages use the user's own work data and show no testimonials.
- R-23 PASS. The old logo stays. The three login destinations follow the product owner's request.
- R-24 PASS. The navigation tests open the My work, My reports, Rewards, program and invitation destinations.
- R-25 PASS. The axe checks on the dialogs, the login page and each role's panel include text contrast.
- R-26 PASS. The role choice changes the route, filters change the list and the Check assignments button reads the assignments again.
- R-27 PASS. A registry that fails shows Retry. A customer without a program gets Create program. A triager without an assignment can check for invitations. A queue that hasn't finished loading shows a loading status.
- R-28 PASS. Help appears for the specific wallet or assignment problem. The new pages contain no FAQ.
- R-32 PASS. Tab moves the focus, Enter opens an action and Escape closes the menu. The focus is visible as an outline and moves to the panel after the original button disappears.
- R-33 PASS. The components and CSS rules are written directly in the source files.
- R-34 PASS. The tests use the light and dark themes, including the phone menu and the dashboard views.
- R-35 PASS. The local production build was run. The interaction table above links the tested flows to the test code.
- R-36 PASS. The fee text separates login signatures from tBNB transactions. Privacy claims follow each role's access.
- R-37 PASS. The visual direction and intensity were set before the work started, with Geist and the app's current navigation as references.
- R-38 PASS. Test programs, examples and transaction data are kept apart. The sample data for checking interactions is in the tests.
- R-39 PASS. Links, buttons and selects use native elements with labels. The checker tests for one H1, the document language, title, alt text and 44-pixel targets on phones. The CSS respects reduced motion.
- R-40 PASS. The new pages use icons with fixed dimensions. Status text fills the work area while data loads. There are no additional hero images or external scripts.

### Visual purpose

- R-01 PASS. Neutral surfaces keep the focus on work that needs action.
- R-04 PASS. The wallet, copy and refresh icons follow actions that are already familiar in the app.
- R-06 PASS. Geist Sans is for navigation and instructions. Geist Mono helps people compare wallet addresses.
- R-07 PASS. A plain background keeps the data readable. A grid is used for responsive navigation.
- R-08 PASS. Chevrons mark the role links that open the next screen.
- R-09 PASS. A status marker shows whether the program accepts reports.
- R-10 PASS. Menus and panels use solid surfaces so the text behind them doesn't interfere.
- R-12 PASS. Borders separate the sections. An inset marker shows the active section.
- R-13 PASS. Emphasis relies on text contrast and lines, without glow effects.
- R-14 PASS. The three login rows have equal weight because they're parallel choices. The dashboard content fits each role's work.
- R-19 PASS. Short control transitions give hover and press feedback. Lists can be read immediately.
- R-22 PASS. The management views use rows of tasks and statuses. There are no additional illustrations.

### Intensity and rhythm

- PASS. ENERGY 1, RHYTHM 2, MOTION 1.
- PASS. Calm surfaces, the size difference between headings and data rows, and short visual changes match these settings.
- PASS. The focus of each screen is the role choice, a pending allocation, the review queue or a report follow-up.
- PASS. The space between groups separates program controls, navigation and task content.
- PASS. Green is used for positive status. Warnings keep the app's semantic colors.
- PASS. The program name, short address and active section marker repeat across the role views.
- PASS. The design references were set in the plan before the components were built.

### Consistency and quality

- C-1 PASS. The desktop side menu and the two-column grid on phones keep the main actions visible.
- C-2 PASS. The login, program choice and data recovery controls connect to app routes or operations.
- C-3 PASS. Each section contains tasks, statuses or decisions that matter to the chosen role.
- C-4 PASS. The tested cases include account changes, registry failures, blocked storage, keyboard navigation and small devices.
- C-5 PASS. The numbers shown come from reports, the registry or transactions. The limits of the simulation are noted above.
- R-05 PASS. The flow moves from the role choice to the work list and then to the details as needed.
- R-11 PASS. A 12-pixel radius groups the login choices. Navigation controls use 8 pixels and status markers have rounded corners.
- R-15 PASS. Actions name their goal, such as Open customer dashboard, Fund program and Check report key.
- R-16 PASS. The role descriptions use verbs that explain the task and its object.
- R-20 PASS. The key fingerprint, triager assignment and reward allocation are tied to the selected program.
- R-21 PASS. The initial theme follows the saved setting. Users can change the theme from the footer.
- R-29 PASS. The palette uses neutral surfaces, ink and lines with a positive status accent.
- R-30 PASS. The work structure follows Hushbug's needs with the app's own components.
- R-31 PASS. Headings show the role, aligned numbers make the queue easier to read, and spacing separates groups of work.
