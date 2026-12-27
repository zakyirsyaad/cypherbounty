import { encodeFunctionData, zeroHash, type Hex } from "viem";
import { bscTestnet } from "viem/chains";
import { programEscrowAbi as abi } from "./abiV3.ts";
import { createCipherBountyClient, type CipherBountyClientOptions } from "./client.ts";
import { operationNames } from "./escrow.ts";
import { awardConsentTypedData, checkProof, parseAmount, type AwardConsent } from "./input.ts";

/** Builds calldata only. The caller chooses when to simulate, sign and send it. */
export function createEscrowV3(options: CipherBountyClientOptions) {
  const { escrow: address, publicClient } = options;
  const sdk = createCipherBountyClient(options);
  const transaction = (data: Hex) => ({ to: address, data, chainId: bscTestnet.id } as const);

  async function readOperation(id: bigint) {
    const [index, awardId, handle] = await publicClient.readContract({
      address, abi, functionName: "operations", args: [id],
    });
    if (index === 0) return null;
    const operation = operationNames[index];
    if (!operation || handle === zeroHash) throw new Error("Invalid pending operation");
    return { id, operation, awardId, handle };
  }

  return {
    ...sdk,
    readOperation,
    /** The contract repeats these checks on encrypted values. Checking here avoids a wasted transaction. */
    async prepareOpening(table: readonly string[], deposit: string) {
      const amounts = table.map(parseAmount);
      if (amounts.length !== 4) throw new TypeError("Set one reward per severity");
      if (amounts.some((amount, i) => i > 0 && amount < amounts[i - 1])) {
        throw new RangeError("A higher severity cannot pay less");
      }
      if (parseAmount(deposit) < amounts[3]) throw new RangeError("The deposit must cover the highest reward");
      const { handles: [low, medium, high, critical, amount], inputProof } =
        await sdk.encryptAmounts([...table, deposit]);
      return transaction(encodeFunctionData({
        abi, functionName: "open", args: [[low, medium, high, critical], amount, inputProof],
      }));
    },
    async prepareFunding(amount: string) {
      const { encryptedAmount, inputProof } = await sdk.encryptAmount(amount);
      return transaction(encodeFunctionData({ abi, functionName: "fund", args: [encryptedAmount, inputProof] }));
    },
    async prepareAward({ signature, ...consent }: AwardConsent & { signature: Hex }, severity: number) {
      const { awardId, recipient, nonce, deadline } = awardConsentTypedData(address, consent).message;
      checkProof(signature);
      const { encryptedSeverity, inputProof } = await sdk.encryptSeverity(severity);
      return transaction(encodeFunctionData({
        abi, functionName: "authorizeAward",
        args: [awardId, recipient, nonce, deadline, signature, encryptedSeverity, inputProof],
      }));
    },
    async prepareFinalization(id: bigint) {
      const pending = await readOperation(id);
      if (!pending) throw new Error("Operation is no longer pending");
      const { result, decryptionProof } = await sdk.decryptResult(pending.handle);
      if ((await readOperation(id))?.handle !== pending.handle) {
        throw new Error("Operation changed while waiting for decryption");
      }
      return transaction(encodeFunctionData({ abi, functionName: "finalize", args: [id, result, decryptionProof] }));
    },
  };
}
