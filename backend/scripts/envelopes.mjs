import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { keccak256, toHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { makeKey, openMessage, openReport, sealMessage, sealReport, unlock } from "../../frontend/src/lib/seal.ts";
import { parseEnvelope } from "../server/envelope.ts";
import { approvalStatement, keyStatement } from "../shared/program.ts";

export const roles = ["outsider", "owner", "triager", "researcher"];
const account = () => privateKeyToAccount(generatePrivateKey());

async function createIdentity(vault) {
  const wallet = account();
  const passphrase = randomBytes(24).toString("hex");
  const key = await unlock((await makeKey(passphrase)).privateKey, passphrase);
  const fingerprint = key.getFingerprint();
  const signature = await wallet.signMessage({ message: keyStatement(wallet.address, fingerprint, vault) });
  return { wallet, key, record: { wallet: wallet.address, fingerprint, signature, armor: key.toPublic().armor() } };
}

/** Successful reads verify contents and signature. A failed read alone cannot establish exclusion. */
async function readersOf(identities, ciphertext, expected, allowed, read) {
  const envelope = await parseEnvelope(ciphertext);
  assert.ok(envelope);
  const verified = [];
  for (const role of roles) {
    const { key } = identities[role];
    const keyId = (await key.getEncryptionKey()).getKeyID().toHex();
    const included = envelope.recipients.includes(keyId);
    assert.equal(included, allowed.includes(role));
    if (included) {
      assert.deepEqual(await read(key), expected);
      verified.push(role);
    } else await assert.rejects(read(key), /Could not verify/);
  }
  return verified;
}

/** Seal one synthetic report and the triager's note to the customer with disposable keys, then try every key on both. */
export async function envelopeReaders(version) {
  const vault = account().address;
  const identities = Object.fromEntries(await Promise.all(roles.map(async role => [role, await createIdentity(vault)])));
  const { owner, triager, researcher } = identities;
  const project = { address: vault, owner: owner.wallet.address, triager: triager.wallet.address,
    triagerEpoch: 1, version, scope: ["Claim confirmation"] };
  const reviewer = { ...triager.record,
    approval: await owner.wallet.signMessage({ message: approvalStatement(project, triager.record.fingerprint) }) };
  const id = randomUUID(), awardId = keccak256(toHex("synthetic award B"));
  const fields = { title: "Sample receipt", scope: project.scope[0], severity: "Low",
    description: "A synthetic confirmation.", expected: "Display the receipt.",
    files: [{ name: "receipt.txt", type: "text/plain", data: btoa("Synthetic test receipt") }] };
  const author = researcher.wallet.address;
  const report = { id, awardId, author, authorKey: researcher.record,
    ciphertext: await sealReport(id, awardId, author, fields, researcher.key, reviewer, project) };
  const body = version === 3 ? { kind: "brief", text: "Synthetic summary." } :
    { kind: "recommendation", amount: "10", severity: "Low", text: "Synthetic review." };
  const note = { kind: body.kind, sender: project.triager, recipient: project.owner, senderKey: reviewer, version: 1,
    ciphertext: await sealMessage(id, vault, project.triager, project.owner, 1, body, triager.key, owner.record) };
  return {
    report: await readersOf(identities, report.ciphertext, fields, ["triager", "researcher"],
      key => openReport(report, key, project)),
    note: await readersOf(identities, note.ciphertext, body, ["owner", "triager"],
      key => openMessage(id, vault, note, key)),
  };
}
