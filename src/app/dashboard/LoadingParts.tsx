// Inline placeholders keep the line height of the value they replace.
export function Skeleton({ width = "70%", height = "0.8em" }: { width?: number | string; height?: number | string }) {
  return <span className="skeleton skeleton-inline" style={{ width, height, maxWidth: "100%" }} />;
}

export function LoadingFreshness() {
  return <span className="freshness">
    <span className="freshness-time loading-timestamp"><Skeleton width="100%" /></span>
    <button type="button" className="btn-row" disabled>Refresh</button>
  </span>;
}
