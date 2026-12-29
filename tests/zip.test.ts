import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { crc32 } from 'node:zlib';
import { readArchive } from '../src/core/zip.ts';
import { examples, fixtureZip } from '../src/example.ts';

const samples = JSON.parse(readFileSync(new URL('./fixtures/samples.json', import.meta.url), 'utf8'));
const file = (key: string) => new File([new Uint8Array(Buffer.from(samples[key], 'base64'))], 'sample.zip');

for (const key of ['classic', 'zip64']) {
  test('independent Python deflate fixture with UTF-8 filenames: ' + key, async () => {
    const part = await readArchive(file(key));
    assert.equal(part.records, 3);
    assert.equal(part.expanded, 426);
    assert.deepEqual(part.entries, [
      ['Takeout/Google 相册/猫.jpeg', 400, crc32('cat-'.repeat(100))],
      ['Takeout/Google 相册/猫.jpeg.json', 20, crc32('{"title":"cat.jpeg"}')],
    ]);
  });
}

test('does not load image data in an uncommented archive', async () => {
  const original = fixtureZip('archive.zip', [['large.jpg', new Uint8Array(4_000_000)]]);
  const reads: number[] = [];
  const part = await readArchive({
    name: original.name, size: original.size,
    slice(a, b) {
      const page = original.slice(a, b);
      reads.push(page.size);
      return page;
    },
  });
  assert.deepEqual(reads, [22, 46 + 'large.jpg'.length]);
  assert.equal(part.entries[0][1], 4_000_000);
});

test('reads the generated demo including counters and MP4', async () => {
  const parts = await Promise.all(examples().map(f => readArchive(f)));
  assert.deepEqual(parts.map(x => x.entries.length), [4, 2, 1, 6]);
  assert(peek(parts[0], 'IMG_0001(1).jpg')?.[2] === crc32('A'.repeat(100)));
  function peek(part: typeof parts[number], suffix: string) {
    return part.entries.find(row => row[0].endsWith(suffix));
  }
});

test('rejects malformed archives instead of returning a partial result', async () => {
  const source = examples()[0];
  const broken = new File([source.slice(0, -1)], 'partial.zip');
  await assert.rejects(readArchive(broken), { code: 'brokenZip' });
  await assert.rejects(readArchive(new File([], 'empty.zip')), { code: 'brokenZip' });
  const body = await source.arrayBuffer();
  const view = new DataView(body);
  const p = view.getUint32(view.byteLength - 6, true);
  view.setUint16(p + 8, 1, true);
  await assert.rejects(readArchive(new File([body], 'test.zip')), { code: 'encrypted' });
  view.setUint16(p + 8, 0, true);
  view.setUint16(view.byteLength - 18, 1, true);
  await assert.rejects(readArchive(new File([body], 'test.zip')), { code: 'multipleDisks' });
  view.setUint16(view.byteLength - 18, 0, true);
  view.setUint16(p + 28, 65_535, true);
  await assert.rejects(readArchive(new File([body], 'test.zip')), { code: 'brokenZip' });
});

test('rejects unsafe paths and invalid numeric ZIP64 offsets', async () => {
  for (const path of ['../image.jpg', 'a/../b.jpg', 'C:/test.png', '/photo.jpg', 'a\\b.jpg', 'ab\u202etxt.jpg']) {
    await assert.rejects(readArchive(fixtureZip('bad.zip', [[path, 'data']])), { code: 'filename' });
  }
  const data = await file('zip64').arrayBuffer();
  new DataView(data).setBigUint64(data.byteLength - 34, 1n << 58n, true);
  await assert.rejects(readArchive(new File([data], 'bad.zip')), { code: 'number' });
});

test('accepts ZIP64 all-ones classic disk fields only with a valid single-disk locator', async () => {
  const body = await file('zip64').arrayBuffer();
  const view = new DataView(body);
  view.setUint32(body.byteLength - 18, 0xffff_ffff, true);
  view.setUint32(body.byteLength - 14, 0xffff_ffff, true);
  assert.equal((await readArchive(new File([body], 'good.zip'))).entries.length, 2);
  view.setUint32(body.byteLength - 26, 2, true);
  await assert.rejects(readArchive(new File([body], 'spanned.zip')), { code: 'multipleDisks' });
});

test('a new ZIP exceeding remaining session capacity fails before reading its index', async () => {
  const original = examples()[0];
  const reads: number[] = [];
  const tracked = {
    name: original.name, size: original.size,
    slice(start?: number, end?: number) {
      const result = original.slice(start, end);
      reads.push(result.size);
      return result;
    },
  };
  const allowance = { records: 3, centralBytes: 20_000, pathCharacters: 20_000 };
  await assert.rejects(readArchive(tracked, undefined, undefined, allowance), { code: 'tooManyRecords' });
  assert.deepEqual(reads, [22]);
  await assert.rejects(readArchive(tracked, undefined, undefined, { ...allowance, records: 10, centralBytes: 1 }),
    { code: 'tooMuchIndex' });
  assert.deepEqual(reads, [22, 22]);
  await assert.rejects(readArchive(tracked, undefined, undefined, { ...allowance, records: 10, pathCharacters: 1 }),
    { code: 'tooManyPaths' });
});
