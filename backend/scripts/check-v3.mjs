// Run the V3 demos against the live BSC Testnet contracts with eth_simulateV1.
// Throwaway wallets, no gas and no broadcast. Zama receives only synthetic encrypted inputs.
import assert from "node:assert/strict";
import {
  encodeAbiParameters, encodeFunctionData, getContractAddress, keccak256, pad, parseEther, parseEventLogs, toHex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { programEscrowAbi as abi } from "../packages/chain/src/abiV3.ts";
import { awardConsentTypedData } from "../packages/chain/src/input.ts";
import { rpc } from "./bsc-demo.ts";
import {
  approve, connect, creation, critical, high, mint, operatorSeconds, rewards, setOperator, shortfall, single, wrap, wrapped,
} from "./v3-demo.mjs";
import { operations, phases, statuses } from "./v3-run.mjs";

const phaseSlot = 3n, awardsSlot = 11n, pendingSlot = 17n;
const afterReview = 1000n;
const word = value => pad(toHex(value), { size: 32 });

// A simulation has no KMS proof, so these storage writes stand in for finalize.
const opened = { slot: word(phaseSlot), value: word((BigInt(phases.open) << 224n) | (1n << 160n)) };
const idle = { slot: word(pendingSlot), value: word(0n) };

async function setup(demo) {
  const [sponsor, triager, recipient] = Array.from({ length: 3 }, () => privateKeyToAccount(generatePrivateKey()));
  const owner = sponsor.address;
  const vault = getContractAddress({ from: owner, nonce: 0n });
  const { timestamp } = await rpc.getBlock();
  const expiry = Number(timestamp) + operatorSeconds;
  const customer = connect(sponsor, vault), reviewer = connect(triager, vault);
  const send = (account, { to, data }) => ({ account, to, data });
  const byOwner = request => send(owner, request);
  const call = (functionName, ...args) => byOwner({ to: vault, data: encodeFunctionData({ abi, functionName, args }) });
  const awardIn = (awardId, status) => ({
    slot: keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [awardId, awardsSlot])),
    value: word((BigInt(status) << 160n) | BigInt(recipient.address)),
  });
  async function award(awardId, nonce, severity) {
    const consent = { awardId, recipient: recipient.address, nonce, deadline: BigInt(expiry) };
    const signature = await recipient.signTypedData(awardConsentTypedData(vault, consent));
    return send(triager.address, await reviewer.prepareAward({ ...consent, signature }, severity));
  }
  const amount = wrapped(demo);
  const opening = async () => [
    ["deploy", byOwner({ data: creation(demo, owner, triager.address) })],
    ["mint", byOwner(mint(owner, amount))],
    ["approve", byOwner(approve(amount))],
    ["wrap", byOwner(wrap(owner, amount))],
    ["operator", byOwner(setOperator(vault, expiry))],
    ["open", byOwner(await customer.prepareOpening(rewards, demo.funding)), operations.open],
    ["revoke", byOwner(setOperator(vault, 0))],
  ];
  const balance = parseEther("1");
  const balances = [{ address: owner, balance }, { address: triager.address, balance }];
  return { vault, expiry, timestamp, customer, byOwner, call, awardIn, award, opening, balances,
    dispose: () => { customer.dispose(); reviewer.dispose(); } };
}

/** Each stage is one block: its storage writes, optional time and [name, call, requested operation] steps. */
async function simulate({ vault, balances }, label, stages) {
  const blocks = await rpc.simulateBlocks({ blocks: stages.map(({ writes, time, steps }, i) => ({
    calls: steps.map(([, request]) => request),
    stateOverrides: i === 0 ? balances : writes ? [{ address: vault, stateDiff: writes }] : undefined,
    blockOverrides: time ? { time } : undefined,
  })) });
  let total = 0n;
  stages.forEach(({ steps }, i) => steps.forEach(([name, , operation], j) => {
    const result = blocks[i].calls[j];
    assert.equal(result.status, "success", label + " " + name + " failed: " + (result.error?.message ?? result.data));
    console.log(label, name, "gas", String(result.gasUsed));
    total += result.gasUsed;
    if (!operation) return;
    const requested = parseEventLogs({ abi, logs: result.logs, eventName: "Requested" });
    assert.deepEqual(requested.map(event => event.args.operation), [operation], name + " must request one result");
  }));
  return total;
}

export async function checkSingle() {
  const context = await setup(single);
  const { awardIn, award, call, opening } = context;
  const id = keccak256(toHex("simulated award"));
  try {
    return await simulate(context, "single", [
      { steps: await opening() },
      { writes: [opened, idle], steps: [["authorize", await award(id, 1n, high), operations.reserve]] },
      { writes: [awardIn(id, statuses.reserved)], steps: [["claim", call("claim", id), operations.claim]] },
    ]);
  } finally {
    context.dispose();
  }
}

export async function checkShortfall() {
  const context = await setup(shortfall);
  const { vault, expiry, timestamp, customer, awardIn, award, byOwner, call, opening } = context;
  const first = keccak256(toHex("first simulated award")), second = keccak256(toHex("second simulated award"));
  try {
    return await simulate(context, "shortfall", [
      { steps: await opening() },
      { writes: [opened, idle], steps: [
        ["authorizeFirst", await award(first, 1n, high), operations.reserve],
        ["authorizeSecond", await award(second, 2n, critical), operations.reserve],
      ] },
      { writes: [awardIn(first, statuses.reserved), awardIn(second, statuses.needsFunds)], steps: [
        ["operatorTopUp", byOwner(setOperator(vault, expiry))],
        ["topUp", byOwner(await customer.prepareFunding(shortfall.topUp)), operations.fund],
      ] },
      { writes: [idle], steps: [["retry", call("reserve", second), operations.reserve]] },
      { writes: [awardIn(second, statuses.reserved)], steps: [
        ["claimFirst", call("claim", first), operations.claim],
        ["claimSecond", call("claim", second), operations.claim],
        ["close", call("closeIntake")],
      ] },
      { time: timestamp + afterReview, steps: [["refund", call("refundAvailable"), operations.refund]] },
    ]);
  } finally {
    context.dispose();
  }
}
