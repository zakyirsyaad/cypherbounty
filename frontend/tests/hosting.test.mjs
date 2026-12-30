import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { sharedReads } from "../../backend/server/shared-reads.ts";
import { configurationProblems } from "../../backend/server/config.ts";
import { limitRequests } from "../../backend/server/request.ts";
import { rpcUrls } from "../../backend/shared/network.ts";
import { dataSeedUrl, publicNodeUrl } from "../../backend/packages/chain/src/history.ts";

test("visitors share one read per program for a few seconds", async () => {
  let time = 0, loads = 0;
  const reads = sharedReads(5000, () => time);
  const load = async () => ++loads;
  assert.deepEqual(await Promise.all([reads.get("a", load), reads.get("a", load)]), [1, 1]);
  assert.equal(await reads.get("b", load), 2);
  time = 4999;
  assert.equal(await reads.get("a", load), 1);
  time = 5000;
  assert.equal(await reads.get("a", load), 3);
  reads.forget("a");
  assert.equal(await reads.get("a", load), 4);
});

test("a slow read stays shared, and a fresh read replaces it for everyone", async () => {
  let time = 0;
  const reads = sharedReads(5000, () => time);
  let finish;
  const slow = reads.get("a", () => new Promise(resolve => { finish = resolve; }));
  time = 9000;
  const joined = reads.get("a", async () => "second load");
  // The transaction confirmed while the first read was still running.
  assert.equal(await reads.fresh("a", async () => "after"), "after");
  finish("before");
  assert.deepEqual(await Promise.all([slow, joined]), ["before", "before"]);
  assert.equal(await reads.get("a", async () => "third load"), "after");
});

test("a failed read is reported once and never kept", async () => {
  const reads = sharedReads();
  await assert.rejects(reads.get("a", async () => { throw new Error("RPC down"); }), /RPC down/);
  assert.equal(await reads.get("a", async () => "back"), "back");
});

test("a read that was running during a write is not shared afterwards", async () => {
  const reads = sharedReads();
  let finish;
  const running = reads.get("a", () => new Promise(resolve => { finish = resolve; }));
  reads.forget("a");
  finish("before");
  assert.equal(await running, "before");
  assert.equal(await reads.get("a", async () => "after"), "after");
});

test("a failed read nobody waits for does not become an unhandled rejection", async t => {
  const unhandled = [];
  const record = error => unhandled.push(error.message);
  process.on("unhandledRejection", record);
  t.after(() => process.off("unhandledRejection", record));
  const reads = sharedReads();
  let fail;
  void reads.get("a", () => new Promise((_, reject) => { fail = reject; }));
  const joined = assert.rejects(reads.get("a", async () => "second load"), /RPC down/);
  fail(new Error("RPC down"));
  await joined;
  void reads.get("b", async () => { throw new Error("Nobody waits"); });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(unhandled, []);
});

test("checking receipts again after an RPC failure reads the RPC again", async t => {
  const { chain } = await import("../../backend/shared/network.ts");
  const { GET } = await import("../../backend/server/api.ts");
  t.mock.method(chain, "getChainId", async () => 97);
  t.mock.method(chain, "getBlockNumber", async () => 200_000_000n);
  const network = t.mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
  const check = async () => {
    const response = await GET(new NextRequest("http://127.0.0.1:3097/api/demo/receipts"),
      { params: Promise.resolve({ path: ["demo", "receipts"] }) });
    assert.equal(response.status, 200);
    assert.ok((await response.json()).every(row => row.state === "unavailable"));
    return network.mock.callCount();
  };
  const first = await check();
  assert.ok(first > 0);
  assert.equal(await check(), 2 * first);
});

