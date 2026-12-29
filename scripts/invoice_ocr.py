"""Offline, review-only OCR for the eight-line NBBH A4 invoice layout."""
import argparse
import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path


def recognize(path):
    script = Path(__file__).with_name("read-scan.ps1").resolve()
    result = subprocess.run(["powershell.exe", "-NoProfile", "-File", str(script), "-ImagePath", str(path)],
                            stdout=subprocess.PIPE, timeout=60, check=True)
    return json.loads(result.stdout.decode("utf-8-sig"))


def digit_sheet(img):
    # A second pass isolates the amount column. Windows OCR sometimes drops
    # short groups near commas. Repeat each strip and require identical halves.
    from PIL import Image, ImageOps
    sheet = Image.new("L", (2570, 2150), 255)
    for n in range(9):
        cell = (496, 310+26*n, 547, 327+26*n) if n < 8 else (495, 521, 547, 537)
        box = img.crop(tuple(round(k*2400/842) for k in cell))
        ink = ImageOps.invert(box).point(lambda x: 255 if x > 110 else 0)
        columns = ink.getprojection()[0] + [0]
        start, offset = None, 40
        for idx, value in enumerate(columns):
            if value and start is None:
                start = idx
            if not value and start is not None:
                bounds = ink.crop((start, 0, idx, ink.height)).getbbox()
                if bounds[3]-bounds[1] > 16 and idx-start > 6:
                    cut = box.crop((start, 0, idx, ink.height))
                    sheet.paste(cut.resize((cut.width*3, cut.height*3)), (offset, n*220+8))
                    offset += cut.width*3+8
                start = None
        strip = sheet.crop((25, n*220+8, offset, n*220+170))
        sheet.paste(strip, (offset-8, n*220+8))
        if n < 8:
            # Keep percentages well to the right of the repeated amounts.
            top = 310 + 26*n
            percent = ImageOps.autocontrast(img.crop((1190, round(top*2400/842), 1350, round((top+17)*2400/842))))
            bounds = ImageOps.invert(percent).point(lambda a: 255 if a > 100 else 0).getbbox()
            if bounds:
                percent = percent.crop(bounds)
                if percent.width <= 100:
                    percent = percent.resize((percent.width*3, percent.height*3))
                    for j in range(3):
                        sheet.paste(percent, (1550 + j*(5 + percent.width), n*220+20))
    # Read the identifier prefix independently of the two trailing letters.
    prefix = img.crop(tuple(round(k*2400/842) for k in (465, 73, 538, 86)))
    prefix = ImageOps.autocontrast(prefix)
    sheet.paste(prefix.resize((prefix.width*4, prefix.height*4)), (50, 1988))
    return sheet


def india(number):
    s = str(number)
    if len(s) <= 3:
        return s
    lead = s[:-3]
    return (lead[:1] + "," if len(lead) % 2 else "") + "".join(
        lead[i:i+2] + "," for i in range(len(lead) % 2, len(lead), 2)) + s[-3:]


def read_amount(text):
    match = re.fullmatch(r"([1-9][0-9]{2,7})/?\1/?", text)
    return int(match[1]) if match else None


def lines(words):
    groups = []
    for w in sorted(words, key=lambda x: x["y"] + x["h"]/2):
        center = w["y"] + w["h"]/2
        if not groups or center-groups[-1][0] > 14:
            groups.append((center, []))
        groups[-1][1].append(w)
    return [" ".join(w["text"] for w in sorted(row, key=lambda w: w["x"])) for _, row in groups]


def layout(record):
    if record["height"] != 2400 or abs(record["width"]-1696) > 3:
        return False
    anchors = [("PARTICULARS", 92, 282), ("QTY", 321, 282), ("RATE", 365, 282),
               ("AMOUNT", 483, 282), ("TOTAL", 52, 524), ("GSTIN:", 430, 76)]
    return all(any(w["text"].upper() == name and abs(w["x"]-x*2400/842) < 18
                   and abs(w["y"]-y*2400/842) < 18 for w in record["words"]) for name, x, y in anchors)


