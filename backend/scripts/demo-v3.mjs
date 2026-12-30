// Records what the V3 contract did with synthetic values, for the guided demo and the playground.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { envelopeReaders, roles } from "./envelopes.mjs";

const reserving = 2, needsFunds = 3, reserved = 4, paid = 6;
const steps = ["deposit", "pendingStatus", "whilePending", "first", "afterFirst", "second", "waitingStatus", "whileWaiting", "afterTopUp", "locked",
  "reservedStatus", "remaining", "paidStatus", "paid"];
const caseFields = ["balance", "severity", "reward", "status", "available"];
const amounts = ["rewards", "severity", "budget", "waiting", "reward", "paid", "earnings"];
const file = new URL("../packages/chain/demo-v3.json", import.meta.url);

/** Forge exits 0 when no test matches, so each test must report its own pass. */
function runTest(name) {
  const output = execFileSync("forge", ["test", "--offline", "--color", "never",
    "--match-contract", "^ProgramEscrowV3Test$", "--match-test", "^" + name + "\\(", "-vv"], { encoding: "utf8" });
  assert.ok(output.includes("[PASS] " + name + "()"), name + " did not run");
  return field => [...output.matchAll(new RegExp("^ +" + field + ": ([a-z0-9 ]+)$", "gm"))].map(match => match[1].trim());
}
function single(read, field) {
  const values = read(field);
  assert.equal(values.length, 1, "Missing or duplicate field " + field);
  return values[0];
}

const demo = runTest("test_GuidedDemoV3");
const trace = Object.fromEntries(steps.map(field => [field, Number(single(demo, field))]));
assert.equal(trace.deposit - trace.first, trace.afterFirst);
// The reward leaves the available balance before anyone finalizes the result.
assert.equal(trace.whilePending, trace.afterFirst);
assert.ok(trace.second > trace.afterFirst);
assert.equal(trace.whileWaiting, trace.afterFirst);
assert.deepEqual([trace.locked, trace.paid], [trace.second, trace.second]);
assert.equal(trace.afterTopUp - trace.locked, trace.remaining);
assert.deepEqual([trace.pendingStatus, trace.waitingStatus, trace.reservedStatus, trace.paidStatus],
  [reserving, needsFunds, reserved, paid]);

const playground = runTest("test_PlaygroundCasesV3");
const columns = caseFields.map(playground);
assert.ok(columns.every(values => values.length === 12));
const cases = columns[0].map((_, i) => Object.fromEntries(caseFields.map((field, column) => [field, Number(columns[column][i])])));
// The playground looks up every severity for every balance.
for (const balance of new Set(cases.map(item => item.balance))) {
  assert.deepEqual(cases.filter(item => item.balance === balance).map(item => item.severity), [0, 1, 2, 3]);
}
for (const { balance, reward, status, available } of cases) {
  assert.deepEqual([status, available], reward <= balance ? [reserved, balance - reward] : [needsFunds, balance]);
}

const access = runTest("test_PlaygroundPermissionsV3");
const permissions = Object.fromEntries(amounts.map(field => {
  const readers = single(access, field).split(" ").filter(role => role !== "none");
  assert.deepEqual(readers, roles.filter(role => readers.includes(role)));
  return [field, readers];
}));
const { report, note } = await envelopeReaders(3);
Object.assign(permissions, { report, brief: note });

const result = { trace, cases, permissions };
if (process.argv.includes("--write")) writeFileSync(file, JSON.stringify(result, null, 2) + "\n");
else assert.deepEqual(result, JSON.parse(readFileSync(file, "utf8")), "Rebuild the fixture with npm run demo:v3 -- --write");
console.log("V3 local FHEVM replay matches the demo.", trace);
console.table(cases);
console.table(Object.fromEntries(Object.entries(permissions).map(([field, readers]) =>
  [field, Object.fromEntries(roles.map(role => [role, readers.includes(role) ? "allowed" : "denied"]))])));
