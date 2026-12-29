import { byText, expect, isMedia, limits, origin, sidecarTarget, type Entry, type Part } from './model.ts';
import { isolatedKey } from './plan.ts';

export interface Volume {
  name: string;
  token: string;
  series: number;
  bytes: number;
  expanded: number;
  media: number;
  sidecars: number;
}

export interface Series {
  key: string;
  known: boolean;
  volumes: number[];
  gaps: [number, number][];
  media: number;
  split: number;
  risks: number;
  importGroups: number;
  bytes: number;
  expanded: number;
}

export interface Cluster {
  volumes: number[];
  bytes: number;
  expanded: number;
  pairs: number;
}

export interface Summary {
  volumes: Volume[];
  series: Series[];
  clusters: Cluster[];
  records: number;
  recordsOutsideChecks: number;
  bytes: number;
  expanded: number;
  indexBytes: number;
  recognizedNotes: number;
  matched: number;
  unpairedMedia: number;
  unpairedNotes: number;
  ambiguous: number;
  unknownArchives: number;
  missingParts: number;
  counts: Record<Section, number>;
}

export const sections = ['conflicts', 'imports', 'split', 'loose', 'repeats', 'media'] as const;
export type Section = typeof sections[number];
export type Risk = 'content' | 'metadata' | 'ambiguous' | 'portable' | 'repeat';
export type State = 'paired' | 'split' | 'unpaired' | 'ambiguousMedia' | 'ambiguousNote' | 'orphan' | 'matchedNote';

export interface Ref {
  volume: number;
  entry: Entry;
}

export interface Item extends Ref {
  state: State;
  note?: Ref;
  media?: Ref;
  risk?: Risk;
  importGroup?: number;
}

interface Group {
  items: Item[];
  risk: Risk;
  withinSeries: boolean;
}

export interface Analysis {
  summary: Summary;
  conflicts: Group[];
  imports: { items: Item[] }[];
  split: Item[];
  loose: Item[];
  repeats: Group[];
  media: Item[];
}

export interface Row {
  items: Item[];
  risk?: Risk;
  withinSeries?: boolean;
  omitted: number;
}

export interface ResultPage {
  rows: Row[];
  total: number;
  page: number;
  pages: number;
}

// Most paths occur once. Avoid a per-path array for the common case.
type Bucket<T> = Map<string, T | T[]>;
function index<T extends object>(map: Bucket<T>, key: string, value: T) {
  const previous = map.get(key);
  if (!previous) map.set(key, value);
  else if (Array.isArray(previous)) previous.push(value);
  else map.set(key, [previous, value]);
}

// Components of the observed media → sidecar graph. Albums and embedded
// relationships cannot be inferred from paths, so this is not an import order.
class Dependencies {
  parents: number[];
  edges: number[];
  constructor(n: number) {
    this.parents = Array.from({ length: n }, (_, i) => i);
    this.edges = Array(n).fill(0);
  }
  root(n: number): number {
    if (this.parents[n] !== n) this.parents[n] = this.root(this.parents[n]);
    return this.parents[n];
  }
  connect(a: number, b: number) {
    const x = this.root(a), y = this.root(b);
    this.parents[y] = x;
    if (x !== y) this.edges[x] += this.edges[y];
    this.edges[x]++;
  }
  list(volumes: Volume[]): Cluster[] {
    const result = new Map<number, Cluster>();
    for (const [i, v] of volumes.entries()) {
      const root = this.root(i);
      if (!this.edges[root]) continue;
      const group = result.get(root) ?? { volumes: [], bytes: 0, expanded: 0, pairs: this.edges[root] };
      group.volumes.push(i);
      group.bytes += v.bytes;
      group.expanded += v.expanded;
      result.set(root, group);
    }
    return [...result.values()].sort((a, b) => b.bytes - a.bytes);
  }
}

