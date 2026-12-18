"use client";
import { useEffect, useRef } from "react";
import { columnKey, type SheetView } from "./sheet-columns";
import { useSheetColumns } from "./useSheetColumns";
import { useDashboardUI } from "./DashboardUI";

export function ColumnChooser({ view }: { view: SheetView }) {
  const { isAdmin } = useDashboardUI();
  const { options, hidden, setHidden } = useSheetColumns(view, isAdmin);
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (menu.current && !menu.current.contains(event.target as Node)) menu.current.open = false;
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);

  function toggle(name: string, visible: boolean) {
    const next = visible ? hidden.filter(value => value !== name) : [...new Set([...hidden, name])];
    setHidden(next);
    try { localStorage.setItem(columnKey(view), JSON.stringify(next)); } catch { /* optional storage */ }
  }
  function reset() {
    const path = `/dashboard/${view}`;
    try {
      for (const key of [`dashboard-hidden-v1:${path}`, `sheet-hidden:${path}`, `sheet-col-widths-v6:${path}`, `sheet-col-widths-v5:${path}`, ...['call', 'calls', 'db'].map(group => `sheet-groups:${path}:${group}`)]) localStorage.removeItem(key);
    } catch { /* optional storage */ }
    setHidden(options.filter(col => col.hidden).map(col => col.name));
    if (menu.current) menu.current.open = false;
  }
  return <details ref={menu} className="column-menu" onKeyDown={event => {
    if (event.key === 'Escape' && menu.current?.open) {
      event.stopPropagation(); menu.current.open = false; menu.current.querySelector('summary')?.focus();
    }
  }}>
    <summary>Columns</summary>
    <div className="column-options">{options.map(({name}) => <label key={name}><input type="checkbox" checked={!hidden.includes(name)} onChange={event => toggle(name, event.target.checked)} />{name}</label>)}<button type="button" className="btn-row" onClick={reset}>Reset columns</button></div>
  </details>;
}
