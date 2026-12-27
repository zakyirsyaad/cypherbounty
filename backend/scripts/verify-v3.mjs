// Public, chain-97-only verification of the V3 demo. Needs no wallet and decrypts nothing.
import assert from "node:assert/strict";
import { createPublicClient, decodeFunctionData, getAddress, http, keccak256, parseEther, parseEventLogs, zeroHash } from "viem";
import { bscTestnet } from "viem/chains";
import manifest from "../packages/chain/deployments/bsc-v3.json" with { type: "json" };
import { programEscrowAbi } from "../packages/chain/src/abiV3.ts";
import { createReceiptReader, dataSeedUrl } from "../packages/chain/src/history.ts";
import { parseAmount } from "../packages/chain/src/input.ts";
import { db } from "../server/db.ts";
import { indexProgram } from "../server/indexer.ts";
import { storeVerifiedProgram, verifyDeployment } from "../server/programs.ts";
import { deploymentData } from "../shared/deployment.ts";
import { chain } from "../shared/network.ts";
import { policySchema } from "../shared/policy.ts";
import { token } from "../shared/program.ts";
import { assets, usdc } from "./bsc-demo.ts";

const { vault, owner, recipient, awardId, transactions } = manifest;
const policy = policySchema(owner).parse(manifest.policy);
const triager = policy.triager;
const success = 1, openPhase = 1, paid = 6;
const readsPerBatch = 3;

// The wallet, target contract and function of each transaction, in chain order.
const plan = {
  deploy: [owner], mint: [owner, usdc, "mint"], approve: [owner, usdc, "approve"], wrap: [owner, token, "wrap"],
  operator: [owner, token, "setOperator"], open: [owner, vault, "open"], revoke: [owner, token, "setOperator"],
  finalizeOpen: [owner, vault, "finalize"], triagerGas: [owner, triager], authorize: [triager, vault, "authorizeAward"],
  finalizeReserve: [owner, vault, "finalize"], claim: [owner, vault, "claim"], finalizeClaim: [owner, vault, "finalize"],
};
const requests = { open: [5, zeroHash], authorize: [2, awardId], claim: [3, awardId] };
const results = { finalizeOpen: "open", finalizeReserve: "authorize", finalizeClaim: "claim" };
const steps = Object.keys(plan);

function checkEvents(step, args, logs, ids) {
  const events = parseEventLogs({ abi: programEscrowAbi, logs, strict: true });
  const event = events.at(-1);
  if (requests[step]) {
    const [operation, award] = requests[step];
    assert.equal(event.eventName, "Requested");
    assert.deepEqual([event.args.operation, event.args.awardId], [operation, award]);
    assert.notEqual(event.args.result, zeroHash);
    if (step === "authorize") {
      const authorized = events.find(item => item.eventName === "AwardAuthorized");
      assert.deepEqual([authorized.args.awardId, authorized.args.recipient], [awardId, recipient]);
    }
    return { ...ids, [step]: event.args.id };
  }
  const [operation, award] = requests[results[step]];
  assert.equal(events[0].eventName, "PublicDecryptionVerified");
  assert.equal(event.eventName, "Finalized");
  assert.deepEqual([event.args.id, event.args.operation, event.args.awardId, event.args.outcome],
    [ids[results[step]], operation, award, success]);
  assert.deepEqual(args.slice(0, 2), [event.args.id, success]);
  return ids;
}

async function readTransactions() {
  const readReceipt = createReceiptReader();
  const source = createPublicClient({ chain: bscTestnet, transport: http(dataSeedUrl, { retryCount: 1, timeout: 10_000 }) });
  const found = [];
  for (let start = 0; start < steps.length; start += readsPerBatch) {
    found.push(...await Promise.all(steps.slice(start, start + readsPerBatch).map(async step => {
      const hash = transactions[step];
      const [receipt, tx] = await Promise.all([
        readReceipt(hash), source.getTransaction({ hash }).catch(() => chain.getTransaction({ hash })),
      ]);
      return { step, receipt, tx };
    })));
  }
  return found;
}

async function checkTransactions() {
  let lastBlock = 0n, gas = 0n, ids = {};
  for (const { step, receipt, tx } of await readTransactions()) {
    const [sender, target, functionName] = plan[step];
    assert.deepEqual([tx.hash, receipt.transactionHash], [transactions[step], transactions[step]]);
    assert.deepEqual([receipt.status, tx.chainId, receipt.blockHash], ["success", 97, tx.blockHash]);
    assert.ok(receipt.blockNumber > lastBlock, step + " is out of order");
    assert.equal(getAddress(tx.from), sender);
    lastBlock = receipt.blockNumber;
    gas += receipt.gasUsed * receipt.effectiveGasPrice;
    console.log(step, String(receipt.blockNumber), tx.hash);
    if (step === "deploy") continue; // verifyDeployment checks the creation data and constructor.
    assert.equal(getAddress(tx.to), target);
    assert.equal(tx.value, step === "triagerGas" ? parseEther(manifest.allocationTbnb) : 0n);
    if (step === "triagerGas") continue;
    const { functionName: called, args } = decodeFunctionData({ abi: target === vault ? programEscrowAbi : assets, data: tx.input });
    assert.equal(called, functionName);
    if (called === "setOperator") assert.deepEqual([args[0], args[1] === 0], [vault, step === "revoke"]);
    if (["mint", "approve", "wrap"].includes(step)) {
      assert.deepEqual(args, [step === "approve" ? token : owner, parseAmount(manifest.funding)]);
    }
    if (step === "claim") assert.deepEqual(args, [awardId]);
    if (target === vault) {
      ids = checkEvents(step, args, receipt.logs.filter(log => getAddress(log.address) === vault), ids);
    }
  }
  assert.equal(gas, parseEther(manifest.gasTbnb));
}

const seed = process.argv[2] === "--seed";
assert.deepEqual(process.argv.slice(2), seed ? ["--seed"] : []);
assert.deepEqual([manifest.chainId, manifest.abiVersion, policy.version, manifest.token], [97, 3, 3, token]);
assert.deepEqual(Object.keys(transactions).sort(), [...steps].sort());
assert.equal(new Set(Object.values(transactions)).size, steps.length);
assert.equal(new Set([vault, owner, triager, recipient, token, usdc]).size, 6);
assert.equal(keccak256(deploymentData(owner, policy)), manifest.creationHash);
const project = await verifyDeployment(owner, policy, transactions.deploy);
assert.equal(project.address, vault);
for (const field of ["policyHash", "runtimeHash", "firstBlock"]) assert.equal(project[field], manifest[field]);
await checkTransactions();

const read = (functionName, args = []) => chain.readContract({ address: vault, abi: programEscrowAbi, functionName, args });
assert.deepEqual(await Promise.all([
  read("phase"), read("statusOf", [awardId]), read("recipientOf", [awardId]),
  read("operationOf", [awardId]).then(([id]) => id),
  chain.readContract({ address: token, abi: assets, functionName: "isOperator", args: [owner, vault] }),
]), [openPhase, paid, recipient, 0n, false]);
console.log("V3 verified. The award is paid. Gas", manifest.gasTbnb, "tBNB. Amounts and severity stay encrypted.");
if (seed) {
  try {
    await storeVerifiedProgram(project);
    const progress = await indexProgram(project, 16);
    console.log("Public metadata and events through block", String(progress.through));
  } finally {
    await db.end();
  }
}
