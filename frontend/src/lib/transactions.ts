import { createPublicClient, decodeFunctionData, http, isAddressEqual, keccak256, parseEventLogs,
  type Address, type Hex, type Transaction, type TransactionReceipt } from "viem";
import { bscTestnet } from "viem/chains";
import type { createCipherBountyClient } from "@chain/src/client";
import type { createEscrow } from "@chain/src/escrow";
import type { createEscrowV3 } from "@chain/src/escrowV3";
import { createReceiptReader, dataSeedUrl, publicNodeUrl } from "@chain/src/history";
import { assertWallet } from "./use-wallet";
import { credentialsFor } from "./credentials";
import { Notice, walletFailure } from "./api";
import { chain } from "@shared/network";
import { automatic, escrowAt, operations, token, tokenAbi, type Project } from "@shared/program";
import { checkUnwrapCall } from "./unwrapping";
import { checkWrappingCall, underlying, wrappingState } from "./wrapping";
import type { Session } from "@/components/wallet";

export type Call = { to: Address; data: Hex };
type LegacyClient = ReturnType<typeof createEscrow>;
type V3Client = ReturnType<typeof createEscrowV3>;
type TokenClient = ReturnType<typeof createCipherBountyClient>;
// The calls that work the same way for every escrow version.
type Client = Pick<LegacyClient, "decryptAmount" | "prepareFunding" | "prepareFinalization">;

async function zamaOptions(session: Session, escrow: Address) {
  const [{ MemoryStorage }, { web }] = await Promise.all([import("@zama-fhe/sdk"), import("@zama-fhe/sdk/web")]);
  return {
    publicClient: chain, walletClient: session.wallet, escrow,
    relayer: web({ offloadWorker: "/fhe-worker.js", timeout: 120_000 }),
    storage: credentialsFor(session.account, () => new MemoryStorage()),
  };
}

export async function withZamaV3<T>(session: Session, fn: (sdk: V3Client) => Promise<T>, scope = session.project.address) {
  const [{ createEscrowV3 }, options] = await Promise.all([import("@chain/src/escrowV3"), zamaOptions(session, scope)]);
  const client = createEscrowV3(options);
  try { return await fn(client); }
  finally { client.dispose(); }
}

/** V1 and V2, where the customer enters the reward. */
export async function withZamaLegacy<T>(session: Session, fn: (sdk: LegacyClient) => Promise<T>,
  scope = session.project.address) {
  const [{ createEscrow }, options] = await Promise.all([import("@chain/src/escrow"), zamaOptions(session, scope)]);
  const client = createEscrow(options);
  try { return await fn(client); }
  finally { client.dispose(); }
}

export function withZama<T>(session: Session, fn: (sdk: Client) => Promise<T>, scope = session.project.address) {
  return automatic(session.project) ? withZamaV3(session, fn, scope) : withZamaLegacy(session, fn, scope);
}

/** Inputs for a token call are bound to the token, not to an escrow. */
export async function withToken<T>(session: Session, fn: (sdk: TokenClient) => Promise<T>) {
  const [{ createCipherBountyClient }, options] = await Promise.all([import("@chain/src/client"), zamaOptions(session, token)]);
  const client = createCipherBountyClient(options);
  try { return await fn(client); }
  finally { client.dispose(); }
}

/** The customer prepares funding here. Any wallet can convert its own tokens. */
async function checkTokenCall({ account, project }: Session, request: Call) {
  if (checkUnwrapCall(account, request.to, request.data)) return;
  if (project.owner !== account) throw new Notice("Use the customer wallet.");
  let operator;
  if (request.to === token) {
    try { operator = decodeFunctionData({ abi: tokenAbi, data: request.data }); } catch { /* Check wrap below. */ }
  }
  if (operator?.functionName === "setOperator") {
    if (!isAddressEqual(operator.args[0], project.address)) throw new Notice("Unexpected operator.");
    return;
  }
  const call = checkWrappingCall(account, request.to, request.data);
  const { balance, allowance } = await wrappingState(account);
  if (call.functionName === "wrap" && (balance < call.args[1] || allowance !== call.args[1])) {
    throw new Notice("Check your mock balance and approve the exact amount.");
  }
}

