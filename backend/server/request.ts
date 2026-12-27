import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import { z } from "zod";
import { getAddress, isAddress, type Address } from "viem";
import { db } from "./db";

import { Problem } from "./problem";
export { Problem };
type Limited = "nonce" | "submit" | "deploy" | "receipt" | "proof" | "handoff" | "note" | "disclosure";
const limits: Partial<Record<Limited, number>> = { submit: 5, nonce: 30 };

/** `subject` is a signed-in wallet, or the caller's network before sign-in. */
export async function rateLimit(subject: string, action: Limited) {
  const result = await db.query(
    `INSERT INTO request_windows AS w(wallet,action,started_at,attempts) VALUES($1,$2,now(),1)
     ON CONFLICT (wallet,action) DO UPDATE SET
       started_at=CASE WHEN w.started_at<=now()-interval '1 minute' THEN now() ELSE w.started_at END,
       attempts=CASE WHEN w.started_at<=now()-interval '1 minute' THEN 1 ELSE w.attempts+1 END
     WHERE w.started_at<=now()-interval '1 minute' OR w.attempts<$3`,
    [subject, action, limits[action] ?? 12]);
  if (!result.rowCount) throw new Problem(429, "Too many attempts. Wait a minute and try again.");
}
export const bytes = () => randomBytes(32).toString("hex");
export const digest = (message: string) => createHash("sha256").update(message).digest("hex");
export const signature = z.string().regex(/^0x[0-9a-fA-F]{130}$/).transform(v => v as `0x${string}`);
export const walletAddress = z.string().refine(isAddress).transform(v => getAddress(v));
export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "cache-control": "private, no-store", vary: "Cookie" } });
}

// Keep only values that cannot carry user text, such as "ECONNREFUSED" or a PostgreSQL code.
const label = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9_]{1,40}$/.test(value) ? value : undefined;

function logFailure(error: unknown, req: NextRequest) {
  const reference = randomBytes(4).toString("hex");
  const { name, code } = (error ?? {}) as { name?: unknown; code?: unknown };
  const route = req.nextUrl.pathname.replace(/0x[0-9a-f]+/gi, ":vault").replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id")
    .replace(/[^\w/:.-]/g, "").slice(0, 120);
  // Error messages can hold RPC parameters or a database address, so they stay out of the log.
  console.error(JSON.stringify({ reference, method: req.method, route, name: label(name), code: label(code) }));
  return reference;
}

export function fail(error: unknown, req: NextRequest) {
  if (error instanceof Problem) return json({ error: error.message }, error.status);
  if (error instanceof z.ZodError || error instanceof SyntaxError) return json({ error: "Invalid request." }, 400);
  const reference = logFailure(error, req);
  const response = json({ error: "Service unavailable. Check the network and report database, then retry. " +
    "Reference " + reference + "." }, 503);
  response.headers.set("x-cb-reference", reference);
  return response;
}

// One IPv6 customer usually controls a whole /64, so count that range as one network.
function network(ip: string) {
  const mapped = /^::ffff:([\d.]+)$/i.exec(ip)?.[1] ?? ip;
  if (isIPv4(mapped)) return mapped;
  if (!isIPv6(ip)) return null;
  const [head, tail] = ip.split("%")[0].split("::");
  const groups = (part = "") => part ? part.split(":") : [];
  const known = [...groups(head), ...groups(tail)];
  const zeros = Array<string>(tail === undefined ? 0 : 8 - known.length).fill("0");
  return [...groups(head), ...zeros, ...groups(tail)].slice(0, 4).map(part => parseInt(part, 16).toString(16)).join(":");
}

const loopback = (host: string) => ["localhost", "127.0.0.1"].includes(host);

