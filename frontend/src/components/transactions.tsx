"use client";
import { useState, useRef, useEffect, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Eye, EyeOff, ExternalLink } from "lucide-react";
import { isAddressEqual, keccak256, parseEventLogs, zeroHash, type Address, type Hex, type Transaction } from "viem";
import { chain } from "@shared/network";
import { finishedByOther, recordUnwraps } from "@/lib/unwrapping";
import { underlying } from "@/lib/wrapping";
import { automatic, display, escrowAt, escrowV3At, explorer, fundsBusy, operations, programApi, programBusy, rotates, short, statuses,
  token, tokenAbi, type Award, type Program, type Project } from "@shared/program";
import { api, errorLabel, Notice } from "@/lib/api";
import { revealError } from "@/lib/reveal-error";
import { readTransaction, send, waitForReceipt, withZama, settlement, type Call } from "@/lib/transactions";
import { Actions, useActions, type ActionScope } from "@/lib/wallet-actions";
import { parsePending, receiptOutcome, serializePending, withOriginal, type PendingTransaction } from "@/lib/receipt-recovery";
import { useProgram, useProject } from "@/lib/use-program";
import { requireSessionRole, type Session } from "./wallet";
import { HushBar } from "./brand";
import { Retry } from "./common";
import { GasBalance } from "./gas-balance";
import { PendingOperation } from "./operations";

export { useActions };

// In V3 an award's operation is not the program's pending one, so ask the contract about this ID.
async function stillPending(project: Project, program: Program, id: bigint) {
  if (!automatic(project)) return program.pending?.id === String(id);
  const [operation] = await chain.readContract({ ...escrowV3At(project.address), functionName: "operations", args: [id] });
  return operation !== 0;
}

function savedReceipt(storageKey: string) {
  try { return parsePending(localStorage.getItem(storageKey)); }
  catch { /* Storage is optional. Contract state is authoritative. */ }
}

function Recovery({ pending, busy, retry, checked }: {
  pending: PendingTransaction; busy: boolean; retry: (hash: string) => void; checked?: number;
}) {
  const [open, setOpen] = useState(false);
  const [replacement, setReplacement] = useState("");
  return <div className="stack-tight">
    <div className="between">
      <small>{pending.sentAt && <>Sent {new Date(pending.sentAt).toLocaleString()}. </>}
        {checked && <>Last checked {new Date(checked).toLocaleTimeString()}. </>}
        Other wallet actions are paused to prevent duplicate transactions.</small>
      <button className="link" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Hide replacement" : "Sped up or cancelled?"}
      </button>
    </div>
    {open && <form className="stack-tight" onSubmit={event => { event.preventDefault(); retry(replacement); }}>
      <label>Replacement transaction hash
        <input value={replacement} onChange={event => setReplacement(event.target.value)}
          autoComplete="off" spellCheck={false} placeholder="0x…" required disabled={busy}/>
      </label>
      <small>In your wallet activity, find the confirmed transaction with {pending.nonce === undefined ?
        "the same nonce as the original" : <>nonce <code>{pending.nonce}</code></>}. Checking won’t send anything.</small>
      <button className="btn secondary" type="submit" disabled={busy}>Check replacement</button>
    </form>}
  </div>;
}

function savedLinks(key: string): Hex[] {
  try {
    return (localStorage.getItem(key) ?? "").split(":").filter((tx): tx is Hex => /^0x[a-f0-9]{64}$/.test(tx));
  } catch { return []; }
}

export function Transactions({ session, children }: { session: Session; children: ReactNode }) {
  return <WalletTransactions key={session.project.address + ":" + session.account} session={session}>
    {children}
  </WalletTransactions>;
}

