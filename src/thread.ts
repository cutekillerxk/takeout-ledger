import { analyze, resultPage, type Analysis, type Section } from './core/analyze.ts';
import { collect, saveLedger } from './core/ledger.ts';
import { checkAbort, InputError, type Part } from './core/model.ts';
import { privateCSV, publicReport } from './core/reports.ts';
import { examplePack, examples } from './example.ts';
import type { Reply, Request } from './protocol.ts';

let parts: Part[] = [], report: Analysis | undefined;
let demo = false;
let current: AbortController | undefined;
const send = (reply: Reply) => postMessage(reply);
const pause = () => new Promise(resolve => setTimeout(resolve, 0));

self.onmessage = async ({ data: request }: MessageEvent<Request>) => {
  if (request.type === 'cancel') {
    current?.abort();
    return;
  }
  if (current) return;
  let filename = '';
  try {
    if (request.type === 'page') {
      if (report) send({ type: 'page', ticket: request.ticket,
        result: resultPage(report, request.section, request.search, request.page) });
      return;
    }
    if (request.type === 'download') {
      const { format } = request;
      if (format === 'samples') send({ type: 'download', format, blob: await examplePack() });
      else if (report) {
        const blob = format === 'ledger' ? saveLedger(parts)
          : format === 'csv' ? privateCSV(report) : publicReport(report.summary);
        send({ type: 'download', format, blob });
      }
      return;
    }

    current = new AbortController();
    const { signal } = current;
    const nextDemo = request.type === 'demo' || (demo && request.type === 'remove');
    const next = request.type === 'remove'
      ? { parts: parts.filter((_, index) => index !== request.index), skipped: 0 }
      : await collect(demo || nextDemo ? [] : parts, nextDemo ? examples() : request.type === 'add' ? request.files : [],
        signal, (name, index, count, fraction) => {
          filename = name;
          send({ type: 'progress', name, index, count, fraction });
        });
    await pause();
    checkAbort(signal);
    const analysis = analyze(next.parts);
    const preferred: Section[] = ['conflicts', 'split', 'loose', 'repeats', 'media'];
    const section = preferred.find(tab => analysis.summary.counts[tab]) ?? 'media';
    const result = resultPage(analysis, section);
    await pause();
    checkAbort(signal);
    parts = next.parts;
    report = analysis;
    demo = nextDemo;
    send({ type: 'ready', summary: report.summary, skipped: next.skipped, demo, section, result });
  } catch (error) {
    send({ type: 'error', code: error instanceof InputError ? error.code : 'readFailed', name: filename });
  } finally {
    current = undefined;
  }
};
