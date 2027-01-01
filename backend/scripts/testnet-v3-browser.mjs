// Runs one V3 program through the app on port 3097, with real transactions on chain 97.
// Phases: open, award, rotate, prove, unwrap. A rerun first checks every recorded transaction, then skips those steps.
import { mkdirSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "@playwright/test";
import { erc20Abi, getAddress } from "viem";
import { parseAmount } from "../packages/chain/src/input.ts";
import { button, connect, injectWallet, link, origin } from "../../frontend/tests/browser.mjs";
import { deploymentData } from "../shared/deployment.ts";
import { confirmed, createWallets, loadBrowserRun, profile } from "./browser-wallet.mjs";
import { rpc, usdc } from "./bsc-demo.ts";
import { ensure } from "./testnet-steps.ts";
import { demoPolicy, rewards } from "./v3-demo.mjs";

const funding = "10";
// Differs from every reward, so the public amount gives none of them away.
const unwrapped = "0.4";
const proofAttempts = 10, proofDelay = 8_000;
const severities = ["Low", "Medium", "High", "Critical"];
const privateFields = /"(severity|amounts?|rewards?|table|deposit)":/;
const run = loadBrowserRun();
const { state, save, accounts } = run;
const wallets = createWallets(run);
const policy = { ...demoPolicy({
  title: "CipherBounty Browser",
  description: "A synthetic V3 program run through the web app. It stays open, and its second triager reviews new reports.",
  scope: ["CipherBounty web app on BSC Testnet"],
}, accounts.sponsor.address, accounts.triager.address), settlement: 86_400 };
const programPath = () => "/programs/" + state.vault;
const contexts = [];
const leaks = [];

async function until(check, message, timeout = 90_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await check()) return;
    await delay(250);
  }
  throw new Error("Timed out: " + message);
}

/** One persistent profile per wallet, because report keys and pending transactions live in the browser. */
async function open(role, path, login) {
  mkdirSync(profile(role), { recursive: true, mode: 0o700 });
  const context = await chromium.launchPersistentContext(profile(role), {
    channel: process.env.PLAYWRIGHT_CHANNEL ?? "chrome", viewport: { width: 1280, height: 900 }, reducedMotion: "reduce",
  });
  contexts.push(context);
  const page = context.pages()[0] ?? await context.newPage();
  page.setDefaultTimeout(45_000);
  page.on("pageerror", error => console.log(role, "page error:", error.message.slice(0, 160)));
  page.on("request", request => {
    if (request.method() !== "POST" || !request.url().startsWith(origin + "/api/")) return;
    const body = request.postData() ?? "";
    if (privateFields.test(body)) leaks.push(new URL(request.url()).pathname);
    if (request.url().endsWith(state.vault + "/reports")) {
      const { id, consent } = JSON.parse(body);
      state.reports = { ...state.reports, [page.reportName]: { id, awardId: consent.awardId } };
      save();
    }
  });
  await injectWallet(page, accounts[role].address, async (method, params) => {
    try { return await wallets.request(role, method, params); }
    catch (error) { console.log(role, "wallet refused:", error.message.split("\n")[0]); throw error; }
  }, 97, origin);
  await connect(page, path, origin, login);
  // A saved session skips the sign-in button, which otherwise appears shortly after the wallet connects.
  const signIn = button(page.locator("main"), "Sign in");
  if (await signIn.waitFor({ timeout: 6_000 }).then(() => true, () => false)) {
    await signIn.click();
    // The button label changes while the wallet signs, so wait for its panel to go.
    await page.getByRole("heading", { name: /^(Sign in|Confirm your wallet)/ }).waitFor({ state: "detached" });
  }
  return page;
}

/** Click, then require that the app sent exactly this call and reported its receipt. */
async function perform(page, role, name, call, action, { check, attempts = 1, message = / confirmed\./, mayRevert = false } = {}) {
  const alert = page.locator(".notice.tx[role=alert]"), unfinished = button(page, "Check receipt");
  // An interrupted run leaves the app waiting for a receipt, which blocks its other buttons.
  if (await unfinished.isVisible()) {
    await unfinished.click();
    await unfinished.waitFor({ state: "detached", timeout: 90_000 });
  }
  for (let attempt = 1; !state.transactions[name]; attempt++) {
    wallets.expect({ role, name, call, check });
    await action();
    await until(async () => state.transactions[name] || await alert.isVisible(), name);
    if (state.transactions[name]) break;
    console.log(name, "attempt", attempt, "-", (await alert.innerText()).split("\n")[0]);
    ensure(attempt < attempts, name + " was not sent");
    await delay(proofDelay);
  }
  const hash = state.transactions[name];
  if (mayRevert) await rpc.waitForTransactionReceipt({ hash, confirmations: 3, timeout: 90_000 });
  else await confirmed(hash);
  if (name === "deploy") return;
  await page.locator(".notice.tx[role=status]").filter({ has: page.locator(`a[href$="${hash}"]`) })
    .getByText(message).waitFor({ timeout: 90_000 });
}
const finalize = (page, role, name, label) => done(name) ? undefined :
  perform(page, role, name, "finalize", () => button(page, label).first().click(), { attempts: proofAttempts });
