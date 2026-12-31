import type { ReactNode } from "react";
import { Check } from "lucide-react";
import styles from "./steps.module.css";

export type Step = { title: string; state: "done" | "now" | "waiting"; text?: ReactNode; action?: ReactNode };
const spoken = { done: "Done: ", now: "To do: ", waiting: "" };

/** A row of pins. Two steps can be "now" when neither needs the other. */
export function Steps({ label, steps }: { label: string; steps: readonly Step[] }) {
  return <ol className={styles.steps} aria-label={label}>
    {steps.map(({ title, state, text, action }) => <li key={title} data-state={state}>
      <span className={styles.pin} aria-hidden="true">{state === "done" && <Check size={13} strokeWidth={3}/>}</span>
      <div className={styles.body}>
        <strong><span className={styles.spoken}>{spoken[state]}</span>{title}</strong>
        {text && <p>{text}</p>}
      </div>
      {action && <div className={styles.action}>{action}</div>}
    </li>)}
  </ol>;
}

const stages = ["Sent", "In review", "Accepted", "Reward locked", "Paid"] as const;

/** Where one report stands, from sent (0) to paid (4). */
export function ReportTrack({ stage }: { stage: number }) {
  return <span className={styles.track} role="img" aria-label={"Step " + (stage + 1) + " of " + stages.length + ", " + stages[stage]}>
    {stages.map((name, i) => <i key={name} data-reached={i <= stage}/>)}
  </span>;
}
