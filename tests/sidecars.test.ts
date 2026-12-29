import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze, resultPage } from '../src/core/analyze.ts';
import { collect, saveLedger } from '../src/core/ledger.ts';
import { sidecarTarget } from '../src/core/model.ts';
import { privatePlan, staging } from '../src/core/plan.ts';
import { privateCSV, publicReport } from '../src/core/reports.ts';
import { examples, fixtureZip, type SampleRecord } from '../src/example.ts';

const zip = (number: string, rows: SampleRecord[]) =>
  fixtureZip('takeout-20261115T005845Z-' + number + '.zip', rows);
const inspect = async (...files: File[]) => analyze((await collect([], files)).parts);

test('JSON-only collisions remain visible before the parent media ZIP arrives', async () => {
  const one = zip('1-001', [['present.jpg', 'a'], ['present.jpg.json', '{}'], ['gone.jpg.json', '{"date":1}']]);
  const two = zip('1-002', [['gone.jpg.json', '{"date":2}']]);
  const a = await inspect(one, two);
  assert.equal(a.summary.matched, 1);
  assert.equal(a.summary.unpairedNotes, 2);
  assert.equal(a.conflicts.length, 1);
  assert.equal(a.conflicts[0].withinSeries, true);
  assert.equal(a.conflicts[0].risk, 'metadata');
  assert.deepEqual(a.conflicts[0].items.map(x => x.entry[0]), ['gone.jpg.json', 'gone.jpg.json']);
  assert.deepEqual(a.conflicts[0].items.map(x => x.volume), [0, 1]);
  assert.equal(resultPage(a, 'conflicts', 'gone.jpg.json').total, 1);
  assert.equal(a.summary.series[0].risks, 1);
  assert.equal((await privateCSV(a).text()).split('"metadata"').length, 3);
  assert.doesNotMatch(await publicReport(a.summary).text(), /present|gone|20261115/);

  const b = await inspect(one, two, zip('1-003', [['gone.jpg', 'restored']]));
  assert.equal(b.conflicts.length, 1);
  assert.equal(b.conflicts[0].risk, 'ambiguous');
  assert.equal(b.conflicts[0].items.length, 3);
  assert.equal(b.media.find(x => x.entry[0] === 'gone.jpg')?.note, undefined);
});

test('case and Unicode variants warn on actual JSON paths without pairing by folded name', async () => {
  for (const [photo, variant] of [['present.jpg', 'PRESENT.JPG.json'], ['café.jpg', 'cafe\u0301.jpg.json']]) {
    const a = await inspect(zip('1-001', [[photo, 'A'], [photo + '.json', 'first']]),
      zip('1-002', [[variant, 'second']]));
    assert.equal(a.summary.matched, 1);
    assert.equal(a.summary.unpairedNotes, 1);
    assert.equal(a.conflicts.length, 1);
    assert.equal(a.conflicts[0].withinSeries, true);
    assert.equal(a.conflicts[0].risk, 'portable');
    assert.deepEqual(a.conflicts[0].items.map(item => item.entry[0]).sort(), [photo + '.json', variant].sort());
    assert.equal(a.media[0].note?.entry[0], photo + '.json');
    assert.equal(a.media[0].note?.volume, 0);
    assert.equal((await privateCSV(a).text()).split('"portable"').length, 3);
  }
});

test('orphan JSON variants, distinct suffixes and true index repeats are separate cases', async () => {
  const a = await inspect(
    zip('1-001', [['folder/x.jpg.json', 'a'], ['y.jpg.json', 'same'], ['z.jpg.s.json', 'a']]),
    zip('2-001', [['Folder/X.jpg.JSON', 'a'], ['y.jpg.json', 'same'], ['z.jpg.json', 'b']]),
  );
  assert.equal(a.media.length, 0);
  assert.equal(a.conflicts.length, 1);
  assert.equal(a.conflicts[0].risk, 'portable');
  assert.equal(a.conflicts[0].withinSeries, false);
  assert.equal(a.repeats.length, 1);
  assert.equal(a.repeats[0].items[0].entry[0], 'y.jpg.json');
  assert.equal(a.summary.unpairedNotes, 6);
  assert.deepEqual(a.summary.series.map(s => s.risks), [1, 1]);
});

test('mixed media and sidecar collisions are one finding with their within-series warning intact', async () => {
  const a = await inspect(
    zip('1-001', [['present.jpg', 'A'], ['present.jpg.json', '1']]),
    zip('1-002', [['present.jpg.json', '2']]),
    zip('2-001', [['present.jpg', 'B'], ['present.jpg.json', '3']]),
  );
  assert.equal(a.conflicts.length, 1);
  assert.equal(a.conflicts[0].risk, 'content');
  assert.equal(a.conflicts[0].withinSeries, true);
  assert.equal(a.conflicts[0].items.filter(item => item.state === 'ambiguousNote').length, 2);
  assert.equal(a.summary.ambiguous, 3);
  assert.equal(a.summary.matched, 1);
  assert.deepEqual(a.summary.series.map(s => s.risks), [1, 1]);
  assert.equal(resultPage(a, 'conflicts', 'present.jpg.json').total, 1);
  assert.deepEqual((await inspect(...examples())).summary.counts, {
    media: 7, repeats: 1, conflicts: 1, imports: 0, split: 1, loose: 1,
  });
});

test('a case-only sidecar overlap escalates an otherwise repeated media path just once', async () => {
  const a = await inspect(zip('1-001', [['x.jpg', 'a'], ['x.jpg.json', '{}']]),
    zip('2-001', [['x.jpg', 'a'], ['x.jpg.JSON', '{}']]));
  assert.equal(a.conflicts.length, 1);
  assert.equal(a.conflicts[0].risk, 'portable');
  assert.equal(a.repeats.length, 0);
});

