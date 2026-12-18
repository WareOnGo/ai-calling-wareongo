import { columnKey, columnOptions, columnRule, type SheetView } from "./sheet-columns";

// Local storage is available before the React bundle. Apply only the current
// route's saved choices, using fixed selectors for both the fallback and rows.
const bootstrap = `(()=>{
  const sheets=JSON.parse(document.currentScript.dataset.sheets);
  const config=sheets.find(item=>location.pathname==='/dashboard/'+item.view);
  if(!config)return;
  let saved;
  try{saved=JSON.parse(localStorage.getItem(config.key))}catch{}
  const style=document.createElement('style');
  style.id='sheet-visibility-'+config.view;
  style.textContent=config.columns.filter(c=>Array.isArray(saved)
    ?saved.includes(c.name)||saved.includes(c.alias):c.hidden
  ).map(c=>config.rule.replaceAll('#',c.index)).join('');
  document.head.appendChild(style);
})();`;

export function LoadingColumnStyles({ admin }: { admin: boolean }) {
  const views: SheetView[] = admin ? ["calls", "raw", "assignments"] : ["calls"];
  const sheets = views.map(view => ({ view, key: columnKey(view), rule: columnRule(view, "#"), columns: columnOptions(view, admin) }));
  return <script data-sheets={JSON.stringify(sheets)} dangerouslySetInnerHTML={{ __html: bootstrap }} />;
}
