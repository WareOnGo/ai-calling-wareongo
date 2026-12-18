import { test, expect, bodyOverflowsX } from './fixtures';
import { Client } from 'pg';
import { DB_URL } from '../lib/env.mjs';

async function rectangles(page: any, selector: string) {
  return page.locator(selector).evaluateAll((els: Element[]) => els.filter(el => el.getClientRects().length).map(el => {
    const r=el.getBoundingClientRect();return {text:el.textContent?.trim(), x:r.x,y:r.y,width:r.width,height:r.height};
  }));
}

for (const width of [1366,390]) {
  for (const view of ['calls','raw','my','assignments','team','home']) {
    test(`${view} skeleton matches its page at ${width}px`,async ({adminPage:admin,employeePage:employee})=>{
      const page=view==='my'?employee:admin;
      await page.setViewportSize({width,height:900});
      const table=view==='calls'?'bolna_call_logs':view==='raw'?'raw_records':'bolna_assignments';
      const path=view==='home'?'/dashboard':`/dashboard/${view}`;
      const db=new Client({connectionString:DB_URL,ssl:false});await db.connect();
      let before: any;
      try {
        await db.query('begin');await db.query(`lock table ${table} in access exclusive mode`);
        await page.goto(path,{waitUntil:'commit'});
        // Streaming may briefly retain a hidden fallback beside its replacement.
        // Assert the single skeleton the user sees, not hidden React containers.
        const skeleton=page.locator(`[data-loading-view="${view}"]:visible`);
        await expect(skeleton).toHaveCount(1);
        await expect(skeleton).toBeVisible();
        await expect(page.getByRole('status').filter({hasText:/Loading/}).first()).toBeAttached();
        expect(await bodyOverflowsX(page)).toBe(false);
        const selector=view==='home'?'.hub-card':view==='team'?'.team-report h2':view==='my'&&width<760?'.worklist:first-child .task-sheet tbody':'.colheads th';
        if(view==='calls'||view==='raw')await expect(page.locator('.loading-sheet col')).not.toHaveCount(0);
        before={headers:await rectangles(page,selector), title:await rectangles(page,'.page-title'),toolbar:await rectangles(page,'.filterbar'),rows:await rectangles(page,'tbody tr'),section:await rectangles(page,'.section-head'),stats:await rectangles(page,'.stat-row')};
        await page.screenshot({path:`shots/loading-${view}-${width}.png`,animations:'disabled'});
      } finally {await db.query('commit');await db.end();}
      await expect(page.locator('[data-loading-view]')).toHaveCount(0);
      await expect(page.locator('.dashboard-content')).toHaveAttribute('data-hydrated','true');
      if(view==='calls'||view==='raw')await expect(page.locator('table.sheet')).toHaveClass(/resizable/);
      const selector=view==='home'?'.hub-card':view==='team'?'.team-report h2':view==='my'&&width<760?'.worklist:first-child .task-sheet tbody':'.colheads th';
      const after=await rectangles(page,selector);
      if(view!=='team')expect(after.length).toBe(before.headers.length);
      for(const [index,r] of after.entries()){
        if(!before.headers[index])continue;
        const old=before.headers[index];
        if(view==='home'){
          expect(Math.abs(r.x-old.x),'card x').toBeLessThanOrEqual(1);
          expect(Math.abs(r.y-old.y),'card y').toBeLessThanOrEqual(2);
          expect(Math.abs(r.width-old.width),'card width').toBeLessThanOrEqual(1);
          expect(Math.abs(r.height-old.height),'card height').toBeLessThanOrEqual(2);
        } else if(view==='calls'||view==='raw'||view==='my'||view==='assignments'){
          if (view !== 'my' || width >= 760) expect(r.text).toBe(old.text);
          expect(Math.abs(r.x-old.x),`${r.text} x`).toBeLessThanOrEqual(1);
          expect(Math.abs(r.width-old.width),`${r.text} width`).toBeLessThanOrEqual(1);
          // Second work section depends on the unknown data row count/length.
          if(view!=='my'||index<(width<760?1:7))expect(Math.abs(r.y-old.y),`${r.text} y`).toBeLessThanOrEqual(2);
        }
      }
      const toolbar=await rectangles(page,'.filterbar');
      if(toolbar.length){expect(Math.abs(toolbar[0].height-before.toolbar[0].height),'toolbar height').toBeLessThanOrEqual(1);expect(Math.abs(toolbar[0].y-before.toolbar[0].y),'toolbar y').toBeLessThanOrEqual(2);}
      if(view==='assignments'){
        expect(after.map(r=>r.text)).toEqual(before.headers.map((r:any)=>r.text));
        expect(Math.abs(after[0].y-before.headers[0].y)).toBeLessThanOrEqual(2);
        const [row] = await rectangles(page, 'tbody tr');
        expect(row.height).toBeGreaterThanOrEqual(40);
        expect(Math.abs(row.height - before.rows[0].height), 'assignment row height').toBeLessThanOrEqual(2);
      }
      if(view==='team'){
        expect(Math.abs(after[0].x-before.headers[0].x)).toBeLessThanOrEqual(1);
        // Caller position depends on imported coverage notes and metric wrapping.
        // The stable date toolbar above is still checked for vertical movement.
        expect(Math.abs(after[0].height-before.headers[0].height)).toBeLessThanOrEqual(2);
      }
      await page.screenshot({path:`shots/loaded-${view}-${width}.png`,animations:'disabled'});
    });
  }
}

