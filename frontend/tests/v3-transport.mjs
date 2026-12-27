// Included only in the temporary integration app via webpack aliases.
import { toHex } from "viem";
export * from "./v2-transport.mjs";

// Overrides the V2 stand-in: a V3 opening encrypts five amounts and an award encrypts a severity.
export class ZamaSDK {
  async encrypt({ contractAddress, userAddress, values }) {
    return window.testProof("encrypt", { contractAddress, userAddress,
      values: values.map(({ type, value }) => ({ type, value: String(value) })) });
  }
  decryption = {
    async decryptValues(requests) {
      const amounts = await window.testProof("reveal", requests);
      return Object.fromEntries(requests.map(({ encryptedValue }, i) => [encryptedValue, BigInt(amounts[i])]));
    },
    async decryptPublicValues([handle]) {
      const { outcome, decryptionProof } = await window.testProof("finalize", { handle });
      return { clearValues: { [handle]: outcome }, abiEncodedClearValues: toHex(outcome, { size: 32 }), decryptionProof };
    },
  };
  terminate() {}
}