def analyze(record, second):
    words = [w.copy() for w in record["words"]]
    issues, rows = [], []
    # Only the two currency unit labels, never a data cell.
    for w in words:
        if 790 <= w["y"] <= 822 and any(abs(w["x"]-x) < 12 for x in [1125, 1513]) and w["text"] in ("(0", "(0)"):
            w["text"] = "(₹)"
    prefix = "".join(w["text"] for w in sorted(second["words"], key=lambda w: w["x"]) if w["y"] >= 1980)
    for w in words:
        token = w["text"]
        if (abs(w["x"]-1326) < 12 and abs(w["y"]-217) < 12 and len(token) == 15
                and re.fullmatch(r"[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9]", prefix)
                and token[:12] == prefix[:12] and (token[12], prefix[12]) in {("I", "1"), ("O", "0")}):
            w["text"] = prefix + token[13:]
            issues.append("IDENTIFIER_CONFLICT")
    for i in range(9):
        y = round((314+26*i if i < 8 else 524)*2400/842)
        row = [w for w in words if abs(w["y"]-y) < 17]
        def column(left, right):
            return "".join(w["text"] for w in sorted(row, key=lambda w: w["x"]) if left <= w["x"] < right)
        def integer(left, right, percent=False):
            value = column(left, right)
            if re.fullmatch(r"[0-9]{1,7}" + ("%" if percent else ""), value):
                return int(value.rstrip("%"))
            return None
        qty = integer(865, 1000)
        amt = column(1370, 1575)
        raw = amt.removeprefix("₹").removesuffix("/-")
        first = int(raw.replace(",", "")) if re.fullmatch(r"[0-9,]{1,12}", raw) and raw.replace(",", "").isdigit() else None
        if first is not None and india(first) != raw:
            first = None
        strip = "".join(w["text"] for w in sorted(second["words"], key=lambda w: w["x"]) if w["y"]//220 == i and w["x"] < 1500)
        alternate = read_amount(strip)
        use_alternate = first is None
        if i < 8:
            serial, rate, discount = integer(120, 240), integer(1000, 1190), integer(1190, 1350, True)
            # Only the dedicated percent column can use the OCR spelling 0/0.
            # Require three identical readings plus a matching printed amount.
            repeated = "".join(w["text"] for w in sorted(second["words"], key=lambda w: w["x"])
                               if w["y"]//220 == i and w["x"] >= 1550)
            match = re.fullmatch(r"((100|[1-9]?[0-9])(?:%|0/0))\1\1", repeated)
            if match and int(match[2]) != discount:
                copy = int(match[2])
                if (discount is None and not column(1190, 1350) and qty and rate
                        and first is not None and 0 <= qty*rate*(100-copy)-first*100 < 100):
                    discount = copy
                    words.append(dict(x=1220, y=y+6, h=23, text=str(copy)+"%"))
                    issues.append(f"SECOND_PASS_DISCOUNT_{i+1}")
                else:
                    issues.append(f"DISCOUNT_CONFLICT_{i+1}")
            if qty and rate and discount is not None and 0 <= discount <= 100 and alternate is not None:
                # Only select a digit reading supported by the other printed fields.
                # Do not create an amount from the calculated value.
                computed = qty * rate * (100-discount)
                if first != alternate and 0 <= computed - alternate*100 < 100:
                    use_alternate = True
        amount = alternate if use_alternate else first
        if first is not None and alternate is not None and alternate != first:
            issues.append(f"AMOUNT_CONFLICT_{i+1}")
        if amount is None or not qty:
            issues.append(f"UNREADABLE_{i+1}")
        if (first is not None and not use_alternate and i < 8 and amt == india(first)
                and sum(1370 <= w["x"] < 1575 for w in row) > 1):
            # Rejoin only a fully validated Indian-grouped amount split by OCR.
            words = [w for w in words if not (w in row and 1370 <= w["x"] < 1575)]
            words.append(dict(x=1450, y=y+6, h=23, text=amt))
        if use_alternate and alternate is not None:
            words = [w for w in words if not (w in row and 1370 <= w["x"] < 1575)]
            words.append(dict(x=1450, y=y+6, h=23, text=india(alternate) if i < 8 else "₹ "+india(alternate)+"/-"))
        data = dict(quantity=qty, amountRupees=amount, primary=first, secondary=alternate)
        if i == 8:
            total = data
            break
        data.update(serial=serial, rateRupees=rate, discountPercent=discount)
        if serial != i+1 or not rate or discount is None or discount > 100:
            issues.append(f"ROW_FIELDS_{i+1}")
        elif qty and amount is not None:
            difference = qty*rate*(100-discount)-amount*100
            data["computedMinusPrintedPaise"] = difference
            if difference:
                issues.append(f"CHECK_ROUNDING_{i+1}" if 0 < difference < 100 else f"ARITHMETIC_{i+1}")
        rows.append(data)
    for key in ("quantity", "amountRupees"):
        if any(r[key] is None for r in rows) or sum(r[key] for r in rows if r[key] is not None) != total[key]:
            issues.append("TOTAL_"+key)
    return {**record, "rawLines":record["lines"], "lines":lines(words), "rows":rows, "total":total,
            "issues":issues + ["VERIFY_IDENTIFIER_AND_ORIGINAL"], "postingAllowed":False}


def scan(path):
    if path.suffix.lower() not in {".png", ".jpg", ".jpeg"}:
        raise ValueError("Expected a PNG or JPEG")
    with path.open("rb") as stream:
        data = stream.read(12*1024*1024+1)
    if not data or len(data) > 12*1024*1024:
        raise ValueError("Expected a nonempty scan of at most 12 MiB")
    with tempfile.TemporaryDirectory() as tmp:
        # Both passes must read the same bytes even if the original is replaced.
        snapshot = Path(tmp) / ("source" + path.suffix)
        snapshot.write_bytes(data)
        record = recognize(snapshot)
        if record["sha256"].lower() != hashlib.sha256(data).hexdigest():
            raise ValueError("Scan fingerprint mismatch")
        if not layout(record):
            return {**record, "issues":["UNSUPPORTED_LAYOUT"], "postingAllowed":False}
        from PIL import Image
        target = Path(tmp) / "digits.png"
        with Image.open(snapshot) as image:
            digit_sheet(image.convert("L")).save(target)
        result = analyze(record, recognize(target))
        result["method"] = "WINDOWS_OCR"
        return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("image", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    result = scan(args.image.resolve(strict=True))
    with args.output.open("x", encoding="utf-8") as out:
        json.dump(result, out, indent=2, ensure_ascii=False)