test("API requests are limited per network once the proxy header is set", t => {
  const from = (ip, now) => limitRequests(new NextRequest("https://bounty.example/api/programs",
    { headers: ip ? { "x-real-ip": ip } : {} }), now);
  for (let i = 0; i < 400; i++) from("203.0.113.7", 0);
  process.env.CIPHERBOUNTY_CLIENT_IP_HEADER = "x-real-ip";
  t.after(() => { delete process.env.CIPHERBOUNTY_CLIENT_IP_HEADER; });
  const start = 1_000_000;
  for (let i = 0; i < 300; i++) from("203.0.113.7", start);
  assert.throws(() => from("203.0.113.7", start + 59_999), { status: 429 });
  from("198.51.100.20", start + 59_999);
  from("203.0.113.7", start + 60_000);
  assert.throws(() => from(undefined, start), /CIPHERBOUNTY_CLIENT_IP_HEADER/);
});

test("a configured RPC comes before the public ones", () => {
  assert.deepEqual(rpcUrls(undefined), [publicNodeUrl, dataSeedUrl]);
  assert.deepEqual(rpcUrls(""), [publicNodeUrl, dataSeedUrl]);
  assert.deepEqual(rpcUrls("https://rpc.example/key"), ["https://rpc.example/key", publicNodeUrl, dataSeedUrl]);
  // The value can hold an access key, so the error must not repeat it.
  assert.throws(() => rpcUrls("wss://rpc.example/secret-key"), error =>
    /CIPHERBOUNTY_RPC/.test(error.message) && !error.message.includes("secret-key"));
});

test("settings that would break requests later are named at startup", () => {
  const names = env => configurationProblems(env).map(text => text.split(" ")[0]);
  const hosted = { CIPHERBOUNTY_ORIGIN: "https://bounty.example", CIPHERBOUNTY_CLIENT_IP_HEADER: "x-real-ip" };
  assert.deepEqual(names({ CIPHERBOUNTY_BIND: "127.0.0.1" }), []);
  assert.deepEqual(names({ ...hosted, CIPHERBOUNTY_BIND: "0.0.0.0", CIPHERBOUNTY_RPC: "https://rpc.example/key",
    CIPHERBOUNTY_DATABASE_URL: "postgresql://db.example/reports" }), []);
  assert.deepEqual(names({}), ["CIPHERBOUNTY_BIND"]);
  assert.deepEqual(names({ CIPHERBOUNTY_BIND: "0.0.0.0" }), ["CIPHERBOUNTY_BIND"]);
  assert.deepEqual(names({ CIPHERBOUNTY_BIND: "0.0.0.0", CIPHERBOUNTY_CLIENT_IP_HEADER: "x-real-ip" }), ["CIPHERBOUNTY_BIND"]);
  assert.deepEqual(names({ CIPHERBOUNTY_BIND: "127.0.0.1", PORT: "3097" }), []);
  assert.deepEqual(names({ CIPHERBOUNTY_BIND: "127.0.0.1", PORT: "8080" }), ["PORT"]);
  assert.deepEqual(names({ CIPHERBOUNTY_ORIGIN: "http://localhost:3102", CIPHERBOUNTY_BIND: "127.0.0.1", PORT: "3102" }), []);
  assert.deepEqual(names({ CIPHERBOUNTY_ORIGIN: "https://bounty.example" }), ["CIPHERBOUNTY_CLIENT_IP_HEADER"]);
  for (const origin of ["bounty.example", "https://bounty.example/", "https://bounty.example/app", "http://bounty.example"]) {
    assert.deepEqual(names({ ...hosted, CIPHERBOUNTY_ORIGIN: origin }), ["CIPHERBOUNTY_ORIGIN"], origin);
  }
  assert.deepEqual(names({ ...hosted, CIPHERBOUNTY_CLIENT_IP_HEADER: "x real ip" }), ["CIPHERBOUNTY_CLIENT_IP_HEADER"]);
  const secrets = configurationProblems({ ...hosted, CIPHERBOUNTY_RPC: "wss://rpc.example/hunter2",
    CIPHERBOUNTY_LOG_RPC: "hunter2", CIPHERBOUNTY_DATABASE_URL: "mysql://hunter2@db.example" });
  assert.equal(secrets.length, 3);
  assert.equal(secrets.join().includes("hunter2"), false);
});
