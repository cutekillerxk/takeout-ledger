// Exercise the *built* HTML from file:// and a Pages-like URL. No remote hosts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { chromium } from 'playwright-core';
import axe from 'axe-core';
import { examples, fixtureZip } from '../src/example.ts';
import { collect, saveLedger } from '../src/core/ledger.ts';
import { sampleBatch } from './sample-batch.ts';

const stress = process.argv.includes('--stress');
const capture = process.argv.includes('--screenshots');
const html = await readFile('dist/index.html');
const server = createServer((req, res) => {
  if (['/takeout-ledger/', '/takeout-ledger/index.html'].includes(req.url)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
  } else res.writeHead(404).end();
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const url = 'http://127.0.0.1:' + server.address().port + '/takeout-ledger/';
const fileUrl = pathToFileURL('dist/index.html').href;
const browserOptions = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' };
const errors = [], calls = [];
await mkdir('.tmp', { recursive: true });
if (capture) await mkdir('docs', { recursive: true });
let browser;

async function session(href, width, height, locale = 'en-US') {
  const context = await browser.newContext({ locale, viewport: { width, height }, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text().slice(0, 400));
  });
  context.on('request', req => {
    const target = req.url();
    if (!target.startsWith('blob:') && !target.startsWith('data:')) calls.push(target);
  });
  await context.route('**/*', route => {
    const target = route.request().url();
    if (target === href || target === url + 'index.html' || target.startsWith('blob:')) return route.continue();
    errors.push('Unexpected request: ' + target);
    return route.abort();
  });
  await page.goto(href);
  await page.locator('.hero').waitFor();
  if (href === fileUrl) await context.setOffline(true);
  return page;
}

const click = (page, action) => page.locator('[data-act="' + action + '"]:visible').first().click();
const tab = (page, type) => page.locator('[data-section="' + type + '"]').click();
const text = (page, selector) => page.locator(selector).first().innerText();
const input = async file => ({
  name: file.name, mimeType: file.type || 'application/zip', buffer: Buffer.from(await file.arrayBuffer()),
});

async function save(page, action) {
  await click(page, 'exports');
  const download = page.waitForEvent('download');
  if (action === 'plan') await click(page, 'save-plan');
  else await page.locator('[data-format=' + action + ']').click();
  const file = await download;
  const buffer = await readFile(await file.path());
  await file.delete();
  return { name: file.suggestedFilename(), buffer };
}

async function checkA11y(page) {
  // Loaded by the test harness only, never by the application.
  if (!await page.evaluate(() => Boolean(window.axe))) await page.evaluate(axe.source);
  const issues = await page.evaluate(async () => {
    const { violations } = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return violations.map(v => ({
      id: v.id, nodes: v.nodes.slice(0, 3).map(n => ({ target: n.target, error: n.failureSummary })),
    }));
  });
  assert.deepEqual(issues, [], 'Automated accessibility check: ' + JSON.stringify(issues));
}

async function layout(page) {
  const failures = await page.evaluate(() => {
    const checks = [document.documentElement, ...document.querySelectorAll('.dash-head, .tabs, .record, .drop, .hero, dialog[open]')];
    return checks.filter(el => el.scrollWidth > el.clientWidth + 1)
      .map(el => [el.className || el.nodeName, el.scrollWidth, el.clientWidth]);
  });
  assert.deepEqual(failures, []);
}

async function demoAndExports() {
  const page = await session(fileUrl, 1320, 900);
  await checkA11y(page);
  await click(page, 'demo');
  await page.locator('.record').first().waitFor();
  assert.equal(await text(page, 'h1'), '1 conflicting path');
  assert.equal(await page.locator('.occurrence').count(), 2);
  await checkA11y(page);
  for (const [i, identifier] of ['-1-001.zip', '-2-001.zip'].entries()) {
    await page.locator('.occurrence summary').nth(i).click();
    const exact = await page.locator('.inspect').nth(i).innerText();
    assert.equal(exact.split(identifier).length, 3);
  }
  await tab(page, 'split');
  await page.locator('.record-head h3', { hasText: 'IMG_0002.jpg' }).waitFor();
  assert.match(await text(page, '.note-status'), /S01 · 003/);
  await tab(page, 'loose');
  await page.locator('.record-head h3', { hasText: 'Blue hour.mp4' }).waitFor();
  await tab(page, 'repeats');
  await page.locator('.record-head h3', { hasText: 'Dunes.heic' }).waitFor();
  await tab(page, 'media');
  await page.locator('.record').nth(6).waitFor();
  await page.fill('#search', 'missing-sample');
  await page.locator('.empty').waitFor();
  await click(page, 'reset-search');
  await page.locator('.record').nth(6).waitFor();
  await click(page, 'plan');
  assert.equal(await page.locator('.zip-list').count(), 4);
  assert.match(await text(page, '.cluster'), /S01 · 002 \/ S01 · 003/);
  await page.keyboard.press('Escape');
  const ledger = await save(page, 'ledger');
  assert.match(ledger.buffer.toString(), /takeout-ledger/);
  const csv = await save(page, 'csv');
  assert.equal(csv.buffer.toString().trim().split('\n').length, 8);
  const staging = await save(page, 'plan');
  assert.match(staging.buffer.toString(), /S02 · 20261115T005845Z-2\//);
  const totals = await save(page, 'totals');
  assert.equal(JSON.parse(totals.buffer.toString()).totals.conflictingPaths, 1);
  assert.doesNotMatch(totals.buffer.toString(), /20261115|IMG_|heic/);
  const pack = await save(page, 'samples');
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  execFileSync(python, ['-c', [
    'from io import BytesIO', 'from sys import stdin', 'from zipfile import ZipFile',
    'with ZipFile(BytesIO(stdin.buffer.read())) as z:',
    '    assert len(z.namelist()) == 4 and z.testzip() is None',
    '    for name in z.namelist():',
    '        with ZipFile(BytesIO(z.read(name))) as nested:',
    '            assert nested.testzip() is None',
  ].join('\n')], { input: pack.buffer });

  await click(page, 'clear');
  await page.setInputFiles('#files', { ...ledger, mimeType: 'application/x-ndjson' });
  await page.locator('.record').first().waitFor();
  const originals = await Promise.all(examples().map(input));
  await page.setInputFiles('#files', originals);
  await page.locator('.notice').first().waitFor();
  assert.match(await text(page, '.notice'), /skipped · 4/);
  await page.setInputFiles('#files', { name: 'partial.zip', mimeType: 'application/zip', buffer: Buffer.from('bad zip') });
  await page.locator('dialog[open] .guide').waitFor();
  assert.match(await text(page, 'dialog[open]'), /incomplete or unsupported/);
  await click(page, 'close');
  assert.equal(await text(page, 'h1'), '1 conflicting path');
  await click(page, 'plan');
  await page.locator('[data-act=remove]').nth(1).click();
  await page.locator('button.notice.attention').waitFor();
  assert.match(await text(page, 'button.notice.attention'), /Missing part numbers · 1/);
  await click(page, 'clear');
  await click(page, 'confirmed');
  await page.locator('.hero').waitFor();
  await page.context().close();
  console.log('✓ Offline file, example, search, five downloads, ZIP integrity, resume, deduplication, failure recovery, gaps');
}

async function livePath() {
  const page = await session(url, 1320, 900);
  const download = page.waitForEvent('download');
  await page.locator('a[download]').click();
  const offline = await download;
  assert.deepEqual(await readFile(await offline.path()), html);
  await offline.delete();
  const untrusted = fixtureZip('photos.zip', [
    ['<img src=x onerror=alert(1)>.jpg', 'sample'],
    ['=SUM(1+2).jpg', 'sample'],
    ...Array.from({ length: 23 }, (_, i) => ['folder/photo' + i + '.jpg', 'sample']),
  ]);
  const sample = await input(untrusted);
  await page.evaluate(data => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(data)], 'photos.zip', { type: 'application/zip' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, cancelable: true }));
  }, [...sample.buffer]);
  await page.locator('.record-head h3', { hasText: '<img' }).waitFor();
  assert.equal(await page.locator('.record img').count(), 0);
  assert.equal(await page.locator('.record').count(), 20);
  await click(page, 'next');
  await page.locator('.pagination span', { hasText: '2 / 2' }).waitFor();
  assert.equal(await page.locator('.record').count(), 5);
  await click(page, 'prev');
  await page.locator('.pagination span', { hasText: '1 / 2' }).waitFor();
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const cancel = document.querySelector('[data-act=cancel]');
      if (cancel) {
        observer.disconnect();
        cancel.click();
      }
    });
    observer.observe(document.querySelector('dialog'), { childList: true });
  });
  const pending = fixtureZip('cancel.zip', Array.from({ length: 24_000 }, (_, i) => [i + '.jpg', 'test']));
  await page.setInputFiles('#files', await input(pending));
  await page.locator('#announce', { hasText: 'Scan cancelled.' }).waitFor({ state: 'attached' });
  assert.equal(await page.locator('.record').count(), 20);
  await page.context().close();
  console.log('✓ Pages subpath, offline download, drag-and-drop, escaped filenames, pagination, cancellation');
}