test('short suffixes from Immich discussion #12292 and an indexed variant match exact stems only', async () => {
  const stem = 'Camera_20230128_120000_PIC-shared_via_';
  const names = ['AA.jpg', 'BBB.jpg', 'CC(2).jpg', 'DD.jpg'];
  const notes = ['AA.jpg.s.json', 'BBB.jpg..json', 'CC.jpg.s(2).json', 'DD.jpg.su.json'];
  const originals = zip('1-001', names.map(n => [stem + n, 'photo']));
  const metadata = zip('1-002', notes.map(n => [stem + n, '{}']));
  const { parts } = await collect([], [originals, metadata]);
  const snapshot = new File([saveLedger(parts)], 'index.jsonl');
  const a = await inspect(snapshot);
  assert.equal(a.split.length, 4);
  assert.equal(a.summary.matched, 4);
  assert.equal(a.loose.length, 0);
  assert.deepEqual(a.media.map(x => x.note?.entry[0]), notes.map(n => stem + n));
  assert.equal((await collect(parts, [snapshot])).skipped, 2);
  for (const unsupported of ['x.jpg...json', 'x.jpg.ss.json', 'x.jpg.sx.json', 'x.s.json', 'x.jpg.s().json',
    'x.jpg.s(-1).json', 'x.jpg.s(2)extra.json']) assert.equal(sidecarTarget(unsupported), undefined);
  const ambiguous = await inspect(zip('1-001', [['x.jpg', 'photo'], ['x.jpg.s.json', '{}'], ['x.jpg..json', 'two']]));
  assert.equal(ambiguous.summary.ambiguous, 3);
  assert.equal(ambiguous.summary.matched, 0);
  assert.equal(ambiguous.conflicts.length, 1);
  assert.equal(ambiguous.conflicts[0].items.length, 3);
});

test('unknown ZIP folders are stable after resuming, inserting, removing and changing selection order', async () => {
  const [a, b, c] = ['Family-A.zip', 'Family-B.zip', 'Family-C.zip'].map(n => fixtureZip(n, [['same.jpg', n]]));
  const { parts } = await collect([], [c, b]);
  const snapshot = new File([saveLedger(parts)], 'batch.jsonl');
  const folders = (s: ReturnType<typeof analyze>['summary']) =>
    Object.fromEntries(s.volumes.map(v => [v.name, staging(s.series[v.series])]));
  const original = folders(analyze(parts).summary);
  const resumed = await inspect(a, snapshot);
  const all = folders(resumed.summary);
  assert.equal(all[b.name], original[b.name]);
  assert.equal(all[c.name], original[c.name]);
  assert.equal(all[c.name], folders((await inspect(c)).summary)[c.name]);
  assert.equal(new Set(Object.values(all)).size, 3);
  assert.deepEqual(all, folders((await inspect(c, b, a)).summary));
  assert.match(await privatePlan(resumed.summary, false).text(), new RegExp(original[b.name]));
  assert.doesNotMatch(await publicReport(resumed.summary).text(), /Family|isolated-/);
});

test('unknown names produce safe, distinct folder components on Windows, even for aliases and Unicode', async () => {
  const names = ['CON.zip', 'PRN.zip', 'photo.zip', 'photo (1).zip', 'PHOTO.ZIP', 'a*.zip',
    'a?.zip', 'é.zip', 'e\u0301.zip', 'x'.repeat(245) + '.zip'];
  const files = names.map(name => fixtureZip(name, [['sample.jpg', 'a']]));
  const a = await inspect(...files);
  const folders = a.summary.series.map(series => staging(series));
  assert.equal(new Set(folders.map(folder => folder.toLowerCase())).size, names.length);
  for (const folder of folders) assert.match(folder, /^isolated-[a-f0-9]{16}\/$/);
  const other = fixtureZip('CON.zip', [['sample.jpg', 'b']]);
  assert.notEqual(staging((await inspect(files[0])).summary.series[0]), staging((await inspect(other)).summary.series[0]));
  await assert.rejects(collect([], [files[0], other]), { code: 'partConflict' });
  const original = zip('2-001', [['x.jpg', '1']]);
  const alias = new File([original], original.name.replace('.zip', ' (1).zip'));
  const known = await collect([], [alias, original]);
  assert.equal(known.skipped, 1);
  assert.equal(staging(analyze(known.parts).summary.series[0]), '20261115T005845Z-2/');
});

test('v1 snapshots stay readable and skipped records require a fresh scan, never silent replacement', async () => {
  const raw = zip('1-001', [['x.jpg', 'a'], ['x.jpg.s.json', '{}']]);
  const current = await collect([], [raw]);
  const original = current.parts[0];
  const legacy = new File([saveLedger([{ ...original, entries: [original.entries[0]] }])], 'legacy.jsonl');
  const saved = new File([saveLedger(current.parts)], 'current.jsonl');
  const old = await collect([], [legacy]);
  assert.equal(old.restoredSubset, true);
  assert.equal(analyze(old.parts).summary.unpairedMedia, 1);
  assert.equal((await collect(old.parts, [legacy])).skipped, 1);
  await assert.rejects(collect(old.parts, [raw]), { code: 'partConflict' });
  await assert.rejects(collect(current.parts, [legacy]), { code: 'partConflict' });
  assert.equal(analyze(old.parts).summary.matched, 0);
  const fresh = await collect([], [saved]);
  assert.equal(fresh.restoredSubset, false);
  assert.deepEqual(fresh.parts, current.parts);
  assert.equal(analyze(fresh.parts).summary.matched, 1);
});
