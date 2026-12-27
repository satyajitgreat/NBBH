"""Unpack a verified, private tar stream without restoring links, ownership or modes."""
import os
from pathlib import Path, PurePosixPath
import shutil
import sys
import tarfile


def unpack(stream, root):
    if (not root.is_dir() or root.is_symlink() or any(root.iterdir())
            or root.stat().st_uid != os.getuid() or root.stat().st_mode & 0o077):
        raise ValueError("Private empty directory required")
    seen = set()
    with tarfile.open(fileobj=stream, mode="r|") as archive:
        for member in archive:
            name = PurePosixPath(member.name)
            if member.isdir() and name == PurePosixPath("."):
                continue
            if (not name.parts or name.is_absolute() or ".." in name.parts
                    or "\\" in member.name or name in seen):
                raise ValueError("Invalid or repeated document path")
            seen.add(name)
            dest = root.joinpath(*name.parts)
            if member.isdir():
                dest.mkdir(mode=0o700, parents=True, exist_ok=True)
            elif member.type in (tarfile.REGTYPE, tarfile.AREGTYPE) and member.size > 0:
                dest.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                with archive.extractfile(member) as src, dest.open("xb") as out:
                    shutil.copyfileobj(src, out)
            else:
                raise ValueError("Expected nonempty regular file or directory")
    # Read through the final authenticated age chunk even after the tar terminator.
    while stream.read(65536):
        pass


if __name__ == "__main__":
    os.umask(0o077)
    try:
        unpack(sys.stdin.buffer, Path(sys.argv[1]))
    except Exception:
        sys.exit("Document extraction failed. Keep the destination isolated.")
