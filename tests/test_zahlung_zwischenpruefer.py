"""Zwischenpruefer der Sammeldatei: erfundene Daten, ohne pypdf."""
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "operations" / "scripts"))
import zahlung_zwischenpruefer as z  # noqa: E402

# Erfundene, pruefzifferngueltige IBANs (keine echten Konten)
EIGEN = "DE89370400440532013000"
LIEF = "DE02120300000000202051"
FREMD = "DE02500105170137075030"


def pain(*tx):
    summe = sum(round(b * 100) for _, b, _, _ in tx)
    s = f"{summe // 100}.{summe % 100:02d}"
    teile = "".join(
        f"<CdtTrfTxInf><PmtId><EndToEndId>RE-{n}</EndToEndId></PmtId><Amt><InstdAmt Ccy=\"EUR\">{b:.2f}</InstdAmt></Amt>"
        f"<Cdtr><Nm>Muster Teppich GmbH</Nm></Cdtr><CdtrAcct><Id><IBAN>{i}</IBAN></Id></CdtrAcct><RmtInf><Ustrd>{zw}</Ustrd></RmtInf></CdtTrfTxInf>"
        for n, b, i, zw in tx)
    return (f"<GrpHdr><NbOfTxs>{len(tx)}</NbOfTxs><CtrlSum>{s}</CtrlSum></GrpHdr><PmtInf><NbOfTxs>{len(tx)}</NbOfTxs><CtrlSum>{s}</CtrlSum>"
            f"<DbtrAcct><Id><IBAN>{EIGEN}</IBAN></Id></DbtrAcct>{teile}</PmtInf>")


def beleg(nummer, brutto, text, art="rechnung", schluessel="muster.de", xml=True):
    return {"xml": xml, "schluessel": schluessel, "nummer": nummer, "brutto": brutto, "datum": "2026-11-10", "rechnungsdatum": "2026-11-10", "art": art, "datei": f"{nummer}.pdf", "text": lambda: text}


LIEFERANTEN = {"muster.de": {"name": "Muster Teppich GmbH", "iban": LIEF, "vorlage": {"skontoTage": 10, "skontoProzent": 3, "rechenprobe": True, "datumVor": "Berlin", "bedingungen": "Zahlbar: 10 Tage -3% Skonto 30 Tage Netto"}}, "zieht.de": {"zahlart": "lastschrift"}}


def pruefen(xml, belege, buchungen=(), andere=None):
    return z.datei_pruefen("neu.xml", xml, lieferanten=LIEFERANTEN, belege=belege, buchungen=list(buchungen), andere=andere or {}, heute="2026-11-15")


