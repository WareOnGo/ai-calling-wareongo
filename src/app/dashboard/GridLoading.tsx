"use client";
import { searchValues, filterValues, type SearchValues } from "@/lib/filter-values";

import { RecordSheet } from "./RecordSheet";
import { useSheetColumns } from "./useSheetColumns";
import { useSearchParams } from "next/navigation";
import { useDashboardUI } from "./DashboardUI";
import { LoadingFreshness, Skeleton } from "./LoadingParts";
import { HubCards } from "./HubCards";
import { WorkLoading } from "./my/WorkLoading";
import { ContactCardSkeleton } from "./ContactCard";
import { TeamLoading } from "./team/TeamLoading";
import { AiReviewNotice } from "./GridNotices";
import { WalletBalance } from "./WalletBalance";
import { RecordsHeader } from "./RecordsHeader";
import { RecordsPagination } from "./RecordsPagination";
import { AssignmentHeaders, AssignmentStats, AssignmentSummary } from "./assignments/AssignmentStructure";
import { AssignmentFilters } from "./assignments/AssignmentFilters";
import { AssigneeCardSkeleton } from "./assignments/AssigneeCard";
import { FILTER_LABELS, filterLabel, filterValue } from "./filter-labels";
import { ASSIGNMENT_COLUMNS, sheetColumns, type SheetView } from "./sheet-columns";
import { IconClipboard, IconDataset, IconDownload, IconFilter, IconPhone, IconPhoneOutgoing, IconUsers } from "./icons";

type View = SheetView | "my" | "team" | "home";
const TITLES = { calls: "AI Calls", raw: "Raw Dataset", my: "My Work", team: "Team", assignments: "Assignments", home: "Dashboard" };

function LoadingTitle({ view }: { view: SheetView }) {
  const Icon = view === "calls" ? IconPhone : view === "raw" ? IconDataset : IconClipboard;
  return <RecordsHeader title={TITLES[view]} icon={<Icon size={18} />}
    meta={view === "raw" ? <WalletBalance placeholder compact /> : view === "calls" ? <AiReviewNotice count="…" /> : undefined}
    actions={<>{view === "raw" && <button type="button" className="btn-row" disabled>Recent batches</button>}<LoadingFreshness /></>} />;
}

function activeFilters(applied: SearchValues) {
  return Object.entries(applied).flatMap(([key, values]) =>
    FILTER_LABELS[key] ? filterValues(values).map(value => [key, value] as const) : []);
}

function LoadingTags({ view, active }: { view: SheetView; active: ReturnType<typeof activeFilters> }) {
  if (!active.length) return null;
  return <div className="applied-filters">
    {active.map(([key, value]) => <button type="button" className="filter-tag" key={`${key}:${value}`} disabled>
      {filterLabel(key, `/dashboard/${view}`)}: {filterValue(key, value)}<span>×</span>
    </button>)}
    <button type="button" className="btn-text" disabled>Clear filters</button>
    <span className="muted" />
  </div>;
}

function LoadingFilters({ view, admin }: { view: "calls" | "raw"; admin: boolean }) {
  const params = useSearchParams();
  const active = activeFilters(searchValues(new URLSearchParams(params)));
  const count = new Set(active.filter(([key]) => key !== "q").map(([key])=>key)).size;
  return <>
    <div className={`filterbar records-toolbar${active.length ? " has-filters" : ""}`}>
      <div className="toolbar-search">
      <div className="search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
        <input disabled value={params.get("q") || ""} placeholder={`Search ${view === "raw" ? "records" : view}…`} />
      </div>
      <button type="button" className={`filters-toggle${count ? " active" : ""}`} disabled><IconFilter size={15} />Filters{count > 0 && <span className="fbadge">{count}</span>}</button>
      <button type="button" className="btn apply-button" disabled>Apply</button>
      <a className="btn-text toolbar-reset">Reset</a>
      </div>
      <div className="toolbar-view">
      <details className="column-menu"><summary>Columns</summary></details>
      <details className="column-menu views-menu"><summary>Views</summary></details>
      </div>
      <div className="toolbar-actions">
      <button type="button" className="btn-export" disabled><IconDownload size={15} />Export CSV</button>
      {admin && <button type="button" className="btn-assign" disabled><IconUsers size={15} />Assign</button>}
      {view === "raw" && <button type="button" className="btn-export btn-dispatch" disabled><IconPhoneOutgoing size={15} />Queue for calling</button>}
      </div>
    </div>
    <LoadingTags view={view} active={active} />
  </>;
}

function LoadingPager() {
  return <RecordsPagination page={1} pages={1} total={0} pageSize={50} applied={{}} empty="Loading results…"/>;
}