function scaffold(parts: Part[]): Summary {
  const series: Series[] = [], volumes: Volume[] = [];
  const ids = new Map<string, number>();
  const assigned = new Set<string>();
  let records = 0, recordsOutsideChecks = 0, bytes = 0, expanded = 0, indexBytes = 0, unknownArchives = 0, missingParts = 0;
  const ordinals: number[] = [];
  for (const part of parts) {
    const { series: identity, recognized, ordinal, token } = origin(part.name);
    let id = ids.get(identity);
    if (id === undefined) {
      const key = recognized ? identity : isolatedKey(part);
      expect(!assigned.has(key), 'folderConflict');
      assigned.add(key);
      id = series.length;
      ids.set(identity, id);
      series.push({ key, known: recognized, volumes: [], gaps: [], media: 0, split: 0, risks: 0, importGroups: 0, bytes: 0, expanded: 0 });
    }
    if (!recognized) unknownArchives++;
    series[id].volumes.push(volumes.length);
    series[id].bytes += part.bytes;
    series[id].expanded += part.expanded;
    ordinals.push(ordinal ?? 0);
    volumes.push({ name: part.name, token, series: id, bytes: part.bytes, expanded: part.expanded, media: 0, sidecars: 0 });
    records += part.records;
    // This includes ordinary directory records. No omitted name is needed.
    recordsOutsideChecks += part.records - part.entries.length;
    indexBytes += part.indexBytes;
    bytes += part.bytes;
    expanded += part.expanded;
  }

  for (const group of series) {
    let last = 0;
    group.volumes.sort((a, b) => ordinals[a] - ordinals[b]);
    for (const id of group.volumes) {
      const n = ordinals[id];
      if (n > last + 1) {
        group.gaps.push([last + 1, n - 1]);
        missingParts += n - last - 1;
      }
      last = n;
    }
  }
  return {
    volumes, series, clusters: [], records, recordsOutsideChecks, indexBytes, bytes, expanded, missingParts, unknownArchives,
    recognizedNotes: 0, matched: 0, unpairedMedia: 0, unpairedNotes: 0, ambiguous: 0,
    counts: { conflicts: 0, imports: 0, repeats: 0, split: 0, loose: 0, media: 0 },
  };
}

const different = (a: Entry, b: Entry) => a[1] !== b[1] || a[2] !== b[2];

function classify(items: Item[]): Risk {
  const first = items[0];
  if (items.some(x => different(first.entry, x.entry))) return 'content';
  if (items.some(x => x.entry[0] !== first.entry[0])) return 'portable';
  if (items.some(x => x.state === 'ambiguousMedia')) return 'ambiguous';
  if (items.some(x => Boolean(first.note) !== Boolean(x.note)
    || (first.note && x.note && different(first.note.entry, x.note.entry)))) return 'metadata';
  return 'repeat';
}

function byPath(a: Item, b: Item) {
  return byText(a.entry[0], b.entry[0]) || a.volume - b.volume;
}

const fold = (path: string) => path.normalize('NFC').toLowerCase();

function overlapsSeries(items: Item[], volumes: Volume[]) {
  const seen = new Set<number>();
  for (const item of items) {
    const id = volumes[item.volume].series;
    if (seen.has(id)) return true;
    seen.add(id);
  }
  return false;
}

// A matching JSON is normally nested in its media row. Include it as a
// first-class occurrence when its own path collides with an unmatched JSON.
// Distinct suffixes can target the same photo without sharing a disk path.
function collisionGroups(rows: Item[], volumes: Volume[]): Group[] {
  const media: Item[] = [];
  const notes: Bucket<Item> = new Map();
  const extras = new Set<Item>();
  for (const item of rows) {
    if (item.state === 'orphan' || item.state === 'ambiguousNote') {
      index(notes, fold(item.entry[0]), item);
      if (item.state === 'ambiguousNote') extras.add(item);
    } else {
      media.push(item);
      if (item.note) {
        const note: Item = { ...item.note, state: 'matchedNote', media: { entry: item.entry, volume: item.volume } };
        index(notes, fold(note.entry[0]), note);
      }
    }
  }

  const ambiguous = media.some(item => item.state === 'ambiguousMedia');
  let risk = media.length > 1 || ambiguous ? classify(media) : undefined;
  let withinSeries = ambiguous || overlapsSeries(media, volumes);
  const standalone: Group[] = [];
  for (const candidates of notes.values()) {
    if (!Array.isArray(candidates)) continue;
    const first = candidates[0].entry;
    const noteRisk = candidates.some(item => item.entry[0] !== first[0]) ? 'portable'
      : candidates.some(item => different(first, item.entry)) ? 'metadata' : 'repeat';
    const local = overlapsSeries(candidates, volumes);
    if (!risk) {
      // The matched note is included in the private CSV on its media row.
      if (candidates.some(item => item.media)) media[0].risk = noteRisk;
      standalone.push({ items: candidates, risk: noteRisk, withinSeries: local });
      continue;
    }
    // One finding per affected media path. Preserve unmatched evidence and
    // local ambiguity even if a cross-series content difference ranks first.
    if (risk === 'repeat' && noteRisk !== 'repeat') risk = noteRisk;
    withinSeries ||= local;
    for (const note of candidates) if (!note.media) extras.add(note);
  }
  if (!risk) return standalone;
  return [{ items: [...media, ...extras], risk, withinSeries }];
}

