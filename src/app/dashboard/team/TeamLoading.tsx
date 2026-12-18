"use client";

import { useSearchParams } from "next/navigation";
import { teamDates } from "@/lib/team-dates";
import { TeamDateRange } from "./TeamDateRange";
import { TeamOverview } from "./TeamOverview";
import { FiltersToggle } from "../FiltersToggle";
import { IconPlus } from "../icons";
import { Skeleton } from "../LoadingParts";
import { TeamHeader } from "./TeamHeader";
import { TeamAccessNote } from "./TeamStructure";

export function TeamLoading({ view = "performance" }: { view?: "performance" | "access" }) {
  const access = view === "access";
  return <>
    <span className="sr-only" role="status">Loading {access ? "access control" : "team performance"}…</span>
    <div className="loading-page" data-loading-view={access ? "team-access" : "team"} aria-hidden="true" inert>
      <TeamHeader view={view} loading />
      <div className={access ? "team-page team-access-page" : "team-page"}>
        {access ? <AccessSkeleton /> : <ReportSkeleton />}
      </div>
    </div>
  </>;
}

function ReportSkeleton() {
  const params = useSearchParams();
  const dates = teamDates();
  const allTime = params.get("range") === "all";
  const access = params.get("access");
  const channel = params.get("activity_channel") || "all";
  return <section className="team-report">
    <TeamDateRange loading dates={dates} filters={{
      range: allTime ? "all" : undefined,
      date_from: allTime ? undefined : params.get("date_from") || dates.week,
      date_to: allTime ? undefined : params.get("date_to") || dates.today,
      person: params.get("person") || undefined,
      access: access === "active" || access === "removed" ? access : undefined,
    }} activity={{ activity_channel: channel }} />
    <TeamOverview channel={channel} />
    <div className="team-data-note">
      <span>Callyzer <Skeleton width={80} /></span>
      <span>Automatic calls cover linked callers only; device uploads may have gaps.</span>
      <a>Manage caller links</a>
    </div>
    <section className="team-callers">
      <div className="team-section-heading">
        <div><h2>Caller overview</h2><p>Calls and outcomes by caller. Select a call count for history.</p></div>
        <a>Review completion quality</a>
      </div>
      <div className="team-report-grid">
        <table className="sheet team-caller-table">
          <thead><tr>
            <th>Caller</th><th>Calls<span>Callyzer</span></th><th>Connected<span>Callyzer</span></th>
            <th>Talk time<span>Callyzer</span></th>
            <th className="team-outcome-start">Available found<span>Recorded outcome</span></th>
            <th>Onboarded<span>Recorded outcome</span></th>
          </tr></thead>
          <tbody>{[0, 1, 2, 3].map(row => <tr key={row}>
            <th scope="row"><span className="team-caller-name"><Skeleton width={130} /></span>
              <details className="team-caller-coverage"><summary><span className="callyzer-status"><Skeleton width={70} /></span></summary></details></th>
            {[32, 40, 60, 30, 30].map((width, col) =>
              <td key={col} className={col === 3 ? "team-number team-outcome-start" : "team-number"}><Skeleton width={width} /></td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </section>
  </section>;
}

function AccessSkeleton() {
  const groups = [
    ["Admins", "Full access — can assign work and manage this list."],
    ["Employees", "See only the work assigned to them."],
    ["No access", "Cannot sign in. Their past work is kept."],
  ];
  return <div className="team">
    <div className="team-access-toolbar">
      <TeamAccessNote />
      <button className="btn-primary add-trigger" disabled><IconPlus size={15} /> Add someone</button>
    </div>
    <div className="filterbar records-toolbar team-directory-tools">
      <div className="toolbar-search">
        <div className="search"><input type="search" disabled placeholder="Search by name or email…" /></div>
        <FiltersToggle count={0} disabled /><button className="btn apply-button" disabled>Apply</button>
      </div>
      <div className="toolbar-actions"><span><Skeleton width={140} /></span></div>
    </div>
    {groups.map(([title, hint]) => <section className="people-group" key={title}>
      <h2 className="group-head">{title} <span className="count"><Skeleton width={10} /></span><span className="group-hint">{hint}</span></h2>
      <ul className="people">{Array.from({ length: title === "Employees" ? 3 : 1 }, (_, index) =>
        <li className="person" key={index}>
          <span className="avatar skeleton" />
          <span className="person-id">
            <span className="person-name"><Skeleton width={120} /></span>
            <span className="person-email"><Skeleton width={150} /></span>
          </span>
          <span className="person-load"><span><Skeleton width={80} /></span></span>
          <span className="person-role"><Skeleton width="100%" height={38} /></span>
          <span className="switch"><span className="switch-track" /><Skeleton width={55} /></span>
          <details className="person-callyzer"><summary><Skeleton width={150} /></summary></details>
        </li>)}</ul>
    </section>)}
  </div>;
}
