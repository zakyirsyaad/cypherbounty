import type { NextRequest } from "next/server";
import type { Address } from "viem";
import { authenticate } from "./auth";
import { dashboard } from "./dashboard";
import { checkAccess, checkDemo } from "./demo";
import { forgetActivity, indexedActivity } from "./indexer";
import { registered } from "./keys";
import { approveKey, keysFor, register, reports, submit, updateReport } from "./reports";
import { getProgram, listPrograms, registerProgram } from "./programs";
import { recordReceipt } from "./receipts";
import { addNote, caseContext, handoff, resolveCase } from "./lifecycle";
import { disclosures, editDisclosure } from "./disclosures";
import { sandbox, type Project } from "@shared/program";
import { fail, json, limitRequests, originFor, Problem, readBody, requireRole, session, type LoginRole } from "./request";
import { sharedReads } from "./shared-reads";
import { forgetStatus, programStatus } from "./status";

type Context = { params: Promise<{ path: string[] }> };

async function scope(parts: string[]) {
  if (parts[0] !== "programs") return { project: sandbox, parts };
  if (!parts[1]) throw new Problem(404, "Missing program address.");
  return { project: await getProgram(parts[1]), parts: parts.slice(2) };
}

const demoReads = sharedReads();
const demoChecks: Record<string, () => Promise<unknown>> = {
  access: checkAccess,
  async receipts() {
    const rows = await checkDemo();
    // A retry has to reach the RPC again.
    if (rows.some(row => row.state === "unavailable")) demoReads.forget("receipts");
    return rows;
  },
};

async function signedIn(req: NextRequest) {
  if (!req.headers.has("x-cb-account")) return false;
  try { await session(req, originFor(req)); return true; }
  catch (error) {
    if (error instanceof Problem) return false;
    throw error;
  }
}

/** Answers the routes that need no session, or returns nothing for a private route. */
async function publicRead(req: NextRequest, path: string[]) {
  const scoped = path[0] === "programs";
  const route = (scoped ? path.slice(2) : path).join("/");
  if (path[0] === "demo" && path.length === 2 && Object.hasOwn(demoChecks, path[1])) {
    try { return json(await demoReads.get(path[1], demoChecks[path[1]])); }
    catch (cause) { throw new Problem(503, "Could not check BSC Testnet.", { cause }); }
  }
  if (path.length === 1 && scoped) return json(await listPrograms());
  if (!["", "program", "disclosures", "activity"].includes(route)) return;
  const vault = scoped ? path[1] : sandbox.address;
  if (route === "" || route === "program") {
    // Someone who just confirmed a transaction must not see the state from before it.
    const { project, program } = await programStatus(vault, await signedIn(req));
    return json(route ? program : { ...program, project });
  }
  // Published summaries and confirmed events need no live role lookup.
  const project = await getProgram(vault, false);
  if (route === "disclosures") return await disclosures(project);
  const page = req.nextUrl.searchParams.get("page") ?? "0";
  if (!/^(0|[1-9][0-9]{0,5})$/.test(page)) throw new Problem(400,"Invalid page.");
  try {
    const { entries, partial, more } = await indexedActivity(project,Number(page));
    const response = json(entries);
    if (partial) response.headers.set("X-CB-Activity-Partial", "1");
    if (more) response.headers.set("X-CB-Activity-More","1");
    return response;
  } catch (cause) {
    throw new Problem(503, "Could not load activity from BSC Testnet.", { cause });
  }
}

