# Takeout Ledger

**Check Google Photos Takeout ZIPs for conflicting files before you extract them.**

[Open the app](https://cutekillerxk.github.io/takeout-ledger/) · [Try four sample ZIPs](https://cutekillerxk.github.io/takeout-ledger/#demo) · [中文说明](README.zh-CN.md) · [How the checks work](docs/format.md)

Two photos can share a path like `Photos from 2025/IMG_0001(1).jpg` in different Takeout series. Combining those folders can overwrite a photo or pair it with another photo’s date and location. Takeout Ledger shows both versions, which ZIPs contain them and where their matching JSON files live.

[![The example flags one path with two different sizes and shows the ZIP and JSON belonging to each version.](docs/report-en.png)](https://cutekillerxk.github.io/takeout-ledger/#demo)

## Check a backup

1. Choose a **Google Photos–only ZIP export** in [Google Takeout](https://takeout.google.com/). Keep the original ZIP filenames.
2. [Open Takeout Ledger](https://cutekillerxk.github.io/takeout-ledger/) and drop in the ZIPs. To use it disconnected, select **Save offline app** first, then open the downloaded HTML file.
3. Expand a conflict to inspect its archive, full path, declared size, CRC32 and matching JSON. A sidecar is the small file containing metadata that travels with a photo. Two sidecars can overwrite each other even if their photo has yet to arrive. The check also flags case and Unicode variants such as `present.jpg.json` and `PRESENT.JPG.json`.
4. Open **View ZIP plan** to check part numbers and see which ZIPs share photo–JSON pairs. Keep different series in separate working folders. Investigate any within-series conflicts before extracting.
5. For a large export, use **Save & export → Save private ledger**. Reopen that `.jsonl` file and add later ZIPs. Re-selecting an unchanged index skips that part. A conflicting index for the same part stops the new selection and preserves earlier results.

**Keep your originals.** This check cannot prove that a cloud library was exported in full, every media file is intact, or an import succeeded. Compare the final ZIP number of each series with the Takeout download list and verify another backup independently.

**Resuming an older check?** Version 1 ledgers still open. Earlier builds may have omitted `.3gpp` videos, their JSON files or [shortened JSON suffixes](https://github.com/immich-app/immich/discussions/12292) such as `.jpg.s.json` and `.jpg..json`. Start a fresh scan with the original ZIPs and save a new ledger to include them. Adding the same ZIP to the old ledger can stop the selection because the recognized index has changed.

For unrecognized ZIP names, use the full `isolated-…/` folder in the plan. Its name stays stable when you add other parts. Display numbers like `S01` can change. Before reusing any older `isolated-S01/` folder, check which original ZIP it belongs to.

## Check for files an importer might skip

[Try two 666-byte entries in separate folders](https://cutekillerxk.github.io/takeout-ledger/#import-risk). The synthetic ZIPs have zero conflicting paths, two exact JSON matches and one import risk group. Open **Save & export → Example archives** to inspect the same two ZIPs offline. Their contents are placeholders.

An album and a year folder can each contain an `IMG_0211(1).JPG` with the same byte count. Different CRC32 values suggest different contents. In [immich-go #1473](https://github.com/simulot/immich-go/issues/1473) and [the follow-up test of PR #1474](https://github.com/simulot/immich-go/pull/1474), an importer using the name and size to detect copies skipped distinct JPEGs across folders.

[Compare a same-name photo, a renamed file and an exact copy](https://cutekillerxk.github.io/replay-notes/?lang=en#photos). In a [local archive test with immich-go v0.32.0](docs/immich-go/README.md), each JPEG survived alone. Together, the command exited 0 but saved only one. Changing the second name and its metadata let both through.

When this pattern appears, **Import risks** lists the ZIPs and paths. A group can appear even with zero path conflicts. Save the private plan or filter the CSV by `import_group`, such as `IM-001`. Keep every original. After import, compare the actual files or their checksums with the originals stored at the destination. A warning alone cannot establish that your importer skipped a file. [See the matching rules and limits](docs/format.md#cross-folder-import-risks).

## Try a real failure pattern

In [immich-go issue #1473](https://github.com/simulot/immich-go/issues/1473), a user reported 136 missing files with same-path counterparts of different sizes in another series. The [demo](https://cutekillerxk.github.io/takeout-ledger/#demo) reproduces the naming pattern with **synthetic data**. It creates ordinary ZIP containers using placeholder bytes in place of photos.

| Check | Expected demo result |
| --- | --- |
| Conflicts | One path, with 100 B in series 1 and 200 B in series 2. Each keeps its own indexed JSON. |
| Split pairs | `IMG_0002.jpg` is in part 002. Its JSON is in part 003 of that series. |
| Unpaired | `Blue hour.mp4` has no recognized sidecar. This alone does not imply data loss. |
| Repeats | Two appearances of `Dunes.heic` have matching sizes and CRCs. Equality still needs verification. |

Choose **Save & export → Example archives** and unpack the outer ZIP once. Check parts `1-001` and `1-003` first. The plan flags `002`. Save the ledger, reload it and add the other two ZIPs to resolve the gap and see the collision. Reopening the same ledger keeps the counts unchanged.

The workflow also addresses [limited scratch space](https://github.com/simulot/immich-go/issues/1453) and [duplicate numbering on sidecar filenames](https://github.com/immich-app/immich/issues/30319). [Ente’s migration guide](https://www.ente.photos/help/photos/faq/migration) describes how photos and their JSON can land in different ZIPs. This project is independent of Google, Immich and Ente.

## What stays private

The single HTML file retains your selected file handles in the page. A Web Worker requests up to 1 MiB at a time, parses the index and compares the paths. The app has no runtime packages, remote fonts, analytics or upload endpoint. Its content security policy sets `connect-src 'none'`. Opening the hosted page contacts its host. Choosing files and running checks require no network. Reloading the page clears the in-memory session.

| Download | Contents | Handling |
| --- | --- | --- |
| JSONL ledger | Part names, directory statistics, paths, declared sizes and CRCs | Private. Reopen to resume. |
| CSV list | File names, ZIPs, sidecars, path status and import groups | Private. Review in a spreadsheet. |
| TXT plan | Suggested folders, gaps, linked ZIPs, estimated space and import review locations | Private. Keep for checks after import. |
| Counts-only JSON | Aggregate counts. Omits paths, dates, sizes and CRCs. | Inspect before sharing in an issue. |

Choose a Photos-only export because supported media and sidecar names are indexed anywhere in the selected ZIPs. Downloaded reports remain on your device after the tab closes.

## Limits

- When some ZIP records fall outside the checks, a note under the totals shows how many. Folders, album descriptions and unsupported formats can all contribute. The count cannot tell you how many media files an importer missed. [How coverage is counted](docs/format.md#index-coverage)
- Both `.3gp` and `.3gpp` videos and their matching sidecars are recognized. [Immich lists both extensions](https://docs.immich.app/features/supported-formats/). A [reported Signal video omission](https://github.com/simulot/immich-go/issues/1388) illustrates why an import tool’s own support matters too.
- Supports independent ZIP and ZIP64 files with UTF-8 filenames. Encrypted archives, multi-disk ZIPs, `.tgz` files and extracted folders are outside this release.
- Recognizes `takeout-YYYYMMDDThhmmssZ-1-001.zip` and `takeout-YYYYMMDDThhmmssZ-001.zip`. Unknown names are isolated. No ZIP listing can reveal an omitted final part without an external part count.
- Reads the archive trailer and central directory. It never inflates media, parses JSON payloads, edits EXIF, deletes files or connects to a photo service. CRCs come from the directory. Matching size and CRC are only evidence of a possible repeat.
- Matching uses exact folders and names inside one series. A numbered sidecar such as `cat.jpg.s(2).json` targets `cat(2).jpg`. Truncated stems, edited copies and Live Photos may have no recognized individual JSON. Ambiguous pairs stay unresolved. Related media and JSON warnings appear together. See [format and checks](docs/format.md).
- Per session, up to 512 ZIPs, 500,000 directory records, 128 MiB of central directories and 64 Mi UTF-16 units of retained paths. Each ledger is limited to 192 MiB. Available browser memory may impose a lower limit.

## Build and verify

Use Node.js 24 or newer with npm. The ZIP64 integration test also needs Python 3.9+ with its standard library. Chrome is needed only for the browser checks. Set `CHROME_PATH` if Chrome is installed in a custom location.

```sh
npm ci
npm run check
npm start
```

The build produces `dist/index.html`. Open it directly or visit [the local preview](http://127.0.0.1:4173/takeout-ledger/).

```sh
npm run test:browser
npm run benchmark
npm run test:browser -- --stress
node scripts/offline.mjs
```

Tests cover an independently generated 65,536-member ZIP64 file, a **virtual** offset above 8 GiB, cross-series regressions, cancellation, malformed input, import idempotence, private exports, mobile layouts and offline network checks. The [reproducible benchmark](docs/format.md#benchmark) builds 14 synthetic ZIPs with 186,569 media entries and as many JSON sidecars, mirroring the entry count in [immich-go #1319](https://github.com/simulot/immich-go/issues/1319).

## Feedback and license

[Report a reproducible problem](https://github.com/cutekillerxk/takeout-ledger/issues/new/choose) with invented paths and the optional counts-only report. Please keep real ZIPs, ledgers, CSVs, plans and identifying screenshots private.

Codex assisted with problem research, interface design, implementation, synthetic fixtures, automated tests and documentation. The published examples use generated archives. Validation against private user libraries remains outside that test coverage.

[MIT](LICENSE) © 2026 cutekillerxk
