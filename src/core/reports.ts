import { TextOutput } from './ledger.ts';
import type { Analysis, Item, Summary } from './analyze.ts';

// A strict allow-list keeps names, series timestamps, paths, CRCs and sizes out.
export function publicReport(summary: Summary): Blob {
  const { counts } = summary;
  const totals = {
    zipParts: summary.volumes.length,
    seriesOrIsolatedFiles: summary.series.length,
    unknownNames: summary.unknownArchives,
    numberingGaps: summary.missingParts,
    mediaOccurrences: counts.media,
    recognizedSidecars: summary.recognizedNotes,
    uniqueNameMatches: summary.matched,
    splitMatches: counts.split,
    conflictingPaths: counts.conflicts,
    possibleRepeatPaths: counts.repeats,
    mediaWithoutMatch: summary.unpairedMedia,
    sidecarsWithoutMatch: summary.unpairedNotes,
    ambiguousOccurrences: summary.ambiguous,
  };
  const report = {
    tool: 'Takeout Ledger',
    coverage: 'Selected ZIP indexes only. Counts do not imply complete or intact backups.',
    totals,
  };
  return new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json;charset=utf-8' });
}

export function hex32(n: number) {
  return n.toString(16).padStart(8, '0').toUpperCase();
}

function csvField(value: string | number): string {
  const raw = String(value);
  // Do not let a spreadsheet execute a filename as a formula on open.
  const text = /^\s*[=+\-@\t\r\n＝＋－＠]/u.test(raw) ? "'" + raw : raw;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function privateCSV(report: Analysis): Blob {
  const result = new TextOutput();
  const volumes = report.summary.volumes;
  result.write('\ufeff');
  function row(values: (number | string)[]) {
    result.write(values.map(csvField).join(',') + '\r\n');
  }
  row(['series', 'archive', 'path', 'bytes', 'crc32', 'status', 'risk',
    'sidecar_archive', 'sidecar_path', 'sidecar_bytes', 'sidecar_crc32']);
  function record({ volume, entry, state, risk, note }: Item) {
    const archive = volumes[volume];
    const group = report.summary.series[archive.series];
    row([group.known ? group.key : 'isolated', archive.name, entry[0], entry[1], hex32(entry[2]), state,
      risk ?? '', note ? volumes[note.volume].name : '', note?.entry[0] ?? '', note?.entry[1] ?? '',
      note ? hex32(note.entry[2]) : '']);
  }
  for (const item of report.media) record(item);
  for (const item of report.loose) {
    if (item.state === 'orphan' || item.state === 'ambiguousNote') record(item);
  }
  return result.finish('text/csv;charset=utf-8');
}
