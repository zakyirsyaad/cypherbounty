import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { envelopeReaders, roles } from "./envelopes.mjs";

const target = new URL("../packages/chain/privacy-v2.json", import.meta.url);
const output = execFileSync("forge", ["test", "--offline", "--color", "never",
  "--match-contract", "^ProgramEscrowV2Test$", "--match-test", "^test_Playground", "-vv"], {encoding:"utf8"});
for (const name of ["Cases","Permissions"]) assert.ok(output.includes("[PASS] test_Playground" + name + "()"));
const values = key => Array.from(output.matchAll(new RegExp("^ +"+key+": ([a-z0-9 ]+)$","gm")),m=>m[1].trim());
const requests = values("request");
assert.deepEqual(requests,["10","60","70","120"]);
const statuses = values("status"), balances = values("available");
assert.equal(statuses.length,requests.length);
assert.equal(balances.length,requests.length);
const cases = requests.map((amount,i) => ({ amount, status:Number(statuses[i]), remaining:balances[i] }));
const permissions = {};
for (const field of ["budget","reward","paid","earnings"]) {
  const result = values(field);
  assert.equal(result.length,1);
  const readers = result[0].split(" ");
  assert.deepEqual(readers,roles.filter(role=>readers.includes(role)));
  permissions[field] = readers;
}

const { report, recommendation } = await envelopeReaders(2);
Object.assign(permissions, { report, recommendation });
const result = { cases, permissions };
if (process.argv.includes("--write")) writeFileSync(target, JSON.stringify(result,null,2)+"\n");
else assert.deepEqual(result,JSON.parse(readFileSync(target,"utf8")));
console.table(cases);
console.table(Object.fromEntries(Object.entries(permissions).map(([field,readers]) =>
  [field,Object.fromEntries(roles.map(role=>[role,readers.includes(role) ? "allowed" : "denied"]))])));
