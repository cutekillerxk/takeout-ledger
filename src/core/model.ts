// A ledger contains only archive metadata and selected central-directory fields.
export type Entry = readonly [path: string, bytes: number, crc32: number];
export interface Part {
  name: string;
  bytes: number;
  records: number;
  indexBytes: number;
  expanded: number;
  entries: Entry[];
}

export const MiB = 1024 * 1024;
export const limits = {
  parts: 512,
  records: 500_000,
  centralBytes: 128 * MiB,
  ledgerBytes: 192 * MiB,
  pathLength: 2048,
  archiveNameLength: 255,
  pathCharacters: 64 * MiB,
  lineLength: 16 * 1024,
  pageSize: 20,
} as const;

export type Problem =
  | 'unsupported' | 'brokenZip' | 'multipleDisks' | 'encrypted' | 'filename' | 'nonRegular'
  | 'number' | 'tooManyParts' | 'tooManyRecords' | 'tooMuchIndex' | 'tooManyPaths'
  | 'ledgerLimit' | 'badLedger' | 'partConflict' | 'folderConflict' | 'readFailed' | 'cancelled';

export class InputError extends Error {
  code: Problem;
  constructor(code: Problem) {
    super(code);
    this.name = 'InputError';
    this.code = code;
  }
}

export function expect(condition: unknown, code: Problem): asserts condition {
  if (!condition) throw new InputError(code);
}

export function integer(n: unknown, max = Number.MAX_SAFE_INTEGER): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= max;
}

export function checkedAdd(a: number, b: number): number {
  expect(integer(a + b), 'number');
  return a + b;
}

export function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function compareEntries(a: Entry, b: Entry): number {
  return byText(a[0], b[0]) || a[1] - b[1] || a[2] - b[2];
}

export function validPath(path: unknown): path is string {
  if (typeof path !== 'string' || !path || path.length > limits.pathLength) return false;
  // Reject relative traversal, unpaired surrogates and bidi overrides in untrusted input.
  if (/[\\\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(path) || /^[a-z]:/i.test(path)) return false;
  return !path.split('/').some(p => !p || p === '.' || p === '..');
}

export function validArchiveName(name: unknown): name is string {
  return validPath(name) && name.length <= limits.archiveNameLength && !name.includes('/') && /\.zip$/i.test(name);
}

const mediaExtension = /\.(?:avif|bmp|gif|heic|heif|ico|jfif|jpe?g|jxl|png|tiff?|webp|arw|cr[23]|dng|nef|nrw|orf|pef|raf|raw|rw2|srw|3g[2p]|3gpp|avi|flv|m[24]ts|m4v|mkv|mov|mp4|mpe?g|mts|vob|webm|wmv)$/i;

export function isMedia(path: string): boolean {
  return mediaExtension.test(path);
}

// Preserve the exact case and full folder path. Duplicate counters move before
// the media extension in Takeout, even if the original stem already has "(1)".
export function sidecarTarget(path: string): string | undefined {
  if (!/\.json$/i.test(path)) return;
  const match = /(\(\d+\))?\.json$/i.exec(path);
  if (!match) return;
  let media = path.slice(0, match.index);
  // A long name can leave just ".s.json" or "..json" (Immich discussion
  // #12292). Drop at most one suffix, then require a complete media extension.
  const lastDot = media.lastIndexOf('.');
  const suffix = media.slice(lastDot + 1).toLowerCase();
  if (lastDot >= 0 && 'supplemental-metadata'.startsWith(suffix)) {
    media = media.slice(0, lastDot);
  }
  if (!isMedia(media)) return;
  const count = match[1];
  if (!count) return media;
  const dot = media.lastIndexOf('.');
  return media.slice(0, dot) + count + media.slice(dot);
}

export interface Origin {
  series: string;
  ordinal: number | null;
  token: string;
  recognized: boolean;
}

export function origin(name: string): Origin {
  const match = /^takeout-(\d{8}T\d{6}Z)(?:-(\d{1,6}))?-(\d{3,6})(?: \(\d+\))?\.zip$/i.exec(name);
  if (!match || !Number(match[3])) {
    // Unknown names must never pool sidecars across potentially unrelated archives.
    return { series: '?' + name, ordinal: null, token: '', recognized: false };
  }
  const series = match[1].toUpperCase() + (match[2] ? '-' + match[2] : '');
  return { series, ordinal: Number(match[3]), token: match[3], recognized: true };
}

export function identity(name: string): string {
  const { series, ordinal } = origin(name);
  return series + '/' + (ordinal ?? '');
}

export function checkAbort(signal?: AbortSignal) {
  expect(!signal?.aborted, 'cancelled');
}