async function sidecarRegression() {
  const page = await session(fileUrl, 390, 844);
  const archive = (number, entries) => fixtureZip('takeout-20261115T005845Z-1-' + number + '.zip', entries);
  const select = async files => {
    await page.setInputFiles('#files', await Promise.all(files.map(input)));
    await page.locator('.dashboard').waitFor();
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
  };
  await select([
    archive('001', [['present.jpg', 'a'], ['present.jpg.json', 'a'], ['gone.jpg.json', 'old']]),
    archive('002', [['PRESENT.JPG.json', 'b'], ['gone.jpg.json', 'new']]),
  ]);
  assert.equal(await text(page, 'h1'), '2 conflicting paths');
  assert.equal(await page.locator('.record').count(), 2);
  assert.match(await text(page, '#results'), /PRESENT\.JPG\.json/);
  assert.match(await text(page, '#results'), /gone\.jpg\.json/);
  const pairing = page.locator('.occurrence', { hasText: 'JSON with a media match' });
  await pairing.locator('summary').click();
  assert.match(await pairing.innerText(), /Media path\s+present\.jpg/);
  await layout(page);
  await click(page, 'language');
  assert.match(await text(page, 'h1'), /2 处路径冲突/);
  await page.reload();
  await select([
    archive('001', [['x.jpg', 'x'], ['x.jpg.json', '{}']]),
    fixtureZip('takeout-20261115T005845Z-2-001.zip', [['x.jpg', 'x'], ['x.jpg.JSON', '{}']]),
  ]);
  assert.equal(await text(page, 'h1'), '1 conflicting path');
  assert.deepEqual(await page.locator('.variant-path').allTextContents(), ['JSON · x.jpg.json', 'JSON · x.jpg.JSON']);
  await layout(page);
  await page.reload();
  const unknown = letter => fixtureZip('Family-' + letter + '.zip', [['same.jpg', letter]]);
  await select([unknown('B'), unknown('C')]);
  const snapshot = await save(page, 'ledger');
  async function folders() {
    await click(page, 'plan');
    const names = await page.locator('.plan-group h3 .mono').allTextContents();
    await layout(page);
    await page.keyboard.press('Escape');
    return names;
  }
  const initial = await folders();
  assert.match(initial[0], /^isolated-[a-f0-9]{16}\/$/);
  await page.reload();
  await select([new File([snapshot.buffer], 'batch.jsonl'), unknown('A')]);
  assert.deepEqual((await folders()).slice(1), initial);
  await page.reload();
  const raw = archive('001', [['x.jpg', 'a'], ['x.jpg.s.json', '{}']]);
  const { parts } = await collect([], [raw]);
  const legacy = saveLedger([{ ...parts[0], entries: [parts[0].entries[0]] }]);
  await select([new File([legacy], 'legacy.jsonl')]);
  assert.match(await text(page, '.restored'), /original ZIPs/);
  await page.reload();
  await select([raw]);
  assert.match(await text(page, '.statline'), /1 JSON match/);
  assert.equal(await page.locator('.restored').count(), 0);
  await page.context().close();
  console.log('✓ Orphan and folded JSON paths, stable folders after resume, v1 rescan advice');
}

