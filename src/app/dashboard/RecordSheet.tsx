import type { ReactNode } from "react";
import { sheetColumns, type SheetView } from "./sheet-columns";

// The skeleton and streamed rows must agree even before the chooser hydrates.
export function RecordSheet({ view, admin = true, loading = false, children }: {
  view: SheetView; admin?: boolean; loading?: boolean; children: ReactNode;
}) {
  const assignment = view === "assignments";
  const classes = ["sheet", "resizable", assignment && "log-sheet assignment-sheet",
    loading && "loading-sheet", loading && assignment && "loading-log"].filter(Boolean).join(" ");
  return <table data-sheet={view} className={classes}>
    <colgroup>{sheetColumns(view, admin).map(({ name, width }) =>
      <col key={name} className={name === "Row" ? "rowgutter" : undefined} style={{ width }} />)}</colgroup>
    {children}
  </table>;
}