class Zwischenpruefer(unittest.TestCase):
    def test_saubere_datei_mit_skonto(self):
        f, h = pruefen(pain(("100", 98.0, LIEF, "RE 100 abzgl Skonto 2,00 EUR")), [beleg("100", 100.0, f"innerhalb von 10 Tagen mit 2 % Skonto IBAN {LIEF}")])
        self.assertEqual(f, [])
        self.assertTrue(any("Skonto 2,00" in x for x in h))

    def test_fehler_werden_gefunden(self):
        belege = [beleg("100", 100.0, f"IBAN {LIEF}"), beleg("200", 50.0, "ohne Konto"), beleg("300", 40.0, f"Gutschrift IBAN {LIEF}", art="gutschrift")]
        xml = pain(("100", 90.0, LIEF, "RE 100"), ("200", 50.0, LIEF, "RE 200"), ("300", 40.0, LIEF, "RE 300"), ("999", 10.0, FREMD, "RE 999"))
        f, _ = pruefen(xml, belege, buchungen=[{"datum": "2026-11-12", "betrag": -100.0, "name": "Muster", "ibans": [LIEF], "text": "Rechnung 100"}], andere={"alt.xml": {"200"}})
        text = "\n".join(f)
        self.assertIn("RE 100: Abzug 10,00 EUR nicht als Skonto belegt", text)
        self.assertIn("RE 100: laut Kontoauszug schon bezahlt am 2026-11-12", text)
        self.assertIn("RE 200: IBAN steht nicht auf der Rechnung", text)
        self.assertNotIn("RE 200: steht auch in alt.xml", text)  # alt.xml kennt nur eine Nummer ohne Konto
        self.assertIn("RE 300: Beleg ist eine Gutschrift", text)
        self.assertIn("RE 999: IBAN steht bei keinem eingetragenen Lieferanten", text)

    def test_kopf_und_pruefziffer(self):
        xml = pain(("100", 100.0, LIEF, "RE 100")).replace("<NbOfTxs>1</NbOfTxs>", "<NbOfTxs>2</NbOfTxs>", 1)
        f, _ = pruefen(xml, [beleg("100", 100.0, f"IBAN {LIEF}")])
        self.assertTrue(any("Kopf passt nicht" in x for x in f))
        self.assertFalse(z.iban_gueltig("DE02120300000000202052"))

    def test_nummer_als_eigenes_wort(self):
        self.assertTrue(z.nummer_im("Re 300415KD050", "300415"))
        self.assertFalse(z.nummer_im("Kd 13004151", "300415"))


    def test_codex_runde_1(self):
        # Skonto nur bis zum belegten Satz: 2 % belegt, 5 % abgezogen
        f, _ = pruefen(pain(("100", 95.0, LIEF, "RE 100 abzgl Skonto 5,00 EUR")), [beleg("100", 100.0, f"2 % Skonto IBAN {LIEF}")])
        self.assertTrue(any("nicht als Skonto belegt" in x for x in f))
        # Skontobetrag steht woertlich auf der Rechnung (Lieferant A rechnet auf den Warenanteil)
        f, _ = pruefen(pain(("100", 98.4, LIEF, "RE 100 abzgl Skonto 1,60 EUR")), [beleg("100", 100.0, f"Zahlung bis 23 11 26 2,00 % Skonto 1,60 EUR Zahlung 98,40 EUR IBAN {LIEF}")])
        self.assertEqual(f, [])
        # Zweimal dieselbe Rechnung in einer Datei
        f, _ = pruefen(pain(("100", 100.0, LIEF, "RE 100"), ("100", 100.0, LIEF, "RE 100")), [beleg("100", 100.0, f"IBAN {LIEF}")])
        self.assertTrue(any("zweimal in dieser Datei" in x for x in f))
        # Fremde Abbuchung mit derselben Nummer macht die Rechnung nicht bezahlt
        fremd = {"datum": "2026-11-12", "betrag": -7.0, "name": "Andere Firma", "ibans": [FREMD], "text": "Bestellung 100"}
        f, _ = pruefen(pain(("100", 100.0, LIEF, "RE 100")), [beleg("100", 100.0, f"IBAN {LIEF}")], buchungen=[fremd])
        self.assertFalse(any("schon bezahlt" in x for x in f))
        # Gleiche Nummer bei anderem Konto in anderer Datei sperrt nicht, gleiches Konto sperrt
        f, _ = pruefen(pain(("100", 100.0, LIEF, "RE 100")), [beleg("100", 100.0, f"IBAN {LIEF}")], andere={"a.xml": {(FREMD, "100")}, "b.xml": {(LIEF, "100")}})
        self.assertEqual([x for x in f if "steht auch" in x], ["Muster Teppich GmbH RE 100: steht auch in b.xml"])


    def test_codex_runde_2(self):
        ok = f"Zahlbar innerhalb von 10 Tagen mit 2 % Skonto. IBAN {LIEF}"
        # Betrag „5,00“ steht als Fracht, nicht als Skonto: 5 % bleiben unbelegt
        f, _ = pruefen(pain(("100", 95.0, LIEF, "RE 100 abzgl Skonto 5,00 EUR")), [beleg("100", 100.0, f"Fracht 5,00 EUR {ok}")])
        self.assertTrue(any("nicht als Skonto belegt" in x for x in f))
        # Abgelaufene Skontofrist (Rechnung 10.11., 3 Tage)
        f, _ = pruefen(pain(("100", 98.0, LIEF, "RE 100 abzgl Skonto 2,00 EUR")), [beleg("100", 100.0, f"innerhalb von 3 Tagen mit 2 % Skonto IBAN {LIEF}")])
        self.assertTrue(any("Skontofrist am 2026-11-13 abgelaufen" in x for x in f))
        # Ein gemeinsames Namenswort ohne IBAN ist kein Empfaengernachweis
        andere = {"datum": "2026-11-12", "betrag": -7.0, "name": "Andere Teppich GmbH", "ibans": [], "text": "Rechnung 100"}
        f, _ = pruefen(pain(("100", 100.0, LIEF, "RE 100")), [beleg("100", 100.0, f"IBAN {LIEF}")], buchungen=[andere])
        self.assertFalse(any("schon bezahlt" in x for x in f))
        # Unbekanntes Brutto: nur der Gesamtbetrag zaehlt, nicht der Nettobetrag
        f, _ = pruefen(pain(("100", 84.03, LIEF, "RE 100")), [beleg("100", None, f"Netto 84,03 EUR Gesamtbetrag 100,00 EUR IBAN {LIEF}")])
        self.assertTrue(any("Rechnungswert im Archiv unbekannt" in x for x in f))
        # Rechnung nennt Einzug
        f, _ = pruefen(pain(("100", 100.0, LIEF, "RE 100")), [beleg("100", 100.0, f"Der Betrag wird per Lastschrift eingezogen. IBAN {LIEF}")])
        self.assertTrue(any("Lastschrift" in x for x in f))

    def test_codex_runde_3(self):
        # „2 % Skonto. Fracht 5,00 EUR“: 5,00 ist kein Skontobetrag
        f, _ = pruefen(pain(("100", 95.0, LIEF, "RE 100 abzgl Skonto 5,00 EUR")), [beleg("100", 100.0, f"innerhalb von 10 Tagen mit 2 % Skonto. Fracht 5,00 EUR IBAN {LIEF}")])
        self.assertTrue(any("nicht als Skonto belegt" in x for x in f))
        # Staffel: 4 % nur 3 Tage (bis 13.11.), 2 % 10 Tage; am 15.11. sind 4 % abgelaufen, 2 % gehen
        staffel = f"innerhalb von 3 Tagen mit 4 % Skonto, innerhalb von 10 Tagen mit 2 % Skonto IBAN {LIEF}"
        f, _ = pruefen(pain(("100", 96.0, LIEF, "RE 100 abzgl Skonto 4,00 EUR")), [beleg("100", 100.0, staffel)])
        self.assertTrue(any("abgelaufen" in x for x in f))
        f, _ = pruefen(pain(("100", 98.0, LIEF, "RE 100 abzgl Skonto 2,00 EUR")), [beleg("100", 100.0, staffel)])
        self.assertEqual(f, [])
        # Unbekanntes Brutto: „Gesamtbetrag netto“ zaehlt nicht
        f, _ = pruefen(pain(("100", 84.03, LIEF, "RE 100")), [beleg("100", None, f"Gesamtbetrag netto 84,03 EUR Gesamtbetrag brutto 100,00 EUR IBAN {LIEF}")])
        self.assertTrue(any("Rechnungswert im Archiv unbekannt" in x for x in f))
        # XML-Zahlungsart 59 (Lastschrift) ohne das Wort
        f, _ = pruefen(pain(("100", 100.0, LIEF, "RE 100")), [beleg("100", 100.0, f"<ram:TypeCode>59</ram:TypeCode> IBAN {LIEF}")])
        self.assertTrue(any("Lastschrift" in x for x in f))

    def test_spaltensatz_brutto_aus_netto_und_steuer(self):
        text = f"Gesamt:\nzzgl. 19% MwSt:\nRechnungsbetrag:\n429,81 €\n81,66 €\n511,47 €\nZahlbar: 10 Tage -3% Skonto\n30 Tage\nNetto\nIBAN {LIEF}"
        self.assertEqual(z.brutto_aus_summen(text), 511.47)
        b = {**beleg("115-2026", None, f"Berlin 13. November 2026 {text}", xml=False), "datum": "2026-11-13", "rechnungsdatum": None}
        f, h = pruefen(pain(("115-2026", 496.13, LIEF, "RE 115-2026 abzgl Skonto 15,34 EUR")), [b])
        self.assertEqual(f, [])
        self.assertTrue(any("511.47 aus Netto + MwSt" in x for x in h))

    def test_codex_pr_2303(self):
        # Positionssumme neben dem Gesamt zaehlt nicht
        self.assertIsNone(z.brutto_aus_summen("100,00 19,00 119,00 50,00 169,00"))
        # Halbcent wie im Erzeuger: 123,50 * 19 % = 23,465 -> 23,47
        self.assertEqual(z.brutto_aus_summen("123,50 23,47 146,97"), 146.97)
        # Skonto nur auf den Warenwert: nicht selbst rechnen
        t = f"Rechnungsbetrag 119,00 10 Tage -3% Skonto nur auf den Warenwert IBAN {LIEF}"
        f, _ = pruefen(pain(("100", 115.43, LIEF, "RE 100 abzgl Skonto 3,57 EUR")), [beleg("100", 119.0, t, xml=False)])
        self.assertTrue(any("Teil des Betrags" in x or "wortgleich" in x for x in f))
        # Ohne belegtes Rechnungsdatum keine Skontofrist
        b = {**beleg("100", 100.0, f"10 Tage -2% Skonto IBAN {LIEF}"), "rechnungsdatum": None}
        f, _ = pruefen(pain(("100", 98.0, LIEF, "RE 100 abzgl Skonto 2,00 EUR")), [b])
        self.assertTrue(any("nicht lesbar" in x for x in f))

    def test_codex_pr_2303_runde_2(self):
        self.assertIsNone(z.brutto_aus_summen("100,00 19,00 119,00 Rabatt 11,90 Gesamt 107,10"))
        self.assertEqual(z.rechnungsdatum_aus_text("Rechnungsdatum 20.11.2026 zahlbar bis 23. November 2026", "Berlin"), "2026-11-20")
        self.assertIsNone(z.rechnungsdatum_aus_text("zahlbar bis 23. November 2026", "Berlin"))
        self.assertIsNone(z.rechnungsdatum_aus_text("Rechnungsdatum: 03/11/2026 Berlin 23. November 2026", "Berlin"))
        self.assertEqual(z.rechnungsdatum_aus_text("Berlin 23. November 2026", "Berlin"), "2026-11-23")
        self.assertIsNone(z.rechnungsdatum_aus_text("Berlin 23. November 2026"))  # ohne Vorlage kein Textdatum
        t = f"Rechnungsbetrag 119,00 10 Tage -3% Skonto (Frachtkosten ausgenommen) IBAN {LIEF}"
        f, _ = pruefen(pain(("100", 115.43, LIEF, "RE 100 abzgl Skonto 3,57 EUR")), [beleg("100", 119.0, t, xml=False)])
        self.assertTrue(any("Teil des Betrags" in x or "wortgleich" in x for x in f))

    def test_codex_pr_2303_runde_3(self):
        self.assertIsNone(z.brutto_aus_summen("100,00 19,00 119,00 Abzug 11,90 Gesamt 107,10"))
        self.assertIsNone(z.brutto_aus_summen("100,00 19,00 119,00 −11,90 107,10"))
        self.assertIsNone(z.rechnungsdatum_aus_text("Lieferdatum 23. November 2026", "Berlin"))
        self.assertIsNone(z.rechnungsdatum_aus_text("Berlin 32. November 2026", "Berlin"))
        self.assertEqual(z.rechnungsdatum_aus_text("Rechnungsdatum 20. 11. 2026"), "2026-11-20")
        # Ohne Vorlage keine Rechenprobe
        alt = dict(LIEFERANTEN)
        alt["muster.de"] = {"name": "Muster Teppich GmbH", "iban": LIEF}
        text = f"Berlin 13. November 2026 429,81 € 81,66 € 511,47 € IBAN {LIEF}"
        f, _ = z.datei_pruefen("neu.xml", pain(("115", 511.47, LIEF, "RE 115")), lieferanten=alt, belege=[{**beleg("115", None, text), "rechnungsdatum": None}], buchungen=[], andere={}, heute="2026-11-15")
        self.assertTrue(any("unbekannt" in x for x in f))

    def test_codex_pr_2306(self):
        self.assertIsNone(z.rechnungsdatum_aus_text("Zahlbar bis\n23. November 2026", "Berlin"))
        self.assertIsNone(z.brutto_aus_summen("100,00 19,00 Rechnungsbetrag 119,00 Zahlbetrag 107,10"))
        t = f"Berlin 13. November 2026\nRechnungsbetrag 119,00 10 Tage -3% Skonto\nauf den Materialwert IBAN {LIEF}"
        f, _ = pruefen(pain(("100", 115.43, LIEF, "RE 100 abzgl Skonto 3,57 EUR")), [{**beleg("100", 119.0, t, xml=False), "rechnungsdatum": None}])
        self.assertTrue(any("Teil des Betrags" in x or "wortgleich" in x for x in f))

    def test_codex_pr_2306_runde_2(self):
        self.assertIsNone(z.brutto_aus_summen("100,00- 19,00- 119,00-"))
        ok = f"Berlin 13. November 2026\nRechnungsbetrag 119,00 Zahlbar: 10 Tage -3% Skonto 30 Tage Netto IBAN {LIEF}"
        f, _ = pruefen(pain(("100", 115.43, LIEF, "RE 100 abzgl Skonto 3,57 EUR")), [{**beleg("100", 119.0, ok, xml=False), "rechnungsdatum": None}])
        self.assertEqual(f, [])
        fort = ok.replace("Skonto 30", "Skonto\nauf den Nettobetrag\n30")
        f, _ = pruefen(pain(("100", 115.43, LIEF, "RE 100 abzgl Skonto 3,57 EUR")), [{**beleg("100", 119.0, fort, xml=False), "rechnungsdatum": None}])
        self.assertTrue(any("wortgleich" in x for x in f))
        zwei = ok + " Zahlbetrag 107,10"
        f, _ = pruefen(pain(("100", 115.43, LIEF, "RE 100 abzgl Skonto 3,57 EUR")), [{**beleg("100", 119.0, zwei, xml=False), "rechnungsdatum": None}])
        self.assertTrue(any("widerspruechliche" in x for x in f))

    def test_xml_mit_fracht_skonto_nur_auf_ware(self):
        # XRechnung mit Frachtzuschlag: der Erzeuger zieht 4 % nur vom Warenanteil ab (1,54 statt 2,86) – das ist kein Fehler
        summen = "<ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:LineTotalAmount>32.26</ram:LineTotalAmount><ram:ChargeTotalAmount>27.85</ram:ChargeTotalAmount><ram:TaxBasisTotalAmount>60.11</ram:TaxBasisTotalAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>"
        t = f"{summen} #SKONTO#TAGE=10#PROZENT=04.00# Frachtzuschlag 27,85 IBAN {LIEF}"
        f, _ = pruefen(pain(("100", 69.99, LIEF, "RE 100 abzgl Skonto 1,54 EUR")), [beleg("100", 71.53, t)])
        self.assertEqual(f, [])
        # 4 % auf den ganzen Betrag (2,86) ist mehr als auf den Warenanteil erlaubt
        f, _ = pruefen(pain(("100", 68.67, LIEF, "RE 100 abzgl Skonto 2,86 EUR")), [beleg("100", 71.53, t)])
        self.assertTrue(any("nicht als Skonto belegt" in x for x in f))

    def test_xml_skontobasis_codex_2307(self):
        self.assertEqual(z.skonto_basis("#SKONTO#TAGE=10#PROZENT=04.00#BASISBETRAG=38.40#", 7153), 3840)
        unstimmig = "<ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:LineTotalAmount>32.26</ram:LineTotalAmount><ram:ChargeTotalAmount>27.85</ram:ChargeTotalAmount><ram:TaxBasisTotalAmount>70.00</ram:TaxBasisTotalAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>"
        self.assertEqual(z.skonto_basis(unstimmig, 7153), 0)
        f, _ = pruefen(pain(("100", 69.99, LIEF, "RE 100 abzgl Skonto 1,54 EUR")), [beleg("100", 71.53, f"{unstimmig} #SKONTO#TAGE=10#PROZENT=04.00# IBAN {LIEF}")])
        self.assertTrue(any("nicht als Skonto belegt" in x for x in f))
        # anderer Namensraum-Praefix und Attribute (Codex Runde 3); Basis 0 sperrt auch 1 Cent
        anders = '<x:SpecifiedTradeSettlementHeaderMonetarySummation a="1"><x:LineTotalAmount>38.40</x:LineTotalAmount><x:ChargeTotalAmount currencyID="EUR">21.71</x:ChargeTotalAmount><x:TaxBasisTotalAmount>60.11</x:TaxBasisTotalAmount></x:SpecifiedTradeSettlementHeaderMonetarySummation>'
        self.assertEqual(z.skonto_basis(anders, 7153), round(7153 * 38.40 / 60.11))
        self.assertEqual(z.skonto_pruefen("2 % Skonto", "2026-11-20", 1, 0, "2026-11-21")[0], "Skontobasis ungeklaert: der Erzeuger zahlt voll")

    def test_bankexport_mit_spalte_iban(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            Path(d, "a.csv").write_text(f"Buchungstag;Beguenstigter;IBAN;Verwendungszweck;Betrag\n12.11.2026;Muster Teppich GmbH;{LIEF};RE 100;-100,00\n", "utf-8")
            b = z.bank_lesen(d)
        self.assertEqual((b[0]["name"], b[0]["ibans"]), ("Muster Teppich GmbH", [LIEF]))
        f, _ = pruefen(pain(("100", 100.0, LIEF, "RE 100")), [beleg("100", 100.0, f"IBAN {LIEF}")], buchungen=b)
        self.assertTrue(any("schon bezahlt am 2026-11-12" in x for x in f))


    def test_entschieden_ersetzt_nur_skonto_und_fehlende_pdf_iban(self):
        text = "RECHNUNG NR:700999 USt-IdNr: DE123456789 Gesamt 148,90 EUR Zahlung bis 23.12.26 2,00 % Skonto 2,98 EUR Zahlung 145,92 EUR"
        b = beleg("700999", 148.90, text, xml=False)
        xml = pain(("700999", 145.92, LIEF, "RE 700999 abzgl Skonto 2,98 EUR"))
        ent = {"700999.pdf": {"nummer": "700999", "brutto": 148.90, "zahlbetrag": 145.92, "bis": "2026-12-23"}}
        ohne, _ = pruefen(xml, [b])
        self.assertTrue(any("IBAN steht nicht auf der Rechnung" in x for x in ohne))
        f, h = z.datei_pruefen("neu.xml", xml, lieferanten=LIEFERANTEN, belege=[b], buchungen=[], andere={}, heute="2026-12-18", entschieden=ent)
        self.assertEqual(f, [])
        self.assertTrue(any("vom Inhaber entschieden" in x for x in h))
        # Betrag fehlt im Archiv: genau ein beschrifteter Gesamtbetrag im PDF
        f, _ = z.datei_pruefen("neu.xml", xml, lieferanten=LIEFERANTEN, belege=[{**beleg("700999", None, text.replace("Gesamt 148,90", "Gesamtbetrag 148,90"), xml=False), "brutto": None}], buchungen=[], andere={}, heute="2026-12-18", entschieden=ent)
        self.assertEqual(f, [])
        # Andere IBAN im PDF, Frist vorbei, anderer Betrag: weiter Fehler
        umbruch = "\n".join(FREMD[i:i + 4] for i in range(0, len(FREMD), 4))
        for text2, heute, e2 in ((text + f" IBAN {FREMD}", "2026-12-18", ent), (text + f" Konto\n{umbruch}", "2026-12-18", ent), (text + f" DE123456789\nBank {FREMD}", "2026-12-18", ent), (text, "2026-12-24", ent),
                                 (text, "2026-12-18", {"700999.pdf": {**ent["700999.pdf"], "brutto": 148.0}})):
            f, _ = z.datei_pruefen("neu.xml", xml, lieferanten=LIEFERANTEN, belege=[beleg("700999", 148.90, text2, xml=False)], buchungen=[], andere={}, heute=heute, entschieden=e2)
            self.assertNotEqual(f, [], (text2, heute))


    def test_entschieden_bei_xml_mit_unlesbarem_skonto(self):
        b = beleg("700005", 80.0, f"Zahlbar nach Vereinbarung, 2 % Skonto möglich IBAN {LIEF}")
        xml = pain(("700005", 78.4, LIEF, "RE 700005 Kd 4711 abzgl Skonto 1,60 EUR"))
        ohne, _ = pruefen(xml, [b])
        self.assertTrue(any("nicht als Skonto belegt" in x for x in ohne))
        f, h = z.datei_pruefen("neu.xml", xml, lieferanten=LIEFERANTEN, belege=[b], buchungen=[], andere={}, heute="2026-11-12",
                               entschieden={"700005.pdf": {"nummer": "700005", "brutto": 80, "zahlbetrag": 78.4, "bis": "2026-11-13"}})
        self.assertEqual(f, [])
        self.assertTrue(any("Skonto 1,60 EUR vom Inhaber entschieden" in x for x in h))
        # Betrag fehlt im Archiv: aus der XML (genau ein Gesamtbetrag)
        b2 = {**beleg("700005", None, f"<ram:GrandTotalAmount>80.00</ram:GrandTotalAmount> Zahlbar nach Vereinbarung, 2 % Skonto möglich IBAN {LIEF}"), "brutto": None}
        f, _ = z.datei_pruefen("neu.xml", xml, lieferanten=LIEFERANTEN, belege=[b2], buchungen=[], andere={}, heute="2026-11-12",
                               entschieden={"700005.pdf": {"nummer": "700005", "brutto": 80, "zahlbetrag": 78.4, "bis": "2026-11-13"}})
        self.assertEqual(f, [])
        # Fremde IBAN in der Datei: Entscheidung hilft nicht
        f, _ = z.datei_pruefen("neu.xml", pain(("700005", 78.4, FREMD, "RE 700005 abzgl Skonto 1,60 EUR")), lieferanten=LIEFERANTEN, belege=[b], buchungen=[], andere={}, heute="2026-11-12",
                               entschieden={"700005.pdf": {"nummer": "700005", "brutto": 80, "zahlbetrag": 78.4, "bis": "2026-11-13"}})
        self.assertNotEqual(f, [])

    def test_fracht_im_gesamt_umgekehrte_stufe_und_datumzeile_s03_1(self):
        # Wie zahlung-sammeldatei.test.mjs („2% Skonto innerhalb 8 Tagen“, Fracht als Position, Datum TT-MM-JJJJ); Daten erfunden.
        text = ("Rechnung | 990001234Muster BV\nVST 2% Skonto innerhalb 8 Tagen, 30 Tagen netoZahlungsbedingung\n:\nKundenservice      :     Muster       Datum         :     09-12-2026\n"
                "Rechnung : 990001234      Fälligkeitsdatum   :  08-01-2027\nWährung EUR:\n 30,10  269,40m2 14  8,95Muster 10-01\n AddTransport Frachtkosten 1 28,00 1,00 28,00Stück\n"
                "Bite beachten Sie: Das oben genannte Datum entspricht dem Versanddatum. Das voraussichtliche Lieferdatum ist der 14.12.2026\nGesamt  297,40\nMwSt 0,00%  0,00\n"
                f"Total inkl Mwst € 297,40\nIBAN: {LIEF}")
        vorlage = {"skontoTage": 8, "skontoProzent": 2, "datumZeile": "Datum", "frachtImGesamt": True, "bedingungen": "2% Skonto innerhalb 8 Tagen, 30 Tagen neto"}
        xml = pain(("990001234", 291.45, LIEF, "RE 990001234 abzgl Skonto 5,95 EUR"))

        def pruef(t, v=vorlage, heute="2026-12-15"):
            lief = {"nl.example": {"name": "Muster BV", "iban": LIEF, **({"vorlage": v} if v else {})}}
            b = {"xml": False, "schluessel": "nl.example", "nummer": "990001234", "brutto": 297.4, "datum": "2026-12-09", "rechnungsdatum": None, "art": "rechnung", "datei": "990001234.pdf", "text": lambda: t}
            return z.datei_pruefen("neu.xml", xml, lieferanten=lief, belege=[b], buchungen=[], andere={}, heute=heute)

        self.assertEqual(z.zeilen_datum(text, "Datum"), "2026-12-09")
        f, h = pruef(text)
        self.assertEqual(f, [])
        self.assertTrue(any("Skonto 5,95 EUR" in x and "Frist 2026-12-17" in x for x in h), h)
        # Frist vorbei, ohne Freigabe der Fracht, ohne Vorlage: weiter gesperrt
        self.assertNotEqual(pruef(text, heute="2026-12-18")[0], [])
        self.assertNotEqual(pruef(text, {**vorlage, "frachtImGesamt": False})[0], [])
        self.assertNotEqual(pruef(text, None)[0], [])
        # Gegenbeispiele wie im Erzeuger: Datum unlesbar oder mehrdeutig, andere Stufe, Einschraenkung der Fracht
        for t in (text.replace("09-12-2026", "9.12.26"), f"{text}\nDatum : 10-12-2026", re.sub(r"Datum( +):( +)09-12-2026", r"Datum\1:\2", text),
                  text.replace("2% Skonto innerhalb 8", "3% Skonto innerhalb 8"), f"{text}\nSkonto nicht auf Frachtkosten",
                  text.replace("Frachtkosten 1 28,00", "Frachtkosten (ohne Skonto) 1 28,00"), text.replace("Frachtkosten 1 28,00", "Frachtkosten ohne Abzug 1 28,00"),
                  f"{text}\nzzgl. Fracht", f"Rechnungsdatum: 03/11/2026\n{text}", f"{text}\nDatum : 9.12.26", f"Belegdatum: 03/11/2026\n{text}", f"Belegdatum 03/11/2026\n{text}",
                  f"{text}\nFrachtkosten sind in voller Höhe zu zahlen.", f"{text}\nVersandkosten 12,00",
                  f"{text}\nFrachtkosten sind auch bei Zahlung innerhalb der vereinbarten Zahlungsfrist ohne Abzug zu zahlen."):
            self.assertNotEqual(pruef(t)[0], [], t)


if __name__ == "__main__":
    unittest.main()
