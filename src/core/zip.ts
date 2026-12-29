import {
  checkAbort, checkedAdd, compareEntries, expect, InputError, integer, isMedia, limits, MiB,
  sidecarTarget, validArchiveName, validPath, type Entry, type Part,
} from './model.ts';

// PKWARE APPNOTE §§4.3.12–16, 4.5.3. Never open or inflate a member.
const END = 0x06054b50, LOCATOR = 0x07064b50, END64 = 0x06064b50, RECORD = 0x02014b50;
const MAX16 = 0xffff, MAX32 = 0xffff_ffff;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const u16 = (view: DataView, pos: number) => view.getUint16(pos, true);
const u32 = (view: DataView, pos: number) => view.getUint32(pos, true);

function u64(view: DataView, pos: number) {
  const value = Number(view.getBigUint64(pos, true));
  expect(integer(value), 'number');
  return value;
}

export type ByteSource = {
  size: number;
  slice(start: number, end: number): Pick<Blob, 'arrayBuffer'>;
};
export type Archive = ByteSource & { name: string };
type Directory = { count: number; start: number; length: number };

async function read(file: Archive, start: number, length: number): Promise<DataView> {
  expect(integer(start) && integer(length) && start <= file.size - length, 'brokenZip');
  const buffer = await file.slice(start, start + length).arrayBuffer();
  expect(buffer.byteLength === length, 'readFailed');
  return new DataView(buffer);
}

async function directory(file: Archive): Promise<Directory> {
  // An uncommented ZIP (the common case) needs exactly 22 bytes to locate its index.
  let end = await read(file, file.size - 22, 22);
  let pos = file.size - 22;
  if (u32(end, 0) !== END || u16(end, 20) !== 0) {
    const offset = Math.max(0, file.size - MAX16 - 22);
    const tail = await read(file, offset, file.size - offset);
    let i = tail.byteLength - 22;
    while (i >= 0 && !(u32(tail, i) === END && i + 22 + u16(tail, i + 20) === tail.byteLength)) i--;
    expect(i >= 0, 'brokenZip');
    pos = offset + i;
    end = new DataView(tail.buffer, i, 22);
  }
  const disk = u16(end, 4), first = u16(end, 6);
  expect((!disk || disk === MAX16) && (!first || first === MAX16)
    && (u16(end, 8) === u16(end, 10) || u16(end, 8) === MAX16), 'multipleDisks');
  let count = u16(end, 10), length = u32(end, 12), start = u32(end, 16);

  // Some writers emit ZIP64 even when none of the old fields has overflowed.
  if (start + length !== pos || length === MAX32 || start === MAX32 || disk || first || u16(end, 8) !== count) {
    const locator = await read(file, pos - 20, 20);
    expect(u32(locator, 0) === LOCATOR, 'brokenZip');
    expect(u32(locator, 4) === 0 && u32(locator, 16) === 1, 'multipleDisks');
    const zpos = u64(locator, 8);
    const record = await read(file, zpos, 56);
    expect(u32(record, 0) === END64 && u64(record, 4) === pos - 20 - zpos - 12, 'brokenZip');
    expect(u32(record, 16) === 0 && u32(record, 20) === 0 && u64(record, 24) === u64(record, 32), 'multipleDisks');
    const n = u64(record, 32), size = u64(record, 40), offset = u64(record, 48);
    expect((count === MAX16 || count === n) && (length === MAX32 || length === size) &&
      (start === MAX32 || start === offset), 'brokenZip');
    count = n;
    length = size;
    start = offset;
    pos = zpos;
  }

  expect(count <= limits.records, 'tooManyRecords');
  expect(length <= limits.centralBytes, 'tooMuchIndex');
  expect(start === pos - length && count * 46 <= length, 'brokenZip');
  return { count, length, start };
}

interface Member {
  path: string;
  bytes: number;
  crc: number;
  folder: boolean;
}

