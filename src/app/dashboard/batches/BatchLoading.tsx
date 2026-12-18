"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { AI_CARDS, MANUAL_CARDS, MANUAL_METRIC_DESCRIPTIONS } from "@/lib/batch-metrics";
import { firstValue, searchValues, type SearchValues } from "@/lib/filter-values";
import { BatchFilters } from "./BatchFilters";
import { BatchMetrics } from "./BatchMetrics";
import { BatchMemberFilters } from "./BatchMemberFilters";
import { RecordsHeader } from "../RecordsHeader";
import { RecordsPagination } from "../RecordsPagination";
import { WalletBalance } from "../WalletBalance";
import { ContactCardSkeleton } from "../ContactCard";
import { LoadingFreshness, Skeleton } from "../LoadingParts";

type Kind = "ai" | "manual";

export function BatchLoading() {
  const path = usePathname();
  const search = useSearchParams();
  const [, , , segment, id] = path.split("/");
  const kind = (segment || search.get("kind")) === "manual" ? "manual" : "ai";
  const manual = kind === "manual";
  const applied = searchValues(new URLSearchParams(search));
  const title = !id ? "Batches" : id === "legacy" ? "Legacy / no recorded batch" : `${manual ? "Manual" : "AI"} batch ${id.slice(0, 8)}`;
  return <>
    <span className="sr-only" role="status">Loading {id ? "batch details" : "batches"}…</span>
    <div className="loading-page" data-loading-view={id ? "batch-detail" : "batches"} aria-hidden="true" inert>
      {id && <div className="batch-breadcrumb"><a>← Back to {manual ? "manual" : "AI"} batches</a></div>}
      <RecordsHeader title={title}
        meta={id ? <p className="batch-lead">{id === "legacy" ? "These assignments predate recorded batch membership." :
          <><Skeleton width={manual ? 110 : 60} /> · Created <Skeleton width={135} /> IST</>}</p> : !manual && <WalletBalance compact placeholder />}
        actions={<>
          {id && <span className="pill batch-status"><Skeleton width={manual ? 40 : 64} /></span>}
          <span className="batch-live">Live updates · every 30s</span>
          {!id && <LoadingFreshness />}
        </>}
        tabs={!id && <nav className="batch-tabs">
          <a aria-current={!manual ? "page" : undefined}>AI batches</a>
          <a aria-current={manual ? "page" : undefined}>Manual batches</a>
        </nav>} />
      {id ? <DetailSkeleton path={path} kind={kind} applied={applied} /> : <CatalogSkeleton kind={kind} applied={applied} />}
      <RecordsPagination page={1} pages={1} total={0} pageSize={id ? 50 : 25} applied={{}} empty="Loading results…" />
    </div>
  </>;
}

function CatalogSkeleton({ kind, applied }: { kind: Kind; applied: SearchValues }) {
  const manual = kind === "manual";
  const facts = manual ? ["Created", "Created by", "Callers"] : ["Created", "Scheduled", "Created by"];
  return <>
    <BatchFilters applied={applied} kind={kind} people={[]} />
    <div className="batch-results-heading">
      <span><Skeleton width="1ch" /> matching {manual ? "manual" : "AI"} batches <small>Dates use IST</small></span>
      <a>Export batch list</a>
    </div>
    {manual && <p className="batch-legacy"><a>Legacy / no recorded batch (<Skeleton width={24} /> assignments)</a></p>}
    <div className="batch-catalog">{Array.from({ length: 6 }, (_, index) =>
      <article className="batch-card" key={index}>
        <div className="batch-card-heading">
          <h2>{manual ? "Manual" : "AI"} batch <Skeleton width={76} /></h2>
          <span className="pill batch-status"><Skeleton width={52} /></span>
        </div>
        <p className="batch-card-context"><Skeleton width={100} /></p>
        <div className="batch-card-progress"><span><Skeleton width="65%" /></span><Skeleton width="100%" height={5} /></div>
        <dl className="batch-card-facts">{facts.map(label =>
          <div key={label}><dt>{label}</dt><dd><Skeleton width="75%" /></dd></div>)}</dl>
        <div className="batch-card-foot"><span><Skeleton width={110} /></span><a>View {manual ? "records" : "contacts"} →</a></div>
      </article>)}</div>
  </>;
}

function DetailSkeleton({ path, kind, applied }: { path: string; kind: Kind; applied: SearchValues }) {
  const manual = kind === "manual";
  const metric = firstValue(applied.metric) || "all";
  const cards = manual ? MANUAL_CARDS : AI_CARDS;
  return <>
    <div className="batch-detail-tools">
      <details className="batch-metadata"><summary>Batch information</summary></details>
      {!manual && <span className="btn-text batch-tool-placeholder"><Skeleton width="100%" /></span>}
    </div>
    <BatchMetrics kind={kind} metric={metric} path={path} applied={applied} />
    <div className="batch-context-row">
      <span><strong><Skeleton width="1ch" /></strong> {manual ? "recorded manual" : "known provider"} attempts across this batch</span>
      <details><summary>How counts work</summary></details>
      {!manual && <WalletBalance compact placeholder />}
    </div>
    <BatchMemberFilters path={path} applied={applied} kind={kind} options={{ states: [], callers: [], owners: [] }} />
    <div className="batch-results-heading"><div>
      <h2>{cards.find(([key]) => key === metric)?.[1]} <span><Skeleton width={18} /> matching {manual ? "records" : "contacts"}</span></h2>
      {manual && metric !== "all" && <p className="batch-metric-description">{MANUAL_METRIC_DESCRIPTIONS[metric]}</p>}
    </div></div>
    <div className={manual ? "gridwrap batch-grid batch-manual-grid" : "gridwrap batch-grid"}>
      <table className="sheet">
        <thead><tr className="colheads"><th>Contact</th>{manual ? <>
          <th className="batch-caller">Caller</th><th className="batch-assignment-status">Assignment status</th>
          <th>Manual result</th><th className="batch-caller-notes">Caller notes</th><th className="batch-call-activity">Call activity</th>
        </> : <><th>Call status</th><th>AI result</th><th>Recorded attempts</th></>}</tr></thead>
        <tbody>{Array.from({ length: 6 }, (_, row) => <tr key={row}>
          <td><ContactCardSkeleton metadataWidth={84} /></td>
          {manual ? <>
            <td className="batch-caller">
              <Skeleton width={78} />
              <span className="batch-contact-city"><Skeleton width={72} /> <Skeleton width={68} /> <Skeleton width={58} /></span>
              <span className="batch-contact-city"><Skeleton width={54} /> <Skeleton width={70} /></span>
            </td>
            <td className="batch-assignment-status"><Skeleton width={70} height={20} /></td>
            <td><Skeleton width={72} /></td>
            <td className="batch-caller-notes"><Skeleton width="85%" /></td>
            <td className="batch-call-activity">
              <span><Skeleton width={44} /> <Skeleton width={42} /> <Skeleton width={59} /></span>
              <span className="batch-contact-city"><Skeleton width={75} /></span>
              <button type="button" className="btn-row details-trigger" disabled>Call history</button>
            </td>
          </> : <><td><Skeleton width={84} /></td><td><Skeleton width={68} height={18} /></td><td><Skeleton width={32} /></td></>}
        </tr>)}</tbody>
      </table>
    </div>
  </>;
}
