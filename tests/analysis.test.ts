import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { analyze, resultPage } from '../src/core/analyze.ts';
import { collect, saveLedger } from '../src/core/ledger.ts';
import { privatePlan } from '../src/core/plan.ts';
import { privateCSV, publicReport } from '../src/core/reports.ts';
import { examples, fixtureZip, type SampleRecord } from '../src/example.ts';

const zip = (n: string, files: SampleRecord[]) => fixtureZip('takeout-20261115T005845Z-' + n + '.zip', files);
const inspect = async (...files: File[]) => analyze((await collect([], files)).parts);

test('immich-go #1473: 100 and 200 byte namesakes each retain their own indexed JSON', async () => {
  const media = 'Photos from 2025/IMG_0001(1).jpg';
  const json = 'Photos from 2025/IMG_0001.jpg.supplemental-metadata(1).json';
  const a = zip('1-001', [[media, 'A'.repeat(100)], [json, '{"date":"earlier"}']]);
  const b = zip('2-001', [[media, 'B'.repeat(200)], [json, '{"date":"later"}']]);
  const result = await inspect(b, a);
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].risk, 'content');
  assert.equal(result.conflicts[0].withinSeries, false);
  assert.deepEqual(result.media.map(x => [x.entry[1], x.volume, x.note?.volume, x.note?.entry[1]]),
    [[100, 0, 0, 18], [200, 1, 1, 16]]);
  assert.equal(result.loose.length, 0);
  const ledger = saveLedger((await collect([], [a])).parts);
  const resumed = await inspect(new File([ledger], 'first.jsonl'), b);
  assert.deepEqual(resumed, result);
});

test('equal-size collisions, note disagreement, and Unicode path folds remain distinguishable', async () => {
  const part = (id: string, digit: string, spelling: string) => zip(id, [
    ['x.jpg', digit], ['y.jpg', 'x'], ['y.jpg.json', digit], [spelling, 'copy'], ['z.jpg', 'same'],
  ]);
  const result = await inspect(part('1-001', '1', 'É.jpg'), part('2-001', '2', 'e\u0301.JPG'));
  assert.deepEqual(result.conflicts.map(x => x.risk).sort(), ['content', 'metadata', 'portable']);
  assert.equal(result.repeats[0].items[0].entry[0], 'z.jpg');
});

test('a media item never borrows JSON from an unrelated series or folder', async () => {
  const result = await inspect(zip('1-001', [['A/x.jpg', 'a'], ['B/x.jpg.json', '{}']]),
    zip('2-001', [['A/x.jpg.json', '{}']]));
  assert.equal(result.summary.matched, 0);
  assert.equal(result.summary.unpairedMedia, 1);
  assert.equal(result.summary.unpairedNotes, 2);
});

test('same-series ambiguity stays visible; no last-write-wins behavior', async () => {
  const result = await inspect(zip('1-001', [['x.jpg', 'a'], ['x.jpg.json', '1'], ['x.jpg.json', '2']]));
  assert.equal(result.media[0].note, undefined);
  assert.equal(result.summary.ambiguous, 3);
  assert.equal(result.conflicts[0].risk, 'ambiguous');
  assert.equal(result.conflicts[0].withinSeries, true);
});

test('cross-volume dependencies compose transitively, with series-local gaps', async () => {
  const result = await inspect(
    zip('1-001', [['a.jpg', 'a']]),
    zip('1-003', [['a.jpg.json', '{}'], ['b.mp4', 'b']]),
    zip('1-004', [['b.mp4.supplemental-metadata.json', '{}']]),
    zip('2-002', [['c.jpg', 'c']]),
  );
  const { clusters, series, missingParts } = result.summary;
  assert.deepEqual(series.map(s => s.gaps), [[[2, 2]], [[1, 1]]]);
  assert.equal(missingParts, 2);
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].pairs, 2);
  assert.deepEqual(clusters[0].volumes, [0, 1, 2]);
  assert.equal(clusters[0].bytes, series[0].bytes);
  assert.equal(result.split.length, 2);
});

test('unknown archive names get isolated; unrelated files stay out of the ledger', async () => {
  const result = await inspect(
    fixtureZip('Family.zip', [['x.mp4', '1'], ['family.txt', 'x']]),
    fixtureZip('Archive.zip', [['x.mp4.json', '{}'], ['metadata.json', '{}']]),
  );
  assert.equal(result.summary.unknownArchives, 2);
  assert.equal(result.summary.matched, 0);
  assert.equal(result.summary.records, 4);
  assert.equal(result.summary.recognizedNotes, 1);
});

test('demo totals, search, pages and anonymized export are consistent', async () => {
  const result = await inspect(...examples());
  assert.deepEqual(result.summary.counts, { media: 7, repeats: 1, conflicts: 1, imports: 0, split: 1, loose: 1 });
  assert.equal(resultPage(result, 'media', 'IMG_0001').total, 2);
  assert.equal(resultPage(result, 'conflicts', 'absent').total, 0);
  assert.equal(resultPage(result, 'media', 'dunes', 77).page, 1);
  const report = await publicReport(result.summary).text();
  assert.doesNotMatch(report, /takeout-|005845|jpg|heic|Dunes|2025|IMG_/);
  assert.equal(JSON.parse(report).totals.splitMatches, 1);
});

test('private CSV distinguishes risky same-name occurrences and quotes spreadsheet formulas', async () => {
  const result = await inspect(zip('1-001', [['=HYPERLINK("x").jpg', 'one']]),
    zip('2-001', [['=HYPERLINK("x").jpg', 'two']]));
  const csv = await privateCSV(result).text();
  assert.match(csv, /"'\=HYPERLINK\(""x""\)\.jpg"/);
  assert.equal(csv.split('\r\n').length, 4);
  assert.equal(csv.split('"content"').length, 3);
});

test('large duplicate groups remain bounded in worker page responses', async () => {
  const result = await inspect(zip('1-001', Array(200).fill(['x.jpg', 'same'])));
  const row = resultPage(result, 'repeats').rows[0];
  assert.equal(row.items.length, 8);
  assert.equal(row.omitted, 192);
  assert.equal(resultPage(result, 'media').pages, 10);
});

test('private plan preserves series folders, numbering gaps, disk estimates and linked groups', async () => {
  const result = await inspect(
    zip('1-001', [['photo.jpg', 'a']]),
    zip('1-003', [['photo.jpg.json', '{}']]),
    zip('2-001', [['photo.jpg', 'b']]),
  );
  const en = await privatePlan(result.summary, false).text();
  assert.match(en, /Check these part numbers · 002/);
  assert.match(en, /S02 · 20261115T005845Z-2\//);
  assert.match(en, /Pairs · 1/);
  assert.match(en, /Expanded bytes · 4/);
  assert.match(await privatePlan(result.summary, true).text(), /按 JSON 文件名关联的分卷/);
});
