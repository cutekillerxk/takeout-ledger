import type { Item, ResultPage, Row, Section, Summary, Volume } from './core/analyze.ts';
import { gapsFor, serial, staging } from './core/plan.ts';
import { hex32 } from './core/reports.ts';
import { bytes, html, icon, labels, numbers, risks, statuses, t } from './ui.ts';

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
const shortPart = (v: Volume) => serial(v.series) + (v.token ? ' · ' + v.token : '');
const sections: Section[] = ['conflicts', 'split', 'loose', 'repeats', 'media'];

function title(s: Summary) {
  const n = numbers(s.counts.conflicts);
  if (s.counts.conflicts) return t(n + (s.counts.conflicts === 1 ? ' conflicting path' : ' conflicting paths'), n + ' 处路径冲突');
  if (s.missingParts) return t('Check the ZIP sequence', '请核对卷号');
  if (!s.counts.media) return t('No supported media found', '未找到支持的媒体文件');
  return t('No path conflicts found', '未发现路径冲突');
}

function message(s: Summary) {
  if (s.counts.conflicts) return t('Keep the originals separate. Review each path before combining folders.', '请分别保留原件，合并文件夹前逐一核对冲突路径。');
  if (s.missingParts) return t('Some ZIP numbers are missing from your selection. Check the download list.', '所选文件的卷号存在缺口，请核对下载清单。');
  if (!s.counts.media) return t('Choose the original ZIPs from a Google Photos export.', '请选择来自 Google 相册导出的原始 ZIP。');
  return t('The selected ZIP indexes have no detected conflicts. Verify the part list and original files separately.', '所选 ZIP 索引中未检测到冲突，请另行核实卷号清单与原始文件。');
}

function counters(s: Summary) {
  return html`<div class="statline">
    <span><b>${numbers(s.volumes.length)}</b> ${t(s.volumes.length === 1 ? 'ZIP' : 'ZIPs', '个 ZIP')}</span>
    <span><b>${numbers(s.series.length)}</b> ${t('series', '个系列')}</span>
    <span><b>${numbers(s.counts.media)}</b> ${t(s.counts.media === 1 ? 'media file' : 'media files', '份媒体')}</span>
    <span><b>${numbers(s.matched)}</b> ${t(s.matched === 1 ? 'JSON match' : 'JSON matches', '组 JSON 配对')}</span>
  </div>`;
}

function compactPlan(s: Summary) {
  return html`<aside class="side">
    <section class="plan surface">
      <div class="plan-title">${icon('layers', 20)}<h2>${t('Series plan', '分卷概览')}</h2></div>
      <p class="caption">${t('Use a separate folder for each series.', '每个系列分别存放在独立文件夹中。')}</p>
      <div class="series-list">${s.series.slice(0, 4).map((series, i) => html`<div class="series-entry">
        <div class="row-top"><span class="series-badge">${serial(i)}</span>
          <span class="mono">${series.key}</span></div>
        <div class="tokens">${series.volumes.slice(0, 8).map(id => html`<span class="token" title="${s.volumes[id].name}">
          ${s.volumes[id].token || t('Unknown number', '未知卷号')}</span>`)}
          ${series.volumes.length > 8 && html`<span class="token">+${series.volumes.length - 8}</span>`}</div>
        ${series.gaps.length > 0 && html`<p class="gap">${t('Check parts', '请核对')} ${gapsFor(series)}</p>`}
      </div>`)}
      ${s.series.length > 4 && html`<p class="caption">${t('More series', '其他系列')} +${s.series.length - 4}</p>`}</div>
      <dl class="sizes">
        <div><dt>${t('ZIP size', '压缩包大小')}</dt><dd>${bytes(s.bytes)}</dd></div>
        <div><dt>${t('Expanded estimate', '预计解压大小')}</dt><dd>${bytes(s.expanded)}</dd></div>
      </dl>
      <button class="btn secondary block" data-act="plan">${t('View ZIP plan', '查看分卷计划')} ${icon('arrow', 16)}</button>
    </section>
    <p class="limit">${icon('info', 17)}<span>${t('Index check only. Compare the last part with your Takeout download list and keep your originals.', '只核对索引。请对照 Takeout 下载列表核实最后一卷，并保留原件。')}</span></p>
  </aside>`;
}

export function tabs(s: Summary, section: Section) {
  return html`<div class="tabs" role="group" aria-label="${t('Filter results', '筛选结果')}">
    ${sections.map(tab => html`<button data-act="section" data-section="${tab}" aria-pressed="${String(tab === section)}">
      ${labels()[tab]} <span>${numbers(s.counts[tab])}</span></button>`)}
  </div>`;
}

