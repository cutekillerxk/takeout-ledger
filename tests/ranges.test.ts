import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collect, saveLedger } from '../src/core/ledger.ts';
import { MiB } from '../src/core/model.ts';
import { examples, fixtureZip } from '../src/example.ts';
import { openFiles, offerFiles } from '../src/ranges.ts';

test('ZIP and saved index survive a transferred channel without reading a large photo', async () => {
  const zip = fixtureZip('part.zip', [['moon.jpg', new Uint8Array(3 * MiB)]]);
  const { parts } = await collect([], examples());
  const ledger = new File([saveLedger(parts)], 'index.jsonl');
  const reads: number[] = [];
  const { selection, close } = offerFiles([{
    name: zip.name, size: zip.size,
    slice(start, end) {
      reads.push(end - start);
      assert(start >= 3 * MiB);
      return zip.slice(start, end);
    },
  }, ledger]);
  const remote = structuredClone(selection, { transfer: [selection.port] });
  try {
    const result = await collect([], openFiles(remote));
    assert.deepEqual(result, await collect([], [zip, ledger]));
    assert.deepEqual(reads, [22, 46 + 'moon.jpg'.length]);
  } finally {
    remote.port.close();
    close();
  }
});

test('oversized and invalid requests fail before I/O, then a valid range still works', async () => {
  const { selection, close } = offerFiles([new File([new Uint8Array(2 * MiB)], 'demo.zip')]);
  try {
    const [file] = openFiles(selection);
    for (const [start, end] of [[0, MiB + 1], [-1, 10], [10, 3], [1.2, 5]]) {
      await assert.rejects(file.slice(start, end).arrayBuffer(), { code: 'readFailed' });
    }
    assert.equal((await file.slice(5, 12).arrayBuffer()).byteLength, 7);
  } finally {
    selection.port.close();
    close();
  }
});

test('an interrupted read fails the whole batch without replacing the original session', async () => {
  const [first, next, blocked] = examples();
  const { parts } = await collect([], [first]);
  const { selection, close } = offerFiles([next, {
    name: blocked.name, size: blocked.size,
    slice() { throw new Error('selection no longer accessible'); },
  }]);
  try {
    await assert.rejects(collect(parts, openFiles(selection)), { code: 'readFailed' });
    assert.deepEqual(parts, (await collect([], [first])).parts);
  } finally {
    selection.port.close();
    close();
  }
});
