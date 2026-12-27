import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { isolatedDatabase } from "./isolated.mjs";
import { owner, triager } from "../../backend/shared/program.ts";
import { policyHash } from "../../backend/shared/policy.ts";

test("V3 registry and hosted sign-in limits in an isolated database",async t=>{
  const db = await isolatedDatabase(t);
  await t.test("a V3 program keeps its public minimums in the registry",async t=>{
    const { getProgram, storeVerifiedProgram } = await import("../../backend/server/programs.ts");
    const customer = privateKeyToAccount(generatePrivateKey()).address;
    const vault = privateKeyToAccount(generatePrivateKey()).address;
    const policy = { version:3, title:"Third project", description:"Test submissions only.", rules:"Synthetic data only.",
      scope:["Test form"], cap:"40", minimums:["1","5","10","20"], settlement:86400, triager };
    const hash = "0x" + randomBytes(32).toString("hex");
    const project = {...policy,owner:customer,address:vault,deployHash:hash,runtimeHash:hash,firstBlock:"42",keyApproved:false,
      policyHash:policyHash(customer,policy),initialTriager:triager,triagerEpoch:1};
    assert.equal((await storeVerifiedProgram(project)).status,201);
    const stored = await getProgram(vault,false);
    assert.deepEqual(stored.minimums,policy.minimums);
    assert.equal(stored.version,3);
    assert.equal(stored.triagerEpoch,1);
    await assert.rejects(storeVerifiedProgram({...project,minimums:["1","5","10","21"]}),{status:409});
  });

  await t.test("a private read without a session never reaches the chain",async t=>{
    let calls = 0;
    const { chain } = await import("../../backend/shared/network.ts");
    t.mock.method(chain,"getBlockNumber",async()=>{ calls++; throw new Error("No chain in this test"); });
    const { NextRequest } = await import("next/server");
    const { GET } = await import("../../backend/server/api.ts");
    const { rows:[{ vault }] } = await db.query("SELECT vault FROM programs LIMIT 1");
    for (const path of [["programs",vault,"reports"],["programs",vault,"keys"]]) {
      const req = new NextRequest("http://127.0.0.1:3097/api/"+path.join("/"),{headers:{host:"127.0.0.1:3097"}});
      assert.equal((await GET(req,{params:Promise.resolve({path})})).status,401);
    }
    assert.equal(calls,0);
  });

  await t.test("sign-in attempts from one network cannot block another person's wallet",async t=>{
    const { NextRequest } = await import("next/server");
    const { authenticate } = await import("../../backend/server/auth.ts");
    const origin = "https://bounty.example";
    process.env.CIPHERBOUNTY_CLIENT_IP_HEADER = "x-real-ip";
    t.after(()=>{ delete process.env.CIPHERBOUNTY_CLIENT_IP_HEADER; });
    const victim = privateKeyToAccount(generatePrivateKey()).address;
    const ask = (ip,address=victim) => authenticate(new NextRequest(origin+"/api/auth/nonce",
      {method:"POST",headers:{"x-real-ip":ip}}),origin,"auth/nonce",{address});
    let accepted = 0;
    for (let i=0;i<40;i++) {
      try { await ask("203.0.113.7"); accepted++; } catch (error) { assert.equal(error.status,429); }
    }
    assert.equal(accepted,30);
    // Another wallet address does not reset the limit for the same network.
    await assert.rejects(ask("203.0.113.7",owner),{status:429});
    assert.equal((await ask("198.51.100.20")).status,200);
    const { rows } = await db.query("SELECT wallet FROM request_windows WHERE action='nonce'");
    assert.equal(rows.length,2);
    assert.ok(rows.every(row=>!row.wallet.includes("203.0.113") && !row.wallet.includes(victim)));
  });
});