async function coverageRegression() {
  const page = await session(fileUrl, 320, 920);
  const archive = (id, entries) => fixtureZip('takeout-20261228T120000Z-' + id + '.zip', entries);
  const first = archive('1-001', [
    ['still.jpg', 'J'], ['still.jpg.json', '{}'], ['signal.3gpp', 'A'], ['signal.3gpp.json', '{"date":1}'],
  ]);
  const second = archive('2-001', [['signal.3gpp', 'B'], ['signal.3gpp.json', '{"date":2}']]);
  const other = archive('1-002', [['private-folder/', ''], ['description.json', '{}'], ['unsupported.zzz', 'a']]);
  const select = async files => {
    await page.setInputFiles('#files', await Promise.all(files.map(input)));
    await page.locator('.dashboard').waitFor();
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
  };
  await select([first, second]);
  assert.equal(await text(page, 'h1'), '1 conflicting path');
  assert.match(await text(page, '.statline'), /3 media files\s+3 JSON matches/);
  assert.equal(await text(page, '.record h3'), 'signal.3gpp');
  assert.equal(await page.locator('.coverage').count(), 0);
  await select([other]);
  assert.equal(await page.locator('.coverage').count(), 1);
  assert.match(await text(page, '.coverage'), /3 index records.*folders.*album.*unsupported/);
  assert.equal(await page.locator('.restored').count(), 0);
  await layout(page);
  await checkA11y(page);
  const summary = JSON.parse((await save(page, 'totals')).buffer.toString()).totals;
  assert.equal(summary.recordsOutsideChecks, 3);
  assert.equal(summary.conflictingPaths, 1);
  const ledger = (await save(page, 'ledger')).buffer.toString();
  assert.doesNotMatch(ledger, /private-folder|description\.json|unsupported\.zzz/);
  await click(page, 'language');
  assert.match(await text(page, '.coverage'), /3 条索引记录未纳入检查/);
  await layout(page);
  await page.reload();

  // An older reader kept the JPEG and its JSON but omitted both 3GPP rows.
  const { parts: [part] } = await collect([], [first]);
  const legacy = saveLedger([{ ...part, entries: part.entries.filter(x => x[0].startsWith('still')) }]);
  await select([new File([legacy], 'old.jsonl')]);
  assert.match(await text(page, '.coverage.restored'), /2 index records.*original ZIPs.*\.3gpp/);
  await select([other]);
  assert.equal(await page.locator('.coverage').count(), 1);
  assert.match(await text(page, '.coverage.restored'), /5 index records.*original ZIPs/);
  await click(page, 'language');
  assert.match(await text(page, '.coverage.restored'), /5 条索引记录.*旧清单.*原始 ZIP/);
  await layout(page);
  await click(page, 'plan');
  await page.locator('[data-act=remove][data-index="0"]').click();
  await page.locator('dialog[open]').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.restored').count(), 0);
  assert.match(await text(page, '.coverage'), /3 条索引记录未纳入检查/);
  await page.context().close();
  console.log('✓ 3GPP conflicts, excluded record count, old ledger advice after adding and removing ZIPs');
}

