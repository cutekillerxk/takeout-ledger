"""Create synthetic Takeout parts or identify results of a local archive run.

Standard library only. This program does not start an importer or reach the network.
"""
import argparse
import json
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile, ZipInfo

HERE = Path(__file__).resolve().parent
COLORS = {
    "red": "045fb570cc777184606d316bc34ad3537320c385ac4004b1583edd0437cfaf93",
    "blue": "374761fcaa44485c5471b7f4d2c5468a2d65614cd5e1afcdb19d9de3de879fdd",
}


def part(folder, number, color, stem):
    data = (HERE / (color + ".jpg")).read_bytes()
    if len(data) != 666 or sha256(data).hexdigest() != COLORS[color]:
        raise ValueError("Unexpected JPEG content for " + color)
    directory, timestamp = {
        1: ("Photos from 2021", "1612310400"),
        2: ("Family", "1614902400"),
    }[number]
    prefix = "Takeout/Google Photos/" + directory + "/" + stem
    metadata = {
        "title": stem + "(1).JPG",
        "photoTakenTime": {"timestamp": timestamp},
    }
    with ZipFile(folder / f"takeout-20261225T010101Z-1-{number:03d}.zip", "x") as arc:
        arc.writestr(ZipInfo(prefix + "(1).JPG"), data)
        arc.writestr(ZipInfo(prefix + ".JPG.supplemental-metadata(1).json"),
                     json.dumps(metadata))


def make(root):
    root.mkdir()
    for name, color, stem in [
        ("pair", "blue", "IMG_0211"),
        ("renamed", "blue", "IMG_0212"),
        ("copy", "red", "IMG_0211"),
    ]:
        folder = root / name
        folder.mkdir()
        part(folder, 1, "red", "IMG_0211")
        part(folder, 2, color, stem)


def report(root):
    lookup = {value: key for key, value in COLORS.items()}
    for name in ("red", "blue", "pair", "reverse", "renamed", "copy"):
        folder = root / name
        if not folder.is_dir():
            raise FileNotFoundError(folder)
        labels = []
        for path in sorted(folder.rglob("*")):
            if path.is_file() and path.suffix.lower() in {".jpg", ".jpeg"}:
                digest = sha256(path.read_bytes()).hexdigest()
                labels.append(lookup.get(digest, "unknown:" + digest))
        print(f"{name:8} {len(labels)} JPEG(s)  {', '.join(labels)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("make", "report"))
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    {"make": make, "report": report}[args.action](args.directory)
