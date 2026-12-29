import type { Problem } from './core/model.ts';
import type { Risk, Section, State } from './core/analyze.ts';

export class Fragment {
  value: string;
  constructor(value: string) { this.value = value; }
}
type Slot = Fragment | string | number | false | null | undefined | Slot[];
function render(slot: Slot): string {
  if (slot === undefined || slot === null || slot === false) return '';
  if (Array.isArray(slot)) return slot.map(render).join('');
  if (slot instanceof Fragment) return slot.value;
  return String(slot).replace(/[&<>"']/g, ch => '&#' + ch.charCodeAt(0) + ';');
}

// Only statically authored templates are markup. Paths and all other dynamic text
// are escaped, including inside quoted attributes.
export function html(strings: TemplateStringsArray, ...values: Slot[]): Fragment {
  return new Fragment(strings.reduce((out, plain, i) => out + plain + render(values[i]), ''));
}

const language = new URLSearchParams(globalThis.location?.search).get('lang');
export let chinese = language === 'zh' || (language !== 'en' && navigator.language.toLowerCase().startsWith('zh'));
export const t = (en: string, zh: string) => chinese ? zh : en;
export const numbers = (n: number) => n.toLocaleString(chinese ? 'zh-CN' : 'en-US');
export const toggleLanguage = () => { chinese = !chinese; };
export function bytes(n: number) {
  if (n < 1024) return n + ' B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  const magnitude = Math.min(Math.floor(Math.log(n) / Math.log(1024)), units.length - 1);
  const scaled = n / 1024 ** magnitude;
  return scaled.toFixed(scaled < 100 ? 1 : 0) + ' ' + units[magnitude];
}

export const labels = (): Record<Section, string> => ({
  conflicts: t('Conflicts', '冲突'),
  imports: t('Import risks', '导入去重风险'),
  split: t('Split pairs', '跨卷配对'),
  loose: t('Unpaired', '未配对'),
  repeats: t('Repeats', '疑似重复'),
  media: t('All media', '全部媒体'),
});

export const risks = (): Record<Risk, string> => ({
  content: t('Size or CRC differs', '大小或 CRC 不同'),
  metadata: t('Sidecar records differ', '配套 JSON 记录不同'),
  ambiguous: t('Ambiguous sidecars', 'JSON 归属不明'),
  portable: t('Case or Unicode overlap', '大小写或 Unicode 冲突'),
  repeat: t('Same size and CRC', '大小和 CRC 相同'),
});

export const statuses = (): Record<State, string> => ({
  paired: t('Same ZIP', '同卷配对'),
  split: t('Different ZIP', '跨卷配对'),
  unpaired: t('No matching JSON', '未匹配到 JSON'),
  orphan: t('No matching media', '未匹配到媒体'),
  matchedNote: t('JSON with a media match', '已匹配媒体的 JSON'),
  ambiguousMedia: t('Multiple candidates', '存在多个候选'),
  ambiguousNote: t('Unresolved JSON', 'JSON 归属不明'),
});

export const errors = (): Record<Problem, string> => ({
  unsupported: t('Choose ZIPs or a .jsonl ledger saved by this app.', '请选择 ZIP 文件或本工具保存的 .jsonl 清单。'),
  brokenZip: t('The ZIP index is incomplete or unsupported. Recheck the download and try the original ZIP.', 'ZIP 索引不完整或格式不支持。请检查下载，并重试原始 ZIP。'),
  multipleDisks: t('This is a multi-disk ZIP. Select complete, independent Takeout ZIP files.', '不支持一个 ZIP 拆分为多个文件的格式。请选择完整、相互独立的 Takeout ZIP。'),
  encrypted: t('Encrypted ZIPs are unsupported. Use original Takeout ZIPs.', '不支持加密 ZIP。请使用原始 Takeout 压缩包。'),
  filename: t('A filename is unsafe, too long, or not UTF-8. Check the original archive.', '文件名异常、过长或不符合 UTF-8 编码，请检查原压缩包。'),
  nonRegular: t('This archive includes a link or special file. Check the original ZIP.', '压缩包中包含链接或特殊文件，请检查原始 ZIP。'),
  number: t('A size or offset is too large to represent accurately.', '大小或偏移量超过可精确表示的范围。'),
  tooManyParts: t('Select at most 512 ZIPs per ledger. Try one series at a time.', '每份清单最多支持 512 个 ZIP，请分系列检查。'),
  tooManyRecords: t('This selection exceeds 500,000 ZIP entries. Check smaller batches.', '超过 50 万条 ZIP 记录，请分批检查。'),
  tooMuchIndex: t('ZIP indexes exceed 128 MiB. Check smaller batches.', 'ZIP 索引总量超过 128 MiB，请分批检查。'),
  tooManyPaths: t('Indexed paths exceed 64 Mi characters. Check smaller batches.', '路径总长度超过 64 Mi 字符，请分批检查。'),
  ledgerLimit: t('This ledger exceeds 192 MiB. Use a smaller batch.', '清单超过 192 MiB，请分批检查。'),
  badLedger: t('The file is not a complete Takeout Ledger v1 snapshot. Try the original ZIPs.', '清单格式不正确或文件不完整。请尝试原始 ZIP。'),
  partConflict: t('A ZIP of the same name or part number has a different index. Check both versions separately. For an older ledger, start a new scan from the original ZIPs.', '相同文件名或卷号出现不同索引。请分别检查两个版本。若使用旧清单，请用原始 ZIP 重新开始检查。'),
  folderConflict: t('Two isolated ZIPs received the same folder label. Give one a distinct filename and check again.', '两个独立 ZIP 的建议目录相同。请为其中一个 ZIP 设置不同的文件名后重新检查。'),
  readFailed: t('Unable to read this selection. Check file access and available memory.', '读取失败，请检查文件权限和剩余内存。'),
  cancelled: t('Scan cancelled.', '已取消检查。'),
});

const paths = {
  folder: 'M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 11h18',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  back: 'M19 12H5m6-6-6 6 6 6',
  up: 'M6 18 18 6M7 6h11v11',
  chevron: 'm6 9 6 6 6-6',
  down: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  upload: 'M12 16V4m-5 5 5-5 5 5M4 15v5h16v-5',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM12 14v3',
  docs: 'M4 5h6l2 2 2-2h6v14h-6l-2 2-2-2H4zM12 7v14',
  layers: 'm3 8 9-5 9 5-9 5-9-5ZM3 12l9 5 9-5M3 16l9 5 9-5',
  split: 'M4 12h5m6 0h5M10 7H7a5 5 0 0 0 0 10h3m4-10h3a5 5 0 0 1 0 10h-3M8 12h8',
  paper: 'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h4',
  calendar: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3 10h18M7 3v4m10-4v4M7 14h3m4 0h3M7 17h3',
  save: 'M4 3h13l3 3v15H4zM8 3v6h8V3M8 21v-8h8v8',
  warn: 'M12 9v4m0 4h.02M10.4 4.5 2.3 18.3a1.8 1.8 0 0 0 1.6 2.7h16.2a1.8 1.8 0 0 0 1.6-2.7L13.6 4.5a1.85 1.85 0 0 0-3.2 0Z',
  check: 'm5 12 4 4L19 6',
  close: 'm6 6 12 12M18 6 6 18',
  plus: 'M5 12h14M12 5v14',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5m0-9v.4',
  dots: 'M5.5 12h.1m6.3 0h.1m6.4 0h.1',
  rows: 'M3 5h18v14H3zM3 10h18M9 5v14M3 15h18',
  screen: 'M3 4h18v13H3zM12 17v3m-4 0h8',
} as const;

export function icon(key: keyof typeof paths, size = 18): Fragment {
  return html`<svg width="${size}" height="${size}" class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.85" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`;
}
