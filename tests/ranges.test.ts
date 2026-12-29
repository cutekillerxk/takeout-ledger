import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collect, saveLedger } from '../src/core/ledger.ts';
import { MiB } from '../src/core/model.ts';
import type { Archive } from '../src/core/zip.ts';
import { examples, fixtureZip } from '../src/example.ts';
import { openFiles, offerFiles } from '../src/ranges.ts';

function transientFile(errorName: string, failures: number, lastModified = 1_700_000_000_000, delay = 0) {
  const file = new File(['0123456789'], 'disk.zip', { lastModified });
  const slice = file.slice.bind(file);
  const reads: (number | undefined)[][] = [];
  file.slice = (start, end) => {
    reads.push([start, end]);
    const range = slice(start, end);
    if (reads.length <= failures) range.arrayBuffer = async () => {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      throw new DOMException('Read unavailable', errorName);
    };
    return range;
  };
  return { file, reads };
}

async function readSample(file: Archive) {
  const { selection, close } = offerFiles([file]);
  try {
    const [remote] = openFiles(selection);
    return await remote.slice(3, 7).arrayBuffer();
  } finally {
    selection.port.close();
    close();
  }
}

test('a whole-second disk File can recover from transient WebKit NotFoundError on the same range', async () => {
  const { file, reads } = transientFile('NotFoundError', 3);
  assert.equal(new TextDecoder().decode(await readSample(file)), '3456');
  assert.deepEqual(reads, [[3, 7], [3, 7], [3, 7], [3, 7]]);
});

test('other errors and a File with subsecond modification time fail immediately', async () => {
  for (const { file, reads } of [transientFile('NotReadableError', 1), transientFile('NotFoundError', 1, 1_700_000_000_123)]) {
    await assert.rejects(readSample(file), { code: 'readFailed' });
    assert.deepEqual(reads, [[3, 7]]);
  }
});

test('a custom archive reader with a whole-second timestamp never gets disk File retries', async () => {
  let reads = 0;
  const source = {
    name: 'remote.zip', size: 8, lastModified: 1_700_000_000_000,
    slice() {
      reads++;
      throw new DOMException('Unavailable', 'NotFoundError');
    },
  };
  await assert.rejects(readSample(source), { code: 'readFailed' });
  assert.equal(reads, 1);
});

test('persistent NotFoundError stops within the attempt limit and a slow failure gets no new attempt', async () => {
  const blocked = transientFile('NotFoundError', 100);
  await assert.rejects(readSample(blocked.file), { code: 'readFailed' });
  assert(blocked.reads.length > 1 && blocked.reads.length <= 16);
  const slow = transientFile('NotFoundError', 1, undefined, 510);
  await assert.rejects(readSample(slow.file), { code: 'readFailed' });
  assert.deepEqual(slow.reads, [[3, 7]]);
});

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
