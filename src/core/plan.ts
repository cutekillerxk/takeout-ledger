import type { Analysis, Series, Summary } from './analyze.ts';
import { TextOutput } from './ledger.ts';
import type { Part } from './model.ts';
import { hex32, importLabel } from './reports.ts';

export function serial(index: number) {
  return 'S' + String(index + 1).padStart(2, '0');
}

// FNV-1a over a canonical index. This is a stable folder label, not a content
// checksum. Keeping it ASCII avoids reserved device names and case-folding on
// Windows. Every input part already has its retained entries in sorted order.
export function isolatedKey(part: Part): string {
  const encoder = new TextEncoder();
  let hash = 0xcbf29ce484222325n;
  function append(row: readonly unknown[]) {
    for (const byte of encoder.encode(JSON.stringify(row) + '\n')) {
      hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
    }
  }
  append([part.name, part.bytes, part.records, part.indexBytes, part.expanded]);
  for (const entry of part.entries) append(entry);
  return 'isolated-' + hash.toString(16).padStart(16, '0');
}

export function staging(group: Series) {
  return group.key + '/';
}

export function gapsFor(group: Series) {
  return group.gaps.map(([start, end]) => {
    const n = String(start).padStart(3, '0');
    return start === end ? n : n + '–' + String(end).padStart(3, '0');
  }).join(', ');
}

// Plain text is intentional. Untrusted filenames are never shell commands.
export function privatePlan(s: Summary, chinese: boolean, imports: Analysis['imports'] = []): Blob {
  const t = (en: string, zh: string) => chinese ? zh : en;
  const zipLabel = (id: number) => 'Z' + String(id + 1).padStart(3, '0');
  const lines = [
    t('Takeout Ledger · Private ZIP plan', 'Takeout Ledger · 私人分卷计划'),
    t('Keep the original ZIPs. Check the final part number of each series against your download list.',
      '请保留原始 ZIP，并对照下载列表核对各系列的最后一卷。'),
    t('Keep series in separate working folders. Check within-series conflicts before extracting anything.',
      '建议分系列建立独立工作目录。解压前请先检查系列内部的冲突。'),
    t('Sizes are estimates from the selected ZIP indexes. File contents and backups have not been verified.',
      '大小依据已选 ZIP 的索引估算。未验证文件内容或备份完整性。'),
    '',
    t('ZIP bytes', '压缩包字节数') + ' · ' + s.bytes,
    t('Expanded bytes', '预计解压字节数') + ' · ' + s.expanded,
    t('Conflicting paths', '冲突路径') + ' · ' + s.counts.conflicts,
    t('Import risk groups', '导入去重风险组数') + ' · ' + s.counts.imports,
    t('Missing part numbers', '卷号缺口') + ' · ' + s.missingParts,
  ];
  if (s.recordsOutsideChecks) lines.push(
    t('Index records outside checks', '未纳入检查的索引记录') + ' · ' + s.recordsOutsideChecks
      + t(' (may include folders, album descriptions or unsupported formats)', '（可能包括目录、相册说明或不支持的格式）'));
  if (s.counts.imports) lines.push('',
    t('Files in different folders share a name and size but have different CRC32 values. Some importers may skip a file.',
      '不同目录中存在同名、同大小但 CRC32 不同的文件。某些工具导入时可能误跳过文件。'),
    t('Keep every original. After import, verify each original by content. Use the import_group column in the private CSV to compare locations.',
      '请保留所有原件。导入后按内容逐一核对原件。可在私人 CSV 中按 import_group 列查看对应位置。'));
  if (s.unknownArchives) lines.push(
    t('S01-style labels can change. Use the full isolated-… folder names and verify any old numbered folders against their ZIP names.',
      'S01 等序号可能变化，请使用完整的 isolated-… 目录名，并对照原 ZIP 文件名核实旧编号目录。'));
  for (const [index, group] of s.series.entries()) {
    lines.push('', serial(index) + ' · ' + staging(group));
    if (!group.known) lines.push(t('Unknown ZIP name. Keep isolated.', '未识别卷号，请单独存放。'));
    if (group.gaps.length) lines.push(t('Check these part numbers', '请核对卷号') + ' · ' + gapsFor(group));
    lines.push(t('Conflicting paths', '冲突路径') + ' · ' + group.risks);
    if (group.importGroups) lines.push(t('Import risk groups touching this series', '涉及此系列的导入去重风险组数') + ' · ' + group.importGroups);
    lines.push((imports.length ? t('ID · ', '编号 · ') : '')
      + t('ZIP · compressed bytes · expanded bytes · media · sidecars', 'ZIP · 压缩字节数 · 解压字节数 · 媒体 · 配套 JSON'));
    for (const id of group.volumes) {
      const v = s.volumes[id];
      lines.push((imports.length ? zipLabel(id) + ' · ' : '') + [v.name, v.bytes, v.expanded, v.media, v.sidecars].join(' · '));
    }
  }
  if (s.clusters.length) {
    lines.push('', t('ZIPs linked by JSON names', '按 JSON 文件名关联的分卷'),
      t('Other relationships, including albums, may span these groups.', '相册等其他关联可能跨组。'));
    for (const cluster of s.clusters) {
      lines.push('', t('Pairs', '配对') + ' · ' + cluster.pairs + '    ' + t('ZIP bytes', '压缩字节数') + ' · ' + cluster.bytes);
      for (const id of cluster.volumes) lines.push('  ' + s.volumes[id].name);
    }
  }
  const output = new TextOutput();
  output.write(lines.join('\n') + '\n');
  // The archive list above maps each Z number to one ZIP. Keep the full list
  // of affected paths in the worker and stream the text into bounded chunks.
  if (imports.length) {
    output.write('\n' + t('Import risks by group · ZIP ID · CRC32 · path', '导入去重风险分组 · ZIP 编号 · CRC32 · 路径') + '\n');
    for (const { items } of imports) {
      output.write('\n' + importLabel(items[0].importGroup!) + ' · ' + items[0].entry[1] + t(' bytes', ' 字节') + '\n');
      for (const { volume, entry } of items) {
        output.write('  ' + zipLabel(volume) + ' · ' + hex32(entry[2]) + ' · ' + entry[0] + '\n');
      }
    }
  }
  return output.finish('text/plain;charset=utf-8');
}