function WalletTransactions({ session, children }: { session: Session; children: ReactNode }) {
  const program = useProgram();
  const cache = useQueryClient();
  const running = useRef(false);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [error,setError] = useState(false);
  const { project } = session;
  const storageKey = "cb-tx:" + project.address + ":" + session.account;
  const [waiting,setWaiting] = useState(() => savedReceipt(storageKey));
  const [lastCheck,setLastCheck] = useState<number>();
  const [hash,setHash] = useState<Hex | undefined>(waiting?.tx);
  const historyKey = storageKey + ":history";
  const [links,setLinks] = useState(() => savedLinks(historyKey));
  const [failedLink,setFailedLink] = useState<Hex>();
  const unsaved = links[0];

  async function refresh() {
    void cache.invalidateQueries({ queryKey: ["gas", session.account] });
    // Anonymous status reads can be a few seconds old. A signed-in read is current and renews the shared copy.
    await readStatus().catch(() => {});
    await cache.invalidateQueries({ predicate: q => q.queryKey[1] === project.address &&
      ["program","award","award-summary","operator","reports","balance","activity","reputation","wrapping","unwrapping","keys","case"].includes(String(q.queryKey[0])) });
  }
  const readStatus = () => api<Program>(programApi(project), session.account);
  // The history queue holds only public hashes. Saving a link never repeats a wallet call.
  function updateLinks(tx: Hex, saved: boolean) {
    const queue = new Set([...links, ...savedLinks(historyKey)]);
    queue.delete(tx);
    if (!saved) queue.add(tx);
    const next = Array.from(queue);
    try {
      if (next.length) localStorage.setItem(historyKey, next.join(":"));
      else localStorage.removeItem(historyKey);
    } catch {}
    return next;
  }
  async function remember(tx: Hex) {
    const queued = updateLinks(tx, false);
    try {
      await api(programApi(project, "receipts"), session.account, { hash: tx });
      setLinks(updateLinks(tx, true));
      setFailedLink(undefined);
    } catch {
      setLinks(queued);
      setFailedLink(tx);
    }
  }
  async function check(pending: PendingTransaction, recovering?: Hex) {
    const { tx, finish } = pending;
    const targets = [project.address, token, underlying];
    function observe(original: Transaction) {
      pending = withOriginal(pending, session.account, targets, original);
      setWaiting(pending);
      try {
        if (savedReceipt(storageKey)?.tx === tx) localStorage.setItem(storageKey, serializePending(pending));
      } catch {}
    }
    const lookup = recovering ?? tx;
    const learnNonce = lookup === tx && pending.nonce === undefined;
    const receipt = await waitForReceipt(lookup, !!recovering, !learnNonce ? undefined : original => {
      try { observe(original); } catch { /* A replacement still needs a verified nonce below. */ }
    });
    const confirmed = receipt.transactionHash;
    if (recovering && confirmed !== recovering) throw new Notice("The receipt does not match the requested transaction.");
    if (confirmed !== tx && pending.nonce === undefined) {
      const original = await readTransaction(tx);
      if (original) observe(original);
    }
    const replacement = confirmed !== tx ? await readTransaction(confirmed) : undefined;
    const outcome = receiptOutcome(pending, session.account, targets, receipt, replacement);
    setHash(confirmed);
    setWaiting(undefined);
    try { if (savedReceipt(storageKey)?.tx === tx) localStorage.removeItem(storageKey); } catch {}
    if (outcome === "cancelled") throw new Notice("Wallet cancellation confirmed. The original action did not run.");
    if (outcome === "replaced") throw new Notice("A different transaction replaced this action. Check what changed on BscScan before continuing.");
    if (outcome === "reverted" && receipt.to && isAddressEqual(receipt.to, token)) {
      const sent = replacement ?? await readTransaction(confirmed);
      if (sent && await finishedByOther(session.account, sent.input, receipt.blockNumber).catch(() => false)) {
        setMessage("Someone else finished this conversion first. The USDCMock is in your wallet."); setError(false);
        return true;
      }
    }
    if (outcome === "reverted") throw new Notice("Transaction reverted. Review it on BscScan before trying again.");
    const unwrap = recordUnwraps(session.account, receipt.logs);
    const result = finish !== undefined ? settlement(receipt, finish, project) :
      unwrap === "requested" ? "Conversion requested. Finish it to receive USDCMock." :
      unwrap ? "Conversion finished. The USDCMock is in your wallet." : "Transaction confirmed.";
    setMessage(result);
    setError(finish !== undefined && !result.endsWith(" confirmed."));
    const events = parseEventLogs({
      abi: escrowAt(project.address).abi,
      logs: receipt.logs.filter(log => isAddressEqual(log.address, project.address)),
    });
    if (receipt.to && isAddressEqual(receipt.to, project.address) && events.some(log =>
      ["Finalized", "AwardAuthorized", "IntakeClosed","TriagerNominated","TriagerChanged","ReputationRecorded"].includes(log.eventName))) {
      await remember(confirmed);
      if (events.some(log => log.eventName.startsWith("Triager"))) {
        void cache.invalidateQueries({ queryKey: ["catalog"] });
      }
    }
    return true;
  }
  async function retry(value: string) {
    if (!waiting || running.current || busy) return;
    const target = value.trim().toLowerCase();
    if (!/^0x[a-f0-9]{64}$/.test(target)) {
      setMessage("Enter the full transaction hash from your wallet, starting with 0x."); setError(true);
      return;
    }
    running.current = true;
    setBusy(true); setError(false); setMessage("Checking the transaction on BSC Testnet…");
    try { await check(waiting, target as Hex); }
    catch (err) { setMessage(errorLabel(err)); setError(true); }
    finally { setLastCheck(Date.now()); await refresh(); running.current = false; setBusy(false); }
  }
  async function run(name: string, prepare: () => Promise<Call>, scope?: ActionScope) {
    if (running.current || waiting) return false;
    const finish = typeof scope === "bigint" ? scope : undefined;
    running.current = true;
    setBusy(true); setError(false); setHash(undefined); setMessage(name);
    try {
      const current = await readStatus();
      if (rotates(project) && (current.project?.triagerEpoch !== project.triagerEpoch ||
          current.project?.triager !== project.triager || current.project?.nominee !== project.nominee)) {
        throw new Notice("The triager assignment changed. Review the updated program before signing.");
      }
      if (finish !== undefined && !await stillPending(project, current, finish)) {
        throw new Notice("Operation changed. Refreshing status.");
      }
      const blocked = scope === undefined ? fundsBusy(current, project) :
        scope === "independent" && programBusy(current, project);
      if (blocked) throw new Notice("Finalize the pending operation before continuing.");
      const call = await prepare();
      await requireSessionRole(session.account, session.login);
      setMessage("Confirm the transaction in your wallet…");
      const tx = await send(session, call);
      const pending = { tx, finish, to: call.to, inputHash: keccak256(call.data), sentAt: Date.now() };
      setHash(tx); setWaiting(pending); setLastCheck(undefined); setMessage("Waiting for three confirmations…");
      try { localStorage.setItem(storageKey, serializePending(pending)); } catch {}
      return await check(pending);
    } catch (err) {
      setError(true); setMessage(errorLabel(err));
      return false;
    } finally {
      await refresh();
      running.current = false; setBusy(false);
    }
  }

  if (!program.data) return program.error ? <Retry retry={program.refetch}/> : <p role="status">Checking program…</p>;
  const pending = program.data.pending;
  return <Actions.Provider value={{ session, program: program.data, run, busy: busy || !!waiting || !!program.error }}>
    {program.error && <Retry retry={program.refetch}/>}
    {(message || waiting) && <div className="notice tx" role={error ? "alert" : "status"}>
      {!busy && !error && !waiting && <CircleCheck size={17}/>}
      <span className="grow">{message || "A transaction is awaiting confirmation."}</span>
      {hash && <a href={explorer + "/tx/" + hash} rel="noreferrer" target="_blank" className="link"><code>{short(hash)}</code><ExternalLink size={15}/></a>}
      {waiting && !busy && <button type="button" className="link" onClick={() => retry(waiting.tx)}>Check receipt</button>}
    </div>}
    {waiting && <Recovery key={waiting.tx} pending={waiting} busy={busy} retry={retry} checked={lastCheck}/>}
    {unsaved && <div className="notice between" role="status">
      <div className="grow">
        {failedLink && <p>Could not save <code>{short(failedLink)}</code>. The transaction is already confirmed.</p>}
        <p>Save the activity link for <code>{short(unsaved)}</code> without resending funds.
          {links.length > 1 && <> {links.length} links are waiting.</>}</p>
      </div>
      <button className="link" disabled={busy} type="button" onClick={async () => {
        setBusy(true);
        try { await remember(unsaved); await refresh(); } finally { setBusy(false); }
      }}>Retry saving link</button>
    </div>}
    {pending && <PendingOperation key={pending.id} pending={pending} waiting={!!waiting}/>}
    {children}
    <GasBalance account={session.account}/>
  </Actions.Provider>;
}

