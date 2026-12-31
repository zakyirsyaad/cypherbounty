import { formatUnits, getAddress, keccak256, toHex, type Address, type Hex, parseAbi, verifyMessage } from "viem";
import deployment from "@chain/deployments/bsc-testnet.json";
import { programEscrowAbi } from "@chain/src/abiV2";
import { programEscrowAbi as v3Abi } from "@chain/src/abiV3";

// V1, V2 and V3 share these getters and events. Functions that only V3 has need escrowV3At.
export const escrowAt = (address: Address) => ({ address, abi: programEscrowAbi } as const);
export const escrowV3At = (address: Address) => ({ address, abi: v3Abi } as const);
export const escrow = escrowAt(getAddress(deployment.vault));
export const token = getAddress(deployment.token);
export const owner = getAddress(deployment.accounts.sponsor);
export const triager = getAddress(deployment.accounts.triager);
export const runtimeHash = deployment.runtimeHash;
export const tokenAbi = parseAbi([
  "function isOperator(address holder,address spender) view returns (bool)",
  "function setOperator(address spender,uint48 until)",
  "function confidentialBalanceOf(address account) view returns (bytes32)",
]);
export const explorer = "https://testnet.bscscan.com";
export const title = "Hushbug Sandbox";
export const short = (id: string) => id.slice(0,6) + "…" + id.slice(-4);
export const display = (value: bigint) => formatUnits(value, 6);
export const days = (seconds: number) => seconds === 300 ? "5 minutes (demo)" :
  seconds === 86400 ? "1 day" : seconds / 86400 + " days";
// Same order as the severity index in ProgramEscrowV3.
export const severities = ["Low", "Medium", "High", "Critical"] as const;
export type PerSeverity<T> = [T, T, T, T];
export type Policy = {
  version?: 2 | 3; minimums?: PerSeverity<string>;
  title: string; description: string; scope: string[]; rules: string;
  triager: Address; cap: string; settlement: number;
};
export type Project = Policy & {
  address: Address; owner: Address; firstBlock: string; policyHash: Hex; runtimeHash: Hex; deployHash: Hex;
  keyApproved?: boolean;
  initialTriager?: Address; triagerEpoch?: number; nominee?: Address;
};
/** V2 and V3 can replace their triager. */
export const rotates = ({ version }: Pick<Policy, "version">) => version === 2 || version === 3;
/** In V3 the contract picks and locks the reward. In V1 and V2 the customer enters it. */
export const automatic = ({ version }: Pick<Policy, "version">) => version === 3;
export const sandbox: Project = {
  address: escrow.address, owner, triager, title, cap: "100", settlement: 172800,
  description: "A testnet program for private reports and encrypted rewards on BNB Smart Chain.",
  scope: ["ProgramEscrow.sol", "Reward workflow"], rules: "Use synthetic reports and test tokens only.",
  firstBlock: "149399569", policyHash: keccak256(toHex("demo-policy-v1")),
  runtimeHash: runtimeHash as Hex, deployHash: deployment.transactions.deploy as Hex,
};
export function programPath(project: Project, page = "") {
  if (page && project.address === sandbox.address) return "/" + page;
  return "/programs/" + project.address + (page ? "/" + page : "");
}
export function programApi(project: Project, path = "program") {
  if (project.address === sandbox.address) return path;
  return "programs/" + project.address + (path === "program" ? "" : "/" + path);
}
export const phases = ["Draft", "Open", "Intake closed", "Settled"] as const;
export const statuses = ["Awaiting authorization", "Eligible", "Reserving", "Needs revision",
  "Reserved", "Paying", "Paid", "Reconcile"] as const;
export const operations = ["None", "Deposit", "Reservation", "Claim", "Refund", "Opening", "Funds proof"] as const;
export type Activity = { hash: Hex; block: string; logIndex: number; action: string; outcome: string };
export type Program = {
  project?: Project;
  phase: typeof phases[number]; block: string; cap: string; settlement: number; refundAfter: number;
  keyRegistered?: boolean; keyApproved?: boolean; fundsProven?: boolean;
  pending: null | { id: string; operation: string; award: Hex }; timestamp: number;
};
export function reviewOpen(program: Program) {
  return program.phase === "Open" ||
    (program.phase === "Intake closed" && program.timestamp < program.refundAfter);
}
export type Award = {
  id: Hex; state: typeof statuses[number]; recipient: Address;
  /** V3 only. Each award waits for its own proof. */
  operation?: { id: string; operation: string } | null;
};
type Version = Pick<Policy, "version">;
/** V3 reuses the "Needs revision" position for a fixed reward that the balance did not cover. */
export const awardLabel = (state: Award["state"], project: Version) =>
  state === "Needs revision" && automatic(project) ? "Needs funds" : state;