const done = name => !!state.transactions[name];

async function reveal(page, label, amount) {
  const balance = page.locator(".balance").filter({ hasText: label }).first();
  for (let attempt = 1; ; attempt++) {
    await button(balance, "Reveal " + label.toLowerCase()).click();
    try { return await balance.getByText(amount + " cUSDCMock", { exact: true }).waitFor({ timeout: 40_000 }); }
    catch (error) {
      console.log("Reveal", label, "attempt", attempt, "-", (await balance.innerText()).replaceAll("\n", " | ").slice(0, 200));
      if (attempt === 4) throw error;
      await delay(proofDelay);
    }
  }
}

/** The wallet balance includes rewards from other runs, so read it instead of expecting an amount. */
async function walletBalance(page) {
  const balance = page.locator(".balance").filter({ hasText: "Wallet balance" }).first();
  const amount = balance.getByText(/^[\d.]+ cUSDCMock$/);
  for (let attempt = 1; ; attempt++) {
    await button(balance, "Reveal wallet balance").click();
    if (await amount.waitFor({ timeout: 40_000 }).then(() => true, () => false)) break;
    ensure(attempt < 4, "Could not reveal the wallet balance");
    await delay(proofDelay);
  }
  return parseAmount((await amount.innerText()).split(" ")[0]);
}
const publicBalance = () => rpc.readContract({ address: usdc, abi: erc20Abi, functionName: "balanceOf",
  args: [accounts.recipient.address] });

async function reportKey(page, role) {
  const field = page.locator("[name=passphrase]"), choose = button(page, "Use a passphrase instead");
  await field.or(choose).waitFor();
  if (await choose.count()) await choose.click();
  await field.fill(state.passphrases[role]);
  const repeat = page.locator("[name=confirm]");
  const fresh = await repeat.count() > 0;
  if (fresh) await repeat.fill(state.passphrases[role]);
  await button(page, fresh ? "Create and sign key" : "Unlock key").click();
  await button(page, "Save backup").waitFor();
}

async function deploy(owner) {
  if (state.vault) return;
  if (done("deploy")) await button(owner, "Check deployment").click();
  else {
    const [low, medium, high, critical] = policy.minimums;
    const fields = { title: policy.title, description: policy.description, scope: policy.scope.join("\n"), rules: policy.rules,
      triager: policy.triager, low, medium, high, critical, settlement: "1" };
    for (const [name, value] of Object.entries(fields)) await owner.locator(`#program-form [name=${name}]`).fill(value);
    await owner.getByLabel("Maximum reward per report", { exact: true }).fill(policy.cap);
    await button(owner, "Review program").click();
    await perform(owner, "sponsor", "deploy", "deploy", () => button(owner, "Deploy program").click(), {
      check: tx => ensure(tx.data === deploymentData(accounts.sponsor.address, policy), "The app changed the program terms"),
    });
  }
  await owner.getByText("Program created", { exact: true }).waitFor({ timeout: 90_000 });
  state.vault = getAddress((await confirmed(state.transactions.deploy)).contractAddress);
  save();
  console.log("V3 escrow", state.vault);
}

async function fund(owner) {
  await button(owner, "Funding").click();
  if (!done("wrap")) {
    await button(owner, "Prepare test tokens").click();
    await owner.getByLabel("Test amount (USDCMock)").fill(funding);
    for (const [name, label] of [["mint", "Mint test tokens"], ["approve", "Approve wrap"], ["wrap", "Wrap tokens"]]) {
      if (!done(name)) await perform(owner, "sponsor", name, name, () => button(owner, label).click());
    }
  }
  if (!done("open")) {
    if (!done("operator")) {
      await perform(owner, "sponsor", "operator", "setOperator", () => button(owner, "Authorize").click());
    }
    for (const [i, name] of severities.entries()) {
      await owner.getByRole("textbox", { name: name + " reward", exact: true }).fill(rewards[i]);
    }
    await owner.getByRole("textbox", { name: "First deposit", exact: true }).fill(funding);
    await perform(owner, "sponsor", "open", "open", async () => {
      await button(owner, "Review opening").click();
      await button(owner, "Open program").click();
    });
  }
  if (!done("revoke")) await perform(owner, "sponsor", "revoke", "setOperator", () => button(owner, "Revoke").click());
  await finalize(owner, "sponsor", "finalizeOpen", "Finalize opening");
}

