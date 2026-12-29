# Two JPEGs went in. Which ones came out?

We used the local `archive from-google-photos` command from [immich-go v0.32.0](https://github.com/simulot/immich-go/releases/tag/v0.32.0) on a synthetic Google Photos export. Both images survived individually. Together, the command recognized both photos and both JSON files, exited successfully, and saved only one JPEG. Its log marked the other photo as a local duplicate.

The [red](red.jpg) and [blue](blue.jpg) images each have 48 × 48 pixels and occupy 666 bytes. Their SHA-256 digests differ. Both are named `IMG_0211(1).JPG` in the ZIPs, one under `Photos from 2021` and one under `Family`. Their metadata puts them in **different months**. Separate runs wrote to different month directories, so a simple overwrite at the same output path does not explain the result.

| Inputs | Takeout Ledger v1.3.0 import risk groups | JPEGs saved by immich-go v0.32.0 | Content verified by SHA-256 |
|---|---:|---:|---|
| First ZIP alone | — | 1 | red |
| Second ZIP alone | — | 1 | blue |
| Both ZIPs | 1 | 1 | blue in this run |
| Both, reversed arguments | 1 | 1 | blue in this run |
| Blue renamed to `IMG_0212(1).JPG` with matching JSON | 0 | 2 | red and blue |
| Two copies of red with the same name | 0 | 1 | red |

All six commands exited 0. Each paired case had **zero path conflicts** and two matching JSON files. Which file survives may vary. This test used no server, upload command or private library. Other versions and importers can behave differently. See the [original report](https://github.com/simulot/immich-go/issues/1473) and [upstream work](https://github.com/simulot/immich-go/pull/1474).

## Reproduce the warning

From the repository root, use Python 3.9+ and a new directory.

```sh
python3 docs/immich-go/fixture.py make sample
```

1. Open [Takeout Ledger](https://cutekillerxk.github.io/takeout-ledger/) or the [v1.3.0 offline HTML](https://github.com/cutekillerxk/takeout-ledger/releases/tag/v1.3.0).
2. Select both ZIPs in `sample/pair` at once. Open **Import risks** and compare the CRC32 values.
3. Start over for each control in `sample/renamed` and `sample/copy`. Keep the sets separate because the part numbers repeat.

The app reads ZIP indexes. The [one-click demo](https://cutekillerxk.github.io/takeout-ledger/#import-risk) uses placeholders. This script makes decodable JPEG examples for an independent test.

## Reproduce the local archive result

Use Bash on Linux with user and network namespaces enabled and `immich-go` on an absolute PATH. We verified the v0.32.0 Linux x86_64 tarball against the release's `checksums.txt`. Its SHA-256 was `6e2ad86bafdadb9466d6515de7cb882726c0aea1a21d51164dff361d7d480a97`.

Start at the repository root. The commands print the path to a fresh temporary directory. The archive process runs with an isolated home directory and no external network.

```bash
set -eu
tool="$(command -v immich-go)"
fixture="$PWD/docs/immich-go/fixture.py"
trial="$(mktemp -d)"
echo "$trial"
cd "$trial"
mkdir home out
python3 "$fixture" make input

archive() {
  name="$1"
  shift
  mkdir "out/$name"
  unshare -Urn env -i HOME="$trial/home" PATH=/usr/bin:/bin TZ=UTC \
    "$tool" archive from-google-photos --concurrent-tasks 1 \
    --log-file="$trial/$name.log" --write-to-folder="$trial/out/$name" "$@"
}

archive red input/pair/*-001.zip
archive blue input/pair/*-002.zip
archive pair input/pair/*.zip
archive reverse input/pair/*-002.zip input/pair/*-001.zip
archive renamed input/renamed/*.zip
archive copy input/copy/*.zip
python3 "$fixture" report out
grep -E 'associated metadata|discarded local duplicate|file archived' pair.log
```

The single inputs land in `2021/2021-02` and `2021/2021-03`. The paired log includes two `associated metadata` entries and a `discarded local duplicate` warning. The [fixture helper](fixture.py) compares output bytes against the two known photo hashes. A version that preserves both will list both colors for the pair.

## What to do with a real warning

Keep the original ZIPs. Compare the source files with the **originals** at the destination, using a content hash if the destination preserves their bytes. A thumbnail or transcoded image has different bytes. A name and size match alone cannot establish that two photos are identical. The absence of a warning cannot verify a complete transfer.
