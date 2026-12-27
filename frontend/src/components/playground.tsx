"use client";

import { useState } from "react";
import { LockKeyhole } from "lucide-react";
import demo from "@chain/demo-v3.json";
import { awardLabel, severities, statuses } from "@shared/program";
import styles from "./playground.module.css";

const { cases, permissions } = demo;
const roles = { outsider:"Public", owner:"Customer", triager:"Triager", researcher:"Researcher" };
type Role = keyof typeof roles;
const readers = Object.keys(roles) as Role[];
const fields = {
  rewards:"Reward per severity", severity:"Severity", budget:"Available balance", waiting:"Reward waiting for funds",
  reward:"Locked reward", paid:"Payout", earnings:"Opt-in earnings", report:"Report and evidence", brief:"Bug summary",
};
type Field = keyof typeof fields;
const envelopes: Field[] = ["report", "brief"];
const balances = [...new Set(cases.map(item => item.balance))];
const reserved = 4;
const token = (amount: number) => amount + " cUSDCMock";
const canRead = (field: Field, role: Role) => (permissions[field] as string[]).includes(role);

/** Nobody can decrypt the severity. The triager knows it because they chose it, and the customer can match the amount. */
function severityFor(role: Role, name: string) {
  if (role === "triager") return "Chosen: " + name;
  return role === "owner" && "Inferred: " + name;
}

function explain(role: Role, locked: boolean, reward: number) {
  if (role === "outsider") return locked ?
    "The public sees that a reward was locked, plus the wallet addresses and timing. The amount and the severity stay encrypted." :
    "The public can work out that this reward is above the balance. If the public minimums and wraps are close to it, they can narrow the severity down too.";
  if (role === "owner") return locked ?
    "The customer set the reward table, so the amount tells them the severity. They can’t read the report, only the summary the triager sends." :
    "The customer sees how much is missing. They can add funds, but they can’t change the " + token(reward) + ".";
  if (role === "triager") return "The triager chose the severity after reading the report. They can’t read the reward or the balance.";
  return locked ? "The researcher can read the reward once it is locked, and the customer can’t lower it." :
    "The researcher learns that the reward is waiting for funds. They can read the amount once it is locked.";
}

export function Playground() {
  const [balance,setBalance] = useState(balances[0]);
  const [severity,setSeverity] = useState(2);
  const [role,setRole] = useState<Role>("outsider");
  const { reward, status, available } = cases.find(item => item.balance === balance && item.severity === severity)!;
  const name = severities[severity], locked = status === reserved;
  const label = awardLabel(statuses[status], { version:3 });
  const view: [string, string | false][] = [
    [fields.report, canRead("report",role) && "Readable"],
    [fields.severity, severityFor(role,name)],
    ["Reward", canRead(locked ? "reward" : "waiting",role) && token(reward)],
    [fields.budget, canRead("budget",role) && token(available)],
  ];
  return <section className={styles.trial} aria-label="Reward simulation">
    <div className={styles.inputs}>
      <h2>Set a severity</h2>
      <p>The customer already encrypted one reward per severity. Choose what the triager decides and how much the program has left.</p>
      <h3 id="severity-label">Severity</h3>
      <div role="group" aria-labelledby="severity-label" className={styles.examples}>
        {severities.map((item,i) => <button key={item} type="button" aria-pressed={severity === i}
          onClick={() => setSeverity(i)}>{item}</button>)}
      </div>
      <h3 id="balance-label">Available balance</h3>
      <div role="group" aria-labelledby="balance-label" className={styles.balances}>
        {balances.map(item => <button key={item} type="button" aria-pressed={balance === item}
          onClick={() => setBalance(item)}>{item}</button>)}
      </div>
      <div aria-live="polite" aria-atomic="true" id="trial-note" className={styles.result}>
        <strong className={locked ? styles.allowed : styles.declined}>{label}</strong>
        <p>{locked ? "The contract picked " + token(reward) + " and locked it. " + token(available) + " remains available." :
          "The contract picked " + token(reward) + ", which is above the balance. It locked nothing and keeps the full reward for a later try."}</p>
        <small>Recorded V3 contract test</small>
      </div>
    </div>
    <div className={styles.view}>
      <h2>Who can see the result?</h2>
      <div role="group" aria-label="View reward as" className={styles.tabs}>
        {readers.map(id=><button type="button" key={id} onClick={()=>setRole(id)}
          aria-pressed={role===id}>{roles[id]}</button>)}
      </div>
      <dl aria-label={roles[role]+" view"} aria-live="polite">
        <div><dt>Public status</dt><dd>{label}</dd></div>
        {view.map(([field,value]) => <div key={field}><dt>{field}</dt><dd>
          {value || <span><LockKeyhole size={14} aria-hidden/>Private</span>}
        </dd></div>)}
      </dl>
      <p>{explain(role,locked,reward)}</p>
    </div>
  </section>;
}

export function AccessChecks() {
  return <section className={styles.audit} id="access" tabIndex={-1} aria-labelledby="access-title">
    <h2 id="access-title">Decryption tests</h2>
    <p>These local V3 tests try to decrypt every private value with each wallet. Public represents an unrelated wallet.
      Nobody can decrypt the severity, not even the triager who sent it. The choices above don’t change this record.</p>
    <table>
      <thead><tr><th scope="col">Private data</th>{readers.map(id=><th scope="col" key={id}>{roles[id]}</th>)}</tr></thead>
      <tbody>{(Object.keys(fields) as Field[]).map(field=>
        <tr key={field}><th scope="row">{fields[field]}<small>{envelopes.includes(field) ? "OpenPGP" : "FHEVM simulator"}</small></th>
          {readers.map(id=>{
            const allowed = canRead(field,id);
            return <td key={id} className={allowed ? styles.allowed : undefined}>
              <span aria-hidden="true">{roles[id]}</span>{allowed ? "Allowed" : "Denied"}
            </td>;
          })}
        </tr>)}</tbody>
    </table>
    <p>Run <code>npm run demo:v3</code> from the repository to reproduce all twelve results and the access checks.
      The contract tests expect a specific permission error, so a service timeout can’t count as a denial.
      Report and summary tests check the recipient keys and try decryption.</p>
  </section>;
}