async function approveKey(owner) {
  await owner.goto(origin + programPath() + "/customer");
  await button(owner, "Triager").click();
  const approved = owner.getByText(/Triager key approved/);
  await until(async () => await approved.isVisible() || await button(owner, "Review key").isVisible(), "triager key");
  if (await approved.isVisible()) return;
  await button(owner, "Review key").click();
  await button(owner, "Approve key").click();
  await approved.waitFor();
}

async function submitReport(writer, name, report) {
  if (state.reports?.[name]?.submitted) return;
  await writer.goto(origin + programPath() + "/submit");
  await reportKey(writer, "recipient");
  await writer.locator("[name=title]").fill(report.title);
  await writer.locator("[name=scope]").selectOption(policy.scope[0]);
  await writer.locator("[name=severity]").selectOption(report.claimed);
  await writer.locator("textarea[name=description]").fill(report.description);
  await writer.locator("[name=expected]").fill(report.expected);
  await writer.getByRole("checkbox").check();
  writer.reportName = name;
  await button(writer, "Encrypt & submit").click();
  await writer.getByText("Report submitted", { exact: true }).waitFor();
  state.reports[name].submitted = true;
  save();
}

async function decide(reviewer, role, name, severity) {
  const suffix = name === "first" ? "" : "Second";
  if (done("finalizeReserve" + suffix)) return;
  await reviewer.goto(origin + programPath() + "/triage");
  await button(reviewer, "Report inbox").click();
  await reportKey(reviewer, role);
  await reviewer.locator("button.item").filter({ hasText: state.reports[name].id.slice(0, 8) }).click();
  if (!done("authorize" + suffix)) {
    // The review may already be at any of these steps.
    const chosen = reviewer.getByLabel("Final severity");
    await until(async () => {
      if (await chosen.isVisible()) return true;
      for (const label of ["Confirm acceptance", "Accept report", "Start review"]) {
        const next = button(reviewer, label);
        if (!await next.isVisible() || !await next.isEnabled()) continue;
        await next.click();
        break;
      }
      return false;
    }, "accept the " + name + " report");
    await chosen.selectOption(severity);
    await perform(reviewer, role, "authorize" + suffix, "authorizeAward", async () => {
      await button(reviewer, "Review severity").click();
      await button(reviewer, "Set severity and lock reward").click();
    });
  }
  await finalize(reviewer, role, "finalizeReserve" + suffix, "Finalize reservation");
}

async function collect(writer, name, amount) {
  const suffix = name === "first" ? "" : "Second";
  if (done("finalizeClaim" + suffix)) return;
  await writer.goto(origin + programPath() + "/rewards#report-" + state.reports[name].id);
  if (!done("claim" + suffix)) {
    await reveal(writer, "Reserved reward", amount);
    await perform(writer, "recipient", "claim" + suffix, "claim", () => button(writer, "Claim reward").click());
  }
  await finalize(writer, "recipient", "finalizeClaim" + suffix, "Finalize claim");
  await reveal(writer, "Transferred reward", amount);
}

