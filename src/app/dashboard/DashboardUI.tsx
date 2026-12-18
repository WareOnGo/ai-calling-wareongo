"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Dialog } from "./Dialog";
import { Dialog as EmployeeDialog } from "./my/classic/Dialog";
import { WalletBalanceProvider } from "./WalletBalance";

type Save = { dirty: boolean; status: string; label: string; retry: () => void; discard: () => void; review?: boolean };
type UI = {
  pending: boolean;
  transitioning: boolean;
  /** Go to a dashboard URL. `replace` swaps the history entry, for in-place growth such as loading more cards. */
  navigate: (href: string, options?: { replace?: boolean }) => void;
  refresh: () => void;
  notify: (text: string) => void;
  reportSave: (id: string, save: Save | null) => void;
  hasDrafts: () => boolean;
  viewStorageKey: string;
  isAdmin: boolean;
  requestedEmployee?: string;
};
const Context = createContext<UI | null>(null);
export function useDashboardUI() {
  const value = useContext(Context);
  if (!value) throw new Error("DashboardUI is required");
  return value;
}

export function DashboardUI({ children, header, userEmail, isAdmin }: { children: React.ReactNode; header?: React.ReactNode; userEmail: string; isAdmin: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const employeeWork = pathname === "/dashboard/my";
  // A self-link is the normal personal view, even for admins.
  const employee = params.get("employee")?.trim().toLowerCase();
  const requestedEmployee = isAdmin && employee && employee !== userEmail ? employee : undefined;
  const ActiveDialog = employeeWork ? EmployeeDialog : Dialog;
  const [transitioning, startTransition] = useTransition();
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const pending = transitioning || !hydrated;
  const saves = useRef(new Map<string, Save>());
  const [saveList, setSaveList] = useState<[string, Save][]>([]);
  const [message, setMessage] = useState("");
  const [discardOpen, setDiscardOpen] = useState(false);
  const waiting = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useCallback((text: string) => {
    setMessage(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(""), 6000);
  }, []);
  const hasDrafts = useCallback(() => [...saves.current.values()].some(s => s.dirty), []);
  const canLeave = useCallback((destination: string) => {
    if (!hasDrafts()) return true;
    const dirty = [...saves.current.values()].filter(s => s.dirty);
    if (dirty.every(s => s.status === 'saving')) { waiting.current = destination; return false; }
    notify("Finish saving your changes before leaving or refreshing. Your drafts are still here.");
    return false;
  }, [hasDrafts, notify]);
  const navigate = useCallback((href: string, options?: { replace?: boolean }) => {
    if (!canLeave(href)) return;
    startTransition(() => options?.replace ? router.replace(href, { scroll: false }) : router.push(href, { scroll: false }));
  }, [router, canLeave]);
  const refresh = useCallback(() => {
    if (canLeave('refresh')) startTransition(() => router.refresh());
  }, [router, canLeave]);
  const reportSave = useCallback((id: string, save: Save | null) => {
    const previous = saves.current.get(id);
    if (previous && save && previous.status === save.status && previous.dirty === save.dirty && previous.review === save.review) return;
    if (!previous && !save) return;
    if (save) saves.current.set(id, save); else saves.current.delete(id);
    setSaveList([...saves.current.entries()]);
  }, []);
  useEffect(() => {
    if (!waiting.current) return;
    if (saveList.some(([,s]) => s.status === 'error')) {waiting.current = null;notify("Couldn't save before leaving. Your drafts are still here; retry the changes.");return;}
    if (hasDrafts()) return;
    const destination = waiting.current; waiting.current = null;
    startTransition(() => destination === 'refresh' ? router.refresh() : router.push(destination, {scroll:false}));
  }, [saveList, hasDrafts, router, notify]);
  useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => { if (hasDrafts()) { e.preventDefault(); e.returnValue = ""; } };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
      if (!a || a.target === "_blank" || a.download || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
      const url = new URL(a.href, location.href);
      if (url.origin === location.origin && url.pathname.startsWith('/dashboard')) {
        // Prevent Next/browser navigation, but let the link's own click handler
        // run (for example, to dismiss the modal it belongs to).
        e.preventDefault();
        navigate(url.pathname + url.search + url.hash);
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onClick, true);
    return () => { window.removeEventListener("beforeunload", beforeUnload); document.removeEventListener("click", onClick, true); };
  }, [hasDrafts, navigate]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const failed = saveList.filter(([, s]) => s.status === "error");
  const review = saveList.find(([, s]) => s.dirty && s.review)?.[1];
  const saving = saveList.some(([, s]) => s.status === "saving");
  const dirty = saveList.filter(([, s]) => s.dirty);
  const context = useMemo(() => ({ pending, transitioning, navigate, refresh, notify, reportSave, hasDrafts, isAdmin, requestedEmployee, viewStorageKey: `dashboard-views:${userEmail}` }), [pending, transitioning, navigate, refresh, notify, reportSave, hasDrafts, isAdmin, requestedEmployee, userEmail]);
  return <WalletBalanceProvider scope={`${userEmail}:${isAdmin}`}><Context.Provider value={context}>
    {header}
    {transitioning && <div className={`navigation-progress${employeeWork ? " employee-work-status" : ""}`} role="status"><span />Updating results…</div>}
    {(saveList.length > 0 || (employeeWork && !requestedEmployee)) && <div className={`${employeeWork ? "employee-work-status " : ""}sheet-save-status${failed.length ? " has-error" : ""}${!failed.length && !saving && !dirty.length ? " is-idle" : ""}`} role="status" aria-live="polite">
      {!saveList.length ? "Edits save automatically" : failed.length ? <>{failed.length} {failed.length === 1 ? "row hasn't" : "rows haven't"} saved. Your drafts are still here.
        <button type="button" onClick={() => review ? review.retry() : failed.forEach(([, s]) => s.retry())}>{review ? "Review changes" : "Retry"}</button>
        <button type="button" onClick={() => document.getElementById(`save-${failed[0][0]}`)?.scrollIntoView({ block: "center", inline: "nearest" })}>Show change</button>
        <button type="button" disabled={saving} onClick={() => setDiscardOpen(true)}>Discard unsaved changes…</button>
      </> : saving ? "Saving changes…" : dirty.length ? <>Unsaved changes<button type="button" onClick={() => review ? review.retry() : dirty.forEach(([, s]) => s.retry())}>{review ? "Review changes" : "Save changes"}</button><button type="button" onClick={() => setDiscardOpen(true)}>Discard…</button></> : "All changes saved"}
    </div>}
    <div id={employeeWork ? "employee-work" : undefined} className="dashboard-content dash-main" aria-busy={pending} data-hydrated={hydrated} data-page={pathname}>{children}</div>
    <div className={`notification-region${employeeWork ? " employee-work-notification" : ""}`} role="status" aria-live="polite">{message && <div className="snackbar">{message}<button type="button" onClick={() => setMessage("")} aria-label="Dismiss notification">×</button></div>}</div>
    {discardOpen && <ActiveDialog title="Discard unsaved changes?" onClose={() => setDiscardOpen(false)} busy={saving}>
      <div className="modal-body"><p>This removes the unsaved edits in {dirty.length} {dirty.length === 1 ? 'row' : 'rows'}. Successfully saved changes will stay.</p></div>
      <div className="modal-foot"><button className="btn secondary" onClick={() => setDiscardOpen(false)}>Keep editing</button><button className="btn" disabled={saving} onClick={() => {dirty.forEach(([, s]) => s.discard());setDiscardOpen(false);notify('Unsaved changes discarded');}}>Discard changes</button></div>
    </ActiveDialog>}
  </Context.Provider></WalletBalanceProvider>;
}

export function Freshness({ updatedAt }: { updatedAt: string }) {
  const { pending, transitioning, refresh } = useDashboardUI();
  return <span className="freshness"><span className="freshness-time">Updated {new Date(updatedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })} IST</span>
    <button type="button" className="btn-row" disabled={pending} onClick={refresh}>{transitioning ? "Refreshing…" : "Refresh"}</button>
  </span>;
}
