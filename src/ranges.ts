import { expect, InputError, integer, MiB } from './core/model.ts';
import type { Archive } from './core/zip.ts';

type Range = { index: number; start: number; end: number };
export type Selection = { files: Pick<Archive, 'name' | 'size'>[]; port: MessagePort };

// Windows WebKit can transiently return NotFoundError for a disk File with
// a whole-second timestamp. Retry only that case, on the same handle and
// bounded range. Never reopen a path or start another attempt after 500 ms.
async function readRange(file: Archive, start: number, end: number): Promise<ArrayBuffer> {
  const deadline = performance.now() + 500;
  for (let attempt = 1; ; attempt++) {
    try {
      return await file.slice(start, end).arrayBuffer();
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'NotFoundError'
        || !(file instanceof File) || file.lastModified % 1000 !== 0
        || attempt >= 16 || performance.now() + 5 >= deadline) throw error;
      await new Promise(resolve => setTimeout(resolve, 5));
      if (performance.now() >= deadline) throw error;
    }
  }
}

// In a file: page some WebKit builds cannot read a File cloned into a blob
// worker. Keep the handles in the selecting document. Only requested bytes
// cross the port, never a whole ZIP. Each selection owns a fresh channel.
export function offerFiles(files: Archive[]) {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = async ({ data }: MessageEvent<Range>) => {
    try {
      const { index, start, end } = data;
      expect(integer(index, files.length - 1), 'readFailed');
      const file = files[index];
      expect(integer(start) && integer(end, file.size) && start <= end && end - start <= MiB, 'readFailed');
      const buffer = await readRange(file, start, end);
      expect(buffer.byteLength === end - start, 'readFailed');
      port1.postMessage(buffer, [buffer]);
    } catch {
      port1.postMessage(null);
    }
  };
  const selection = { files: files.map(({ name, size }) => ({ name, size })), port: port2 };
  return { selection, close: () => port1.close() };
}

export function openFiles({ files, port }: Selection): Archive[] {
  // Both parsers read sequentially. Keep one bounded transfer in flight.
  let busy = false;
  return files.map(({ name, size }, index) => ({
    name, size,
    slice: (start, end) => ({
      async arrayBuffer() {
        expect(!busy, 'readFailed');
        busy = true;
        try {
          return await new Promise<ArrayBuffer>((resolve, reject) => {
            const fail = () => reject(new InputError('readFailed'));
            port.onmessageerror = fail;
            port.onmessage = ({ data }: MessageEvent<ArrayBuffer | null>) => data ? resolve(data) : fail();
            port.postMessage({ index, start, end: Math.min(end, size) } satisfies Range);
          });
        } finally {
          port.onmessage = port.onmessageerror = null;
          busy = false;
        }
      },
    }),
  }));
}
