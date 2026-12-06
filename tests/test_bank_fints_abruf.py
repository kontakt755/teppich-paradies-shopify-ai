"""FinTS-Kontoabruf: Lesesperre, Exportzeilen, Ablage. Erfundene Daten, ohne python-fints."""
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "operations" / "scripts"))
import bank_fints_abruf as f  # noqa: E402

EIGEN = "DE89370400440532013000"  # erfunden, pruefziffergueltig
LIEF = "DE02120300000000202051"


def seg(typ):
    return SimpleNamespace(header=SimpleNamespace(type=typ))


class Lesesperre(unittest.TestCase):
    def test_abfragen_erlaubt(self):
        f.segmente_pruefen([seg("HKIDN"), seg("HKVVB"), seg("HKTAN"), seg("HKKAZ"), seg("HKSAL"), seg("HKEND")])

    def test_auftraege_gesperrt(self):
        for typ in ("HKCCS", "HKCCM", "HKIPZ", "HKDSE", "HKCDE", "HKVPA", None):
            with self.assertRaises(PermissionError, msg=typ):
                f.segmente_pruefen([seg("HKTAN"), seg(typ)])


class Export(unittest.TestCase):
    def lastschrift(self):
        return {"betrag": Decimal("-159.52"), "currency": "EUR", "date": date(2026, 11, 20), "entry_date": date(2026, 11, 19),
                "transaction_code": "105", "posting_text": "SEPA-BASISLASTSCHRIFT", "applicant_name": "Muster  Teppich GmbH",
                "purpose": "RE 4711", "end_to_end_reference": "E2E1", "additional_position_reference": "M-1",
                "applicant_creditor_id": "DE98ZZZ09999999999", "applicant_iban": LIEF}

    def test_zeile(self):
        z = f.zeile(self.lastschrift(), EIGEN)
        self.assertEqual(z[:3], ["19.11.2026", "20.11.2026", "Lastschrift"])
        self.assertEqual(z[4:7], ["-159,52", "EUR", EIGEN])
        self.assertEqual((z[8], z[9], z[10]), ("", "Muster Teppich GmbH", "RE 4711"))
        self.assertIn(f"IBAN: {LIEF}", z[3])  # Zwischenpruefer liest die Empfaenger-IBAN aus dem Buchungstext
        self.assertIn("Mandatsref: M-1", z[3])

    def test_eingang_und_arten(self):
        d = {"betrag": Decimal("670"), "date": date(2026, 11, 19), "transaction_code": "166", "applicant_name": "Kunde",
             "end_to_end_reference": "NOTPROVIDED"}
        z = f.zeile(d, EIGEN)
        self.assertEqual((z[2], z[4], z[8], z[9]), ("Überweisung", "670,00", "Kunde", ""))
        self.assertNotIn("NOTPROVIDED", z[3])
        self.assertEqual(f.umsatzart({"posting_text": "Echtzeitüberweisung"}), "Überweisung (Echtzeit)")
        self.assertEqual(f.umsatzart({"transaction_code": "117"}), "Dauerauftrag")
        self.assertEqual(f.umsatzart({"transaction_code": "805"}), "Zinsen/Entgelte")

    def test_csv_und_ablage(self):
        alt_eintrag = self.lastschrift() | {"entry_date": date(2026, 11, 1)}
        text = f.csv_text([alt_eintrag, self.lastschrift()], EIGEN)
        zeilen = text.splitlines()
        self.assertTrue(zeilen[0].startswith("﻿Buchungstag;Wertstellung;Umsatzart;"))
        self.assertTrue(zeilen[1].startswith("19.11.2026"))  # neueste zuerst
        with tempfile.TemporaryDirectory() as t:
            ordner, alt = Path(t, "bank-export"), Path(t, "bank-export-alt")
            ordner.mkdir()
            alt.mkdir()
            Path(ordner, "alt.csv").write_text("x")
            Path(alt, "alt.csv").write_text("aelter")
            neu = f.ablegen(text, ordner, alt, EIGEN, datetime(2026, 11, 24, 7, 5), ["alt.csv"])
            self.assertEqual([p.name for p in ordner.iterdir()], [f"{EIGEN}_EUR_24-11-2026_0705.csv"])
            self.assertEqual(sorted(p.name for p in alt.iterdir()), ["alt-1.csv", "alt.csv"])
            self.assertEqual(neu.read_text(encoding="utf-8"), text)


