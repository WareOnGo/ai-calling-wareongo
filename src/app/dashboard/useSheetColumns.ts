"use client";

import { useLayoutEffect, useMemo, useState } from "react";
import { columnKey, columnOptions, columnRule, type SheetView } from "./sheet-columns";

// Keep the same stylesheet in the document across streamed replacements.
// Toggling a column updates one rule set, without mutating each React table cell.
export function useSheetColumns(view: SheetView, admin: boolean) {
  const options = useMemo(() => columnOptions(view, admin), [view, admin]);
  const [hidden, setHidden] = useState<string[] | null>(null);
  useLayoutEffect(() => {
    let saved: unknown;
    try { saved = JSON.parse(localStorage.getItem(columnKey(view)) || "null"); } catch { /* Optional storage */ }
    setHidden(options.filter(col => Array.isArray(saved)
      ? saved.includes(col.name) || saved.includes(col.alias) : col.hidden).map(col => col.name));
  }, [view, options]);
  useLayoutEffect(() => {
    if (!hidden) return;
    const id = `sheet-visibility-${view}`;
    let style = document.getElementById(id);
    if (!style) {
      style = document.createElement("style");
      style.id = id;
      document.head.appendChild(style);
    }
    style.textContent = options.filter(col => hidden.includes(col.name)).map(col => columnRule(view, col.index)).join("");
  }, [view, options, hidden]);
  return { options, hidden: hidden ?? [], setHidden };
}
