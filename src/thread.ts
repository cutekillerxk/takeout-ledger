import { analyze, resultPage, sections, type Analysis } from './core/analyze.ts';
import { collect, saveLedger } from './core/ledger.ts';
import { checkAbort, InputError, type Part } from './core/model.ts';
import { privatePlan } from './core/plan.ts';
import { privateCSV, publicReport } from './core/reports.ts';
import type { Reply, Request } from './protocol.ts';
import { openFiles } from './ranges.ts';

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
      if (report) {
        const blob = format === 'ledger' ? saveLedger(parts)
          : format === 'plan' ? privatePlan(report.summary, request.chinese, report.imports)
          : format === 'csv' ? privateCSV(report) : publicReport(report.summary);
        send({ type: 'download', format, blob });
      }
      return;
    }

    current = new AbortController();
    const { signal } = current;
    const nextDemo = request.type === 'remove' ? demo : request.demo;
    const next = request.type === 'remove'
      ? { parts: parts.filter((_, index) => index !== request.index), skipped: 0, restoredSubset: false }
      : await collect(demo || nextDemo ? [] : parts, openFiles(request.selection),
        signal, (name, index, count, fraction) => {
          filename = name;
          send({ type: 'progress', name, index, count, fraction });
        });
    await pause();
    checkAbort(signal);
    const analysis = analyze(next.parts);
    const section = sections.find(tab => analysis.summary.counts[tab]) ?? 'media';
    const result = resultPage(analysis, section);
    await pause();
    checkAbort(signal);
    parts = next.parts;
    report = analysis;
    demo = nextDemo;
    send({ type: 'ready', summary: report.summary, skipped: next.skipped, restoredSubset: next.restoredSubset, demo, section, result });
  } catch (error) {
    send({ type: 'error', code: error instanceof InputError ? error.code : 'readFailed', name: filename });
  } finally {
    if (request.type === 'add') request.selection.port.close();
    current = undefined;
  }
};
