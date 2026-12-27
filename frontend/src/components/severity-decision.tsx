"use client";
import { useState } from "react";
import { automatic, programBusy, reviewOpen, severities, type Award, type Report } from "@shared/program";
import { withZamaV3 } from "@/lib/transactions";
import { useActions } from "@/lib/wallet-actions";
import { Dialog } from "./common";
import { AwardOperation, RetryLock } from "./operations";

type Severity = typeof severities[number];

/** V3 only. The triager sends an encrypted severity, and the contract locks the matching reward at once. */
export function SeverityDecision({ report, award, reported }: { report: Report; award: Award; reported: string }) {
  const { session, program, run, busy } = useActions();
  const [severity, setSeverity] = useState<Severity | "">("");
  const [review, setReview] = useState(false);
  const { project } = session;
  const { consent, author, awardId } = report;
  if (!automatic(project)) return null;
  if (award.state === "Reserving") return <AwardOperation award={award} primary/>;
  if (award.state === "Needs revision") return program.phase === "Settled" ? null : <RetryLock id={awardId}/>;
  if (award.state !== "Awaiting authorization" || !consent || consent.deadline <= program.timestamp || !reviewOpen(program)) return null;
  const blocked = busy || programBusy(program, project) || !severity;
  const deadline = new Date(consent.deadline * 1000).toLocaleString("en-GB", { timeZoneName: "short" });
  return <form className="stack" onSubmit={event => { event.preventDefault(); if (!blocked) setReview(true); }}>
    <label>Final severity<select required value={severity} disabled={busy}
      onChange={event => setSeverity(event.target.value as Severity)}>
      <option value="" disabled>Select severity</option>
      {severities.map(name => <option key={name}>{name}</option>)}
    </select><small>The researcher reported {reported}. Your browser encrypts your choice.</small></label>
    <button className="btn" disabled={blocked}>Review severity</button>
    {review && severity && <Dialog title={"Set severity to " + severity + "?"} close={() => setReview(false)}>
      <p>The contract locks the {severity} reward for this wallet if the balance covers it. Otherwise the reward
        waits for the customer to add funds. You won’t see the amount, and nobody can change the severity afterwards.</p>
      <code>{author}</code>
      <p>The wallet and reward reference become public. The researcher’s consent expires {deadline}.</p>
      <div className="row">
        <button type="button" className="btn secondary" data-initial-focus onClick={() => setReview(false)}>Cancel</button>
        <button type="button" className="btn" disabled={blocked} onClick={() => {
          setReview(false);
          void run("Encrypting the severity with Zama…", () => withZamaV3(session, sdk => sdk.prepareAward({
            awardId, recipient: author, nonce: BigInt(consent.nonce), deadline: BigInt(consent.deadline), signature: consent.signature,
          }, severities.indexOf(severity))), "independent");
        }}>Set severity and lock reward</button>
      </div>
    </Dialog>}
  </form>;
}