// Fields absent from a ZIP64 extra block must not consume space. Read only those
// for which the classic header carries the all-ones placeholder, in spec order.
function member(view: DataView, p: number, centralStart: number): Member {
  const flags = u16(view, p + 8), crc = u32(view, p + 16);
  expect(!(flags & 0x2041), 'encrypted');
  let compressed = u32(view, p + 20), bytes = u32(view, p + 24);
  const nameLength = u16(view, p + 28), extraLength = u16(view, p + 30);
  let disk = u16(view, p + 34), offset = u32(view, p + 42);
  const attr = u32(view, p + 38);
  const unixType = (attr >>> 28) & 0xf;
  if (view.getUint8(p + 5) === 3) expect(!unixType || unixType === 4 || unixType === 8, 'nonRegular');

  const extraEnd = p + 46 + nameLength + extraLength;
  let has64 = false;
  for (let i = p + 46 + nameLength; i < extraEnd;) {
    expect(i + 4 <= extraEnd, 'brokenZip');
    const type = u16(view, i), length = u16(view, i + 2);
    i += 4;
    const end = i + length;
    expect(end <= extraEnd, 'brokenZip');
    if (type === 0x0001) {
      expect(!has64, 'brokenZip');
      has64 = true;
      const field = () => {
        expect(i + 8 <= end, 'brokenZip');
        i += 8;
        return u64(view, i - 8);
      };
      if (bytes === MAX32) bytes = field();
      if (compressed === MAX32) compressed = field();
      if (offset === MAX32) offset = field();
      if (disk === MAX16) {
        expect(i + 4 <= end, 'brokenZip');
        disk = u32(view, i);
      }
    }
    i = end;
  }
  expect(has64 || (bytes !== MAX32 && compressed !== MAX32 && offset !== MAX32), 'brokenZip');
  expect(disk === 0, 'multipleDisks');
  expect(offset <= centralStart - 30 - compressed, 'brokenZip');
  expect(nameLength > 0 && nameLength <= 4 * limits.pathLength, 'filename');
  let path: string;
  try {
    path = decoder.decode(new Uint8Array(view.buffer, view.byteOffset + p + 46, nameLength));
  } catch {
    throw new InputError('filename');
  }
  const folder = path.endsWith('/');
  expect(validPath(folder ? path.slice(0, -1) : path), 'filename');
  return { path, bytes, crc, folder };
}

type Remaining = { records: number; centralBytes: number; pathCharacters: number };

export async function readArchive(
  file: Archive,
  signal?: AbortSignal,
  onProgress?: (completed: number, total: number) => void,
  remaining: Remaining = limits,
): Promise<Part> {
  checkAbort(signal);
  expect(validArchiveName(file.name), 'filename');
  expect(integer(file.size), 'number');
  const { start, count, length } = await directory(file);
  expect(count <= remaining.records, 'tooManyRecords');
  expect(length <= remaining.centralBytes, 'tooMuchIndex');
  const entries: Entry[] = [];
  let p = 0, records = 0, expanded = 0, chars = 0;
  while (p < length) {
    checkAbort(signal);
    // A record is at most 46 + 3 * 65535 bytes. Re-read an incomplete boundary
    // record with the next chunk instead of allocating the entire directory.
    const page = await read(file, start + p, Math.min(MiB, length - p));
    let i = 0;
    while (i + 46 <= page.byteLength) {
      expect(u32(page, i) === RECORD && records < count, 'brokenZip');
      const span = 46 + u16(page, i + 28) + u16(page, i + 30) + u16(page, i + 32);
      if (i + span > page.byteLength) break;
      const { path, bytes, crc, folder } = member(page, i, start);
      expanded = checkedAdd(expanded, bytes);
      if (!folder && (isMedia(path) || sidecarTarget(path))) {
        chars += path.length;
        expect(chars <= remaining.pathCharacters, 'tooManyPaths');
        entries.push([path, bytes, crc]);
      }
      records++;
      i += span;
    }
    expect(i > 0, 'brokenZip');
    p += i;
    onProgress?.(records, count);
  }
  expect(records === count, 'brokenZip');
  checkAbort(signal);
  return { name: file.name, bytes: file.size, indexBytes: length, records, expanded, entries: entries.sort(compareEntries) };
}
