#!/usr/bin/env python3
"""Kontoumsaetze des Geschaeftskontos per FinTS 3.0 (PIN/TAN) NUR LESEN und als CSV im Format des
Banking-Exports ablegen, damit Sammeldatei und Zwischenpruefer ohne Handexport aktuell sind.

Aufruf (venv mit python-fints):
  ~/.venvs/analyse/bin/python operations/scripts/bank_fints_abruf.py            # Dienst: Freigabe noetig -> Abbruch
  ~/.venvs/analyse/bin/python operations/scripts/bank_fints_abruf.py --warten 300  # im Terminal: auf App-Freigabe warten

Zugangsdaten nur im macOS-Schluesselbund, Dienst "tp-fints-commerzbank", je ein Eintrag:
  Konto "anmeldename" (Teilnehmernummer), "pin", optional "produkt" (Produkt-Registrierungsnummer der DK).
Das Skript gibt sie nie aus. Nach einer abgelehnten PIN legt es zahlungen/fints-pin-falsch an und
versucht es nicht erneut (Sperre nach Fehlversuchen), bis die Datei geloescht ist.

Ausgabe: $TP_PRIVAT_DIR/laden-entlastung-2026-11/bank-export/<IBAN>_EUR_<TT-MM-JJJJ>_<HHMM>.csv,
aeltere Exporte im selben Format werden zusammengefuehrt: ihre Buchungen vor dem Abrufzeitraum
bleiben in der neuen Datei erhalten, die Dateien wandern danach nach bank-export-alt/. Dateien in einem anderen
Format (Handexport mit anderen Spalten, CAMT, PDF) bleiben unberuehrt im Ordner liegen.
Exit: 0 gut, 2 Freigabe in der photoTAN-App noetig, 3 Zugangsdaten fehlen/PIN gesperrt, 1 sonstiger Fehler.
"""
import argparse
import csv
import io
import json
import os
import re
import subprocess
import sys
import time
from datetime import date, datetime, timedelta
from decimal import Decimal
from pathlib import Path

BLZ = "10040000"
SERVER = "https://fints.commerzbank.de/fints"
SCHLUESSELBUND = "tp-fints-commerzbank"
KOPF = ["Buchungstag", "Wertstellung", "Umsatzart", "Buchungstext", "Betrag", "Währung", "IBAN Kontoinhaber",
        "Kategorie", "Sender", "Empfänger", "Verwendungszweck"]
# Zusatzspalte am Ende: IBAN des Gegenkontos (der Leser des Zahlungsabgleichs findet sie an "IBAN" im Spaltennamen;
# "IBAN Kontoinhaber" ist dort das eigene Konto und zaehlt nicht).
KOPF_NEU = KOPF + ["IBAN Gegenkonto"]
IBAN_MUSTER = re.compile(r"\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b")
# Lesesperre: nur diese Segmente duerfen zur Bank. Ueberweisung (HKCCS/HKCCM/HKIPZ), Lastschrift (HKDSE ...),
# Dauerauftrag (HKCDE ...) und alles andere bricht ab, bevor etwas gesendet wird.
ERLAUBT = {"HKIDN", "HKVVB", "HKSYN", "HKEND", "HKTAN", "HKTAB", "HKSPA", "HKKAZ", "HKCAZ", "HKSAL"}
GVC_LASTSCHRIFT = {"104", "105", "107", "108", "109"}
GVC_DAUERAUFTRAG = {"117", "152"}


class FreigabeNoetig(Exception):
    pass


class Zugang(Exception):
    pass


def segmente_pruefen(segmente):
    """Wirft, sobald ein Segment kein reines Abfragesegment ist."""
    for s in segmente:
        typ = getattr(getattr(s, "header", None), "type", None)
        if typ not in ERLAUBT:
            raise PermissionError(f"Lesesperre: Segment {typ!r} ist kein Abfragesegment, nichts gesendet")


def betrag_text(wert):
    """Decimal -> deutsches Format mit Komma ("-159,52")."""
    return f"{Decimal(wert):.2f}".replace(".", ",")


