import { isAddressEqual, parseAbi, parseEventLogs, type ContractFunctionParameters } from "viem";
import { createReceiptReader } from "@chain/src/history";
import { programEscrowAbi } from "@chain/src/abiV2";
import { chain, serverRpc } from "@shared/network";
import { receipts, storedReward, type AccessResult, type Proof, type ReceiptResult } from "@shared/demo";
import { escrowV3At } from "@shared/program";

export function demoReader(rpc = chain, read = createReceiptReader(serverRpc)) {
  let pending: Promise<ReceiptResult[]> | undefined;
  async function check(item: Proof, head: bigint): Promise<ReceiptResult> {
    const { hash, address, operation, outcome, awardId } = item;
    const mismatch = { hash, state: "mismatch" } as const;
    try {
      const receipt = await read(hash);
      if (receipt.transactionHash !== hash || receipt.status !== "success" ||
        !receipt.to || !isAddressEqual(receipt.to, address)) return mismatch;
      if (receipt.blockNumber + 2n > head) return { hash, state: "unavailable" };
      const logs = receipt.logs.filter(log => isAddressEqual(log.address, address));
      const events = parseEventLogs({ abi: programEscrowAbi, eventName: "Finalized", logs, strict: true });
      const event = events[0];
      if (events.length !== 1 || event.removed || event.transactionHash !== hash || event.logIndex === null ||
        event.blockHash !== receipt.blockHash || event.blockNumber !== receipt.blockNumber ||
        event.args.operation !== operation || event.args.awardId !== awardId || event.args.outcome !== outcome) {
        return mismatch;
      }
      const block = await rpc.getBlock({ blockNumber: receipt.blockNumber });
      if (!block.hash || block.hash !== receipt.blockHash || block.number !== receipt.blockNumber) return mismatch;
      return { hash, state: "verified", block: String(receipt.blockNumber) };
    } catch {
      return { hash, state: "unavailable" };
    }
  }

  async function query() {
    const [id, head] = await Promise.all([rpc.getChainId(), rpc.getBlockNumber()]);
    if (id !== 97) throw new Error("Unexpected network");
    return Promise.all(receipts.map(item => check(item, head)));
  }
  return () => pending ??= query().finally(() => { pending = undefined; });
}

export const checkDemo = demoReader();

const accessAbi = parseAbi([
  "function persistAllowed(bytes32 handle, address account) view returns (bool)",
  "function isAllowedForDecryption(bytes32 handle) view returns (bool)",
]);

/** Reads who may decrypt one paid reward. It never requests a decryption. */
export function accessReader(rpc: Pick<typeof chain, "getChainId" | "getBlockNumber" | "multicall"> = chain) {
  const { address, awardId, handle, acl, readers } = storedReward;
  return async (): Promise<AccessResult> => {
    const [id, blockNumber] = await Promise.all([rpc.getChainId(), rpc.getBlockNumber()]);
    if (id !== 97) throw new Error("Unexpected network");
    const permission = { address: acl, abi: accessAbi };
    const contracts: ContractFunctionParameters[] = [
      { ...escrowV3At(address), functionName: "awardAmount", args: [awardId] },
      ...readers.map(({ account }) => account ?
        { ...permission, functionName: "persistAllowed", args: [handle, account] } :
        { ...permission, functionName: "isAllowedForDecryption", args: [handle] }),
    ];
    const [stored, ...allowed] = await rpc.multicall({ blockNumber, allowFailure: false, contracts });
    return { block: String(blockNumber), states: readers.map((reader, i) =>
      stored === handle && allowed[i] === reader.allowed ? "verified" : "mismatch") };
  };
}

export const checkAccess = accessReader();
