"""Write a real 65,536-member ZIP64 archive to stdout with default limits."""
from io import BytesIO
from sys import stdout
from zipfile import ZipFile

buf = BytesIO()
with ZipFile(buf, "w") as archive:
    for i in range(65536):
        archive.writestr(f"{i:05d}.jpg", b"x")
with ZipFile(buf) as reader:
    assert len(reader.infolist()) == 65536
    assert reader.read("65535.jpg") == b"x"
assert b"PK\x06\x06" in buf.getvalue()[-98:]
stdout.buffer.write(buf.getvalue())
