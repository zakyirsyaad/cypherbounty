import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeAbiParameters, getContractAddress, keccak256, parseAbiParameters, zeroAddress, zeroHash } from "viem";
import { policyHash, policySchema } from "../../backend/shared/policy.ts";
import { deploymentData } from "../../backend/shared/deployment.ts";
import { creationBytecode as v3Bytecode } from "../../backend/packages/chain/src/bytecodeV3.ts";
import { approvalStatement, automatic, rotates, sandbox, token, programApi, programPath } from "../../backend/shared/program.ts";
import { verifyDeployment } from "../../backend/server/programs.ts";
import { createActivityReader, snapshot } from "../../backend/server/chain.ts";
import relay from "../../backend/packages/chain/deployments/bsc-release.json" with {type:"json"};

const { owner, triager } = sandbox;
const policy = {
  title: "Example project", description: "Synthetic reports only.", scope: ["Account", "Payments"],
  rules: "Use the test wallet only.", cap: "1.25", settlement: 86400, triager,
};
const hash = "0x" + "34".repeat(32), blockHash = "0x" + "ab".repeat(32);
const address = getContractAddress({ from: owner, nonce: 9n });
const code = "0x123456";
const receipt = { transactionHash:hash, status:"success", from:owner, to:null,
  contractAddress:address, blockHash, blockNumber:42n };
const tx = { hash, chainId:97, from:owner, to:null, nonce:9, value:0n, blockHash,
  blockNumber:42n, input:deploymentData(owner,policy) };
const values = [owner,triager,token,0,1250000n,86400,0n,0n,0,zeroHash,policyHash(owner,policy)];
function source(overrides={}) {
  return { transaction:async()=>tx, receipt:async()=>receipt, rpc:{
    getBlockNumber:async()=>44n, getChainId:async()=>97, getCode:async()=>code,
    getBlock:async ({blockNumber})=>({hash:blockHash,number:blockNumber ?? 44n,timestamp:123n}),
    multicall:async ({contracts})=>{
      assert.ok(contracts.every(c=>c.address===address));
      return values;
    },
  }, ...overrides };
}

test("public policy is canonical, bounded and tied to sponsor, addresses, scope and reward",()=>{
  const schema = policySchema(owner);
  assert.deepEqual(schema.parse({...policy, title:" Example project ", cap:"1.25000",triager:triager.toLowerCase()}),policy);
  for(const patch of [{scope:[]},{scope:["Form"," form "]},{scope:["a\nb"]},{title:sandbox.title},{title:"cipherbounty sandbox"},
    {rules:"too short"},{title:"no\u202ebidi"},{cap:"1.0000001"},{cap:"0"},{cap:"18446744073710"},
    {settlement:0},{settlement:86401},{settlement:366*86400},{owner},{triager:owner},
    {triager:token},{triager:zeroAddress},{triager:"invalid"},{runtimeHash:hash}]) {
    assert.equal(schema.safeParse({...policy,...patch}).success,false);
  }
  const committed = policyHash(owner,policy);
  assert.equal(committed,policyHash(owner,Object.fromEntries(Object.entries(policy).reverse())));
  assert.notEqual(committed,policyHash(address,policy));
  for(const patch of [{cap:"1.26"},{scope:["Settings"]},{triager:address},{rules:policy.rules+" More."},
    {title:"New project"},{description:"Another example."},{settlement:172800}]) {
    assert.notEqual(policyHash(owner,{...policy,...patch}),committed);
    assert.notEqual(deploymentData(owner,{...policy,...patch}),tx.input);
  }
});

