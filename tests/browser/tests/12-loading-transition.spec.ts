import { Client } from 'pg';
import type { Page } from '@playwright/test';
import { ADMIN, DB_URL, EMPLOYEE } from '../lib/env.mjs';
import { test, expect, bodyOverflowsX } from './fixtures';

// Hold the data independently of JavaScript. The browser can paint the
// streamed table before the app bundle is ready on a cold navigation.
async function duringLoading(page: Page, path: string, table: string, check: () => Promise<void>) {
  const db = new Client({ connectionString: DB_URL, ssl: false });
  await db.connect();
  try {
    await db.query('begin');
    await db.query(`lock table ${table} in access exclusive mode`);
    await page.goto('/dashboard/' + path, { waitUntil: 'commit' });
    await expect(page.locator('[data-loading-view]:visible')).toHaveCount(1);
    await page.evaluate(() => document.fonts.ready);
    await check();
  } finally {
    await db.query('rollback');
    await db.end();
  }
  await expect(page.locator('[data-loading-view]')).toHaveCount(0);
}

async function headers(page: Page) {
  return page.locator('table[data-sheet]:visible .colheads th:visible').evaluateAll(cells =>
    cells.map(cell => ({ label: cell.textContent, x: cell.getBoundingClientRect().x, width: cell.getBoundingClientRect().width })));
}

for (const [view, table, count] of [
  ['assignments', 'bolna_assignments', 4],
  ['raw', 'raw_records', 8],
  ['calls', 'bolna_call_logs', 9],
] as const) {
  test(`${view} preserves column geometry before and after hydration`, async ({ adminPage: page }) => {
    if (view === 'assignments') {
      await page.addInitScript(() => localStorage.setItem('dashboard-hidden-v1:/dashboard/assignments',
        JSON.stringify(['City', 'Channel', 'Assigned', 'Status', 'Brief', 'AI result', 'AI attempts', 'Manual result', 'Notes', 'In DB', 'WH ID'])));
    }
    let resume!: () => void;
    const paused = new Promise<void>(resolve => { resume = resolve; });
    await page.route('**/_next/static/**/*.js*', async route => { await paused; await route.continue(); });
    let before: Awaited<ReturnType<typeof headers>> = [];
    try {
      await duringLoading(page, view, table, async () => {
        before = await headers(page);
        expect(before).toHaveLength(count);
      });
      await expect(page.locator('.dashboard-content')).toHaveAttribute('data-hydrated', 'false');
      expect(await headers(page)).toEqual(before);
    } finally {
      resume();
    }
    await expect(page.locator('.dashboard-content')).toHaveAttribute('data-hydrated', 'true');
    expect(await headers(page)).toEqual(before);
  });
}

for (const view of ['my', 'board']) {
  test(`${view} treats the admin's own email as the personal view during loading`, async ({ adminPage: page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    const check = async () => {
      await expect(page.locator('.work-perspective select, .board-perspective select')).toHaveValue('');
      await expect(page.locator('#work-perspective-note, #board-perspective-note')).toHaveCount(0);
      if (view === 'my') await expect(page.locator('.sheet-save-status')).toHaveCount(1);
    };
    await duringLoading(page, view + '?employee=' + encodeURIComponent(ADMIN.email.toUpperCase()), 'bolna_assignments', check);
    await check();
  });
}

test('Team keeps the selected date shortcut while the report loads', async ({ adminPage: page }) => {
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const active = page.locator('.team-period-shortcuts [aria-current="date"]');
  await duringLoading(page, `team?date_from=${today}&date_to=${today}`, 'bolna_assignments',
    () => expect(active.first()).toHaveText('Today'));
  await expect(active.first()).toHaveText('Today');
});

test('four-digit counts keep the assignment and work toolbars in place', async ({ adminPage, employeePage }) => {
  const db = new Client({ connectionString: DB_URL, ssl: false });
  await db.connect();
  try {
    await db.query(`with records as (
      insert into raw_records (id, source, source_record_id, owner_name)
      select gen_random_uuid(), 'loading-test', 'L-' || n, 'Owner ' || n from generate_series(1, 1000) n returning id
    ) insert into bolna_assignments(entity_type, entity_id, assignee, assigned_by, state)
      select 'record', id, $1, $2, 'open' from records`, [EMPLOYEE.email, ADMIN.email]);
  } finally { await db.end(); }
  for (const [page, width, path, anchor] of [
    [adminPage, 414, 'assignments?assignee=' + encodeURIComponent(EMPLOYEE.email), '.gridwrap'],
    [employeePage, 390, 'my', '.section-head'],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    // React can swap the initial fallback during hydration. Resolve the visible
    // element and measure it in one browser task to avoid reading a detached node.
    const top = () => page.locator(anchor + ':visible').evaluateAll(els => els[0].getBoundingClientRect().top);
    let y = 0;
    await duringLoading(page, path, 'bolna_assignments', async () => {
      await expect(page.locator('.dashboard-content')).toHaveAttribute('data-hydrated', 'true');
      y = await top();
      expect(await bodyOverflowsX(page)).toBe(false);
    });
    await expect(page.locator('.dashboard-content')).toHaveAttribute('data-hydrated', 'true');
    expect(Math.abs(await top() - y), path).toBeLessThanOrEqual(2);
    expect(await bodyOverflowsX(page)).toBe(false);
  }
});
