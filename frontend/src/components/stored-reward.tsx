"use client";

import { useState } from "react";
import { ArrowUpRight, Check } from "lucide-react";
import { api } from "@/lib/api";
import { storedReward, type AccessResult } from "@shared/demo";
import { explorer } from "@shared/program";
import styles from "@/app/demo/demo.module.css";

const { address, acl, handle, readers } = storedReward;

function Contract({ at, children }: { at: string; children: string }) {
  return <a className="link" href={explorer + "/address/" + at} target="_blank" rel="noopener noreferrer">
    {children}<ArrowUpRight size={15} aria-hidden/></a>;
}

export function StoredReward() {
  const [result, setResult] = useState<AccessResult>();
  const [status, setStatus] = useState<"idle" | "checking" | "done" | "error">("idle");
  async function check() {
    setStatus("checking");
    setResult(undefined);
    try {
      const answer = await api<AccessResult>("demo/access");
      if (!/^[1-9][0-9]*$/.test(answer.block) || answer.states?.length !== readers.length) throw new Error("Unexpected answer");
      setResult(answer);
      setStatus("done");
    } catch { setStatus("error"); }
  }

  const complete = result?.states.every(state => state === "verified"), busy = status === "checking";
  return <section className={styles.evidence} aria-labelledby="stored-title">
    <div className={styles.heading}>
      <div>
        <h2 id="stored-title">An encrypted reward on chain</h2>
        <p>The replay above is local. This is what the Browser V3 escrow stores on BSC Testnet for its first paid
          reward: a reference to an encrypted amount. Zama’s access control contract decides who may decrypt it.</p>
      </div>
      <button className="btn secondary" disabled={busy} onClick={check}>
        {busy ? "Checking…" : status === "idle" ? "Check permissions" : complete ? "Check again" : "Retry check"}
      </button>
    </div>
    <code className={styles.handle}>{handle}</code>
    <p role="status" className={styles.status}>
      {status === "idle" ? "Recorded permissions. The live check needs no wallet." :
        busy ? "Reading the escrow and the access control contract on chain 97…" :
        status === "error" ? "Could not read BSC Testnet. You can retry or open the contracts below." :
        complete ? "All four permissions match at block " + result!.block + "." :
        "At block " + result!.block + " a permission doesn’t match the record. Open the contracts below."}
    </p>
    <ul className={styles.readers}>
      {readers.map(({ role, allowed }, i) => <li key={role}>
        <strong>{role}</strong>
        <span>{allowed ? "Can decrypt" : "Can’t decrypt"}</span>
        {result && (result.states[i] === "verified" ?
          <small className={styles.good}><Check size={15} aria-hidden/>Matches</small> :
          <small className={styles.declined}>Doesn’t match</small>)}
      </li>)}
    </ul>
    <div className={styles.contracts}>
      <Contract at={address}>Escrow</Contract>
      <Contract at={acl}>Access control contract</Contract>
    </div>
  </section>;
}
