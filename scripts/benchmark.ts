// Run npm run benchmark -- 186569 to reproduce the record count in
// immich-go #1319. Contents here are intentionally tiny synthetic stand-ins.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { analyze, resultPage } from '../src/core/analyze.ts';
import { collect, saveLedger } from '../src/core/ledger.ts';
import { MiB } from '../src/core/model.ts';
import { sampleBatch } from './sample-batch.ts';

const total = Number(process.argv[2] ?? 186_569);
const start = performance.now();
const files = sampleBatch(total);

const prepared = performance.now();
const { parts } = await collect([], files);
const indexed = performance.now();
const result = analyze(parts);
assert.equal(result.summary.counts.media, total);
assert.equal(result.summary.counts.split, total);
assert.equal(result.summary.counts.conflicts, 0);
assert.equal(result.summary.counts.loose, 0);
assert.equal(result.summary.clusters.length, 1);
const analyzed = performance.now();
const page = resultPage(result, 'media', 'IMG_00001');
assert.equal(page.total, Math.min(10, total - 10));
const queried = performance.now();
const ledger = saveLedger(parts);
const saved = performance.now();
const duplicate = await collect(parts, [new File([ledger], 'resume.jsonl')]);
assert.equal(duplicate.skipped, files.length);
const restored = performance.now();
console.log(JSON.stringify({
  platform: process.platform,
  node: process.version,
  recordCount: result.summary.records,
  mediaCount: total,
  zips: files.length,
  zipMiB: +(result.summary.bytes / MiB).toFixed(1),
  centralDirectoryMiB: +(result.summary.indexBytes / MiB).toFixed(1),
  snapshotMiB: +(ledger.size / MiB).toFixed(1),
  milliseconds: {
    generateFixtures: Math.round(prepared - start),
    readIndexes: Math.round(indexed - prepared),
    reconcile: Math.round(analyzed - indexed),
    search: Math.round(queried - analyzed),
    saveLedger: Math.round(saved - queried),
    reimportSameLedger: Math.round(restored - saved),
  },
  processMaxRSSMiB: Math.round(process.resourceUsage().maxRSS / 1024),
}, null, 2));
