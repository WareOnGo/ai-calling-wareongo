import Link from "next/link";
import { AI_CARDS, MANUAL_CARDS, MANUAL_METRIC_DESCRIPTIONS } from "@/lib/batch-metrics";
import { searchQuery, type SearchValues } from "@/lib/filter-values";
import { Skeleton } from "../LoadingParts";

const groups = {
  ai: [
    { title: "Call progress", keys: ["all", "attempted", "connected"] },
    { title: "Latest results", keys: ["available", "unavailable", "unclear"] },
    { title: "Needs attention", keys: ["pending", "failure", "blocked"] },
  ],
  manual: [
    { title: "Assignment progress", keys: ["all", "assigned", "open"] },
    { title: "Completion & DB records", keys: ["done", "quality", "available", "onboarded"] },
    { title: "Call activity & ownership", keys: ["connected", "retry_due", "dropped"] },
  ],
};

export function BatchMetrics({ kind, metric, path, applied, counts }: {
  kind: "ai" | "manual"; metric: string; path: string; applied: SearchValues; counts?: Record<string, number>;
}) {
  const cards = kind === "manual" ? MANUAL_CARDS : AI_CARDS;
  return <div className="batch-metrics">{groups[kind].map(group =>
    <section className="batch-metric-group" key={group.title}>
      <h2>{group.title}</h2>
      <div>{cards.filter(([key]) => group.keys.includes(key)).map(([key, label]) => {
        const className = metric === key ? "stat stat-active" : "stat";
        const content = <><strong>{counts ? counts[key].toLocaleString() : <Skeleton width="1ch" />}</strong><span>{label}</span></>;
        return counts
          ? <Link key={key} className={className} href={path + "?" + searchQuery({ ...applied, metric: key }, ["page"])}
              aria-current={metric === key ? "true" : undefined} title={kind === "manual" ? MANUAL_METRIC_DESCRIPTIONS[key] : undefined}>{content}</Link>
          : <a key={key} className={className}>{content}</a>;
      })}</div>
    </section>)}</div>;
}
