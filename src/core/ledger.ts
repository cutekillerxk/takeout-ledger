import {
  byText, checkAbort, checkedAdd, compareEntries, expect, identity, InputError, integer,
  isMedia, limits, MiB, sidecarTarget, validArchiveName, validPath, type Entry, type Part,
} from './model.ts';
import { readArchive, type ByteSource, type Archive } from './zip.ts';

// Chunk output instead of constructing a single multi-million-character string.
export class TextOutput {
  private chunks: Blob[] = [];
  private text = '';
  private flush() {
    this.chunks.push(new Blob([this.text]));
    this.text = '';
  }
  write(value: string) {
    this.text += value;
    if (this.text.length >= 256 * 1024) this.flush();
  }
  finish(type: string) {
    this.flush();
    return new Blob(this.chunks, { type });
  }
}

export function saveLedger(parts: Part[]): Blob {
  const output = new TextOutput();
  const row = (value: readonly unknown[]) => output.write(JSON.stringify(value) + '\n');
  row(['takeout-ledger', 1, parts.length]);
  let total = 0;
  for (const part of parts) {
    row(['part', part.name, part.bytes, part.records, part.indexBytes, part.expanded, part.entries.length]);
    for (const entry of part.entries) row(entry);
    total += part.entries.length;
  }
  row(['end', total]);
  const result = output.finish('application/x-ndjson;charset=utf-8');
  expect(result.size <= limits.ledgerBytes, 'ledgerLimit');
  return result;
}

function decodeLine(line: string): unknown[] {
  expect(line.length <= limits.lineLength, 'badLedger');
  try {
    const data: unknown = JSON.parse(line);
    if (Array.isArray(data)) return data;
  } catch { /* Fall through to the same localized format error. */ }
  throw new InputError('badLedger');
}

// Bound the input before parsing it, including malformed files with no newline.
async function* ledgerLines(file: ByteSource, signal?: AbortSignal): AsyncGenerator<unknown[]> {
  expect(file.size <= limits.ledgerBytes, 'ledgerLimit');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let tail = '';
  for (let p = 0; p < file.size; p += MiB) {
    checkAbort(signal);
    const chunk = await file.slice(p, p + MiB).arrayBuffer();
    try {
      tail += decoder.decode(chunk, { stream: p + MiB < file.size });
    } catch {
      throw new InputError('badLedger');
    }
    const lines = tail.split('\n');
    tail = lines.pop()!;
    expect(tail.length <= limits.lineLength, 'badLedger');
    for (const line of lines) yield decodeLine(line);
  }
  if (tail) yield decodeLine(tail);
}

export async function* readLedger(
  file: ByteSource, signal?: AbortSignal, progress?: (completed: number, total: number) => void,
): AsyncGenerator<Part> {
  const lines = ledgerLines(file, signal);
  async function next() {
    const result = await lines.next();
    expect(!result.done, 'badLedger');
    return result.value;
  }
  const header = await next();
  const partCount = header[2];
  expect(header.length === 3 && header[0] === 'takeout-ledger' && header[1] === 1 &&
    integer(partCount, limits.parts) && partCount > 0, 'badLedger');

  let total = 0, recordsRead = 0, chars = 0, indexRead = 0;
  const seen = new Set<string>();
  for (let index = 0; index < partCount; index++) {
    const row = await next();
    const [tag, name, bytes, records, indexBytes, expanded, stored] = row;
    expect(row.length === 7 && tag === 'part' && validArchiveName(name) && integer(bytes)
      && integer(records) && integer(indexBytes) && integer(expanded) && integer(stored, records)
      && indexBytes >= records * 46 && bytes >= indexBytes + 22, 'badLedger');
    expect(!seen.has(identity(name)), 'badLedger');
    seen.add(identity(name));
    recordsRead += records;
    indexRead += indexBytes;
    expect(recordsRead <= limits.records, 'tooManyRecords');
    expect(indexRead <= limits.centralBytes, 'tooMuchIndex');
    const entries: Entry[] = [];
    let checkedBytes = 0, checkedPath = 0;
    for (let i = 0; i < stored; i++) {
      const entry = await next();
      const [path, size, crc] = entry;
      expect(entry.length === 3 && validPath(path) && (isMedia(path) || sidecarTarget(path)) &&
        integer(size) && integer(crc, 0xffff_ffff), 'badLedger');
      checkedBytes = checkedAdd(checkedBytes, size);
      checkedPath += path.length;
      chars += path.length;
      expect(chars <= limits.pathCharacters, 'tooManyPaths');
      expect(checkedBytes <= expanded && checkedPath + 46 * records <= indexBytes, 'badLedger');
      entries.push([path, size, crc]);
    }
    total += stored;
    progress?.(index + 1, partCount);
    yield { name, bytes, records, indexBytes, expanded, entries: entries.sort(compareEntries) };
  }
  const end = await next();
  expect(end.length === 2 && end[0] === 'end' && end[1] === total && (await lines.next()).done, 'badLedger');
}

