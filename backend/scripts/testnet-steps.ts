import { setTimeout as delay } from "node:timers/promises";
import {
  isAddressEqual, keccak256, parseEther,
  type Address, type Hex, type PublicClient, type TransactionReceipt,
} from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { bscTestnet as chain } from "viem/chains";

export type Role = "sponsor" | "triager" | "recipient";
export type Request = { to?: Address; data?: Hex; value?: bigint };
type Rpc = Pick<PublicClient, "getChainId" | "getTransactionCount" | "estimateGas" | "getGasPrice" |
  "getBalance" | "sendRawTransaction" | "waitForTransactionReceipt">;
type Options = {
  rpc: Rpc;
  keys: Record<Role, PrivateKeyAccount>;
  accounts: Record<Role, Address>;
  state: { transactions: Record<string, Hex>; verified?: boolean };
  save: () => void;
  log?: (...values: unknown[]) => void;
};

const maxGas = 8_000_000n;
const maxGasPrice = 200_000_000n;
const maxTransfer = parseEther("0.0005");

export function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** Send each named transaction at most once, on BSC Testnet only. */
export function createSteps({ rpc, keys, accounts, state, save, log = console.log }: Options) {
  async function confirmed(hash: Hex): Promise<TransactionReceipt> {
    const receipt = await rpc.waitForTransactionReceipt({ hash, confirmations: 3, timeout: 90_000 });
    ensure(receipt.status === "success" && receipt.transactionHash === hash, "Check failed or replaced tx " + hash);
    return receipt;
  }

  // Persist the deterministic transaction hash before the first send. On interrupted
  // runs resolve the same receipt. Never issue another transfer after an uncertain RPC response.
  async function step(name: string, role: Role, build: () => Promise<Request>) {
    const account = keys[role];
    if (!state.transactions[name]) {
      ensure(!state.verified, "Completed demo has a missing transaction. Verify its receipts first.");
      const request = await build();
      ensure(await rpc.getChainId() === chain.id, "Wrong network");
      const [nonce, estimate, price, funds] = await Promise.all([
        rpc.getTransactionCount({ address: account.address, blockTag: "pending" }),
        rpc.estimateGas({ account: account.address, ...request }),
        rpc.getGasPrice(), rpc.getBalance({ address: account.address }),
      ]);
      const gas = estimate * 13n / 10n + 10_000n;
      const value = request.value ?? 0n;
      ensure(price > 0n && price <= maxGasPrice && gas <= maxGas, "Unexpected gas for " + name);
      ensure(value === 0n || (role === "sponsor" && value <= maxTransfer &&
        (request.to === accounts.triager || request.to === accounts.recipient)), "Unexpected transfer");
      ensure(gas * price + value <= funds, "Insufficient tBNB for " + name);
      const raw = await account.signTransaction({
        type: "legacy", chainId: chain.id, nonce, gas, gasPrice: price, value,
        to: request.to, data: request.data ?? "0x",
      });
      const hash = keccak256(raw);
      state.transactions[name] = hash;
      save();
      log(name, hash);
      ensure(await rpc.sendRawTransaction({ serializedTransaction: raw }) === hash, "Unexpected tx hash");
    }
    const receipt = await confirmed(state.transactions[name]);
    ensure(isAddressEqual(receipt.from, account.address), "Unexpected sender");
    log(name, "confirmed in block", String(receipt.blockNumber));
    return receipt;
  }

  return { confirmed, step };
}

/** Proofs arrive some time after the request. Retrying a read is safe, sending again is not. */
export async function waitForZama<T>(action: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await action();
    } catch (error) {
      if (attempt === 6) throw error;
      console.log("Waiting for Zama", attempt, error instanceof Error ? error.name : "pending");
      await delay(5000);
    }
  }
}
