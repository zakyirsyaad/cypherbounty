import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeAbiParameters, encodeEventTopics, parseAbiParameters, zeroHash } from "viem";
import { programEscrowAbi } from "../../backend/packages/chain/src/abiV3.ts";
import { awardLabel, fundsBusy, programBusy, rewardEnded, summaryTiming } from "../../backend/shared/program.ts";
import { settlement } from "../src/lib/transactions.ts";
import { rewardAction } from "../src/lib/award-summary.ts";
import { parseProgramView } from "../src/lib/program-location.ts";

const v2 = { version: 2 }, v3 = { version: 3 };
const at = (phase, change = {}) => ({ phase, timestamp: 100, refundAfter: 200, pending: null, ...change });
const pending = operation => ({ pending: { id: "4", operation, award: zeroHash } });

test("the same contract status asks a V3 customer for funds and an older one for a new amount", () => {
  assert.equal(awardLabel("Needs revision", v2), "Needs revision");
  assert.equal(awardLabel("Needs revision", {}), "Needs revision");
  assert.equal(awardLabel("Needs revision", v3), "Needs funds");
  assert.equal(awardLabel("Reserved", v3), "Reserved");
});

test("a pending customer operation blocks awards in V2 but not in V3", () => {
  assert.equal(programBusy(at("Open", pending("Deposit")), v2), true);
  assert.equal(programBusy(at("Open", pending("Deposit")), v3), false);
  assert.equal(programBusy(at("Open"), v2), false);
});

test("only an unanswered funds proof can be replaced by another customer operation", () => {
  assert.equal(fundsBusy(at("Open", pending("Deposit")), v3), true);
  assert.equal(fundsBusy(at("Open", pending("Funds proof")), v3), false);
  assert.equal(fundsBusy(at("Open"), v3), false);
  assert.equal(fundsBusy(at("Open", pending("Reservation")), v2), true);
});

test("a V3 reward can still be funded after the review window, until the program settles", () => {
  const late = at("Intake closed", { timestamp: 300 });
  assert.equal(rewardEnded("Needs revision", late, v2), true);
  assert.equal(rewardEnded("Needs revision", late, v3), false);
  assert.equal(rewardEnded("Needs revision", at("Settled"), v3), true);
  for (const project of [v2, v3]) {
    assert.equal(rewardEnded("Awaiting authorization", late, project), true);
    assert.equal(rewardEnded("Awaiting authorization", at("Open"), project), false);
    assert.equal(rewardEnded("Reserved", at("Settled"), project), false);
  }
});

const vault = "0x00000000000000000000000000000000000000AA";
const finalized = (operation, outcome) => ({ logs: [{
  address: vault, data: encodeAbiParameters(parseAbiParameters("uint8"), [outcome]),
  topics: encodeEventTopics({ abi: programEscrowAbi, eventName: "Finalized",
    args: { id: 7n, operation, awardId: zeroHash } }),
}] });

test("a failed V3 result names the step that fixes it", () => {
  const read = (operation, outcome, project) => settlement(finalized(operation, outcome), 7n, { ...project, address: vault });
  assert.match(read(2, 0, v2), /^Reservation declined\. No budget was deducted\. Revise the amount\.$/);
  assert.match(read(2, 0, v3), /doesn’t cover this reward.*the customer adds funds/);
  assert.match(read(5, 0, v3), /^Opening declined\. No tokens moved\./);
  assert.match(read(6, 0, v3), /doesn’t cover one Critical reward/);
  assert.equal(read(5, 1, v3), "Opening confirmed.");
  assert.equal(read(6, 1, v3), "Funds proof confirmed.");
});

test("the catalog keeps a V3 filter in the URL", () => {
  assert.equal(parseProgramView("?version=3").version, "3");
  assert.equal(parseProgramView("?version=4").version, "");
});

test("the researcher dashboard offers a V3 claim while the customer funds the program", () => {
  const report = { state: "Accepted", awardId: "0x01" };
  const busy = at("Open", pending("Deposit"));
  assert.equal(rewardAction(report, v3, busy, "Reserved"), "Claim reward");
  assert.equal(rewardAction(report, v2, busy, "Reserved"), "Reserved");
  assert.equal(rewardAction(report, v3, at("Open"), "Paying"), "Finalize claim");
  assert.equal(rewardAction(report, v2, at("Open", { pending: { id: "4", operation: "Claim", award: "0x01" } }), "Paying"), "Finalize claim");
  assert.equal(rewardAction(report, v2, at("Open"), "Paying"), "Paying");
  assert.equal(rewardAction(report, v3, at("Open"), "Reconcile"), "Claim reward");
  assert.equal(rewardAction(report, {}, at("Open"), "Reconcile"), "Reconcile");
  assert.equal(rewardAction(report, v3, at("Intake closed", { timestamp: 300 }), "Needs revision"), "Needs funds");
  assert.equal(rewardAction(report, v2, at("Intake closed", { timestamp: 300 }), "Needs revision"), "Window ended");
  assert.equal(rewardAction({ state: "Submitted" }, v3, at("Open"), undefined), undefined);
  assert.equal(rewardAction(report, v3, undefined, "Reserved"), "Check reward");
});

const timing = (state, program = at("Open"), deadline = 200) => summaryTiming(state, program, v3, deadline);

test("the bug summary waits for the severity while the researcher can still be paid", () => {
  assert.equal(timing("Awaiting authorization"), "wait");
  assert.equal(timing("Awaiting authorization", at("Intake closed", { refundAfter: 101 })), "wait");
});

test("an expired consent or a closed review window doesn't hold the summary back", () => {
  assert.equal(timing("Awaiting authorization", at("Open"), 100), "early");
  assert.equal(timing("Awaiting authorization", at("Intake closed", { refundAfter: 100 })), "ready");
});

test("the triager is warned until the reward is locked or can't be locked any more", () => {
  for (const state of ["Reserving", "Needs revision"]) assert.equal(timing(state), "early", state);
  for (const state of ["Reserved", "Paying", "Paid", "Reconcile"]) assert.equal(timing(state), "ready", state);
  assert.equal(timing("Needs revision", at("Settled")), "ready");
});
