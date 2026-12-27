"use client";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { encodeFunctionData, zeroHash, type Hex } from "viem";
import timings from "@chain/relay-timings.json";
import { automatic, escrowV3At, programBusy, short, type Award, type Program } from "@shared/program";
import { withZama, type Call } from "@/lib/transactions";
import { useReports } from "@/lib/use-reports";
import { useActions } from "@/lib/wallet-actions";
import type { Session } from "./wallet";

type Pending = Pick<NonNullable<Program["pending"]>, "id" | "operation">;

function OperationTime({ session, pending, award }: { session: Session; pending: Pending; award?: string }) {
  const { project } = session;
  const key = "cb-observed:" + project.address + ":" + session.account + (award ? ":" + award : "");
  const [start] = useState(() => {
    const now = Date.now();
    try {
      const [id, raw] = (sessionStorage.getItem(key) ?? "").split(":");
      if (id === pending.id && /^\d{13}$/.test(raw) && Number(raw) <= now) return Number(raw);
    } catch { /* Elapsed time is optional. */ }
    return now;
  });
  const [elapsed, setElapsed] = useState(() => Math.floor((Date.now() - start) / 1000));
  useEffect(() => {
    try { sessionStorage.setItem(key, pending.id + ":" + start); } catch {}
    const timer = window.setInterval(() => setElapsed(Math.max(0, Math.floor((Date.now() - start) / 1000))), 1000);
    return () => window.clearInterval(timer);
  }, [key, pending.id, start]);
  // The recorded timings come from a V2 program.
  const reference = automatic(project) ? null : pending.operation === "Reservation" ? timings.reserveSeconds :
    pending.operation === "Claim" ? timings.claimSeconds : null;
  return <p className="subtle">
    Tracked for <code>{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}</code> in this tab.
    {reference && <> One Relay V2 {pending.operation.toLowerCase()} took {reference}s between transactions. Timing varies.</>}
  </p>;
}

// Prepare only the public outcome. Private balances and signing stay behind explicit wallet actions.
function useProof(pending: Pending) {
  const { session } = useActions();
  return usePublicProof(["finalize", session.project.address, session.account, pending.id, pending.operation],
    () => withZama(session, sdk => sdk.prepareFinalization(BigInt(pending.id))));
}

export function usePublicProof<T extends Call>(queryKey: readonly string[], prepare: () => Promise<T>) {
  const { busy } = useActions();
  const proof = useQuery({
    queryKey, queryFn: prepare,
    enabled: !busy, retry: false, gcTime: 0, staleTime: Infinity,
    refetchInterval: query => query.state.data ? false : 15_000,
  });
  const ready = proof.data && !proof.error ? proof.data : undefined;
  const unavailable = !busy && !proof.isFetching && !ready;
  const status = busy ? "Waiting for the current wallet action." :
    ready ? "Zama proof ready." :
    unavailable ? "Proof unavailable. We’ll check again in 15 seconds while this tab is active." :
    "Checking the public result with Zama…";
  return { ready, status, unavailable, check: () => { void proof.refetch(); } };
}

function Finalize({ pending, proof, primary }: {
  pending: Pending; proof: ReturnType<typeof useProof>; primary: boolean;
}) {
  const { run, busy } = useActions();
  const { ready } = proof;
  return <div className="stack-tight">
    <button type="button" className={primary ? "btn" : "btn secondary"} disabled={busy || !ready} onClick={() =>
      ready && run("Checking the pending operation…", async () => ready, BigInt(pending.id))}>
      Finalize {pending.operation.toLowerCase()}
    </button>
    {proof.unavailable && <button type="button" className="link" onClick={proof.check}>Check proof again</button>}
  </div>;
}

export function PendingOperation({ pending, waiting }: { pending: NonNullable<Program["pending"]>; waiting: boolean }) {
  const { session } = useActions();
  const claim = pending.operation === "Claim";
  const researcher = session.login === "researcher";
  const rewards = useReports(session, "rewards", claim && researcher);
  const mine = claim ? researcher && !!rewards.data?.some(report => report.awardId === pending.award)
    : session.login === "customer" && session.account === session.project.owner;
  const proof = useProof(pending);
  return <section id="pending-operation" tabIndex={-1} className="panel pending between">
    <div className="grow">
      <h2>{pending.operation} pending</h2>
      <p>Operation #{pending.id}{pending.award !== zeroHash && <> · Reward <code>{short(pending.award)}</code></>}</p>
      <p role="status">{waiting ? "Check the existing receipt before continuing." : proof.status}</p>
      <OperationTime session={session} pending={pending}/>
      <p>{claim && !mine ? "Anyone can finalize this claim once the proof is ready." :
        mine ? (claim ? "Step 2 of 2. Finalize this claim to confirm the transfer." :
        "Finalize in your wallet to record the result.") :
        "You can wait for the other wallet to finish. Finalizing for them is optional."}
        {" "}The wallet that finalizes pays testnet gas.</p>
    </div>
    <Finalize pending={pending} proof={proof} primary={mine}/>
  </section>;
}

/** V3 only. Each reward waits for its own proof, so several can be finalized in any order. */
export function AwardOperation({ award, primary }: { award: Award; primary: boolean }) {
  return award.operation ? <ReadyAward key={award.operation.id} award={award} pending={award.operation} primary={primary}/> : null;
}

function ReadyAward({ award, pending, primary }: { award: Award; pending: Pending; primary: boolean }) {
  const { session } = useActions();
  const proof = useProof(pending);
  return <div className="stack-tight">
    <p role="status">{proof.status}</p>
    <OperationTime session={session} pending={pending} award={award.id}/>
    <small>Any wallet can finalize. The wallet that does pays testnet gas.</small>
    <Finalize pending={pending} proof={proof} primary={primary}/>
  </div>;
}

/** V3 only. The amount is fixed, so a retry needs funds, not a new amount. */
export function RetryLock({ id }: { id: Hex }) {
  const { session, program, run, busy } = useActions();
  const { project } = session;
  return <div className="stack-tight">
    <button type="button" className="btn secondary" disabled={busy || programBusy(program, project)}
      onClick={() => run("Checking the reward…", async () => ({ to: project.address,
        data: encodeFunctionData({ abi: escrowV3At(project.address).abi, functionName: "reserve", args: [id] }) }), "independent")}>
      Try to lock reward</button>
    <small>This works once the available balance covers the reward.</small>
  </div>;
}
