// Steps shared by the V3 testnet runs. Every transaction goes through createSteps, which never sends one twice.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodeFunctionData, isAddressEqual, keccak256, parseEther, parseEventLogs, toHex, zeroHash } from "viem";
import { programEscrowAbi as abi } from "../packages/chain/src/abiV3.ts";
import { awardConsentTypedData } from "../packages/chain/src/input.ts";
import { assets, rpc, token } from "./bsc-demo.ts";
import { demoAccounts, demoHome } from "./demo-accounts.ts";
import { createSteps, ensure, waitForZama } from "./testnet-steps.ts";
import {
  approve, connect, creation, mint, operatorSeconds, rewards, setOperator, wrap, wrapped,
} from "./v3-demo.mjs";

export const operations = { fund: 1, reserve: 2, claim: 3, refund: 4, open: 5 };
export const outcomes = { failed: 0, success: 1 };
export const phases = { open: 1, intakeClosed: 2, settled: 3 };
export const statuses = { needsFunds: 3, reserved: 4, paid: 6 };
const minimumSponsorGas = parseEther("0.003");
const triagerGas = parseEther("0.0003");

export const newAwardId = () => toHex(randomBytes(32));

export function loadRun(demo, { init = false, fresh } = {}) {
  const keys = demoAccounts(init);
  const accounts = {
    sponsor: keys.sponsor.address, triager: keys.triager.address, recipient: keys.recipient.address,
  };
  const creationHash = keccak256(creation(demo, accounts.sponsor, accounts.triager));
  const path = join(demoHome, demo.record);
  const state = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) :
    { chainId: 97, accounts, creationHash, ...fresh, transactions: {} };
  ensure(state.chainId === 97 && JSON.stringify(state.accounts) === JSON.stringify(accounts)
    && state.creationHash === creationHash, "Demo accounts or build changed. Inspect the existing V3 run.");
  function save() {
    writeFileSync(path + ".tmp", JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
    renameSync(path + ".tmp", path);
  }
  const clients = [];
  function client(role, contract = state.vault) {
    const created = connect(keys[role], contract);
    clients.push(created);
    return created;
  }
  const dispose = () => clients.forEach(created => created.dispose());
  const read = (functionName, ...args) => rpc.readContract({ address: state.vault, abi, functionName, args });
  const call = (functionName, ...args) => ({ to: state.vault, data: encodeFunctionData({ abi, functionName, args }) });
  return { demo, keys, accounts, state, save, client, dispose, read, call,
    ...createSteps({ rpc, keys, accounts, state, save }) };
}

function event(receipt, vault, eventName) {
  const logs = receipt.logs.filter(log => isAddressEqual(log.address, vault));
  const found = parseEventLogs({ abi, logs, eventName });
  ensure(found.length === 1, "Expected one " + eventName + " event");
  return found[0].args;
}

/** Settle exactly the operation that `receipt` requested, and require the expected public outcome. */
export async function finalize({ state, step }, client, name, receipt, operation, outcome = outcomes.success) {
  const request = event(receipt, state.vault, "Requested");
  ensure(request.operation === operation, "Wrong operation in receipt");
  const finished = await step(name, "sponsor", () => waitForZama(() => client.prepareFinalization(request.id)));
  const result = event(finished, state.vault, "Finalized");
  ensure(result.id === request.id && result.operation === operation && result.awardId === request.awardId
    && result.outcome === outcome, name + " has an unexpected outcome. Inspect state before taking further action.");
}

/** Encrypt before granting the short token permission, so a relayer outage cannot outlast it. */
export async function deposit(run, names, prepare) {
  const { accounts: { sponsor }, state, step } = run;
  let request;
  if (!state.transactions[names.deposit]) {
    request = await waitForZama(prepare);
    await step(names.operator, "sponsor", async () =>
      setOperator(state.vault, Number((await rpc.getBlock()).timestamp) + operatorSeconds));
    ensure(await rpc.readContract({
      address: token, abi: assets, functionName: "isOperator", args: [sponsor, state.vault],
    }), "Operator expired or inactive");
  }
  const receipt = await step(names.deposit, "sponsor", async () => request);
  await step(names.revoke, "sponsor", async () => setOperator(state.vault, 0));
  return receipt;
}

export async function openProgram(run, owner) {
  const { demo, accounts: { sponsor, triager }, state, step, save } = run;
  if (!state.transactions.deploy) {
    ensure(await rpc.getBalance({ address: sponsor }) >= minimumSponsorGas, "Fund the sponsor with at least 0.003 tBNB first");
  }
  const deployed = await step("deploy", "sponsor", async () => ({ data: creation(demo, sponsor, triager) }));
  ensure(deployed.contractAddress && (!state.vault || isAddressEqual(state.vault, deployed.contractAddress)),
    "Wrong deployment");
  state.vault = deployed.contractAddress;
  save();
  console.log("V3 escrow", state.vault);
  await step("mint", "sponsor", async () => mint(sponsor, wrapped(demo)));
  await step("approve", "sponsor", async () => approve(wrapped(demo)));
  await step("wrap", "sponsor", async () => wrap(sponsor, wrapped(demo)));
  const opening = await deposit(run, { operator: "operator", deposit: "open", revoke: "revoke" },
    () => owner().prepareOpening(rewards, demo.funding));
  await finalize(run, owner(), "finalizeOpen", opening, operations.open);
  ensure(await run.read("phase") === phases.open, "Program must be Open");
}

export async function fundTriager({ accounts: { triager }, state, step }) {
  if (state.transactions.triagerGas || await rpc.getBalance({ address: triager }) < triagerGas) {
    await step("triagerGas", "sponsor", async () => ({ to: triager, value: triagerGas }));
  }
}

/** The researcher signs the consent. The triager sends it with an encrypted severity. */
export function authorize({ accounts: { recipient }, keys, state, step }, reviewer, name, awardId, severity) {
  return step(name, "triager", async () => {
    const consent = { awardId, recipient, nonce: BigInt(toHex(randomBytes(16))),
      deadline: (await rpc.getBlock()).timestamp + BigInt(operatorSeconds) };
    const signature = await keys.recipient.signTypedData(awardConsentTypedData(state.vault, consent));
    return reviewer.prepareAward({ ...consent, signature }, severity);
  });
}

export const balanceHandle = address => rpc.readContract({
  address: token, abi: assets, functionName: "confidentialBalanceOf", args: [address],
});

export const decrypt = async (reader, handle) =>
  handle === zeroHash ? 0n : waitForZama(() => reader.decryptAmount(handle));
