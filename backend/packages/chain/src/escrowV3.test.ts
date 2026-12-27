import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Decryption, MemoryStorage, ZamaSDK } from "@zama-fhe/sdk";
import { node } from "@zama-fhe/sdk/node";
import {
  createPublicClient, createWalletClient, custom, decodeFunctionData, encodeFunctionResult, toHex, zeroHash,
  type Hex,
} from "viem";
import { bscTestnet as chain } from "viem/chains";
import { createEscrowV3, programEscrowV3Abi as abi } from "./index.ts";

const address = "0x1111111111111111111111111111111111111111";
const account = "0x2222222222222222222222222222222222222222";
const recipient = "0x3333333333333333333333333333333333333333";
const word = (value: number) => toHex(value, { size: 32 });
const handle = word(24);
const awardId = word(31);
const consent = { awardId, recipient, nonce: 5n, deadline: 1_900_000_000n, signature: "0xbeef" } as const;

function setup(t: TestContext, storage?: MemoryStorage) {
  const pending = new Map([[7n, { operation: 2, award: awardId as Hex, handle: handle as Hex }]]);
  const transport = custom({
    async request({ method, params }: { method: string; params: [{ data: Hex }, string] }) {
      switch (method) {
        case "eth_chainId": return "0x61";
        case "eth_accounts": return [account];
        case "eth_call": {
          const { functionName, args } = decodeFunctionData({ abi, data: params[0].data });
          assert.equal(functionName, "operations");
          const item = pending.get(args[0]) ?? { operation: 0, award: zeroHash, handle: zeroHash };
          return encodeFunctionResult({ abi, functionName, result: [item.operation, item.award, item.handle] });
        }
        default: throw new Error("Unexpected wallet operation " + method);
      }
    },
  }, { retryCount: 0 });
  const client = createEscrowV3({
    escrow: address, relayer: node(), storage,
    publicClient: createPublicClient({ chain, transport }),
    walletClient: createWalletClient({ chain, account, transport }),
  });
  t.after(() => client.dispose());
  return { client, pending };
}

test("opening encrypts the four rewards and the deposit under one proof", async t => {
  const { client } = setup(t);
  const encrypt = t.mock.method(ZamaSDK.prototype, "encrypt", async () => ({
    encryptedValues: [1, 2, 3, 4, 5].map(word), inputProof: "0xaabb",
  }));
  const tx = await client.prepareOpening(["2", "8", "15", "40"], "100");
  assert.equal(tx.to, address);
  assert.equal(tx.chainId, 97);
  assert.deepEqual(encrypt.mock.calls[0].arguments[0], {
    contractAddress: address, userAddress: account,
    values: [2n, 8n, 15n, 40n, 100n].map(value => ({ type: "euint64", value: value * 1_000_000n })),
  });
  assert.deepEqual(decodeFunctionData({ abi, data: tx.data }), {
    functionName: "open", args: [[1, 2, 3, 4].map(word), word(5), "0xaabb"],
  });
  for (const table of [["2", "8", "15"], ["2", "8", "15", "40", "50"], ["0", "8", "15", "40"], ["9", "8", "15", "40"]]) {
    await assert.rejects(client.prepareOpening(table, "100"));
  }
  await assert.rejects(client.prepareOpening(["2", "8", "15", "40"], "39.999999"), /highest reward/);
  assert.equal(encrypt.mock.callCount(), 1);
});

test("an incomplete encryption result never reaches the wallet", async t => {
  const { client } = setup(t);
  t.mock.method(ZamaSDK.prototype, "encrypt", async () => ({
    encryptedValues: [1, 2, 3, 4].map(word), inputProof: "0xaabb",
  }));
  await assert.rejects(client.prepareOpening(["2", "8", "15", "40"], "100"), /encrypted value/);
});

test("the triager's severity is encrypted as euint8 and sent with the signed consent", async t => {
  const { client } = setup(t);
  const encrypt = t.mock.method(ZamaSDK.prototype, "encrypt", async () => ({
    encryptedValues: [handle], inputProof: "0xaabb",
  }));
  const tx = await client.prepareAward(consent, 3);
  assert.deepEqual(encrypt.mock.calls[0].arguments[0], {
    contractAddress: address, userAddress: account, values: [{ type: "euint8", value: 3n }],
  });
  assert.deepEqual(decodeFunctionData({ abi, data: tx.data }), {
    functionName: "authorizeAward",
    args: [awardId, recipient, 5n, 1_900_000_000n, "0xbeef", handle, "0xaabb"],
  });
  for (const severity of [-1, 4, 1.5, NaN]) {
    await assert.rejects(client.prepareAward(consent, severity), /severity/);
  }
  await assert.rejects(client.prepareAward({ ...consent, awardId: zeroHash }, 1));
  assert.equal(encrypt.mock.callCount(), 1);
});

test("each award finalizes by its own operation id", async t => {
  const { client, pending } = setup(t);
  pending.set(8n, { operation: 6, award: zeroHash, handle: word(25) });
  t.mock.method(Decryption.prototype, "decryptPublicValues", async ([key]: readonly Hex[]) => ({
    clearValues: { [key]: 1 }, abiEncodedClearValues: word(1), decryptionProof: "0x1234",
  }));
  assert.deepEqual(await client.readOperation(7n), { id: 7n, operation: "Reserve", awardId, handle });
  assert.deepEqual(await client.readOperation(8n), { id: 8n, operation: "Coverage", awardId: zeroHash, handle: word(25) });
  assert.equal(await client.readOperation(9n), null);
  const tx = await client.prepareFinalization(8n);
  assert.deepEqual(decodeFunctionData({ abi, data: tx.data }), { functionName: "finalize", args: [8n, 1, "0x1234"] });
  await assert.rejects(client.prepareFinalization(9n), /no longer pending/);
});

test("an operation finalized while Zama decrypts is not sent again", async t => {
  const { client, pending } = setup(t);
  t.mock.method(Decryption.prototype, "decryptPublicValues", async () => {
    pending.delete(7n);
    return { clearValues: { [handle]: 0 }, abiEncodedClearValues: zeroHash, decryptionProof: "0xabcd" };
  });
  await assert.rejects(client.prepareFinalization(7n), /Operation changed/);
});

test("clients of one wallet can share permits, and a client without shared storage starts empty", async t => {
  const seen: unknown[] = [];
  t.mock.method(ZamaSDK.prototype, "encrypt", async function (this: ZamaSDK) {
    seen.push(this.storage);
    return { encryptedValues: [handle], inputProof: "0xaabb" };
  });
  const shared = new MemoryStorage();
  await shared.set("permit", "signed");
  for (const storage of [shared, shared, undefined]) {
    const { client } = setup(t, storage);
    await client.encryptAmount("1");
    client.dispose();
  }
  assert.equal(seen[0], shared);
  assert.equal(seen[1], shared);
  assert.notEqual(seen[2], shared);
  assert.equal(await shared.get("permit"), "signed", "disposing a client must not end the wallet session");
});