export function dashboard(s: Summary, demo: boolean, skipped: number, section: Section, result: ResultPage, query: string, restoredSubset: boolean) {
  return html`<div class="wrap dashboard">
    <section class="dash-head">
      <div>
        <p class="overline">${demo ? html`<span class="demo-badge">${t('Example', '示例')}</span>` : html`<i></i>${t('ZIP index check', 'ZIP 索引检查')}`}</p>
        <h1>${title(s)}</h1>
        <p>${message(s)}</p>
      </div>
      <div class="actions">
        <button class="btn primary" data-act="choose">${icon(demo ? 'folder' : 'plus')} ${demo ? t('Use my files', '检查自己的文件') : t('Add files', '添加文件')}</button>
        <button class="btn secondary" data-act="exports">${icon('down')} ${t('Save & export', '保存与导出')}</button>
        <button class="btn plain" data-act="clear">${t('Clear', '清空')}</button>
      </div>
    </section>
    ${counters(s)}
    ${skipped > 0 && html`<p class="notice">${icon('check')} ${t('Already indexed ZIPs skipped', '跳过已收录的 ZIP')} · ${numbers(skipped)}</p>`}
    ${restoredSubset && html`<p class="notice restored">${icon('info')}
      ${t('Ledgers store selected names only. If yours predates .s.json and ..json support, start a new scan with the original ZIPs to include those files.', '清单只包含当时收录的名称。若清单来自尚未支持 .s.json 和 ..json 的版本，请用原始 ZIP 重新开始检查，以收录这些文件。')}</p>`}
    ${s.missingParts > 0 && html`<button class="notice attention" data-act="plan">${icon('warn')}
      ${t('Missing part numbers', '卷号缺口')} · ${numbers(s.missingParts)} · ${t('Review ZIP plan', '查看分卷计划')} ${icon('arrow', 15)}</button>`}
    ${s.unknownArchives > 0 && html`<button class="notice attention" data-act="plan">${icon('info')}
      ${t('Unrecognized names are isolated. No pairing across these ZIPs.', '未识别卷号的 ZIP 已单独处理，无法跨卷配对。')} ${icon('arrow', 15)}</button>`}
    <div class="dash-grid">
      <div class="maincol">
        <div id="tabs">${tabs(s, section)}</div>
        <div class="filterline">
          <label class="search">${icon('search', 17)}<input type="search" id="search" maxlength="256" autocomplete="off"
            spellcheck="false" placeholder="${t('Filter by path', '按路径筛选')}" aria-label="${t('Filter by path', '按路径筛选')}" value="${query}"></label>
          <button class="mobile-plan" data-act="plan">${t('ZIP plan', '分卷计划')} ${icon('arrow', 15)}</button>
        </div>
        <div id="results">${results(s, section, result, query)}</div>
      </div>
      ${compactPlan(s)}
    </div>
  </div>`;
}

function detail(s: Summary, item: Item, showPath: boolean, showNote: boolean) {
  const volume = s.volumes[item.volume];
  const { note, media } = item;
  return html`<details class="occurrence">
    <summary>
      <span class="part-badge mono" title="${volume.name}">${shortPart(volume)}</span>
      <strong>${bytes(item.entry[1])}</strong>
      <span class="crc mono">${hex32(item.entry[2])}</span>
      <span class="note-status ${note ? 'linked' : ''}">
        ${note && icon('split', 15)}
        ${item.state === 'split' && note ? t('JSON in ', 'JSON 在 ') + shortPart(s.volumes[note.volume]) : statuses()[item.state]}
      </span>
      ${icon('chevron', 15)}
      ${showPath && html`<span class="variant-path mono">${item.entry[0]}</span>`}
      ${showNote && note && html`<span class="variant-path mono">JSON · ${note.entry[0]}</span>`}
    </summary>
    <dl class="inspect">
      <div><dt>ZIP</dt><dd>${volume.name}</dd></div>
      <div><dt>${t('Path', '路径')}</dt><dd>${item.entry[0]}</dd></div>
      <div><dt>${t('Bytes · CRC32', '字节 · CRC32')}</dt><dd>${numbers(item.entry[1])} · ${hex32(item.entry[2])}</dd></div>
      ${note && html`<div><dt>JSON · ZIP</dt><dd>${s.volumes[note.volume].name}</dd></div>
        <div><dt>JSON</dt><dd>${note.entry[0]}</dd></div>
        <div><dt>${t('JSON bytes · CRC32', 'JSON 字节 · CRC32')}</dt><dd>${numbers(note.entry[1])} · ${hex32(note.entry[2])}</dd></div>`}
      ${media && html`<div><dt>${t('Media ZIP', '媒体所在 ZIP')}</dt><dd>${s.volumes[media.volume].name}</dd></div>
        <div><dt>${t('Media path', '媒体路径')}</dt><dd>${media.entry[0]}</dd></div>`}
    </dl>
  </details>`;
}

