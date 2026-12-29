import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readArchive } from '../src/core/zip.ts';

test('real ZIP64 count overflow from Python zipfile, across 1 MiB read boundaries', async () => {
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const data = execFileSync(python, [fileURLToPath(new URL('./fixtures/zip64.py', import.meta.url))], {
    maxBuffer: 10 * 1024 * 1024,
  });
  const archive = new File([new Uint8Array(data)], 'count.zip');
  const result = await readArchive(archive);
  assert.equal(result.records, 65_536);
  assert.equal(result.expanded, 65_536);
  assert.equal(result.entries.length, 65_536);
  assert.equal(result.entries.at(-1)?.[0], '65535.jpg');
});
