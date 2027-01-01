"use client";
import { useState } from "react";
import { encodeFunctionData } from "viem";
import { useQuery } from "@tanstack/react-query";
import { LockKeyhole } from "lucide-react";
import { chain } from "@shared/network";
import { automatic, escrowAt, fundsBusy, severities, token, tokenAbi, type PerSeverity } from "@shared/program";
import { addWrap, checkOpening, depositHint, wrapHint } from "@/lib/opening";
import { withZama, withZamaV3 } from "@/lib/transactions";
import { CopyAddress, Dialog, Retry } from "./common";
import { PrepareTokens } from "./escrow-tools";
import { FundsProof, RewardTable } from "./reward-table";
import { Amount, validAmount } from "./rewards";
import { SeverityAmounts } from "./severity-amounts";
import { Reveal, useActions } from "./transactions";

const noRewards: PerSeverity<string> = ["", "", "", ""];

export function Funding() {
  const { program, run, busy, session } = useActions();
  const { project } = session;
  const { owner, title, address } = project;
  const escrow = escrowAt(address);
  const [value,setValue] = useState("");
  const [wrapped,setWrapped] = useState("");
  const [max,setMax] = useState<string | null>(null);
  const [review,setReview] = useState(false);
  const [table,setTable] = useState(noRewards);
  const operator = useQuery({
    queryKey: ["operator", address, session.account], refetchInterval: 15_000,
    queryFn: () => chain.readContract({ address: token, abi: tokenAbi, functionName: "isOperator",
      args: [owner, escrow.address] }),
  });
  function grant(active: boolean) {
    return run(active ? "Authorizing operator…" : "Revoking operator…", async () => ({
      to: token, data: encodeFunctionData({ abi: tokenAbi, functionName: "setOperator",
        args: [escrow.address, active ? Number((await chain.getBlock()).timestamp) + 1800 : 0] }),
    }), active ? undefined : "wallet");
  }
  const v3 = automatic(project);
  // A V3 program opens with its rewards and first deposit in one transaction.
  const opening = v3 && program.phase === "Draft";
  const permitted = program.phase === "Draft" || program.phase === "Open" || (v3 && program.phase === "Intake closed");
  const request = program.pending?.operation;
  const finalizing = request === "Deposit" || request === "Opening";
  const blocked = busy || fundsBusy(program, project) || !operator.data;
  const terms = opening ? checkOpening(project, table, value) : undefined;
  const ready = terms ? terms.ready : validAmount(value);
  const exposed = depositHint(value, wrapped, max);
  async function deposit() {
    setReview(false);
    const ok = await (opening ?
      run("Encrypting rewards and deposit…", () => withZamaV3(session, sdk => sdk.prepareOpening(table, value))) :
      run("Encrypting deposit…", () => withZama(session, sdk => sdk.prepareFunding(value))));
    if (!ok) return;
    setValue("");
    setWrapped("");
    requestAnimationFrame(() => document.getElementById("pending-operation")?.focus());
  }
  return <>
    <div className="balances">
      <Reveal label="Available balance" kind="available" />
      <Reveal label="Wallet balance" kind="balance" onValue={setMax}/>
    </div>
    {v3 && !opening && <><RewardTable/><FundsProof/></>}
    {operator.error ? <Retry retry={operator.refetch}/> : operator.isPending ? <p>Checking operator permission…</p> :
      <section className="panel stack">
        {permitted && !finalizing ? <>
          <h2>{opening ? "Open the program" : "Add funds"}</h2>
          <p>You’ll need tBNB for gas. Each step requires a separate wallet confirmation.</p>
          <PrepareTokens onWrapped={amount => setWrapped(total => addWrap(total, amount))}/>
          {wrapped && <p className="hint" role="status">{wrapHint(wrapped, opening, project.minimums)}</p>}
        </> : finalizing ? <>
          <h2>{request === "Opening" ? "Finish opening" : "Finish your deposit"}</h2>
          <p>The escrow received your request. Finalize the result once the proof is ready. You can revoke access now.</p>
          <a className="btn" href="#pending-operation">View pending {request?.toLowerCase()}</a>
        </> : <h2>Deposits closed</h2>}
        <div className="step">
          {permitted && !finalizing && <span className="step-no">2</span>}
          <div className="grow"><h3>Operator permission</h3>
            <p>{operator.data ? "Access is active. Revoke it after the deposit." : permitted && !finalizing ?
              "Allow this escrow to transfer cUSDCMock from your wallet for 30 minutes." :
              "This escrow no longer has permission to transfer tokens from your wallet."}</p>
          </div>
          {operator.data ? <button type="button" className="btn secondary" disabled={busy} onClick={() => grant(false)}>Revoke</button> :
            permitted && !finalizing && <button type="button" className="btn secondary" disabled={busy || fundsBusy(program, project)} onClick={() => grant(true)}>Authorize</button>}
        </div>
        {permitted && !finalizing && <>
          <div className="step"><span className="step-no">3</span><div className="grow">
            <h3>{opening ? "Set rewards and deposit" : "Deposit cUSDCMock"}</h3>
            <p>{opening ? "Your browser encrypts all five amounts with Zama. You can’t change the rewards after opening." :
              "Check the amount before your browser encrypts it with Zama."}</p></div>
          </div>
          {opening && <SeverityAmounts legend="Reward per severity" values={table} minimums={project.minimums}
            errors={terms?.rewards} onChange={(index, amount) =>
              setTable(table.map((old, i) => i === index ? amount : old) as PerSeverity<string>)}/>}
          <Amount label={opening ? "First deposit" : "Amount"} value={value} onChange={setValue} max={max}
            name="deposit" error={terms?.deposit}/>
          {opening && <small>Researchers learn that every reward meets its public minimum and that this deposit covers
            one Critical reward. The amounts stay encrypted.</small>}
          {!opening && value && !validAmount(value) && <p role="alert">Enter a positive amount with up to six decimal places.</p>}
          <button className="btn" disabled={blocked || !ready}
            onClick={() => setReview(true)}>{opening ? "Review opening" : "Review deposit"}</button>
          <div className="step"><span className="step-no">4</span><div className="grow">
            <h3>{opening ? "Finalize the opening" : "Finalize the deposit"}</h3>
            <p>After the {opening ? "opening" : "deposit"} request, confirm the proof in your wallet. You can return to this workspace to finish.</p>
          </div></div>
        </>}
      </section>}
    {permitted && <p className="hint"><LockKeyhole size={16}/>Use wrapped test tokens only. Direct transfers to the escrow do not fund the program.</p>}
    {permitted && review && <Dialog title={opening ? "Open this program?" : "Review deposit"} close={() => setReview(false)}>
      {opening && <dl className="facts settings">
        {severities.map((severity, i) => <div key={severity}><dt>{severity}</dt><dd>{table[i]} cUSDCMock</dd></div>)}
        <div><dt>First deposit</dt><dd>{value} cUSDCMock</dd></div>
      </dl>}
      <p>{opening ? "Open " + title + " with these rewards. They stay fixed for the life of the program, and the triager’s severity decides which one is locked." :
        "Deposit " + value + " cUSDCMock into " + title + "."} Check the escrow address before signing.</p>
      <CopyAddress value={escrow.address} full/>
      {exposed && <p className="notice" role="alert">{exposed}</p>}
      <button className="btn" disabled={blocked || !ready} onClick={deposit}>{opening ? "Open program" : "Deposit funds"}</button>
    </Dialog>}
  </>;
}