async function readAward(project: Project, id: Hex) {
  if (!automatic(project)) {
    const escrow = escrowAt(project.address);
    const [status, recipient] = await chain.multicall({ allowFailure: false, contracts: [
      { ...escrow, args: [id], functionName: "statusOf" },
      { ...escrow, args: [id], functionName: "recipientOf" },
    ] });
    return { status, recipient, operation: undefined };
  }
  const escrow = escrowV3At(project.address);
  const [status, recipient, [operationId, kind]] = await chain.multicall({ allowFailure: false, contracts: [
    { ...escrow, args: [id], functionName: "statusOf" },
    { ...escrow, args: [id], functionName: "recipientOf" },
    { ...escrow, args: [id], functionName: "operationOf" },
  ] });
  return { status, recipient, operation: kind ? { id: String(operationId), operation: operations[kind] } : null };
}

export function useAward(id: Hex, expected: Address, enabled = true) {
  const project = useProject();
  return useQuery({
    queryKey: ["award", project.address, id, expected], refetchInterval: 15_000, enabled,
    queryFn: async (): Promise<Award> => {
      const { status, recipient, operation } = await readAward(project, id);
      if (!statuses[status] || (status > 0 && !isAddressEqual(expected, recipient))) throw new Notice("Unexpected recipient.");
      return { id, state: statuses[status], recipient, operation };
    },
  });
}