function card(s: Summary, row: Row, section: Section) {
  const firstPath = row.items[0].entry[0];
  const showPath = row.items.some(item => item.entry[0] !== firstPath);
  const showNote = row.items.some(item => item.note?.entry[0] !== row.items[0].note?.entry[0]);
  const risk = row.risk ?? row.items[0].risk;
  const warning = risk && risk !== 'repeat';
  return html`<article class="surface record">
    <div class="record-head">
      <div>
        <h3>${nameOf(firstPath)}</h3>
        ${folderOf(firstPath) && html`<p class="path mono">${folderOf(firstPath)}</p>`}
      </div>
      ${risk && html`<span class="risk ${warning ? 'danger' : ''}">
        ${warning && icon('warn', 15)} ${risks()[risk]}</span>`}
    </div>
    <div class="occurrences">${row.items.map(item => detail(s, item, showPath, showNote))}</div>
    ${row.omitted > 0 && html`<p class="record-tip">+${numbers(row.omitted)} ${t('more in the private CSV.', '条记录，请查看私人 CSV。')}</p>`}
    ${section === 'conflicts' && html`<p class="record-tip">${icon('info', 16)}
      ${row.withinSeries ? t('At least one series has an internal conflict. Keep the affected ZIPs separate while you check the paths.', '至少一个系列内部存在冲突。请分开存放相关 ZIP，逐一核对路径。')
        : t('Keep each version with its own series. Avoid extracting both to one folder.', '请将各版本与各自系列存放在一起，避免解压到同一文件夹。')}</p>`}
  </article>`;
}

export function results(s: Summary, section: Section, data: ResultPage, query: string) {
  const hints: Record<Section, string> = {
    conflicts: t('Expand a row to compare the original paths and JSON files.', '展开记录，核对原始路径和配套 JSON 文件。'),
    split: t('Keep these ZIPs available together when matching photos and metadata.', '匹配照片和元数据时，请同时保留这些分卷。'),
    loose: t('Unmatched names can be normal for edited copies and Live Photos. Check for missing parts first.', '编辑副本和实况照片有时没有独立的 JSON。请先检查分卷是否齐全。'),
    repeats: t('Equal sizes and CRCs suggest a repeat. Verify the files before removing any copy.', '大小和 CRC 相同只能提示可能重复。移除副本前请核实原件。'),
    media: t('Each appearance is listed separately, including album copies.', '每次出现都单独计数，包括不同相册中的副本。'),
  };
  return html`<p class="hint">${hints[section]}</p>
    ${data.total === 0 ? html`<div class="empty surface">
      ${icon(query.trim() ? 'search' : 'check', 24)}
      <strong>${query.trim() ? t('No paths match your search', '未找到匹配路径') : t('Nothing in this category', '本分类暂无记录')}</strong>
      ${query.trim() && html`<button data-act="reset-search">${t('Clear filter', '清除筛选')}</button>`}
    </div>` : data.rows.map(row => card(s, row, section))}
    ${data.pages > 1 && html`<div class="pagination">
      <button data-act="prev" class="btn secondary" ${data.page === 1 && 'disabled'}>${icon('back')} ${t('Previous', '上一页')}</button>
      <span>${numbers(data.page)} / ${numbers(data.pages)}</span>
      <button data-act="next" class="btn secondary" ${data.page === data.pages && 'disabled'}>${t('Next', '下一页')} ${icon('arrow')}</button>
    </div>`}`;
}

