import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeAbiParameters, encodeEventTopics, parseAbi, zeroAddress } from "viem";
import { owner, token, triager } from "../../backend/shared/program.ts";
import { checkUnwrapCall, finishedByOther, finishUnwrapCall, forgetUnwrap, openUnwraps, recordUnwraps, savedUnwraps,
  unwrapCall } from "../src/lib/unwrapping.ts";

const id = "0x" + "12".repeat(32), other = "0x" + "34".repeat(32), proof = "0xabcd";
const abi = parseAbi(["event UnwrapRequested(address indexed receiver, bytes32 indexed unwrapRequestId, bytes32 amount)",
  "event UnwrapFinalized(address indexed receiver, bytes32 indexed unwrapRequestId, bytes32 encryptedAmount, uint64 cleartextAmount)"]);
const topics = (eventName, receiver, unwrapRequestId) => encodeEventTopics({ abi, eventName, args: { receiver, unwrapRequestId } });
const requested = (receiver, request = id, address = token) => ({ address, topics: topics("UnwrapRequested", receiver, request),
  data: encodeAbiParameters([{ type: "bytes32" }], [request]) });
const finalized = (receiver, request = id, address = token) => ({ address, topics: topics("UnwrapFinalized", receiver, request),
  data: encodeAbiParameters([{ type: "bytes32" }, { type: "uint64" }], [request, 5n]) });

function browserStorage(t, setItem) {
  const stored = new Map();
  globalThis.localStorage = { getItem: key => stored.get(key) ?? null, removeItem: key => stored.delete(key),
    setItem: setItem ?? ((key, value) => stored.set(key, value)) };
  t.after(() => { delete globalThis.localStorage; });
  return stored;
}

test("a wallet can only convert its own tokens, to itself", () => {
  const request = unwrapCall(owner, id, proof);
  assert.equal(request.to, token);
  assert.ok(checkUnwrapCall(owner, request.to, request.data));
  assert.equal(checkUnwrapCall(triager, request.to, request.data), false);
  assert.equal(checkUnwrapCall(owner, triager, request.data), false);
  const finish = finishUnwrapCall(id, 5n, proof);
  assert.ok(checkUnwrapCall(triager, finish.to, finish.data));
  assert.equal(checkUnwrapCall(owner, token, "0x12345678"), false);
});

test("a receipt saves this wallet's conversion and clears it once the token has paid", t => {
  const stored = browserStorage(t);
  assert.equal(recordUnwraps(owner, [requested(triager), requested(owner, id, triager)]), undefined);
  assert.deepEqual(savedUnwraps(owner), []);
  assert.equal(recordUnwraps(owner, [requested(owner)]), "requested");
  recordUnwraps(owner, [requested(owner)]);
  recordUnwraps(owner, [requested(owner, other)]);
  assert.deepEqual(savedUnwraps(owner), [id, other]);
  assert.deepEqual(savedUnwraps(triager), []);
  assert.equal(recordUnwraps(owner, [finalized(owner, id, triager)]), undefined);
  assert.deepEqual(savedUnwraps(owner), [id, other]);
  assert.equal(recordUnwraps(owner, [finalized(owner)]), "finished");
  assert.deepEqual(savedUnwraps(owner), [other]);
  forgetUnwrap(owner, other);
  assert.equal(stored.size, 0);
  stored.set("cb-unwrap:97:" + owner, "broken");
  assert.deepEqual(savedUnwraps(owner), []);
});

test("a node that has not seen the request yet cannot erase its ID", async t => {
  browserStorage(t);
  recordUnwraps(owner, [requested(owner), requested(owner, other)]);
  const rpc = requesters => ({ multicall: async () => requesters });
  assert.deepEqual(await openUnwraps(owner, rpc([zeroAddress, owner])), [other]);
  assert.deepEqual(savedUnwraps(owner), [id, other]);
  assert.deepEqual(await openUnwraps(owner, rpc([owner, owner])), [id, other]);
  assert.deepEqual(await openUnwraps(triager, { multicall: () => assert.fail("Nothing to read") }), []);
});

test("a finish that reverts still counts when someone else paid the same conversion first", async t => {
  browserStorage(t);
  recordUnwraps(owner, [requested(owner), requested(owner, other)]);
  const finish = finishUnwrapCall(id, 5n, proof).data, asked = [];
  const rpc = paid => ({ getContractEvents: async query => { asked.push(query); return paid ? [{}] : []; },
    readContract: async () => owner });
  assert.equal(await finishedByOther(owner, finish, 9000n, rpc(false)), false);
  assert.deepEqual(savedUnwraps(owner), [id, other]);
  assert.equal(await finishedByOther(owner, finish, 9000n, rpc(true)), true);
  assert.deepEqual(savedUnwraps(owner), [other]);
  assert.deepEqual([asked[1].address, asked[1].eventName, asked[1].args, asked[1].toBlock],
    [token, "UnwrapFinalized", { receiver: owner, unwrapRequestId: id }, 9000n]);
  // Only a finish can be overtaken. A reverted request moved nothing.
  assert.equal(await finishedByOther(owner, unwrapCall(owner, id, proof).data, 9000n, rpc(true)), false);
  assert.equal(await finishedByOther(owner, "0x12345678", 9000n, rpc(true)), false);
});

test("a finish that reverts long after someone else paid is settled by the request itself", async t => {
  browserStorage(t);
  recordUnwraps(owner, [requested(owner)]);
  const finish = finishUnwrapCall(id, 5n, proof).data, asked = [];
  const rpc = requester => ({ getContractEvents: async () => [],
    readContract: async query => { asked.push(query); return requester; } });
  assert.equal(await finishedByOther(owner, finish, 9000n, rpc(owner)), false, "the token still has to pay");
  assert.equal(await finishedByOther(owner, finish, 9000n, rpc(zeroAddress)), true);
  assert.deepEqual([asked[0].functionName, asked[0].args, asked[0].blockNumber], ["unwrapRequester", [id], 9000n]);
  assert.deepEqual(savedUnwraps(owner), []);
  // Without a receipt for the request, an empty answer can also mean that it never existed.
  assert.equal(await finishedByOther(owner, finish, 9000n, rpc(zeroAddress)), false);
});

test("a full browser storage still keeps the conversion in this tab", t => {
  browserStorage(t, () => { throw new Error("QuotaExceededError"); });
  recordUnwraps(owner, [requested(owner)]);
  assert.deepEqual(savedUnwraps(owner), [id]);
  forgetUnwrap(owner, id);
  assert.deepEqual(savedUnwraps(owner), []);
});
