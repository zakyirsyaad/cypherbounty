import assert from "node:assert/strict";
import test from "node:test";
import { readKey, readPrivateKey } from "openpgp";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { makeKey, unlock } from "../src/lib/seal.ts";
import { lockSecret, lockStatement, lockWith, newLock, suggestPassphrase, walletLock } from "../src/lib/wallet-lock.ts";

const account = privateKeyToAccount(generatePrivateKey());
const vault = "0xA2cefB955364b91a5dd725B53aD9d98bc0D02ceD";
const sign = async (lock, signer = account, escrow = vault) =>
  lockSecret(await signer.signMessage({ message: lockStatement(signer.address, escrow, lock) }));

test("a wallet opens its own report key again, and the lock stays out of the public key", async () => {
  const lock = newLock(), armor = lockWith((await makeKey(await sign(lock))).privateKey, lock);
  assert.equal(walletLock(armor), lock);
  assert.equal((await readPrivateKey({ armoredKey: armor })).isDecrypted(), false);
  const key = await unlock(armor, await sign(walletLock(armor)));
  assert.ok(key.isDecrypted());
  assert.ok(!key.toPublic().armor().includes(lock));
  assert.equal((await readKey({ armoredKey: key.toPublic().armor() })).getFingerprint(), key.getFingerprint());
  // A backup that passed through an editor or another key tool still opens.
  for (const edited of [armor.replace(/\r?\n/g, "\r\n"), armor.replace("\n", "\nVersion: Another tool\n"),
    "\n" + armor.replace(lock, lock + "  ")]) {
    assert.equal(walletLock(edited), lock);
    assert.ok(await unlock(edited, await sign(walletLock(edited))));
  }
});

test("another wallet, program or key gives a different secret", async () => {
  const lock = newLock(), armor = lockWith((await makeKey(await sign(lock))).privateKey, lock);
  const other = privateKeyToAccount(generatePrivateKey());
  for (const secret of [await sign(lock, other), await sign(newLock()),
    await sign(lock, account, "0xc62C1e5Fd314F804B7F11f3efFf32cd1c2c9f9CF")]) await assert.rejects(unlock(armor, secret));
});

// Keys that are already locked need exactly this text and this secret. Add a new lock version instead of changing them.
test("the signed text and the secret never change", () => {
  const lock = "00112233445566778899aabbccddeeff";
  assert.equal(lockStatement("0x1111111111111111111111111111111111111111", vault.toLowerCase(), lock), [
    "Open my Hushbug report key.", "",
    "Sign this only in Hushbug. The signature opens the key file on your device. It costs no gas.", "",
    "BSC Testnet (97)", "Escrow " + vault, "Account 0x1111111111111111111111111111111111111111", "Key " + lock,
  ].join("\n"));
  const signature = "0x" + "ab".repeat(32) + "cd".repeat(32);
  assert.equal(lockSecret(signature + "1b"), "2f41a9197cbdb669ed56ebcc678cc0a2ac3af19b77cd5d257720fb48b1488872");
  // Wallets write the last byte as 0 or 1, or as 27 or 28.
  assert.equal(lockSecret(signature.toUpperCase().replace("0X", "0x") + "00"), lockSecret(signature + "1b"));
});

test("a signature that is not from a plain wallet account cannot lock a key", () => {
  for (const signature of ["0x", "0x" + "ab".repeat(64), "0x" + "ab".repeat(200)]) {
    assert.equal(lockSecret(signature), undefined);
  }
});

test("keys with a passphrase are not mistaken for wallet keys", async () => {
  const { privateKey } = await makeKey("a long enough passphrase");
  assert.equal(walletLock(privateKey), undefined);
  assert.equal(walletLock(privateKey.replace("\n", "\nComment: Hushbug wallet lock 2 " + newLock() + "\n")), undefined);
  assert.equal(walletLock(null), undefined);
});

test("suggested passphrases are long, readable and never repeat", () => {
  const made = Array.from({ length: 200 }, suggestPassphrase);
  assert.equal(new Set(made).size, 200);
  for (const text of made) assert.match(text, /^[a-hj-km-np-z2-9]{5}(-[a-hj-km-np-z2-9]{5}){4}$/);
});