const phases = {
  async open() {
    const owner = await open("sponsor", state.vault ? programPath() + "/customer" : "/programs/new", "Customer");
    await deploy(owner);
    await owner.goto(origin + programPath() + "/customer");
    await fund(owner);
    await owner.getByText(/available balance covers one Critical reward/).waitFor();
    await wallets.fundGas("recipientGas", "recipient");
  },
  async award() {
    const reviewer = await open("triager", programPath() + "/triage", "Triager");
    await button(reviewer, "Report inbox").click();
    await reportKey(reviewer, "triager");
    await approveKey(await open("sponsor", programPath() + "/customer", "Customer"));
    const writer = await open("recipient", programPath() + "/submit", "Researcher");
    await submitReport(writer, "first", { title: "Synthetic balance label", claimed: "Medium",
      description: "Synthetic report. The balance label in the test app updates late.", expected: "The label shows the latest balance." });
    await decide(reviewer, "triager", "first", "High");
    await collect(writer, "first", rewards[2]);
  },
  async rotate() {
    const owner = await open("sponsor", programPath() + "/customer", "Customer");
    await button(owner, "Triager").click();
    if (!done("nominate")) {
      await owner.getByLabel("New triager wallet").fill(accounts.successor.address);
      await perform(owner, "sponsor", "nominate", "nominateTriager", async () => {
        await button(owner, "Review nomination").click();
        await button(owner, "Nominate triager").click();
      });
    }
    await wallets.fundGas("successorGas", "successor");
    await confirmed(state.transactions.successorGas);
    const successor = await open("successor", programPath() + (done("accept") ? "/triage" : "/workspace"), "Triager");
    if (!done("accept")) {
      await perform(successor, "successor", "accept", "acceptTriage", () => button(successor, "Accept triager role").click());
    }
    await successor.goto(origin + programPath() + "/triage");
    await button(successor, "Report inbox").click();
    await reportKey(successor, "successor");
    await approveKey(owner);
    const writer = await open("recipient", programPath() + "/submit", "Researcher");
    await submitReport(writer, "second", { title: "Synthetic receipt link", claimed: "Low",
      description: "Synthetic report. The receipt link in the test app opens the wrong tab.", expected: "The link opens the matching receipt." });
    await decide(successor, "successor", "second", "Medium");
    await collect(writer, "second", rewards[1]);
  },
  async prove() {
    const owner = await open("sponsor", programPath() + "/customer", "Customer");
    await button(owner, "Funding").click();
    if (!done("proveFunds")) await perform(owner, "sponsor", "proveFunds", "proveFunds", async () => {
      await button(owner, "Prove funds").click();
      await button(owner, "Publish result").click();
    });
    await finalize(owner, "sponsor", "finalizeProof", "Finalize funds proof");
    await owner.getByText(/available balance covers one Critical reward/).waitFor();
    await reveal(owner, "Available balance", "7");
  },
  async unwrap() {
    if (state.unwrapped) return console.log("Already unwrapped", state.unwrapped);
    await wallets.fundGas("unwrapGas", "recipient");
    await confirmed(state.transactions.unwrapGas);
    const writer = await open("recipient", programPath() + "/rewards", "Researcher");
    if (!state.beforeUnwrap) {
      state.beforeUnwrap = { encrypted: String(await walletBalance(writer)), public: String(await publicBalance()) };
      save();
    }
    if (!done("unwrap")) await perform(writer, "recipient", "unwrap", "unwrap", async () => {
      const show = button(writer, "Convert to USDCMock");
      if (await show.isVisible()) await show.click();
      await writer.locator("[name=convert]").fill(unwrapped);
      await button(writer, "Review conversion").click();
      await button(writer, "Convert publicly").click();
    }, { message: /^Conversion requested\./ });
    // If someone else finishes it first, this transaction reverts and the app has to say that the tokens arrived.
    await perform(writer, "recipient", "finalizeUnwrap", "finalizeUnwrap",
      () => button(writer, "Finish conversion").click({ timeout: 120_000 }),
      { attempts: proofAttempts, message: /The USDCMock is in your wallet\.$/, mayRevert: true });
    console.log("The app says:", await writer.locator(".notice.tx[role=status]").innerText());
    if (process.env.CB_SHOTS) await writer.screenshot({ path: process.env.CB_SHOTS + "/unwrap-finished.png" });
    await writer.reload();
    const before = state.beforeUnwrap, amount = parseAmount(unwrapped);
    ensure(await publicBalance() === BigInt(before.public) + amount, "The wallet did not receive the USDCMock");
    ensure(await walletBalance(writer) === BigInt(before.encrypted) - amount, "The encrypted balance did not fall by the same amount");
    ensure(!await writer.getByText("Conversion waiting").isVisible(), "The finished conversion is still listed");
    state.unwrapped = unwrapped;
    save();
    console.log("Unwrapped", unwrapped, "cUSDCMock. Both balances match.");
  },
};

const phase = process.argv[2];
try {
  ensure(process.argv.length === 3 && Object.hasOwn(phases, phase), "Use open, award, rotate, prove or unwrap");
  ensure(await rpc.getChainId() === 97, "Expected BSC Testnet");
  await wallets.recover();
  await phases[phase]();
  ensure(leaks.length === 0, "The server received a private field: " + leaks);
  console.log("Phase", phase, "complete");
} catch (error) {
  console.error(error instanceof Error ? error.message.split("\n").slice(0, 3).join(" ").slice(0, 400) : "Browser run failed");
  for (const [i, context] of contexts.entries()) {
    const file = process.env.CB_SHOTS && process.env.CB_SHOTS + "/failure-" + phase + "-" + i + ".png";
    if (file) await context.pages()[0]?.screenshot({ path: file, fullPage: true }).catch(() => {});
  }
  process.exitCode = 1;
} finally {
  for (const context of contexts) await context.close().catch(() => {});
}
process.exit(process.exitCode ?? 0);
