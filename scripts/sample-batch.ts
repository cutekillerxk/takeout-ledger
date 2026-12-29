import assert from 'node:assert/strict';
import { limits } from '../src/core/model.ts';
import { fixtureZip, type SampleRecord } from '../src/example.ts';

export function sampleBatch(total: number): File[] {
  const volumeCount = 14;
  assert(Number.isInteger(total) && total >= volumeCount && total * 2 <= limits.records);
  const files = [];
  for (let v = 0; v < volumeCount; v++) {
    const rows: SampleRecord[] = [];
    for (let i = v; i < total; i += volumeCount) {
      const stem = 'Takeout/Google Photos/Photos from 2025/IMG_' + String(i).padStart(6, '0') + '.jpg';
      rows.push([stem, 'sample']);
    }
    for (let i = (v + 1) % volumeCount; i < total; i += volumeCount) {
      const stem = 'Takeout/Google Photos/Photos from 2025/IMG_' + String(i).padStart(6, '0') + '.jpg';
      rows.push([stem + '.supplemental-metadata.json', '{}']);
    }
    const name = 'takeout-20261115T005845Z-1-' + String(v + 1).padStart(3, '0') + '.zip';
    files.push(fixtureZip(name, rows));
  }
  return files;
}
