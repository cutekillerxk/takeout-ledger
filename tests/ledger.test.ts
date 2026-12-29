import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collect, saveLedger } from '../src/core/ledger.ts';
import { limits, origin, sidecarTarget } from '../src/core/model.ts';
import { examples, fixtureZip } from '../src/example.ts';

test('separates series and preserves unknown archive identities', () => {
  assert.deepEqual(origin('takeout-20261115T005845Z-2-001.zip'),
    { series: '20261115T005845Z-2', ordinal: 1, token: '001', recognized: true });
  assert.equal(origin('takeout-20261115T005845Z-001.zip').series, '20261115T005845Z');
  assert.equal(origin('takeout-20261115T005845Z-1-005 (1).zip').ordinal, 5);
  assert.notEqual(origin('one.zip').series, origin('two.zip').series);
});

test('duplicate indexes move before the extension without erasing a literal index', () => {
  assert.equal(sidecarTarget('IMG.jpg.supplemental-metadata(3516).json'), 'IMG(3516).jpg');
  assert.equal(sidecarTarget('x/IMG(1).JPG.supplemental-metadata(1).json'), 'x/IMG(1)(1).JPG');
  assert.equal(sidecarTarget('IMG.jpg(2).json'), 'IMG(2).jpg');
  assert.equal(sidecarTarget('x/长文件名.MOV.supp.json'), 'x/长文件名.MOV');
  assert.equal(sidecarTarget('IMG.jpg.JSON'), 'IMG.jpg');
  assert.equal(sidecarTarget('metadata.json'), undefined);
  assert.equal(sidecarTarget('IMG.jpg.other.json'), undefined);
});

test('partial scans + saved ledgers + reselected ZIPs converge idempotently', async () => {
  const files = examples();
  const first = await collect([], files.slice(0, 2));
  const snapshot = new File([saveLedger(first.parts)], 'week1.jsonl');
  const { parts, skipped } = await collect([], [snapshot, ...files.reverse(), snapshot]);
  assert.equal(skipped, 4);
  const complete = await collect([], files);
  assert.deepEqual(parts, complete.parts);
  assert.equal(await saveLedger(parts).text(), await saveLedger(complete.parts).text());
  assert.equal((await collect(parts, [snapshot])).skipped, 2);
});

test('same part, different index fails atomically', async () => {
  const [first] = examples();
  const session = (await collect([], [first])).parts;
  const different = fixtureZip(first.name.replace('.zip', ' (1).zip'), [['different.jpg', 'x']]);
  await assert.rejects(collect(session, [examples()[1], different]), { code: 'partConflict' });
  assert.equal(session.length, 1);
});

test('truncated, extra and malformed private ledger data cannot commit', async () => {
  const source = await saveLedger((await collect([], examples())).parts).text();
  for (const data of [
    source.slice(0, source.lastIndexOf('["end"')), source + '[]\n', source.replace('Takeout/', '../'),
    source.replace('["takeout-ledger",1', '["takeout-ledger",2'), 'x'.repeat(limits.lineLength + 1),
    source.replace('Dunes.heic",8', 'Dunes.heic",-1'), '{"title":"this is an ordinary JSON file"}',
  ]) {
    await assert.rejects(collect([], [new File([data], 'bad.jsonl')]), { code: 'badLedger' });
  }
});

test('cancellation, unsupported extensions, and part count limits', async () => {
  await assert.rejects(collect([], examples(), AbortSignal.abort()), { code: 'cancelled' });
  await assert.rejects(collect([], [new File([], 'photos.tgz')]), { code: 'unsupported' });
  await assert.rejects(collect([], Array(limits.parts + 1).fill(examples()[0])), { code: 'tooManyParts' });
});
