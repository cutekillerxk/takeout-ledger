# Takeout Ledger

**解压 Google 相册的 Takeout 备份之前，先检查同名文件会不会互相覆盖。**

[打开应用](https://cutekillerxk.github.io/takeout-ledger/?lang=zh) · [直接查看示例](https://cutekillerxk.github.io/takeout-ledger/?lang=zh#demo) · [English](README.md) · [检查规则与文件格式](docs/format.md)

不同导出系列中，完全相同的路径 `Photos from 2025/IMG_0001(1).jpg` 可能指向两张不同的照片。如果把两份备份解压到同一目录，照片可能被覆盖，也可能配上另一张照片的日期和位置。Takeout Ledger 会列出两个版本、各自所在的 ZIP，以及对应的 JSON 元数据文件。

[![示例中同一路径下的文件分别为 100 和 200 字节，可展开查看来源和配套 JSON。](docs/report-zh.png)](https://cutekillerxk.github.io/takeout-ledger/#demo)

## 检查自己的备份

1. 在 [Google Takeout](https://takeout.google.com/) 中尽量只选择 Google 相册，导出为 ZIP，保留原始文件名。
2. [打开应用](https://cutekillerxk.github.io/takeout-ledger/)，拖入一个或多个 ZIP。也可以先点页面底部的「下载离线版」，断网后直接打开保存的 HTML。
3. 在「冲突」中展开记录，查看每个版本的原始路径、大小、CRC32 和配套 JSON 文件。即使照片还没到，两份配套 JSON 也可能相互覆盖。检查还会提示 `present.jpg.json` 和 `PRESENT.JPG.json` 这样的大小写差异，以及 Unicode 规范化后才重合的路径。
4. 打开「查看分卷计划」，核对卷号缺口和跨卷配对。建议每个系列使用独立工作目录。如果同一系列内部也有冲突，请先分别检查原始 ZIP。
5. 如果备份很大，点「保存与导出 → 保存私人清单」。下次打开 `.jsonl` 清单，再添加后续 ZIP。重复导入相同索引会自动跳过。若同一卷号出现不同索引，本次添加会中止，保留之前的结果。

**请保留原件。** 目录检查无法证明整个云端相册已导出、所有媒体完好或导入成功。请对照 Takeout 下载列表检查各系列的最后一卷，另外核实一份独立备份。

**继续使用旧清单时请留意。** 第 1 版格式的清单仍可打开。早期版本可能未收录 `.3gpp` 视频及其配套 JSON，或 `.jpg.s.json`、`.jpg..json` 这样的[短后缀文件](https://github.com/immich-app/immich/discussions/12292)。请用原始 ZIP 重新开始检查，另存一份新清单。直接向旧清单中追加同一卷时，新识别的条目可能引起索引冲突，本次添加会中止。

无法识别 ZIP 名称时，请使用计划中完整的 `isolated-…/` 目录名。加入其他卷后它仍保持不变。`S01` 等显示序号可能变化。若要复用旧计划里的 `isolated-S01/` 目录，请先对照原 ZIP 文件名确认归属。

## 核对导入时可能被误跳过的文件

[试试不同目录的两条 666 字节记录](https://cutekillerxk.github.io/takeout-ledger/?lang=zh#import-risk)。两个虚构 ZIP 没有同路径冲突，两条 JSON 都能匹配，却有一组导入去重风险。可从“保存与导出”里下载同一组示例压缩包。包内文件为占位数据。

年份目录和相册目录里都可能有一张 `IMG_0211(1).JPG`，两份文件的字节数恰好相同，但 CRC32 不同，提示内容可能有差异。[immich-go #1473](https://github.com/simulot/immich-go/issues/1473) 和 [PR #1474 的实测反馈](https://github.com/simulot/immich-go/pull/1474)记录了按文件名和大小去重时误跳过不同 JPEG 的案例。

[切换同名照片、改名后的照片和完全相同的副本](https://cutekillerxk.github.io/replay-notes/?lang=zh#photos)。在 [immich-go v0.32.0 的本地归档测试](docs/immich-go/README.md)中，两张照片单独处理都能保留。一起处理时，程序退出码为 0，却只保存了一张。更换第二张的文件名并相应调整 JSON 后，两张都能保留。

遇到这种情况，即使路径冲突为零，也会出现「**导入去重风险**」页签，列出需要核对的 ZIP 和路径。请保存私人分卷计划，或按 CSV 的 `import_group` 列筛选同一组文件，例如 `IM-001`。保留所有原件，导入后将每份原件与目标库中保存的文件逐一比较，或比对各自的文件校验值。风险提示本身无法证明导入工具实际漏掉了文件。[查看判定规则和适用范围](docs/format.md#cross-folder-import-risks)。

## 用公开问题的同名场景试一遍

[immich-go #1473](https://github.com/simulot/immich-go/issues/1473) 的报告者发现，136 份未成功迁移的文件在另一个系列里有同路径、不同大小的版本。[内置示例](https://cutekillerxk.github.io/takeout-ledger/#demo) 使用合成数据复现这种命名方式，ZIP 是真实压缩包，媒体内容使用占位字节。

| 页签 | 示例中的结果 |
| --- | --- |
| 冲突 | 一个路径对应 100 字节和 200 字节两个版本，各自关联本系列的 JSON。 |
| 跨卷配对 | `IMG_0002.jpg` 在第 002 卷，配套 JSON 在同系列的第 003 卷。 |
| 未配对 | `Blue hour.mp4` 没有匹配到独立的 JSON，单凭这一点不能判定文件丢失。 |
| 疑似重复 | 两份 `Dunes.heic` 的大小与 CRC 相同，仍需独立核实是否完全一致。 |

在示例里点「保存与导出 → 示例压缩包」，只解压外层 ZIP。先选择 `1-001` 和 `1-003`，分卷计划会提示核对第 002 卷。保存清单，重新打开清单并添加剩余两卷，缺口会消失，同时出现跨系列冲突。再次导入同一清单，计数不变。

其他需求来自[临时磁盘空间不足](https://github.com/simulot/immich-go/issues/1453)和[照片与 JSON 的重复编号位置不一致](https://github.com/immich-app/immich/issues/30319)。[Ente 迁移说明](https://www.ente.photos/help/photos/faq/migration)也记录了照片与 JSON 分散到不同 ZIP 的情况。本项目独立开发，与 Google、Immich 和 Ente 没有隶属关系。

## 隐私和导出

应用打包为单个 HTML。文件由当前页面打开，后台线程按需请求不超过 1 MiB 的数据块，在后台解析索引、比对路径。没有运行时第三方依赖、远程字体、分析脚本或上传接口。内容安全策略禁用网络连接。打开在线页面会访问托管网站，选取和检查文件可以完全离线进行。刷新页面会清空内存中的会话。

| 下载内容 | 包含的信息 | 使用建议 |
| --- | --- | --- |
| JSONL 清单 | 分卷名称、目录统计、路径、标示大小和 CRC | 私人文件，留作下次继续检查 |
| CSV 明细 | 文件名、对应 ZIP、配套 JSON、路径冲突与导入风险分组 | 私人文件，适合用表格逐项核对 |
| TXT 分卷计划 | 建议目录、缺失卷号、关联分卷、空间估算和需要核对的导入位置 | 私人文件，建议留作导入后核对 |
| 纯计数 JSON | 只有汇总计数，不含名称、日期、大小或 CRC | 检查内容后可用于反馈问题 |

工具会记录所选 ZIP 所有目录中支持的媒体和配套 JSON 文件名，因此建议只选 Google 相册导出。关闭页面不会删除之前下载的报告。

## 适用范围

- 若有索引记录未纳入检查，统计栏下方会显示合计条数。目录、相册说明和不支持的格式都可能计入其中，不能据此判断漏导了多少份媒体。[查看统计口径](docs/format.md#index-coverage)
- 支持 `.3gp` 和 `.3gpp` 视频及其配套 JSON。[Immich 的格式表](https://docs.immich.app/features/supported-formats/)列出了这两种扩展名。[Signal 视频被跳过的反馈](https://github.com/simulot/immich-go/issues/1388)也提醒我们，迁移前仍需核对导入工具本身的支持范围。
- 支持文件名采用 UTF-8 的独立 ZIP 和 ZIP64 文件。不支持加密 ZIP、一个 ZIP 拆成多个磁盘文件的格式、`.tgz` 和已解压目录。
- 支持 `takeout-YYYYMMDDThhmmssZ-1-001.zip` 和 `takeout-YYYYMMDDThhmmssZ-001.zip`。无法识别文件名时单独检查，避免串配。卷号检查只覆盖已知最大卷号之前的缺口。
- 读取 ZIP 末尾记录和中央目录，不解压媒体，不解析 JSON 内容，不修改 EXIF，不删除文件，也不连接相册服务。CRC 来自 ZIP 索引，不能凭大小和 CRC 相同断定可以删除副本。
- 仅在同一系列、同一文件夹内按名称精确配对。例如 `cat.jpg.s(2).json` 对应 `cat(2).jpg`。媒体主文件名被截断、照片经过编辑或属于实况照片时，可能找不到独立 JSON。多个候选项会保留为待核对。同一媒体路径及其配套 JSON 的风险会合并展示。更多细节见[检查规则](docs/format.md)。
- 一次最多 512 个 ZIP、50 万条目录记录、128 MiB 索引和约 6,710 万个 UTF-16 路径单元。单份清单最多 192 MiB，设备可用内存可能进一步限制处理规模。

## 本地开发与验证

使用 Node.js 24 或更高版本和 npm。ZIP64 集成测试还需要 Python 3.9 以上的标准库。浏览器测试需要 Chrome，自定义路径可以设置 `CHROME_PATH`。

```sh
npm ci
npm run check
npm start
```

构建产物为 `dist/index.html`，可以直接双击打开，或访问[本地预览](http://127.0.0.1:4173/takeout-ledger/)。

```sh
npm run test:browser
npm run benchmark
npm run test:browser -- --stress
node scripts/offline.mjs
```

验证包括由 Python 标准库独立生成、含 65,536 个成员的真实 ZIP64、超过 8 GiB 的**虚拟偏移**、跨系列冲突回归、取消检查、损坏输入、清单重复导入、导出、手机布局和断网运行。[可复现的大样本](docs/format.md#benchmark)按 [immich-go #1319](https://github.com/simulot/immich-go/issues/1319) 的媒体条目数量生成 14 个合成 ZIP，包含 186,569 条媒体记录和同等数量的配套 JSON。

## 反馈与许可

[提交可复现的问题](https://github.com/cutekillerxk/takeout-ledger/issues/new/choose)时，请使用虚构路径，必要时附上纯计数报告。请勿公开真实 ZIP、私人清单、CSV、分卷计划或带有个人信息的截图。

Codex 参与了需求调研、界面设计、程序实现、合成样例、自动化测试和文档编写。验证使用合成压缩包，尚未覆盖用户的私人相册库。

[MIT](LICENSE) © 2026 cutekillerxk
