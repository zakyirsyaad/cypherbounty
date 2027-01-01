import { decodeFunctionData, encodeFunctionData, isAddressEqual, parseAbi, parseEventLogs, zeroAddress,
  type Address, type Hex, type TransactionReceipt } from "viem";
import { chain } from "@shared/network";
import { token } from "@shared/program";
import type { Call } from "./transactions";

const abi = parseAbi([
  "function unwrap(address from, address to, bytes32 amount, bytes proof) returns (bytes32)",
  "function finalizeUnwrap(bytes32 id, uint64 amount, bytes proof)",
  "function unwrapRequester(bytes32 id) view returns (address)",
  "event UnwrapRequested(address indexed receiver, bytes32 indexed unwrapRequestId, bytes32 amount)",
  "event UnwrapFinalized(address indexed receiver, bytes32 indexed unwrapRequestId, bytes32 encryptedAmount, uint64 cleartextAmount)",
]);

export function unwrapCall(account: Address, amount: Hex, proof: Hex): Call {
  return { to: token, data: encodeFunctionData({ abi, functionName: "unwrap", args: [account, account, amount, proof] }) };
}
export function finishUnwrapCall(id: Hex, amount: bigint, proof: Hex): Call {
  return { to: token, data: encodeFunctionData({ abi, functionName: "finalizeUnwrap", args: [id, amount, proof] }) };
}

/** Finishing pays the recorded receiver, so only the request itself has to match the wallet. */
export function checkUnwrapCall(account: Address, to: Address, data: Hex) {
  if (to !== token) return false;
  try {
    const { functionName, args } = decodeFunctionData({ abi, data });
    return functionName === "finalizeUnwrap" ||
      (functionName === "unwrap" && isAddressEqual(args[0], account) && isAddressEqual(args[1], account));
  } catch { return false; }
}

// The ID is only in the receipt, and the token keeps no list per wallet. Hold it until the tokens arrive.
const storageKey = (account: Address) => "cb-unwrap:97:" + account;
const fallback = new Map<Address, string>();

export function savedUnwraps(account: Address): Hex[] {
  let saved = "";
  try { saved = localStorage.getItem(storageKey(account)) ?? ""; } catch { /* Use the copy in memory. */ }
  const ids = [...saved.split(":"), ...(fallback.get(account) ?? "").split(":")];
  return Array.from(new Set(ids)).filter((id): id is Hex => /^0x[a-f0-9]{64}$/.test(id));
}
function store(account: Address, ids: readonly Hex[]) {
  try {
    if (ids.length) localStorage.setItem(storageKey(account), ids.join(":"));
    else localStorage.removeItem(storageKey(account));
    fallback.delete(account);
  } catch { fallback.set(account, ids.join(":")); }
}
export function forgetUnwrap(account: Address, id: Hex) {
  store(account, savedUnwraps(account).filter(saved => saved !== id));
}

/** A confirmed receipt is the only proof that a request exists or has been paid. */
export function recordUnwraps(account: Address, logs: TransactionReceipt["logs"]): "requested" | "finished" | undefined {
  const events = parseEventLogs({ abi, logs: logs.filter(log => isAddressEqual(log.address, token)) })
    .filter(({ args }) => isAddressEqual(args.receiver, account));
  const ids = (name: typeof events[number]["eventName"]) => events.filter(event => event.eventName === name)
    .map(({ args }) => args.unwrapRequestId.toLowerCase() as Hex);
  const requested = ids("UnwrapRequested"), finished = ids("UnwrapFinalized");
  if (!requested.length && !finished.length) return undefined;
  store(account, Array.from(new Set([...savedUnwraps(account), ...requested])).filter(id => !finished.includes(id)));
  return finished.length ? "finished" : "requested";
}

const recentBlocks = 1000n;

/**
 * Anyone can finish a conversion, and the token always pays its receiver. If someone else is first, this wallet's
 * transaction reverts although the tokens arrived. The payment event proves that, or, if it is older than the
 * searched blocks, a request from this wallet's own receipt that the token no longer has to pay.
 */
export async function finishedByOther(account: Address, data: Hex, block: bigint,
  rpc: Pick<typeof chain, "getContractEvents" | "readContract"> = chain) {
  let call;
  try { call = decodeFunctionData({ abi, data }); } catch { return false; }
  if (call.functionName !== "finalizeUnwrap") return false;
  const [id] = call.args, saved = id.toLowerCase() as Hex;
  const paid = await rpc.getContractEvents({ address: token, abi, eventName: "UnwrapFinalized",
    args: { receiver: account, unwrapRequestId: id },
    fromBlock: block > recentBlocks ? block - recentBlocks : 0n, toBlock: block });
  if (!paid.length) {
    if (!savedUnwraps(account).includes(saved)) return false;
    // Reading at the block of the receipt keeps a node that is behind from answering.
    const requester = await rpc.readContract({ address: token, abi, functionName: "unwrapRequester", args: [id], blockNumber: block });
    if (!isAddressEqual(requester, zeroAddress)) return false;
  }
  forgetUnwrap(account, saved);
  return true;
}

/** Returns the requests the token still has to pay. A node that is behind can miss one, so this never deletes an ID. */
export async function openUnwraps(account: Address, rpc: Pick<typeof chain, "multicall"> = chain) {
  const ids = savedUnwraps(account);
  if (!ids.length) return [];
  const receivers = await rpc.multicall({ allowFailure: false,
    contracts: ids.map(id => ({ address: token, abi, functionName: "unwrapRequester", args: [id] }) as const) });
  return ids.filter((_, i) => isAddressEqual(receivers[i], account));
}
