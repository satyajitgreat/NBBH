import io
import os
from pathlib import Path
import runpy
import tarfile
import tempfile
import unittest

unpack = runpy.run_path("scripts/unpack-documents.py")["unpack"]


def archive(entries):
    data = io.BytesIO()
    with tarfile.open(fileobj=data, mode="w") as tar:
        for path, kind in entries:
            item = tarfile.TarInfo(path)
            item.type = kind
            item.size = 3 if kind == tarfile.REGTYPE else 0
            tar.addfile(item, io.BytesIO(b"abc"))
    data.seek(0)
    return data


class Extraction(unittest.TestCase):
    def test_normal(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            unpack(archive([("./terms/agreement", tarfile.REGTYPE)]), root)
            self.assertEqual((root / "terms/agreement").read_bytes(), b"abc")
            with self.assertRaises(ValueError):
                unpack(archive([("another", tarfile.REGTYPE)]), root)

    def test_invalid(self):
        for entries in [[("x", kind)] for kind in (tarfile.LNKTYPE, tarfile.SYMTYPE, tarfile.FIFOTYPE)] + [
            [(r"terms\agreement", tarfile.REGTYPE)],
            [("a/../../escape", tarfile.REGTYPE)], [("/absolute", tarfile.REGTYPE)],
            [("x", tarfile.REGTYPE), ("./x", tarfile.REGTYPE)]]:
            with tempfile.TemporaryDirectory() as d, self.assertRaises(ValueError):
                unpack(archive(entries), Path(d))


if __name__ == "__main__":
    os.umask(0o077)
    unittest.main()
