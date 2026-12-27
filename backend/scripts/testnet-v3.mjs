// check: simulate the V3 demo without wallets. prepare: create or read the demo wallets.
// run: broadcast it on chain 97, from deployment to a paid award. A rerun resumes the same transactions.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodeFunctionData, formatEther, isAddressEqual, keccak256, parseEther, parseEventLogs, toHex, zeroHash } from "viem";
import { programEscrowAbi as abi } from "../packages/chain/src/abiV3.ts";
import { awardConsentTypedData } from "../packages/chain/src/input.ts";
import { assets, rpc, token } from "./bsc-demo.ts";
import { demoAccounts, demoHome } from "./demo-accounts.ts";
import { createSteps, ensure, waitForZama } from "./testnet-steps.ts";
import {
  approve, connect, creation, deposit, funding, mint, operatorSeconds, reward, rewards, setOperator, severity, wrap,
} from "./v3-demo.mjs";

const operations = { Reserve: 2, Claim: 3, Open: 5 };
const minimumSponsorGas = parseEther("0.003");
const triagerGas = parseEther("0.0003");
const success = 1, openPhase = 1, reserved = 4, paid = 6;

function loadRun(init) {
  const keys = demoAccounts(init);
  const accounts = {
    sponsor: keys.sponsor.address, triager: keys.triager.address, recipient: keys.recipient.address,
  };
  const creationHash = keccak256(creation(accounts.sponsor, accounts.triager));
  const path = join(demoHome, "run-v3.json");
  const state = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) :
    { chainId: 97, accounts, creationHash, awardId: toHex(randomBytes(32)), transactions: {} };
  ensure(state.chainId === 97 && JSON.stringify(state.accounts) === JSON.stringify(accounts)
    && state.creationHash === creationHash, "Demo accounts or build changed. Inspect the existing V3 run.");
  function save() {
    writeFileSync(path + ".tmp", JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
    renameSync(path + ".tmp", path);
  }
  return { keys, accounts, state, save, ...createSteps({ rpc, keys, accounts, state, save }) };
}

function event(receipt, vault, eventName) {
  const logs = receipt.logs.filter(log => isAddressEqual(log.address, vault));
  const found = parseEventLogs({ abi, logs, eventName });
  ensure(found.length === 1, "Expected one " + eventName + " event");
  return found[0].args;
}

/** Settle exactly the operation that `receipt` requested, and require a full success. */
async function finalize({ state, step }, client, name, receipt) {
  const request = event(receipt, state.vault, "Requested");
  ensure(request.operation === operations[name], "Wrong operation in receipt");
  const finished = await step("finalize" + name, "sponsor", () =>
    waitForZama(() => client.prepareFinalization(request.id)));
  const result = event(finished, state.vault, "Finalized");
  ensure(result.id === request.id && result.operation === request.operation && result.awardId === request.awardId
    && result.outcome === success, name + " did not settle in full. Inspect state before taking further action.");
}

async function openProgram(demo, client) {
  const { accounts: { sponsor, triager }, state, step, save } = demo;
  const deployed = await step("deploy", "sponsor", async () => ({ data: creation(sponsor, triager) }));
  ensure(deployed.contractAddress && (!state.vault || isAddressEqual(state.vault, deployed.contractAddress)),
    "Wrong deployment");
  state.vault = deployed.contractAddress;
  save();
  console.log("V3 escrow", state.vault);
  await step("mint", "sponsor", async () => mint(sponsor));
  await step("approve", "sponsor", async () => approve());
  await step("wrap", "sponsor", async () => wrap(sponsor));
  const owner = client("sponsor", state.vault);
  let request;
  if (!state.transactions.open) {
    // Encrypt first, so a relayer outage cannot outlast the short token permission.
    request = await waitForZama(() => owner.prepareOpening(rewards, funding));
    await step("operator", "sponsor", async () =>
      setOperator(state.vault, Number((await rpc.getBlock()).timestamp) + operatorSeconds));
    ensure(await rpc.readContract({ address: token, abi: assets, functionName: "isOperator", args: [sponsor, state.vault] }),
      "Operator expired or inactive");
  }
  const opening = await step("open", "sponsor", async () => request);
  await step("revoke", "sponsor", async () => setOperator(state.vault, 0));
  await finalize(demo, owner, "Open", opening);
  ensure(await rpc.readContract({ address: state.vault, abi, functionName: "phase" }) === openPhase,
    "Program must be Open");
}

