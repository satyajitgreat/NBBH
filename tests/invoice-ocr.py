import sys
import hashlib
import tempfile
from unittest.mock import patch
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
from invoice_ocr import analyze, layout, india, read_amount


class Review(unittest.TestCase):
    def test_strips(self):
        self.assertEqual(india(12345678), "1,23,45,678")
        self.assertEqual(read_amount("123456/123456/"), 123456)
        for s in ["123456/123457/", "12O120", "", "1234", "-123123"]:
            self.assertIsNone(read_amount(s))
        self.assertFalse(layout(dict(width=1696,height=2400,words=[])))

    def test_review(self):
        words = []
        for i in range(9):
            y = round((314+26*i if i < 8 else 524)*2400/842)
            items = [(175,i+1),(949,10),(1090,150),(1230,"20%"),(1480,"1,200")] if i<8 else [(930,80),(1450,"9,600")]
            words.extend(dict(x=x,y=y,h=20,text=str(t)) for x,t in items)
        record = dict(words=words,lines=["unchanged"])
        second = dict(words=[])
        self.assertEqual(analyze(record, second)["issues"], ["VERIFY_IDENTIFIER_AND_ORIGINAL"])
        copies = dict(words=[dict(x=x, y=50, text="20%") for x in (1550,1720,1890)])
        missing = dict(record, words=words[:3]+words[4:])
        recovered = analyze(missing,copies)
        self.assertEqual(recovered["rows"][0]["discountPercent"],20)
        self.assertIn("SECOND_PASS_DISCOUNT_1",recovered["issues"])
        copies["words"][0]["text"]="25%"
        self.assertIsNone(analyze(missing,copies)["rows"][0]["discountPercent"])
        copies["words"][1]["text"]="25%"
        copies["words"][2]["text"]="25%"
        self.assertIsNone(analyze(missing,copies)["rows"][0]["discountPercent"])
        self.assertIn("DISCOUNT_CONFLICT_1",analyze(record,copies)["issues"])
        self.assertEqual(analyze(record,copies)["rows"][0]["discountPercent"],20)
        copies = dict(words=[dict(x=1550,y=55,text="200/0"*3)])
        self.assertEqual(analyze(missing,copies)["rows"][0]["discountPercent"],20)
        split = dict(record, words=words[:4]+[dict(words[4],text="1"),dict(words[4],x=1499,text=",200")]+words[5:])
        self.assertIn("1,200", analyze(split,dict(words=[]))["lines"][0])
        words[4]["text"]="200"
        second["words"]=[dict(x=50,y=40,text="12001200")]
        review=analyze(record,second)
        self.assertFalse(review["postingAllowed"])
        self.assertEqual(review["rows"][0]["amountRupees"],1200)
        self.assertIn("AMOUNT_CONFLICT_1",review["issues"])
        self.assertEqual(words[4]["text"],"200")
        second["words"][0]["text"]="11001100"
        self.assertIn("TOTAL_amountRupees",analyze(record,second)["issues"])
        words[4]["text"]="?"
        self.assertIsNone(analyze(record,{"words":[]})["rows"][0]["amountRupees"])


    def test_scan_snapshot(self):
        from invoice_ocr import scan
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "input.png"
            source.write_bytes(b"first")
            def recognize(snapshot):
                source.write_bytes(b"second")
                return dict(sha256=hashlib.sha256(snapshot.read_bytes()).hexdigest(), height=1)
            with patch("invoice_ocr.recognize", side_effect=recognize):
                result = scan(source)
            self.assertEqual(result["sha256"], hashlib.sha256(b"first").hexdigest())
            self.assertFalse(result["postingAllowed"])
            with patch("invoice_ocr.recognize", return_value={"sha256":"a"*64}):
                self.assertRaises(ValueError, scan, source)


class LabelTests(unittest.TestCase):
    def test_abstention_and_corrections(self):
        import runpy
        score=runpy.run_path("scripts/score-invoices.py")["score"]
        row=dict(quantity=2,rateRupees=5,discountPercent=0,amountRupees=10)
        ref=dict(sha256="b"*64,rows=[row]*8,total=dict(quantity=16,amountRupees=80))
        scan=dict(ref,postingAllowed=False,status="REVIEW",rows=[dict(row,quantity=None)]+[row]*7)
        notes=dict(status="REVIEW_NOTES",postingAllowed=False,source=scan,reason="Signed source compared",
                   edits=[dict(line=1,field="quantity",before=None,after=2),
                          dict(line=2,field="rateRupees",before=5,after=6)])
        case=dict(label=ref,scan=scan,notes=notes)
        self.assertRaises(ValueError,score,[dict(case,notes=dict(notes,source=dict(scan,postingAllowed=0)))])
        invalid=dict(ref,rows=[dict(row,discountPercent=101)]+[row]*7)
        self.assertRaises(ValueError,score,[dict(case,label=invalid)])
        report=score([case])
        self.assertEqual(report["fields"]["quantity"]["abstained"],1)
        self.assertEqual(report["corrected"],1)
        self.assertEqual(report["introducedErrors"],1)
        self.assertRaises(ValueError,score,[case,case])
        empty = score([dict(label=ref, scan=dict(scan, rows=[], total={}))])
        self.assertEqual(empty["fields"]["amountRupees"]["abstained"],8)
        self.assertEqual(empty["fields"]["total.quantity"]["abstained"],1)
        self.assertFalse(empty["postingAllowed"])
        different = dict(scan, rows=[scan["rows"][0], dict(row, quantity=50)] + [row]*6)
        self.assertRaises(ValueError, score, [dict(case, notes=dict(notes, source=different))])
        notes["edits"][0]["before"]=1
        self.assertRaises(ValueError,score,[case])


unittest.main()
