import Link from "next/link";
import { Back } from "@/components/common";
import { Playground, AccessChecks } from "@/components/playground";
import styles from "../demo.module.css";

export const metadata = {
  title: "Privacy playground",
  description: "Choose a severity, see which reward the contract locks, compare what each role sees and inspect the local V3 decryption tests.",
};

export default function Page() {
  return <div className={styles.guide}>
    <Back href="/demo">Guided demo</Back>
    <h1>Privacy playground</h1>
    <p className={styles.subtitle}>Choose a severity and see which reward the contract locks. Every result was recorded
      from a local V3 contract test with synthetic values. No wallet, gas or live encryption.</p>
    <Playground/>
    <AccessChecks/>
    <div className={styles.more}>
      <Link href="/demo#receipts" className="link">Check testnet receipts</Link>
      <Link href="/programs" prefetch={false} className="btn secondary">Browse programs</Link>
    </div>
  </div>;
}