class Normalisieren(unittest.TestCase):
    def test_iban_im_namen_getrennt(self):
        d = f.normalisieren({"applicant_name": f"{LIEF}Musterfirma GmbH"})
        self.assertEqual((d["applicant_iban"], d["applicant_name"]), (LIEF, "Musterfirma GmbH"))

    def test_iban_mit_leerzeichen_und_ohne_iban(self):
        d = f.normalisieren({"applicant_name": "DE02 1203 0000 0000 2020 51 Muster AG"})
        self.assertEqual((d["applicant_iban"], d["applicant_name"]), (LIEF, "Muster AG"))
        d = f.normalisieren({"applicant_name": "Deutsche Muster GmbH"})  # kein IBAN-Praefix
        self.assertEqual((d["applicant_iban"], d["applicant_name"]), ("", "Deutsche Muster GmbH"))

    def test_vorhandene_und_gvc_iban(self):
        d = f.normalisieren({"applicant_name": "Muster AG", "applicant_iban": LIEF})
        self.assertEqual((d["applicant_iban"], d["applicant_name"]), (LIEF, "Muster AG"))
        d = f.normalisieren({"applicant_name": "Muster AG", "gvc_applicant_iban": LIEF})
        self.assertEqual(d["applicant_iban"], LIEF)

    def test_gegenkonto_spalte(self):
        z = f.zeile({"betrag": Decimal("-5"), "date": date(2026, 11, 2), "applicant_name": f"{LIEF}Muster AG"}, EIGEN)
        self.assertEqual(len(z), len(f.KOPF_NEU))
        self.assertEqual((z[9], z[11]), ("Muster AG", LIEF))


class Historie(unittest.TestCase):
    def lege(self, ordner, name, buchungen):
        Path(ordner, name).write_text(f.csv_text(buchungen, EIGEN), encoding="utf-8")

    def b(self, tag, betrag="-10", zweck="RE 1"):
        return {"betrag": Decimal(betrag), "date": tag, "applicant_name": "Muster AG", "purpose": zweck}

    def test_zusammenfuehren_und_nur_eigene_dateien_wegraeumen(self):
        with tempfile.TemporaryDirectory() as t:
            ordner, alt = Path(t, "bank-export"), Path(t, "bank-export-alt")
            ordner.mkdir()
            self.lege(ordner, "a.csv", [self.b(date(2026, 8, 1)), self.b(date(2026, 11, 20), zweck="ueberholt")])
            self.lege(ordner, "b.csv", [self.b(date(2026, 8, 1)), self.b(date(2026, 9, 1), "-20", "RE 2")])
            Path(ordner, "fremd.csv").write_text("Anderer Kopf;Betrag\n1;2\n", encoding="utf-8")
            Path(ordner, "kaputt.csv").write_bytes(f.csv_text([self.b(date(2026, 8, 5))], EIGEN).encode("utf-8") + "xx;;;;;;;;;;;\n".encode())
            zeilen, dateien = f.historie_lesen(ordner, date(2026, 9, 1))
            self.assertEqual(sorted(dateien), ["a.csv", "b.csv"])
            self.assertEqual(len(zeilen), 1)  # nur 01.08. (einmal, nicht doppelt); 01.09. und 20.11. liegen im neuen Zeitraum
            text = f.csv_text([self.b(date(2026, 11, 25), "-30", "RE 3")], EIGEN, zeilen)
            self.assertEqual([z.split(";")[0] for z in text.splitlines()[1:]], ["25.11.2026", "01.08.2026"])
            f.ablegen(text, ordner, alt, EIGEN, datetime(2026, 11, 26, 7, 0), dateien)
            self.assertEqual(sorted(p.name for p in ordner.iterdir()), sorted(["fremd.csv", "kaputt.csv", f"{EIGEN}_EUR_26-11-2026_0700.csv"]))
            self.assertEqual(sorted(p.name for p in alt.iterdir()), ["a.csv", "b.csv"])

    def test_alter_export_ohne_gegenkonto_spalte_bekommt_iban_aus_buchungstext(self):
        with tempfile.TemporaryDirectory() as t:
            ordner = Path(t)
            alt_zeile = f.zeile(self.lastschrift_iban(), EIGEN)[:11]
            Path(ordner, "alt.csv").write_text("﻿" + ";".join(f.KOPF) + "\n" + ";".join(alt_zeile) + "\n", encoding="utf-8")
            zeilen, _ = f.historie_lesen(ordner, date(2026, 11, 1))
            self.assertEqual(zeilen[0][11], LIEF)

    def lastschrift_iban(self):
        return {"betrag": Decimal("-5"), "date": date(2026, 8, 3), "applicant_name": "Muster AG", "applicant_iban": LIEF}


