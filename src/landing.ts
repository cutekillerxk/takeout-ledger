import { Fragment, chinese, html, icon, t } from './ui.ts';

declare const LOGO_SOURCE: string;
const repo = 'https://github.com/cutekillerxk/takeout-ledger';

export function header() {
  return html`<div class="wrap topbar">
    <div class="brand"><span aria-hidden="true">${new Fragment(LOGO_SOURCE)}</span>Takeout Ledger</div>
    <nav class="topnav" aria-label="${t('About this tool', '关于工具')}">
      <button data-act="help">${t('How it works', '使用指南')}</button>
      <a class="repo" href="${repo}" target="_blank" rel="noopener noreferrer">GitHub ${icon('up', 15)}</a>
      <button data-act="language" lang="${chinese ? 'en' : 'zh-CN'}">${t('中文', 'English')}</button>
    </nav>
  </div>`;
}

export function footer() {
  return html`<div class="wrap footerbar">
    <div>${icon('lock', 16)} ${t('Your files stay in this tab.', '文件只在当前标签页内处理。')}</div>
    <nav>${location.protocol !== 'file:' ? html`<a href="./index.html" download="takeout-ledger.html">
      ${icon('down', 16)} ${t('Save offline app', '下载离线版')}</a>` : html`<span>${icon('screen', 16)} ${t('Offline copy', '离线版')}</span>`}
      <a class="mobile-repo" href="${repo}" rel="noopener noreferrer" target="_blank">GitHub ${icon('up', 14)}</a>
      <a href="${repo}/issues" rel="noopener noreferrer" target="_blank">${t('Report an issue', '反馈问题')} ${icon('up', 14)}</a>
    </nav>
  </div>`;
}

// A small paper collage drawn with paths, with different scenes on each print.
function prints() {
  return html`<span class="illustration" aria-hidden="true">
    <svg viewBox="0 0 330 192" width="330" height="192" fill="none">
      <defs>
        <filter id="shadow" x="-40%" y="-40%" width="180%" height="200%">
          <feDropShadow dx="0" dy="7" stdDeviation="5" flood-color="#2e503c" flood-opacity=".13"/>
        </filter>
        <clipPath id="photo"><rect width="104" height="82" rx="3"/></clipPath>
      </defs>
      <path d="M20 76l13 4m-1-25 11 10m5-25 6 12m239 31 14-5m-21-7 10-10m-22 0 5-14"
        stroke="#7ba390" stroke-width="2.5" stroke-linecap="round"/>
      <g transform="translate(52 39) rotate(-11 62 61)">
        <rect width="124" height="121" rx="7" fill="#fffefa" stroke="#bfcebf" filter="url(#shadow)"/>
        <g transform="translate(10 10)" clip-path="url(#photo)">
          <rect width="104" height="82" fill="#c7e4dc"/>
          <circle cx="28" cy="24" r="10" fill="#fffbdb"/>
          <path d="M-5 76 40 29l22 27 11-10 37 32v10H-5" fill="#75b3a1"/>
          <path d="M30 39 40 29l11 13-8-2-4 3-3-4Z" fill="#f7f5df"/>
          <path d="M-1 69c36-27 80-14 108 0v20H-1" fill="#337563"/>
          <path d="M-2 80C44 79 64 51 106 53v31H-2" fill="#155847"/>
        </g>
        <path d="M12 105h30m5 0h16m34 0h14" stroke="#a4b7a7" stroke-linecap="round" stroke-width="3"/>
      </g>
      <g transform="translate(153 34) rotate(11 62 61)">
        <rect width="124" height="121" rx="7" fill="#fffefa" stroke="#c7cebd" filter="url(#shadow)"/>
        <g transform="translate(10 10)" clip-path="url(#photo)">
          <rect width="104" height="82" fill="#f9e8c7"/>
          <circle cx="70" cy="28" r="16" fill="#efac42"/>
          <path d="M-5 28c49 1 58 33 110 22v37H-5" fill="#edb37e"/>
          <path d="M-3 58c58 7 70-30 111-15v42H-3" fill="#d57e4c"/>
          <path d="M-2 60c49-13 61 19 109 11v18H-2" fill="#b65f39"/>
        </g>
        <path d="M12 105h30m5 0h16m34 0h14" stroke="#b8b4a4" stroke-linecap="round" stroke-width="3"/>
      </g>
      <circle cx="162" cy="132" r="25" fill="#155947" stroke="#f8f8f1" stroke-width="4" filter="url(#shadow)"/>
      <path d="M152 128h20l-5-5m5 13h-20l5 5" stroke="#fff" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    </svg>
  </span>`;
}

