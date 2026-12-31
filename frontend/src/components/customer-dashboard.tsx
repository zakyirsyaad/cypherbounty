"use client";
import { useState, useEffect } from "react";
import { encodeFunctionData } from "viem";
import { automatic, awardLabel, days, escrowAt, fundsBusy, programBusy, reviewOpen, rotates, sandbox, short, token } from "@shared/program";
import { useProject } from "@/lib/use-program";
import { useReports } from "@/lib/use-reports";
import { useAwardSummary } from "@/lib/award-summary";
import { RoleLayout } from "./role-layout";
import { TriagerApproval } from "./triager-approval";
import { intake } from "./intake";
import { CopyAddress, Dialog, Retry } from "./common";
import { CopyPublic } from "./copy-public";
import { useActions } from "./transactions";
import { Funding } from "./funding";
import { ReservationDrafts, RewardList } from "./rewards";
import { SponsorReviews } from "./reports";
import { Rotation } from "./escrow-tools";
import { Steps, type Step } from "./steps";

const tabs = ["Overview", "Funding", "Reviews", "Rewards", "Triager", "Settings"] as const;
type Tab = typeof tabs[number];

function Allocations({ openRewards }: { openRewards: (id?: string) => void }) {
  const { session, program } = useActions();
  const reports = useReports(session, "funding");
  const summary = useAwardSummary(session.project.address, session.account, reports.error ? undefined : reports.data);
  if (reports.error || summary.error) return <Retry text="Could not verify reward allocations."
    retry={reports.error ? reports.refetch : summary.refetch}/>;
  if (!reports.data || !summary.data) return <p role="status">Checking reward allocations…</p>;
  const v3 = automatic(session.project);
  const states = Object.entries(summary.data);
  const outstanding = states.filter(([, state]) => ["Eligible", "Needs revision", "Reserving"].includes(state));
  const waiting = states.filter(([, state]) => state === "Awaiting authorization").length;
  return <section className="stack-tight">
    <div className="between">
      <h2>Outstanding allocations</h2>
      <button type="button" className="link" onClick={() => openRewards()}>View all rewards</button>
    </div>
    {outstanding.length ? <ul className="items" aria-label="Outstanding allocations">
      {outstanding.map(([id, state]) => <li key={id}>
        <button type="button" className="item" onClick={() => openRewards(id)}>
          <span className="grow"><strong>Report {id.slice(0,8)}</strong><small>{awardLabel(state, session.project)}</small></span>
          <span className="cue">{v3 || program.pending || state === "Reserving" ? "View reward" : state === "Needs revision" ? "Revise amount" : "Set amount"}</span>
        </button>
      </li>)}
    </ul> : <p>{v3 ?
      "No rewards are waiting. The contract locks one each time the triager sets a severity." :
      "No outstanding allocations. Check back when the triager authorizes a reward."}</p>}
    {waiting > 0 && reviewOpen(program) && <small>{waiting} {waiting === 1 ? "report needs" : "reports need"} {v3 ?
      "a severity from the triager." : "triager authorization."}</small>}
  </section>;
}

type Select = (tab: Tab, id?: string) => void;

