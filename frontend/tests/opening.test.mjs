import assert from "node:assert/strict";
import { test } from "node:test";
import { addWrap, checkOpening, depositHint, proofHint, wrapHint } from "../src/lib/opening.ts";

const terms = { cap: "40", minimums: ["1", "5", "10", "20"] };
const check = (table, deposit) => checkOpening(terms, table, deposit);

test("an opening within the public terms is ready", () => {
  assert.deepEqual(check(["2", "8", "15", "40"], "100"), { rewards: [undefined, undefined, undefined, undefined],
    deposit: undefined, ready: true });
  assert.equal(check(["1", "5", "10", "20"], "20").ready, true, "the minimums themselves are allowed");
});

test("each reward names the public term it breaks", () => {
  const { rewards, ready } = check(["0.5", "8", "7", "41"], "100");
  assert.deepEqual(rewards, ["Must be at least the public minimum of 1.", undefined,
    "Must be at least the public minimum of 10.", "Cannot be above the public maximum of 40."]);
  assert.equal(ready, false);
  assert.deepEqual(check(["12", "11", "15", "40"], "100").rewards,
    [undefined, "Cannot be lower than Low.", undefined, undefined]);
  assert.equal(check(["1", "5", "1e3", "40"], "100").rewards[2], "Enter a positive amount with up to six decimal places.");
});

test("the deposit must cover one Critical reward", () => {
  assert.equal(check(["2", "8", "15", "40"], "39.999999").deposit, "Must cover one Critical reward of 40.");
  assert.equal(check(["2", "8", "15", ""], "39").deposit, undefined, "wait until the Critical reward is known");
});

test("empty fields are unfinished, not wrong", () => {
  const empty = check(["", "", "", ""], "");
  assert.deepEqual(empty, { rewards: [undefined, undefined, undefined, undefined], deposit: undefined, ready: false });
});

test("after a public wrap, the opening hint still asks for one Critical reward", () => {
  assert.match(wrapHint("8", false), /wrapped 8 cUSDCMock\. Deposit less to keep the program balance private\.$/);
  assert.match(wrapHint("8", true), /Deposit less to keep the program balance private, but enough for one Critical reward\.$/);
});

test("the hints name what a public wrap gives away", () => {
  // A pass after one locked reward leaves room for a second Critical reward, which needs twice the minimum.
  assert.match(wrapHint("39.999999", true, terms.minimums), /Wrap at least 40 in total\. .*wasn’t Critical\.$/);
  assert.doesNotMatch(wrapHint("40", true, terms.minimums), /in total/);
  assert.doesNotMatch(wrapHint("8", false, terms.minimums), /in total/);
  assert.match(proofHint(terms.minimums), /add up to less than 40 cUSDCMock/);
  assert.match(proofHint(["1", "5", "10", "0.000001"]), /less than 0\.000002 cUSDCMock/);
});

test("depositing exactly what was wrapped is called out before signing", () => {
  // One wrap is limited to 10, so a larger deposit needs several.
  assert.equal(addWrap(addWrap("", "10"), "2.5"), "12.5");
  assert.match(depositHint("12.5", addWrap("10", "2.5")), /exactly what you just wrapped/);
  assert.match(depositHint("8", "8.0"), /exactly what you just wrapped/);
  // The page forgets the wrap after a reload, but the wallet balance still gives a clue.
  assert.match(depositHint("8", "", "8"), /whole wallet balance/);
  assert.match(depositHint("8", "8", "8"), /exactly what you just wrapped/);
  for (const [deposit, wrapped, balance] of [["7.999999", "8", "8"], ["8", "", null], ["", "8", "8"], ["1e3", "1000", "1000"]]) {
    assert.equal(depositHint(deposit, wrapped, balance), undefined);
  }
});
