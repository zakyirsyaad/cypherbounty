import { bytesToHex, getAddress, sha256, stringToBytes, type Address, type Hex } from "viem";

// A wallet account signs the same text the same way every time, so its signature can lock a key like a passphrase.
// The lock ID is random and only in the key file. Without the file, nobody can ask a wallet for the right signature.
const label = "Hushbug wallet lock 1 ";

export const newLock = () => bytesToHex(crypto.getRandomValues(new Uint8Array(16))).slice(2);

/** Changing this text or `lockSecret` makes existing keys impossible to open. Add a new lock version instead. */
export const lockStatement = (account: Address, vault: Address, lock: string) => [
  "Open my Hushbug report key.", "",
  "Sign this only in Hushbug. The signature opens the key file on your device. It costs no gas.", "",
  "BSC Testnet (97)", "Escrow " + getAddress(vault), "Account " + getAddress(account), "Key " + lock,
].join("\n");

/** Returns nothing if the signature is not from a plain wallet account. */
export function lockSecret(signature: Hex) {
  // Smart accounts answer with other lengths. The last byte has two notations, so it stays out of the secret.
  if (!/^0x[0-9a-f]{130}$/i.test(signature)) return undefined;
  return sha256(stringToBytes(label.toLowerCase() + signature.slice(2, 130).toLowerCase())).slice(2);
}

/** Notes the lock in the comment line of the key file. The public key doesn't include that line. */
export const lockWith = (armor: string, lock: string) => armor.replace(/\r?\n/, "\nComment: " + label + lock + "\n");

export const walletLock = (armor?: string | null) =>
  armor?.match(/-----BEGIN PGP PRIVATE KEY BLOCK-----\r?\nComment: Hushbug wallet lock 1 ([0-9a-f]{32})\r?\n/)?.[1];

// Without letters and digits that look alike.
const letters = "abcdefghjkmnpqrstuvwxyz23456789";

/** Five groups of five characters, about 123 bits. */
export function suggestPassphrase() {
  const picked: string[] = [];
  while (picked.length < 25) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    // Dropping the last few values keeps every letter equally likely.
    if (byte < 256 - 256 % letters.length) picked.push(letters[byte % letters.length]);
  }
  return picked.join("").replace(/.{5}(?=.)/g, "$&-");
}
