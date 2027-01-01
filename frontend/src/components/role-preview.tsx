"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import payout from "@chain/deployments/bsc-v3-browser.json";
import { explorer, short } from "@shared/program";
import styles from "@/app/overview.module.css";
import { HushBar } from "./brand";
import { Beetle } from "./specimens";

const roles = {
  Public: "Anyone can check the wallet addresses, timing, payment status and minimum rewards. Minting, wrapping and unwrapping test tokens also reveal those amounts. The script behind these payouts deposited everything it wrapped, so its first deposit can be guessed.",
  Customer: "The customer sets one reward per severity when the program opens. They can match a reward to its severity. They can’t open the technical report.",
  Triager: "The triager is the reviewer that the customer picked. They read the report and send an encrypted severity. The contract locks the matching reward without showing them the amount.",
  Researcher: "The author reads their report and can reveal the reward once the contract locks it. The customer can’t lower it afterwards.",
};
type Role = keyof typeof roles;
const readers = Object.keys(roles) as Role[];
// Both payouts ran on testnet, see backend/docs/testnet.md. Each balance is what was left of the 10 deposited after that payout.
const reports = [
  { name: "First report", kind: "stag", severity: "High", reward: "2 cUSDCMock", balance: "8 cUSDCMock", tx: payout.transactions.finalizeClaim },
  { name: "Second report", kind: "ladybird", severity: "Medium", reward: "1 cUSDCMock", balance: "7 cUSDCMock", tx: payout.transactions.finalizeClaimSecond },
] as const;

function Field({ label, value }: { label: string; value: string | false }) {
  return <div><dt>{label}</dt><dd>{value ? <span key={value} className={styles.opened}>{value}</span> : <HushBar/>}</dd></div>;
}

export function RolePreview() {
  const [role, setRole] = useState<Role>("Public");
  const [chosen, setChosen] = useState(0);
  const report = reports[chosen];
  const customer = role === "Customer", researcher = role === "Researcher", triager = role === "Triager";
  return <section id="privacy" className={styles.privacy} aria-labelledby="privacy-title">
    <div className={styles.compare}>
      <h2 id="privacy-title">Who can see what?</h2>
      <p>One of these reports was High and the other was Medium. To the public, both labels look the same.</p>
    </div>
    <svg key={report.kind} className={styles.giant} viewBox="0 0 120 120" aria-hidden="true" fill="currentColor">
      <Beetle kind={report.kind} x={0} y={0} size={120}/>
    </svg>
    <div className={styles.reading}>
      <div className={styles.choices}>
        <div role="group" aria-label="Choose a report">
          {reports.map((item, i) => <button key={item.name} aria-pressed={i === chosen} onClick={() => setChosen(i)}>
            <svg width="26" height="26" viewBox="0 0 120 120" aria-hidden="true" fill="currentColor"><Beetle kind={item.kind} x={0} y={0} size={120}/></svg>
            {item.name}
          </button>)}
        </div>
        <div role="group" aria-label="View payout as">
          {readers.map(person => <button key={person} aria-pressed={role === person} onClick={() => setRole(person)}>
            {person}
          </button>)}
        </div>
      </div>
      <div className={styles.label}>
        <div className={styles.head}>
          <h3>Test payout</h3>
          <a className="link" href={explorer + "/tx/" + report.tx}
            aria-label={short(report.tx) + " · Open Browser V3 payout on BscScan"} target="_blank" rel="noopener noreferrer">
            <code>{short(report.tx)}</code><ArrowUpRight size={15} aria-hidden/>
          </a>
        </div>
        <dl aria-label={role + " access"}>
          <div><dt>Claim status</dt><dd className={styles.paid}>Paid</dd></div>
          <Field label="Bug report" value={(researcher || triager) && "Readable"}/>
          <Field label="Severity" value={triager ? "Chosen: " + report.severity : customer && "Inferred: " + report.severity}/>
          <Field label="Reward per severity" value={customer && "Readable"}/>
          <Field label="Available balance" value={customer && report.balance}/>
          <Field label="Reward" value={(customer || researcher) && report.reward}/>
        </dl>
        <p>A script clicked through this web app to pay both rewards on BSC Testnet, in the Browser V3 program.
          The reports were synthetic and the values are disclosed.</p>
      </div>
      <p aria-live="polite" aria-atomic="true" className={styles.reason}><span className={styles.spoken}>{report.name}. </span>{roles[role]}</p>
      <div className={styles.links}>
        <Link href="/demo/playground#access" className="link">Inspect decryption tests</Link>
        <Link href="/demo#receipts" className="link">Check testnet receipts <ArrowUpRight size={16} aria-hidden/></Link>
      </div>
    </div>
  </section>;
}
