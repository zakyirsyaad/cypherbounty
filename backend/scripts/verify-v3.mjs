// Public, chain-97-only verification of both V3 demos. Needs no wallet and decrypts nothing.
import assert from "node:assert/strict";
import { createPublicClient, decodeFunctionData, getAddress, http, keccak256, parseEther, parseEventLogs, zeroHash } from "viem";
import { bscTestnet } from "viem/chains";
import single from "../packages/chain/deployments/bsc-v3.json" with { type: "json" };
import shortfall from "../packages/chain/deployments/bsc-v3-shortfall.json" with { type: "json" };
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

const operations = { fund: 1, reserve: 2, claim: 3, refund: 4, open: 5 };
const success = 1, failed = 0, paid = 6;
const phases = { open: 1, settled: 3 };
const readsPerBatch = 3, indexedRanges = 16;

/** Each step names its sender and target. A request names its operation, and a finalize names what it settles. */
function planFor({ vault, owner, policy: { triager } }) {
  const escrow = (functionName, rest = {}) => ({ from: owner, to: vault, functionName, ...rest });
  const permit = revoked => ({ from: owner, to: token, functionName: "setOperator", revoked });
  const finalize = (settles, outcome = success) => escrow("finalize", { settles, outcome });
  const authorize = award => ({ ...escrow("authorizeAward", { operation: operations.reserve, award }), from: triager });
  const claim = award => escrow("claim", { operation: operations.claim, award });
  const opening = {
    deploy: { from: owner },
    mint: { from: owner, to: usdc, functionName: "mint" },
    approve: { from: owner, to: usdc, functionName: "approve" },
    wrap: { from: owner, to: token, functionName: "wrap" },
    operator: permit(false), open: escrow("open", { operation: operations.open }), revoke: permit(true),
    finalizeOpen: finalize("open"),
    triagerGas: { from: owner, to: triager },
  };
  return { escrow, permit, finalize, authorize, claim, opening };
}

function singlePlan(manifest) {
  const { finalize, authorize, claim, opening } = planFor(manifest);
  return { ...opening, authorize: authorize(manifest.awardId), finalizeReserve: finalize("authorize"),
    claim: claim(manifest.awardId), finalizeClaim: finalize("claim") };
}

function shortfallPlan(manifest) {
  const { first, second } = manifest.awards;
  const { escrow, permit, finalize, authorize, claim, opening } = planFor(manifest);
  return { ...opening,
    authorizeFirst: authorize(first), authorizeSecond: authorize(second),
    finalizeShort: finalize("authorizeSecond", failed), finalizeFirst: finalize("authorizeFirst"),
    operatorTopUp: permit(false), topUp: escrow("fund", { operation: operations.fund }), revokeTopUp: permit(true),
    finalizeTopUp: finalize("topUp"),
    retry: escrow("reserve", { operation: operations.reserve, award: second }), finalizeRetry: finalize("retry"),
    claimFirst: claim(first), claimSecond: claim(second),
    finalizeClaimSecond: finalize("claimSecond"), finalizeClaimFirst: finalize("claimFirst"),
    close: escrow("closeIntake"), refund: escrow("refundAvailable", { operation: operations.refund }),
    finalizeRefund: finalize("refund"),
  };
}

function checkEvents({ recipient }, plan, name, args, logs, ids) {
  const step = plan[name];
  const events = parseEventLogs({ abi: programEscrowAbi, logs, strict: true });
  const event = events.at(-1);
  if (step.settles) {
    const { operation, award = zeroHash } = plan[step.settles];
    assert.equal(events[0].eventName, "PublicDecryptionVerified");
    assert.equal(event.eventName, "Finalized");
    assert.deepEqual([event.args.id, event.args.operation, event.args.awardId, event.args.outcome],
      [ids[step.settles], operation, award, step.outcome]);
    assert.deepEqual(args.slice(0, 2), [event.args.id, step.outcome]);
    return ids;
  }
  if (!step.operation) {
    assert.equal(event.eventName, "IntakeClosed");
    return { ...ids, refundAfter: event.args.refundAfter };
  }
  assert.equal(event.eventName, "Requested");
  assert.deepEqual([event.args.operation, event.args.awardId], [step.operation, step.award ?? zeroHash]);
  assert.notEqual(event.args.result, zeroHash);
  if (step.award) assert.equal(args[0], step.award);
  if (step.functionName === "authorizeAward") {
    const authorized = events.find(item => item.eventName === "AwardAuthorized");
    assert.deepEqual([authorized.args.awardId, authorized.args.recipient], [step.award, recipient]);
  }
  return { ...ids, [name]: event.args.id };
}

