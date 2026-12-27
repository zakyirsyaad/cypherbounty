import assert from "node:assert/strict";
import { test } from "node:test";
import { checkOpening, wrapHint } from "../src/lib/opening.ts";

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
