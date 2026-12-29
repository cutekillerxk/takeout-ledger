// The demo uses actual ZIP containers with small, deliberately non-photographic
// placeholder payloads. Both scenarios use the same reader as user-selected files.
const encoder = new TextEncoder();

function crc32(data: Uint8Array): number {
  let crc = -1;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ -1) >>> 0;
}

export type SampleRecord = readonly [path: string, value: string | Uint8Array];

// Minimal stored-member ZIP writer. It is only used with small, trusted fixtures.
export function fixtureZip(name: string, records: SampleRecord[]): File {
  const rows = records.map(([path, value]) => {
    const data = typeof value === 'string' ? encoder.encode(value) : value;
    return { name: encoder.encode(path), data, crc: crc32(data) };
  });
  const central = rows.reduce((n, r) => n + 30 + r.name.length + r.data.length, 0);
  const end = central + rows.reduce((n, r) => n + 46 + r.name.length, 0);
  const bytes = new Uint8Array(end + 22);
  const view = new DataView(bytes.buffer);
  const short = (offset: number, n: number) => view.setUint16(offset, n, true);
  const long = (offset: number, n: number) => view.setUint32(offset, n, true);
  let p = 0, c = central;
  for (const row of rows) {
    long(p, 0x04034b50);
    long(c, 0x02014b50);
    short(c + 4, 20);
    for (const k of [p + 4, c + 6]) {
      short(k, 20);
      short(k + 2, 0x0800);
      short(k + 8, 0x5821);
      long(k + 10, row.crc);
      long(k + 14, row.data.length);
      long(k + 18, row.data.length);
      short(k + 22, row.name.length);
    }
    long(c + 42, p);
    bytes.set(row.name, p + 30);
    bytes.set(row.data, p + 30 + row.name.length);
    bytes.set(row.name, c + 46);
    c += 46 + row.name.length;
    p += 30 + row.name.length + row.data.length;
  }
  long(end, 0x06054b50);
  short(end + 8, rows.length);
  short(end + 10, rows.length);
  long(end + 12, end - central);
  long(end + 16, central);
  return new File([bytes], name, { type: 'application/zip', lastModified: 0 });
}

export function examples(importRisk = false): File[] {
  if (importRisk) {
    return ['Photos from 2021', 'Family'].map((folder, index) => {
      const base = 'Takeout/Google Photos/' + folder + '/IMG_0211';
      return fixtureZip('takeout-20261225T010101Z-1-00' + (index + 1) + '.zip', [
        [base + '(1).JPG', (index ? 'B' : 'A').repeat(666)],
        [base + '.JPG.supplemental-metadata(1).json', '{"title":"IMG_0211.JPG"}'],
      ]);
    });
  }
  const prefix = 'Takeout/Google Photos/Photos from 2025/';
  const part = (number: string, files: SampleRecord[]) => fixtureZip(
    'takeout-20261115T005845Z-' + number + '.zip',
    files.map(([path, data]) => [prefix + path, data]),
  );
  const photo = 'IMG_0001(1).jpg';
  const note = 'IMG_0001.jpg.supplemental-metadata(1).json';
  return [
    part('1-001', [
      [photo, 'A'.repeat(100)],
      [note, '{"title":"IMG_0001.jpg","photoTakenTime":{"timestamp":"1735689600"}}'],
      ['Dunes.heic', 'sample 2'],
      ['Dunes.heic.json', '{"title":"Dunes.heic"}'],
    ]),
    part('1-002', [
      ['IMG_0002.jpg', 'sample 3'],
      ['Blue hour.mp4', 'sample 4'],
    ]),
    part('1-003', [
      ['IMG_0002.jpg.supplemental-metadata.json', '{"title":"IMG_0002.jpg"}'],
    ]),
    part('2-001', [
      [photo, 'B'.repeat(200)],
      [note, '{"title":"IMG_0001.jpg","photoTakenTime":{"timestamp":"1735862400"}}'],
      ['Dunes.heic', 'sample 2'],
      ['Dunes.heic.json', '{"title":"Dunes.heic"}'],
      ['Coast.jpg', 'sample 5'],
      ['Coast.jpg.json', '{"title":"Coast.jpg"}'],
    ]),
  ];
}

export async function examplePack(importRisk = false): Promise<File> {
  const files = await Promise.all(examples(importRisk).map(async file =>
    [file.name, new Uint8Array(await file.arrayBuffer())] as const));
  return fixtureZip('takeout-ledger-example.zip', files);
}
