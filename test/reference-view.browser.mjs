import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { assertAnnotationTargets, supportedResponsiveTargets } from 'agentic-design-system/annotation-targets';
import { chromium } from 'playwright';

test('shared reference views support desktop and mobile annotation, deep links, keyboard shortcuts and source selection', { timeout: 30000 }, async t => {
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
  const { records } = await (await fetch(url + 'references/browse.json')).json();
  const first = entries[0];
  const pinnedSource = 'https://github.com/huijoohwee/' + first.owner + '/blob/' + first.revision + '/' + first.path;
  const osRevision = entries.find(entry => entry.owner === 'agentic-os').revision;
  const osSource = 'https://github.com/huijoohwee/agentic-os/blob/' + osRevision + '/catalog/';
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
        const focusSearchBtn = page.getByRole('button', { name: 'Focus search (/)' });
        const btnBox = await focusSearchBtn.boundingBox();
        assert.ok(btnBox && btnBox.width >= 44 && btnBox.height >= 44);

        const table = page.getByRole('table', { name: 'Gateway reference records' });
        const record = table.getByRole('row').filter({ hasText: first.id });
        const total = entries.length + records.length;
        assert.equal(await table.locator('tbody tr').count(), total);
        await table.locator('tbody tr').last().scrollIntoViewIfNeeded();
        assert.equal(await table.locator('tbody tr').last().getByRole('cell').first().textContent(), records.at(-1).name);
        assert.ok(await viewport.evaluate(element => element.scrollTop > 0));
        await record.scrollIntoViewIfNeeded();
        if (profile.hasTouch) await record.tap();
        else await record.press('Enter');
        const source = page.getByRole('link', { name: 'Open pinned source' });
        assert.equal(await source.getAttribute('href'), pinnedSource);
        assert.match(page.url(), /[?&]ref=/);

        await picker.selectOption('multiDimensional');
        const pivot = page.getByRole('button', { name: /orientation: rows as records/i });
        await pivot.click();
        await page.getByRole('button', { name: /orientation: columns as records/i }).waitFor();
        await page.locator('#reference-view').getByRole('columnheader', { name: first.id }).waitFor();
        assert.match(page.url(), /orientation=columns/);

        await picker.selectOption('kanban');
        const board = page.getByRole('region', { name: 'Gateway reference records' });
        const cards = board.locator('[data-base-card]');
        assert.equal(await cards.count(), total);
        assert.equal(await board.getByRole('button', { name: /^Show more .* records$/i }).count(), 0);
        await cards.last().scrollIntoViewIfNeeded();
        const second = entries[1];
        const card = board.getByRole('button', { name: 'Card: ' + second.id, exact: true });
        if (profile.hasTouch) await card.tap();
        else await card.press('Enter');
        assert.equal(await page.locator('#reference-selection span').textContent(), second.id);
        await board.getByRole('region', { name: 'Group: ' + first.kind, exact: true }).waitFor();
        const status = page.getByRole('status');
        assert.equal(await status.textContent(), total + ' references');
        assert.equal(await page.getByRole('button', { name: /^(next|previous) page$/i }).count(), 0);

        const category = page.getByRole('combobox', { name: 'Category' });
        const search = page.getByRole('searchbox', { name: 'Search references' });
        await picker.selectOption('table');
        for (const [kind, name, reference] of [
          ['schema', 'schema/agentic-rag-node-schema', '/schema/agentic-rag/node-schema.jsonld'],
          ['route-dictionary', 'route-dictionary/semantic', 'DICTIONARY-SEMANTIC.md'],
          ['skill', 'skill/canvas', '/skills/canvas/SKILL.md'],
          ['command', '/launch-copilot', osSource + 'dictionaries/DICTIONARY-COMMAND.md#commands'],
          ['binding', '@scope:', osSource + 'invocation.json'],
          ['semantic', '#truth', osSource + 'dictionaries/DICTIONARY-SEMANTIC.md#tags'],
          ['parameter', '/run.start · runId', osSource + 'invocation.json'],
        ]) {
          await category.selectOption(kind);
          await search.fill(name);
          const result = table.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) }).first();
          if (profile.hasTouch) await result.tap();
          else await result.press('Enter');
          assert.equal(await page.locator('#reference-selection span').textContent(), name);
          assert.ok((await source.getAttribute('href')).endsWith(reference));
        }
        await page.getByText('Owner declaration', { exact: true }).click();
        assert.match(await page.locator('#reference-details pre').textContent(), /"type": "string"/);
        await search.fill('no reference should match this phrase');
        assert.equal(await status.textContent(), '0 references');
        assert.equal(await source.isVisible(), false);

        // Keyboard '/' focuses search from outside inputs; Escape clears active search text.
        await viewport.focus();
        await page.keyboard.press('/');
        assert.equal(await search.evaluate(el => document.activeElement === el), true);
        await page.keyboard.press('Escape');
        assert.equal(await search.inputValue(), '');

        await category.selectOption('command');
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

        // Deep-link & Web Share Target GET hydration (?kind=skill&text=canvas&ref=skill/canvas)
        await page.goto(url + '?kind=skill&text=canvas&ref=skill%2Fcanvas');
        await picker.waitFor();
        assert.equal(await category.inputValue(), 'skill');
        assert.equal(await search.inputValue(), 'canvas');
        assert.equal(await page.locator('#reference-selection span').textContent(), 'skill/canvas');
        assert.ok((await source.getAttribute('href')).endsWith('/skills/canvas/SKILL.md'));

        assert.match(await page.locator('#guidance-coverage').textContent(), /No matching source/u);
        assert.equal(await page.locator('#guidance-relations a').count(), 0);

        // URL-only Web Share Target payloads remain visible as safe outbound links.
        const sharedUrl = 'https://example.com/shared';
        const unsafeTitle = '<img src=x onerror=alert(1)>';
        await page.goto(url + '?url=' + encodeURIComponent(sharedUrl) + '&title=' + encodeURIComponent(unsafeTitle));
        const sharedReference = page.locator('#shared-reference');
        const sharedReferenceLink = sharedReference.locator('a');
        await sharedReference.waitFor({ state: 'visible' });
        assert.equal(await sharedReference.isVisible(), true);
        assert.equal(await sharedReferenceLink.getAttribute('href'), sharedUrl);
        assert.equal(await sharedReferenceLink.textContent(), unsafeTitle);
        assert.equal(await sharedReference.locator('img').count(), 0);

        await page.goto(url + '?url=' + encodeURIComponent('javascript:alert(1)'));
        assert.equal(await page.locator('#shared-reference').isVisible(), false);

        // Toolbar export popover, input-mode tracking, and Service Worker precache verification
        const exportBtn = page.getByRole('button', { name: 'Export view' });
        await exportBtn.waitFor();
        if (profile.hasTouch) await exportBtn.tap();
        else await exportBtn.click();
        const exportGroup = page.getByRole('group', { name: 'Export format' });
        await exportGroup.waitFor();
        assert.equal(await exportGroup.getByRole('button').count(), 4);
        await page.keyboard.press('Escape');
        assert.equal(
          await page.locator('#gateway-reference-browser').getAttribute('data-input-mode'),
          profile.hasTouch ? 'touch' : 'keyboard',
        );

        const swState = await page.evaluate(async () => {
          const manifestHref = document.querySelector('link[rel="manifest"]')?.getAttribute('href');
          if (!navigator.serviceWorker) return { manifestHref, cachedCount: 0 };
          const reg = await navigator.serviceWorker.ready;
          const names = await caches.keys();
          const gwCache = names.find(name => name.startsWith('gateway-references-'));
          const keys = gwCache ? await (await caches.open(gwCache)).keys() : [];
          return { manifestHref, scope: reg.scope, cachedCount: keys.length };
        });
        assert.equal(swState.manifestHref, '/manifest.webmanifest');
        assert.ok(swState.scope.endsWith('/'));
        assert.ok(swState.cachedCount >= 17, `Expected >= 17 precached PWA assets, got ${swState.cachedCount}`);

        // Inspect the role offline, then follow its dependency in both directions through the PWA.
        await context.setOffline(true);
        await category.selectOption('agent');
        await search.fill('plan REVIEW');
        const role = table.getByRole('row').filter({ hasText: 'agent/code-reviewer' });
        if (profile.hasTouch) await role.tap();
        else await role.press('Enter');
        const guidance = page.getByRole('region', { name: 'Portable guidance' });
        assert.match(await guidance.textContent(), /Required skills/u);
        assert.match(await guidance.textContent(), /Your host checks availability and controls access/u);
        assert.match(await guidance.textContent(), /pinned OS catalog lists the same digest/u);
        const follow = async (id, kind) => {
          const link = guidance.getByRole('link', { name: id, exact: true });
          assert.ok((await link.boundingBox()).height >= 44);
          if (profile.hasTouch) await link.tap();
          else await link.press('Enter');
          await picker.waitFor();
          await page.locator('#reference-selection span').getByText(id, { exact: true }).waitFor();
          assert.equal(await category.inputValue(), kind);
          assert.equal(await search.inputValue(), '');
          assert.equal(new URL(page.url()).searchParams.get('ref'), id);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
        };
        await follow('skill/code-review', 'skill');
        assert.match(await guidance.textContent(), /Used by/u);
        assert.match(await page.locator('#guidance-summary').textContent(), /bounded change/u);
        assert.match(await source.getAttribute('href'), /skills\/code-review\/SKILL\.md$/u);
        await follow('agent/code-reviewer', 'agent');
        await page.reload({ waitUntil: 'domcontentloaded' });
        await guidance.getByText(/Instructions are unavailable offline/).waitFor();
        assert.equal(new URL(page.url()).searchParams.get('ref'), 'agent/code-reviewer');
        await follow('skill/code-review', 'skill');
        await follow('agent/code-reviewer', 'agent');
        await search.fill('no such role');
        assert.equal(await guidance.isVisible(), false);
        assert.equal(await guidance.getByRole('link').count(), 0);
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
