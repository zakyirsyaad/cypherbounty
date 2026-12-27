import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { decodeAbiParameters, decodeEventLog, decodeFunctionData, encodeFunctionResult, getAddress, keccak256,
  multicall3Abi, parseAbi, parseAbiParameters, toHex, zeroAddress, zeroHash } from "viem";
import { bscTestnet } from "viem/chains";
import { programEscrowAbi as abi } from "../../backend/packages/chain/src/abiV3.ts";
import { parseAmount } from "../../backend/packages/chain/src/input.ts";
import { token, tokenAbi } from "../../backend/shared/program.ts";
import { underlying } from "../src/lib/wrapping.ts";
import { code } from "./isolated.mjs";

const assets = [...tokenAbi, ...parseAbi([
  "function underlying() view returns (address)", "function rate() view returns (uint256)",
  "function symbol() view returns (string)", "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)",
])];
const frameType = parseAbiParameters("address,bytes,(bytes32[] topics,bytes data,address emitter)[],bytes,bytes");
const programType = parseAbiParameters("uint8,uint256,uint8,bytes32,bool,bytes32,bytes32[4]");
const awardType = parseAbiParameters("uint8,address,uint256,uint8,bytes32,bytes32,bytes32");
const names = ["open", "finalize", "authorizeAward", "finalize", "fund", "finalize", "reserve", "finalize",
  "proveFunds", "claim", "finalize", "finalize"];
const awardStep = 2;

async function trace(seed, project, browser = {}) {
  const { stdout } = await promisify(execFile)("forge", ["test", "--offline", "--color", "never",
    // Encryption draws random nonces. Both replays need the same ones, because the browser signs the first.
    "--fuzz-seed", keccak256(toHex(seed)), "--match-contract", "^BrowserAwardV3Test$", "-vv"], { cwd: "backend", maxBuffer: 8_000_000, env: { ...process.env,
    CB_TEST_V3_FIXTURE: seed, CB_TEST_V3_POLICY: project.policyHash,
    ...(browser.data ? { CB_TEST_V3_AWARD: browser.award, CB_TEST_V3_AUTHORIZE: browser.data } : {}),
  } }).catch(() => { throw Error("The V3 program or the browser consent failed in Forge"); });
  assert.match(stdout, /\[PASS\] test_BrowserAwardV3\(\)/);
  const values = label => [...stdout.matchAll(new RegExp("^ +" + label + ": (0x[\\da-f]+) *$", "gm"))].map(([, raw]) => raw);
  const frames = values("frame").map(raw => {
    const [from, data, logs, encodedProgram, encodedAward] = decodeAbiParameters(frameType, raw);
    const [phase, pendingId, pendingOperation, resultHandle, fundsProven, available, rewards] =
      decodeAbiParameters(programType, encodedProgram);
    const [statusOf, recipientOf, id, operation, result, awardAmount, awardTransferred] =
      decodeAbiParameters(awardType, encodedAward);
    return { from, data, call: decodeFunctionData({ abi, data }), logs,
      events: logs.map(log => decodeEventLog({ abi, ...log })),
      program: { phase, pendingId, pendingOperation, resultHandle, fundsProven, available, rewards },
      award: { statusOf, recipientOf, operationOf: [id, operation, result], awardAmount, awardTransferred } };
  });
  assert.deepEqual(frames.map(frame => frame.call.functionName), names);
  const [severity] = values("severity").map(raw => decodeAbiParameters(parseAbiParameters("bytes32,bytes"), raw));
  const readings = new Map(values("reading").map(raw => decodeAbiParameters(parseAbiParameters("bytes32,uint64"), raw)));
  return { frames, severity, readings };
}