def umsatzart(d):
    gvc = str(d.get("transaction_code") or "")
    text = f"{d.get('posting_text') or ''}".lower()
    if "echtzeit" in text or "instant" in text:
        return "Überweisung (Echtzeit)"
    if gvc in GVC_LASTSCHRIFT or "lastschrift" in text:
        return "Lastschrift"
    if gvc in GVC_DAUERAUFTRAG or "dauerauftrag" in text:
        return "Dauerauftrag"
    if gvc.startswith("8") or "entgelt" in text or "abschluss" in text or "zins" in text:
        return "Zinsen/Entgelte"
    return "Überweisung"


def iban_gueltig(text):
    t = str(text or "").replace(" ", "").upper()
    if not re.fullmatch(r"[A-Z]{2}\d{2}[A-Z0-9]{11,30}", t):
        return False
    return int("".join(str(int(c, 36)) for c in t[4:] + t[:4])) % 97 == 1


def normalisieren(d):
    """mt-940 5.1.x haengt das Gegenkonto (?31) an den Namen und liefert keine applicant_iban: \"DE02...Muster GmbH\".
    Hier wieder trennen. Quellen der IBAN in dieser Reihenfolge: applicant_iban, vorangestellte IBAN im Namen,
    IBAN-Feld im Verwendungszweck (gvc_applicant_iban). Ergebnis: Kopie mit sauberem Namen und applicant_iban."""
    d = dict(d)
    name = " ".join(str(d.get("applicant_name") or "").split())
    iban = str(d.get("applicant_iban") or "").replace(" ", "").upper()
    if not iban:
        roh = name.replace(" ", "").upper()
        # IBAN-Laengen sind je Land verschieden: den Praefix nehmen, dessen Pruefsumme stimmt (laengster zuerst).
        for n in range(34, 14, -1):
            if iban_gueltig(roh[:n]):
                iban = roh[:n]
                # Name ohne die vorangestellte IBAN (mit oder ohne Leerzeichen darin).
                rest, zaehler = name, 0
                for i, c in enumerate(name):
                    if c != " ":
                        zaehler += 1
                    if zaehler == n:
                        rest = name[i + 1:]
                        break
                name = rest.strip()
                break
    if not iban:
        kandidat = str(d.get("gvc_applicant_iban") or "").replace(" ", "").upper()
        if iban_gueltig(kandidat):
            iban = kandidat
    d["applicant_name"] = name
    d["applicant_iban"] = iban
    return d


def buchung_aus(t):
    """Eine Transaktion aus python-fints (mt940 oder fints-Modell) zur Buchung, die zeile() versteht."""
    d = dict(t.data)
    d["betrag"] = d["amount"].amount
    d["currency"] = getattr(d["amount"], "currency", None) or d.get("currency")
    return normalisieren(d)


def zeile(d, iban_eigen):
    """Eine Buchung (Werte aus python-fints/mt940, schon als Python-Typen) zu einer Exportzeile."""
    d = normalisieren(d)
    betrag = Decimal(d["betrag"])
    name = d["applicant_name"]
    zweck = " ".join(str(d.get("purpose") or "").split())
    teile = [name, zweck]
    for marke, schluessel in (("End-to-End-Ref.:", "end_to_end_reference"), ("Mandatsref:", "additional_position_reference"),
                              ("Gläubiger-ID:", "applicant_creditor_id"), ("IBAN:", "applicant_iban"), ("BIC:", "applicant_bin")):
        wert = str(d.get(schluessel) or "").strip()
        if wert and wert.upper() != "NOTPROVIDED":
            teile.append(f"{marke} {wert}")
    buchung = d.get("entry_date") or d["date"]
    return [buchung.strftime("%d.%m.%Y"), d["date"].strftime("%d.%m.%Y"), umsatzart(d), " ".join(t for t in teile if t),
            betrag_text(betrag), d.get("currency") or "EUR", iban_eigen, "",
            name if betrag > 0 else "", name if betrag <= 0 else "", zweck, d["applicant_iban"]]


def tag_von(text):
    try:
        t, m, j = str(text).split(".")
        return date(int(j), int(m), int(t))
    except ValueError:
        return None


