"use client";
import { createContext, useContext } from "react";
import type { Session } from "@/components/wallet";
import type { Program } from "@shared/program";
import type { Call } from "./transactions";

/**
 * What a transaction has to wait for. By default no customer operation may be unanswered.
 * "independent" actions run next to one in V3. "wallet" actions touch only this wallet's tokens and always run.
 * A bigint finalizes that operation.
 */
export type ActionScope = bigint | "independent" | "wallet";
export type WalletAction = {
  session: Session; program: Program; busy: boolean;
  run: (name: string, prepare: () => Promise<Call>, scope?: ActionScope) => Promise<boolean>;
};
export const Actions = createContext<WalletAction | null>(null);
export function useActions() {
  const actions = useContext(Actions);
  if (!actions) throw new Error("Wallet actions need a Transactions parent");
  return actions;
}