/** Releases each post-state only after the right browser wallet submits the exact traced call. */
export async function programChain(seed, project, author, origin) {
  const receipts = new Map(), errors = [], reveals = [];
  let run = await trace(seed, project), award;
  const fields = { owner: project.owner, triager: project.triager, initialTriager: project.triager, triagerEpoch: 1n,
    nominatedTriager: zeroAddress, token, maxReward: parseAmount(project.cap), settlementWindow: project.settlement,
    refundAfter: 0n, policyHash: project.policyHash, minimums: project.minimums.map(parseAmount), nonceUsed: false,
    reputationRecorded: false, reputation: zeroHash, phase: 0, pendingId: 0n, pendingOperation: 0, pendingAward: zeroHash,
    resultHandle: zeroHash, fundsProven: false, available: zeroHash, rewards: Array(4).fill(zeroHash),
    statusOf: 0, recipientOf: zeroAddress, operationOf: [0n, 0, zeroHash], awardAmount: zeroHash, awardTransferred: zeroHash };
  const collateral = { isOperator: true, confidentialBalanceOf: zeroHash, underlying, rate: 1n, symbol: "cUSDCMock",
    decimals: 6, balanceOf: 0n, allowance: 0n };
  const head = () => toHex(bscTestnet.contracts.multicall3.blockCreated + 100 + receipts.size * 3);
  const blockHash = number => keccak256(toHex("synthetic block " + BigInt(number)));
  function operation(id) {
    if (id && id === fields.pendingId) return [fields.pendingOperation, zeroHash, fields.resultHandle];
    const [awardOperation, kind, result] = fields.operationOf;
    return id && id === awardOperation ? [kind, award, result] : [0, zeroHash, zeroHash];
  }
  function read(to, data) {
    if (data.startsWith("0x82ad56cb")) {
      const { args: [calls] } = decodeFunctionData({ abi: multicall3Abi, data });
      return encodeFunctionResult({ abi: multicall3Abi, functionName: "aggregate3",
        result: calls.map(call => ({ success: true, returnData: read(call.target, call.callData) })) });
    }
    const address = getAddress(to), program = address === project.address, contract = program ? abi : assets;
    assert.ok(program || [token, underlying].includes(address));
    const { functionName, args } = decodeFunctionData({ abi: contract, data });
    if (["statusOf", "recipientOf", "operationOf", "awardAmount", "awardTransferred"].includes(functionName) && award) {
      assert.equal(args[0], award);
    }
    const result = functionName === "operations" ? operation(args[0]) : (program ? fields : collateral)[functionName];
    assert.notEqual(result, undefined, "Unsupported contract read " + functionName);
    return encodeFunctionResult({ abi: contract, functionName, result });
  }
  function rpc({ method, params }) {
    switch (method) {
      case "eth_chainId": return "0x61";
      case "eth_getCode": return code;
      case "eth_blockNumber": return head();
      case "eth_getBlockByNumber": {
        const number = params[0] === "latest" ? head() : params[0];
        return { number, hash: blockHash(number), timestamp: toHex(Math.floor(Date.now() / 1000)), transactions: [] };
      }
      case "eth_call": return params[0].to ? read(params[0].to, params[0].data) : "0x";
      case "eth_estimateGas": return "0x100000";
      case "eth_getBalance": return "0xde0b6b3a7640000";
      case "eth_getTransactionReceipt": return receipts.get(params[0]) ?? null;
      default: throw Error("Unexpected local RPC request " + method);
    }
  }
  const server = createServer(async (req, res) => {
    if (req.headers.origin && req.headers.origin !== origin) return res.writeHead(403).end();
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "POST");
    if (req.method === "OPTIONS") return res.writeHead(204).end();
    if (req.method !== "POST") return res.writeHead(405).end();
    try {
      let body = "";
      for await (const chunk of req) body += chunk;
      const call = JSON.parse(body);
      const response = { jsonrpc: "2.0", id: call.id, result: rpc(call) };
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(response));
    } catch (error) {
      errors.push(error.message);
      res.writeHead(500).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  async function send(account, tx) {
    assert.equal(getAddress(tx.from), account);
    assert.equal(getAddress(tx.to), project.address);
    assert.equal(BigInt(tx.value ?? 0), 0n);
    if (receipts.size === awardStep) {
      const { functionName, args } = decodeFunctionData({ abi, data: tx.data });
      assert.equal(functionName, "authorizeAward");
      assert.equal(args[1], author);
      award = args[0];
      const consented = await trace(seed, project, { award, data: tx.data });
      assert.deepEqual(consented.frames.slice(0, awardStep), run.frames.slice(0, awardStep), "Forge must replay the same opening");
      run = consented;
    }
    const step = run.frames[receipts.size];
    assert.ok(step && step.from === account && step.data === tx.data, "Wallet action diverged from the V3 trace at step " + receipts.size);
    const transactionHash = keccak256(tx.data);
    const blockNumber = toHex(BigInt(head()) + 1n);
    const common = { transactionHash, blockNumber, blockHash: blockHash(blockNumber), transactionIndex: "0x0" };
    Object.assign(fields, step.program, receipts.size >= awardStep ? { ...step.award, nonceUsed: true } : {});
    receipts.set(transactionHash, { ...common, from: account, to: project.address, status: "0x1", type: "0x0",
      logs: step.logs.map(({ topics, data }, i) => ({ ...common, topics, data, address: project.address,
        logIndex: toHex(i), removed: false })) });
    return transactionHash;
  }

  const inputs = {
    open: { amounts: ["2", "8", "15", "40", "40"], take: ([table, deposit, inputProof]) =>
      ({ encryptedValues: [...table, deposit], inputProof }) },
    fund: { amounts: ["60"], take: ([amount, inputProof]) => ({ encryptedValues: [amount], inputProof }) },
  };
  function encrypt(account, { contractAddress, userAddress, values }) {
    assert.equal(getAddress(contractAddress), project.address);
    assert.equal(getAddress(userAddress), account);
    const { from, call: { functionName, args } } = run.frames[receipts.size];
    assert.equal(account, from);
    if (functionName === "authorizeAward") {
      assert.deepEqual(values, [{ type: "euint8", value: "2" }]);
      return { encryptedValues: [run.severity[0]], inputProof: run.severity[1] };
    }
    const { amounts, take } = inputs[functionName];
    assert.deepEqual(values, amounts.map(amount => ({ type: "euint64", value: String(parseAmount(amount)) })));
    return take(args);
  }
  function finalization(handle) {
    // Serve a proof only for a result that a submitted transaction has produced.
    const request = run.frames.slice(0, receipts.size).flatMap(frame => frame.events)
      .find(event => event.eventName === "Requested" && event.args.result === handle);
    assert.ok(request, "Unknown result handle");
    const { call: { args } } = run.frames.find(({ call }) => call.functionName === "finalize" && call.args[0] === request.args.id);
    return { outcome: args[1], decryptionProof: args[2] };
  }
  function reveal(account, requests) {
    return requests.map(({ contractAddress, encryptedValue }) => {
      assert.equal(getAddress(contractAddress), project.address);
      assert.ok(run.readings.has(encryptedValue), "Unexpected private read");
      reveals.push(account);
      return String(run.readings.get(encryptedValue));
    });
  }
  return { url: "http://127.0.0.1:" + server.address().port, close: () => server.close(), errors, receipts, reveals, send,
    steps: names.length,
    proof(account, method, request) {
      if (method === "encrypt") return encrypt(account, request);
      if (method === "finalize") return finalization(request.handle);
      assert.equal(method, "reveal");
      return reveal(account, request);
    } };
}