def historie_lesen(ordner, von):
    """Buchungen aelterer Exporte im eigenen Format, die VOR dem neuen Abrufzeitraum liegen.
    Rueckgabe: (Zeilen, Dateinamen der vollstaendig uebernommenen Exporte). Nur Dateien mit unserem Spaltenkopf
    (die ersten elf Spalten wie KOPF) zaehlen; alles andere bleibt unangetastet im Ordner. Eine Buchung zaehlt so
    oft, wie sie in einer einzelnen Datei vorkommt (wie der Leser beim Zusammenfuehren ueberlappender Exporte)."""
    zeilen, dateien, genommen = [], [], {}
    if not ordner.is_dir():
        return zeilen, dateien
    for p in sorted(ordner.glob("*.csv")):
        try:
            text = p.read_bytes().decode("utf-8-sig")
            alle = list(csv.reader(io.StringIO(text), delimiter=";"))
        except (UnicodeDecodeError, csv.Error, OSError):
            continue
        if not alle or alle[0][:len(KOPF)] != KOPF or len(alle[0]) not in (len(KOPF), len(KOPF_NEU)):
            continue
        gelesen, ok = [], True
        for z in alle[1:]:
            if not z:
                continue
            z = (z + [""] * len(KOPF_NEU))[:len(KOPF_NEU)]
            if tag_von(z[0]) is None:
                ok = False  # unlesbare Zeile: Datei nicht zusammenfuehren, sie bleibt liegen
                break
            gelesen.append(z)
        if not ok:
            continue
        hier = {}
        for z in gelesen:
            if tag_von(z[0]) >= von:
                continue
            if not z[11]:
                m = IBAN_MUSTER.findall(z[3])
                z[11] = next((i for i in m if iban_gueltig(i) and i != z[6]), "")
            k = tuple(z)
            hier[k] = hier.get(k, 0) + 1
            if hier[k] > genommen.get(k, 0):
                genommen[k] = hier[k]
                zeilen.append(z)
        dateien.append(p.name)
    return zeilen, dateien


def csv_text(buchungen, iban_eigen, historie=()):
    """Neueste zuerst wie der Banking-Export, UTF-8 mit BOM, Semikolon. `historie`: fertige Zeilen aelterer Exporte."""
    puffer = io.StringIO()
    w = csv.writer(puffer, delimiter=";", lineterminator="\n")
    w.writerow(KOPF_NEU)
    zeilen = [zeile(d, iban_eigen) for d in buchungen] + [list(z) for z in historie]
    for z in sorted(zeilen, key=lambda z: tag_von(z[0]) or date.min, reverse=True):
        w.writerow(z)
    return "﻿" + puffer.getvalue()


def ablegen(text, ordner, alt, iban, jetzt, verschieben=None):
    """Neue Datei atomar schreiben, danach die zusammengefuehrten Exporte (`verschieben`, sonst alle anderen) nach alt/
    verschieben (nie ueberschreiben)."""
    ordner.mkdir(parents=True, exist_ok=True)
    alt.mkdir(parents=True, exist_ok=True)
    name = f"{iban}_EUR_{jetzt:%d-%m-%Y_%H%M}.csv"
    temp = ordner / f".{name}.{os.getpid()}.tmp"
    temp.write_text(text, encoding="utf-8")
    os.chmod(temp, 0o600)
    os.replace(temp, ordner / name)
    for p in sorted(ordner.iterdir()):
        if p.name == name or p.name.startswith(".") or (verschieben is not None and p.name not in verschieben):
            continue
        ziel = alt / p.name
        n = 1
        while ziel.exists():
            ziel = alt / f"{p.stem}-{n}{p.suffix}"
            n += 1
        p.rename(ziel)
    return ordner / name


def geheim(konto):
    r = subprocess.run(["/usr/bin/security", "find-generic-password", "-s", SCHLUESSELBUND, "-a", konto, "-w"],
                       capture_output=True, text=True)
    if r.returncode != 0 or not r.stdout.strip():
        raise Zugang(f"Schlüsselbund-Eintrag fehlt: Dienst {SCHLUESSELBUND}, Konto {konto}")
    return r.stdout.rstrip("\n")


def freigeben(client, antwort, warten):
    """Decoupled (photoTAN-App): bis `warten` Sekunden auf die Freigabe pollen, sonst Abbruch."""
    from fints.client import NeedTANResponse
    ende = time.monotonic() + warten
    if isinstance(antwort, NeedTANResponse):
        if not antwort.decoupled:
            # shortcut: nur App-Freigabe (decoupled); eine einzutippende TAN braucht einen Dialog, erst bauen, falls die Bank sie verlangt.
            raise FreigabeNoetig("Die Bank verlangt eine TAN zum Eintippen; das Skript kann nur die Freigabe in der photoTAN-App.")
        print("Freigabe nötig: bitte in der photoTAN-App der Commerzbank den Kontoabruf bestätigen.", file=sys.stderr, flush=True)
    while isinstance(antwort, NeedTANResponse):
        if time.monotonic() > ende:
            raise FreigabeNoetig("Keine Freigabe erhalten. Im Terminal mit --warten 300 starten und in der photoTAN-App bestätigen.")
        time.sleep(5)
        antwort = client.send_tan(antwort, "")
    return antwort