export async function GET(req: NextRequest, context: Context) {
  try {
    limitRequests(req);
    const { path } = await context.params;
    const answer = await publicRead(req, path);
    if (answer) return answer;
    const origin = originFor(req);
    if (path.join("/") === "auth/session") {
      try { return json(await session(req, origin)); }
      catch (error) {
        if (error instanceof Problem && error.status === 401) return json({ wallet: null });
        throw error;
      }
    }
    // Check the session first, so an anonymous caller can't trigger the live role lookup.
    const { wallet, role } = await session(req, origin);
    const { project, parts } = await scope(path);
    const route = parts.join("/");
    if (path.length === 1 && route === "dashboard") {
      requireRole(role, "researcher");
      return await dashboard(wallet);
    }
    if (route === "keys" && req.nextUrl.searchParams.get("view") === "own") {
      // A local draft may predate this wallet's assignment as triager.
      requireRole(role, "researcher");
      const own = await registered(project.address, wallet);
      return json({ own: own && { ...own, approval: null }, reviewer: null });
    }
    if (route === "keys") return await keysFor(wallet, project, role);
    if (parts[0] === "reports" && parts.length <= 2) {
      const view = req.nextUrl.searchParams.get("view") ?? "mine";
      const detail = parts.length === 2;
      if (view !== "inbox" && view !== "mine" && (detail || (view !== "funding" && view !== "rewards"))) {
        throw new Problem(400, "Unknown report view.");
      }
      requireRole(role, view === "inbox" ? "triager" : view === "funding" ? "customer" : "researcher");
      return await reports(wallet, view, project, parts[1]);
    }
    if (parts[0] === "reports" && parts.length === 3 && parts[2] === "context") {
      return await caseContext(wallet, project, parts[1], role);
    }
    throw new Problem(404, "Unknown resource.");
  } catch (error) {
    return fail(error, req);
  }
}

export async function POST(req: NextRequest, context: Context) {
  try {
    limitRequests(req);
    const origin = originFor(req);
    const { path } = await context.params;
    if (path[0] === "auth") return await authenticate(req, origin, path.join("/"), await readBody(req));
    const { wallet, role } = await session(req, origin);
    const large = req.headers.get("x-cb-envelope") === "large" &&
      /^(?:programs\/0x[a-fA-F0-9]{40}\/)?reports(?:\/[0-9a-f-]{36}\/handoff)?$/.test(path.join("/"));
    const body = await readBody(req, large ? 4_400_000 : 75_000);
    if (path.length === 1 && path[0] === "programs") {
      requireRole(role, "customer");
      return await registerProgram(wallet, body);
    }
    const { project, parts } = await scope(path);
    try { return await write(wallet, role, body, project, parts); }
    // A write can change the triager's key or record a payment.
    finally { forgetStatus(project.address); forgetActivity(project.address); }
  } catch (error) {
    return fail(error, req);
  }
}

async function write(wallet: Address, role: LoginRole, body: unknown, project: Project, parts: string[]) {
  const route = parts.join("/");
  if (route === "receipts") return await recordReceipt(wallet, body, project, role);
  if (route === "keys") {
    if (wallet === project.nominee) throw new Problem(403, "Accept the invitation before registering a key.");
    requireRole(role, wallet === project.owner ? "customer" : wallet === project.triager ? "triager" : "researcher");
    return await register(wallet, body, project);
  }
  if (route === "keys/approve") {
    requireRole(role, "customer");
    return await approveKey(wallet, body, project);
  }
  if (route === "reports") {
    requireRole(role, "researcher");
    return await submit(wallet, body, project);
  }
  if (parts.length === 3 && parts[0] === "reports") {
    const [,id,action] = parts;
    if (action === "handoff") {
      requireRole(role, "researcher");
      return await handoff(wallet, project, id, body);
    }
    if (action === "note") {
      requireRole(role, "triager");
      return await addNote(wallet, project, id, body);
    }
    if (action === "disclosure") {
      requireRole(role, wallet === project.owner ? "customer" : "researcher");
      return await editDisclosure(wallet, project, id, body);
    }
    if (action === "remediate" || action === "close") {
      requireRole(role, action === "remediate" ? "customer" : "researcher");
      return await resolveCase(wallet, project, id, action, body);
    }
    if (action === "decision" || action === "consent") {
      requireRole(role, action === "decision" ? "triager" : "researcher");
      return await updateReport(wallet, id, action, body, project);
    }
  }
  throw new Problem(404, "Unknown action.");
}