/** Identify the caller's network before sign-in, when the wallet address in the request is still unproven. */
export function clientNetwork(req: NextRequest, origin: string) {
  const header = process.env.CIPHERBOUNTY_CLIENT_IP_HEADER;
  if (!header) {
    // Only this computer can reach a loopback server, so there is no other caller to limit.
    // The start command must name the address, because Next listens on every interface by default.
    const local = loopback(new URL(origin).hostname);
    if (local && loopback(process.env.CIPHERBOUNTY_BIND ?? "")) return null;
    throw new Error(local ? "Set CIPHERBOUNTY_BIND to a loopback address, or CIPHERBOUNTY_ORIGIN for other callers" :
      "Set CIPHERBOUNTY_CLIENT_IP_HEADER to the client address header of the hosting proxy");
  }
  return forwardedNetwork(req, header);
}

function forwardedNetwork(req: NextRequest, header: string) {
  // Earlier entries in a forwarded list come from the caller and can be made up.
  const client = network(req.headers.get(header)?.split(",").at(-1)?.trim() ?? "");
  if (!client) throw new Error("CIPHERBOUNTY_CLIENT_IP_HEADER does not contain an address");
  return digest(client);
}

const readLimit = 300, readWindow = 60_000;
const reads = { since: 0, counts: new Map<string, number>() };

/** Counted in memory, so a flood of anonymous reads adds no database writes. */
export function limitReads(req: NextRequest, now = Date.now()) {
  const header = process.env.CIPHERBOUNTY_CLIENT_IP_HEADER;
  // Only a loopback server may run without this header. Sign-in enforces that.
  if (!header) return;
  const client = forwardedNetwork(req, header);
  if (now - reads.since >= readWindow) { reads.counts.clear(); reads.since = now; }
  const count = (reads.counts.get(client) ?? 0) + 1;
  reads.counts.set(client, count);
  if (count > readLimit) throw new Problem(429, "Too many requests. Wait a minute and try again.");
}

export function originFor(req: NextRequest) {
  const host = req.headers.get("host");
  const permitted = process.env.CIPHERBOUNTY_ORIGIN;
  const origin = permitted || "http://" + host;
  if (!host || (permitted ? new URL(permitted).host !== host :
      !/^(localhost|127\.0\.0\.1):3097$/.test(host)) ||
      (req.method === "POST" && req.headers.get("origin") !== origin) ||
      req.headers.get("sec-fetch-site") === "cross-site") throw new Problem(403, "Invalid request origin.");
  return origin;
}

export function cookie(res: NextResponse, origin: string, type: string, value: string, maxAge: number) {
  res.cookies.set("cb-" + type, value, {
    path: "/", httpOnly: true, secure: origin.startsWith("https://"), sameSite: "strict", maxAge,
  });
}
export const loginRole = z.enum(["researcher", "customer", "triager"]);
export type LoginRole = z.infer<typeof loginRole>;
type Session = { wallet: Address; role: LoginRole };

export function requireRole(active: LoginRole, required: LoginRole) {
  if (active !== required) throw new Problem(403, "Switch to the correct role before continuing.");
}

export async function session(req: NextRequest, origin: string, changeTo?: LoginRole): Promise<Session> {
  const secret = req.cookies.get("cb-session")?.value;
  const expected = req.headers.get("x-cb-account");
  if (secret && expected && isAddress(expected)) {
    const conditions = "WHERE digest=$1 AND origin=$2 AND expires_at>now() AND wallet=$3";
    const params = [digest(secret), origin, getAddress(expected)];
    // A role change must match the same active session and cannot extend its lifetime.
    const data = changeTo
      ? await db.query<Session>(`UPDATE sessions SET role=$4 ${conditions} RETURNING wallet,role`, [...params,changeTo])
      : await db.query<Session>(`SELECT wallet,role FROM sessions ${conditions}`, params);
    if (data.rowCount) return data.rows[0];
  }
  throw new Problem(401, "Sign in with your active wallet.");
}

export async function readBody(req: NextRequest, maxBytes = 75_000) {
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json") {
    throw new Problem(415, "Expected JSON.");
  }
  const reader = req.body?.getReader();
  if (!reader) throw new Problem(400, "Missing body.");
  let length = 0;
  const chunks = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > maxBytes) { await reader.cancel(); throw new Problem(413, "Request too large."); }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}
