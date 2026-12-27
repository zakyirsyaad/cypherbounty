import Image from "next/image";
import Link from "next/link";
import { HomeCreateLink } from "@/components/public-actions";
import { RolePreview } from "@/components/role-preview";
import styles from "./overview.module.css";

export default function Home() {
  return <div className={styles.overview}>
    <section className={styles.hero} aria-labelledby="pitch">
      <div className={styles.intro}>
        <h1 id="pitch">Bug bounties with <span>private payouts.</span></h1>
        <p>Locking a reward before the fix protects the researcher. Doing it in public tells
          attackers how serious the bug is. CipherBounty encrypts the severity and the amount
          with Zama FHE, and the contract still picks the reward and locks it. Anyone can check
          on BSC Testnet that it was paid.</p>
        <div className={styles.actions}>
          <Link href="/demo" className="btn">Try the guided demo</Link>
          <span className={styles.compact}>
            <Link href="/programs" prefetch={false} className="btn secondary">Explore bounties</Link>
            <HomeCreateLink/>
          </span>
        </div>
      </div>
      <div className={styles.art}>
        <Image src="/escrow.png" alt="" fill sizes="(max-width: 760px) 135vw, (max-width: 1100px) 1200px, 1550px"
          loading="eager" fetchPriority="high" quality={90}/>
      </div>
    </section>
    <RolePreview/>
    <section className={styles.why} aria-labelledby="why">
      <h2 id="why">Why lock an encrypted reward?</h2>
      <div>
        <h3>Why not pay after the fix?</h3>
        <p>The researcher would have to trust the customer. Here the contract locks the reward when the triager
          sets the severity, if the balance covers it. The triager can then tell the customer what to fix.</p>
      </div>
      <div>
        <h3>What would a public amount give away?</h3>
        <p>Everyone can already see that a reward was authorized and which wallet it is for.
          A public amount would add how serious the open bug is.</p>
      </div>
      <div>
        <h3>Why hide the reward table too?</h3>
        <p>A researcher who converts a payout to the ordinary token makes the amount public. With a public table,
          that amount would give away the exact severity. The public only sees a minimum for each severity and one maximum.</p>
      </div>
    </section>
  </div>;
}
