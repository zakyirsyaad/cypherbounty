import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { generateKey } from "openpgp";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { awardConsentTypedData } from "../../backend/packages/chain/src/input.ts";
import { policyHash } from "../../backend/shared/policy.ts";
import { approvalStatement, keyStatement } from "../../backend/shared/program.ts";
import { sealReport } from "../src/lib/seal.ts";
import { isolatedDatabase, rpcFor, testProgram } from "./isolated.mjs";

const word = () => "0x" + randomBytes(32).toString("hex");
const wallet = () => privateKeyToAccount(generatePrivateKey());

test("undecided reports are limited per researcher and per program", async t => {
  const db = await isolatedDatabase(t);
  const { storeVerifiedProgram } = await import("../../backend/server/programs.ts");
  const { register, approveKey, submit } = await import("../../backend/server/reports.ts");
  const [sponsor, triager, author, other] = Array.from({ length: 4 }, wallet);
  const vault = wallet().address;
  const policy = { version: 3, triager: triager.address, settlement: 300, cap: "40", minimums: ["1", "5", "10", "20"],
    title: "Intake test", description: "Synthetic fixtures.", rules: "Use synthetic data.", scope: ["Wallet"] };
  const project = testProgram({ ...policy, owner: sponsor.address, address: vault, deployHash: word(), firstBlock: "21",
    policyHash: policyHash(sponsor.address, policy), initialTriager: triager.address, triagerEpoch: 1 });
  await storeVerifiedProgram(project);
  async function enroll(account) {
    const { privateKey, publicKey } = await generateKey({ type: "curve25519", userIDs: [{ name: "Test" }], format: "object" });
    const fingerprint = publicKey.getFingerprint();
    const signature = await account.signMessage({ message: keyStatement(account.address, fingerprint, vault) });
    await register(account.address, { signature, armor: publicKey.armor() }, project);
    return { key: privateKey, fingerprint };
  }
  const { fingerprint } = await enroll(triager), writer = await enroll(author);
  await enroll(other);
  const { reviewer } = await (await approveKey(sponsor.address, { fingerprint,
    signature: await sponsor.signMessage({ message: approvalStatement(project, fingerprint) }) }, project)).json();

  const id = randomUUID(), awardId = word(), deadline = Math.floor(Date.now() / 1000) + 1800;
  const fields = { title: "Sample", description: "An example report.", expected: "Refresh.", scope: "Wallet", severity: "Low" };
  const payload = { id, ciphertext: await sealReport(id, awardId, author.address, fields, writer.key, reviewer, project),
    consent: { awardId, nonce: "1000", deadline, signature: await author.signTypedData(awardConsentTypedData(vault,
      { recipient: author.address, awardId, nonce: 1000n, deadline: BigInt(deadline) })) } };
  const send = () => submit(author.address, payload, project, rpcFor(project));
  const fill = (account, from, to, state = "Submitted", epoch = 1) => db.query(
    `INSERT INTO reports(id,vault,author,triager,ciphertext,award_id,consent_nonce,deadline,signature,state,review_epoch)
     SELECT gen_random_uuid(),$1,$2,$3,'fixture',$2||n,n::text,1,'fixture',$6,$7 FROM generate_series($4::int,$5::int) n`,
    [vault, account.address, triager.address, from, to, state, epoch]);
  const clear = () => db.query("DELETE FROM reports WHERE vault=$1", [vault]);

  await fill(author, 1, 10);
  await assert.rejects(send(), { status: 429, message: /10 reports waiting/ });
  // A decision frees a place.
  await db.query("UPDATE reports SET state='Rejected' WHERE vault=$1 AND consent_nonce='1'", [vault]);
  assert.equal((await send()).status, 201);
  // Sending the same report again is a retry, not another report.
  assert.equal((await send()).status, 200);

  await clear();
  await fill(other, 1, 500);
  await assert.rejects(send(), { status: 429, message: /too many reports waiting/ });
  await clear();
  await fill(other, 1, 499);
  await fill(other, 500, 600, "Duplicate");
  // The current triager can't decide on reports from before a triager change.
  await fill(other, 601, 700, "Submitted", 2);
  assert.equal((await send()).status, 201);
});
