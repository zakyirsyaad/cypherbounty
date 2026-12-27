// Two awards are requested before either settles. The second waits for money, and nothing is ever cut.
import { setTimeout as delay } from "node:timers/promises";
import { parseAmount } from "../packages/chain/src/input.ts";
import { rpc, token } from "./bsc-demo.ts";
import { ensure } from "./testnet-steps.ts";
import { critical, high, rewards } from "./v3-demo.mjs";
import {
  authorize, balanceHandle, decrypt, deposit, finalize, fundTriager, openProgram, operations, outcomes, phases, statuses,
} from "./v3-run.mjs";

const pollMilliseconds = 10_000;

async function closeAndRefund(run, owner) {
  const { accounts: { sponsor }, state, step, save, read, call } = run;
  await step("close", "sponsor", async () => call("closeIntake"));
  const refundAfter = await read("refundAfter");
  if (!state.transactions.refund) {
    console.log("Waiting for the review window to end at", new Date(Number(refundAfter) * 1000).toISOString());
    while ((await rpc.getBlock()).timestamp < refundAfter) await delay(pollMilliseconds);
  }
  const refunded = await step("refund", "sponsor", async () => {
    state.sponsorBefore = await balanceHandle(sponsor);
    save();
    return call("refundAvailable");
  });
  await finalize(run, owner, "finalizeRefund", refunded, operations.refund);
  ensure(await read("phase") === phases.settled, "Program must be Settled");
}

async function checkAmounts(run, owner) {
  const { demo, accounts: { sponsor, recipient }, state, client, read } = run;
  const researcher = client("recipient"), wallet = client("recipient", token), treasury = client("sponsor", token);
  const expected = { first: parseAmount(rewards[high]), second: parseAmount(rewards[critical]) };
  for (const award of ["first", "second"]) {
    ensure(await decrypt(researcher, await read("awardAmount", state[award])) === expected[award], "Wrong reward: " + award);
    ensure(await decrypt(researcher, await read("awardTransferred", state[award])) === expected[award], "Wrong payment: " + award);
  }
  const paid = expected.first + expected.second;
  const left = parseAmount(demo.funding) + parseAmount(demo.topUp) - paid;
  ensure(await decrypt(wallet, await balanceHandle(recipient)) - await decrypt(wallet, state.balanceBefore) === paid,
    "Wrong wallet balance");
  ensure(await decrypt(treasury, await balanceHandle(sponsor)) - await decrypt(treasury, state.sponsorBefore) === left,
    "Wrong refund");
  ensure(await decrypt(owner, await read("available")) === 0n, "Budget must be empty");
  console.log("Both full rewards, the wallet balance, the refund and the empty budget all match");
}

export async function runShortfall(run) {
  const { demo, accounts: { recipient }, state, step, save, client, read, call } = run;
  const { first, second } = state;
  let connected;
  const owner = () => connected ??= client("sponsor");
  await openProgram(run, owner);
  await fundTriager(run);
  const reviewer = client("triager");
  const highAward = await authorize(run, reviewer, "authorizeFirst", first, high);
  const criticalAward = await authorize(run, reviewer, "authorizeSecond", second, critical);
  // Settle the later request first. Each award has its own operation.
  await finalize(run, owner(), "finalizeShort", criticalAward, operations.reserve, outcomes.failed);
  await finalize(run, owner(), "finalizeFirst", highAward, operations.reserve);
  if (!state.transactions.topUp) {
    ensure(await read("statusOf", first) === statuses.reserved && await read("statusOf", second) === statuses.needsFunds,
      "Expected one Reserved award and one that needs funds");
  }
  const topUp = await deposit(run, { operator: "operatorTopUp", deposit: "topUp", revoke: "revokeTopUp" },
    () => owner().prepareFunding(demo.topUp));
  await finalize(run, owner(), "finalizeTopUp", topUp, operations.fund);
  const retried = await step("retry", "sponsor", async () => call("reserve", second));
  await finalize(run, owner(), "finalizeRetry", retried, operations.reserve);
  const firstClaim = await step("claimFirst", "sponsor", async () => {
    state.balanceBefore = await balanceHandle(recipient);
    save();
    return call("claim", first);
  });
  const secondClaim = await step("claimSecond", "sponsor", async () => call("claim", second));
  await finalize(run, owner(), "finalizeClaimSecond", secondClaim, operations.claim);
  await finalize(run, owner(), "finalizeClaimFirst", firstClaim, operations.claim);
  for (const award of [first, second]) ensure(await read("statusOf", award) === statuses.paid, "Award is not Paid");
  await closeAndRefund(run, owner());
  await checkAmounts(run, owner());
}