// An importer keyed by the literal filename and byte count can merge distinct
// media across folders (immich-go #1473). This never changes the path verdict
// or the exact JSON pairing. Only retain items with a cross-folder witness.
function crossFolderDifferences(items: Item[]): Item[] {
  const first = items[0].entry;
  if (items.every(x => x.entry[2] === first[2])) return [];
  if (items.length === 2) return fold(items[1].entry[0]) === fold(first[0]) ? [] : items;

  const byFolder: Bucket<Item> = new Map();
  const totals = new Map<number, number>();
  for (const item of items) {
    const [path, , crc] = item.entry;
    index(byFolder, fold(path), item);
    totals.set(crc, (totals.get(crc) ?? 0) + 1);
  }
  if (byFolder.size === 1) return [];

  // Subtract this folder's counts. A different CRC must exist outside it.
  // For A/red, A/blue, B/red this leaves only A/blue and B/red. No pair list.
  const affected: Item[] = [];
  for (const here of byFolder.values()) {
    if (!Array.isArray(here)) {
      affected.push(here);
      continue;
    }
    const local = new Map<number, number>();
    for (const { entry: [, , crc] } of here) local.set(crc, (local.get(crc) ?? 0) + 1);
    const outside = items.length - here.length;
    for (const item of here) {
      const crc = item.entry[2];
      if (totals.get(crc)! - local.get(crc)! < outside) affected.push(item);
    }
  }
  // Keep an actual comparison visible even in a very large album group.
  const [path, , crc] = affected[0].entry;
  const key = fold(path);
  const other = affected.findIndex(x => x.entry[2] !== crc && fold(x.entry[0]) !== key);
  [affected[1], affected[other]] = [affected[other], affected[1]];
  return affected;
}

function importRisks(media: Item[], summary: Summary): Analysis['imports'] {
  const byNameAndSize: Bucket<Item> = new Map();
  for (const item of media) {
    const [path, size] = item.entry;
    index(byNameAndSize, size + '/' + path.slice(path.lastIndexOf('/') + 1), item);
  }
  const groups: Analysis['imports'] = [];
  for (const candidates of byNameAndSize.values()) {
    if (!Array.isArray(candidates)) continue;
    const items = crossFolderDifferences(candidates);
    if (!items.length) continue;
    groups.push({ items });
    const seen = new Set<number>();
    for (const item of items) {
      item.importGroup = groups.length;
      seen.add(summary.volumes[item.volume].series);
    }
    for (const id of seen) summary.series[id].importGroups++;
  }
  return groups;
}

