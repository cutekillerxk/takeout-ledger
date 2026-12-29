"""Recreate small ZIP fixtures with Python's independent zipfile implementation."""
from base64 import b64encode
from io import BytesIO
from pathlib import Path
import json
import zipfile


def payload(limit, comment=b''):
    original = zipfile.ZIP64_LIMIT
    try:
        # Lower only the rollover threshold so that all ZIP64 fields fit in a tiny fixture.
        zipfile.ZIP64_LIMIT = limit
        buf = BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            archive.comment = comment
            for path, body in [
                ("Takeout/Google 相册/猫.jpeg", b"cat-" * 100),
                ("Takeout/Google 相册/猫.jpeg.json", b'{"title":"cat.jpeg"}'),
                ("archive_browser.html", b"ignore"),
            ]:
                file = zipfile.ZipInfo(path, date_time=(2025, 6, 15, 12, 0, 0))
                archive.writestr(file, body, compress_type=zipfile.ZIP_DEFLATED)
        with zipfile.ZipFile(buf) as reader:
            assert reader.testzip() is None
        return b64encode(buf.getvalue()).decode()
    finally:
        zipfile.ZIP64_LIMIT = original


samples = {
    "zip64": payload(64),
    "classic": payload(zipfile.ZIP64_LIMIT, b"archive comment"),
}
Path(__file__).with_name("samples.json").write_text(
    json.dumps(samples, indent=2) + "\n", encoding="utf-8"
)
