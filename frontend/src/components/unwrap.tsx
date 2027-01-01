"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Hex } from "viem";
import { display, short } from "@shared/program";
import { Notice } from "@/lib/api";
import { withToken } from "@/lib/transactions";
import { finishUnwrapCall, forgetUnwrap, openUnwraps, savedUnwraps, unwrapCall } from "@/lib/unwrapping";
import { useActions } from "@/lib/wallet-actions";
import { Dialog, Retry } from "./common";
import { usePublicProof } from "./operations";
import { Amount, validAmount } from "./rewards";

/** Leaving the confidential token takes two transactions, and the amount is public from the first one. */
export function Unwrap({ max }: { max: string | null }) {
  const { session, run, busy } = useActions();
  const { account, project } = session;
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [review, setReview] = useState(false);
  const waiting = useQuery({ queryKey: ["unwrapping", project.address, account], queryFn: () => openUnwraps(account),
    // A new request can be missing from a node that is a few blocks behind.
    refetchInterval: query => query.state.data && query.state.data.length < savedUnwraps(account).length ? 15_000 : false });
  async function convert() {
    setReview(false);
    const sent = await run("Encrypting the request with Zama…", () => withToken(session, async sdk => {
      const { encryptedAmount, inputProof } = await sdk.encryptAmount(value);
      return unwrapCall(account, encryptedAmount, inputProof);
    }), "wallet");
    if (sent) { setValue(""); setOpen(false); }
  }
  return <section className="stack-tight">
    {waiting.error ? <Retry retry={waiting.refetch} text="Could not check your unfinished conversions."/> :
      waiting.data?.map(id => <Conversion key={id} id={id}/>)}
    <button type="button" className="link setup-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? "Hide conversion" : "Convert to USDCMock"}</button>
    {open && <form className="panel stack" autoComplete="off" onSubmit={event => {
      event.preventDefault();
      if (validAmount(value) && !busy) setReview(true);
    }}>
      <p>USDCMock is the ordinary test token. Converting takes two transactions and makes the amount public.
        A reward that you keep as cUSDCMock stays encrypted. If its program pays no other reward, the customer’s refund
        can still give away the amount.</p>
      <Amount label="Amount to convert" name="convert" value={value} onChange={setValue} max={max}
        error={value && !validAmount(value) ? "Enter a positive amount with up to six decimal places." : undefined}/>
      <button className="btn secondary" disabled={busy || !validAmount(value)}>Review conversion</button>
    </form>}
    {review && <Dialog title="Make this amount public?" close={() => setReview(false)}>
      <p>Everyone will see that this wallet converted {value} cUSDCMock. If you convert exactly one reward,
        they learn its amount and can guess how serious the bug was. If the bug isn’t fixed yet, wait, because attackers
        can use that hint too. You can’t undo this.</p>
      <div className="row">
        <button type="button" className="btn secondary" data-initial-focus onClick={() => setReview(false)}>Keep it encrypted</button>
        <button type="button" className="btn" disabled={busy} onClick={convert}>Convert publicly</button>
      </div>
    </Dialog>}
  </section>;
}

function Conversion({ id }: { id: Hex }) {
  const { session, run, busy } = useActions();
  const cache = useQueryClient();
  const proof = usePublicProof(["unwrap-proof", id], () => withToken(session, async sdk => {
    const { amount, decryptionProof } = await sdk.decryptPublicAmount(id);
    return { amount, ...finishUnwrapCall(id, amount, decryptionProof) };
  }));
  const { ready } = proof;
  // The token burns nothing when the balance is too low, but it still records the request.
  const empty = ready?.amount === 0n;
  function dismiss() {
    forgetUnwrap(session.account, id);
    void cache.invalidateQueries({ queryKey: ["unwrapping"] });
  }
  return <section className="panel pending between">
    <div className="grow">
      <h3>{empty ? "Nothing was converted" : "Conversion waiting"}</h3>
      <p>{ready && !empty ? display(ready.amount) + " cUSDCMock" : <>Request <code>{short(id)}</code></>}</p>
      <p role="status">{empty ? "Your balance didn’t cover the amount, so no tokens moved." : proof.status}</p>
    </div>
    <div className="stack-tight">
      {empty ? <button type="button" className="btn secondary" onClick={dismiss}>Dismiss</button> :
        <button type="button" className="btn" disabled={busy || !ready} onClick={() => ready &&
          run("Checking the conversion…", async () => {
            if (!(await openUnwraps(session.account)).includes(id)) {
              throw new Notice("This conversion is no longer waiting. Check your USDCMock balance.");
            }
            return ready;
          }, "wallet")}>Finish conversion</button>}
      {proof.unavailable && <button type="button" className="link" onClick={proof.check}>Check proof again</button>}
    </div>
  </section>;
}
