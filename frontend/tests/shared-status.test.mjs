import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { toHex, zeroAddress } from "viem";
import { policyHash } from "../../backend/shared/policy.ts";
import { isolatedDatabase, rpcFor, testProgram } from "./isolated.mjs";

const word = () => "0x" + randomBytes(32).toString("hex");
const wallet = () => privateKeyToAccount(generatePrivateKey()).address;
const origin = "https://bounty.example";

// The log provider of the activity index. Block hashes only have to be stable.
async function logServer(t) {
  const calls = { logs: 0 };
  const block = number => ({ number, hash: toHex(BigInt(number) + 1000n, { size: 32 }), timestamp: "0x1", transactions: [] });
  const answer = ({ method, params }) => {
    if (method === "eth_chainId") return "0x61";
    if (method === "eth_blockNumber") return toHex(100);
    if (method === "eth_getBlockByNumber") return block(params[0] === "latest" ? toHex(100) : params[0]);
    if (method === "eth_getCode") return "0x123456";
    if (method === "eth_getLogs") { calls.logs++; return []; }
    throw new Error("Unexpected log RPC call " + method);
  };
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { id, ...call } = JSON.parse(body);
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ jsonrpc: "2.0", id, result: answer(call) }));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { calls, url: "http://127.0.0.1:" + server.address().port };
}

test("visitors share a program's status, and people who act on it never see an old one", async t => {
  const logs = await logServer(t);
  Object.assign(process.env, { CIPHERBOUNTY_ORIGIN: origin, CIPHERBOUNTY_CLIENT_IP_HEADER: "x-real-ip", CIPHERBOUNTY_LOG_RPC: logs.url });
  t.after(() => { for (const name of ["ORIGIN", "CLIENT_IP_HEADER", "LOG_RPC"]) delete process.env["CIPHERBOUNTY_" + name]; });
  const db = await isolatedDatabase(t);
  const { storeVerifiedProgram } = await import("../../backend/server/programs.ts");
  const { chain } = await import("../../backend/shared/network.ts");
  const { GET, POST } = await import("../../backend/server/api.ts");
  const [owner, triager, vault] = [wallet(), wallet(), wallet()];
  const policy = { version: 3, triager, settlement: 300, cap: "40", minimums: ["1", "5", "10", "20"],
    title: "Shared status test", description: "Synthetic fixtures.", rules: "Use synthetic data.", scope: ["Wallet"] };
  const project = testProgram({ ...policy, owner, address: vault, deployHash: word(), firstBlock: "21",
    policyHash: policyHash(owner, policy), initialTriager: triager, triagerEpoch: 1 });
  await storeVerifiedProgram(project);

  let phase = 1, statuses = 0;
  const rpc = rpcFor(project);
  const roles = { initialTriager: triager, triagerEpoch: 1n, nominatedTriager: zeroAddress };
  t.mock.method(chain, "getChainId", rpc.getChainId);
  t.mock.method(chain, "getBlockNumber", rpc.getBlockNumber);
  t.mock.method(chain, "getCode", rpc.getCode);
  t.mock.method(chain, "getBlock", async () => { statuses++; return rpc.getBlock(); });
  t.mock.method(chain, "multicall", async ({ contracts }) => (await rpc.multicall({ contracts })).map((value, i) => {
    const { functionName } = contracts[i];
    return functionName === "phase" ? phase : functionName in roles ? roles[functionName] : value;
  }));

  const secret = randomBytes(32).toString("hex");
  await db.query("INSERT INTO sessions(digest,wallet,origin,expires_at,role) VALUES($1,$2,$3,now()+interval '1 hour','customer')",
    [createHash("sha256").update(secret).digest("hex"), owner, origin]);
  const session = { cookie: "cb-session=" + secret, "x-cb-account": owner };
  const send = (handler, path, headers, options) => handler(new NextRequest(origin + "/api/" + path.join("/"),
    { ...options, headers: { host: "bounty.example", "x-real-ip": "203.0.113.7", ...headers } }), { params: Promise.resolve({ path }) });
  const status = async headers => {
    const response = await send(GET, ["programs", vault], headers);
    assert.equal(response.status, 200);
    return (await response.json()).phase;
  };
  const post = () => send(POST, ["programs", vault, "receipts"], { ...session, origin, "content-type": "application/json" },
    { method: "POST", body: "{}" });

  assert.deepEqual([await status(), await status(), statuses], ["Open", "Open", 1]);
  phase = 2;
  assert.deepEqual([await status(), statuses], ["Open", 1]);
  // An expired session still gets the public answer.
  assert.deepEqual([await status({ ...session, cookie: "cb-session=old" }), statuses], ["Open", 1]);
  const current = await status(session);
  assert.notEqual(current, "Open");
  assert.deepEqual([await status(), statuses], [current, 2]);

  // Even a refused write drops the copy. The next visitor reads the chain again.
  assert.equal((await post()).status, 400);
  assert.deepEqual([await status(), statuses], [current, 3]);

  const activity = async () => {
    const response = await send(GET, ["programs", vault, "activity"]);
    assert.deepEqual([response.status, response.headers.get("X-CB-Activity-Partial")], [200, null]);
  };
  await activity();
  const synced = logs.calls.logs;
  assert.ok(synced > 0);
  await db.query("UPDATE index_checkpoints SET block_number=50, block_hash=$2 WHERE vault=$1", [vault, toHex(1050n, { size: 32 })]);
  await activity();
  assert.equal(logs.calls.logs, synced);
  await post();
  await activity();
  assert.ok(logs.calls.logs > synced, "activity is read again after a confirmed transaction");

  // A failed sync still shows what is stored, and the operator can see why it is incomplete.
  const lines = [];
  const quiet = t.mock.method(console, "error", line => lines.push(JSON.parse(line)));
  await db.query("ALTER TABLE index_checkpoints RENAME TO moved");
  await post();
  const degraded = await send(GET, ["programs", vault, "activity"]);
  assert.deepEqual([degraded.status, degraded.headers.get("X-CB-Activity-Partial")], [200, "1"]);
  assert.deepEqual(lines.map(({ task, code }) => [task, code]), [["index activity", "42P01"]]);
  await db.query("ALTER TABLE moved RENAME TO index_checkpoints");
  quiet.mock.restore();

  const flood = [];
  for (let i = 0; i < 301; i++) flood.push((await send(GET, ["programs", vault, "program"], { "x-real-ip": "198.51.100.9" })).status);
  assert.deepEqual([flood.indexOf(429), flood.at(-1)], [300, 429]);
  assert.equal((await send(GET, ["programs"], { "x-real-ip": "198.51.100.9" })).status, 429);
  // Signed-in reads and writes count too. A blocked request never reaches the session table.
  for (const [handler, options] of [[GET], [POST, { method: "POST", body: "{}" }]]) {
    const path = ["programs", vault, handler === GET ? "reports" : "receipts"];
    assert.equal((await send(handler, path, { ...session, origin, "x-real-ip": "198.51.100.9" }, options)).status, 429);
  }
  assert.equal(await status(), current);
});