export function landing() {
  return html`<div class="wrap landing">
    <section class="hero">
      <div class="intro">
        <p class="overline"><i></i>Google Photos Takeout</p>
        <h1>${t('Catch conflicts', '合并相册之前，')}<br><em>${t('before you merge.', '先检查文件冲突。')}</em></h1>
        <p class="lead">${t('Two Takeout ZIPs can hold different photos at the same path. Check for overwrites and find matching JSON files without extracting your backup.', '两个 Takeout 压缩包里，同一路径可能对应不同照片。无需解压，就能检查覆盖风险、查找配套 JSON 文件。')}</p>
        <div class="actions">
          <button class="btn primary" data-act="choose">${icon('folder', 20)} ${t('Choose files', '选择文件')}</button>
          <button class="btn secondary" data-act="demo">${t('Try an example', '试用示例')} ${icon('arrow')}</button>
        </div>
        <p class="subtle">${icon('lock', 15)} ${t('Processed locally. No uploads or sign-in.', '本地处理，无需上传或登录。')}</p>
      </div>
      <button class="drop" data-act="choose">
        ${prints()}
        <strong>${t('Drop your ZIPs here', '拖入 ZIP 文件')}</strong>
        <span>${t('Takeout ZIPs, ZIP64 or a saved .jsonl ledger', '支持 Takeout ZIP、ZIP64 和 .jsonl 清单')}</span>
      </button>
    </section>
    <section class="guides" aria-label="${t('What you can check', '可检查的内容')}">
      <article>${icon('layers', 23)}<div><h2>${t('Spot conflicting files', '识别同名冲突')}</h2>
        <p>${t('Compare paths, sizes and CRCs across export series before combining folders.', '跨系列核对路径、大小和 CRC，提前发现可能被覆盖的文件。')}</p></div></article>
      <article>${icon('split', 23)}<div><h2>${t('Locate split pairs', '定位跨卷文件')}</h2>
        <p>${t('See which ZIP holds a photo and which holds its JSON metadata.', '查明照片和配套 JSON 分别在哪一卷。')}</p></div></article>
      <article>${icon('save', 22)}<div><h2>${t('Resume in batches', '分批核对')}</h2>
        <p>${t('Save a private index and add more ZIPs later, even on another device.', '保存私人索引，之后可在其他设备导入清单，继续添加分卷。')}</p></div></article>
    </section>
  </div>`;
}

export function help() {
  return html`<div class="guide">
    <h3>${t('1. Select your original Takeout ZIPs', '1. 选择原始 Takeout ZIP')}</h3>
    <p>${t('Use a Google Photos–only export when possible. Select several ZIPs at once or add them in batches. The app looks for media files and companion JSON names anywhere in each ZIP.', '建议只导出 Google 相册。可一次选取多个 ZIP，也可分批添加。工具会检查 ZIP 各目录中支持的媒体文件及配套 JSON 文件名。')}</p>
    <h3>${t('2. Check each series separately', '2. 分系列核对')}</h3>
    <code>takeout-20261115T005845Z-<b>1</b>-001.zip</code>
    <p>${t('The bold number identifies a series. The final number identifies a ZIP part. Name matching never crosses series or folders. Numbering gaps only cover parts up to the highest number selected. Compare the last part with your download list.', '加粗数字代表系列，最后一组数字代表卷号。仅在同一系列、同一文件夹内按名称配对。只检查已知最大卷号之前的缺口，请对照下载列表核实最后一卷。')}</p>
    <h3>${t('3. Keep both originals', '3. 保留两份原件')}</h3>
    <p>${t('The app reads ZIP directory records and the archive trailer. It never extracts members or reads dates and locations from JSON. Equal sizes and CRCs suggest a repeat but cannot prove two photos are identical. Some media have no JSON of their own.', '工具只解析 ZIP 中央目录及末尾记录，不解压成员，也不读取 JSON 中的日期和位置。大小和 CRC 相同只能提示疑似重复。部分媒体本身就没有独立的 JSON。')}</p>
    <p>${t('A report cannot confirm cloud coverage, data integrity or import success. Verify the original files independently and keep another backup.', '报告无法确认云端内容齐全、文件完好或导入成功。请独立核实原件并保留另一份备份。')}</p>
    <h3>${t('Import risks', '导入去重风险')}</h3>
    <p>${t('The Import risks tab appears when files in different folders have the same filename and size but different CRC32 values. Some importers can mistake them for copies. Save the private plan, keep every original and verify each one by content after import.',
      '不同目录有同名、同大小但 CRC32 不同的媒体时，会出现「导入去重风险」页签。部分导入工具可能误判为重复文件。请保存私人计划，保留所有原件，导入后按内容逐一核对。')}</p>
    <h3>${t('Using an older ledger', '使用旧清单')}</h3>
    <p>${t('Existing ledgers reopen with their saved paths. Versions that skipped .s.json or ..json cannot recover those names from a ledger alone. Start a new scan from the original ZIPs and save a new ledger to include them.', '旧清单仍可打开，但无法恢复当时未收录的 .s.json 或 ..json 等路径。若需要检查这些文件，请用原始 ZIP 重新开始检查并保存新清单。')}</p>
    <h3>${t('Privacy and limits', '隐私与限制')}</h3>
    <p>${t('Files are processed in browser memory. Closing or reloading this tab clears the session. Saved ledgers and CSVs contain filenames. Keep them private. The counts-only export omits names, dates and CRCs.', '文件在浏览器内存中处理。关闭或刷新标签页会清空会话。清单和 CSV 含有文件名，请妥善保管。汇总报告不含名称、日期和 CRC。')}</p>
    <p>${t('A session supports up to 512 ZIPs, 500,000 directory entries, 128 MiB of indexes and 64 Mi characters of stored paths. A ledger can be up to 192 MiB. Available memory can lower these limits.', '单次最多支持 512 个 ZIP、50 万条目录记录、128 MiB 索引和约 6,710 万个路径字符。单份清单不超过 192 MiB。实际容量受设备内存限制。')}</p>
    <a href="${repo}#limits" target="_blank" rel="noreferrer">${t('Supported formats and limits', '支持格式与限制')} ${icon('up', 15)}</a>
  </div>`;
}
