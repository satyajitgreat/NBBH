"""Offline worksheet preview and demand forecasting. Never connects to the ERP."""
import argparse
import csv
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile


def open_document(book, selected, first, last, inspect):
    """Read literal OpenDocument spreadsheet cells without running office software."""
    names = book.namelist()
    if (book.read("mimetype") != b"application/vnd.oasis.opendocument.spreadsheet"
            or any(re.match(r"(Basic|Scripts|Object|Configurations2/accelerator)", n, re.I) for n in names)):
        raise ValueError("Expected a plain OpenDocument spreadsheet")
    raw = book.read("content.xml").decode("utf-8-sig")
    if "<!" in raw or "\0" in raw:
        raise ValueError("Unsafe XML")
    doc = ET.fromstring(raw)
    local = lambda key: key.rsplit("}", 1)[-1]
    def attr(elem, key, default=""):
        return next((v for k,v in elem.attrib.items() if local(k)==key),default)
    def repeat(elem, name):
        value = attr(elem, "number-"+name+"-repeated", "1")
        if not re.fullmatch(r"[1-9][0-9]{0,6}", value):
            raise ValueError("Invalid repeated range")
        return int(value)
    if any(local(x.tag) in ("script", "event-listeners", "table-source", "database-ranges")
           or any(local(k)=="href" for k in x.attrib) for x in doc.iter()):
        raise ValueError("Remove scripts, links and external data")
    sheets = doc.findall("./{*}body/{*}spreadsheet/{*}table")
    registry = {attr(s,"name"):s for s in sheets}
    if not 1 <= len(sheets) <= 50 or "" in registry or len(registry)!=len(sheets):
        raise ValueError("Expected distinct named sheets")
    hidden_styles = {attr(x,"name") for x in doc.findall(".//{*}style")
                     if any(attr(y,"display")=="false" for y in x)}
    report=[]
    for name,sheet in registry.items():
        rows = sheet.findall(".//{*}table-row")
        hidden = attr(sheet,"display")=="false" or attr(sheet,"style-name") in hidden_styles
        if any(local(x.tag) in ("table-row-group","table-column-group") and attr(x,"display")=="false" for x in sheet.iter()):
            hidden=True
        report.append(dict(sheet=name,hidden=hidden,storedRows=len(rows),
                           hiddenRows=sum(attr(row,"visibility","visible")!="visible" for row in rows),
                           hiddenColumns=any(attr(col,"visibility","visible")!="visible" for col in sheet.findall(".//{*}table-column")),
                           merges=sum(local(x.tag)=="covered-table-cell" or bool(attr(x,"number-columns-spanned") or attr(x,"number-rows-spanned")) for x in sheet.iter()),
                           formulas=sum(bool(attr(x,"formula")) for x in sheet.iter())))
    if inspect:
        return report
    if selected is None and len(registry)==1:
        selected=next(iter(registry))
    meta=next((r for r in report if r["sheet"]==selected),None)
    if not meta or meta["hidden"] or meta["hiddenColumns"] or meta["merges"]:
        raise ValueError("Choose a visible, unmerged sheet and unhide its columns")
    result=[]
    number=1
    for row in registry[selected].findall(".//{*}table-row"):
        end=number+repeat(row,"rows")-1
        if end>1048576:
            raise ValueError("Invalid worksheet height")
        count=min(last,end)-max(first,number)+1
        number=end+1
        if count<=0:
            continue
        if attr(row,"visibility","visible")!="visible":
            raise ValueError("Unhide rows before conversion")
        values=[]
        for cell in row:
            if local(cell.tag)!="table-cell" or attr(cell,"formula"):
                raise ValueError("Use literal cells only")
            copies=repeat(cell,"columns")
            kind=attr(cell,"value-type","string")
            if kind=="string":
                if any(local(t.tag) not in ("table-cell","p","span") for t in cell.iter()):
                    raise ValueError("Review formatted text")
                value="\n".join("".join(p.itertext()) for p in cell.findall("{*}p")).strip()
                if attr(cell,"string-value",value)!=value:
                    raise ValueError("Check displayed text")
            elif kind=="float":
                value=attr(cell,"value")
                if not re.fullmatch(r"[0-9]+",value) or "".join(cell.itertext()).strip() not in ("",value):
                    raise ValueError("Export formatted values as literal text")
            else:
                raise ValueError("Review dates and unsupported cells")
            if len(value)>500 or (value and len(values)+copies>26):
                raise ValueError("Use up to 26 short columns")
            values.extend([value]*min(copies,27-len(values)))
        while values and not values[-1]:
            values.pop()
        if not values:
            continue
        if len(result)+count>5001:
            raise ValueError("Split the source into 5000-row files")
        result.extend([values]*count)
    if len(result)<2 or any(len(r)>len(result[0]) for r in result):
        raise ValueError("Check the header and selected rows")
    return [r+[""]*(len(result[0])-len(r)) for r in result]


