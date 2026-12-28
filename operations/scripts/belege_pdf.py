#!/usr/bin/env python3
"""PDF-Helfer des Rechnungs-Archivs (npm run belege:monat). Braucht pypdf: ~/.venvs/analyse.

  belege_pdf.py analyse   PDF auf stdin -> JSON: Seiten, Text, eingebettete Dateien (base64)
  belege_pdf.py seiten    Pfad -> Seitenzahl
  belege_pdf.py fuegen    Plan-JSON auf stdin ({"ausgabe", "teile": [{"pfad", "titel"}]})
                          -> eine Datei mit Lesezeichen, schreibt erst ganz zum Schluss.
                          Optional "stempel": PDF mit je einer Stempelseite und je Teil "stempelSeite"
                          (0-basiert): diese Seite kommt oben rechts auf jede Seite des Teils.
                          Optional "beidseitig": Leerseite vor jedem Teil, der sonst auf einer
                          Rueckseite beginnen wuerde (ausser Teile mit "anschliessen").

Die PDFs kommen aus fremden Mails: gelesen wird nur (Text, Struktur), ausgefuehrt wird nichts.
"""
import base64
import io
import json
import os
import re
import sys

from pypdf import PdfReader, PdfWriter, Transformation

TEXT_MAX = 400_000


def oeffnen(quelle):
    reader = PdfReader(quelle)
    if reader.is_encrypted:
        # Viele Rechnungen sind nur gegen Aendern geschuetzt: leeres Passwort reicht zum Lesen.
        if not reader.decrypt(""):
            raise ValueError("verschluesselt")
    return reader


def eingebettete_dateien(reader):
    gefunden = []
    try:
        anhaenge = reader.attachments
        for name in anhaenge:
            for inhalt in anhaenge[name]:
                gefunden.append({"name": str(name), "inhalt": base64.b64encode(inhalt).decode("ascii")})
    except Exception as fehler:  # kaputter Namensbaum: Beleg bleibt lesbar, Hinweis genuegt
        return gefunden, f"Anhaenge im PDF nicht lesbar: {type(fehler).__name__}"
    return gefunden, None


def analyse(daten):
    try:
        reader = oeffnen(io.BytesIO(daten))
    except Exception as fehler:
        art = "verschluesselt" if "verschluesselt" in str(fehler) else type(fehler).__name__
        return {"lesbar": False, "fehler": art, "seiten": 0, "text": "", "eingebettet": []}
    teile = []
    laenge = 0
    for seite in reader.pages:
        try:
            stueck = seite.extract_text(extraction_mode="layout") or ""
        except Exception:
            stueck = ""
        # Manche Belege (Sammelrechnungen mit Vorgangsbloecken) liefern im Layout-Modus nur den Briefkopf oder
        # nichts: dann gilt der einfache Text, wenn er deutlich mehr enthaelt.
        if len(stueck.strip()) < 400:
            try:
                einfach = seite.extract_text() or ""
            except Exception:
                einfach = ""
            if len(einfach.strip()) > 2 * len(stueck.strip()):
                stueck = einfach
        teile.append(stueck)
        laenge += len(stueck)
        if laenge > TEXT_MAX:
            break
    eingebettet, hinweis = eingebettete_dateien(reader)
    return {
        "lesbar": True,
        "seiten": len(reader.pages),
        "text": "\n".join(teile)[:TEXT_MAX],
        "eingebettet": eingebettet,
        "hinweis": hinweis,
    }


AGB_SEITE = re.compile(r"gesch(ae|ä)ftsbedingungen|verkaufsbedingungen|lieferbedingungen|lieferungs- und zahlungsbedingungen|voorwaarden|conditions g(e|é)n(e|é)rales|terms and conditions|widerrufsbelehrung|datenschutzhinweis|merkblatt", re.I)
BETRAG = re.compile(r"\d[,.]\d{2}(?![\d.])|[€$£]\s?\d")  # 12,34 oder 12.34 / €17,991.94


def seite_noetig(seite):
    """Folgeseite einer Rechnung drucken? Nein bei AGB/Merkblatt ohne Rechnungsposten, bei kurzen
    Seiten ohne Betrag (Wiederholung von Datum und Beleg) und bei leeren Seiten ohne Bild."""
    try:
        text = seite.extract_text() or ""
    except Exception:
        return True
    rein = " ".join(text.split())
    if not rein:
        res = seite.get("/Resources") or {}
        try:
            return bool(res.get("/XObject"))
        except Exception:
            return True
    if AGB_SEITE.search(rein) and (len(rein) > 2500 or not BETRAG.search(rein)):
        return False
    if len(rein) < 600 and not BETRAG.search(rein):
        return False
    return True


