// The synthetic V3 programs that check-v3.mjs simulates and testnet-v3.mjs runs.
import { node } from "@zama-fhe/sdk/node";
import { createWalletClient, encodeFunctionData } from "viem";
import { bscTestnet as chain } from "viem/chains";
import { createEscrowV3 } from "../packages/chain/src/escrowV3.ts";
import { parseAmount } from "../packages/chain/src/input.ts";
import { deploymentData } from "../shared/deployment.ts";
import { policySchema } from "../shared/policy.ts";
import { assets, rpc, token, transport, usdc } from "./bsc-demo.ts";

export const rewards = ["0.5", "1", "2", "5"];
export const high = 2, critical = 3;
export const operatorSeconds = 1800;

/** One funded award. The program stays open. */
export const single = {
  record: "run-v3.json",
  title: "CipherBounty Severity",
  description: "A synthetic V3 program. The contract picks the reward from encrypted terms and an encrypted severity.",
  scope: ["CipherBounty V3 demo on BSC Testnet"],
  funding: "10",
};

/** Two awards from a deposit that covers only one of them, then a top-up, both payments and a refund. */
export const shortfall = {
  record: "run-v3-shortfall.json",
  title: "CipherBounty Shortfall",
  description: "A synthetic V3 program. A Critical reward waits for a top-up instead of being cut, then the rest is refunded.",
  scope: ["CipherBounty V3 shortfall demo on BSC Testnet"],
  funding: "5",
  topUp: "4",
};

export function demoPolicy({ title, description, scope }, owner, triager) {
  return policySchema(owner).parse({
    version: 3, title, description, scope,
    rules: "Send synthetic reports only. Do not test systems you do not own. Rewards use mock tokens without value.",
    triager,
    minimums: ["0.25", "0.5", "1", "3"],
    cap: "5",
    settlement: 300,
  });
}

export const creation = (demo, owner, triager) => deploymentData(owner, demoPolicy(demo, owner, triager));

const tokenCall = (to, functionName, args) => ({ to, data: encodeFunctionData({ abi: assets, functionName, args }) });
export const mint = (owner, amount) => tokenCall(usdc, "mint", [owner, amount]);
export const approve = amount => tokenCall(usdc, "approve", [token, amount]);
export const wrap = (owner, amount) => tokenCall(token, "wrap", [owner, amount]);
export const setOperator = (vault, expiry) => tokenCall(token, "setOperator", [vault, expiry]);
/** Everything one program needs is wrapped once, so its deposits reveal only their sum. */
export const wrapped = ({ funding, topUp }) => parseAmount(funding) + (topUp ? parseAmount(topUp) : 0n);

/** Bind one wallet to one contract. Pass the token address to read wallet balances. */
export function connect(account, contract) {
  return createEscrowV3({
    escrow: contract, publicClient: rpc,
    walletClient: createWalletClient({ chain, account, transport }),
    relayer: node({ timeout: 90_000 }),
  });
}