/** V1 and V2 hold one operation per program. In V3 awards never wait for the customer's operation. */
export const programBusy = (program: Program, project: Version) => !!program.pending && !automatic(project);
/** The contract lets a new customer operation replace an unanswered funds proof. */
export const fundsBusy = (program: Program, project: Version) =>
  !!program.pending && !(automatic(project) && program.pending.operation === "Funds proof");
/** No funds can be locked for this award any more. */
export function rewardEnded(state: Award["state"], program: Program, project: Version) {
  if (state === "Needs revision" && automatic(project)) return program.phase === "Settled";
  return ["Awaiting authorization", "Eligible", "Needs revision"].includes(state) && !reviewOpen(program);
}
/** V3 only. The triager writes to the customer after the severity, with a warning until the reward is locked. */
export function summaryTiming(state: Award["state"], program: Program, project: Version, consentDeadline: number) {
  if (!["Awaiting authorization", "Reserving", "Needs revision"].includes(state) || rewardEnded(state, program, project)) return "ready";
  // Without a valid consent the triager can't set a severity, and only the researcher can renew it.
  return state === "Awaiting authorization" && consentDeadline > program.timestamp ? "wait" : "early";
}
export type KeyRecord = { wallet: Address; armor: string; fingerprint: string; signature: Hex; approval?: Hex };
export type Registry = { own: KeyRecord | null; reviewer: KeyRecord | null; sponsor?: KeyRecord };
export type Review = "Submitted" | "In review" | "Accepted" | "Rejected" | "Duplicate" | "Remediated" | "Closed";
export const accepted = (state: Review) => ["Accepted", "Remediated", "Closed"].includes(state);
export type Consent = { awardId: Hex; nonce: string; deadline: number; signature: Hex };
export type DashboardReport = {
  id: string; state: Review; consentDeadline: number; needsHandoff: boolean; awardId?: Hex;
};
export type DashboardGroup = { project: Project; reports: DashboardReport[] | null };
export type Report = {
  id: string; author: Address; created: string; state: Review; authorKey?: KeyRecord;
  ciphertext?: string; consent?: Consent; consentDeadline?: number; awardId: Hex; paymentHash?: Hex;
  needsHandoff?: boolean; revision?: number;
};
/** Names used in signed statements. The app was called CipherBounty, and the customer was once the sponsor. */
export type Wording = { app: "Hushbug" | "CipherBounty"; owner: "Customer" | "Sponsor" };
export const wording: Wording = { app: "Hushbug", owner: "Customer" };
const earlierWordings: Wording[] = [{ app: "CipherBounty", owner: "Customer" }, { app: "CipherBounty", owner: "Sponsor" }];

/** For signatures in the database. New signatures must use the current wording. */
export async function verifyStoredStatement(address: Address, signature: Hex, statement: (words: Wording) => string) {
  for (const words of [wording, ...earlierWordings]) {
    if (await verifyMessage({ address, signature, message: statement(words) })) return true;
  }
  return false;
}
export const keyStatement = (account: Address, fingerprint: string, vault = escrow.address, { app } = wording) => [
  "Register my " + app + " report encryption key.", "BSC Testnet (97)",
  "Escrow " + vault, "Account " + account, "Fingerprint " + fingerprint,
].join("\n");
export const approvalStatement = (project: Project, fingerprint: string, { app, owner } = wording) => [
  "Approve this triager key for " + app + " reports.", "BSC Testnet (97)",
  "Escrow " + project.address, owner + " " + project.owner,
  "Triager " + project.triager, "Fingerprint " + fingerprint,
  ...(rotates(project) ? ["Triager epoch " + project.triagerEpoch] : []),
].join("\n");

export const verifyStoredKeyApproval = (project: Project, fingerprint: string, signature: Hex) =>
  verifyStoredStatement(project.owner, signature, words => approvalStatement(project, fingerprint, words));
