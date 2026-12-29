import csv
import runpy
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

tools = runpy.run_path("scripts/prepare-data.py")


class OfflineTests(unittest.TestCase):
    def test_workbook(self):
        with tempfile.TemporaryDirectory() as temp:
            file = Path(temp) / "test.xlsx"
            def write(value):
                with ZipFile(file, "w") as z:
                    z.writestr("xl/worksheets/sheet1.xml", f"""<worksheet xmlns="urn:test"><sheetData>
                    <row><c r="A1" t="inlineStr"><is><t>Title</t></is></c><c r="B1" t="inlineStr"><is><t>pricePaise</t></is></c></row>
                    <row><c r="A2" t="inlineStr"><is><t>Primer</t></is></c><c r="B2">{value}</c></row>
                    </sheetData></worksheet>""")
            write("<v>15000</v>")
            self.assertEqual(tools["convert"](file, {"Title":"title"}), [["title","pricePaise"],["Primer","15000"]])
            for mapping in [[], {"Title": 7}, {"Title": " =unsafe"}]:
                self.assertRaises(ValueError, tools["convert"], file, mapping)
            for value in ["<v>1</v><v>2</v>", "<f>10+5</f><v>15</v>", "<v>-1</v>", "<v>12.75</v>"]:
                write(value)
                with self.assertRaises(ValueError):
                    tools["convert"](file, {})

    def test_hidden_defaults_and_phonetic_text(self):
        with tempfile.TemporaryDirectory() as temp:
            file = Path(temp) / "test.xlsx"
            for fmt, text in [('<sheetFormatPr zeroHeight="1"/>', ''), ('', '<rPh><t>extra</t></rPh>')]:
                with ZipFile(file, "w") as z:
                    z.writestr("xl/worksheets/sheet1.xml", f"""<worksheet>{fmt}<sheetData>
                        <row><c r="A1" t="inlineStr"><is><t>Title</t></is></c></row>
                        <row><c r="A2" t="inlineStr"><is><t>Book</t>{text}</is></c></row>
                        </sheetData></worksheet>""")
                self.assertRaises(ValueError, tools["convert"], file, {})

    def test_sheet_selection(self):
        with tempfile.TemporaryDirectory() as temp:
            file=Path(temp)/"sheets.xlsx"
            with ZipFile(file,"w") as z:
                z.writestr("xl/workbook.xml",'<workbook xmlns:r="urn:test"><sheets><sheet name="Data" r:id="data"/><sheet name="Hidden" state="hidden" r:id="ref"/></sheets></workbook>')
                z.writestr("xl/_rels/workbook.xml.rels",'<Relationships><Relationship Id="data" Target="worksheets/sheet2.xml"/><Relationship Id="ref" Target="worksheets/sheet1.xml"/></Relationships>')
                z.writestr("xl/worksheets/sheet1.xml",'<worksheet><sheetData><row hidden="1"><c r="A1"><f>1+2</f></c></row></sheetData></worksheet>')
                z.writestr("xl/worksheets/sheet2.xml",'<worksheet><sheetData><row r="1"><c r="A1"><f>1+2</f></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>SKU</t></is></c></row><row r="4"><c r="A4" t="inlineStr"><is><t>001</t></is></c></row></sheetData></worksheet>')
            self.assertEqual(tools["worksheet"](file,inspect=True)[1]["hiddenRows"],1)
            self.assertRaises(ValueError,tools["convert"],file,{})
            self.assertRaises(ValueError,tools["convert"],file,{},"Hidden")
            self.assertRaises(ValueError,tools["convert"],file,{},"Data")
            self.assertEqual(tools["convert"](file,{"SKU":"skuId"},"Data",3,4),[["skuId"],["001"]])

    def test_open_document(self):
        with tempfile.TemporaryDirectory() as temp:
            file=Path(temp)/"input.ods"
            def make(cell,repeat="1"):
                with ZipFile(file,"w") as z:
                    z.writestr("mimetype","application/vnd.oasis.opendocument.spreadsheet")
                    z.writestr("content.xml",f"""<document xmlns="urn:test"><body><spreadsheet><table name="Catalogue">
                    <table-row><table-cell><p>SKU</p></table-cell></table-row>
                    <table-row number-rows-repeated="{repeat}">{cell}</table-row>
                    </table></spreadsheet></body></document>""")
            make("<table-cell><p>001</p></table-cell>")
            self.assertEqual(tools["convert"](file,{"SKU":"skuId"}),[["skuId"],["001"]])
            make('<table-cell formula="1+1"><p>2</p></table-cell>')
            self.assertEqual(tools["worksheet"](file,inspect=True)[0]["formulas"],1)
            self.assertRaises(ValueError,tools["convert"],file,{})
            for cell in ['<table-cell><p>=BAD</p></table-cell>','<table-cell><p><a href="remote">code</a></p></table-cell>',
                         '<table-cell value-type="float" value="1"><p>001</p></table-cell>']:
                make(cell)
                self.assertRaises(ValueError,tools["convert"],file,{})
            make("<table-cell><p>001</p></table-cell>","1000000")
            self.assertRaises(ValueError,tools["convert"],file,{})

    def test_forecast(self):
        with tempfile.TemporaryDirectory() as temp:
            file = Path(temp) / "weeks.csv"
            with file.open("w",newline="") as f:
                csv.writer(f).writerows([["A","BK2"]+[10,20]*12,["A","BK3"]+[8]*24,["A","BK4"]+[0]*24])
            pattern,stable,sparse=tools["forecast"](file)
            self.assertEqual(pattern["method"],"Forest")
            self.assertEqual(pattern["nextWeek"],10)
            self.assertEqual(stable["method"],"Last week")
            self.assertNotIn("nextWeek",sparse)
            header = ["location","sku"] + [f"w{i}" for i in range(1,25)]
            partial = ["A","BK1"] + [0]*16 + [1]*8
            with file.open("w",newline="") as f:
                csv.writer(f).writerows([header,partial])
            self.assertNotIn("nextWeek",tools["forecast"](file)[0])
            with file.open("w",newline="") as f:
                csv.writer(f).writerows([header,header,partial])
            self.assertRaises(ValueError,tools["forecast"],file)


unittest.main()