/** The way from a deployed escrow to the first report. The key and the deposit can happen in either order. */
function Setup({ select }: { select: Select }) {
  const { program, session: { project } } = useActions();
  const v3 = automatic(project), draft = program.phase === "Draft";
  const registered = !!program.keyRegistered, approved = !!program.keyApproved;
  const steps: Step[] = [
    { title: "Program deployed", state: "done" },
    { title: "The triager creates a report key", state: registered ? "done" : "waiting",
      ...(!registered && { text: "Ask the triager to register a report key. The workspace link opens the right page for them.",
        action: <CopyPublic project={project}/> }) },
    ...(project.address === sandbox.address ? [] : [{
      title: "You approve that key", state: approved ? "done" : registered ? "now" : "waiting",
      ...(registered && !approved && { text: "Check the triager’s fingerprint with them first.",
        action: <button type="button" className="btn secondary" onClick={() => select("Triager")}>Check key</button> }),
    } satisfies Step]),
    { title: v3 ? "You set the rewards and make the first deposit" : "You make the first deposit", state: draft ? "now" : "done",
      ...(draft && { text: v3 ? "Set one reward per severity. They stay encrypted and can’t change after opening." :
        "Finalize it to open the escrow.",
        action: program.pending ? <a className="link" href="#pending-operation">View pending {program.pending.operation.toLowerCase()}</a> :
          <button type="button" className="btn" onClick={() => select("Funding")}>{v3 ? "Set rewards and fund" : "Fund program"}</button> }) },
  ];
  const done = steps.filter(step => step.state === "done").length;
  return <section className="stack">
    <div className="stack-tight">
      <div className="between"><h2>Program setup</h2><span className="status">{done} of {steps.length} done</span></div>
      <p>Researchers can submit reports once every step is done.</p>
    </div>
    <Steps label="Program setup" steps={steps}/>
  </section>;
}

function Overview({ select }: { select: Select }) {
  const { program, session: { project } } = useActions();
  const status = intake(program, project);
  const setup = !!status && (program.phase === "Draft" || program.phase === "Open");
  const closed = program.phase === "Intake closed";
  const reserving = reviewOpen(program);
  const v3 = automatic(project);
  return <>
    {setup ? <Setup select={select}/> : <section className="stack-tight">
      <div className="between">
        <h2>Program overview</h2>
        <span className={status ? "status" : "status positive"}>{status?.label ?? "Accepting reports"}</span>
      </div>
      <p>Maximum reward {program.cap} cUSDCMock · Settlement window {days(program.settlement)}</p>
      {program.pending ? <div className="row">
        <a className="link" href="#pending-operation">View pending {program.pending.operation.toLowerCase()}</a>
      </div> : closed && reserving ? <Countdown key={program.timestamp} v3={v3} seconds={program.refundAfter - program.timestamp}/> :
        closed ? <div className="between">
          <p>{v3 ? "The review window has ended. Fund any reward that is still waiting before you take the refund." :
            "The reservation window has ended. You can return unreserved funds to your wallet."}</p>
          <div className="row">
            {v3 && <button type="button" className="btn secondary" onClick={() => select("Funding")}>Add funds</button>}
            <button type="button" className="btn" onClick={() => select("Settings")}>View refund</button>
          </div>
        </div> : program.phase === "Settled" ? <div className="between">
          <p>Researchers can still claim reserved rewards.</p>
          <button type="button" className="link" onClick={() => select("Rewards")}>Review payments</button>
        </div> : null}
    </section>}
    {(reserving || (v3 && closed)) && <Allocations openRewards={id => select("Rewards", id)}/>}
    <section className="between divided">
      <div className="stack-tight">
        <h3>Triager</h3>
        <code>{short(project.triager)}</code>
        {project.nominee && <p>Awaiting acceptance from <code>{short(project.nominee)}</code></p>}
      </div>
      <button type="button" className="btn secondary" onClick={() => select("Triager")}>Manage triager</button>
    </section>
  </>;
}

function Assignment() {
  const project = useProject();
  return rotates(project) ? <Rotation/> : <p>This original escrow has a fixed triager. New programs support two-step changes.</p>;
}

function Triager() {
  const { session } = useActions();
  const { project } = session;
  return <>
    <div className="stack-tight">
      <h2>Assigned triager</h2>
      <CopyAddress value={project.triager} full/>
    </div>
    {project.address === sandbox.address ? <div className="stack-tight">
      <p>Share the workspace link so the triager can register a report key and review submissions.</p>
      <div className="row"><CopyPublic project={project}/></div>
    </div> : <TriagerApproval session={session}/>}
    <Assignment/>
  </>;
}