async function importRiskRegression() {
  const page = await session(fileUrl, 320, 900);
  const archive = (n, rows) => fixtureZip('takeout-20261225T010101Z-' + n + '.zip', rows);
  const a = archive('1-001', [['Year/x.jpg', 'red'], ['Year/x.jpg.json', '{}']]);
  const b = archive('1-002', [['Album/x.jpg', 'sky'], ['Album/x.jpg.json', '{}']]);
  const select = async files => {
    await page.setInputFiles('#files', await Promise.all(files.map(input)));
    await page.locator('.dashboard').waitFor();
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
  };
  await select([b, a]);
  assert.equal(await text(page, 'h1'), '1 import risk group');
  assert.equal(await page.locator('[data-section=imports]').getAttribute('aria-pressed'), 'true');
  const paths = await text(page, '.record');
  for (const value of ['IM-001', 'Year/x.jpg', 'Album/x.jpg', a.name, b.name, 'CRC32']) assert(paths.includes(value));
  await layout(page);
  await checkA11y(page);
  const totals = (await save(page, 'totals')).buffer.toString();
  assert.equal(JSON.parse(totals).totals.importRiskGroups, 1);
  assert.equal(JSON.parse(totals).totals.conflictingPaths, 0);
  assert.doesNotMatch(totals, /Album|Year|x\.jpg|IM-001|20261225/);
  const csv = (await save(page, 'csv')).buffer.toString();
  assert.equal(csv.split('"IM-001","verify_originals_by_content_after_import"').length - 1, 2);
  const plan = (await save(page, 'plan')).buffer.toString();
  for (const value of ['IM-001', 'Year/x.jpg', 'Album/x.jpg', a.name, b.name, 'CRC32']) assert(plan.includes(value));
  await click(page, 'language');
  assert.equal(await text(page, 'h1'), '1 组导入去重风险');
  await click(page, 'plan');
  assert.match(await text(page, 'dialog'), /涉及此系列的导入去重风险组数 · 1/);
  await layout(page);
  const downloaded = page.waitForEvent('download');
  await click(page, 'save-plan');
  const file = await downloaded;
  assert.match((await readFile(await file.path())).toString(), /导入后.*逐一核对原件/);
  await file.delete();
  await page.reload();
  await select([a, b, archive('2-001', [['Year/x.jpg', 'sky']])]);
  assert.equal(await text(page, 'h1'), '1 conflicting path');
  assert.match(await text(page, '.dash-head'), /Import risks/);
  await tab(page, 'imports');
  await page.locator('.archive-source').first().waitFor();
  assert.equal(await page.locator('.archive-source').count(), 2);
  assert.doesNotMatch(await text(page, '.record'), /-2-001\.zip/);
  await click(page, 'plan');
  await page.locator('[data-act=remove][data-index="1"]').click();
  await page.locator('dialog[open]').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('[data-section=imports]').count(), 0);
  assert.equal(await text(page, 'h1'), '1 conflicting path');
  await page.context().close();
  console.log('✓ Cross-folder import review, mixed collision, Chinese and English private plans, shareable counts');
}

