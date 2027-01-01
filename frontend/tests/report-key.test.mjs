import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFileSync } from "node:fs";
import { hexToString, isAddressEqual } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { button, connect, injectWallet, launch, origin } from "./browser.mjs";
import { accessible, layout, screenshot } from "./checks.mjs";

const { vault, accounts } = JSON.parse(readFileSync("backend/packages/chain/deployments/bsc-testnet.json", "utf8"));
let browser;
before(async () => { browser = await launch(); });
after(async () => { await browser?.close(); });

/** The submit page of the Sandbox with a registry in memory. `sign` can change what the wallet answers. */
async function researcher(t, { width = 1280, sign } = {}) {
  const author = privateKeyToAccount(generatePrivateKey());
  const context = await browser.newContext({ viewport: { width, height: 860 }, reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const signed = [], answers = [], sent = [];
  let own = null;
  await injectWallet(page, author.address, async (method, [hex, from]) => {
    assert.equal(method, "personal_sign");
    assert.ok(isAddressEqual(from, author.address));
    const message = hexToString(hex);
    signed.push(message);
    const answer = sign ? await sign(author, message, signed.length) : await author.signMessage({ message });
    answers.push(answer);
    return answer;
  });
  page.on("request", request => sent.push(request.url() + " " + (request.postData() ?? "")));
  await page.route(origin + "/api/auth/session", r => r.fulfill({ json: { wallet: author.address, role: "researcher" } }));
  await page.route(origin + "/api/program", r => r.fulfill({ json: { phase: "Open", keyRegistered: true } }));
  await page.route(origin + "/api/keys", r => {
    if (r.request().method() === "POST") {
      const data = r.request().postDataJSON();
      assert.deepEqual(Object.keys(data).sort(), ["armor", "signature"]);
      own = { ...data, wallet: author.address, fingerprint: signed.at(-1).split("Fingerprint ")[1] };
    }
    return r.fulfill({ json: { own, reviewer: { wallet: accounts.triager } } });
  });
  await connect(page, "/submit");
  const storage = "cipherbounty:pgp:" + vault + ":" + author.address;
  return { page, author, signed, answers, sent, storage, replaceKey: fingerprint => { own = { ...own, fingerprint }; }, stored: () => page.evaluate(name => localStorage.getItem(name), storage) };
}
const title = page => page.getByLabel("Title", { exact: true });
const isLock = message => message.startsWith("Open my Hushbug report key.");

test("a wallet creates, opens and restores a report key without a passphrase", async t => {
  const { page, signed, answers, sent, storage, stored } = await researcher(t);
  const create = button(page, "Create key with wallet");
  await create.waitFor();
  assert.equal(await page.locator("[name=passphrase]").count(), 0);
  await layout(page);
  await accessible(page);
  await screenshot(page, "report-key-wallet");
  await create.click();
  await title(page).waitFor();
  await page.getByText(/You need this wallet and the backup file together/).waitFor();
  assert.deepEqual(signed.map(isLock), [true, true, false]);
  assert.equal(signed[0], signed[1]);
  assert.ok(signed[2].startsWith("Register my Hushbug report encryption key."));
  const lock = signed[0].split("Key ")[1];
  assert.ok((await stored()).includes(lock));

  const waiting = page.waitForEvent("download");
  await button(page, "Save backup").click();
  const backup = await (await waiting).path();

  await page.reload();
  await button(page, "Unlock with wallet").click();
  await title(page).waitFor();
  assert.equal(signed.length, 4);
  assert.equal(signed[3], signed[0]);

  await page.evaluate(name => localStorage.removeItem(name), storage);
  await page.reload();
  await button(page, "Restore key").waitFor();
  assert.equal(await page.locator("[name=passphrase]").count(), 0);
  await page.locator("[name=backup]").setInputFiles(backup);
  await page.getByText("Your wallet locked this key. Sign one message to open it.").waitFor();
  await layout(page);
  await button(page, "Restore key").click();
  await title(page).waitFor();
  assert.equal(signed[4], signed[0]);
  // The server gets the public key and the registration. What opens the key stays in the browser.
  for (const request of sent) for (const secret of [lock, answers[0]]) assert.ok(!request.includes(secret), "Key secret in " + request.slice(0, 80));
});

test("a wallet whose signatures change falls back to a passphrase made for the user", async t => {
  // Two valid signatures for the same message, as some shared-custody wallets give.
  const { page, signed, stored } = await researcher(t, { width: 390, sign: (author, message, count) =>
    author.signMessage({ message: isLock(message) ? message + count : message }) });
  await button(page, "Create key with wallet").click();
  await page.getByRole("alert").filter({ hasText: "This wallet can’t lock a report key" }).waitFor();
  assert.equal(signed.length, 2);
  assert.equal(await stored(), null);
  assert.equal(await button(page, "Use my wallet instead").count(), 0);
  await button(page, "Make one for me").click();
  const passphrase = await page.locator("[name=passphrase]").inputValue();
  assert.match(passphrase, /^(\w{5}-){4}\w{5}$/);
  assert.equal(await page.locator("[name=confirm]").count(), 0);
  await layout(page);
  await accessible(page);
  await screenshot(page, "report-key-passphrase");
  await button(page, "Create and sign key").click();
  await title(page).waitFor();
  assert.equal(signed.length, 3);
  await page.reload();
  await page.locator("[name=passphrase]").fill(passphrase);
  await button(page, "Unlock key").click();
  await title(page).waitFor();
  assert.equal(signed.length, 3);
});

test("a declined signature keeps the key, and two signatures finish the registration", async t => {
  const { page, signed, stored } = await researcher(t, { sign: (author, message, count) => {
    if (count === 1 || count === 4) throw Error("User rejected signature");
    return author.signMessage({ message });
  } });
  await button(page, "Create key with wallet").click();
  await page.getByText(/wallet declined/).waitFor();
  assert.equal(await stored(), null);
  await button(page, "Create key with wallet").click();
  await page.getByText("Finish key registration").waitFor();
  const kept = await stored();
  await page.reload();
  await page.getByText(/Two signatures in your wallet open and register it/).waitFor();
  await layout(page);
  await button(page, "Sign and register key").click();
  await title(page).waitFor();
  assert.deepEqual(signed.slice(4).map(isLock), [true, false]);
  assert.equal(await stored(), kept);
});

test("a wallet key from another wallet does not open", async t => {
  const { page, storage } = await researcher(t);
  await button(page, "Create key with wallet").click();
  await title(page).waitFor();
  // A changed lock ID stands in for a file that belongs to another wallet.
  await page.evaluate(name => localStorage.setItem(name, localStorage.getItem(name).replace(/(wallet lock 1 )[0-9a-f]{32}/, "$1" + "0".repeat(32))), storage);
  await page.reload();
  await button(page, "Unlock with wallet").click();
  await page.getByText(/signature didn’t open the key/).waitFor();
  assert.equal(await title(page).count(), 0);
});

test("a key that is not the registered one is refused before the wallet is asked", async t => {
  const { page, signed, replaceKey } = await researcher(t);
  await button(page, "Create key with wallet").click();
  await title(page).waitFor();
  // The same wallet registered another key from a second device.
  replaceKey("f".repeat(40));
  await page.reload();
  await button(page, "Unlock with wallet").click();
  await page.getByText(/not the key you registered/).waitFor();
  assert.equal(signed.length, 3);
});