function Countdown({ seconds, v3 }: { seconds: number; v3: boolean }) {
  const [remaining,setRemaining] = useState(seconds);
  useEffect(()=>{
    const end = Date.now() + seconds * 1000;
    const timer = setInterval(()=>{
      const left = Math.max(0,Math.ceil((end-Date.now())/1000));
      setRemaining(left);
      if (!left) clearInterval(timer);
    },1000);
    return ()=>clearInterval(timer);
  },[seconds]);
  const digits = (n:number) => String(Math.floor(n)).padStart(2,"0");
  return <small>{remaining > 0 ?
    (v3 ? "Time left to set severities · " : "Time left to reserve · ") + digits(remaining/3600) + ":" + digits(remaining/60%60) + ":" + digits(remaining%60) :
    "Waiting for the chain to confirm the deadline."}</small>;
}

function Settings({openRewards}: {openRewards:()=>void}) {
  const project = useProject();
  const { owner, triager, address, title } = project;
  const v3 = automatic(project);
  const escrow = escrowAt(address);
  const { program, busy, run, session } = useActions();
  const [confirmation,setConfirmation] = useState<"closeIntake" | "refundAvailable" | null>(null);
  const close = confirmation === "closeIntake";
  const ready = program.phase === "Intake closed" && program.timestamp >= program.refundAfter;
  const reports = useReports(session,"funding",!!confirmation);
  const summary = useAwardSummary(address,session.account,confirmation && !reports.error ? reports.data : undefined);
  const unknown = !!reports.error || !!summary.error;
  const checking = !unknown && (reports.isFetching || summary.isPending || summary.isFetching);
  const blocked = busy || (close ? programBusy(program,project) : fundsBusy(program,project));
  const pending = Object.values(summary.data ?? {}).filter(state =>
    ["Awaiting authorization","Eligible","Needs revision","Reserving"].includes(state)).length;
  return <>
    <h2>Program settings</h2>
    <dl className="facts settings">
      <div><dt>Escrow</dt><dd><CopyAddress value={escrow.address}/></dd></div>
      <div><dt>Customer</dt><dd><CopyAddress value={owner}/></dd></div>
      <div><dt>Triager</dt><dd><CopyAddress value={triager}/></dd></div>
      <div><dt>Token</dt><dd><CopyAddress value={token}/></dd></div>
      <div><dt>Phase</dt><dd>{program.phase}</dd></div>
      <div><dt>Maximum reward</dt><dd>{program.cap} cUSDCMock</dd></div>
      <div><dt>Settlement window</dt><dd>{days(program.settlement)}</dd></div>
    </dl>
    {program.phase === "Open" ? <section className="panel stack"><h3>Close intake</h3>
      <p>{v3 ? "New reports stop immediately. You can still add funds for accepted rewards." :
        "New reports and deposits stop immediately."} Existing reviews can continue for {days(program.settlement)}. This change is permanent.</p>
      <button className="btn secondary" disabled={busy || programBusy(program,project)} onClick={() => setConfirmation("closeIntake")}>Review closure</button>
    </section> : program.phase === "Intake closed" ? <section className="panel stack"><h3>Return available funds</h3>
      <p>{v3 ? "Severity deadline" : "Reservation deadline"} · {new Date(program.refundAfter * 1000).toLocaleString("en-GB",{timeZoneName:"short"})}.
        Reserved rewards remain claimable after the refund.{v3 && " A reward that still needs funds can’t be paid after it."}</p>
      {ready ? <small>The refund is available now.</small> :
        <Countdown key={program.timestamp} v3={v3} seconds={program.refundAfter-program.timestamp}/>}
      <button className="btn secondary" disabled={!ready || busy || fundsBusy(program,project)} onClick={() => setConfirmation("refundAvailable")}>Review refund</button>
    </section> : <p>{program.phase === "Draft" ? v3 ? "Set the rewards and first deposit in Funding to open the program." :
      "Finalize a positive deposit to open the program." :
      "Reserved rewards remain claimable after the program settles."}</p>}
    <Assignment/>
    {confirmation && <Dialog title={close ? "Close intake permanently?" : "Refund available funds?"}
      close={() => setConfirmation(null)}>
      <strong>{title}</strong>
      <p>{close ? v3 ? "This program cannot reopen. New reports stop immediately. The triager has " +
        days(program.settlement) + " to set severities for existing reports. You can add funds until you take the refund." :
        "This program cannot reopen. New reports and deposits stop immediately. You have " +
        days(program.settlement) + " to reserve rewards for existing reports." :
        "The remaining unreserved amount will return to the customer wallet."}</p>
      {unknown ? <p role="alert">Unreserved report count unknown. Check Rewards before continuing.</p> :
        checking ? <p role="status">Checking accepted reports and reservations…</p> :
          <p role="status">{pending} accepted {pending === 1 ? "report" : "reports"} without a confirmed reservation.
            {!close && (v3 ? pending > 0 && " A reward that isn’t locked can’t be paid after the refund." : " New reservations are closed.")}</p>}
      <p>Reserved rewards remain claimable after settlement.</p>
      <button className="link" onClick={openRewards}>Review rewards</button>
      <div className="row"><button className="btn secondary" onClick={() => setConfirmation(null)}>Cancel</button>
        <button className="btn danger" disabled={blocked || checking ||
          (close ? program.phase !== "Open" : !ready)} onClick={() => {
          setConfirmation(null);
          void run("Checking program state…", async () => ({ to: escrow.address,
            data: encodeFunctionData({ abi: escrow.abi, functionName: confirmation }) }), close ? "independent" : undefined);
        }}>{close ? "Close intake" : "Refund available"}</button></div>
    </Dialog>}
  </>;
}

