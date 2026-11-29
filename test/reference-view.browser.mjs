import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { assertAnnotationTargets, supportedResponsiveTargets } from 'agentic-design-system/annotation-targets';
import { chromium } from 'playwright';

test('shared reference views support desktop and mobile annotation and source selection', { timeout: 30000 }, async t => {
  const server = spawn(process.execPath, ['tools/dev.mjs', '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = once(server, 'exit');
  const lines = createInterface({ input: server.stdout });
  t.after(async () => {
    lines.close();
    server.kill();
    await exited;
  });
  const [line] = await once(lines, 'line');
  const url = line.match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  const { entries } = await (await fetch(url + 'references/index.json')).json();
  const first = entries[0];
  const pinnedSource = 'https://github.com/huijoohwee/' + first.owner + '/blob/' + first.revision + '/' + first.path;
  const browser = await chromium.launch();
  t.after(() => browser.close());

  for (const [device, profile] of Object.entries(supportedResponsiveTargets)) {
    await t.test(device, async () => {
      const context = await browser.newContext(profile);
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(4_000);
        const errors = [];
        const outside = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', route => {
          if (route.request().url().startsWith(url)) return route.continue();
          outside.push(route.request().url());
          return route.abort();
        });
        await page.goto(url);
        const viewport = page.getByRole('region', { name: 'Reference data viewport' });
        const picker = page.getByRole('combobox', { name: 'View layout' });
        await picker.waitFor();
        const table = page.getByRole('table', { name: 'Gateway reference records' });
        const record = table.getByRole('row').filter({ hasText: first.id });
        assert.equal(await table.locator('tbody tr').count(), entries.length);
        if (profile.hasTouch) await record.tap();
        else await record.press('Enter');
        const source = page.getByRole('link', { name: 'Open pinned source' });
        assert.equal(await source.getAttribute('href'), pinnedSource);

        await picker.selectOption('multiDimensional');
        const pivot = page.getByRole('button', { name: /orientation: rows as records/i });
        await pivot.click();
        await page.getByRole('button', { name: /orientation: columns as records/i }).waitFor();
        await page.locator('#reference-view').getByRole('columnheader', { name: first.id }).waitFor();

        await picker.selectOption('kanban');
        const board = page.getByRole('region', { name: 'Gateway reference records' });
        const second = entries[1];
        const card = board.getByRole('button', { name: 'Card: ' + second.id, exact: true });
        if (profile.hasTouch) await card.tap();
        else await card.press('Enter');
        assert.equal(await page.locator('#reference-selection span').textContent(), second.id);
        await board.getByRole('region', { name: 'Group: ' + first.kind, exact: true }).waitFor();
        assert.equal(await page.getByRole('status').textContent(), entries.length + ' references');

        for (const layout of ['table', 'multiDimensional', 'kanban']) {
          await picker.selectOption(layout);
          const renderedView = layout === 'kanban' ? viewport.getByRole('region', { name: 'Kanban board' }) :
            viewport.getByRole('table');
          await renderedView.waitFor();
          const report = await page.evaluate(assertAnnotationTargets, {
            requiredTargets: ['gateway-reference-data'], checkOverlayStylesheet: true, scrollIntoView: true,
          });
          assert.deepEqual(report.targets.map(target => target.name),
            ['gateway-reference-browser', 'gateway-reference-views', 'gateway-reference-data']);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
        }
        assert.deepEqual(errors, []);
        assert.deepEqual(outside, []);
      } finally {
        await context.close();
      }
    });
  }

  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto(url);
    const link = page.getByRole('link', { name: first.id, exact: true });
    assert.equal(await link.getAttribute('href'), pinnedSource);
  } finally {
    await context.close();
  }
});
