import runpy
import unittest

checks = runpy.run_path("scripts/validate-samples.py")


class Samples(unittest.TestCase):
    def test_ocr(self):
        record = dict(sha256="a"*64, truth="Book   123", scan=dict(sha256="A"*64, lines=["Book 128"], status="REVIEW", postingAllowed=False))
        result = checks["ocr"]([record])
        self.assertEqual(result["characterErrorRate"], 1/8)
        self.assertEqual(result["numericMismatches"], 1)
        self.assertRaises(ValueError, checks["ocr"], [record, record])
        record["scan"]["postingAllowed"] = True
        self.assertRaises(ValueError, checks["ocr"], [record])
        record["scan"]["postingAllowed"] = False
        record["scan"]["sha256"] = "b"*64
        self.assertRaises(ValueError, checks["ocr"], [record])

    def test_review_json(self):
        parse = runpy.run_path("scripts/review_json.py")["parse_review"]
        self.assertEqual(parse('[{"x":1},{"x":0.5}]'), [{"x":1},{"x":0.5}])
        for invalid in [r'{"x":1,"\u0078":2}', '[{"x":1,"x":1}]', 'NaN', '-Infinity', '1e500']:
            self.assertRaises(ValueError, parse, invalid)

    def test_seasonal(self):
        header = ["location", "sku"] + [f"w{i}" for i in range(1, 105)]
        row = ["a", "b"] + list(map(str, range(1, 53))) * 2
        run = checks["seasonal"]
        self.assertEqual(run([header, row])[0]["nextWeek"], 1)
        self.assertRaises(ValueError, run, [header, row, row])
        self.assertRaises(ValueError, run, [header, row[:-1]])
        for name in [" ", "a ", "a\nb"]:
            self.assertRaises(ValueError, run, [header, [name]+row[1:]])
        row[-13:] = ["39"]*13
        self.assertIn("Worse", run([header, row])[0]["reason"])
        self.assertIn("Sparse", run([header, ["x", "y"] + ["0"]*104])[0]["reason"])


unittest.main()
