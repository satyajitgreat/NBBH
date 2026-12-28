"""Install pinned multilingual E5 data locally. No remote code or student inputs."""
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen


REVISION = "761b726dd34fb83930e26aab4e9ac3899aa1fa78"
BASE = f"https://huggingface.co/Xenova/multilingual-e5-small/resolve/{REVISION}"
FOLDER = Path(__file__).resolve().parents[1] / ".local" / "e5-small"
FILES = {
    "tokenizer.json": "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39",
    "onnx/model_quantized.onnx": "f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193",
}


def check(path, expected):
    digest = sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1048576), b""):
            digest.update(chunk)
    return digest.hexdigest() == expected


def install():
    FOLDER.mkdir(parents=True, exist_ok=True)
    for name, checksum in FILES.items():
        path = FOLDER / Path(name).name
        if path.exists() and check(path, checksum):
            continue
        print("Downloading", name, flush=True)
        with NamedTemporaryFile(dir=FOLDER, delete=False) as f:
            tmp = Path(f.name)
        try:
            with urlopen(f"{BASE}/{name}", timeout=100) as src, tmp.open("wb") as out:
                for block in iter(lambda: src.read(1048576), b""):
                    out.write(block)
            if not check(tmp, checksum):
                raise ValueError("Model file checksum mismatch")
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)
    print("Multilingual E5 files verified.")


if __name__ == "__main__":
    install()
