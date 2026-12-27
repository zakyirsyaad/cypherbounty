import type { Address } from "viem";
import { policySchema } from "@shared/policy";

export const emptyDraft = { title: "", description: "", scope: "", rules: "", triager: "",
  low: "", medium: "", high: "", critical: "", cap: "", settlement: "2" };
export type Field = keyof typeof emptyDraft;
export type Draft = Record<Field, string> & { testWindow?: boolean; editedAt?: number };
// Same order as the severities.
export const minimumFields = ["low", "medium", "high", "critical"] as const satisfies readonly Field[];

/** Drafts saved before V3 have no minimums. Fill them in instead of dropping the draft. */
export function readDraft(stored: string | null): Draft | undefined {
  if (!stored) return;
  try {
    const saved = JSON.parse(stored);
    if (typeof saved.title !== "string") return;
    const draft: Draft = { ...emptyDraft, ...saved };
    if (Object.keys(emptyDraft).some(key => typeof draft[key as Field] !== "string")) return;
    if (draft.settlement === "demo") return { ...draft, settlement: "2", testWindow: true };
    return { ...draft, testWindow: draft.testWindow === true };
  } catch { return; }
}

export function parseDraft(owner: Address, draft: Draft) {
  const days = Number(draft.settlement);
  return policySchema(owner).safeParse({
    version: 3, title: draft.title, description: draft.description, rules: draft.rules,
    minimums: minimumFields.map(field => draft[field]), cap: draft.cap, triager: draft.triager,
    scope: draft.scope.split(/\r?\n/).map(s => s.trim()).filter(Boolean),
    settlement: draft.testWindow ? 300 : Number.isInteger(days) ? days * 86400 : 0,
  });
}

/** The first problem of each form field. */
export function draftErrors(parsed: ReturnType<typeof parseDraft>) {
  const errors: Partial<Record<Field, string>> = {};
  if (parsed.success) return errors;
  for (const { path, message } of parsed.error.issues) {
    const field = path[0] === "minimums" ? minimumFields[Number(path[1] ?? 0)] : (path[0] ?? "settlement") as Field;
    errors[field] ??= field === "settlement" ? "Enter a whole number from 1 to 365." : message;
  }
  return errors;
}
