import type { Address } from "viem";

let saved: { account: Address; storage: unknown } | undefined;

/** Keep one wallet's decryption permits in memory so it signs once per session, not once per reveal. */
export function credentialsFor<T>(account: Address, create: () => T): T {
  if (saved?.account !== account) saved = { account, storage: create() };
  return saved.storage as T;
}

export function forgetCredentials() { saved = undefined; }
