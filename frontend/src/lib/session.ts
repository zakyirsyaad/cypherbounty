import type { Address } from "viem";
import { api } from "./api";
import { forgetCredentials } from "./credentials";
import { logins, type Login } from "./roles";

export type Authenticated = { wallet: Address; role: Login };

export async function readSession(account: Address, signal?: AbortSignal): Promise<Login | null> {
  const current = await api<Authenticated | { wallet: null }>("auth/session", account, undefined, signal);
  if (current.wallet === account && Object.hasOwn(logins, current.role)) return current.role;
  forgetCredentials();
  return null;
}