test("only confirmed contract creation with the registered build and matching immutables is accepted",async()=>{
  const verify = readers => verifyDeployment(owner,policy,hash,readers);
  const project = await verify(source());
  assert.deepEqual(project,{...policy,address,owner,runtimeHash:keccak256(code),firstBlock:"42",
    keyApproved:false,deployHash:hash,policyHash:policyHash(owner,policy)});
  assert.equal(programPath(project,"workspace"),"/programs/"+address+"/workspace");
  assert.equal(programApi(project,"reports?view=mine"),"programs/"+address+"/reports?view=mine");
  assert.equal(programApi(sandbox,"keys"),"keys");
  for(const patch of [{status:"reverted"},{transactionHash:zeroHash},{from:triager},{to:address},{contractAddress:owner},
    {contractAddress:null},{blockHash:zeroHash},{blockNumber:41n}]) {
    await assert.rejects(verify(source({receipt:async()=>({...receipt,...patch})})),{status:422});
  }
  for(const patch of [{input:"0x1234"},{hash:zeroHash},{from:triager},{to:address},{nonce:5},{value:1n},
    {chainId:56},{blockHash:zeroHash},{blockNumber:41n}]) {
    await assert.rejects(verify(source({transaction:async()=>({...tx,...patch})})),{status:422});
  }
  for(const change of [{getBlockNumber:async()=>43n},{getCode:async()=>"0x"},
    {getBlock:async()=>({hash:zeroHash})}]) {
    await assert.rejects(verify(source({rpc:{...source().rpc,...change}})),{status:409});
  }
  for(const [index,value] of [[0,triager],[1,owner],[2,address],[4,1n],[5,2],[10,zeroHash]]) {
    await assert.rejects(verify(source({rpc:{...source().rpc,multicall:async()=>values.with(index,value)}})),
      /Unexpected program/);
  }
});

test("an empty new escrow never receives activity or receipts from the original sandbox",async()=>{
  const project = await verifyDeployment(owner,policy,hash,source());
  let receiptCalls = 0;
  const rpc = {getBlockNumber:async()=>100n,getLogs:async filter=>{
    assert.deepEqual(filter,{address,fromBlock:42n,toBlock:97n}); return [];
  }};
  const read = createActivityReader(rpc, async()=>{receiptCalls++},project);
  assert.deepEqual(await read(),{entries:[],partial:false});
  assert.equal(receiptCalls,0);
});

test("V2 deployment binds the original policy while a confirmed new triager controls the inbox",async()=>{
  const schema = policySchema(owner);
  assert.equal(schema.safeParse({...policy, settlement:300}).success,false);
  assert.equal(schema.safeParse({...policy, version:2, settlement:301}).success,false);
  assert.equal(schema.safeParse({...policy, version:2, settlement:86400}).success,true);
  assert.notEqual(policyHash(owner,policy),policyHash(owner,{...policy,version:2}));
  const p = schema.parse(relay.policy);
  assert.equal(policyHash(owner,p),relay.policyHash);
  assert.equal(keccak256(deploymentData(owner,p)),relay.creationHash);
  const create = {...tx,input:deploymentData(owner,p)};
  const liveRole = [triager,relay.replacement,2n,zeroAddress];
  const current = [owner,relay.replacement,token,3,3000000n,300,0n,0n,0,zeroHash,relay.policyHash];
  const verify = (role = liveRole, latest = role, snapshot = current) => verifyDeployment(owner,p,hash,source({
    transaction:async()=>create,
    rpc:{...source().rpc,multicall:async({contracts,blockNumber})=>{
      assert.ok(contracts.every(c=>c.address===address));
      return contracts[0].functionName==="initialTriager" ? (blockNumber===44n?latest:role) : snapshot;
    }},
  }));
  const project = await verify();
  assert.equal(project.initialTriager,triager);
  assert.equal(project.triager,relay.replacement);
  assert.equal(project.triagerEpoch,2);
  assert.equal(project.nominee,undefined);
  assert.equal(project.policyHash,relay.policyHash);
  await assert.rejects(verify(liveRole,liveRole.with(3,triager)),{status:409});
  for (const [index,value] of [[0,owner],[1,owner],[1,zeroAddress],[2,0n],[2,2n**54n]]) {
    await assert.rejects(verify(liveRole.with(index,value)),{status:409});
  }
  await assert.rejects(verify(liveRole,liveRole,current.with(1,triager)),/Unexpected program/);
  await assert.rejects(verifyDeployment(owner,p,hash,source()),{status:422});
});