async function readTransactions(transactions, names) {
  const readReceipt = createReceiptReader();
  const source = createPublicClient({ chain: bscTestnet, transport: http(dataSeedUrl, { retryCount: 1, timeout: 10_000 }) });
  const found = [];
  for (let start = 0; start < names.length; start += readsPerBatch) {
    found.push(...await Promise.all(names.slice(start, start + readsPerBatch).map(async name => {
      const hash = transactions[name];
      const [receipt, tx] = await Promise.all([
        readReceipt(hash), source.getTransaction({ hash }).catch(() => chain.getTransaction({ hash })),
      ]);
      return { name, receipt, tx };
    })));
  }
  return found;
}

function checkCall({ vault, owner, wrapped, allocationTbnb }, name, step, tx) {
  assert.equal(getAddress(tx.to), step.to);
  assert.equal(tx.value, name === "triagerGas" ? parseEther(allocationTbnb) : 0n);
  if (!step.functionName) return undefined;
  const { functionName, args = [] } = decodeFunctionData({ abi: step.to === vault ? programEscrowAbi : assets, data: tx.input });
  assert.equal(functionName, step.functionName);
  if (functionName === "setOperator") assert.deepEqual([args[0], args[1] === 0], [vault, step.revoked]);
  if (["mint", "approve", "wrap"].includes(name)) {
    assert.deepEqual(args, [name === "approve" ? token : owner, parseAmount(wrapped)]);
  }
  return args;
}

async function checkTransactions(manifest, plan) {
  const { vault, transactions } = manifest;
  const names = Object.keys(plan);
  assert.deepEqual(Object.keys(transactions).sort(), [...names].sort());
  assert.equal(new Set(Object.values(transactions)).size, names.length);
  let lastBlock = 0n, gas = 0n, ids = {};
  for (const { name, receipt, tx } of await readTransactions(transactions, names)) {
    const step = plan[name];
    assert.deepEqual([tx.hash, receipt.transactionHash], [transactions[name], transactions[name]]);
    assert.deepEqual([receipt.status, tx.chainId, receipt.blockHash], ["success", 97, tx.blockHash]);
    assert.ok(receipt.blockNumber > lastBlock, name + " is out of order");
    assert.equal(getAddress(tx.from), step.from);
    lastBlock = receipt.blockNumber;
    gas += receipt.gasUsed * receipt.effectiveGasPrice;
    console.log(name, String(receipt.blockNumber), tx.hash);
    if (name === "deploy") continue; // verifyDeployment checks the creation data and constructor.
    const args = checkCall(manifest, name, step, tx);
    if (step.to === vault) {
      ids = checkEvents(manifest, plan, name, args, receipt.logs.filter(log => getAddress(log.address) === vault), ids);
    }
    if (name === "refund") {
      const { timestamp } = await chain.getBlock({ blockNumber: receipt.blockNumber });
      assert.ok(timestamp >= ids.refundAfter, "Refund came before the review window ended");
    }
  }
  assert.equal(gas, parseEther(manifest.gasTbnb));
}

async function verify(manifest, plan, phase) {
  const { vault, owner, recipient } = manifest;
  const policy = policySchema(owner).parse(manifest.policy);
  assert.deepEqual([manifest.chainId, manifest.abiVersion, policy.version, manifest.token], [97, 3, 3, token]);
  assert.equal(new Set([vault, owner, policy.triager, recipient, token, usdc]).size, 6);
  assert.equal(keccak256(deploymentData(owner, policy)), manifest.creationHash);
  const project = await verifyDeployment(owner, policy, manifest.transactions.deploy);
  assert.equal(project.address, vault);
  for (const field of ["policyHash", "runtimeHash", "firstBlock"]) assert.equal(project[field], manifest[field]);
  await checkTransactions(manifest, plan);

  const read = (functionName, ...args) => chain.readContract({ address: vault, abi: programEscrowAbi, functionName, args });
  assert.deepEqual(await Promise.all([
    read("phase"), read("pendingId"), read("unfundedAwards"),
    chain.readContract({ address: token, abi: assets, functionName: "isOperator", args: [owner, vault] }),
  ]), [phase, 0n, 0n, false]);
  for (const awardId of Object.values(manifest.awards ?? { only: manifest.awardId })) {
    const [status, receiver, [pending]] = await Promise.all([
      read("statusOf", awardId), read("recipientOf", awardId), read("operationOf", awardId),
    ]);
    assert.deepEqual([status, receiver, pending], [paid, recipient, 0n]);
  }
  console.log(policy.title, "verified. Gas", manifest.gasTbnb, "tBNB. Amounts and severity stay encrypted.\n");
  return project;
}

const seed = process.argv[2] === "--seed";
assert.deepEqual(process.argv.slice(2), seed ? ["--seed"] : []);
const projects = [
  await verify({ ...single, wrapped: single.funding }, singlePlan(single), phases.open),
  await verify(shortfall, shortfallPlan(shortfall), phases.settled),
];
if (seed) {
  try {
    for (const project of projects) {
      await storeVerifiedProgram(project);
      const progress = await indexProgram(project, indexedRanges);
      console.log(project.title, "public metadata and events through block", String(progress.through));
    }
  } finally {
    await db.end();
  }
}
