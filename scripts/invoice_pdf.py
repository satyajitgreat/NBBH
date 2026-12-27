"""Prepare one private review file per page without adding transactions."""
import argparse
import hashlib
import json
import logging
from pathlib import Path
import subprocess
import tempfile

from invoice_ocr import analyze, layout, scan


def native(page, digest):
    if not 0.704 < page.width/page.height < 0.71:
        return None
    scale = 2400/page.height
    words = [dict(text=w["text"], x=round(w["x0"]*scale), y=round(w["top"]*scale),
                  w=round((w["x1"]-w["x0"])*scale), h=round((w["bottom"]-w["top"])*scale))
             for w in page.dedupe_chars().extract_words()]
    record = dict(words=words, width=round(page.width*scale), height=2400, status="REVIEW",
                  sha256=digest, method="PDF_TEXT", lines=page.extract_text().splitlines())
    if not layout(record):
        return None
    result = analyze(record, {"words":[]})
    if any(x.startswith(("UNREADABLE", "ROW_FIELDS", "TOTAL_")) for x in result["issues"]):
        return None
    return result


def prepare(path, output, force=False):
    import pdfplumber
    path = path.resolve(strict=True)
    if path.stat().st_size > 30*1024*1024:
        raise ValueError("Split PDFs larger than 30 MiB")
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    with pdfplumber.open(path) as pdf, tempfile.TemporaryDirectory() as tmp:
        if not 1 <= len(pdf.pages) <= 50:
            raise ValueError("Expected 1 to 50 pages")
        output.mkdir(mode=0o700, exist_ok=False)
        for i, page in enumerate(pdf.pages, 1):
            page_id = hashlib.sha256(f"{digest}/{i}".encode()).hexdigest()
            result = None if force else native(page, page_id)
            if result is None:
                prefix = str(Path(tmp)/str(i))
                subprocess.run(["pdftoppm", "-f", str(i), "-l", str(i), "-scale-to", "2400",
                                "-png", "-singlefile", str(path), prefix], check=True, timeout=45)
                result = scan(Path(prefix + ".png"))
            result.update(page=i, sourceDigest=digest, postingAllowed=False)
            file = output/f"page-{i:03}.json"
            with file.open("x", encoding="utf8") as out:
                json.dump(result, out, ensure_ascii=False, indent=2)
            yield dict(page=i, method=result.get("method", "MANUAL"), fields=len(result.get("rows", [])),
                       warnings=len(result["issues"]))


if __name__ == "__main__":
    logging.disable(logging.WARNING)
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--force-ocr", action="store_true")
    args = parser.parse_args()
    for page_result in prepare(args.source, args.output, args.force_ocr):
        print(json.dumps(page_result))