test("adding V3 leaves every V1 and V2 commitment, deployment and approval unchanged",()=>{
  // Recorded before V3 existed. A changed value would make stored programs unreadable.
  for (const [version,commitment,creation] of [
    [undefined,"0x11e2c6413ccc241457f04f6f41d4bb81235dba7cdb6dff81fb0835b91b6706f5",
      "0x1a980723b516e539c2c87c68d24c67cebadc2da1c904d54a75ed5d2c222e6986"],
    [2,"0xc6f0f9bb8fcfaa6e3e791a93b4533e358a0088271650a230420125249e67a94d",
      "0x0bb0beaf4157be9ddb98e185e82c55e819447d50c213bd74c86d77de69fe2422"],
  ]) {
    const p = version ? {...policy,version} : policy;
    assert.equal(policyHash(owner,p),commitment);
    assert.equal(keccak256(deploymentData(owner,p)),creation);
  }
  const fingerprint = "ab".repeat(20);
  const statement = approvalStatement(sandbox,fingerprint);
  assert.equal(statement.includes("epoch"),false);
  for (const version of [2,3]) {
    assert.equal(approvalStatement({...sandbox,version,triagerEpoch:3},fingerprint),statement+"\nTriager epoch 3");
  }
  assert.deepEqual([undefined,2,3].map(version=>[rotates({version}),automatic({version})]),
    [[false,false],[true,false],[true,true]]);
});

const v3 = {...policy,version:3,cap:"40",minimums:["1","5","10","20"]};

test("V3 commits to one public minimum per severity",()=>{
  const schema = policySchema(owner);
  assert.deepEqual(schema.parse({...v3,minimums:["1.0","5"," 10 ","20.000"]}),v3);
  assert.equal(schema.safeParse({...v3,settlement:300}).success,true);
  for (const minimums of [undefined,[],["1","5","10"],["1","5","10","20","30"],["0","5","10","20"],
    ["6","5","10","20"],["1","5","10","41"],["1","5","10","x"]]) {
    assert.equal(schema.safeParse({...v3,minimums}).success,false);
  }
  for (const version of [undefined,2]) assert.equal(schema.safeParse({...v3,version}).success,false);
  const committed = policyHash(owner,v3);
  assert.notEqual(committed,policyHash(owner,{...v3,minimums:["1","5","10","21"]}));
  const data = deploymentData(owner,v3);
  assert.ok(data.startsWith(v3Bytecode));
  assert.deepEqual(decodeAbiParameters(
    parseAbiParameters("address,address,uint64,uint48,bytes32,uint64[4]"),"0x"+data.slice(v3Bytecode.length)),
    [token,triager,40_000_000n,86400,committed,[1_000_000n,5_000_000n,10_000_000n,20_000_000n]]);
});

test("a V3 deployment must hold the published minimums and reports its funds proof",async()=>{
  const roles = [triager,triager,1n,zeroAddress];
  const base = [owner,triager,token,1,40_000_000n,86400,0n,0n,0,zeroHash,policyHash(owner,v3)];
  const create = {...tx,input:deploymentData(owner,v3)};
  const rpc = (extra,main=base) => ({...source().rpc,multicall:async({contracts})=>({
    initialTriager:roles, owner:main, minimums:extra,
  })[contracts[0].functionName]});
  const minimums = [1_000_000n,5_000_000n,10_000_000n,20_000_000n];
  const verify = (extra,main) => verifyDeployment(owner,v3,hash,source({transaction:async()=>create,rpc:rpc(extra,main)}));
  const project = await verify([minimums,true]);
  assert.deepEqual(project.minimums,v3.minimums);
  assert.equal(project.triagerEpoch,1);
  await assert.rejects(verify([minimums.with(3,1n),true]),/Unexpected program/);
  assert.equal((await snapshot(project,rpc([minimums,true]))).fundsProven,true);
  assert.equal((await snapshot(project,rpc([minimums,false]))).fundsProven,false);
  // The program slot can hold the two operations that only V3 has.
  for (const [index,label] of [[5,"Opening"],[6,"Funds proof"]]) {
    const state = await snapshot(project,rpc([minimums,false],base.with(7,4n).with(8,index)));
    assert.equal(state.pending.operation,label);
  }
});
