import { zeroHash, type Hex } from "viem";
import relay from "@chain/deployments/bsc-release.json";
import shortfall from "@chain/deployments/bsc-v3-shortfall.json";
import browser from "@chain/deployments/bsc-v3-browser.json";

/** Public finalizations only. The guide never submits a hash or arbitrary RPC query. */
function proofs(vault: string) {
  return (hash: string, label: string, operation: 1 | 2 | 3 | 4 | 5, outcome: 0 | 1, awardId: string = zeroHash) =>
    ({ label, hash: hash as Hex, address: vault as Hex, operation, outcome, awardId: awardId as Hex });
}

const app = proofs(browser.vault), short = proofs(shortfall.vault), v2 = proofs(relay.vault);
export const examples = [
  {
    title: "Browser V3", address: browser.vault,
    about: "A script ran every role through this web app. The triager changed between two reports.",
    receipts: [
      app(browser.transactions.finalizeOpen, "Program opened", 5, 1),
      app(browser.transactions.finalizeReserve, "First reward locked", 2, 1, browser.awards.first),
      app(browser.transactions.finalizeClaim, "First reward paid", 3, 1, browser.awards.first),
      app(browser.transactions.finalizeClaimSecond, "Paid after triager change", 3, 1, browser.awards.second),
    ],
  },
  {
    title: "Shortfall V3", address: shortfall.vault,
    about: "A Critical reward waited until the customer added funds.",
    receipts: [
      short(shortfall.transactions.finalizeShort, "Reward waits for funds", 2, 0, shortfall.awards.second),
      short(shortfall.transactions.finalizeRetry, "Locked after top-up", 2, 1, shortfall.awards.second),
      short(shortfall.transactions.finalizeClaimSecond, "Claim paid", 3, 1, shortfall.awards.second),
      short(shortfall.transactions.finalizeRefund, "Refund confirmed", 4, 1),
    ],
  },
  {
    title: "Relay V2", address: relay.vault,
    about: "The older version, where the customer entered the reward.",
    receipts: [
      v2(relay.transactions.finalizeTopUp, "Top-up confirmed", 1, 1),
      v2(relay.transactions.finalizeReserve, "Reward reserved", 2, 1, relay.awardId),
      v2(relay.transactions.finalizeClaim, "Claim paid", 3, 1, relay.awardId),
      v2(relay.transactions.finalizeRefund, "Refund confirmed", 4, 1),
    ],
  },
];
export const receipts = examples.flatMap(example => example.receipts);
export type Proof = typeof receipts[number];
export type ReceiptResult = { hash: Hex; block?: string; state: "verified" | "unavailable" | "mismatch" };

/** The first Browser V3 reward. Zama's access control contract on chain 97 decides who may decrypt the handle. */
export const storedReward = {
  address: browser.vault as Hex, awardId: browser.awards.first as Hex,
  handle: "0x94898cc3797153927152e0c4b21f548670a103c1f1ff00000000000000610500" as Hex,
  acl: "0x9Adac873Ae2f737AF011f0778305Cff0B220ac36" as Hex,
  readers: [
    { role: "Customer", account: browser.owner as Hex, allowed: true },
    { role: "Researcher", account: browser.recipient as Hex, allowed: true },
    { role: "Triager", account: browser.policy.triager as Hex, allowed: false },
    { role: "Public", account: undefined, allowed: false },
  ],
};
export type AccessResult = { block: string; states: ("verified" | "mismatch")[] };
