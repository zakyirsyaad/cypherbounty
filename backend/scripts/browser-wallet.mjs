// A disposable wallet for the V3 browser run. Keys stay in this process. The page only gets EIP-1193.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodeFunctionData, getAddress, hexToString, isHex, keccak256, parseAbi, parseEther } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { programEscrowAbi as abi } from "../packages/chain/src/abiV3.ts";
import { assets, rpc, token, usdc } from "./bsc-demo.ts";
import { demoAccounts, demoHome } from "./demo-accounts.ts";
import { ensure } from "./testnet-steps.ts";

const maxGas = 8_000_000n, maxGasPrice = 200_000_000n, maxTokens = 10_000_000n;
const maxSpend = parseEther("0.02");
export const gasAllowance = parseEther("0.0003");
const typedData = ["AwardConsent", "UserDecryptRequestVerification"];
export const unwrapping = parseAbi([
  "function unwrap(address from, address to, bytes32 amount, bytes proof) returns (bytes32)",
  "function finalizeUnwrap(bytes32 id, uint64 amount, bytes proof)",
]);
const path = join(demoHome, "run-v3-browser.json");
export const profile = role => join(demoHome, "browser-v3", role);

/** The fourth wallet exists only for this run, so it lives in the run file and not in the shared account file. */
export function loadBrowserRun() {
  const keys = demoAccounts();
  const phrase = () => randomBytes(24).toString("base64url");
  const state = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {
    chainId: 97, successorKey: generatePrivateKey(), spent: "0", transactions: {}, signed: {},
    passphrases: { triager: phrase(), successor: phrase(), recipient: phrase() },
  };
  const accounts = { ...keys, successor: privateKeyToAccount(state.successorKey) };
  function save() {
    writeFileSync(path + ".tmp", JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
    renameSync(path + ".tmp", path);
  }
  save();
  return { state, save, accounts };
}

/** Decode the call and require that its target, spender and recipients belong to this run. */
function checkCall({ to, data }, { vault, accounts }) {
  if (!to) return "deploy";
  const target = getAddress(to);
  ensure(target === vault || target === token || target === usdc, "Unexpected contract " + target);
  const { functionName, args = [] } = decodeFunctionData({ abi: target === vault ? abi : [...assets, ...unwrapping], data });
  const { sponsor, recipient, successor } = accounts;
  ensure(functionName !== "unwrap" || args.slice(0, 2).every(party => getAddress(party) === recipient.address),
    "Unexpected wallet in unwrap");
  const receivers = { mint: sponsor.address, wrap: sponsor.address, approve: token, setOperator: vault,
    nominateTriager: successor.address, authorizeAward: recipient.address };
  const receiver = args[functionName === "authorizeAward" ? 1 : 0];
  ensure(!receivers[functionName] || getAddress(receiver) === receivers[functionName], "Unexpected receiver in " + functionName);
  ensure(!["mint", "wrap", "approve"].includes(functionName) || args[1] <= maxTokens, "Unexpected amount in " + functionName);
  return functionName;
}

export function createWallets({ state, save, accounts }, client = rpc) {
  let expected;
  async function broadcast(name, role, { to, data = "0x", value = 0n, gas }) {
    ensure(!state.transactions[name], name + " was already sent");
    const account = accounts[role];
    ensure(await client.getChainId() === 97, "Wrong network");
    const [nonce, gasPrice, balance] = await Promise.all([
      client.getTransactionCount({ address: account.address, blockTag: "pending" }), client.getGasPrice(),
      client.getBalance({ address: account.address }),
    ]);
    const limit = gas ?? await client.estimateGas({ account: account.address, to, data, value }) * 13n / 10n;
    ensure(gasPrice > 0n && gasPrice <= maxGasPrice && limit <= maxGas, "Unexpected gas for " + name);
    const cost = limit * gasPrice + value, spent = BigInt(state.spent) + cost;
    ensure(cost <= balance, "Not enough tBNB for " + name);
    ensure(spent <= maxSpend, "The run would pass its tBNB limit");
    const raw = await account.signTransaction({ type: "legacy", chainId: 97, nonce, gas: limit, gasPrice, to, data, value });
    const hash = keccak256(raw);
    // Saved before the first send. recover() repeats these exact bytes, which can never move funds twice.
    state.transactions[name] = hash;
    state.signed = { ...state.signed, [name]: raw };
    state.spent = String(spent);
    save();
    console.log(role.padEnd(9), name, hash);
    ensure(await client.sendRawTransaction({ serializedTransaction: raw }) === hash, "Unexpected transaction hash");
    return hash;
  }

  /** Before a rerun skips any recorded step, make sure that each one is on chain and succeeded. */
  async function recover() {
    for (const [name, hash] of Object.entries(state.transactions)) {
      let receipt = await client.getTransactionReceipt({ hash }).catch(() => null);
      if (!receipt) {
        if (state.signed?.[name]) await client.sendRawTransaction({ serializedTransaction: state.signed[name] }).catch(() => {});
        receipt = await client.waitForTransactionReceipt({ hash, confirmations: 3, timeout: 90_000 });
      }
      // Anyone can finish a conversion first, so that phase checks the balances instead.
      ensure(receipt.status === "success" || name === "finalizeUnwrap", name + " reverted. Check " + hash + " before continuing");
    }
  }

  async function request(role, method, params) {
    const account = accounts[role];
    if (method === "personal_sign") {
      const message = isHex(params[0]) ? hexToString(params[0]) : params[0];
      ensure(getAddress(params[1]) === account.address, "Wrong signer");
      console.log(role.padEnd(9), "signs:", message.split("\n")[0].slice(0, 90));
      return account.signMessage({ message });
    }
    if (method === "eth_signTypedData_v4") {
      const data = JSON.parse(params[1]);
      ensure(getAddress(params[0]) === account.address, "Wrong signer");
      ensure(typedData.includes(data.primaryType), "Unexpected typed data " + data.primaryType);
      ensure(data.primaryType !== "AwardConsent" ||
        (Number(data.domain.chainId) === 97 && getAddress(data.domain.verifyingContract) === state.vault), "Unexpected consent domain");
      console.log(role.padEnd(9), "signs:", data.primaryType);
      return account.signTypedData(data);
    }
    ensure(method === "eth_sendTransaction", "Unexpected wallet method " + method);
    const [tx] = params;
    ensure(getAddress(tx.from) === account.address && BigInt(tx.value ?? 0) === 0n, "Unexpected sender or value");
    const called = checkCall(tx, { vault: state.vault, accounts });
    ensure(expected?.role === role && expected.call === called, "The app sent " + called + " while the run expected " + expected?.call);
    const { name, check } = expected;
    expected = undefined;
    check?.(tx);
    return broadcast(name, role, { to: tx.to, data: tx.data, gas: tx.gas && BigInt(tx.gas) });
  }

  /** Only the run's own wallets receive gas. */
  async function fundGas(name, role) {
    if (state.transactions[name]) return;
    ensure(role !== "sponsor", "The sponsor pays the gas");
    await broadcast(name, "sponsor", { to: accounts[role].address, value: gasAllowance });
  }
  return { request, fundGas, recover, expect: next => { expected = next; } };
}

export async function confirmed(hash) {
  const receipt = await rpc.waitForTransactionReceipt({ hash, confirmations: 3, timeout: 90_000 });
  ensure(receipt.status === "success", "Failed transaction " + hash);
  return receipt;
}
