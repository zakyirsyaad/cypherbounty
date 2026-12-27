// The synthetic V3 program that check-v3.mjs simulates and testnet-v3.mjs runs.
import { node } from "@zama-fhe/sdk/node";
import { createWalletClient, encodeFunctionData } from "viem";
import { bscTestnet as chain } from "viem/chains";
import { createEscrowV3 } from "../packages/chain/src/escrowV3.ts";
import { parseAmount } from "../packages/chain/src/input.ts";
import { deploymentData } from "../shared/deployment.ts";
import { policySchema } from "../shared/policy.ts";
import { assets, rpc, token, transport, usdc } from "./bsc-demo.ts";

export const rewards = ["0.5", "1", "2", "5"];
export const severity = 2;
export const reward = parseAmount(rewards[severity]);
export const funding = "10";
export const deposit = parseAmount(funding);
export const operatorSeconds = 1800;

export function demoPolicy(owner, triager) {
  return policySchema(owner).parse({
    version: 3,
    title: "CipherBounty Severity",
    description: "A synthetic V3 program. The contract picks the reward from encrypted terms and an encrypted severity.",
    scope: ["CipherBounty V3 demo on BSC Testnet"],
    rules: "Send synthetic reports only. Do not test systems you do not own. Rewards use mock tokens without value.",
    triager,
    minimums: ["0.25", "0.5", "1", "3"],
    cap: "5",
    settlement: 300,
  });
}

export const creation = (owner, triager) => deploymentData(owner, demoPolicy(owner, triager));

const tokenCall = (to, functionName, args) => ({ to, data: encodeFunctionData({ abi: assets, functionName, args }) });
export const mint = owner => tokenCall(usdc, "mint", [owner, deposit]);
export const approve = () => tokenCall(usdc, "approve", [token, deposit]);
export const wrap = owner => tokenCall(token, "wrap", [owner, deposit]);
export const setOperator = (vault, expiry) => tokenCall(token, "setOperator", [vault, expiry]);

/** Bind one wallet to one contract. Pass the token address to read wallet balances. */
export function connect(account, contract) {
  return createEscrowV3({
    escrow: contract, publicClient: rpc,
    walletClient: createWalletClient({ chain, account, transport }),
    relayer: node({ timeout: 90_000 }),
  });
}
