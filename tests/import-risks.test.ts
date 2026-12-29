import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { analyze, resultPage } from '../src/core/analyze.ts';
import { collect, saveLedger } from '../src/core/ledger.ts';
import { privatePlan } from '../src/core/plan.ts';
import { privateCSV, publicReport } from '../src/core/reports.ts';
import { fixtureZip, type SampleRecord } from '../src/example.ts';

const zip = (n: string, entries: SampleRecord[]) => fixtureZip('takeout-20261225T010101Z-' + n + '.zip', entries);
const scan = async (...files: File[]) => analyze((await collect([], files)).parts);
const photo = 'IMG_0211(1).JPG';
const note = 'IMG_0211.JPG.supplemental-metadata(1).json';
const year = 'Takeout/Google Photos/Photos from 2021/';
const album = 'Takeout/Google Photos/Family/';
const a = zip('1-001', [[year + photo, 'red'], [year + note, '{}']]);
const b = zip('1-002', [[album + photo, 'sky'], [album + note, '{"other":1}']]);

test('immich-go #1473: same filename and size in different folders, distinct CRCs and exact JSON matches', async () => {
  const r = await scan(a, b);
  assert.equal(r.summary.counts.imports, 1);
  assert.equal(r.summary.counts.conflicts, 0);
  assert.equal(r.summary.counts.repeats, 0);
  assert.equal(r.summary.matched, 2);
  assert.equal(r.summary.series[0].importGroups, 1);
  assert.equal(r.summary.series[0].risks, 0);
  assert.deepEqual(r.imports[0].items.map(x => [x.entry[0], x.note?.entry[0], x.importGroup, x.risk]), [
    [year + photo, year + note, 1, undefined], [album + photo, album + note, 1, undefined],
  ]);
  assert.equal(resultPage(r, 'imports', 'Family').total, 1);
  assert.equal(resultPage(r, 'imports', 'supplemental-metadata').total, 1);
  assert.equal(resultPage(r, 'imports', 'unknown').total, 0);
  assert.deepEqual(await scan(b, a), r);
  const { parts } = await collect([], [a]);
  const ledger = new File([saveLedger(parts)], 'before.jsonl');
  assert.deepEqual(await scan(ledger, b), r);
  assert.equal((await scan(a)).summary.counts.imports, 0);
});

test('a group spanning series counts once and keeps its import warning separate from the path result', async () => {
  const r = await scan(a, zip('2-001', [[album + photo, 'sky']]), zip('3-001', [['Trip/' + photo, 'ice']]));
  assert.equal(r.summary.counts.imports, 1);
  assert.equal(r.imports[0].items.length, 3);
  assert.deepEqual(r.summary.series.map(s => s.importGroups), [1, 1, 1]);
  assert.deepEqual(r.summary.series.map(s => s.risks), [0, 0, 0]);
});

test('album copies, size changes, case variants, sidecars and path-only collisions do not trigger import warnings', async () => {
  const r = await scan(a, zip('2-001', [
    [album + photo, 'red'], [album + note, '{"other":1}'],
    ['Trip/' + photo, 'larger'], ['Other/' + photo.toLowerCase(), 'sky'],
    ['X/only.jpg.json', 'a'], ['Y/only.jpg.json', 'b'],
    ['Å/path.jpg', 'a'], ['A\u030a/path.jpg', 'b'], ['Folder/only.jpg', 'a'], ['folder/only.jpg', 'b'],
  ]));
  assert.equal(r.summary.counts.imports, 0);
  assert.equal(r.summary.counts.conflicts, 2);
  const samePath = await scan(a, zip('2-001', [[year + photo, 'sky']]));
  assert.equal(samePath.summary.counts.conflicts, 1);
  assert.equal(samePath.summary.counts.imports, 0);
});

test('mixed groups only flag entries with a different CRC in another folder', async () => {
  // A/red has a path conflict but no different-CRC copy elsewhere. A/sky
  // has both risks. B/red has an import warning only.
  const r = await scan(zip('1-001', [['A/x.jpg', 'red']]), zip('2-001', [['A/x.jpg', 'sky']]),
    zip('3-001', [['B/x.jpg', 'red']]));
  assert.equal(r.summary.counts.conflicts, 1);
  assert.equal(r.summary.counts.imports, 1);
  assert.deepEqual(r.imports[0].items.map(x => x.volume), [1, 2]);
  assert.deepEqual(r.media.map(x => [x.risk, x.importGroup]), [
    ['content', undefined], ['content', 1], [undefined, 1],
  ]);
  assert.deepEqual(r.summary.series.map(s => s.importGroups), [0, 1, 1]);
  assert.deepEqual(r.summary.series.map(s => s.risks), [1, 1, 0]);
  const csv = await privateCSV(r).text();
  assert.equal(csv.split('"content"').length - 1, 2);
  assert.equal(csv.split('"IM-001"').length - 1, 2);
});

test('one group per filename and byte count, with both CRCs visible before the eight-row preview limit', async () => {
  const copies: SampleRecord[] = Array.from({ length: 25 }, (_, n) => ['folder' + n + '/x.jpg', 'red']);
  const r = await scan(zip('1-001', [...copies, ['Z/x.jpg', 'sky'], ['a/x.jpg', '1'], ['b/x.jpg', '2']]));
  assert.equal(r.imports.length, 2);
  const page = resultPage(r, 'imports', 'folder9');
  assert.equal(page.total, 1);
  const row = page.rows[0];
  assert.equal(row.items.length, 8);
  assert.equal(row.omitted, 18);
  assert.notEqual(row.items[0].entry[2], row.items[1].entry[2]);
  assert(row.items.some(x => x.entry[0] === 'folder9/x.jpg'));
  assert.equal((await privateCSV(r).text()).split('verify_originals_by_content_after_import').length - 1, 28);
});

test('private exports identify the ZIPs, paths and action while the shareable report contains only totals', async () => {
  const r = await scan(a, b);
  const csv = await privateCSV(r).text();
  assert.match(csv, /"import_group","import_action"/);
  assert.equal(csv.split('"IM-001","verify_originals_by_content_after_import"').length - 1, 2);
  for (const zh of [true, false]) {
    const plan = await privatePlan(r.summary, zh, r.imports).text();
    for (const value of ['IM-001', a.name, b.name, year + photo, album + photo, 'CRC32']) assert(plan.includes(value));
    assert.match(plan, zh ? /导入后.*核对.*原件/ : /after import.*verify.*original/i);
  }
  const share = await publicReport(r.summary).text();
  assert.equal(JSON.parse(share).totals.importRiskGroups, 1);
  assert(Object.values(JSON.parse(share).totals).every(Number.isSafeInteger));
  assert.doesNotMatch(share, /20261225|\.zip|IMG_|Family|JPG|IM-001|CRC32/i);
});

test('one large repeated-name bucket has bounded result pages and one review group', async () => {
  const entries: SampleRecord[] = Array.from({ length: 20_000 }, (_, i) => ['albums/' + i + '/x.jpg', 'one']);
  const r = await scan(zip('1-001', [...entries, ['last/x.jpg', 'two']]));
  assert.equal(r.summary.counts.imports, 1);
  assert.equal(r.imports[0].items.length, entries.length + 1);
  assert.equal(resultPage(r, 'imports').rows[0].omitted, entries.length + 1 - 8);
});
