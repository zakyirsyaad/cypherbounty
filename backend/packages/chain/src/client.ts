import { MemoryStorage, ZamaSDK, type GenericStorage } from "@zama-fhe/sdk";
import { bscTestnet } from "@zama-fhe/sdk/chains";
import type { NodeRelayerConfig } from "@zama-fhe/sdk/node";
import { createConfig } from "@zama-fhe/sdk/viem";
import { web } from "@zama-fhe/sdk/web";
import {
  isAddressEqual, maxUint64, toHex,
  type Address, type Hex, type PublicClient, type WalletClient,
} from "viem";

import { checkAddress, checkWord, checkProof, parseAmount } from "./input.ts";
export { parseAmount, awardConsentTypedData, type AwardConsent } from "./input.ts";

export interface CipherBountyClientOptions {
  escrow: Address;
  publicClient: PublicClient;
  walletClient: WalletClient;
  /** Defaults to browser encryption. For scripts pass node() from @zama-fhe/sdk/node. */
  relayer?: ReturnType<typeof web> | NodeRelayerConfig;
  /** Holds decryption permits and decrypted amounts. Share it only between clients of the same wallet. */
  storage?: GenericStorage;
}

const permitDays = 1;

/** Bind one connected wallet to one escrow. Dispose and recreate on account or chain changes. */
export function createCipherBountyClient({
  escrow, publicClient, walletClient, relayer = web(), storage = new MemoryStorage(),
}: CipherBountyClientOptions) {
  checkAddress(escrow);
  if (!walletClient.account) throw new Error("Connect a wallet account first");
  const userAddress = walletClient.account.address;
  checkAddress(userAddress);
  const chainId = bscTestnet.id;
  if (walletClient.chain?.id !== chainId || publicClient.chain?.id !== chainId) {
    throw new Error("Both clients must use BSC Testnet (97)");
  }
  const sdk = new ZamaSDK(createConfig({
    chains: [bscTestnet], relayers: { [chainId]: relayer },
    publicClient, walletClient, storage, telemetry: false,
    permitTTL: permitDays, transportKeyPairTTL: permitDays * 86400,
  }));
  let disposed = false;
  async function checkSession() {
    if (disposed) throw new Error("Client disposed");
    const [rpcChain, walletChain, [active]] = await Promise.all([
      publicClient.getChainId(), walletClient.getChainId(), walletClient.getAddresses(),
    ]);
    if (disposed || rpcChain !== chainId || walletChain !== chainId ||
        !active || !isAddressEqual(active, userAddress)) {
      throw new Error("Wallet or network changed. Reconnect to BSC Testnet (97)");
    }
  }

  async function encrypt(type: "euint8" | "euint64", values: bigint[]) {
    await checkSession();
    const { encryptedValues: handles, inputProof } = await sdk.encrypt({
      contractAddress: escrow, userAddress, values: values.map(value => ({ type, value })),
    });
    if (handles.length !== values.length) throw new Error("Missing encrypted value");
    handles.forEach(checkWord);
    checkProof(inputProof);
    await checkSession();
    return { handles, inputProof };
  }

  async function decryptAmounts(handles: readonly Hex[], width: 64 | 128 = 64): Promise<bigint[]> {
    handles.forEach(checkWord);
    await checkSession();
    const values = await sdk.decryption.decryptValues(
      handles.map(encryptedValue => ({ contractAddress: escrow, encryptedValue })));
    await checkSession();
    return handles.map(handle => {
      const value = values[handle] ?? values[handle.toLowerCase() as Hex];
      if (typeof value !== "bigint" || value < 0n || value > (width === 128 ? (1n << 128n) - 1n : maxUint64)) {
        throw new Error("Invalid decrypted amount");
      }
      return value;
    });
  }

  /** Anyone can request this. The network only answers for values a contract made public. */
  async function decryptPublic(handle: Hex) {
    checkWord(handle);
    await checkSession();
    const { clearValues, abiEncodedClearValues, decryptionProof } =
      await sdk.decryption.decryptPublicValues([handle]);
    await checkSession();
    return { value: clearValues[handle] ?? clearValues[handle.toLowerCase() as Hex], abiEncodedClearValues, decryptionProof };
  }

  return {
    async encryptAmount(input: string) {
      const { handles: [encryptedAmount], inputProof } = await encrypt("euint64", [parseAmount(input)]);
      return { encryptedAmount, inputProof };
    },

    /** Several amounts share one proof, so they must be sent in the same transaction. */
    encryptAmounts: async (inputs: readonly string[]) => encrypt("euint64", inputs.map(parseAmount)),

    async encryptSeverity(severity: number) {
      if (![0, 1, 2, 3].includes(severity)) throw new RangeError("Unknown severity");
      const { handles: [encryptedSeverity], inputProof } = await encrypt("euint8", [BigInt(severity)]);
      return { encryptedSeverity, inputProof };
    },

    /** The contract must verify the proof against the pending handle before marking anything paid. */
    async decryptResult(handle: Hex) {
      const { value: result, abiEncodedClearValues, decryptionProof } = await decryptPublic(handle);
      if ((result !== 0 && result !== 1 && result !== 2) ||
          abiEncodedClearValues !== toHex(result, { size: 32 })) {
        throw new Error("Invalid escrow result");
      }
      checkProof(decryptionProof);
      return { result, abiEncodedClearValues, decryptionProof } as const;
    },

    async decryptPublicAmount(handle: Hex) {
      const { value: amount, abiEncodedClearValues, decryptionProof } = await decryptPublic(handle);
      if (typeof amount !== "bigint" || amount < 0n || amount > maxUint64 ||
          abiEncodedClearValues !== toHex(amount, { size: 32 })) {
        throw new Error("Invalid public amount");
      }
      checkProof(decryptionProof);
      return { amount, decryptionProof };
    },

    /** The SDK obtains a wallet-signed permit scoped to this escrow, never a public decryption. */
    decryptAmounts,
    async decryptAmount(handle: Hex, width: 64 | 128 = 64) {
      return (await decryptAmounts([handle], width))[0];
    },

    dispose() {
      disposed = true;
      sdk.terminate();
    },
  };
}
