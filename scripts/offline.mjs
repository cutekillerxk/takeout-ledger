// Set TEST_BROWSER=firefox or webkit to exercise other installed Playwright engines.
import { chromium, firefox, webkit } from 'playwright-core';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { examples } from '../src/example.ts';

const engine = process.env.TEST_BROWSER || 'chrome';
const options = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' };
const browser = await ({ chrome: chromium, firefox, webkit })[engine].launch(engine === 'chrome' ? options : {});
try {
  const context = await browser.newContext({ locale: 'en-US', offline: true });
  const page = await context.newPage();
  page.setDefaultTimeout(35000);
  const unexpected = [];
  page.on('pageerror', e => unexpected.push(e.message));
  page.on('request', r => { if (/^https?:/.test(r.url())) unexpected.push(r.url()); });
  page.on('console', m => { if (m.type() === 'error') unexpected.push(m.text().slice(0, 120)); });
  const target = pathToFileURL(process.argv[2] || 'dist/index.html').href;
  await page.goto(target);
  const fixtures = await Promise.all(examples().map(async file => ({
    name: file.name, buffer: Buffer.from(await file.arrayBuffer()), mimeType: file.type,
  })));
  await page.setInputFiles('#files', fixtures);
  const ready = () => page.getByText('1 conflicting path', { exact: true }).waitFor();
  await ready();
  await page.click('[data-act=exports]');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-format=ledger]')]);
  const snapshot = await readFile(await download.path());
  assert.match(snapshot.toString(), /takeout-ledger/);
  await page.reload();
  await page.setInputFiles('#files', { name: 'saved.jsonl', buffer: snapshot, mimeType: 'application/x-ndjson' });
  await ready();
  await page.reload();
  await page.click('[data-act=demo]');
  await ready();
  await page.click('[data-act=exports]');
  const [samples] = await Promise.all([page.waitForEvent('download'), page.click('[data-format=samples]')]);
  assert.equal((await readFile(await samples.path())).subarray(0, 2).toString(), 'PK');
  assert.deepEqual(unexpected, []);
  console.log(engine + ' passed file: ZIP import, saved ledger round trip and demo with no network.');
} finally {
  await browser.close();
}
