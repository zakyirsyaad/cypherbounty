import { useId } from "react";
import { severities, type PerSeverity } from "@shared/program";

export function SeverityAmounts({ legend, hint, values, onChange, names, errors, minimums }: {
  legend: string; hint?: string; values: PerSeverity<string>; onChange: (index: number, value: string) => void;
  names?: readonly string[]; errors?: readonly (string | undefined)[]; minimums?: PerSeverity<string>;
}) {
  const id = useId();
  return <fieldset className="stack-tight severity-amounts" aria-describedby={hint ? id + "hint" : undefined}>
    <legend>{legend} <span className="subtle">cUSDCMock</span></legend>
    {hint && <small id={id + "hint"}>{hint}</small>}
    <div className="field-pair">
      {severities.map((severity, i) => {
        const error = errors?.[i];
        const note = error || minimums ? id + severity : undefined;
        return <label key={severity}>{severity}
          <input inputMode="decimal" autoComplete="off" placeholder="0.00" maxLength={21} required
            name={names?.[i]} value={values[i]} aria-label={severity + " reward"}
            aria-invalid={error ? true : undefined} aria-describedby={note}
            onChange={event => onChange(i, event.target.value)}/>
          {error ? <small id={note} className="field-error">{error}</small> :
            minimums && <small id={note}>Public minimum {minimums[i]}</small>}
        </label>;
      })}
    </div>
  </fieldset>;
}

/** Rows for a facts list. These amounts are public. */
export function MinimumRows({ minimums }: { minimums: PerSeverity<string> }) {
  return severities.map((severity, i) => <div key={severity}>
    <dt>{severity} minimum</dt><dd>{minimums[i]} cUSDCMock</dd>
  </div>);
}