MT940 = """:20:STARTUMS
:25:10040000/0532013000
:28C:00001/001
:60F:C261118EUR1000,00
:61:2611191119D159,52NDDTNONREF
:86:105?00SEPA-BASISLASTSCHRIFT?10931?20EREF+E2E1?21MREF+M-1?22CRED+DE98ZZZ09999999999?23SVWZ+RE 4711?30COBADEFFXXX?31{iban}?32{name}
:62F:C261119EUR840,48
"""

PRUEFER = """
import fs from 'node:fs';
import { auszugLesen } from './operations/lib/belege-bank.mjs';
import { bankAbgleich } from './operations/lib/zahlung-sammeldatei.mjs';
const [csv, lief] = [process.argv[1], JSON.parse(process.argv[2])];
const { buchungen, nichtLesbar } = auszugLesen(fs.readFileSync(csv));
const offene = [{ schluessel: 'lief', nummer: '4711', brutto: 159.52 }];
const t = bankAbgleich(buchungen, offene, { lief });
console.log(JSON.stringify({ n: buchungen.length, nichtLesbar, treffer: t.size, ueber: [...t.values()].map(x => x.ueber) }));
"""


@unittest.skipUnless(shutil.which("node"), "node fehlt")
class VomMT940ZumAbgleich(unittest.TestCase):
    def abgleich(self, iban, name, lieferant):
        try:
            from fints.utils import mt940_to_array
        except ImportError:
            self.skipTest("python-fints fehlt")
        t = mt940_to_array(MT940.format(iban=iban, name=name))[0]
        text = f.csv_text([f.buchung_aus(t)], EIGEN)
        with tempfile.TemporaryDirectory() as d:
            pfad = Path(d, "x.csv")
            pfad.write_text(text, encoding="utf-8")
            wurzel = Path(__file__).resolve().parent.parent
            r = subprocess.run(["node", "--input-type=module", "-e", PRUEFER, str(pfad), json.dumps(lieferant)],
                               capture_output=True, text=True, cwd=wurzel)
        self.assertEqual(r.returncode, 0, r.stderr)
        return json.loads(r.stdout)

    def test_name_passt_nach_iban_abtrennung(self):
        r = self.abgleich(LIEF, "Musterfirma GmbH", {"name": "Musterfirma GmbH", "iban": ""})
        self.assertEqual((r["n"], r["nichtLesbar"], r["treffer"]), (1, 0, 1))

    def test_nur_iban_passt_trotz_anderem_namen(self):
        r = self.abgleich(LIEF, "Ganz Anderer Name", {"name": "Musterfirma GmbH", "iban": LIEF})
        self.assertEqual(r["treffer"], 1)

    def test_falsche_iban_und_name_kein_treffer(self):
        r = self.abgleich(LIEF, "Ganz Anderer Name", {"name": "Musterfirma GmbH", "iban": "DE89370400440532013000"})
        self.assertEqual(r["treffer"], 0)


if __name__ == "__main__":
    unittest.main()