async function importExampleExport() {
  const page = await session(fileUrl, 390, 844);
  await page.goto(fileUrl + '#import-risk');
  await page.reload();
  await page.locator('.record-head h3', { hasText: 'IMG_0211(1).JPG' }).waitFor();
  assert.equal(await text(page, 'h1'), '1 import risk group');
  await layout(page);
  const share = JSON.parse((await save(page, 'totals')).buffer.toString()).totals;
  assert.equal(share.importRiskGroups, 1);
  assert.equal(share.conflictingPaths, 0);
  const pack = await save(page, 'samples');
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  execFileSync(python, ['-c', [
    'from io import BytesIO', 'from sys import stdin', 'from zipfile import ZipFile',
    'crcs = set()',
    'with ZipFile(BytesIO(stdin.buffer.read())) as z:',
    '    assert len(z.namelist()) == 2 and z.testzip() is None',
    '    for name in z.namelist():',
    '        with ZipFile(BytesIO(z.read(name))) as nested:',
    '            assert nested.testzip() is None',
    '            files = [i for i in nested.infolist() if i.filename.endswith("IMG_0211(1).JPG")]',
    '            assert len(files) == 1 and files[0].file_size == 666',
    '            crcs.add(files[0].CRC)',
    'assert len(crcs) == 2',
  ].join('\n')], { input: pack.buffer });
  await page.context().close();
  console.log('✓ Import risk deep link and two matching example archives');
}

