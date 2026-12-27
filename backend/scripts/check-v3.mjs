// Run the V3 demo against the live BSC Testnet contracts with eth_simulateV1.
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
  approve, connect, creation, funding, mint, operatorSeconds, rewards, setOperator, severity, wrap,
} from "./v3-demo.mjs";

const phaseSlot = 3n, awardsSlot = 11n, pendingSlot = 17n;
const open = 1n, reserved = 4n;
const word = value => pad(toHex(value), { size: 32 });

// A simulation has no KMS proof, so these overrides stand in for the two finalize calls.
const opened = vault => ({ address: vault, stateDiff: [
  { slot: word(phaseSlot), value: word((open << 224n) | (1n << 160n)) },
  { slot: word(pendingSlot), value: word(0n) },
] });
const locked = (vault, awardId, recipient) => ({ address: vault, stateDiff: [{
  slot: keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [awardId, awardsSlot])),
  value: word((reserved << 160n) | BigInt(recipient)),
}] });

export async function checkV3() {
  assert.equal(await rpc.getChainId(), 97);
  const [sponsor, triager, recipient] = Array.from({ length: 3 }, () => privateKeyToAccount(generatePrivateKey()));
  const owner = sponsor.address;
  const vault = getContractAddress({ from: owner, nonce: 0n });
  const awardId = keccak256(toHex("simulated award"));
  const { timestamp } = await rpc.getBlock();
  const expiry = Number(timestamp) + operatorSeconds;
  const consent = { awardId, recipient: recipient.address, nonce: 1n, deadline: BigInt(expiry) };

  const customer = connect(sponsor, vault), reviewer = connect(triager, vault);
  try {
    console.log("Encrypting synthetic rewards and severity with the Zama testnet relayer");
    const opening = await customer.prepareOpening(rewards, funding);
    const signature = await recipient.signTypedData(awardConsentTypedData(vault, consent));
    const award = await reviewer.prepareAward({ ...consent, signature }, severity);
    const from = (account, { to, data }) => ({ account, to, data });
    const steps = [
      ["deploy", from(owner, { data: creation(owner, triager.address) })],
      ["mint", from(owner, mint(owner))],
      ["approve", from(owner, approve())],
      ["wrap", from(owner, wrap(owner))],
      ["operator", from(owner, setOperator(vault, expiry))],
      ["open", from(owner, opening)],
      ["revoke", from(owner, setOperator(vault, 0))],
      ["authorize", from(triager.address, award)],
      ["claim", from(owner, { to: vault, data: encodeFunctionData({ abi, functionName: "claim", args: [awardId] }) })],
    ];
    const calls = steps.map(([, call]) => call);
    const gas = parseEther("1");
    const blocks = await rpc.simulateBlocks({ blocks: [
      { calls: calls.slice(0, 7), stateOverrides: [{ address: owner, balance: gas }, { address: triager.address, balance: gas }] },
      { calls: calls.slice(7, 8), stateOverrides: [opened(vault)] },
      { calls: calls.slice(8), stateOverrides: [locked(vault, awardId, recipient.address)] },
    ] });
    const results = blocks.flatMap(block => block.calls);
    assert.equal(results.length, steps.length);
    const used = Object.fromEntries(steps.map(([name], i) => {
      const result = results[i];
      assert.equal(result.status, "success", name + " failed: " + (result.error?.message ?? result.data));
      console.log(name, "gas", String(result.gasUsed));
      return [name, result.gasUsed];
    }));
    for (const [step, operation] of [["open", 5], ["authorize", 2], ["claim", 3]]) {
      const logs = results[steps.findIndex(([name]) => name === step)].logs;
      const [requested, ...extra] = parseEventLogs({ abi, logs, eventName: "Requested" });
      assert.ok(requested && extra.length === 0, step + " must request one result");
      assert.equal(requested.args.operation, operation);
    }
    return used;
  } finally {
    customer.dispose();
    reviewer.dispose();
  }
}