test('employee skeleton ignores old spreadsheet geometry and honours the new column preferences',async ({employeePage:page})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/dashboard/calls');
  await page.evaluate(()=>{
    localStorage.setItem('sheet-col-widths-v6:/dashboard/calls',JSON.stringify({Owner:280,Number:200}));
    localStorage.setItem('sheet-hidden:/dashboard/calls',JSON.stringify(['When','Direction']));
    localStorage.setItem('sheet-groups:/dashboard/calls:db','true');
  });
  const db=new Client({connectionString:DB_URL,ssl:false});await db.connect();let before:any;
  try {
    await db.query('begin');await db.query('lock table bolna_call_logs in access exclusive mode');
    await page.goto('/dashboard/calls',{waitUntil:'commit'});
    // React may stage a hidden copy while replacing an inherited fallback.
    // Measure the one visible skeleton, as in the layout cases above.
    const skeleton=page.locator('.loading-sheet:visible');
    await expect(skeleton).toHaveCount(1);
    await expect(skeleton.locator('th').filter({hasText:/^DB Owner$/})).toBeHidden();
    expect(await skeleton.locator('.selcol').count()).toBe(0);
    before=await rectangles(page,'.colheads th');
    expect(before.find((r:any)=>r.text==='Contact').width).toBeGreaterThanOrEqual(200);
  } finally {await db.query('commit');await db.end();}
  await expect(page.locator('[data-loading-view]')).toHaveCount(0);
  await expect(page.locator('table.sheet')).toHaveClass(/resizable/);
  const after=await rectangles(page,'.colheads th');expect(after).toEqual(before);
  expect(errors).toEqual([]);
});

// Compare the start of the content, independent of how many rows the query returns.
for (const width of [1366, 390]) {
  for (const [path, view, table, anchor] of [
    ['board', 'board', 'bolna_assignments', '.board-column'],
    ['board/funnel', 'funnel', 'bolna_assignments', '.funnel-table-wrap'],
    ['team', 'team', 'bolna_assignments', '.team-caller-table'],
    ['assignments?comparison=mismatch', 'assignments', 'bolna_assignments', '.assignment-summary'],
    ['team/access', 'team-access', 'bolna_assignments', '.person'],
    ['batches?kind=manual', 'batches', 'bolna_assignment_batches', '.batch-catalog'],
    ['batches/manual/legacy', 'batch-detail', 'bolna_assignments', '.batch-grid'],
    ['raw/a0000000-0000-4000-8000-000000000001', 'lead', 'raw_records', 'main section'],
    ['my?employee=priya%40eval.test', 'my', 'bolna_assignments', '.section-head'],
  ]) {
    test(`${view} skeleton keeps ${anchor} in place at ${width}px`, async ({ adminPage: page }) => {
      await page.setViewportSize({ width, height: 900 });
      const db = new Client({ connectionString: DB_URL, ssl: false });
      await db.connect();
      let before;
      try {
        await db.query('begin');
        await db.query(`lock table ${table} in access exclusive mode`);
        await page.goto(`/dashboard/${path}`, { waitUntil: 'commit' });
        await expect(page.locator(`[data-loading-view="${view}"]:visible`)).toHaveCount(1);
        await expect(page.locator(`${anchor}:visible`).first()).toBeVisible();
        expect(await bodyOverflowsX(page)).toBe(false);
        [before] = await rectangles(page, anchor);
      } finally {
        await db.query('rollback');
        await db.end();
      }
      await expect(page.locator('[data-loading-view]')).toHaveCount(0);
      await expect(page.locator('.dashboard-content')).toHaveAttribute('data-hydrated', 'true');
      const [after] = await rectangles(page, anchor);
      expect(Math.abs(after.y - before.y), anchor).toBeLessThanOrEqual(2);
      expect(Math.abs(after.x - before.x), anchor).toBeLessThanOrEqual(2);
      expect(Math.abs(after.width - before.width), anchor).toBeLessThanOrEqual(2);
    });
  }
}
