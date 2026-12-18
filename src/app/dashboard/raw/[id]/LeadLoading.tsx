import { Skeleton } from "../../LoadingParts";
import styles from "./record.module.css";

export function LeadLoading() {
  return <>
    <span className="sr-only" role="status">Loading lead details…</span>
    <main className={styles.page} data-loading-view="lead" aria-hidden="true" inert>
      <div className={styles.toolbar}><a>← Raw Dataset</a><span>CRM lead record</span></div>
      <header className={styles.identity}>
        <div>
          <p className={styles.eyebrow}>WareOnGo · Lead details</p>
          <h1><Skeleton width="7em" /></h1>
          <p className={styles.phone}><Skeleton width="8em" /></p>
        </div>
        <button disabled className="btn-row">View activity</button>
      </header>
      <div className={styles.grid}>
        <section className={styles.card}>
          <h2>CRM lead details</h2>
          <dl className={styles.facts}>
            {["CRM imported on", "Contact name", "Lead phone number", "Location"].map((label, i) =>
              <div className={i === 0 ? styles.highlight : styles.wide} key={label}>
                <dt>{label}</dt><dd><Skeleton width={i === 0 ? 210 : 145} /></dd>
              </div>)}
          </dl>
        </section>
        <section className={styles.card}>
          <h2>Latest linked call</h2>
          <dl className={styles.facts}>
            {[0, 1, 2, 3].map(i => <div className={i === 0 ? styles.highlight : styles.wide} key={i}>
              <dt><Skeleton width={110} /></dt><dd><Skeleton width={i === 2 ? 185 : 135} /></dd>
            </div>)}
          </dl>
        </section>
        <section className={`${styles.card} ${styles.property}`}>
          <h2>Property details</h2>
          <dl className={styles.facts}>
            {["Location", "Listed area", "Listing status"].map(label =>
              <div key={label}><dt>{label}</dt><dd><Skeleton width={110} /></dd></div>)}
          </dl>
        </section>
      </div>
      <footer className={styles.footer}><span><Skeleton width={300} /></span></footer>
    </main>
  </>;
}
