import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeFunctionData, keccak256, maxUint256 } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { programEscrowAbi as abi } from "../packages/chain/src/abiV3.ts";
import { awardConsentTypedData } from "../packages/chain/src/input.ts";
import { createWallets, unwrapping } from "../scripts/browser-wallet.mjs";
import { assets, token, usdc } from "../scripts/bsc-demo.ts";

const account = () => privateKeyToAccount(generatePrivateKey());
const vault = account().address, stranger = account().address, award = "0x" + "11".repeat(32);
const hour = 3600n;

/** A chain that accepts, drops or reverts what the wallet sends. */
function setup({ balance = 10n ** 18n, drop = false, status = "success" } = {}) {
  const accounts = { sponsor: account(), triager: account(), recipient: account(), successor: account() };
  const state = { vault, spent: "0", transactions: {}, signed: {} };
  const sent = [], mined = new Set(), saved = [];
  const chain = { drop, status };
  const client = {
    getChainId: async () => 97, getTransactionCount: async () => 3, getGasPrice: async () => 100_000_000n,
    getBalance: async () => balance,
    sendRawTransaction: async ({ serializedTransaction: raw }) => {
      sent.push(raw);
      if (chain.drop) throw Error("connection lost");
      mined.add(keccak256(raw));
      return keccak256(raw);
    },
    getTransactionReceipt: async ({ hash }) => {
      if (!mined.has(hash)) throw Error("not found");
      return { status: chain.status, transactionHash: hash };
    },
    waitForTransactionReceipt: async ({ hash }) => client.getTransactionReceipt({ hash }),
  };
  const wallets = createWallets({ state, accounts, save: () => saved.push(structuredClone(state)) }, client);
  const send = (role, call, to, contract, args) => {
    wallets.expect({ role, name: call, call });
    return wallets.request(role, "eth_sendTransaction", [{ from: accounts[role].address, to, gas: "0x30000",
      data: encodeFunctionData({ abi: contract, functionName: call, args }) }]);
  };
  return { accounts, state, sent, saved, chain, wallets, send };
}

test("the run's wallet refuses calls that would hand tokens or roles to anyone else", async () => {
  const { accounts, sent, state, send } = setup();
  const { sponsor, successor } = accounts;
  for (const [call, to, contract, args] of [
    ["setOperator", token, assets, [stranger, 1]],
    ["approve", usdc, assets, [stranger, 1n]],
    ["approve", usdc, assets, [token, maxUint256]],
    ["mint", usdc, assets, [stranger, 1n]],
    ["wrap", token, assets, [stranger, 1n]],
    ["nominateTriager", vault, abi, [stranger]],
    ["finalize", stranger, abi, [1n, 1, "0x"]],
  ]) await assert.rejects(send("sponsor", call, to, contract, args), /Unexpected/, call);
  assert.deepEqual([sent.length, state.transactions], [0, {}]);
  await send("sponsor", "setOperator", token, assets, [vault, 1]);
  await send("sponsor", "approve", usdc, assets, [token, 10_000_000n]);
  await send("sponsor", "wrap", token, assets, [sponsor.address, 10_000_000n]);
  await send("sponsor", "nominateTriager", vault, abi, [successor.address]);
  assert.equal(sent.length, 4);
});

test("only the researcher can unwrap, and only to their own wallet", async () => {
  const { accounts, sent, send } = setup();
  const { sponsor, recipient } = accounts;
  const unwrap = (role, from, to) => send(role, "unwrap", token, unwrapping, [from, to, award, "0x"]);
  await assert.rejects(unwrap("recipient", recipient.address, stranger), /Unexpected/);
  await assert.rejects(unwrap("recipient", sponsor.address, recipient.address), /Unexpected/);
  await assert.rejects(unwrap("sponsor", sponsor.address, sponsor.address), /Unexpected/);
  assert.equal(sent.length, 0);
  await unwrap("recipient", recipient.address, recipient.address);
  await send("recipient", "finalizeUnwrap", token, unwrapping, [award, 400_000n, "0x"]);
  assert.equal(sent.length, 2);
});

test("award consent is signed only for this program on chain 97", async () => {
  const { accounts, wallets } = setup();
  const { recipient } = accounts;
  const consent = escrow => {
    const data = awardConsentTypedData(escrow, { awardId: award, recipient: recipient.address, nonce: 1n, deadline: hour });
    return JSON.stringify(data, (_, value) => typeof value === "bigint" ? String(value) : value);
  };
  const sign = data => wallets.request("recipient", "eth_signTypedData_v4", [recipient.address, data]);
  await assert.rejects(sign(consent(stranger)), /Unexpected/);
  await assert.rejects(sign(consent(vault).replace('"chainId":97', '"chainId":56')), /Unexpected/);
  assert.match(await sign(consent(vault)), /^0x[0-9a-f]{130}$/);
});

test("a send that never reached the chain is repeated with the same signed bytes", async () => {
  const { state, sent, saved, chain, wallets, send } = setup({ drop: true });
  await assert.rejects(send("sponsor", "setOperator", token, assets, [vault, 1]), /connection lost/);
  const hash = state.transactions.setOperator;
  assert.equal(saved.at(-1).transactions.setOperator, hash);
  chain.drop = false;
  await wallets.recover();
  assert.deepEqual([sent.length, new Set(sent).size], [2, 1]);
  await wallets.recover();
  assert.equal(sent.length, 2);
  await assert.rejects(send("sponsor", "setOperator", token, assets, [vault, 1]), /already sent/);
});

test("a rerun stops at a reverted step, and an unaffordable step is never recorded", async () => {
  const reverted = setup({ status: "reverted" });
  await reverted.send("sponsor", "setOperator", token, assets, [vault, 1]);
  await assert.rejects(reverted.wallets.recover(), /setOperator/);
  const poor = setup({ balance: 1n });
  await assert.rejects(poor.send("sponsor", "setOperator", token, assets, [vault, 1]), /tBNB/);
  assert.deepEqual([poor.sent.length, poor.state.transactions, poor.state.spent], [0, {}, "0"]);
});
