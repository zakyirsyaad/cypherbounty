import assert from "node:assert/strict";
import { test } from "node:test";
import { sandbox } from "../../backend/shared/program.ts";
import { draftErrors, emptyDraft, parseDraft, readDraft } from "../src/lib/program-draft.ts";

const complete = { ...emptyDraft, title: "Sample program", description: "A test project for wallet screens.",
  scope: "Wallet list\n\n Receipt ", rules: "Use a simulated balance and a test wallet.",
  low: "0.5", medium: "1", high: "2", critical: "3", cap: "3.75", settlement: "1", triager: sandbox.triager };
const errors = change => draftErrors(parseDraft(sandbox.owner, { ...complete, ...change }));

test("a complete draft becomes a V3 policy with one minimum per severity", () => {
  const { data } = parseDraft(sandbox.owner, complete);
  assert.equal(data.version, 3);
  assert.deepEqual(data.minimums, ["0.5", "1", "2", "3"]);
  assert.deepEqual(data.scope, ["Wallet list", "Receipt"]);
  assert.equal(data.settlement, 86400);
  assert.equal(parseDraft(sandbox.owner, { ...complete, testWindow: true }).data.settlement, 300);
});

test("each minimum reports its own problem", () => {
  assert.deepEqual(errors({}), {});
  assert.deepEqual(Object.keys(errors({ medium: "" })), ["medium"]);
  assert.deepEqual(errors({ high: "0.75" }), { high: "High cannot pay less than Medium." });
  assert.deepEqual(errors({ critical: "4" }), { critical: "The Critical minimum cannot be above the maximum reward." });
  assert.deepEqual(errors({ settlement: "1.5" }), { settlement: "Enter a whole number from 1 to 365." });
});

test("a draft saved before minimums existed still opens", () => {
  const { low, medium, high, critical, ...old } = complete;
  const draft = readDraft(JSON.stringify({ ...old, testWindow: true, editedAt: 5 }));
  assert.equal(draft.title, complete.title);
  assert.equal(draft.testWindow, true);
  assert.equal(draft.editedAt, 5);
  assert.deepEqual([draft.low, draft.critical], ["", ""]);
  assert.equal(readDraft(JSON.stringify({ ...old, settlement: "demo" })).testWindow, true);
});

test("an unreadable draft is ignored", () => {
  for (const value of [null, "", "{", "null", "{}", JSON.stringify({ ...complete, cap: 3 })]) {
    assert.equal(readDraft(value), undefined);
  }
});
