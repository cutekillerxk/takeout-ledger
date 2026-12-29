# How Takeout Ledger checks an export

[English guide](../README.md) · [中文说明](../README.zh-CN.md) · [Try the example](https://cutekillerxk.github.io/takeout-ledger/#demo)

## Data flow

1. The page holds the selected `File` objects until a scan ends. A dedicated worker requests one range at a time over a [private MessageChannel](../src/ranges.ts). The page transfers the selected bytes and releases its copy. The reader looks at the final 22 bytes first. If it needs a ZIP comment search, it inspects a tail window of up to 65,557 bytes. That window can overlap compressed bytes in a small archive. It never decompresses a member.
2. The reader resolves EOCD and ZIP64 records using [PKWARE APPNOTE sections 4.3.12–16 and 4.5.3](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT). It reads the central directory in 1 MiB windows, rereading a record at the boundary as necessary. ZIP64 values outside JavaScript’s safe integer range fail explicitly.
3. All central-directory entries contribute to record and expanded-byte totals. The retained rows contain only paths, declared uncompressed sizes and CRC32 values for supported media and potential sidecars. Unrelated ZIP member names stay out of the saved ledger.
4. A selection is staged as a unit. Cancellation, an invalid trailer, a corrupt record or a conflicting part prevents the whole new selection from committing. A worker crash or browser reload loses the in-memory session.
5. Search runs in the worker. The page receives a summary and up to 20 rows per request. Each visible collision shows up to eight occurrences. The private CSV contains the full list.

### Offline compatibility

In a local `file:` page, the Windows Playwright build of WebKit failed to read a `File` cloned to a worker created from a Blob. Moving each read to the page also lets the offline example and selected ZIPs exercise exactly the same transfer path. The [range tests](../tests/ranges.test.ts) include a 3 MiB photo in an uncommented ZIP. Only 76 bytes cross the channel for that ZIP, including the 22-byte end record and one 54-byte directory entry.

The Windows WebKit build also intermittently returned `NotFoundError` for selected disk files with a whole-second modification timestamp. Only for that error and timestamp, the page retries the same range on the same `File`, pausing about 5 ms between attempts. It allows up to 16 attempts in total and starts no further attempt after 500 ms. A read already in progress may take longer. Other errors follow the usual failure path immediately.

After `npm run build`, use `node scripts/offline.mjs` to import ZIPs, save a ledger, reload, restore the ledger and run the demo with networking disabled. The script uses Chrome by default. Set `TEST_BROWSER` to `firefox` or `webkit` if the corresponding Playwright browser is installed. On Windows, all three engines passed this check. WebKit under Playwright does not cover every Safari configuration.

## Series, parts and sidecars

Given `takeout-20261115T005845Z-2-003.zip`, the series key is `20261115T005845Z-2` and the part number is 3. With no series number, the timestamp is the key. A download suffix such as ` (1).zip` keeps the original part identity for recognized Takeout names. A series starts at 001 for gap detection. The tool cannot infer an unselected final part.

Unrecognized ZIPs are isolated by exact filename. `Family.zip` and `Family (1).zip` have separate folders. Two ZIPs with the same name and different indexes cannot be added together. The suggested folder is `isolated-` followed by 16 lowercase hex digits. The [folder label](../src/core/plan.ts) uses 64-bit FNV-1a over UTF-8 JSON lines containing the exact filename, ZIP statistics and sorted retained rows. A rename or a changed index can change the label. Inserting or removing other ZIPs leaves it intact. The label cannot establish file equality. If two suggested names collide in the same check, the selection stops. Verify any older `isolated-S01/` folders against their original ZIPs before reuse. `S01` and similar display labels can change with sorting.

A part is considered already indexed if its identity, ZIP size, entry count, central-directory size, total expanded size and sorted retained triples agree. It compares indexes only. Retaining an existing part does not prove that its payload bytes are unchanged.

Within a series, match the exact path including the parent folder. The following examples all use the same folder on both sides.

| Media | Recognized sidecar |
| --- | --- |
| `cat.jpg` | `cat.jpg.json` |
| `cat.jpg` | `cat.jpg.supplemental-metadata.json` |
| `cat.jpg` | `cat.jpg.supp.json` |
| `cat.jpg` | `cat.jpg.s.json` or `cat.jpg..json` |
| `cat(2).jpg` | `cat.jpg.supplemental-metadata(2).json` |
| `cat(2).jpg` | `cat.jpg.s(2).json` |
| `cat(1)(2).jpg` | `cat(1).jpg.supplemental-metadata(2).json` |

The recognizer removes at most one `supplemental-metadata` suffix or prefix, even when only the separator dot remains. [Immich discussion #12292](https://github.com/immich-app/immich/discussions/12292) reports `.s.json`, `..json` and numbered truncations such as `.suppl(2).json`. The `.s(2).json` test combines those rules. The remaining media stem and extension must match exactly. If a bucket contains exactly one media entry and one sidecar, the pair is reported. With more candidates, every unresolved occurrence stays visible. A photo in an album and its copy in a year folder count separately.

Recognized photo extensions include `jpg`, `jpeg`, `heic`, `heif`, `avif`, `png`, `gif`, `tif`, `tiff`, `webp` and common raw formats. Video extensions include `mov`, `mp4`, `m4v`, `avi`, `mkv`, `webm`, `3gp`, `3gpp` and `3g2`. [The complete allow-list lives in model.ts](../src/core/model.ts).

## Index coverage

For each selected ZIP, subtract the number of retained media and sidecar records from its central-directory record count. Sum the differences once per part. The report shows a single note when this total is positive. The private plan includes the same count, and the counts-only JSON exposes `recordsOutsideChecks`. Directories, album descriptions and unsupported file types can all contribute. Unpaired media and recognized JSON still count as checked. The calculation stores no additional names and cannot measure how many files an importer skipped.

[Immich lists both `.3gp` and `.3gpp`](https://docs.immich.app/features/supported-formats/), while an [immich-go user reported a skipped Signal video](https://github.com/simulot/immich-go/issues/1388). Takeout Ledger recognizes those extensions case-insensitively and keeps exact paths for pairing. For instance, `signal.3GPP.json` can pair with `signal.3GPP` across two parts of a series. The [coverage regression](../tests/coverage.test.ts) can be run with `node --test tests/coverage.test.ts`. File contents and codec compatibility remain unverified.

## Interpreting conflicts

After pairing, the collision pass compares full media paths and full recognized JSON paths after Unicode NFC normalization and lowercasing. This normalization is used only for warnings and search. It cannot model every filesystem’s behavior. Two records for `x.jpg.json` can collide even without `x.jpg`. The names `x.jpg.json` and `x.jpg.s.json` have distinct paths. If both are candidates for one photo in a series, the match remains ambiguous.

The report groups related findings under an affected media path and preserves warnings within a series even when the same path also collides across series. A collision affecting only JSON appears under the actual JSON path. For example, `present.jpg` can keep an exact match to `present.jpg.json` while an unmatched `PRESENT.JPG.json` triggers a separate spelling warning. Expand each version to check the original names and ZIPs.

| Result | Meaning |
| --- | --- |
| Size or CRC differs | At least one same-path occurrence has a different declared size or CRC. Keep both versions. |
| Case or Unicode overlap | Different literal spellings can map to the same path on some filesystems. |
| Ambiguous sidecars | Multiple candidates in a series prevent a unique match. |
| Sidecar records differ | Sidecars have different sizes or CRCs, or a comparable media occurrence lacks a match. |
| Same size and CRC | A repeat is possible. The ZIP index cannot establish byte-for-byte equality. |

The ZIP plan uses connected components of observed cross-part media–sidecar pairs. If A shares a pair with B and B shares one with C, the plan lists A, B and C together. Album associations and other dependencies can still span components. A plan describes working folders and estimates space. It never authorizes removal of an original or guarantees a successful import.

## Cross-folder import risks

[immich-go #1473](https://github.com/simulot/immich-go/issues/1473) describes 30,690 repeated name-and-size groups in one export. Two groups had differing CRC32 values. An independent tester [reported on PR #1474](https://github.com/simulot/immich-go/pull/1474) that build `60713ae` still skipped different JPEGs in these groups. One case spanned two folders within a single series. This observation applies to that test and cannot predict the behavior of every importer or release.

Takeout Ledger groups supported media by **literal filename including extension** and **exact uncompressed byte count**. An entry gets a warning only if another member has both a different folder and a different declared CRC32. The folder comparison uses the same NFC and lowercase rule as the path check. Case-only folder variants therefore stay in the path check. Sidecars, other file sizes and ordinary album copies with matching CRCs do not trigger an import group on their own.

For example, suppose three entries called `x.jpg` have the same size.

| Folder | CRC32 | Path conflict | Import group |
| --- | --- | --- | --- |
| Year, series 1 | `11111111` | Yes | — |
| Year, series 2 | `22222222` | Yes | `IM-001` |
| Album, series 3 | `11111111` | No | `IM-001` |

The first entry differs from the second only within the same path. Its copy in Album has the same CRC. The second and third entries differ across folders. The report counts one path conflict and one import risk group, even though an entry belongs to both. The group also counts once in each participating series, so adding per-series counts can overstate the total.

The check counts CRCs for each filename and size, then subtracts counts in the current folder to identify other CRCs elsewhere. This takes an expected linear number of map operations without enumerating pairs. The preview puts two contrasting entries first. A filtered preview also includes a matching path. The [regressions](../tests/import-risks.test.ts) include 20,001 entries with a shared filename and size.

Use the CSV `import_group` and `import_action` columns to find affected rows. The action `verify_originals_by_content_after_import` means comparing each original with the destination file by content after import. The existing `risk` column records the path verdict independently. The private plan lists each affected path and CRC with a ZIP reference such as `Z001`, mapped to the full archive name above it. Both `IM-` and `Z` numbers are local to the current report and can change with the selection. The counts-only JSON includes `importRiskGroups` and excludes file details and review IDs.

These comparisons use ZIP index values. Matching CRCs cannot establish identical contents. This check cannot detect every possible deduplication rule, and it never reads the destination library.

## Private JSONL v1

The ledger consists of UTF-8 JSON arrays, one per line. A tiny example for a stored `x.jpg` containing the three bytes `abc` follows.

```jsonl
["takeout-ledger",1,1]
["part","takeout-20261115T005845Z-1-001.zip",111,1,51,3,1]
["x.jpg",3,891568578]
["end",1]
```

| Row | Fields in order |
| --- | --- |
| Header | `"takeout-ledger"`, version, number of ZIP parts |
| Part | `"part"`, filename, ZIP bytes, all directory entries, directory bytes, total expanded bytes, retained row count |
| Entry | Original path, uncompressed bytes, unsigned CRC32 as a decimal integer |
| End | `"end"`, count of all retained entries across parts |

Version, field shapes, numeric bounds, counts, paths, duplicate part identities and the closing marker are checked during import. A valid ledger can still contain inaccurate or edited index values. Only reopen ledgers you trust. Keep them private.

The v1 format has no writer version. A part with fewer retained rows than directory records may have ordinary exclusions or may come from a build that skipped `.3gpp` videos, their sidecars or short JSON suffixes. The report keeps the rescan advice visible while such a restored part remains selected. Missing names cannot be reconstructed from counts. To include newly recognized entries, start an empty session with the original ZIPs and save a fresh ledger. A changed index for an existing part stops the selection, even for a download alias ending in ` (1).zip`. Open new ledgers in a current build because earlier builds may reject newly recognized filenames.

## Benchmark

Run on Node.js 24+ with npm and Python 3.9+ after `npm ci`. The browser run uses an installed Chrome and writes temporary synthetic ZIPs inside `.tmp/`.

```sh
npm run benchmark
npm run test:browser -- --stress
```

The default generator creates 14 independent ZIPs, 186,569 media entries, 186,569 JSON records and a circular set of cross-part matches. This reproduces an entry count from [immich-go #1319](https://github.com/simulot/immich-go/issues/1319). The synthetic files total about 75.8 MiB, including about 40 MiB of central directories. Real libraries have larger payloads and different paths, storage and memory pressure.

With the cross-folder check enabled, Chrome 159 on one Windows machine showed the report in roughly 1.4–1.9 seconds across two local runs and reopened the saved index in about 0.8–1.4 seconds. These are smoke-test observations only. The script prints your own timings and asserts counts without using performance thresholds. Node’s reported maximum RSS includes fixture creation, indexing, analysis, saving and re-import.

The separate [ZIP64 count test](../tests/zip64.test.ts) uses Python’s standard ZIP writer with 65,536 entries. The [high-offset test](../tests/offset64.test.ts) supplies a virtual file with an index beyond 8 GiB. It does not create an 8 GiB backup.
