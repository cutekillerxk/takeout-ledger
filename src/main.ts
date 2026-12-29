import type { ResultPage, Section, Summary } from './core/analyze.ts';
import { privatePlan } from './core/plan.ts';
import { examplePack, examples } from './example.ts';
import { footer, header, help, landing } from './landing.ts';
import type { Download, Reply, Request } from './protocol.ts';
import { offerFiles } from './ranges.ts';
import { dashboard, exportsView, plan, results, tabs } from './report-view.ts';
import { chinese, errors, html, icon, numbers, t, toggleLanguage, type Fragment } from './ui.ts';

declare const WORKER_SOURCE: string;
const element = (id: string) => document.getElementById(id)!;
const modal = element('modal') as HTMLDialogElement;
const picker = element('files') as HTMLInputElement;
const main = element('main');
const drag = element('drag');
let worker: Worker | undefined, scanning = false;
let closeFiles: (() => void) | undefined;
let search = '', ticket = 0, timer: ReturnType<typeof setTimeout> | undefined;
let section: Section = 'conflicts', page: ResultPage | undefined, summary: Summary | undefined;
let demo = false, skipped = 0, shouldScroll = false, restoredSubset = false;

function announce(text: string) {
  element('announce').textContent = text;
}

function draw() {
  document.documentElement.lang = chinese ? 'zh-CN' : 'en';
  document.title = t('Takeout Ledger · Google Photos ZIP checker', 'Takeout Ledger · Google 相册分卷检查');
  element('header').innerHTML = header().value;
  element('footer').innerHTML = footer().value;
  main.innerHTML = summary && page ? dashboard(summary, demo, skipped, section, page, search, restoredSubset).value : landing().value;
  drag.innerHTML = html`<div>${icon('upload', 40)} ${t('Drop ZIPs or a ledger', '松开以添加 ZIP 或清单')}</div>`.value;
}

function dialog(title: string, body: Fragment, closable = true) {
  modal.innerHTML = html`<div class="dialog-head">
    <h2 id="dialog-title">${title}</h2>
    ${closable && html`<button class="dismiss" data-act="close" aria-label="${t('Close', '关闭')}">${icon('close', 21)}</button>`}
  </div><div class="dialog-body">${body}</div>`.value;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}

function send(message: Request) {
  if (!worker) {
    const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
    try {
      worker = new Worker(url);
    } catch {
      failedWorker();
      return;
    } finally {
      URL.revokeObjectURL(url);
    }
    worker.onmessage = ({ data }: MessageEvent<Reply>) => receive(data);
    worker.onerror = failedWorker;
    worker.onmessageerror = failedWorker;
  }
  worker.postMessage(message, message.type === 'add' ? [message.selection.port] : []);
}

function failedWorker() {
  clearSession();
  dialog(t('Could not run the file reader', '无法启动文件读取器'), html`<p>
    ${t('Try a current browser with local Web Workers enabled or a smaller selection. The session was cleared. Your files are unchanged.', '请尝试启用 Web Worker 的新版浏览器，或减少选择的文件。会话已清空，原始文件不受影响。')}</p>`);
}

function read(message: Request) {
  if (scanning) return;
  clearTimeout(timer);
  scanning = true;
  ticket++;
  dialog(t('Checking ZIP indexes', '正在检查 ZIP 索引'), html`<div class="progress">
    <progress id="progress" max="1"></progress>
    <p id="progress-file">${t('Preparing the local reader…', '正在准备本地读取器…')}</p>
    <button data-act="cancel" class="btn secondary">${t('Cancel', '取消')}</button>
  </div>`, false);
  send(message);
}

function showPage(scroll = false, n = 1) {
  clearTimeout(timer);
  if (!summary || scanning) return;
  shouldScroll = scroll;
  send({ type: 'page', section, search, page: n, ticket: ++ticket });
}

function resetSearch() {
  search = '';
  const input = element('search') as HTMLInputElement;
  input.value = '';
  showPage();
  input.focus();
}

function clearSession() {
  clearTimeout(timer);
  closeFiles?.();
  closeFiles = undefined;
  ticket++;
  worker?.terminate();
  worker = undefined;
  scanning = demo = false;
  skipped = 0;
  search = '';
  summary = page = undefined;
  picker.value = '';
  modal.close();
  draw();
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function download(format: Download | 'plan', blob: Blob) {
  const names: Record<Download | 'plan', string> = {
    plan: 'takeout-ledger-plan-private.txt',
    ledger: 'takeout-ledger-private.jsonl',
    totals: 'takeout-ledger-counts.json',
    csv: 'takeout-ledger-private.csv',
    samples: 'takeout-ledger-example.zip',
  };
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = (demo && format !== 'samples' ? 'example-' : '') + names[format];
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
}

function receive(reply: Reply) {
  if (reply.type === 'progress') {
    if (!scanning) return;
    (element('progress') as HTMLProgressElement).value = (reply.index - 1 + reply.fraction) / reply.count;
    element('progress-file').textContent = reply.index + ' / ' + reply.count + ' · ' + reply.name;
    return;
  }
  if (reply.type === 'page') {
    if (!summary || ticket !== reply.ticket) return;
    page = reply.result;
    element('results').innerHTML = results(summary, section, page, search).value;
    announce(numbers(page.total) + t(' results', ' 条结果'));
    if (shouldScroll) {
      element('tabs').scrollIntoView({ block: 'start' });
      element('tabs').querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll: true });
    }
    return;
  }
  if (reply.type === 'download') {
    download(reply.format, reply.blob);
    modal.close();
    return;
  }
  closeFiles?.();
  closeFiles = undefined;
  scanning = false;
  if (reply.type === 'error') {
    if (reply.code === 'cancelled') {
      modal.close();
      announce(errors().cancelled);
    } else {
      dialog(t('Could not finish this step', '无法完成这一步'), html`<div class="guide">
        ${reply.name && html`<p class="mono">${reply.name}</p>`}
        <p>${errors()[reply.code]}</p>
        <p class="caption">${t('Your files and previous results are unchanged.', '原始文件和之前的结果不会改变。')}</p>
        <button class="btn secondary" data-act="close">${t('Go back', '返回')}</button></div>`);
    }
    return;
  }
  if (!reply.summary.volumes.length) return clearSession();
  modal.close();
  ({ summary, skipped, section, demo, result: page, restoredSubset } = reply);
  search = '';
  draw();
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  announce(t('Check complete.', '检查完成。'));
}