export function CustomerDashboard({ legacy }: { legacy: boolean }) {
  const { session } = useActions();
  const storageKey = (legacy ? "cb-sponsor-tab:" : "cb-sponsor-home:") + session.project.address + ":" + session.account;
  const [tab, setTab] = useState<Tab>(() => {
    try {
      const current = sessionStorage.getItem(storageKey);
      const stored = tabs.find(name => name === current);
      if (stored) return stored;
    } catch { /* Workspace navigation also works without storage. */ }
    return legacy ? "Funding" : "Overview";
  });
  const [rewardId, setRewardId] = useState<string>();
  const [amounts,setAmounts] = useState<Record<string,string>>({});
  function update(id:string,amount:string) {
    setAmounts(previous=>({...previous,[id]:amount}));
  }
  function select(name: Tab, id?: string) {
    if (name === "Rewards") setRewardId(id);
    setTab(name);
    try { sessionStorage.setItem(storageKey, name); } catch {}
  }
  return <RoleLayout label="Customer tools" items={tabs.map(name => ({
    label: name, active: name === tab, onClick: () => select(name, rewardId),
  }))}>
    {session.project.address !== sandbox.address && ["Funding","Settings"].includes(tab) &&
      <TriagerApproval session={session} openReviews={tab === "Funding" ? () => select("Reviews") : undefined}/>}
    {tab === "Overview" ? <Overview select={select}/> : tab === "Triager" ? <Triager/> :
      tab === "Funding" ? <Funding/> : tab === "Reviews" ?
      <SponsorReviews session={session} onLock={()=>{ setAmounts({}); setRewardId(undefined); }}
        onReviewReward={(id,amount)=>{
          if (amount && amounts[id] && amounts[id] !== amount && !window.confirm("Replace your amount with the suggested reward?")) return;
          if (amount) update(id,amount);
          select("Rewards", id);
        }}/> :
      tab === "Rewards" ? <ReservationDrafts.Provider value={{amounts,update}}>
        <RewardList session={session} sponsor selectedId={rewardId} onShowAll={()=>setRewardId(undefined)}/>
      </ReservationDrafts.Provider> : <Settings openRewards={() => select("Rewards")}/>}
  </RoleLayout>;
}
