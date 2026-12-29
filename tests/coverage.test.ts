import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/core/analyze.ts';
import { collect, saveLedger } from '../src/core/ledger.ts';
import { isMedia, sidecarTarget } from '../src/core/model.ts';
import { privatePlan } from '../src/core/plan.ts';
import { privateCSV, publicReport } from '../src/core/reports.ts';
import { examples, fixtureZip, type SampleRecord } from '../src/example.ts';

const base = 'Takeout/Google Photos/Photos from 2020/';
const zip = (id: string, entries: SampleRecord[]) => fixtureZip('takeout-20261228T120000Z-' + id + '.zip',
  entries.map(([name, payload]) => [base + name, payload]));
const jpeg: SampleRecord[] = [['still.jpg', 'photo'], ['still.jpg.supplemental-metadata.json', '{}']];
const pair = (ext: string, byte: string): SampleRecord[] => [
  ['signal.' + ext, byte.repeat(100)], ['signal.' + ext + '.json', '{"date":"' + byte + '"}'],
];

test('3GPP extension and sidecars use exact names and keep the existing 3GP and 3G2 checks', async () => {
  for (const ext of ['3gpp', '3GPP', '3gPp', '3GP', '3g2']) {
    assert(isMedia('signal.' + ext));
    assert.equal(sidecarTarget('signal.' + ext + '.json'), 'signal.' + ext);
    assert.equal(sidecarTarget('signal.' + ext + '.supplemental-metadata(1).json'), 'signal(1).' + ext);
  }
  for (const ext of ['3gppp', '3gpp2', '3gpp.bak', '3g2p', '3g', '3gp1']) {
    assert(!isMedia('signal.' + ext));
    assert.equal(sidecarTarget('signal.' + ext + '.json'), undefined);
  }
  const media = zip('1-001', [['signal.3GPP', 'clip']]);
  const json = zip('1-002', [['signal.3GPP.json', '{}']]);
  const split = analyze((await collect([], [json, media])).parts);
  assert.equal(split.summary.counts.split, 1);
  assert.equal(split.summary.recordsOutsideChecks, 0);
  assert.equal(split.split[0].note?.entry[0], base + 'signal.3GPP.json');
  const mismatch = analyze((await collect([], [media, zip('1-002', [['signal.3gpp.json', '{}']])])).parts);
  assert.equal(mismatch.summary.matched, 0);
  assert.equal(mismatch.loose.length, 2);
});

test('3GPP collision beside a normal JPEG matches the 3GP control in separate Takeout series', async () => {
  for (const ext of ['3gpp', '3gp']) {
    const first = zip('1-001', [...jpeg, ...pair(ext, 'A')]);
    const second = zip('2-001', pair(ext, 'B'));
    const r = analyze((await collect([], [first, second])).parts);
    assert.equal(r.summary.records, 6);
    assert.equal(r.summary.recordsOutsideChecks, 0);
    assert.equal(r.summary.counts.media, 3);
    assert.equal(r.summary.matched, 3);
    assert.equal(r.summary.counts.conflicts, 1);
    assert.equal(r.summary.counts.imports, 0);
    assert.equal(r.conflicts[0].risk, 'content');
    assert.deepEqual(r.conflicts[0].items.map(x => [x.entry[0], x.volume, x.note?.volume]), [
      [base + 'signal.' + ext, 0, 0], [base + 'signal.' + ext, 1, 1],
    ]);
  }
});

test('same-size downloads with changed 3GPP data cannot be skipped as the same index', async () => {
  const first = zip('1-001', [...jpeg, ...pair('3gpp', 'A')]);
  const identical = new File([first], first.name.replace('.zip', ' (1).zip'));
  const [media, note] = pair('3gpp', 'A');
  const [otherMedia, otherNote] = pair('3gpp', 'B');
  const { parts } = await collect([], [first]);
  const snapshot = new File([saveLedger(parts)], 'before.jsonl');
  assert.equal((await collect([], [snapshot, identical])).skipped, 1);
  for (const changed of [[otherMedia, note], [media, otherNote], [otherMedia, otherNote]]) {
    const alias = zip('1-001 (1)', [...jpeg, ...changed]);
    assert.equal(alias.size, first.size);
    await assert.rejects(collect([], [snapshot, alias]), { code: 'partConflict' });
    await assert.rejects(collect([], [alias, snapshot]), { code: 'partConflict' });
  }
});

test('old v1 ledger stays readable and carries the rescan hint through later additions', async () => {
  const first = zip('1-001', [...jpeg, ...pair('3gpp', 'A')]);
  const { parts } = await collect([], [first]);
  const partial = { ...parts[0], entries: parts[0].entries.filter(x => x[0].includes('still.jpg')) };
  const snapshot = new File([saveLedger([partial])], 'older.jsonl');
  const older = await collect([], [snapshot]);
  assert.equal(older.restoredSubset, true);
  assert.equal(analyze(older.parts).summary.recordsOutsideChecks, 2);
  const extended = await collect(older.parts, [zip('1-002', [['extra.jpg', 'x']])]);
  assert.equal(extended.restoredSubset, true);
  assert.equal(analyze(extended.parts).summary.recordsOutsideChecks, 2);
  const alias = new File([first], first.name.replace('.zip', ' (1).zip'));
  await assert.rejects(collect(older.parts, [alias]), { code: 'partConflict' });
  assert.equal(await saveLedger(older.parts).text(), await snapshot.text());
  const fresh = await collect([], [alias]);
  assert.equal(analyze(fresh.parts).summary.recordsOutsideChecks, 0);
  assert.equal(fresh.restoredSubset, false);
  const saved = await saveLedger(fresh.parts).text();
  assert.match(saved, /^\["takeout-ledger",1,1\]\n/);
  assert.deepEqual((await collect([], [new File([saved], 'current.jsonl')])).parts, fresh.parts);
});

test('the coverage count includes directories and unsupported records but no omitted names or duplicate parts', async () => {
  const raw = zip('1-001', [...jpeg, ['secret-folder/', ''], ['album-description.json', '{}'],
    ['unsupported.unlisted', 'x'], ['loose.jpg', 'no sidecar'], ['orphan.jpg.json', '{}']]);
  const { parts, skipped, restoredSubset } = await collect([], [raw, raw]);
  assert.equal(skipped, 1);
  assert.equal(restoredSubset, false);
  const r = analyze(parts);
  assert.equal(r.summary.records, 7);
  assert.equal(r.summary.recordsOutsideChecks, 3);
  assert.equal(r.summary.counts.loose, 2);
  assert.equal(r.summary.recordsOutsideChecks + r.summary.counts.media + r.summary.recognizedNotes, r.summary.records);
  const json = await publicReport(r.summary).text();
  assert.equal(JSON.parse(json).totals.recordsOutsideChecks, 3);
  const ledger = await saveLedger(parts).text();
  const plan = await privatePlan(r.summary, false).text();
  assert.match(plan, /Index records outside checks · 3/);
  for (const text of [ledger, json, await privateCSV(r).text(), plan]) {
    assert.doesNotMatch(text, /secret-folder|album-description|unsupported\.unlisted/);
  }
  assert.doesNotMatch(json, /still|20261228|loose|orphan|\.jpg/);
  const restored = await collect([], [new File([ledger], 'saved.jsonl')]);
  assert.equal(analyze(restored.parts).summary.recordsOutsideChecks, 3);
  assert.equal(await saveLedger(restored.parts).text(), ledger);
  for (const demo of [examples(), examples(true)]) {
    assert.equal(analyze((await collect([], demo)).parts).summary.recordsOutsideChecks, 0);
  }
});