async function payAward(demo, client) {
  const { accounts: { triager, recipient }, keys, state, step, save } = demo;
  const { vault, awardId } = state;
  const owner = client("sponsor", vault), reviewer = client("triager", vault);
  const read = functionName => rpc.readContract({ address: vault, abi, functionName, args: [awardId] });
  if (state.transactions.triagerGas || await rpc.getBalance({ address: triager }) < triagerGas) {
    await step("triagerGas", "sponsor", async () => ({ to: triager, value: triagerGas }));
  }
  const authorized = await step("authorize", "triager", async () => {
    const consent = { awardId, recipient, nonce: BigInt(toHex(randomBytes(16))),
      deadline: (await rpc.getBlock()).timestamp + BigInt(operatorSeconds) };
    const signature = await keys.recipient.signTypedData(awardConsentTypedData(vault, consent));
    return reviewer.prepareAward({ ...consent, signature }, severity);
  });
  await finalize(demo, owner, "Reserve", authorized);
  // The sponsor sends the claim to show that the researcher needs no gas.
  const claimed = await step("claim", "sponsor", async () => {
    ensure(await read("statusOf") === reserved, "Award must be Reserved");
    state.balanceBefore = await rpc.readContract({
      address: token, abi: assets, functionName: "confidentialBalanceOf", args: [recipient],
    });
    save();
    return { to: vault, data: encodeFunctionData({ abi, functionName: "claim", args: [awardId] }) };
  });
  await finalize(demo, owner, "Claim", claimed);
  ensure(await read("statusOf") === paid && isAddressEqual(await read("recipientOf"), recipient), "Award is not Paid");
}

/** Compare the encrypted results with the plan. Each wallet reads only what the contracts let it read. */
async function checkAmounts({ accounts: { recipient }, state }, client) {
  const { vault, awardId } = state;
  const read = (functionName, args) => rpc.readContract({ address: vault, abi, functionName, args });
  const amount = async (reader, handle) =>
    handle === zeroHash ? 0n : waitForZama(() => reader.decryptAmount(handle));
  const researcher = client("recipient", vault), wallet = client("recipient", token), owner = client("sponsor", vault);
  const after = await rpc.readContract({
    address: token, abi: assets, functionName: "confidentialBalanceOf", args: [recipient],
  });
  ensure(await amount(researcher, await read("awardAmount", [awardId])) === reward, "Wrong locked reward");
  ensure(await amount(researcher, await read("awardTransferred", [awardId])) === reward, "Wrong payment");
  ensure(await amount(wallet, after) - await amount(wallet, state.balanceBefore) === reward, "Wrong wallet balance");
  ensure(await amount(owner, await read("available")) === deposit - reward, "Wrong remaining balance");
  console.log("Locked reward, payment, wallet balance and remaining budget all match");
}

async function run() {
  const demo = loadRun(false);
  if (demo.state.verified) return console.log("This V3 demo is already paid:", demo.state.vault);
  if (!demo.state.transactions.deploy) {
    ensure(await rpc.getBalance({ address: demo.accounts.sponsor }) >= minimumSponsorGas,
      "Fund the sponsor with at least 0.003 tBNB first");
  }
  const clients = [];
  const client = (role, contract) => {
    const created = connect(demo.keys[role], contract);
    clients.push(created);
    return created;
  };
  try {
    await openProgram(demo, client);
    await payAward(demo, client);
    await checkAmounts(demo, client);
    demo.state.verified = true;
    demo.save();
  } finally {
    clients.forEach(created => created.dispose());
  }
}

async function main() {
  const mode = process.argv[2];
  ensure(process.argv.length === 3 && ["check", "prepare", "run"].includes(mode), "Use check, prepare or run");
  ensure(await rpc.getChainId() === 97, "Expected BSC Testnet");
  if (mode === "check") {
    const { checkV3 } = await import("./check-v3.mjs");
    const used = await checkV3();
    return console.log("All steps passed. Total gas", String(Object.values(used).reduce((sum, gas) => sum + gas, 0n)));
  }
  if (mode === "run") return run();
  const { accounts } = loadRun(true);
  for (const [role, address] of Object.entries(accounts)) {
    console.log(role, address, formatEther(await rpc.getBalance({ address })), "tBNB");
  }
}

try {
  await main();
} catch (error) {
  // Do not print raw RPC requests, SDK contexts or accounts.
  console.error(error instanceof Error ? error.message.split("\n")[0].slice(0, 180) : "Testnet operation failed");
  process.exitCode = 1;
}
process.exit(process.exitCode ?? 0);
