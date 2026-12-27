import assert from "node:assert/strict";
import test from "node:test";
import { parseEther } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createSteps } from "../scripts/testnet-steps.ts";

const target = "0x00000000000000000000000000000000000000aa";

function setup(overrides = {}) {
  const keys = Object.fromEntries(["sponsor", "triager", "recipient"].map(role =>
    [role, privateKeyToAccount(generatePrivateKey())]));
  const accounts = Object.fromEntries(Object.entries(keys).map(([role, key]) => [role, key.address]));
  const state = { transactions: {} };
  const events = [];
  const rpc = {
    getChainId: async () => 97,
    getTransactionCount: async () => 0,
    estimateGas: async () => 100_000n,
    getGasPrice: async () => 100_000_000n,
    getBalance: async () => parseEther("1"),
    sendRawTransaction: async () => { events.push("send"); return state.transactions.first; },
    waitForTransactionReceipt: async ({ hash }) => {
      events.push("receipt");
      return { status: "success", transactionHash: hash, from: accounts.sponsor, blockNumber: 1n };
    },
    ...overrides,
  };
  const steps = createSteps({ rpc, keys, accounts, state, save: () => events.push("save"), log: () => {} });
  return { ...steps, accounts, state, events };
}

test("records the hash before the transaction leaves", async () => {
  const { step, state, events } = setup();
  await step("first", "sponsor", async () => ({ to: target, data: "0x" }));
  assert.match(state.transactions.first, /^0x[0-9a-f]{64}$/);
  assert.deepEqual(events, ["save", "send", "receipt"]);
});

test("a rerun after an uncertain send waits for the same transaction and never sends again", async () => {
  let sends = 0;
  const { step, state } = setup({ sendRawTransaction: async () => { sends++; throw new Error("timeout"); } });
  const build = async () => ({ to: target, data: "0x" });
  await assert.rejects(step("first", "sponsor", build), /timeout/);
  const hash = state.transactions.first;
  const receipt = await step("first", "sponsor", async () => assert.fail("built a second transaction"));
  assert.equal(receipt.transactionHash, hash);
  assert.equal(sends, 1);
});

test("refuses other networks, strangers, large transfers and gas above the limit", async () => {
  const send = (overrides, request) => {
    const demo = setup(overrides);
    return demo.step("first", "sponsor", async () => request(demo)).finally(() => assert.deepEqual(demo.events, []));
  };
  await assert.rejects(send({ getChainId: async () => 56 }, () => ({ to: target })), /Wrong network/);
  await assert.rejects(send({}, () => ({ to: target, value: 1n })), /Unexpected transfer/);
  await assert.rejects(send({}, d => ({ to: d.accounts.triager, value: parseEther("0.01") })), /Unexpected transfer/);
  await assert.rejects(send({ estimateGas: async () => 9_000_000n }, () => ({ to: target })), /Unexpected gas/);
  await assert.rejects(send({ getBalance: async () => 0n }, () => ({ to: target })), /Insufficient tBNB/);
});

test("stops on a reverted receipt", async () => {
  const { step } = setup({
    waitForTransactionReceipt: async ({ hash }) => ({ status: "reverted", transactionHash: hash }),
  });
  await assert.rejects(step("first", "sponsor", async () => ({ to: target })), /Check failed/);
});
