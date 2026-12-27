import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeEventTopics, toHex, zeroAddress, zeroHash } from "viem";
import { accessReader, demoReader } from "../../backend/server/demo.ts";
import { escrow } from "../../backend/shared/program.ts";
import { receipts, storedReward } from "../../backend/shared/demo.ts";
import relay from "../../backend/packages/chain/deployments/bsc-release.json" with {type:"json"};
import shortfall from "../../backend/packages/chain/deployments/bsc-v3-shortfall.json" with {type:"json"};
import browser from "../../backend/packages/chain/deployments/bsc-v3-browser.json" with {type:"json"};

const app = browser.transactions, short = shortfall.transactions, v2 = relay.transactions;
const blockHash = toHex(978, {size:32});
const blockNumber = 8n;
const node = {
  getChainId: async()=>97, getBlockNumber: async()=>10n, getBlock: async()=>({hash:blockHash,number:blockNumber}),
};
function valid(hash) {
  const { address, operation, awardId, outcome } = receipts.find(item=>item.hash === hash);
  const topics = encodeEventTopics({abi:escrow.abi,eventName:"Finalized",args:{id:2n,operation,awardId}});
  return {
    transactionHash:hash,blockNumber,blockHash,to:address,status:"success",
    logs:[{transactionHash:hash,address,blockHash,blockNumber,logIndex:0,removed:false,topics,data:toHex(outcome,{size:32})}],
  };
}

test("verify fixed program receipts, sharing only concurrent RPC reads", async()=>{
  let reads=0;
  const check = demoReader(node, async hash=>{reads++;return valid(hash);});
  const [a,b] = await Promise.all([check(),check()]);
  assert.deepEqual(a,b);
  assert.equal(reads,12);
  assert.ok(a.every(r=>r.state==="verified" && r.block==="8"));
  assert.deepEqual(a.map(r=>r.hash),[app.finalizeOpen,app.finalizeReserve,app.finalizeClaim,app.finalizeClaimSecond,
    short.finalizeShort,short.finalizeRetry,short.finalizeClaimSecond,short.finalizeRefund,
    v2.finalizeTopUp,v2.finalizeReserve,v2.finalizeClaim,v2.finalizeRefund]);
  await check();
  assert.equal(reads,24);
});

test("an unavailable receipt never becomes a decline, and a mismatch never becomes success",async()=>{
  const check = demoReader(node,async hash=>{
    const entry=valid(hash);
    switch (hash) {
      case app.finalizeOpen: throw Error("no archive");
      case app.finalizeReserve: entry.to=zeroAddress;break;
      case app.finalizeClaim: entry.logs[0].topics[3]=zeroHash;break;
      case app.finalizeClaimSecond: entry.status="reverted";break;
      case short.finalizeShort: entry.logs[0].data=toHex(1,{size:32});break;
      case short.finalizeRetry: entry.logs[0].removed=true;break;
    }
    return entry;
  });
  assert.deepEqual((await check()).map(r=>r.state),["unavailable",...Array(5).fill("mismatch"),...Array(6).fill("verified")]);
});

test("a different chain, unconfirmed block or replaced block cannot verify a payout",async()=>{
  await assert.rejects(demoReader({...node,getChainId:async()=>56},valid)(), /Unexpected network/);
  const early = demoReader({...node,getBlockNumber:async()=>9n},valid);
  assert.ok((await early()).every(r=>r.state==="unavailable"));
  const reorg = demoReader({...node,getBlock:async()=>({hash:zeroHash})},valid);
  assert.ok((await reorg()).every(r=>r.state==="mismatch"));
});

test("the stored reward is checked against Zama's live decryption permissions",async()=>{
  const { handle, readers } = storedReward;
  assert.deepEqual(readers.map(r=>[r.role,r.allowed]),
    [["Customer",true],["Researcher",true],["Triager",false],["Public",false]]);
  const reader = (answers,id=97) => accessReader({ getChainId:async()=>id, getBlockNumber:async()=>10n,
    multicall:async({blockNumber,contracts})=>{
      assert.equal(blockNumber,10n);
      assert.deepEqual(contracts.map(c=>c.functionName),
        ["awardAmount","persistAllowed","persistAllowed","persistAllowed","isAllowedForDecryption"]);
      return answers;
    } });
  assert.deepEqual(await reader([handle,true,true,false,false])(),
    {block:"10",states:Array(4).fill("verified")});
  assert.deepEqual((await reader([handle,true,true,true,false])()).states,["verified","verified","mismatch","verified"]);
  assert.deepEqual((await reader([zeroHash,true,true,false,false])()).states,Array(4).fill("mismatch"));
  await assert.rejects(reader([handle,true,true,false,false],56)(),/Unexpected network/);
});