export function plan(s: Summary, demo: boolean) {
  return html`<div class="guide">
    <p>${t('Keep original ZIPs intact. Use separate working folders for different series. Review any same-series conflicts before extracting.', '保留原始 ZIP。不同系列请使用独立工作目录。若同一系列内有冲突，请在解压前逐一核查。')}</p>
    <dl class="sizes">
      <div><dt>${t('All ZIPs', '压缩包合计')}</dt><dd>${bytes(s.bytes)}</dd></div>
      <div><dt>${t('All expanded entries', '全部文件解压估算')}</dt><dd>${bytes(s.expanded)}</dd></div>
      <div><dt>${t('Both on disk, estimated', '两者共存估算')}</dt><dd>${bytes(s.bytes + s.expanded)}</dd></div>
    </dl>
    <p class="caption">${t('Based on declared sizes, before filesystem overhead. Check every series against the original part list, including the last ZIP.', '基于目录标示大小，不含文件系统开销。请核对每个系列的原始列表，特别是最后一卷。')}</p>
    <button class="btn secondary" data-act="save-plan">${icon('down')} ${t('Save private plan', '下载私人计划')} · TXT</button>
    ${s.unknownArchives > 0 && html`<p class="caption">${t('S01 and S02 are display labels. Use the full isolated-… folder names. Check any older isolated-S01 folders against the original ZIP names first.', 'S01、S02 只是显示序号。请使用完整的 isolated-… 目录名。若已有 isolated-S01 等旧目录，先对照原 ZIP 文件名确认归属。')}</p>`}
    ${s.series.map((group, index) => html`<section class="plan-group">
      <h3><span class="series-badge">${serial(index)}</span> <span class="mono">${staging(group)}</span></h3>
      ${!group.known && html`<p class="gap">${t('Unknown archive name. This ZIP is isolated.', '文件名未识别，此 ZIP 已独立处理。')}</p>`}
      ${group.gaps.length > 0 && html`<p class="gap">${t('Check parts', '请核对卷号')} ${gapsFor(group)}</p>`}
      <p class="caption">${t('Expanded', '预计解压')} ${bytes(group.expanded)} · ${t('Conflicts', '冲突')} ${numbers(group.risks)}</p>
      ${group.volumes.map(id => html`<div class="zip-list">
        <div><span class="mono">${s.volumes[id].name}</span><small>${bytes(s.volumes[id].bytes)}
          · ${numbers(s.volumes[id].media)} ${t('media', '媒体')} · ${numbers(s.volumes[id].sidecars)} JSON</small></div>
        ${!demo && html`<button class="btn plain" data-act="remove" data-index="${id}" title="${t('Remove from this view', '从当前视图移除')}">${t('Remove', '移除')}</button>`}
      </div>`)}
    </section>`)}
    ${s.clusters.length > 0 && html`<h3>${t('ZIPs linked by matching names', '有配对关系的分卷')}</h3>
      <p>${t('Each group shares JSON pairs directly or through another part. Album links and other dependencies may still span groups.', '每组中的照片和 JSON 在不同卷之间直接或间接相连。相册和其他关联仍可能跨组。')}</p>
      ${s.clusters.map(cluster => html`<p class="cluster"><b>${cluster.volumes.map(id => shortPart(s.volumes[id])).join(' / ')}</b><br>
        ${numbers(cluster.pairs)} ${t('pairs', '组配对')} · ZIP ${bytes(cluster.bytes)} · ${t('Expanded', '预计解压')} ${bytes(cluster.expanded)}</p>`)}`}
    ${!demo && html`<p class="caption">${t('Removing a ZIP only removes its index from this session. No files are changed.', '移除操作仅会从当前会话移除对应索引，不会修改文件。')}</p>`}
  </div>`;
}

export function exportsView(demo: boolean) {
  return html`<div class="download-list">
    <button data-act="download" data-format="ledger">${icon('save', 22)}<span>
      <b>${t('Save private ledger', '保存私人清单')} · JSONL</b>
      <small>${t('Reopen this index to add more ZIPs. Includes paths and CRCs.', '下次重新打开即可继续添加分卷。包含路径和 CRC。')}</small></span>${icon('down')}</button>
    <button data-act="download" data-format="csv">${icon('rows', 22)}<span>
      <b>${t('Private file list', '私人文件明细')} · CSV</b>
      <small>${t('Review all paths, matches and conflicts in a spreadsheet.', '在表格中查看所有路径、配对和冲突。')}</small></span>${icon('down')}</button>
    <button data-act="save-plan">${icon('layers', 22)}<span>
      <b>${t('Private ZIP plan', '私人分卷计划')} · TXT</b>
      <small>${t('Keep the folder plan, gaps, linked ZIPs and size estimates.', '保存建议目录、卷号缺口、关联分卷和空间估算。')}</small></span>${icon('down')}</button>
    <button data-act="download" data-format="totals">${icon('paper', 22)}<span>
      <b>${t('Counts only', '纯计数汇总')} · JSON</b>
      <small>${t('For sharing. Omits names, dates, file sizes and CRCs.', '方便分享，不含名称、日期、文件大小和 CRC。')}</small></span>${icon('down')}</button>
    ${demo && html`<button data-act="download" data-format="samples">${icon('folder', 22)}<span>
      <b>${t('Example archives', '示例压缩包')} · ZIP</b>
      <small>${t('Unpack once to get four test ZIPs. File contents are placeholders.', '解压外层即可获得 4 个测试 ZIP。文件内容为占位数据。')}</small></span>${icon('down')}</button>`}
  </div>`;
}
