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

  const deadline = Math.floor(Date.now() / 1000) + 1800;
  const fields = { title: "Sample", description: "An example report.", expected: "Refresh.", scope: "Wallet", severity: "Low" };
  async function prepare(nonce) {
    const id = randomUUID(), awardId = word();
    return { id, ciphertext: await sealReport(id, awardId, author.address, fields, writer.key, reviewer, project),
      consent: { awardId, nonce, deadline, signature: await author.signTypedData(awardConsentTypedData(vault,
        { recipient: author.address, awardId, nonce: BigInt(nonce), deadline: BigInt(deadline) })) } };
  }
  const payload = await prepare("1000");
  const send = (data = payload, rpc = rpcFor(project)) => submit(author.address, data, project, rpc);
  // Holds every submission at its first chain read, after the early count, until all have arrived.
  function together(...payloads) {
    const { promise, resolve } = Promise.withResolvers();
    let arrived = 0;
    const rpc = rpcFor(project), read = rpc.readContract;
    const held = { ...rpc, readContract: async call => {
      if (call.functionName === "nonceUsed" && ++arrived === payloads.length) resolve();
      if (call.functionName === "nonceUsed") await promise;
      return read(call);
    } };
    return Promise.allSettled(payloads.map(data => send(data, held)));
  }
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

  // Reports sent at the same moment can't share the last place.
  await clear();
  await db.query("DELETE FROM request_windows");
  await fill(author, 1, 9);
  const results = await together(payload, await prepare("1001"), await prepare("1002"));
  assert.deepEqual(results.map(r => r.value?.status ?? r.reason.status).sort(), [201, 429, 429]);
  // Two copies of one report are still a retry, even in the last place.
  await clear();
  await db.query("DELETE FROM request_windows");
  await fill(author, 1, 9);
  assert.deepEqual((await together(payload, payload)).map(r => r.value?.status).sort(), [200, 201]);
});