export function Reveal({ label, id, kind, onValue }: {
  label: string; id?: Hex; kind: "balance" | "available" | "awardAmount" | "awardTransferred" | "reputation";
  onValue?: (value: string | null) => void;
}) {
  const { session, program } = useActions();
  const escrow = escrowAt(session.project.address);
  const [result,setResult] = useState<string | null>(null);
  const [error,setError] = useState("");
  const [loading,setLoading] = useState(false);
  const [source,setSource] = useState<Hex>();
  const handle = useQuery({
    queryKey: ["balance", escrow.address, session.account, kind, id ?? ""],
    queryFn: async () => {
      if (kind === "available") return chain.readContract({ ...escrow, functionName: "available" });
      if (kind === "reputation") return chain.readContract({ ...escrow, functionName: "reputation", args: [session.account] });
      if (kind === "balance") return chain.readContract({
        address: token, abi: tokenAbi, functionName: "confidentialBalanceOf", args: [session.account],
      });
      return chain.readContract({ ...escrow, functionName: kind, args: [id!] });
    },
    refetchInterval: 15_000,
  });
  const shown = result !== null && source === handle.data && !handle.error;
  useEffect(() => { onValue?.(shown ? result : null); }, [onValue, result, shown]);
  async function click() {
    if (shown) { setResult(null); return; }
    setLoading(true); setError("");
    try {
      const value = await handle.refetch({throwOnError: true});
      const key = value.data!;
      const amount = key === zeroHash ? 0n : await withZama(session, sdk => sdk.decryptAmount(key, kind === "reputation" ? 128 : 64),
        kind === "balance" ? token : escrow.address);
      setSource(key); setResult(display(amount));
    } catch (err) { setError(revealError(err)); }
    finally { setLoading(false); }
  }
  return <div className="balance">
    <div className="between"><div><span className="subtle">{label}</span>
      <strong>{shown ? result + " cUSDCMock" : <HushBar>Hidden</HushBar>}</strong></div>
      <button className="btn secondary" type="button" disabled={loading || (!shown && programBusy(program, session.project))} onClick={click}
        aria-label={(shown ? "Hide " : "Reveal ") + label.toLowerCase()}>
        {shown ? <EyeOff size={16}/> : <Eye size={16}/>}{loading ? "Decrypting…" : shown ? "Hide" : "Reveal"}
      </button>
    </div>
    {error && <p role="alert">{error}</p>}
  </div>;
}