function addFiles(files: FileList | File[] | null, isDemo = false) {
  if (scanning || !files?.length) return;
  const { selection, close } = offerFiles([...files]);
  closeFiles = close;
  read({ type: 'add', selection, demo: isDemo });
}

picker.addEventListener('change', () => {
  addFiles(picker.files);
  picker.value = '';
});
modal.addEventListener('cancel', event => {
  if (scanning) {
    event.preventDefault();
    send({ type: 'cancel' });
  }
});
modal.addEventListener('click', event => {
  if (event.target === modal && !scanning) {
    const r = modal.getBoundingClientRect();
    if (event.clientY < r.top || event.clientY > r.bottom || event.clientX < r.left || event.clientX > r.right) modal.close();
  }
});

document.addEventListener('input', event => {
  if (!(event.target instanceof HTMLInputElement) || event.target.id !== 'search') return;
  search = event.target.value;
  clearTimeout(timer);
  ticket++;
  timer = setTimeout(() => showPage(), 110);
});

document.addEventListener('click', event => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLElement>('[data-act]');
  if (!button) return;
  const { act } = button.dataset;
  switch (act) {
    case 'choose': picker.click(); break;
    case 'demo': addFiles(examples(), true); break;
    case 'cancel': send({ type: 'cancel' }); break;
    case 'remove': read({ type: 'remove', index: Number(button.dataset.index) }); break;
    case 'close': modal.close(); break;
    case 'language':
      toggleLanguage();
      draw();
      document.querySelector<HTMLElement>('[data-act=language]')?.focus({ preventScroll: true });
      break;
    case 'help': dialog(t('How it works', '使用指南'), help()); break;
    case 'exports': dialog(t('Export results', '导出结果'), exportsView(demo)); break;
    case 'plan': if (summary) dialog(t('ZIP plan', '分卷计划'), plan(summary, demo)); break;
    case 'save-plan':
      if (summary) download('plan', privatePlan(summary, chinese));
      modal.close();
      break;
    case 'download': {
      const format = button.dataset.format as Download;
      button.setAttribute('disabled', '');
      if (format === 'samples') {
        examplePack().then(blob => receive({ type: 'download', format, blob }))
          .catch(() => receive({ type: 'error', code: 'readFailed', name: '' }));
      } else send({ type: 'download', format });
      break;
    }
    case 'clear':
      if (demo) clearSession();
      else dialog(t('Clear this session?', '清空当前会话？'), html`<div class="guide">
        <p>${t('Unsaved results will be lost. Your original files and downloaded ledgers stay on disk.', '未保存的结果将丢失。原始文件和已下载的清单不受影响。')}</p>
        <div class="actions"><button class="btn secondary" data-act="close">${t('Cancel', '取消')}</button>
        <button class="btn primary" data-act="confirmed">${t('Clear session', '清空会话')}</button></div></div>`);
      break;
    case 'confirmed': clearSession(); break;
    case 'section':
      if (summary) {
        section = button.dataset.section as Section;
        search = '';
        (element('search') as HTMLInputElement).value = '';
        element('tabs').innerHTML = tabs(summary, section).value;
        const active = element('tabs').querySelector<HTMLButtonElement>('[aria-pressed=true]')!;
        active.focus({ preventScroll: true });
        active.scrollIntoView({ inline: 'nearest', block: 'nearest' });
        showPage();
      }
      break;
    case 'prev': if (page) showPage(true, page.page - 1); break;
    case 'next': if (page) showPage(true, page.page + 1); break;
    case 'reset-search': resetSearch(); break;
  }
});

let enters = 0;
window.addEventListener('dragenter', event => {
  if (!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  if (!modal.open) {
    enters++;
    drag.hidden = false;
  }
});
window.addEventListener('dragover', event => {
  if (!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = modal.open ? 'none' : 'copy';
});
window.addEventListener('dragleave', () => {
  enters = Math.max(0, enters - 1);
  if (!enters) drag.hidden = true;
});
window.addEventListener('drop', event => {
  event.preventDefault();
  enters = 0;
  drag.hidden = true;
  if (!modal.open) addFiles(event.dataTransfer?.files ?? null);
});
draw();
if (location.hash === '#demo') addFiles(examples(), true);
