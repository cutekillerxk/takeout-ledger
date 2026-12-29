import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32 } from 'node:zlib';
import { readArchive } from '../src/core/zip.ts';

// A 257-byte ZIP64 fixture created and reopened with Python's zipfile.
// Its BytesIO wrapper adds 2**33 + 123 to tell() and subtracts it on every
// absolute seek(). The start of the member, the directory and its end record
// are all beyond 8 GiB. No large file or media payload is needed.
const base = 2 ** 33 + 123;
const tail = 'UEsDBBQAAAAAAAAAIQDvdCYGAwAAAAMAAAAiAAAAVGFrZW91dC9Hb29nbGUgUGhvdG9zLzIwMjQvc2t5LmpwZ3Nr'
  + 'eVBLAQItAy0AAAAAAAAAIQDvdCYGAwAAAAMAAAAiAAwAAAAAAAAAAACkgf////9UYWtlb3V0L0dvb2dsZSBQaG90'
  + 'b3MvMjAyNC9za3kuanBnAQAIAHsAAAACAAAAUEsGBiwAAAAAAAAALQAtAAAAAAAAAAAAAQAAAAAAAAABAAAAAAAA'
  + 'AFwAAAAAAAAAvgAAAAIAAABQSwYHAAAAABoBAAACAAAAAQAAAFBLBQYAAAAAAQABAFwAAAD/////AAA=';

test('ZIP64 reads preserve offsets above 8 GiB without touching the logical stub or member', async () => {
  const bytes = new Blob([new Uint8Array(Buffer.from(tail, 'base64'))]);
  const reads: number[] = [];
  const file = {
    name: 'takeout-20241115T010000Z-1-001.zip', size: base + bytes.size,
    slice(start = 0, end = base + bytes.size) {
      assert(start >= base + 67);
      assert(end <= this.size);
      reads.push(end - start);
      return bytes.slice(start - base, end - base);
    },
  };
  const part = await readArchive(file);
  assert.equal(part.bytes, base + 257);
  assert.equal(part.indexBytes, 92);
  assert.deepEqual(part.entries, [['Takeout/Google Photos/2024/sky.jpg', 3, crc32('sky')]]);
  assert.deepEqual(reads, [22, 20, 56, 92]);
});
