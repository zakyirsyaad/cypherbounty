"use client";

import Link from "next/link";
import { ArrowUpRight, LockKeyhole, Check } from "lucide-react";
import { useState } from "react";
import payout from "@chain/deployments/bsc-v3-browser.json";
import { explorer, short } from "@shared/program";
import styles from "@/app/overview.module.css";

const roles = {
  Public: "Anyone can check the wallet addresses, timing, payment status and minimum rewards. Minting, wrapping and unwrapping test tokens also reveal those amounts. The script behind this payout deposited everything it wrapped, so its first deposit can be guessed.",
  Customer: "The customer sets one reward per severity when the program opens. They can match a reward to its severity. They can’t open the technical report.",
  Triager: "The triager is the reviewer that the customer picked. They read the report and send an encrypted severity. The contract locks the matching reward without showing them the amount.",
  Researcher: "The author reads their report and can reveal the reward once the contract locks it. The customer can’t lower it afterwards.",
};
type Role = keyof typeof roles;
const readers = Object.keys(roles) as Role[];

function Field({ label, value }: { label: string; value: string | false }) {
  return <div><dt>{label}</dt><dd>{value ?
    <span className={styles.visible}><Check size={15} aria-hidden/>{value}</span> :
    <span className={styles.masked}><LockKeyhole size={14} aria-hidden/>Private</span>}</dd></div>;
}

export function RolePreview() {
  const [role, setRole] = useState<Role>("Public");
  const customer = role === "Customer", researcher = role === "Researcher", triager = role === "Triager";
  return <section id="privacy" className={styles.privacy} aria-labelledby="privacy-title">
    <div className={styles.compare}>
      <h2 id="privacy-title">Who can see what?</h2>
      <p>Switch roles to compare access to the same payout.</p>
      <div className={styles.roles} role="group" aria-label="View payout as">
        {readers.map(person => <button key={person} aria-pressed={role === person} onClick={() => setRole(person)}>
          {person}
        </button>)}
      </div>
      <p aria-live="polite" className={styles.reason}>{roles[role]}</p>
      <div><Link href="/demo/playground#access" className="link">Inspect decryption tests</Link></div>
      <Link href="/demo#receipts" className="link">Check testnet receipts <ArrowUpRight size={16} aria-hidden/></Link>
    </div>
    <div className={styles.receipt}>
      <div className={styles.head}>
        <h3>Test payout</h3>
        <a className="link" href={explorer+"/tx/"+payout.transactions.finalizeClaim}
          aria-label={short(payout.transactions.finalizeClaim) + " · Open Browser V3 payout on BscScan"} target="_blank" rel="noopener noreferrer">
          <code>{short(payout.transactions.finalizeClaim)}</code><ArrowUpRight size={15} aria-hidden/>
        </a>
      </div>
      <p>A script clicked through this web app to pay this reward on BSC Testnet, in the Browser V3 program.
        The report was synthetic and the values are disclosed.</p>
      <dl aria-label={role + " access"}>
        <div><dt>Claim status</dt><dd className={styles.paid}>Paid</dd></div>
        <Field label="Bug report" value={(researcher || triager) && "Readable"}/>
        <Field label="Severity" value={triager ? "Chosen: High" : customer && "Inferred: High"}/>
        <Field label="Reward per severity" value={customer && "Readable"}/>
        <Field label="Available balance" value={customer && "8 cUSDCMock"}/>
        <Field label="Reward" value={(customer || researcher) && "2 cUSDCMock"}/>
      </dl>
    </div>
  </section>;
}
