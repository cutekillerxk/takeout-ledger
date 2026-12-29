import type { ResultPage, Section, Summary } from './core/analyze.ts';
import type { Problem } from './core/model.ts';

export type Download = 'ledger' | 'csv' | 'totals' | 'samples';
export type Request =
  | { type: 'demo' }
  | { type: 'add'; files: File[] }
  | { type: 'remove'; index: number }
  | { type: 'cancel' }
  | { type: 'download'; format: Download }
  | { type: 'page'; section: Section; search: string; page: number; ticket: number };

export type Reply =
  | { type: 'progress'; name: string; index: number; count: number; fraction: number }
  | { type: 'ready'; summary: Summary; demo: boolean; skipped: number; section: Section; result: ResultPage }
  | { type: 'page'; ticket: number; result: ResultPage }
  | { type: 'download'; format: Download; blob: Blob }
  | { type: 'error'; code: Problem; name: string };
