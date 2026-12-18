import Link from "next/link";
import type { ReactNode } from "react";
import { RecordsHeader } from "../RecordsHeader";
import { LoadingFreshness } from "../LoadingParts";
import { Freshness } from "../DashboardUI";
import { boardHref } from "@/lib/board-filters";

/** Board and Funnel share a header; only admins get the Funnel tab. */
export function BoardHeader({ view, isAdmin, status, employee, loading = false, updatedAt = new Date().toISOString() }: { view: "board" | "funnel"; isAdmin: boolean; status?: ReactNode; employee?: string; loading?: boolean; updatedAt?: string }) {
  return <RecordsHeader title={view === "board" ? "Board" : "Funnel by caller"} status={status}
    tabs={isAdmin ? <nav className="team-nav" aria-label="Board pages">
      <Link href={boardHref({ employee })} aria-current={view === "board" ? "page" : undefined}>Board</Link>
      <Link href="/dashboard/board/funnel" aria-current={view === "funnel" ? "page" : undefined}>Funnel</Link>
    </nav> : undefined}
    actions={loading ? <LoadingFreshness /> : <Freshness updatedAt={updatedAt} />} />;
}