async function responsive() {
  for (const [lang, width] of [['en-US', 320], ['zh-CN', 390], ['en-US', 768], ['zh-CN', 1280]]) {
    const page = await session(url, width, 844, lang);
    await layout(page);
    if (lang === 'zh-CN') assert.match(await text(page, 'h1'), /文件冲突/);
    await click(page, 'help');
    await layout(page);
    await page.keyboard.press('Escape');
    await click(page, 'demo');
    await page.locator('.record').first().waitFor();
    await layout(page);
    if (width === 390) await checkA11y(page);
    await click(page, 'language');
    await layout(page);
    assert.equal(await page.locator('html').getAttribute('lang'), lang === 'zh-CN' ? 'en' : 'zh-CN');
    await click(page, 'plan');
    await layout(page);
    await page.context().close();
  }
  console.log('✓ English and Chinese, 320/390/768/1280 px layouts, automated WCAG A/AA checks');
}

async function largeRun() {
  const page = await session(fileUrl, 1280, 900);
  const tmp = await mkdtemp(resolve('.tmp', 'load-'));
  const paths = [];
  try {
    const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const largeZip = execFileSync(python, ['tests/fixtures/zip64.py'], { maxBuffer: 10 * 1024 * 1024 });
    await page.setInputFiles('#files', { name: 'archive.zip', mimeType: 'application/zip', buffer: largeZip });
    await page.locator('.statline', { hasText: '65,536 media files' }).waitFor({ timeout: 20000 });
    await click(page, 'clear');
    await click(page, 'confirmed');
    console.log('✓ Chrome ZIP64 with 65,536 real entries');
    for (const file of sampleBatch(186569)) {
      const path = join(tmp, file.name);
      await writeFile(path, new Uint8Array(await file.arrayBuffer()));
      paths.push(path);
    }
    const start = performance.now();
    await page.setInputFiles('#files', paths);
    await page.locator('.statline', { hasText: '186,569 media files' }).waitFor({ timeout: 60000 });
    const scan = Math.round(performance.now() - start);
    assert.match(await text(page, '.statline'), /186,569 JSON matches/);
    await layout(page);
    const saved = await save(page, 'ledger');
    const snapshotPath = join(tmp, 'resume.jsonl');
    await writeFile(snapshotPath, saved.buffer);
    paths.push(snapshotPath);
    const resumed = performance.now();
    await page.setInputFiles('#files', snapshotPath);
    await page.locator('.notice', { hasText: 'skipped · 14' }).waitFor({ timeout: 60000 });
    console.log('✓ Chrome 373,138 records, selection to visible report ' + scan +
      ' ms, same-ledger re-import ' + Math.round(performance.now() - resumed) + ' ms');
  } finally {
    await page.context().close();
    for (const path of paths) await unlink(path);
    await rmdir(tmp);
  }
}

async function screenshots() {
  for (const locale of ['en-US', 'zh-CN']) {
    const page = await session(url, 1280, 900, locale);
    await page.goto(url + '#demo');
    await page.reload();
    await page.locator('.record').first().waitFor();
    await page.locator('.occurrence summary').first().click();
    await page.screenshot({ path: 'docs/report-' + locale.slice(0, 2) + '.png', fullPage: true });
    await page.context().close();
  }
}

try {
  browser = await chromium.launch({ ...browserOptions, headless: true });
  console.log('Chrome', browser.version());
  await demoAndExports();
  await livePath();
  await sidecarRegression();
  await coverageRegression();
  await importRiskRegression();
  await importExampleExport();
  await responsive();
  if (stress) await largeRun();
  if (capture) await screenshots();
  assert.deepEqual(errors, []);
  assert.equal(calls.every(target => [fileUrl, url, url + 'index.html'].includes(target)), true);
  console.log('✓ No external network requests, page errors or CSP failures');
} finally {
  if (errors.length) console.error(errors.slice(0, 5));
  await browser?.close();
  server.close();
}