def stempeln(seite, marke):
    """Stempel (kleine Seite) in die obere rechte Ecke der sichtbaren Seite legen."""
    if seite.rotation:
        seite.transfer_rotation_to_content()
    box = seite.cropbox
    mw, mh = float(marke.mediabox.width), float(marke.mediabox.height)
    seite.merge_transformed_page(marke, Transformation().translate(tx=float(box.right) - mw, ty=float(box.top) - mh))


AUSZUG_BETRAG = re.compile(r"\d{1,3}(?:\.\d{3})*,\d{2}-?")


def auszug(pfad):
    """Kontoauszug-PDF seitenweise: Layout-Text und die Hoehe (y, von unten) jedes Betrags in Leserichtung."""
    reader = oeffnen(pfad)
    seiten = []
    for seite in reader.pages:
        treffer = []

        def sammeln(text, cm, tm, _font, _groesse):
            for m in AUSZUG_BETRAG.finditer(text or ""):
                y = cm[1] * tm[4] + cm[3] * tm[5] + cm[5]
                x = cm[0] * tm[4] + cm[2] * tm[5] + cm[4]
                treffer.append({"text": m.group(0), "x": round(x, 1), "y": round(y, 1)})

        seite.extract_text(visitor_text=sammeln)
        treffer.sort(key=lambda t: (-t["y"], t["x"]))
        box = seite.cropbox
        seiten.append({
            "text": seite.extract_text(extraction_mode="layout") or "",
            "breite": float(box.width), "hoehe": float(box.height),
            "unten": float(box.bottom), "links": float(box.left),
            "betraege": treffer,
        })
    return {"seiten": seiten}


def fuegen(plan):
    writer = PdfWriter()
    seiten = []
    fehler = []
    stempel = PdfReader(plan["stempel"]) if plan.get("stempel") else None
    weggelassen = 0
    for teil in plan["teile"]:
        start = len(writer.pages)
        try:
            reader = oeffnen(teil["pfad"])
            # Beidseitiger Druck: jeder Teil beginnt auf einem neuen Blatt (Vorderseite); "anschliessen"
            # (Folgeseite desselben Kontoauszugs) darf auf die Rueckseite.
            if plan.get("beidseitig") and not teil.get("anschliessen") and len(writer.pages) % 2 == 1:
                letzte = writer.pages[-1]
                writer.add_blank_page(width=float(letzte.mediabox.width), height=float(letzte.mediabox.height))
                start = len(writer.pages)
            for nr, seite in enumerate(reader.pages):
                if teil.get("seite") is not None and nr != teil["seite"]:
                    continue
                if teil.get("filtern") and nr > 0 and not seite_noetig(seite):
                    weggelassen += 1
                    continue
                neu = writer.add_page(seite)
                if teil.get("ueberlagerung"):
                    stempeln(neu, PdfReader(teil["ueberlagerung"]).pages[0])
                if stempel is not None and teil.get("stempelSeite") is not None:
                    stempeln(neu, stempel.pages[teil["stempelSeite"]])
        except Exception as e:
            fehler.append({"pfad": teil["pfad"], "fehler": type(e).__name__})
            continue
        if teil.get("titel"):
            writer.add_outline_item(teil["titel"], start)
        seiten.append({"pfad": teil["pfad"], "start": start + 1, "seiten": len(writer.pages) - start})
    # Erst vollstaendig in eine Nachbardatei, dann umbenennen: nie ein halbes Druck-PDF.
    ziel = plan["ausgabe"]
    temp = f"{ziel}.{os.getpid()}.tmp"
    with open(temp, "wb") as datei:
        writer.write(datei)
    os.replace(temp, ziel)
    return {"seiten": len(writer.pages), "teile": seiten, "fehler": fehler, "weggelassen": weggelassen}


def main():
    befehl = sys.argv[1] if len(sys.argv) > 1 else ""
    if befehl == "analyse":
        print(json.dumps(analyse(sys.stdin.buffer.read())))
    elif befehl == "seiten":
        print(json.dumps({"seiten": len(oeffnen(sys.argv[2]).pages)}))
    elif befehl == "auszug":
        print(json.dumps(auszug(sys.argv[2])))
    elif befehl == "gefiltert":
        r = oeffnen(sys.argv[2])
        print(json.dumps({"seiten": 1 + sum(1 for s in r.pages[1:] if seite_noetig(s)) if r.pages else 0}))
    elif befehl == "fuegen":
        print(json.dumps(fuegen(json.load(sys.stdin))))
    else:
        sys.exit("Befehl fehlt: analyse | seiten | fuegen")


if __name__ == "__main__":
    main()