function LoadingSheet({ view, admin }: { view: "calls" | "raw"; admin: boolean }) {
  useSheetColumns(view, admin);
  const labels = sheetColumns(view, admin).map(col => col.name);
  function columnClass(label: string) {
    if (label === "Row") return "rowgutter";
    if (label === "Select") return "selcol";
  }
  return <div className="gridwrap">
    <RecordSheet view={view} admin={admin} loading>
      <thead><tr className="colheads">{labels.map(label => <th key={label} className={columnClass(label)} data-column={label}>
        {label === "Row" ? null : label === "Select" ? <input type="checkbox" className="selall" disabled /> : label}
      </th>)}</tr></thead>
      <tbody>{Array.from({ length: 10 }, (_, row) => <tr className="skeleton-row" key={row}>
        {labels.map((label, index) => <td key={label} className={label === "Row" ? "rownum" : columnClass(label) || cellClass(label)}>
          <CellSkeleton label={label} view={view} index={row + index} />
        </td>)}
      </tr>)}</tbody>
    </RecordSheet>
  </div>;
}

function cellClass(label: string) {
  if (label === "Sqft" || label === "Built-up sqft" || label === "Carpet sqft" || label === "Rent") return "numeric-cell";
  if (label === "Manual calls" || label === "AI attempts") return "record-history";
  if (label === "Assignee") return "assignment-person";
  if (label === "Actions") return "actions";
}

function CellSkeleton({ label, view, index }: { label: string; view: SheetView; index: number }) {
  switch (label) {
    case "Select": return <input type="checkbox" className="rowsel" disabled />;
    case "Contact": return <ContactCardSkeleton metadataWidth={view === "calls" ? 185 : undefined} />;
    case "Assignee": return <AssigneeCardSkeleton />;
    case "Status":
    case "AI result": return <Skeleton width={54} height={19} />;
    case "Actions": return <span className="btn-row"><Skeleton width={46} /></span>;
    case "Manual result":
      if (view === "assignments") return <div className="manual-result-card">
        <div className="manual-result-summary">
          <div className="manual-result-heading"><Skeleton width={76} /></div>
          <span className="manual-result-log"><Skeleton width="75%" /></span>
        </div>
        <span className="manual-result-history">Call history</span>
      </div>;
      return <><Skeleton width={90} /><br /><span className="btn-row">Manual history</span></>;
    case "Manual calls": return <><div><Skeleton width={90} /></div><span className="btn-row">Manual calls</span></>;
    default: return <Skeleton width={`${50 + (index % 3) * 15}%`} />;
  }
}

function LoadingAssignments() {
  const params = useSearchParams();
  const applied = searchValues(new URLSearchParams(params));
  useSheetColumns("assignments", true);
  return <>
    <AssignmentStats applied={applied} assignee={applied.assignee} state={applied.state} loading />
    <AssignmentFilters applied={applied} loading />
    <LoadingTags view="assignments" active={activeFilters(applied)} />
    {applied.comparison === "mismatch" && <p className="mismatch-context">Manual and AI results disagree for the same assigned AI call. Shared-phone listing context and missing results are excluded.</p>}
    <AssignmentSummary><Skeleton width={135} /></AssignmentSummary>
    <div className="gridwrap"><RecordSheet view="assignments" loading>
      <AssignmentHeaders />
      <tbody>{Array.from({ length: 10 }, (_, row) => <tr className="skeleton-row" key={row}>
        <td className="selcol"><input type="checkbox" className="rowsel" disabled /></td>
        {ASSIGNMENT_COLUMNS.map((label, index) =>
          <td key={label} className={cellClass(label)}>
            <CellSkeleton label={label} view="assignments" index={row + index} />
          </td>)}
      </tr>)}</tbody>
    </RecordSheet></div>
    <LoadingPager />
  </>;
}

export function GridLoading({ view }: { view: View }) {
  const { isAdmin } = useDashboardUI();
  if (view === "my") return <WorkLoading/>;
  if (view === "team") return <TeamLoading/>;
  return <>
    <span className="sr-only" role="status">Loading {TITLES[view]}…</span>
    <div className="loading-page" data-loading-view={view} aria-hidden="true" inert>
      {view === "home" ? <HubCards isAdmin={isAdmin} loading /> : <>
        <LoadingTitle view={view} />
        {view === "assignments" ? <LoadingAssignments /> : <>
          <LoadingFilters view={view} admin={isAdmin} />
          {(view === "raw" || isAdmin) && <div className="selection-summary">Select rows for bulk actions</div>}
          <LoadingSheet view={view} admin={isAdmin} />
          <LoadingPager />
        </>}
      </>}
    </div>
  </>;
}
