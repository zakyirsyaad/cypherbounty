import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { credentialsFor, forgetCredentials } from "../src/lib/credentials.ts";
import { readSession } from "../src/lib/session.ts";

const [first, second] = ["11", "22"].map(byte => "0x" + byte.repeat(20));
let created;
const create = () => { created++; return new Map(); };
beforeEach(() => { created = 0; forgetCredentials(); });

test("one wallet keeps its decryption permit between reveals", () => {
  const storage = credentialsFor(first, create);
  storage.set("permit", "signed");
  assert.equal(credentialsFor(first, create), storage);
  assert.equal(created, 1);
});

test("another wallet never sees an earlier permit, even after switching back", () => {
  const storage = credentialsFor(first, create);
  storage.set("permit", "signed");
  assert.equal(credentialsFor(second, create).size, 0);
  assert.equal(credentialsFor(first, create).size, 0);
});

test("signing out drops the permit", () => {
  credentialsFor(first, create).set("permit", "signed");
  forgetCredentials();
  assert.equal(credentialsFor(first, create).size, 0);
});

test("a session that ended on the server drops the permit, and a live one keeps it", async t => {
  let current = { wallet: first, role: "researcher" };
  t.mock.method(globalThis, "fetch", async () => Response.json(current));
  credentialsFor(first, create).set("permit", "signed");
  assert.equal(await readSession(first), "researcher");
  assert.equal(credentialsFor(first, create).size, 1);
  current = { wallet: null };
  assert.equal(await readSession(first), null);
  assert.equal(credentialsFor(first, create).size, 0);
});
