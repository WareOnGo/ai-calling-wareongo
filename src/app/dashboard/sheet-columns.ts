const DEFAULTS: Record<string, number> = { Contact: 240, "Contact type": 135, "AI result": 140, "AI attempts": 175, "Manual result": 150, "Manual calls": 200, "Manual notes": 200, "Legacy Called By": 130, Added: 72, "WH ID": 100, When: 170, Direction: 100, Agent: 120, Area: 120, City: 125, Sqft: 90, "Built-up sqft": 120, "Carpet sqft": 120, Rent: 155, "AI Call Details": 145, DB: 100, "Assigned To": 185, Notes: 260, Transcript: 320, Recording: 110, Address: 270, "Record ID": 120, Source: 100 };

export const CALL_COLUMNS = [
  "Contact", "When", "Direction", "Agent",
  "AI result", "AI attempts", "AI Call Details", "Notes", "Transcript", "Recording",
  "Assigned To", "Manual result", "Manual notes", "Added", "WH ID", "Legacy Called By",
  "Source city", "Area", "Built-up sqft", "Carpet sqft", "Rent", "DB", "DB Owner", "DB Type", "DB City", "DB State", "DB Sqft", "All Sources",
];
export function callColumns(isAdmin: boolean) {
  return isAdmin ? CALL_COLUMNS : CALL_COLUMNS.filter(name => name !== "Assigned To");
}
export const RAW_COLUMNS = [
  "Contact", "Contact type", "City", "State", "Address", "Sqft", "Source", "Record ID",
  "AI attempts", "Last Status", "Last Result", "Last Called", "Transcript", "Audio", "Notes",
  "Assigned To", "Manual calls",
];
export const ASSIGNMENT_COLUMNS = [
  "Contact", "City", "Channel", "Assignee", "Assigned", "Status", "Brief",
  "AI result", "AI attempts", "Manual result", "Notes", "In DB", "WH ID", "Actions",
];
const ASSIGNMENT_WIDTHS: Record<string, number> = {
  Contact: 240, City: 125, Channel: 110, Assignee: 170, Assigned: 115,
  Status: 88, Brief: 245, "AI result": 115, "AI attempts": 175, "Manual result": 200, Notes: 195,
  "In DB": 80, "WH ID": 110, Actions: 100,
};

export type SheetView = "calls" | "raw" | "assignments";

const primary: Record<SheetView, string[]> = {
  calls: ["Contact", "AI result", "AI attempts", "Assigned To", "Manual result", "Manual notes", "Added", "WH ID"],
  raw: ["Contact", "City", "Sqft", "Source", "AI attempts", "Assigned To", "Manual calls"],
  assignments: ["Contact", "Assignee", "Status", "AI result", "AI attempts", "Manual result", "Notes", "Actions"],
};
const locked = new Set(["Row", "Select", "Contact", "Assignee", "Actions"]);
const CALL_WIDTHS = { ...DEFAULTS, "AI result": 125, "Assigned To": 155, "Manual notes": 185 };

export function sheetColumns(view: SheetView, admin = true) {
  const labels = view === "assignments" ? ["Select", ...ASSIGNMENT_COLUMNS]
    : view === "raw" ? ["Row", "Select", ...RAW_COLUMNS]
    : ["Row", ...(admin ? ["Select"] : []), ...callColumns(admin)];
  const widths: Record<string, number> = view === "assignments" ? ASSIGNMENT_WIDTHS : view === "calls" ? CALL_WIDTHS : DEFAULTS;
  return labels.map((name, i) => ({
    name,
    width: name === "Row" ? 32 : name === "Select" ? 40 : widths[name] || 125,
    optional: !locked.has(name),
    hidden: !primary[view].includes(name),
    index: i + 1,
  }));
}

export function columnOptions(view: SheetView, admin: boolean) {
  return sheetColumns(view, admin).filter(col => col.optional).map(({ name, index, hidden }) => ({
    name, index, hidden,
    // Old Raw Dataset preferences used "Contact" for the owner/broker type.
    alias: view === "raw" && name === "Contact type" ? "Contact" : name,
  }));
}

// Use the same selector template at first paint and when a user toggles a column.
// Only application-defined indices and view names can enter these selectors.
export function columnRule(view: SheetView, index: number | "#") {
  const table = `table[data-sheet="${view}"] > `;
  return `${table}colgroup > col:nth-child(${index}),${table}:is(thead,tbody) > tr > :nth-child(${index}):not([colspan]){display:none!important}`;
}

export function columnKey(view: SheetView) {
  return `dashboard-hidden-v1:/dashboard/${view}`;
}