export async function send(session: Session, request: Call) {
  const { address, runtimeHash } = session.project;
  if (request.to !== address && request.to !== token && request.to !== underlying) throw new Notice("Unexpected contract address.");
  const [network, code] = await Promise.all([chain.getChainId(), chain.getCode({ address })]);
  if (network !== 97 || !code || keccak256(code) !== runtimeHash) throw new Notice("Cannot verify the program contract.");
  if (request.to !== address) await checkTokenCall(session, request);
  const gas = await chain.estimateGas({ ...request, account: session.account });
  const signer = await assertWallet(session.wallet);
  let hash: Hex;
  try {
    hash = await session.wallet.sendTransaction({
      chain: bscTestnet, account: signer, to: request.to, data: request.data, gas: gas * 13n / 10n + 10_000n,
    });
  } catch (err) {
    if (walletFailure(err)) throw err;
    throw new Notice("The wallet didn’t return a hash. Check your wallet activity before sending again.");
  }
  if (typeof hash !== "string" || !/^0x[0-9a-f]{64}$/i.test(hash)) {
    throw new Notice("The wallet returned an invalid hash. Check your wallet activity before sending again.");
  }
  return hash.toLowerCase() as Hex;
}

const readReceipt = createReceiptReader();
const transactionReaders = [publicNodeUrl, dataSeedUrl].map(url => createPublicClient({
  chain: bscTestnet, transport: http(url, { timeout: 4000, retryCount: 0 }),
}));

// A successful RPC null skips viem's transport fallback. The other provider
// can still have the original mempool entry or an older confirmed transaction.
export async function readTransaction(hash: Hex) {
  for (const client of transactionReaders) {
    const tx = await client.getTransaction({ hash }).catch(() => null);
    if (tx?.hash === hash && (tx.chainId === undefined || tx.chainId === bscTestnet.id)) return tx;
  }
}

export async function waitForReceipt(hash: Hex, recovering = false, onOriginal?: (tx: Transaction) => void) {
  // A provider can answer null for an older receipt without triggering viem's
  // transport fallback. Look up saved transactions on both providers first.
  if (recovering) {
    const receipt = await readReceipt(hash).catch(() => null);
    if (!receipt) {
      if (onOriginal) {
        const original = await readTransaction(hash);
        if (original) onOriginal(original);
      }
      throw new Notice("No receipt found yet. Check the hash on BscScan or look for a replacement in your wallet.");
    }
    const [network, tip] = await Promise.all([chain.getChainId(), chain.getBlockNumber()]);
    if (network !== bscTestnet.id) throw new Notice("Could not verify the receipt on BSC Testnet.");
    if (tip < receipt.blockNumber + 2n) {
      throw new Notice("Waiting for three confirmations. Check this transaction again in a moment.");
    }
    const block = await chain.getBlock({ blockNumber: receipt.blockNumber });
    if (block.hash !== receipt.blockHash || block.number !== receipt.blockNumber) {
      throw new Notice("This receipt is no longer on the current chain. Check again in a moment.");
    }
    return receipt;
  }
  // Capture the original nonce while the transaction is still visible in
  // the mempool. A speed-up can make the old hash disappear from both RPCs.
  if (onOriginal) {
    const mined = await chain.getTransactionReceipt({ hash }).catch(() => null);
    if (!mined || await chain.getBlockNumber().catch(() => 0n) < mined.blockNumber + 2n) {
      const original = await readTransaction(hash);
      if (original) onOriginal(original);
    }
  }
  return chain.waitForTransactionReceipt({
    hash, confirmations: 3, timeout: 90_000,
    onReplaced: ({ replacedTransaction }) => onOriginal?.(replacedTransaction),
  });
}

function declined(operation: number, project: Pick<Project, "version">) {
  if (operation === 2) return automatic(project) ?
    "The program balance doesn’t cover this reward yet. Nothing was locked. Try again after the customer adds funds." :
    "Reservation declined. No budget was deducted. Revise the amount.";
  if (operation === 5) return "Opening declined. No tokens moved. Check your cUSDCMock balance and the rewards, then try again.";
  if (operation === 6) return "The available balance doesn’t cover one Critical reward. Add funds, then prove it again.";
  return operations[operation] + " failed. No tokens moved.";
}

export function settlement(receipt: Pick<TransactionReceipt, "logs">, expected: bigint,
  project: Pick<Project, "address" | "version">) {
  const escrow = escrowAt(project.address);
  const logs = receipt.logs.filter(log => isAddressEqual(log.address, escrow.address));
  const events = parseEventLogs({ logs, abi: escrow.abi, eventName: "Finalized" });
  if (events.length !== 1 || events[0].args.id !== expected) throw new Notice("Could not confirm the expected result.");
  const { operation, outcome } = events[0].args;
  if (outcome === 2) return "Partial transfer. Review the balances before taking further action.";
  if (outcome === 0) return declined(operation, project);
  return operations[operation] + " confirmed.";
}