def worksheet(path, selected=None, first=1, last=1048576, inspect=False):
    """Inspect XLSX sheets or read an explicit row range without executing content."""
    if not 1 <= first <= last <= 1048576:
        raise ValueError("Invalid row range")
    if path.stat().st_size > 8_000_000:
        raise ValueError("Workbook exceeds 8 MB")
    with ZipFile(path) as book:
        names = book.namelist()
        if (len(names) > 300 or len(set(names)) != len(names)
                or sum(x.file_size for x in book.infolist()) > 24_000_000
                or any(x.flag_bits & 1 or x.file_size > 500 * max(x.compress_size, 1) for x in book.infolist())):
            raise ValueError("Unsupported archive")
        if any(re.search(r"(vbaProject|externalLinks|embeddings|activeX|connections\.xml)", n, re.I) for n in names):
            raise ValueError("Remove active content")
        if "mimetype" in names and "content.xml" in names:
            return open_document(book,selected,first,last,inspect)
        sheets = [n for n in names if re.fullmatch(r"xl/worksheets/sheet\d+\.xml", n)]
        if not sheets or len(sheets) > 50:
            raise ValueError("Expected 1 to 50 worksheets")

        def xml(name):
            raw = book.read(name).decode("utf-8-sig")
            if "<!" in raw or "\0" in raw or re.search(r'TargetMode\s*=\s*["\']External', raw, re.I):
                raise ValueError("Unsafe XML")
            return ET.fromstring(raw)

        for name in names:
            if name.endswith(".rels"):
                relations = xml(name)
                if any(r.get("TargetMode", "Internal") != "Internal" for r in relations):
                    raise ValueError("Remove external links")
        registry = {}
        if "xl/workbook.xml" in names:
            rels = xml("xl/_rels/workbook.xml.rels")
            targets = {r.get("Id"): r.get("Target", "") for r in rels}
            if len(targets) != len(rels):
                raise ValueError("Duplicate workbook relationship")
            for entry in xml("xl/workbook.xml").findall(".//{*}sheets/{*}sheet"):
                title = entry.get("name")
                rel = next((v for k, v in entry.attrib.items() if k.endswith("}id")), None)
                target = targets.get(rel, "")
                filename = target[1:] if target.startswith("/") else "xl/" + target
                if not title or title in registry or filename not in sheets:
                    raise ValueError("Invalid worksheet reference")
                registry[title] = (filename, entry.get("state","visible") != "visible")
            if sorted(f for f, _ in registry.values()) != sorted(sheets):
                raise ValueError("Ambiguous sheet list")
        else:
            registry = {n.split("/")[-1][:-4]:(n,False) for n in sheets}
        if inspect:
            result = []
            for title, (filename, hidden) in registry.items():
                doc = xml(filename)
                rows = doc.findall(".//{*}sheetData/{*}row")
                result.append(dict(sheet=title, hidden=hidden, storedRows=len(rows),
                              hiddenRows=sum(row.get("hidden") in ("true","1") for row in rows),
                              hiddenColumns=any(col.get("hidden") in ("true","1") for col in doc.findall(".//{*}col")),
                              merges=len(doc.findall(".//{*}mergeCell")), formulas=len(doc.findall(".//{*}f"))))
            return result
        if selected is None and len(registry) == 1:
            selected = next(iter(registry))
        if selected not in registry or registry[selected][1]:
            raise ValueError("Choose a visible sheet by name using --sheet")
        styles = []
        if "xl/styles.xml" in names:
            styles = [x.get("numFmtId","0") for x in xml("xl/styles.xml").findall(".//{*}cellXfs/{*}xf")]
        def literal_text(container):
            if container is None or container.find("{*}rPh") is not None:
                raise ValueError("Review missing or phonetic text")
            return "".join(t.text or "" for t in container.iterfind(".//{*}t"))

        strings = []
        if "xl/sharedStrings.xml" in names:
            strings = [literal_text(x)
                       for x in xml("xl/sharedStrings.xml").findall("{*}si")]
        sheet = xml(registry[selected][0])
        if any(fmt.get("zeroHeight") in ("true","1") for fmt in sheet.findall(".//{*}sheetFormatPr")):
            raise ValueError("Unhide default rows")
        if any(col.get("hidden") in ("true","1") for col in sheet.findall(".//{*}col")):
            raise ValueError("Unhide all columns")
        if sheet.find(".//{*}mergeCells") is not None:
            raise ValueError("Remove merged cells")
        result = []
        prior = 0
        for row in sheet.findall(".//{*}sheetData/{*}row"):
            number = int(row.get("r",prior+1))
            if number <= prior or number > 1048576:
                raise ValueError("Unexpected row number")
            prior = number
            if number < first or number > last:
                continue
            if row.get("hidden") in ("true", "1"):
                raise ValueError("Unhide all rows")
            cells = {}
            for cell in row.findall("{*}c"):
                ref = re.fullmatch(r"([A-Z])\d+", cell.get("r", ""))
                if not ref or cell.find("{*}f") is not None:
                    raise ValueError("Use at most 26 columns of literal values")
                if int(cell.get("r")[1:]) != number:
                    raise ValueError("Unexpected cell position")
                i = ord(ref[1]) - 65
                if i in cells:
                    raise ValueError("Duplicate cell")
                if len(cell.findall("{*}v")) + len(cell.findall("{*}is")) > 1:
                    raise ValueError("Ambiguous cell value")
                value = cell.findtext("{*}v", "")
                kind = cell.get("t", "n")
                if kind == "s" and value.isdigit() and int(value) < len(strings):
                    value = strings[int(value)]
                elif kind == "inlineStr":
                    value = literal_text(cell.find("{*}is"))
                elif kind != "n" or (value and not re.fullmatch(r"\d+", value)):
                    raise ValueError("Use text or whole numbers in paise")
                elif value:
                    style = int(cell.get("s","0"))
                    if (style or styles) and (not 0 <= style < len(styles) or styles[style] not in ("0","1","3")):
                        raise ValueError("Review date or formatted number and export as literal text")
                if len(value) > 500:
                    raise ValueError("Use short cells")
                cells[i] = value.strip()
            if any(cells.values()):
                if len(result) >= 5001:
                    raise ValueError("Split the source into 5000-row files")
                result.append(cells)
        if not 2 <= len(result) <= 5001:
            raise ValueError("Expected headers and 1 to 5000 rows")
        width = len(result[0])
        if any(max(r) >= width for r in result):
            raise ValueError("Missing header")
        return [[r.get(i, "") for i in range(width)] for r in result]