export function analyze(parts: Part[]): Analysis {
  const summary = scaffold(parts);
  const { volumes, series } = summary;
  const media: Item[] = [], split: Item[] = [], loose: Item[] = [];
  const conflicts: Group[] = [], repeats: Group[] = [];
  const dependencies = new Dependencies(parts.length);
  const portable: Bucket<Item> = new Map();

  // Pair ONLY within one series, using exact paths. Keep each occurrence. Never
  // let a later series replace the first series' bytes or JSON (immich-go #1473).
  for (const group of series) {
    const exact: Bucket<Item> = new Map();
    for (const volume of group.volumes) {
      for (const entry of parts[volume].entries) {
        const path = entry[0];
        if (isMedia(path)) {
          volumes[volume].media++;
          group.media++;
          const item: Item = { volume, entry, state: 'unpaired' };
          media.push(item);
          index(exact, path, item);
        } else {
          const target = sidecarTarget(path);
          if (target) {
            volumes[volume].sidecars++;
            summary.recognizedNotes++;
            index(exact, target, { volume, entry, state: 'orphan' });
          }
        }
      }
    }
    for (const [target, bucket] of exact) {
      // Group warnings by their folded target only after matching exact names.
      // An unmatched JSON remains in the index even without any media present.
      const key = fold(target);
      if (!Array.isArray(bucket)) {
        index(portable, key, bucket);
        loose.push(bucket);
        if (bucket.state === 'orphan') summary.unpairedNotes++;
        else summary.unpairedMedia++;
        continue;
      }
      if (bucket.length === 2 && bucket[0].state !== bucket[1].state) {
        const [item, note] = bucket[0].state === 'orphan' ? [bucket[1], bucket[0]] : bucket;
        item.note = { volume: note.volume, entry: note.entry };
        index(portable, key, item);
        summary.matched++;
        if (item.volume !== note.volume) {
          item.state = 'split';
          split.push(item);
          group.split++;
          dependencies.connect(item.volume, note.volume);
        } else item.state = 'paired';
        continue;
      }
      // No metadata to misassign if all occurrences are media with no note.
      const hasMedia = bucket.some(x => x.state === 'unpaired');
      const hasNotes = bucket.some(x => x.state === 'orphan');
      for (const item of bucket) {
        index(portable, key, item);
        loose.push(item);
        if (hasMedia && hasNotes) {
          item.state = item.state === 'orphan' ? 'ambiguousNote' : 'ambiguousMedia';
          summary.ambiguous++;
        }
        if (hasNotes && !hasMedia) summary.unpairedNotes++;
        if (hasMedia && !hasNotes) summary.unpairedMedia++;
      }
    }
  }

  for (const value of portable.values()) {
    if (!Array.isArray(value)) continue;
    for (const issue of collisionGroups(value, volumes)) {
      const seen = new Set<number>();
      for (const item of issue.items) {
        item.risk = issue.risk;
        seen.add(volumes[item.volume].series);
      }
      if (issue.risk === 'repeat') repeats.push(issue);
      else {
        for (const id of seen) series[id].risks++;
        conflicts.push(issue);
      }
    }
  }
  portable.clear();
  const imports = importRisks(media, summary);
  summary.clusters = dependencies.list(volumes);
  summary.counts = { conflicts: conflicts.length, imports: imports.length, repeats: repeats.length, split: split.length,
    loose: loose.length, media: media.length };
  return { summary, conflicts, imports, repeats, media, split, loose: loose.sort(byPath) };
}

export function resultPage(report: Analysis, section: Section, search = '', number = 1): ResultPage {
  const needle = search.trim().normalize('NFC').toLowerCase();
  const source: (Omit<Row, 'omitted'> | Item)[] = report[section];
  const matches = (item: Item) => fold(item.entry[0]).includes(needle)
    || (item.note && fold(item.note.entry[0]).includes(needle))
    || (item.media && fold(item.media.entry[0]).includes(needle));
  const results = needle
    ? source.filter(x => 'items' in x ? x.items.some(matches) : matches(x))
    : source;
  const total = results.length;
  const pages = Math.max(1, Math.ceil(total / limits.pageSize));
  const page = Math.max(1, Math.min(pages, number));
  const rows = results.slice((page - 1) * limits.pageSize, page * limits.pageSize).map(x => {
    if (!('items' in x)) return { items: [x], omitted: 0 };
    const items = x.items.slice(0, 8);
    // Include a matching path in a filtered preview without losing the first
    // two members that demonstrate a cross-folder CRC difference.
    if (needle && x.items.length > items.length && !items.some(matches)) items[items.length - 1] = x.items.find(matches)!;
    return { items, risk: x.risk, withinSeries: x.withinSeries, omitted: x.items.length - items.length };
  });
  return { rows, total, page, pages };
}
