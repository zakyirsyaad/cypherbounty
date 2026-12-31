import { type ReactNode } from "react";
import type { Login } from "@/lib/roles";
import styles from "@/app/overview.module.css";

const ink = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" } as const;
const legs = <path {...ink} strokeWidth="7" d="M36 50 21 42 15 29M32 67H9M37 84 22 92 16 105M84 50 99 42 105 29M88 67H111M83 84 98 92 104 105"/>;
/** Draws the left half and its mirror image. */
const Both = ({ children }: { children: ReactNode }) => <>{children}<g transform="matrix(-1 0 0 1 120 0)">{children}</g></>;

const beetles = {
  hush: <>
    <path {...ink} strokeWidth="8" d="M32 43 20 37 15 25M30 62H10M32 81 20 87 15 99M88 43 100 37 105 25M90 62H110M88 81 100 87 105 99"/>
    <path d="M53 20C40 20 30 33 30 51V73C30 91 40 104 53 104V69H67V104C80 104 90 91 90 73V51C90 33 80 20 67 20V55H53Z"/>
  </>,
  ladybird: <>
    {legs}
    <path d="M44 33C46 20 74 20 76 33Z"/>
    <Both>
      <path d="M57 37A33 33 0 0 0 57 103Z"/>
      <g className={styles.gap}><circle cx="44" cy="56" r="6"/><circle cx="36" cy="73" r="5"/><circle cx="48" cy="86" r="5"/></g>
    </Both>
  </>,
  longhorn: <>
    {legs}
    <Both>
      <path {...ink} strokeWidth="5" d="M54 24C46 2 24 0 10 14"/>
      <path d="M57 42C44 42 40 50 41 62L45 97C46 107 52 112 57 113Z"/>
    </Both>
    <path d="M46 37V27C46 14 74 14 74 27V37Z"/>
  </>,
  stag: <>
    {legs}
    <Both>
      <path {...ink} strokeWidth="7" d="M50 27C32 20 34 3 49 5"/>
      <path d="M57 45C41 45 35 55 35 71C35 93 46 107 57 109Z"/>
    </Both>
    <path d="M42 40V32C42 22 78 22 78 32V40Z"/>
  </>,
  shield: <>
    {legs}
    <path d="M48 26C48 13 72 13 72 26Z"/>
    <path d="M38 31H82L60 62Z"/>
    <Both><path d="M32 33 57 68V107C36 97 26 66 28 40Z"/></Both>
  </>,
  striped: <>
    {legs}
    <path d="M43 34C45 20 75 20 77 34Z"/>
    <Both>
      <path d="M57 38C40 38 32 50 32 69C32 90 42 104 57 106Z"/>
      <path className={styles.gapLine} d="M48 46C44 58 44 84 48 97M39 54C37 64 37 78 39 88"/>
    </Both>
  </>,
};
export type Species = keyof typeof beetles;

// Collectors pin a beetle through its right wing case.
const pins: Record<Species, [number, number]> = {
  hush: [77, 50], ladybird: [70, 71], longhorn: [71, 62], stag: [74, 66], shield: [75, 68], striped: [77, 68],
};

export function Beetle({ kind, x, y, size }: { kind: Species; x: number; y: number; size: number }) {
  return <g transform={"translate(" + x + " " + y + ") scale(" + size / 120 + ")"}>
    <g className={styles.beetle}>{beetles[kind]}</g>
    <circle className={styles.pin} cx={pins[kind][0]} cy={pins[kind][1]} r="4.5"/>
  </g>;
}

const species = ["longhorn", "ladybird", "stag", "shield", "striped"] as const;
/** Each program keeps the same beetle everywhere. The escrow address decides which one. */
export function Specimen({ address, size }: { address: string; size?: number }) {
  const kind = species[parseInt(address.slice(-3), 16) % species.length];
  return <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" fill="currentColor">
    <Beetle kind={kind} x={0} y={0} size={120}/>
  </svg>;
}

const roles: Record<Login, Species> = { researcher: "longhorn", customer: "shield", triager: "stag" };
export function RoleSpecimen({ role, size }: { role: Login; size: number }) {
  return <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" fill="currentColor">
    <Beetle kind={roles[role]} x={0} y={0} size={120}/>
  </svg>;
}

type Cell = { kind: Species; x: number; y: number; w: number; h: number };
const cells: Cell[] = [
  { kind: "hush", x: 0, y: 0, w: 520, h: 540 },
  { kind: "longhorn", x: 520, y: 0, w: 260, h: 270 },
  { kind: "ladybird", x: 520, y: 270, w: 260, h: 270 },
  { kind: "stag", x: 0, y: 540, w: 260, h: 270 },
  { kind: "shield", x: 260, y: 540, w: 260, h: 270 },
  { kind: "striped", x: 520, y: 540, w: 260, h: 270 },
  { kind: "shield", x: 780, y: 0, w: 260, h: 270 },
  { kind: "striped", x: 780, y: 270, w: 260, h: 270 },
  { kind: "ladybird", x: 780, y: 540, w: 260, h: 270 },
];

/** An open drawer of pinned reports. It runs off the right and bottom edges of its frame. */
export function Drawer() {
  return <svg className={styles.drawer} viewBox="0 0 900 760" preserveAspectRatio="xMinYMin slice" aria-hidden="true" fill="currentColor">
    <path className={styles.tray} d="M1 800V-4H1040M520 0V810M780 0V810M260 540V810M0 540H1040M520 270H1040"/>
    {cells.map(({ kind, x, y, w, h }, i) => {
      const size = w * .68, unit = w / 260;
      return <g key={i} className={styles.specimen} style={{ "--i": i } as React.CSSProperties}>
        <Beetle kind={kind} x={x + (w - size) / 2} y={y + h * .08} size={size}/>
        <g transform={"translate(" + (x + 20 * unit) + " " + (y + h - 56 * unit) + ") scale(" + unit + ")"}>
          <rect className={styles.paper} width="124" height="40" rx="3"/>
          <rect className={styles.bar} x="9" y="9" width="74" height="10" rx="2"/>
          <rect className={styles.line} x="9" y="26" width="46" height="4" rx="2"/>
        </g>
      </g>;
    })}
  </svg>;
}
