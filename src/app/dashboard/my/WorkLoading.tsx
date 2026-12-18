"use client";
import { useSearchParams } from "next/navigation";
import { searchValues } from "@/lib/filter-values";
import { parseWorkFilters } from "@/lib/employee-work-filters";
import { WorkTitle, WorkColumns, WorkHeaders, WorkStatusBar, WorkResultSummary, WorkLegend } from "./WorkTableStructure";
import { WorkFilters } from "./WorkFilters";
import { WorkContext } from "./WorkContext";
import { AiCallStatus } from "./AiCallStatus";
import { IconClipboard } from "../icons";
import { useDashboardUI } from "../DashboardUI";

import { EmployeePerspective } from "./EmployeePerspective";
function Placeholder({ width = "70%", height = 10, className = "" }: { width?: number | string; height?: number; className?: string }) {
  return <span className={`skeleton ${className}`} style={{ width, height }} />;
}

function LoadingWork() {
  const params = useSearchParams();
  const filters = parseWorkFilters(searchValues(new URLSearchParams(params)));
  const { isAdmin, requestedEmployee } = useDashboardUI();
  if (!requestedEmployee) delete filters.employee;
  const employeeView = !!filters.employee;
  const sections = [["record", "Listings to call"], ["call", "AI calls to follow up"]].filter(([entity]) => !filters.type || filters.type === entity);
  return <>
    {employeeView && <div className="employee-work-status sheet-save-status is-idle"><Placeholder width={110} /></div>}
    <WorkTitle />
    {isAdmin && <EmployeePerspective employees={[]} filters={filters} loading />}
    <WorkStatusBar filters={filters} employeeName={filters.employee} loading />
    <WorkFilters filters={filters} loading />
    <WorkResultSummary filters={filters} loading />
    <WorkLegend employeeView={employeeView} />
    <div className="stacked work-content">
      {sections.map(([,title]) => <section className="worklist" key={title}>
        <h2 className="section-head">{title}<span className="count"><Placeholder width={65} /></span></h2>
        <div className="gridwrap"><table className="sheet task-sheet loading-work">
          <WorkColumns /><WorkHeaders employeeView={employeeView} />
          <tbody>{Array.from({ length: 2 }, (_, row) => <tr className="skeleton-row" key={row}>
            <td className="rownum"><Placeholder width={10} /></td>
            <td className="who">
              <div className="work-person-heading">
                <span className="who-name"><Placeholder width="75%" height={14} /></span>
                <button type="button" className="btn-row details-trigger" disabled>Details</button>
              </div>
              <WorkContext loading />
              {row === 0 && <div className="work-assignment-note">
                <span className="work-note-label"><IconClipboard size={12} />Assigner&apos;s note</span>
                <div className="brief"><Placeholder width="90%" height={13} /></div>
              </div>}
              <div className="work-assigned-meta"><Placeholder width="55%" height={13} /><Placeholder width={35} /></div>
            </td>
            <td className="work-phone"><Placeholder width="90%" /><AiCallStatus loading /></td>
            <td className="edit-cell edit-first"><Placeholder width="100%" height={31} /></td>
            <td className="edit-cell notes-cell"><Placeholder width="100%" height={58} /></td>
            <td className="edit-cell center"><Placeholder width={48} height={14} /></td>
            <td className="edit-cell"><Placeholder width="100%" height={31} /></td>
            <td className="edit-cell"><Placeholder width="100%" height={28} /></td>
          </tr>)}</tbody>
        </table></div>
      </section>)}
    </div>
  </>;
}

export function WorkLoading() {
  return <><span className="sr-only" role="status">Loading My Work…</span>
    <div className="loading-page" data-loading-view="my" aria-hidden="true" inert>
      <LoadingWork/>
    </div></>;
}
