"use client";

import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, RotateCcw } from "lucide-react";
import { trace } from "@chain/demo-v3.json";
import { awardLabel, statuses } from "@shared/program";
import styles from "@/app/demo/demo.module.css";

const token = (amount: number) => amount + " cUSDCMock";
const label = (status: number) => awardLabel(statuses[status], { version: 3 });
const topUp = trace.afterTopUp - trace.whileWaiting;
const steps = [
  {
    label: "Opening", title: "The customer fixes every reward in advance",
    description: "The customer encrypts one reward for each severity and a first deposit. The contract opens the program only if each reward meets its public minimum and the deposit covers one Critical reward.",
    facts: [["First deposit", token(trace.deposit)], ["Critical reward", token(trace.second)], ["Proof of funds", "Confirmed"]],
    note: "The rewards can’t change after this. Researchers see the minimums and the proof. They can read their own reward once it is locked.",
    action: "Review a High report",
  },
  {
    label: "Severity", title: "The triager sets the severity, the contract picks the reward",
    description: "The triager reads the report and sends an encrypted severity, here High. The contract selects the matching reward and locks it in the same transaction.",
    facts: [["Severity", "High"], ["Reward locked", token(trace.first)], ["Still available", token(trace.afterFirst)]],
    note: "The customer didn’t enter an amount and can’t lower this one. The triager never sees it.",
    action: "Review a Critical report",
  },
  {
    label: "Low balance", title: "A Critical reward doesn’t fit the balance",
    description: "The first reward has been paid. The next report is Critical and pays " + token(trace.second) + ", but only " + trace.whileWaiting + " is left. The contract locks nothing and keeps the full reward on record.",
    facts: [["Reward due", token(trace.second)], ["Still available", token(trace.whileWaiting)], ["Reservation", label(trace.waitingStatus)]],
    note: "The public can now work out that this reward is above the balance. The proof of funds is out of date until the reward is locked.",
    action: "Add " + token(topUp),
  },
  {
    label: "Top-up", title: "The same reward is locked after a top-up",
    description: "The customer adds " + token(topUp) + ". The researcher asks the contract to try again, and it locks the original amount. While a reward waits, the customer can’t lower it, but nothing forces them to add funds.",
    facts: [["Available after top-up", token(trace.afterTopUp)], ["Reward locked", token(trace.locked)], ["Reservation", label(trace.reservedStatus)]],
    note: "The researcher can now read the amount. The customer can’t withdraw a locked reward.",
    action: "Claim " + token(trace.locked),
  },
  {
    label: "Payout", title: "The researcher receives the full reward",
    description: "The contract checks how much the token actually transferred. The signed result confirms payment without publishing the amount.",
    facts: [["Received by researcher", token(trace.paid)], ["Available to customer", token(trace.remaining)], ["Public claim status", label(trace.paidStatus)]],
    note: "This completes the local replay. The receipts below come from separate programs on BSC Testnet, including one run through this web app.",
    action: "View testnet receipts",
  },
];

export function Walkthrough() {
  const [index, setIndex] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const step = steps[index];
  function jump(next: number) {
    setIndex(next);
    requestAnimationFrame(() => heading.current?.focus());
  }
  return <section className={styles.replay} aria-label="Local V3 simulation">
    <div className={styles.steps}>
      <h2>V3 simulation</h2>
      <ol>
        {steps.map((item,i) => <li key={item.label}>
          <button type="button" aria-current={i === index ? "step" : undefined}
            onClick={() => jump(i)}><span>{i+1}</span> <span>{item.label}</span></button>
        </li>)}
      </ol>
      <a href="#receipts" className="link">Skip to receipts</a>
    </div>
    <div className={styles.stage}>
      <h2 tabIndex={-1} ref={heading}><small>Step {index + 1} of {steps.length} · Local replay</small>{step.title}</h2>
      <p>{step.description}</p>
      <dl>
        {step.facts.map(([name,value]) => <div key={name}>
          <dt>{name}</dt><dd className={value === "Needs funds" ? styles.declined :
            ["Paid", "Reserved", "Confirmed"].includes(value) ? styles.good : undefined}>{value}</dd>
        </div>)}
      </dl>
      <p className={styles.note}>{step.note}</p>
      <div className={styles.controls}>
        {index > 0 && <button className="link" onClick={() => jump(index-1)}><ArrowLeft size={16} aria-hidden/>Back</button>}
        {index === steps.length - 1 ?
          <><button className="link" onClick={() => jump(0)}><RotateCcw size={15} aria-hidden/>Restart</button>
            <a href="#receipts" className="btn">{step.action}</a></> :
          <button className="btn" onClick={() => jump(index+1)}>{step.action}<ArrowRight size={16} aria-hidden/></button>}
      </div>
    </div>
  </section>;
}
