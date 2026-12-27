import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { test } from "node:test";
import { generateKey } from "openpgp";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { awardConsentTypedData } from "../../backend/packages/chain/src/input.ts";
import { policyHash } from "../../backend/shared/policy.ts";
import { approvalStatement, keyStatement } from "../../backend/shared/program.ts";
import { openMessage, sealMessage, sealReport } from "../src/lib/seal.ts";
import { isolatedDatabase, rpcFor, testProgram } from "./isolated.mjs";

const word = () => "0x" + randomBytes(32).toString("hex");
const wallet = () => privateKeyToAccount(generatePrivateKey());

test("in V3 the customer can read the triager's bug summary, and nobody else can", async t => {
  const db = await isolatedDatabase(t);
  const { storeVerifiedProgram } = await import("../../backend/server/programs.ts");
  const { register, approveKey, submit, updateReport } = await import("../../backend/server/reports.ts");
  const { addNote, caseContext, resolveCase } = await import("../../backend/server/lifecycle.ts");
  const [sponsor, triager, author] = Array.from({ length: 3 }, wallet);
  const vault = wallet().address;
  const policy = { version: 3, triager: triager.address, settlement: 300, cap: "40", minimums: ["1", "5", "10", "20"],
    title: "V3 summary test", description: "Synthetic fixtures.", rules: "Use synthetic data.", scope: ["Wallet"] };
  const project = testProgram({ ...policy, owner: sponsor.address, address: vault, deployHash: word(), firstBlock: "21",
    policyHash: policyHash(sponsor.address, policy), initialTriager: triager.address, triagerEpoch: 1 });
  await storeVerifiedProgram(project);
  async function enroll(account) {
    const { privateKey, publicKey } = await generateKey({ type: "curve25519", userIDs: [{ name: "Test" }], format: "object" });
    const fingerprint = publicKey.getFingerprint();
    const signature = await account.signMessage({ message: keyStatement(account.address, fingerprint, vault) });
    await register(account.address, { signature, armor: publicKey.armor() }, project);
    return { key: privateKey, record: { signature, armor: publicKey.armor(), fingerprint, wallet: account.address } };
  }
  const reviewer = await enroll(triager), writer = await enroll(author), customer = await enroll(sponsor);
  const { fingerprint } = reviewer.record;
  const approved = await (await approveKey(sponsor.address, { fingerprint,
    signature: await sponsor.signMessage({ message: approvalStatement(project, fingerprint) }) }, project)).json();
  const id = randomUUID(), awardId = word(), deadline = Math.floor(Date.now() / 1000) + 1800;
  const fields = { title: "Private sample title", description: "An example report.", expected: "Refresh the page.",
    scope: "Wallet", severity: "Low" };
  await submit(author.address, { id,
    ciphertext: await sealReport(id, awardId, author.address, fields, writer.key, approved.reviewer, project),
    consent: { awardId, nonce: "1", deadline, signature: await author.signTypedData(awardConsentTypedData(vault,
      { recipient: author.address, awardId, nonce: 1n, deadline: BigInt(deadline) })) } }, project, rpcFor(project));

  const context = async (account, role) => (await caseContext(account.address, project, id, role)).json();
  const decide = (state, revision) => updateReport(triager.address, id, "decision", { state, revision }, project, rpcFor(project));
  const note = async (body, to, from = triager) => addNote(from.address, project, id, { kind: body.kind,
    ciphertext: await sealMessage(id, vault, triager.address, to.wallet, 1, body, reviewer.key, to) });
  const brief = { kind: "brief", text: "The balance label reads a stale value. Refresh it after each deposit." };

  await decide("In review", 1);
  await assert.rejects(note(brief, customer.record), { status: 409 }, "not before the report is accepted");
  await assert.rejects(context(sponsor, "customer"), { status: 404 });
  await decide("Accepted", 2);
  await assert.rejects(note({ kind: "recommendation", text: "Internal.", severity: "Medium", amount: "1" }, customer.record),
    { name: "ZodError" }, "V3 has no reward recommendation");
  await assert.rejects(note(brief, writer.record), { status: 400 }, "sealed for the wrong reader");
  await assert.rejects(note(brief, customer.record, sponsor), { status: 403 });
  await note(brief, customer.record);
  await assert.rejects(note(brief, customer.record), { status: 409 }, "sent once per assignment");

  const [forCustomer, forTriager, forAuthor] = await Promise.all([
    context(sponsor, "customer"), context(triager, "triager"), context(author, "researcher")]);
  assert.deepEqual([forCustomer.notes.length, forTriager.notes.length, forAuthor.notes.length], [1, 1, 0]);
  const [sealed] = forCustomer.notes;
  assert.deepEqual(await openMessage(id, vault, sealed, customer.key), brief);
  assert.deepEqual(await openMessage(id, vault, sealed, reviewer.key), brief);
  await assert.rejects(openMessage(id, vault, sealed, writer.key), /Could not verify/);
  assert.ok(!JSON.stringify((await db.query("SELECT * FROM report_notes")).rows).includes("stale value"));

  // Every migration runs again on each start, also after a summary is stored.
  await promisify(execFile)("bash", ["backend/scripts/web-db.sh"]);
  assert.equal((await context(sponsor, "customer")).notes.length, 1);
  await resolveCase(sponsor.address, project, id, "remediate", { revision: 3 });
  assert.equal((await context(sponsor, "customer")).events.at(-1).state, "Remediated");
});

test("a V2 triager still recommends a reward and cannot send a V3 summary", async () => {
  const { noteKinds } = await import("../../backend/shared/correspondence.ts");
  assert.deepEqual([1, 2, 3].map(version => noteKinds({ version })),
    [["feedback", "recommendation"], ["feedback", "recommendation"], ["feedback", "brief"]]);
});
