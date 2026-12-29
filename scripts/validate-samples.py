"""Offline OCR evaluation and out-of-sample seasonal demand checks."""
import argparse
import csv
import io
import hashlib
import json
import re
import unicodedata
from pathlib import Path


def normalize(text):
    return " ".join(unicodedata.normalize("NFC", text).split())


def distance(a, b):
    # Unit-cost Levenshtein distance, linear memory.
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        nxt = [i]
        for j, y in enumerate(b, 1):
            nxt.append(min(nxt[-1]+1, row[j]+1, row[j-1]+(x != y)))
        row = nxt
    return row[-1]


def ocr(records):
    seen, results = set(), []
    for record in records:
        scan = record["scan"]
        digest = record["sha256"].lower()
        if (not re.fullmatch("[a-f0-9]{64}", digest) or digest in seen or
                scan["sha256"].lower() != digest or scan["status"] != "REVIEW" or scan.get("postingAllowed") is not False):
            raise ValueError("Duplicate or unmatched scan")
        seen.add(digest)
        if not isinstance(scan["lines"], list) or not isinstance(record["truth"], str):
            raise ValueError("Expected reference text and OCR lines")
        actual, expected = normalize(" ".join(scan["lines"])), normalize(record["truth"])
        if not expected or max(len(expected), len(actual)) > 5000:
            raise ValueError("Check reference or split long scan")
        numbers = lambda s: re.findall(r"\d+(?:[.,]\d+)*", s)
        results.append(dict(sha256=digest, characters=len(expected), edits=distance(expected, actual),
                            numericMismatch=numbers(expected) != numbers(actual)))
    if not results:
        raise ValueError("Missing labelled scans")
    return dict(samples=results, characterErrorRate=sum(r["edits"] for r in results) /
                sum(r["characters"] for r in results), numericMismatches=sum(r["numericMismatch"] for r in results))


def seasonal(rows):
    reader = iter(rows)
    if next(reader, None) != ["location", "sku"] + [f"w{i}" for i in range(1, 105)]:
        raise ValueError("Expected exactly 104 weekly totals in chronological order")
    results, seen = [], set()
    for row in reader:
        key = tuple(row[:2])
        if (len(row) != 106 or not all(key) or key in seen or
                any(v != v.strip() or not v.isprintable() for v in key) or
                not all(re.fullmatch(r"[0-9]{1,8}", v) for v in row[2:])):
            raise ValueError("Check series, duplicates and missing weeks")
        seen.add(key)
        units = list(map(int, row[2:]))
        # One-step rolling predictions. Select on weeks 53-91, report 92-104 independently.
        def mae(start, end, lag):
            return sum(abs(units[t]-units[t-lag]) for t in range(start, end)) / (end-start)
        lag = 52 if mae(52, 91, 52) < mae(52, 91, 1) else 1
        result = dict(location=key[0], sku=key[1], lagWeeks=lag,
                      validationMAE=mae(91, 104, lag), baselineMAE=mae(91, 104, 1))
        if min(sum(n > 0 for n in year) for year in (units[:52], units[52:])) < 8:
            result["reason"] = "Sparse history"
        elif result["validationMAE"] > result["baselineMAE"]:
            result["reason"] = "Worse than last week on holdout"
        else:
            result["nextWeek"] = units[-lag]
        results.append(result)
    if not results:
        raise ValueError("Missing demand data")
    return results


if __name__ == "__main__":
    from review_json import parse_review
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["ocr", "seasonal"])
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    raw = args.source.read_bytes()
    data = raw.decode("utf-8-sig")
    result = ocr(parse_review(data)) if args.mode == "ocr" else seasonal(csv.reader(io.StringIO(data, newline=""), strict=True))
    with args.output.open("x", encoding="utf-8") as f:
        json.dump(dict(status="REVIEW_ONLY", postingAllowed=False, sourceDigest=hashlib.sha256(raw).hexdigest(), result=result), f, indent=2)
