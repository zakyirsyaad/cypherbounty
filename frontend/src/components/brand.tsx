const body = "M53 20C40 20 30 33 30 51V73C30 91 40 104 53 104V69H67V104C80 104 90 91 90 73V51C90 33 80 20 67 20V55H53Z";
const legs = "M32 43 20 37 15 25M30 62H10M32 81 20 87 15 99M88 43 100 37 105 25M90 62H110M88 81 100 87 105 99";
const smallBody = "M14 3C10 3 8 6 8 10V22C8 26 10 29 14 29V18H18V29C22 29 24 26 24 22V10C24 6 22 3 18 3V14H14Z";
const smallLegs = "M9 9.5H3M9 16H2M9 22.5H3M23 9.5H29M23 16H30M23 22.5H29";

/** The beetle that is also an H. Below 32 px, `small` keeps the legs readable. */
export function BrandMark({ size, small = false }: { size: number; small?: boolean }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox={small ? "0 0 32 32" : "0 0 120 120"} fill="currentColor">
    <path d={small ? smallBody : body}/>
    <path d={small ? smallLegs : legs} fill="none" stroke="currentColor" strokeWidth={small ? 3 : 8}
      strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}

/** Covers a value that is private or not revealed yet. The fixed width keeps the length of the value private too. */
export function HushBar({ children = "Private" }: { children?: string }) {
  return <span className="hush">{children}</span>;
}