def bpd_anonym(produkt):
    """Bankparameter (u. a. HITANS = TAN-Verfahren) ohne Anmeldung holen: anonymer Dialog, keine PIN."""
    from fints.client import FinTS3PinTanClient
    from fints.formals import CUSTOMER_ID_ANONYMOUS
    anon = FinTS3PinTanClient(BLZ, CUSTOMER_ID_ANONYMOUS, None, SERVER, product_id=produkt)
    d = anon._get_dialog()
    try:
        d.init()
    finally:
        # Das Dialogende (HKEND) quittiert die Commerzbank anonym mit 9010; die Bankparameter sind dann schon da.
        try:
            d.end()
        except Exception:
            pass
    if not verfahren_aus_bpd(anon.bpd):
        raise RuntimeError("Bankparameter ohne TAN-Verfahren (HITANS) erhalten")
    return anon.bpd, anon.bpd_version, anon.bpa


def verfahren_aus_bpd(bpd):
    """{Sicherheitsfunktion: Parameter} aus HITANS, nur Versionen, die python-fints kann."""
    from fints.client import IMPLEMENTED_HKTAN_VERSIONS
    alle = {}
    for version in sorted(IMPLEMENTED_HKTAN_VERSIONS):
        for seg in bpd.find_segments("HITANS", version):
            for p in seg.parameter.twostep_parameters:
                alle[p.security_function] = p
    return alle


def phototan_waehlen(verfahren):
    """photoTAN mit Prozessvariante 2 bevorzugt, sonst das erste Zwei-Schritt-Verfahren; nie 999 (Einschritt)."""
    zwei = {k: v for k, v in verfahren.items() if k != "999" and str(getattr(v, "tan_process", "2")) == "2"}
    return next((k for k, v in zwei.items() if "phototan" in str(getattr(v, "name", "")).lower()), next(iter(zwei), None))


def tan_verfahren_waehlen(client, produkt):
    """Commerzbank (PSD2) verlangt schon bei der Anmeldung HKTAN; das Einschritt-Verfahren 999 lehnt sie mit
    9340 "Ungueltige Signatur" ab (Test 04.12.2026). Darum erst die Bankparameter anonym holen, dann photoTAN
    setzen, bevor der erste Dialog mit PIN beginnt - dann fuegt python-fints HKTAN in die Anmeldung ein."""
    # Auch bei gespeichertem Verfahren: fehlen die Bankparameter im Zustand (er speichert sie nur mit BPA), schickt
    # python-fints kein HKTAN - genau das lehnte die Bank am 04.12.2026 mit 9340 ab.
    if not verfahren_aus_bpd(client.bpd):
        client.bpd, client.bpd_version, client.bpa = bpd_anonym(produkt)
    if client.get_current_tan_mechanism() not in (None, "999") and client.get_tan_mechanisms():
        return
    verfahren = verfahren_aus_bpd(client.bpd)
    wahl = phototan_waehlen(verfahren)
    if not wahl:
        raise FreigabeNoetig("Die Bank nennt kein Zwei-Schritt-TAN-Verfahren.")
    client.allowed_security_functions = list(verfahren)
    client.set_tan_mechanism(wahl)
    print(f"TAN-Verfahren: {wahl} ({getattr(verfahren[wahl], 'name', '')})", file=sys.stderr)
    if client.is_tan_media_required() and not client.selected_tan_medium:
        medien = client.get_tan_media()[1]
        if medien:
            client.set_tan_medium(medien[0])