function equivalent(a: Part, b: Part): boolean {
  // Compare indexed records only. This is not a claim of identical ZIP payloads.
  return a.bytes === b.bytes && a.records === b.records && a.indexBytes === b.indexBytes
    && a.expanded === b.expanded && a.entries.length === b.entries.length
    && a.entries.every((entry, i) => !compareEntries(entry, b.entries[i]));
}

export type Progress = (file: string, which: number, selected: number, progress: number) => void;

// Keep the rescan hint while any partial snapshot remains in this session.
// Weak references leave the v1 rows untouched and do not retain removed ZIPs.
const partialSnapshots = new WeakSet<Part>();

export async function collect(
  existing: Part[], files: Archive[], signal?: AbortSignal, progress?: Progress,
): Promise<{ parts: Part[]; skipped: number; restoredSubset: boolean }> {
  // Stage the whole selection. A corrupt later file or trailer leaves the session intact.
  expect(files.length <= limits.parts, 'tooManyParts');
  const parts = new Map<string, Part>();
  let records = 0, indexes = 0, chars = 0, totalSize = 0, totalExpanded = 0, skipped = 0;
  const add = (part: Part) => {
    const key = identity(part.name);
    const previous = parts.get(key);
    if (previous) {
      expect(equivalent(previous, part), 'partConflict');
      skipped++;
      return;
    }
    expect(parts.size < limits.parts, 'tooManyParts');
    records += part.records;
    indexes += part.indexBytes;
    expect(records <= limits.records, 'tooManyRecords');
    expect(indexes <= limits.centralBytes, 'tooMuchIndex');
    totalSize = checkedAdd(totalSize, part.bytes);
    totalExpanded = checkedAdd(totalExpanded, part.expanded);
    for (const [path] of part.entries) chars += path.length;
    expect(chars <= limits.pathCharacters, 'tooManyPaths');
    parts.set(key, part);
  };

  existing.forEach(add);
  for (const [i, file] of files.entries()) {
    checkAbort(signal);
    const update = (n: number, total: number) => progress?.(file.name, i + 1, files.length, total ? n / total : 0);
    update(0, 1);
    if (/\.zip$/i.test(file.name)) {
      // A reselected part may legitimately fit when a new part would not.
      const remaining = parts.has(identity(file.name)) ? limits : {
        records: limits.records - records,
        centralBytes: limits.centralBytes - indexes,
        pathCharacters: limits.pathCharacters - chars,
      };
      add(await readArchive(file, signal, update, remaining));
    } else if (/\.jsonl$/i.test(file.name)) {
      for await (const part of readLedger(file, signal, update)) {
        // v1 has no writer version. Omitted records could be ordinary folders
        // or previously unsupported names. Do not invent missing rows.
        if (part.records > part.entries.length) partialSnapshots.add(part);
        add(part);
      }
    } else throw new InputError('unsupported');
  }
  checkAbort(signal);
  const selected = [...parts.values()].sort((a, b) => byText(a.name, b.name));
  return { parts: selected, skipped, restoredSubset: selected.some(part => partialSnapshots.has(part)) };
}
