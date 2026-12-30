import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { z } from "zod";
import { clientNetwork, fail, Problem } from "../../backend/server/request.ts";
import { sandbox } from "../../backend/shared/program.ts";

const report = "eddacb13-bcea-41d5-a083-9ec06621f8ff";
const secret = "postgresql://reports:hunter2@db.internal/cipherbounty";
const request = (path,headers={}) => new NextRequest("https://bounty.example/api/"+path,{method:"POST",headers});

test("an unexpected failure is logged with a reference and no private details",async t=>{
  const lines = [];
  t.mock.method(console,"error",(...args)=>lines.push(args.join(" ")));
  const error = Object.assign(new TypeError("Could not reach "+secret),{code:"ECONNREFUSED"});
  const response = fail(error,request("programs/"+sandbox.address+"/reports/"+report+"/decision?view=private",
    {cookie:"cb-session=private-cookie","x-cb-account":sandbox.owner}));
  assert.equal(response.status,503);
  const { error:message } = await response.json();
  assert.equal(lines.length,1);
  const entry = JSON.parse(lines[0]);
  assert.match(entry.reference,/^[0-9a-f]{8}$/);
  assert.ok(message.includes(entry.reference));
  assert.equal(response.headers.get("x-cb-reference"),entry.reference);
  assert.deepEqual([entry.method,entry.route,entry.name,entry.code],
    ["POST","/api/programs/:vault/reports/:id/decision","TypeError","ECONNREFUSED"]);
  for (const value of [secret,"hunter2","private",sandbox.owner,sandbox.address,report]) {
    assert.equal(lines[0].includes(value),false);
    assert.equal(message.includes(value),false);
  }
});

test("an unusual error code or thrown value cannot put text into the log",t=>{
  const lines = [];
  t.mock.method(console,"error",line=>lines.push(line));
  fail(Object.assign(new Error("x"),{code:secret,name:"Error at "+secret}),request("programs"));
  fail(secret,request("programs"));
  for (const line of lines) assert.equal(line.includes("hunter2"),false);
  assert.equal(lines.length,2);
});

test("a failure behind a friendly message is logged with the reference that the user sees",async t=>{
  const lines = [];
  t.mock.method(console,"error",line=>lines.push(line));
  const cause = Object.assign(new Error("Timeout at "+secret),{name:"TimeoutError",cause:{name:"SocketError"}});
  const response = fail(new Problem(503,"Could not check BSC Testnet.",{cause}),request("demo/access"));
  const entry = JSON.parse(lines[0]);
  assert.deepEqual([response.status,lines.length,entry.name,entry.cause],[503,1,"TimeoutError","SocketError"]);
  assert.equal((await response.json()).error,"Could not check BSC Testnet. Reference "+entry.reference+".");
  assert.equal(response.headers.get("x-cb-reference"),entry.reference);
  assert.equal(lines[0].includes("hunter2"),false);
});

test("the log names a missing setting and a full database pool",t=>{
  const lines = [];
  t.mock.method(console,"error",line=>lines.push(JSON.parse(line)));
  try { clientNetwork(request("auth/nonce"),"https://bounty.example"); }
  catch (error) { fail(error,request("auth/nonce")); }
  // pg-pool reports this without a code.
  fail(new Error("timeout exceeded when trying to connect"),request("programs"));
  fail(new Error("constructor"),request("programs"));
  assert.deepEqual(lines.map(({name,code})=>[name,code]),[
    ["ConfigurationError","CIPHERBOUNTY_CLIENT_IP_HEADER"],["Error","DATABASE_POOL_TIMEOUT"],["Error",undefined]]);
});

test("expected problems are answered without a log entry",t=>{
  const log = t.mock.method(console,"error",()=>{});
  assert.equal(fail(new Problem(409,"Changed."),request("reports")).status,409);
  assert.equal(fail(z.string().safeParse(1).error,request("reports")).status,400);
  assert.equal(fail(new SyntaxError("json"),request("reports")).status,400);
  assert.equal(log.mock.callCount(),0);
});

test("the client network comes only from the header that the operator configured",t=>{
  const origin = "https://bounty.example";
  const from = (headers,at=origin) => clientNetwork(request("auth/nonce",headers),at);
  const bind = process.env.CIPHERBOUNTY_BIND;
  t.after(()=>{ if (bind === undefined) delete process.env.CIPHERBOUNTY_BIND; else process.env.CIPHERBOUNTY_BIND = bind; });
  // Next listens on every interface by default, so an unknown address does not count as local.
  delete process.env.CIPHERBOUNTY_BIND;
  assert.throws(()=>from({},"http://localhost:3097"),/CIPHERBOUNTY_BIND/);
  process.env.CIPHERBOUNTY_BIND = "127.0.0.1";
  // A local server has no proxy, and a hosted one must not trust a header that nobody configured.
  assert.equal(from({"x-forwarded-for":"203.0.113.7"},"http://127.0.0.1:3097"),null);
  assert.throws(()=>from({},"http://bounty.example"));
  // Listening on every interface means that a caller from outside can claim to be localhost.
  process.env.CIPHERBOUNTY_BIND = "0.0.0.0";
  assert.throws(()=>from({},"http://localhost:3097"),/CIPHERBOUNTY_ORIGIN/);
  process.env.CIPHERBOUNTY_BIND = "127.0.0.1";
  assert.equal(from({},"http://localhost:3097"),null);
  assert.throws(()=>from({"x-forwarded-for":"203.0.113.7"}),/CIPHERBOUNTY_CLIENT_IP_HEADER/);
  process.env.CIPHERBOUNTY_CLIENT_IP_HEADER = "x-forwarded-for";
  t.after(()=>{ delete process.env.CIPHERBOUNTY_CLIENT_IP_HEADER; });
  const direct = from({"x-forwarded-for":"203.0.113.7"});
  // Only the last hop was written by the operator's proxy. Earlier values come from the caller.
  assert.equal(from({"x-forwarded-for":"1.2.3.4, 203.0.113.7"}),direct);
  assert.notEqual(from({"x-forwarded-for":"203.0.113.8"}),direct);
  const v6 = from({"x-forwarded-for":"2001:db8:1:2:aaaa::1"});
  assert.equal(from({"x-forwarded-for":"2001:0db8:0001:0002::ffff"}),v6);
  assert.notEqual(from({"x-forwarded-for":"2001:db8:1:3::1"}),v6);
  assert.equal(from({"x-forwarded-for":"::ffff:203.0.113.7"}),direct);
  for (const headers of [{},{"x-forwarded-for":"unknown"},{"x-forwarded-for":""}]) assert.throws(()=>from(headers));
});
