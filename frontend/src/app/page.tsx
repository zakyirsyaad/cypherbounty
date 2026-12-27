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
        <p>A public payout can reveal how serious a bug is before the fix ships.
          Here the severity and the amount stay encrypted. The contract picks the reward
          from a table the customer sets when the program opens, and anyone can check
          on BSC Testnet that it was paid.</p>
        <div className={styles.actions}>
          <Link href="/programs" prefetch={false} className="btn">Explore bounties</Link>
          <HomeCreateLink/>
        </div>
      </div>
      <div className={styles.art}>
        <Image src="/escrow.png" alt="" fill sizes="(max-width: 760px) 135vw, (max-width: 1100px) 1200px, 1550px"
          loading="eager" fetchPriority="high" quality={90}/>
      </div>
    </section>
    <RolePreview/>
  </div>;
}