def abrufen(zustand_pfad, iban_soll, von, bis, warten):
    from fints import dialog
    from fints.client import FinTS3PinTanClient
    from fints.exceptions import FinTSClientPINError, FinTSDialogInitError

    original = dialog.FinTSDialog.send

    def gesperrt(self, *segmente, **kw):
        segmente_pruefen(segmente)
        antwort = original(self, *segmente, **kw)
        # Fehler (9xxx) der Bank ins Log, sonst bleibt nur "Could not find system_id"; enthalten keine Zugangsdaten.
        for seg in antwort.find_segments(("HIRMG", "HIRMS")):
            for r in seg.responses:
                if r.code.startswith("9"):
                    print(f"Bank {r.code}: {r.text}", file=sys.stderr)
                if r.code == "9952":
                    raise Zugang("Die Bank lehnt das Programm ab (9952): Produkt-Registrierungsnummer der Deutschen Kreditwirtschaft fehlt.")
        return antwort
    dialog.FinTSDialog.send = gesperrt

    zustand = zustand_pfad.read_bytes() if zustand_pfad.exists() else None
    try:
        produkt = geheim("produkt")
    except Zugang:
        # shortcut: ohne DK-Registrierungsnummer ein eigener, nicht registrierter Name; lehnt die Bank ihn ab, Nummer beantragen.
        produkt = "TPKontoabruf"
        print("Hinweis: keine Produkt-Registrierungsnummer im Schlüsselbund, versuche es unregistriert.", file=sys.stderr)
    client = FinTS3PinTanClient(BLZ, geheim("anmeldename"), geheim("pin"), SERVER, product_id=produkt, from_data=zustand)
    try:
        tan_verfahren_waehlen(client, produkt)
        with client:
            if client.init_tan_response:
                freigeben(client, client.init_tan_response, warten)
            konten = client.get_sepa_accounts()
            konto = next((k for k in konten if k.iban == iban_soll), None)
            if not konto:
                raise RuntimeError(f"Konto {iban_soll[:4]}…{iban_soll[-4:]} nicht unter den {len(konten)} Konten dieses Zugangs")
            antwort = freigeben(client, client.get_transactions(konto, von, bis), warten)
    except FinTSDialogInitError as e:
        if isinstance(e.__cause__, Zugang):
            raise e.__cause__
        raise
    except FinTSClientPINError:
        (zustand_pfad.parent / "fints-pin-falsch").touch()
        raise Zugang("Die Bank hat die PIN abgelehnt. Keine weiteren Versuche (Sperrgefahr): PIN im Schlüsselbund prüfen, dann zahlungen/fints-pin-falsch löschen.")
    finally:
        zustand_pfad.write_bytes(client.deconstruct(including_private=True))
        os.chmod(zustand_pfad, 0o600)
    return [buchung_aus(t) for t in antwort]


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--tage", type=int, default=89, help="Zeitraum rückwärts ab heute (Banken geben ohne TAN meist 90 Tage)")
    ap.add_argument("--warten", type=int, default=0, help="Sekunden auf die App-Freigabe warten (0 = sofort abbrechen)")
    ap.add_argument("--privat", default=os.environ.get("TP_PRIVAT_DIR") or str(Path.home() / "teppich-paradies-analyse"))
    a = ap.parse_args()
    privat = Path(a.privat)
    zahlungen = privat / "zahlungen"
    if (zahlungen / "fints-pin-falsch").exists():
        print("Abbruch: PIN wurde zuletzt abgelehnt (zahlungen/fints-pin-falsch). Erst PIN prüfen, dann die Datei löschen.", file=sys.stderr)
        return 3
    iban = json.loads((zahlungen / "konfiguration.json").read_text(encoding="utf-8"))["auftraggeber"]["iban"].replace(" ", "")
    heute = date.today()
    try:
        buchungen = abrufen(zahlungen / "fints-zustand.bin", iban, heute - timedelta(days=a.tage), heute, a.warten)
    except FreigabeNoetig as e:
        print(f"Freigabe nötig: {e}", file=sys.stderr)
        return 2
    except Zugang as e:
        print(f"Zugang: {e}", file=sys.stderr)
        return 3
    basis = privat / "laden-entlastung-2026-11"
    von = heute - timedelta(days=a.tage)
    historie, uebernommen = historie_lesen(basis / "bank-export", von)
    datei = ablegen(csv_text(buchungen, iban, historie), basis / "bank-export", basis / "bank-export-alt", iban, datetime.now(), uebernommen)
    tage = sorted(d.get("entry_date") or d["date"] for d in buchungen)
    print(f"{len(buchungen)} Buchungen {tage[0] if tage else '-'} bis {tage[-1] if tage else '-'} -> {datei.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
