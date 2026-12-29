"""Compare local rendered pages with the embedded PDF text layer. Print aggregates only."""
import hashlib
import json
import logging
from pathlib import Path
import runpy
import subprocess
import sys
from collections import Counter
import re
from invoice_pdf import snapshot_pdf

logging.disable(logging.WARNING)
tools = runpy.run_path(str(Path(__file__).with_name("validate-samples.py")))
from invoice_ocr import scan as read_invoice
path = Path(sys.argv[1]).resolve(strict=True)
digits = lambda s: Counter(re.findall(r"\d+(?:[.,]\d+)*", s))
scale = int(sys.argv[2]) if len(sys.argv) == 3 else 2400
if not 800 <= scale <= 4000:
    raise ValueError("Invalid render size")
matched = expected = detected = 0
samples = []
page_checks = []
with snapshot_pdf(path) as (pdf, path, digest):
    tmp = path.parent
    for i, page in enumerate(pdf.pages, 1):
        truth = page.extract_text()
        if not truth.strip():
            raise ValueError("No embedded reference text")
        prefix = str(Path(tmp) / str(i))
        subprocess.run(["pdftoppm", "-f", str(i), "-l", str(i), "-scale-to", str(scale), "-png",
                        "-singlefile", str(path), prefix], check=True, timeout=45)
        png = prefix + ".png"
        record = read_invoice(Path(png))
        reference = [[int(x.replace(",", "")) for x in values] for values in
                     re.findall(r" (\d+) (\d+) (\d+)% ([0-9,]+)", truth)]
        observed = [[r["quantity"],r["rateRupees"],r["discountPercent"],r["amountRupees"]] for r in record.get("rows", [])]
        expected_total = re.search(r"TOTAL (\d+) ₹ ([\d,]+)", truth)
        actual = record.get("total", {})
        fields = sum(a == b for pairs in zip(reference, observed) for a,b in zip(*pairs))
        totals = sum(a == b for a,b in zip((actual.get("quantity"),actual.get("amountRupees")),
                     (int(expected_total[1]),int(expected_total[2].replace(",",""))))) if expected_total else 0
        samples.append(dict(sha256=hashlib.sha256(Path(png).read_bytes()).hexdigest(), truth=truth, scan=record))
        a, b = digits(truth), digits(" ".join(record["lines"]))
        page_checks.append(dict(page=i, referenceRows=len(reference), observedRows=len(observed), matchedRowFields=fields, matchedTotals=totals, issues=record.get('issues'), missingNumbers=sum((a-b).values()),
                                extraNumbers=sum((b-a).values()), checkOrder=digits(truth) == b and
                                re.findall(r"\d+(?:[.,]\d+)*", truth) != re.findall(r"\d+(?:[.,]\d+)*", " ".join(record["lines"]))))
        matched += sum((a & b).values())
        expected += sum(a.values())
        detected += sum(b.values())
report = tools["ocr"](samples)
print(json.dumps(dict(status="REVIEW_ONLY", postingAllowed=False, sourceDigest=digest, checks=page_checks, pages=len(samples), characterErrorRate=report["characterErrorRate"],
                      numericMismatchPages=report["numericMismatches"], matchedNumbers=matched,
                      referenceNumbers=expected, recognizedNumbers=detected)))
if report["numericMismatches"] or any(c["referenceRows"] != 8 or c["observedRows"] != 8 or c["matchedRowFields"] != 32 or c["matchedTotals"] != 2 for c in page_checks):
    sys.exit(2)