def convert(path, mapping, selected=None, first=1, last=1048576):
    data = worksheet(path, selected, first, last)
    if not isinstance(mapping, dict) or any(not isinstance(v, str) or v != v.strip() for v in mapping.values()):
        raise ValueError("Expected a mapping of column names to plain headers")
    if set(mapping) - set(data[0]):
        raise ValueError("Unknown mapping column")
    data[0] = [mapping.get(name, name) for name in data[0]]
    if len(set(data[0])) != len(data[0]) or not all(data[0]):
        raise ValueError("Invalid headers")
    for row in data:
        if any(re.match(r"^[=+@-]", cell) or len(cell) > 500 or any(ord(c) < 32 for c in cell) for cell in row):
            raise ValueError("Review unsafe or oversized cell")
    return data


def forecast(path):
    # Separate series per location and SKU. The last four weeks are never used
    # to train the candidate whose validation score is reported.
    from sklearn.ensemble import RandomForestRegressor
    if path.stat().st_size > 2_000_000:
        raise ValueError("File too large")
    results = []
    with path.open(encoding="utf-8-sig", newline="") as source:
        for position, row in enumerate(csv.reader(source, strict=True)):
            if position == 0 and row == ["location", "sku"] + [f"w{i}" for i in range(1, 25)]:
                continue
            if len(row) != 26 or not all(re.fullmatch(r"[\w.-]{1,100}", x) for x in row[:2]) or not all(re.fullmatch(r"\d{1,8}", x) for x in row[2:]):
                raise ValueError("Expected location, SKU and 24 complete weekly unit totals")
            if len(results) >= 500 or any(r["location"] == row[0] and r["sku"] == row[1] for r in results):
                raise ValueError("Duplicate series or too many records")
            units = list(map(int, row[2:]))
            result = dict(location=row[0], sku=row[1], status="REVIEW")
            if sum(x > 0 for x in units[:20]) < 8:
                result["reason"] = "Insufficient active weeks"
            else:
                def fit(n):
                    return RandomForestRegressor(n_estimators=40, random_state=36, n_jobs=1).fit(
                        [units[i-4:i] for i in range(4, n)], units[4:n])
                model = fit(20)
                errors = [abs(model.predict([units[i-4:i]])[0]-units[i]) for i in range(20, 24)]
                mae = sum(errors)/4
                baseline = sum(abs(units[i-1]-units[i]) for i in range(20, 24))/4
                use_model = mae < baseline
                result.update(method="Forest" if use_model else "Last week", modelMAE=round(mae, 2),
                              baselineMAE=baseline, nextWeek=round(fit(24).predict([units[-4:]])[0]) if use_model else units[-1])
            results.append(result)
    if not results:
        raise ValueError("Empty forecast")
    return results


if __name__ == "__main__":
    from review_json import parse_review
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["sheet", "forecast", "inspect"])
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--mapping", type=parse_review, default={})
    parser.add_argument("--sheet")
    parser.add_argument("--first", type=int, default=1)
    parser.add_argument("--last", type=int, default=1048576)
    args = parser.parse_args()
    if args.action == "inspect":
        report = worksheet(args.source, inspect=True)
        with args.output.open("x", encoding="utf-8") as out:
            json.dump(report, out, indent=2)
    elif args.action == "sheet":
        values = convert(args.source, args.mapping, args.sheet, args.first, args.last)
        with args.output.open("x", newline="", encoding="utf-8") as out:
            csv.writer(out).writerows(values)
    else:
        report = forecast(args.source)
        with args.output.open("x", encoding="utf-8") as out:
            json.dump(report, out, indent=2)
