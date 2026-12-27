"""Score independently transcribed pages. No values or identifiers in output."""
from collections import Counter
from pathlib import Path
import json
import sys
import re

COLUMNS = ("quantity", "rateRupees", "discountPercent", "amountRupees")
TOTALS = ("quantity", "amountRupees")


def score(cases):
    seen, fields = set(), {}
    manual = corrected = regressed = exact = 0
    for case in cases:
        truth = case["label"]
        notes = case.get("notes")
        source = case["scan"]
        digest = source["sha256"].lower()
        if (not re.fullmatch("[0-9a-f]{64}", digest) or digest != truth["sha256"].lower()
                or digest in seen or source["postingAllowed"] is not False or source["status"] != "REVIEW"):
            raise ValueError("Check duplicate, digest or review status")
        seen.add(digest)
        if len(truth["rows"]) != 8 or len(source.get("rows", [])) not in (0, 8):
            raise ValueError("Expected eight labelled rows")
        edits = {}
        if notes is not None:
            if (notes["status"] != "REVIEW_NOTES" or notes["postingAllowed"] is not False
                    or notes["source"]["sha256"].lower() != digest or len(notes["reason"].strip()) < 8):
                raise ValueError("Check notes")
            for edit in notes["edits"]:
                n, key = edit["line"], edit["field"]
                if (type(n) is not int or not 1 <= n <= 8 or key not in COLUMNS or (n, key) in edits
                        or type(edit["after"]) is not int or not 0 <= edit["after"] <= 99999999
                        or edit["before"] != source["rows"][n-1][key] or edit["after"] == edit["before"]):
                    raise ValueError("Inconsistent edit")
                edits[n, key] = edit["after"]
        perfect = True
        for i in range(9):
            row = source.get("rows", [{}]*8)[i] if i < 8 else source.get("total", {})
            ref = truth["rows"][i] if i < 8 else truth["total"]
            for key in COLUMNS if i < 8 else TOTALS:
                v, expected = row.get(key), ref[key]
                if type(expected) is not int or expected < 0 or (v is not None and type(v) is not int):
                    raise ValueError("Expected integer label or reading")
                tally = fields.setdefault(key if i < 8 else "total."+key, Counter())
                tally["fields"] += 1
                tally["abstained" if v is None else "matched" if v == expected else "wrong"] += 1
                perfect &= v == expected
                if (i+1, key) in edits:
                    manual += 1
                    corrected += int(edits[i+1, key] == expected)
                    regressed += int(v == expected)
        exact += int(perfect)
    if not seen:
        raise ValueError("No scans supplied")
    return dict(status="REVIEW_ONLY", pages=len(seen), exactNumericPages=exact, fields=fields,
                manualEdits=manual, corrected=corrected, introducedErrors=regressed)


if __name__ == "__main__":
    report = score(json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig")))
    print(json.dumps(report, indent=2))
    if report["exactNumericPages"] != report["pages"] or report["introducedErrors"]:
        sys.exit(2)
