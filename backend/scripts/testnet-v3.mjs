// check: simulate both V3 demos without wallets. prepare: create or read the demo wallets.
// run and shortfall broadcast on chain 97. A rerun resumes the same transactions.
import { formatEther } from "viem";
import { parseAmount } from "../packages/chain/src/input.ts";
import { rpc, token } from "./bsc-demo.ts";
import { ensure } from "./testnet-steps.ts";
import { high, rewards, shortfall, single } from "./v3-demo.mjs";
import {
  authorize, balanceHandle, decrypt, finalize, fundTriager, loadRun, newAwardId, openProgram, operations, statuses,
} from "./v3-run.mjs";
import { runShortfall } from "./v3-shortfall.mjs";

async function runSingle(run) {
  const { demo, accounts: { recipient }, state, step, save, client, read, call } = run;
  const { awardId } = state;
  let connected;
  const owner = () => connected ??= client("sponsor");
  await openProgram(run, owner);
  await fundTriager(run);
  const authorized = await authorize(run, client("triager"), "authorize", awardId, high);
  await finalize(run, owner(), "finalizeReserve", authorized, operations.reserve);
  // The sponsor sends the claim to show that the researcher needs no gas.
  const claimed = await step("claim", "sponsor", async () => {
    ensure(await read("statusOf", awardId) === statuses.reserved, "Award must be Reserved");
    state.balanceBefore = await balanceHandle(recipient);
    save();
    return call("claim", awardId);
  });
  await finalize(run, owner(), "finalizeClaim", claimed, operations.claim);
  ensure(await read("statusOf", awardId) === statuses.paid, "Award is not Paid");

  const reward = parseAmount(rewards[high]);
  const researcher = client("recipient"), wallet = client("recipient", token);
  ensure(await decrypt(researcher, await read("awardAmount", awardId)) === reward, "Wrong locked reward");
  ensure(await decrypt(researcher, await read("awardTransferred", awardId)) === reward, "Wrong payment");
  ensure(await decrypt(wallet, await balanceHandle(recipient)) - await decrypt(wallet, state.balanceBefore) === reward,
    "Wrong wallet balance");
  ensure(await decrypt(owner(), await read("available")) === parseAmount(demo.funding) - reward, "Wrong remaining balance");
  console.log("Locked reward, payment, wallet balance and remaining budget all match");
}

async function broadcast(demo, fresh, scenario) {
  const run = loadRun(demo, { fresh });
  if (run.state.verified) return console.log("This V3 demo is already complete:", run.state.vault);
  try {
    await scenario(run);
    run.state.verified = true;
    run.save();
  } finally {
    run.dispose();
  }
}

const modes = {
  async check() {
    const { checkShortfall, checkSingle } = await import("./check-v3.mjs");
    const gas = await Promise.all([checkSingle(), checkShortfall()]);
    console.log("All steps passed. Total gas", gas.map(String).join(" and "));
  },
  async prepare() {
    const { accounts } = loadRun(single, { init: true, fresh: { awardId: newAwardId() } });
    for (const [role, address] of Object.entries(accounts)) {
      console.log(role, address, formatEther(await rpc.getBalance({ address })), "tBNB");
    }
  },
  run: () => broadcast(single, { awardId: newAwardId() }, runSingle),
  shortfall: () => broadcast(shortfall, { first: newAwardId(), second: newAwardId() }, runShortfall),
};

try {
  const mode = process.argv[2];
  ensure(process.argv.length === 3 && Object.hasOwn(modes, mode), "Use check, prepare, run or shortfall");
  ensure(await rpc.getChainId() === 97, "Expected BSC Testnet");
  await modes[mode]();
} catch (error) {
  // Do not print raw RPC requests, SDK contexts or accounts.
  console.error(error instanceof Error ? error.message.split("\n")[0].slice(0, 180) : "Testnet operation failed");
  process.exitCode = 1;
}
process.exit(process.exitCode ?? 0);
