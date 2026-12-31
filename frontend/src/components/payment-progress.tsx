import { automatic, days, reviewOpen, rewardEnded, rotates, severities, type Award, type Program, type Project } from "@shared/program";
import styles from "./payment-progress.module.css";

export function RewardTerms({ project, proven }: { project: Project; proven?: boolean }) {
  if (automatic(project) && project.minimums) return <div className="stack-tight">
    <strong>What you’re signing</strong>
    <p className="subtle">For 30 days, the triager can link this report’s reward to this wallet.
      That makes your wallet and reward reference public. Your signature grants no token approval.
      Your wallet shows this contract under its original name, CipherBounty.</p>
    <p className="subtle">The customer fixed one encrypted reward per severity when the program opened. Public minimums:
      {" "}{severities.map((severity, i) => severity + " " + project.minimums![i]).join(", ")} cUSDCMock.</p>
    <p className="subtle">Acceptance alone locks nothing. The contract tries to lock your reward when the triager sets the severity,
      up to {days(project.settlement)} after intake closes. If the balance is short, the reward waits for the customer to add funds.</p>
    <p className="subtle">The customer chose the triager and could own that wallet. The contract can’t check this.</p>
    {proven === false && <p role="status">The last proof of funds is out of date, so the balance may not cover a new
      reward right now. You can still submit.</p>}
  </div>;
  return <div className="stack-tight">
    <strong>What you’re signing</strong>
    <p className="subtle">For 30 days, the triager can authorize this wallet for this report.
      Authorization makes your wallet and reward reference public. Your signature grants no token approval.
      Your wallet shows this contract under its original name, CipherBounty.</p>
    <p className="subtle">Acceptance does not guarantee payment. The customer chooses the amount up to {project.cap} cUSDCMock
      and has {days(project.settlement)} after intake closes to reserve it. Reserved funds remain claimable after settlement.</p>
  </div>;
}

const v3Steps = ["Set severity", "Lock reward", "Claim", "Confirm claim"];
const v3Step = {
  "Awaiting authorization": 0, Eligible: 0, Reserving: 1, "Needs revision": 1,
  Reserved: 2, Paying: 3, Paid: 4, Reconcile: 2,
} satisfies Record<Award["state"], number>;
const steps = ["Authorize", "Reserve", "Confirm reserve", "Claim", "Confirm claim"];
const nextStep = {
  "Awaiting authorization": 0, Eligible: 1, Reserving: 2, "Needs revision": 1,
  Reserved: 3, Paying: 4, Paid: 5, Reconcile: 3,
} satisfies Record<Award["state"], number>;
type Role = "sponsor" | "triager" | "researcher";

function v3Guidance(state: Award["state"], role: Role) {
  switch (state) {
    case "Awaiting authorization": case "Eligible": return role === "triager"
      ? "Set the final severity. The contract picks the matching reward and locks it if the balance covers it."
      : "The triager sets the final severity. The contract then locks the matching reward if the balance covers it.";
    case "Reserving": return "Finalize the reservation to confirm whether the balance covered this reward.";
    case "Needs revision": return role === "sponsor"
      ? "The available balance doesn’t cover this reward. Add funds, then lock it. The amount can’t be changed."
      : "The program balance doesn’t cover this reward yet. The customer needs to add funds before it can be locked.";
    case "Reserved": return role === "researcher"
      ? "Your reward is locked. You can claim it even after the program settles."
      : "The reward is locked. The researcher can claim it even after the program settles.";
    case "Paying": return "Finalize the claim to confirm the transfer. Avoid submitting another claim.";
    case "Reconcile": return "Partial payment confirmed. Only the unpaid remainder can be claimed.";
    case "Paid": return "The escrow confirmed the full transfer to the researcher’s wallet.";
  }
}

function guidance(state: Award["state"], role: Role, v2: boolean) {
  switch (state) {
    case "Awaiting authorization": return role === "triager"
      ? "Authorize the recipient wallet. The customer chooses whether to reserve funds."
      : "The triager must authorize the recipient wallet before the customer can reserve funds.";
    case "Eligible": return role === "sponsor"
      ? "Choose an amount to reserve for this wallet. The contract checks your private budget."
      : "The customer decides whether to reserve a reward. Eligibility does not guarantee payment.";
    case "Needs revision": return role === "sponsor"
      ? "No funds were reserved. Check the available balance and revise the amount for this reward."
      : "No funds were reserved. The customer can revise the amount for this reward.";
    case "Reserving": return "The customer can finalize the reservation once Zama returns the proof.";
    case "Reserved": return role === "researcher"
      ? "Your reward is set aside. You can claim it even after the program settles."
      : "Funds are set aside. The researcher can claim them even after the program settles.";
    case "Paying": return "The researcher can finalize the claim once Zama returns the proof. Avoid submitting another claim.";
    case "Reconcile": return v2
      ? "Partial payment confirmed. The researcher can claim only the unpaid remainder."
      : "Partial payment. Contact the customer before taking further action.";
    case "Paid": return "The escrow confirmed the full transfer to the researcher’s wallet.";
  }
}

export function PaymentProgress({ award, program, project, role, expired }: {
  award: Award; program: Program; project: Project; role: Role; expired?: boolean;
}) {
  const v3 = automatic(project);
  const labels = v3 ? v3Steps : steps;
  const step = (v3 ? v3Step : nextStep)[award.state];
  const ended = rewardEnded(award.state, program, project);
  const unfunded = v3 && award.state === "Needs revision";
  const closing = new Date(program.refundAfter * 1000).toLocaleString("en-GB", { timeZoneName: "short" });
  const missingConsent = step === 0 && expired;
  const blocked = award.state === "Reconcile" && !rotates(project);
  const pending = !v3 && program.pending?.award === award.id && (step === 2 || step === 4);
  return <div className="stack-tight">
    <ol className={styles.steps} data-steps={labels.length} aria-label="Payment progress">
      {labels.map((label, index) => <li key={label} data-done={index < step}
        aria-current={index === step && !ended && !blocked ? "step" : undefined}>
        <span aria-hidden="true">{index < step ? "✓" : index + 1}</span>
        {label}{index < step && <span className={styles.srOnly}> complete</span>}
      </li>)}
    </ol>
    <p role={blocked ? "alert" : "status"}>{ended
      ? unfunded ? "The program settled before the customer funded this reward. It can no longer be paid." :
        v3 ? "The review window has ended. No reward was locked for this report." :
        "The reservation window has ended. No funds were reserved for this report."
      : missingConsent ? "The researcher must renew consent in My reports before authorization."
      : v3 ? v3Guidance(award.state, role) : guidance(award.state, role, rotates(project))}</p>
    {!ended && step < (v3 ? 1 : 2) && program.phase === "Intake closed" && <small>
      {v3 ? "The triager must set the severity" : "The customer must reserve funds"} before {closing}.
    </small>}
    {!ended && unfunded && program.phase === "Intake closed" && <small>
      The customer can take the refund {reviewOpen(program) ? "from " + closing : "now"}. After that this reward can’t be paid.
    </small>}
    {pending && <a className={styles.jump + " link"} href="#pending-operation">View pending operation</a>}
  </div>;
}
