import { randomBytes } from "node:crypto";

// Keep only values that cannot carry user text, such as "ECONNREFUSED" or a PostgreSQL code.
const label = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9_]{1,40}$/.test(value) ? value : undefined;
const number = (value: unknown) => Number.isSafeInteger(value) ? value as number : undefined;
// The PostgreSQL driver gives these failures no code.
const known = new Map([
  ["timeout exceeded when trying to connect", "DATABASE_POOL_TIMEOUT"],
  ["Connection terminated due to connection timeout", "DATABASE_CONNECT_TIMEOUT"],
]);
type Failure = { name?: unknown; code?: unknown; status?: unknown; message?: unknown; cause?: unknown };

/**
 * Error messages can hold RPC parameters or a database address, so they stay out of the log.
 * `where` must not hold user text either.
 */
export function logFailure(error: unknown, where: Record<string, string>) {
  const reference = randomBytes(4).toString("hex");
  const chain: Failure[] = [];
  for (let item = error as Failure | undefined; item && typeof item === "object" && chain.length < 10;
    item = item.cause as Failure | undefined) chain.push(item);
  const first = <T>(read: (item: Failure) => T | undefined) => chain.map(read).find(value => value !== undefined);
  console.error(JSON.stringify({ reference, ...where, name: label(chain[0]?.name),
    code: first(({ code, message }) => label(code) ?? number(code) ?? known.get(String(message))),
    status: first(({ status }) => number(status)),
    cause: chain.slice(1).map(({ name }) => label(name)).findLast(Boolean) }));
  return reference;
}
