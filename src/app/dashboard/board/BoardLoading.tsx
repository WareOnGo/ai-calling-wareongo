"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { parseBoardFilters } from "@/lib/board-filters";
import { STAGES } from "@/lib/board-stages";
import { searchValues } from "@/lib/filter-values";
import { useDashboardUI } from "../DashboardUI";
import { Skeleton } from "../LoadingParts";
import { BoardFilters } from "./BoardFilters";
import { BoardEmployeePerspective } from "./BoardEmployeePerspective";
import { BoardHeader } from "./BoardHeader";

export function BoardLoading() {
  const { isAdmin, requestedEmployee } = useDashboardUI();
  const funnel = usePathname() === "/dashboard/board/funnel";
  const params = useSearchParams();
  const filters = parseBoardFilters(searchValues(new URLSearchParams(params)), { isAdmin: funnel && isAdmin });
  if (funnel) delete filters.q;
  else if (requestedEmployee) filters.employee = requestedEmployee;
  const view = funnel ? "funnel" : "board";
  return <>
    <span className="sr-only" role="status">Loading the {view}…</span>
    <div className={funnel ? "loading-page" : "loading-page board-loading"} data-loading-view={view} aria-hidden="true" inert>
      <BoardHeader view={view} isAdmin={isAdmin} employee={filters.employee} loading status={!funnel && <Skeleton width={46} />} />
      {!funnel && isAdmin && <BoardEmployeePerspective filters={filters} employees={[]} loading />}
      <BoardFilters applied={filters} options={{ cities: [], regions: [], assigners: [], assignees: [], batches: [] }}
        action={funnel ? "/dashboard/board/funnel" : "/dashboard/board"} showAssignee={funnel} search={!funnel} />
      {funnel ? <FunnelSkeleton /> : <BoardColumns />}
    </div>
  </>;
}

function BoardColumns() {
  return <div className="board-body"><div className="board-scroller"><div className="board-columns">
    {STAGES.map(stage => <section key={stage.slug} className="board-column" data-stage={stage.slug}>
      <div className="board-column-head">
        <h2><span className="board-code">{stage.code}</span> {stage.label}</h2>
        <span className="board-column-count"><Skeleton width={10} /></span>
      </div>
      <p className="board-column-hint">{stage.hint}</p>
      <ol className="board-cards">{["65%", "52%", "73%"].map(width => <li key={width}>
        <div className="board-card">
          <strong className="board-card-name"><Skeleton width={width} /></strong>
          <span className="board-card-phone"><Skeleton width={105} /></span>
          <span className="board-card-meta"><Skeleton width="42%" /></span>
        </div>
      </li>)}</ol>
    </section>)}
  </div></div></div>;
}

function FunnelSkeleton() {
  const metrics = [
    ["Total leads", "One per caller and phone"],
    ["Reached warehouse ID", null],
    ["Warehouse IDs created", "Each ID counted once"],
    ["Awaiting details", "Confirmed available; follow up"],
  ];
  return <div className="funnel-page">
    <dl className="funnel-kpis">{metrics.map(([label, note]) => <div key={label} className="funnel-kpi">
      <dt>{label}</dt><dd><Skeleton width={40} /></dd>
      <dd className="funnel-kpi-note">{note ?? <Skeleton width={60} />}</dd>
    </div>)}</dl>
    <div className="funnel-table-wrap">
      <table className="funnel-table">
        <thead><tr>
          <th>Caller</th>
          {STAGES.map(stage => <th key={stage.slug} className="num" data-stage={stage.slug}><span className="board-code">{stage.code}</span> {stage.short}</th>)}
          <th className="num">Leads</th><th className="num">To warehouse</th><th className="num">Warehouse IDs</th><th>Funnel mix</th>
        </tr></thead>
        <tbody>{[0, 1, 2].map(row => <FunnelRow key={row} />)}</tbody>
        <tfoot><FunnelRow total /></tfoot>
      </table>
    </div>
    <p className="funnel-note">Credit for a warehouse ID goes to the caller whose lead reached stage 4.</p>
  </div>;
}

function FunnelRow({ total = false }: { total?: boolean }) {
  return <tr>
    <th scope="row">{total ? "All callers" : <Skeleton width={60} />}</th>
    {STAGES.map(stage => <td className="num" key={stage.slug}><Skeleton width={16} /></td>)}
    {[24, 36, 24].map((width, i) => <td className="num" key={i}><Skeleton width={width} /></td>)}
    <td><span className="funnel-mix skeleton" /></td>
  </tr>;
}
