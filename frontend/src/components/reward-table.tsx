"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { encodeFunctionData } from "viem";
import { Check, Eye, EyeOff, LockKeyhole } from "lucide-react";
import { chain } from "@shared/network";
import { display, escrowV3At, fundsBusy, reviewOpen, severities } from "@shared/program";
import { proofHint } from "@/lib/opening";
import { revealError } from "@/lib/reveal-error";
import { withZamaV3 } from "@/lib/transactions";
import { useActions } from "@/lib/wallet-actions";
import { Dialog, Retry } from "./common";

/** The rewards never change after opening, so one read is enough. Only the customer can decrypt them all. */
export function RewardTable() {
  const { session } = useActions();
  const escrow = escrowV3At(session.project.address);
  const [amounts, setAmounts] = useState<string[]>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const handles = useQuery({
    queryKey: ["rewards", escrow.address], staleTime: Infinity,
    queryFn: () => chain.readContract({ ...escrow, functionName: "rewards" }),
  });
  async function reveal() {
    if (amounts) { setAmounts(undefined); return; }
    if (!handles.data) return;
    const table = handles.data;
    setLoading(true); setError("");
    try { setAmounts((await withZamaV3(session, sdk => sdk.decryptAmounts(table))).map(display)); }
    catch (err) { setError(revealError(err)); }
    finally { setLoading(false); }
  }
  if (handles.error) return <Retry retry={handles.refetch} text="Could not read the encrypted rewards."/>;
  return <section className="balance stack-tight">
    <div className="between">
      <h2>Reward per severity</h2>
      <button className="btn secondary" type="button" disabled={loading || !handles.data} onClick={reveal}
        aria-label={(amounts ? "Hide" : "Reveal") + " rewards"}>
        {amounts ? <EyeOff size={16}/> : <Eye size={16}/>}{loading ? "Decrypting…" : amounts ? "Hide" : "Reveal"}
      </button>
    </div>
    <dl className="facts settings">
      {severities.map((severity, i) => <div key={severity}><dt>{severity}</dt>
        <dd>{amounts ? amounts[i] + " cUSDCMock" : <span className="masked"><LockKeyhole size={14}/>••••••</span>}</dd></div>)}
    </dl>
    <small>Fixed when the program opened. Only this wallet can reveal the full table.</small>
    {error && <p role="alert">{error}</p>}
  </section>;
}

export function FundsProof() {
  const { session, program, run, busy } = useActions();
  const { project } = session;
  const [review, setReview] = useState(false);
  if (!reviewOpen(program)) return null;
  const proving = program.pending?.operation === "Funds proof";
  function prove() {
    setReview(false);
    void run("Checking the available balance…", async () => ({ to: project.address,
      data: encodeFunctionData({ abi: escrowV3At(project.address).abi, functionName: "proveFunds" }) }));
  }
  return <section className="stack-tight">
    <h2>Proof of funds</h2>
    {program.fundsProven ? <p className="hint"><Check size={16}/>
      The contract confirmed that your available balance covers one Critical reward.</p> : <>
      <p>The last proof is out of date because a reward was locked or is still waiting for funds.
        Lock every accepted reward, then prove your funds again. Everyone sees the result, but not your balance.</p>
      {!proving && <div className="row"><button type="button" className="btn secondary" disabled={busy || fundsBusy(program, project)}
        onClick={() => setReview(true)}>Prove funds</button></div>}
      {review && <Dialog title="Publish the result?" close={() => setReview(false)}>
        <p>A proof that fails shows that your balance is below one Critical reward. {project.minimums && proofHint(project.minimums)}</p>
        <div className="row">
          <button type="button" className="btn secondary" data-initial-focus onClick={() => setReview(false)}>Cancel</button>
          <button type="button" className="btn" disabled={busy || fundsBusy(program, project)} onClick={prove}>Publish result</button>
        </div>
      </Dialog>}
    </>}
  </section>;
}
