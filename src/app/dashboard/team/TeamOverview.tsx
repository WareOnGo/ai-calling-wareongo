import { CALLYZER_STREAMS } from "@/lib/callyzer";
import { Skeleton } from "../LoadingParts";

type Counts = {
  measured: boolean; linked: number; received: number; connected: number;
  available: number; onboarded: number;
};

export function TeamOverview({ channel, counts }: { channel: string; counts?: Counts }) {
  const channelName = CALLYZER_STREAMS.find(stream => stream.key === channel)?.label || "All channels";
  const number = (value?: number) => value === undefined ? <Skeleton width="1ch" /> : value.toLocaleString();
  const summaries = [
    { label: "Calls received", source: "Callyzer", value: counts?.measured ? counts.received.toLocaleString() : "—",
      detail: <>{counts ? counts.linked : <Skeleton width="1ch" />} linked {counts?.linked === 1 ? "caller" : "callers"} · {channelName}</> },
    { label: "Connect rate", source: "Callyzer", value: counts?.received ? `${Math.round(counts.connected / counts.received * 100)}%` : "—",
      detail: <>{number(counts?.connected)} connected of {number(counts?.received)} received</> },
    { label: "Available found", source: "Recorded outcomes", value: counts?.available.toLocaleString(), detail: "First discovery per target, per caller" },
    { label: "Warehouses onboarded", source: "Recorded outcomes", value: counts?.onboarded.toLocaleString(), detail: "Unique warehouse references" },
  ];
  return <div className="team-overview" aria-label="Performance summary">{summaries.map(summary =>
    <div className="team-metric" key={summary.label}>
      <span className="team-metric-source">{summary.source}</span><span>{summary.label}</span>
      <strong>{counts ? summary.value : <Skeleton width="3ch" />}</strong><small>{summary.detail}</small>
    </div>)}</div>;
}
