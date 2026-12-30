import { parseAmount } from "@chain/src/input";
import { display, severities, type PerSeverity, type Policy } from "@shared/program";

export type OpeningCheck = { rewards: PerSeverity<string | undefined>; deposit?: string; ready: boolean };
const invalid = "Enter a positive amount with up to six decimal places.";

function read(value: string) {
  try { return parseAmount(value); } catch { return null; }
}

/**
 * The contract checks the same rules on encrypted values but cannot say which one failed.
 * Explain the problem here, before anything is encrypted.
 */
export function checkOpening({ minimums, cap }: Pick<Policy, "minimums" | "cap">,
  table: PerSeverity<string>, deposit: string): OpeningCheck {
  const amounts = table.map(read);
  const rewards = table.map((value, i) => {
    if (!value) return undefined;
    const amount = amounts[i], lower = i > 0 ? amounts[i - 1] : null;
    if (amount === null || amount <= 0n) return invalid;
    if (minimums && amount < parseAmount(minimums[i])) return "Must be at least the public minimum of " + minimums[i] + ".";
    if (amount > parseAmount(cap)) return "Cannot be above the public maximum of " + cap + ".";
    if (lower !== null && amount < lower) return "Cannot be lower than " + severities[i - 1] + ".";
  }) as PerSeverity<string | undefined>;
  const funds = read(deposit), highest = amounts[3];
  const shortfall = !deposit ? undefined : funds === null || funds <= 0n ? invalid :
    highest !== null && funds < highest ? "Must cover one Critical reward of " + table[3] + "." : undefined;
  return { rewards, deposit: shortfall,
    ready: [...table, deposit].every(Boolean) && !shortfall && rewards.every(problem => !problem) };
}

/** If less than this is wrapped, a proof that passes after one locked reward rules out Critical. */
const safeWrap = (minimums: PerSeverity<string>) => 2n * parseAmount(minimums[3]);

/** One wrap is capped, so a deposit can come from several. Observers add them up too. */
export const addWrap = (total: string, amount: string) =>
  display((total ? parseAmount(total) : 0n) + parseAmount(amount));

/** The wrap is public, so an equal deposit would publish the balance. */
export function wrapHint(wrapped: string, opening: boolean, minimums?: PerSeverity<string>) {
  const hint = "Everyone can see that you wrapped " + wrapped + " cUSDCMock. Deposit less to keep the program balance private" +
    (opening ? ", but enough for one Critical reward." : ".");
  if (!opening || !minimums || parseAmount(wrapped) >= safeWrap(minimums)) return hint;
  return hint + " Wrap at least " + display(safeWrap(minimums)) + " in total. With less, a proof of funds that passes " +
    "after one locked reward tells everyone that the bug wasn’t Critical.";
}

/** The last thing to read before signing a deposit that public data already gives away. */
export function depositHint(deposit: string, wrapped: string, balance?: string | null) {
  const amount = read(deposit);
  if (!amount) return undefined;
  if (amount === read(wrapped)) {
    return "This is exactly what you just wrapped, and the wrap is public. Everyone can work out the deposit. Go back and deposit less to keep it private.";
  }
  if (balance && amount === read(balance)) {
    return "This is your whole wallet balance. If it all came from public wraps, everyone can work out the deposit. Go back and deposit less to keep it private.";
  }
}

export function proofHint(minimums: PerSeverity<string>) {
  return "If your public wraps add up to less than " + display(safeWrap(minimums)) +
    " cUSDCMock, a proof that passes after one locked reward tells everyone that the bug wasn’t Critical.";
}
