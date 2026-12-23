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
aeltere Exporte im selben Format behalten ihre Buchungen vor dem Abrufzeitraum (je Datei, damit der Leser
Luecken weiter erkennt); das Original geht unveraendert nach bank-export-alt/. Dateien in einem anderen Format
(Handexport mit anderen Spalten, CAMT, PDF) bleiben unberuehrt im Ordner liegen. Schlaegt der Umsatzabruf bei der
Bank fehl (9xxx), bricht das Skript ab und laesst alle Exporte, wie sie sind.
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


class Bankfehler(Exception):
    pass


def antwort_pruefen(antwort, abfrage_aktiv):
    """Fehler (9xxx) der Bank ins Log; waehrend des Umsatzabrufs brechen sie ab, sonst wuerde eine abgelehnte Abfrage
    wie ein Zeitraum ohne Buchungen aussehen (und die Exporte davor ersetzt). Enthaelt keine Zugangsdaten."""
    for seg in antwort.find_segments(("HIRMG", "HIRMS")):
        for r in seg.responses:
            if r.code.startswith("9"):
                print(f"Bank {r.code}: {r.text}", file=sys.stderr)
            if r.code == "9952":
                raise Zugang("Die Bank lehnt das Programm ab (9952): Produkt-Registrierungsnummer der Deutschen Kreditwirtschaft fehlt.")
            if r.code.startswith("9") and abfrage_aktiv:
                raise Bankfehler(f"Die Bank lehnt den Umsatzabruf ab ({r.code}): {r.text}. Nichts geschrieben, Exporte unverändert.")


def antwort_pruefen_vor_bibliothek(client, abfrage):
    """Bankmeldungen pruefen, BEVOR python-fints sie verarbeitet: die Bibliothek wirft bei 9010 im Dialogaufbau
    sofort einen allgemeinen Fehler ("could not fetch BPD"), und der eigentliche Grund (z. B. 9952 im HIRMS) ginge
    verloren."""
    original = client.process_response_message

    def verarbeiten(dialog_, antwort, **kw):
        antwort_pruefen(antwort, abfrage["aktiv"])
        return original(dialog_, antwort, **kw)
    client.process_response_message = verarbeiten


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


# IBAN-Laengen je Land (IBAN-Register, SEPA-Raum und uebrige Laender); ein Praefix mit richtiger Pruefsumme reicht
# nicht: "...MUSTERHAND" kann zufaellig zur Laenge passen, wenn man die Laenge rät (bei einer TR-IBAN in etwa 11 %).
IBAN_LAENGE = {"AD": 24, "AT": 20, "BE": 16, "BG": 22, "CH": 21, "CY": 28, "CZ": 24, "DE": 22, "DK": 18, "EE": 20,
               "ES": 24, "FI": 18, "FR": 27, "GB": 22, "GI": 23, "GR": 27, "HR": 21, "HU": 28, "IE": 22, "IS": 26,
               "IT": 27, "LI": 21, "LT": 20, "LU": 20, "LV": 21, "MC": 27, "MT": 31, "NL": 18, "NO": 15, "PL": 28,
               "PT": 25, "RO": 24, "SE": 24, "SI": 19, "SK": 24, "SM": 27, "VA": 22,
               "AE": 23, "AL": 28, "AZ": 28, "BA": 20, "BH": 22, "BI": 27, "BR": 29, "BY": 28, "CR": 22, "DJ": 27,
               "DO": 28, "EG": 29, "FK": 18, "FO": 18, "GE": 22, "GL": 18, "GT": 28, "HN": 28, "IL": 23, "IQ": 23,
               "JO": 30, "KW": 30, "KZ": 20, "LB": 28, "LC": 32, "LY": 25, "MD": 24, "ME": 22, "MK": 19, "MN": 20,
               "MR": 27, "MU": 30, "NI": 28, "OM": 23, "PK": 24, "PS": 29, "QA": 29, "RS": 22, "RU": 33, "SA": 24,
               "SC": 31, "SD": 18, "SO": 23, "ST": 25, "SV": 28, "TL": 23, "TN": 24, "TR": 26, "UA": 29, "VG": 24,
               "XK": 20, "YE": 30}


def normalisieren(d):
    """mt-940 5.1.x haengt das Gegenkonto (?31) an den Namen und liefert keine applicant_iban: \"DE02...Muster GmbH\".
    Hier wieder trennen. Quellen der IBAN in dieser Reihenfolge: applicant_iban, vorangestellte IBAN im Namen,
    IBAN-Feld im Verwendungszweck (gvc_applicant_iban). Ergebnis: Kopie mit sauberem Namen und applicant_iban."""
    d = dict(d)
    name = " ".join(str(d.get("applicant_name") or "").split())
    iban = str(d.get("applicant_iban") or "").replace(" ", "").upper()
    if not iban:
        roh = name.replace(" ", "").upper()
        # Laenge nach Land; unbekanntes Land: keine Laenge raten, dann bleibt nur gvc_applicant_iban (unten).
        laenge = IBAN_LAENGE.get(roh[:2])
        for n in ([laenge] if laenge else []):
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


def csv_text(buchungen, iban_eigen):
    """Neueste zuerst wie der Banking-Export, UTF-8 mit BOM, Semikolon."""
    return zeilen_text([zeile(d, iban_eigen) for d in buchungen])


def zeilen_text(zeilen):
    puffer = io.StringIO()
    w = csv.writer(puffer, delimiter=";", lineterminator="\n")
    w.writerow(KOPF_NEU)
    for z in sorted(zeilen, key=lambda z: tag_von(z[0]) or date.min, reverse=True):
        w.writerow(z)
    return "﻿" + puffer.getvalue()


def ablegen(text, ordner, iban, jetzt):
    """Neue Datei atomar schreiben. Aeltere Exporte bleiben liegen (siehe historie_kuerzen)."""
    ordner.mkdir(parents=True, exist_ok=True)
    name = f"{iban}_EUR_{jetzt:%d-%m-%Y_%H%M}.csv"
    temp = ordner / f".{name}.{os.getpid()}.tmp"
    temp.write_text(text, encoding="utf-8")
    os.chmod(temp, 0o600)
    os.replace(temp, ordner / name)
    return ordner / name


def frei_in(alt, name):
    ziel = alt / name
    n = 1
    while ziel.exists():
        ziel = alt / f"{Path(name).stem}-{n}{Path(name).suffix}"
        n += 1
    return ziel


def historie_kuerzen(ordner, alt, von, ausser):
    """Aeltere Exporte im eigenen Format (Spaltenkopf wie KOPF) behalten ihre Buchungen VOR dem neuen Abrufzeitraum
    `von`; was im Zeitraum liegt, steht jetzt frisch in der neuen Datei und wird aus der alten gestrichen (sonst
    zaehlte der Zahlungsabgleich es doppelt). Jede alte Datei bleibt eine eigene Datei: der Leser erkennt Luecken
    zwischen Exporten an deren Zeitspannen, ein zusammengelegter Export wuerde sie verdecken. Das Original geht
    unveraendert nach alt/. Bleibt nichts uebrig, bleibt eine Datei nur mit Kopfzeile als Sperre gegen den Wiederimport aus Downloads. Andere Formate (Handexport
    mit anderen Spalten, CAMT, PDF) und unlesbare Dateien bleiben unangetastet. Rueckgabe: Namen der gekuerzten Dateien."""
    gekuerzt = []
    if not ordner.is_dir():
        return gekuerzt
    for p in sorted(ordner.glob("*.csv")):
        if p.name == ausser:
            continue
        try:
            roh = p.read_bytes()
            alle = list(csv.reader(io.StringIO(roh.decode("utf-8-sig")), delimiter=";"))
        except (UnicodeDecodeError, csv.Error, OSError):
            continue
        if not alle or alle[0][:len(KOPF)] != KOPF or len(alle[0]) not in (len(KOPF), len(KOPF_NEU)):
            continue
        zeilen = [(z + [""] * len(KOPF_NEU))[:len(KOPF_NEU)] for z in alle[1:] if z]
        if any(tag_von(z[0]) is None for z in zeilen):
            continue  # unlesbare Zeile: nichts anfassen
        bleiben = [z for z in zeilen if tag_von(z[0]) < von]
        for z in bleiben:
            if not z[11]:
                m = IBAN_MUSTER.findall(z[3])
                z[11] = next((i for i in m if iban_gueltig(i) and i != z[6]), "")
        if len(bleiben) == len(zeilen) and len(alle[0]) == len(KOPF_NEU):
            continue  # nichts zu tun
        # Erst das Original sichern, dann ersetzen: bricht etwas ab, geht keine Buchung verloren.
        alt.mkdir(parents=True, exist_ok=True)
        frei_in(alt, p.name).write_bytes(roh)
        # Auch ohne Buchungen bleibt die Datei (nur Kopfzeile) liegen: sie sperrt den Wiederimport desselben Handexports
        # aus Downloads (exporteHolen kopiert nur, was im Ordner noch nicht heisst) und zaehlt als leerer Export nicht mit.
        st = p.stat()
        temp = ordner / f".{p.name}.{os.getpid()}.tmp"
        temp.write_text(zeilen_text(bleiben), encoding="utf-8")
        os.chmod(temp, 0o600)
        os.replace(temp, p)
        # Altes Aenderungsdatum behalten: sonst waere die gekuerzte Datei juenger als der frische Export, und
        # belege:eingang (neuesterExport nach mtime) glich mit ihr statt mit dem neuen Abruf ab.
        os.utime(p, ns=(st.st_atime_ns, st.st_mtime_ns))
        gekuerzt.append(p.name)
    return gekuerzt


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
    abfrage = {"aktiv": False}

    def gesperrt(self, *segmente, **kw):
        segmente_pruefen(segmente)
        return original(self, *segmente, **kw)
    dialog.FinTSDialog.send = gesperrt

    zustand = zustand_pfad.read_bytes() if zustand_pfad.exists() else None
    try:
        produkt = geheim("produkt")
    except Zugang:
        # shortcut: ohne DK-Registrierungsnummer ein eigener, nicht registrierter Name; lehnt die Bank ihn ab, Nummer beantragen.
        produkt = "TPKontoabruf"
        print("Hinweis: keine Produkt-Registrierungsnummer im Schlüsselbund, versuche es unregistriert.", file=sys.stderr)
    client = FinTS3PinTanClient(BLZ, geheim("anmeldename"), geheim("pin"), SERVER, product_id=produkt, from_data=zustand)
    antwort_pruefen_vor_bibliothek(client, abfrage)
    try:
        tan_verfahren_waehlen(client, produkt)
        with client:
            if client.init_tan_response:
                freigeben(client, client.init_tan_response, warten)
            konten = client.get_sepa_accounts()
            konto = next((k for k in konten if k.iban == iban_soll), None)
            if not konto:
                raise RuntimeError(f"Konto {iban_soll[:4]}…{iban_soll[-4:]} nicht unter den {len(konten)} Konten dieses Zugangs")
            abfrage["aktiv"] = True
            try:
                antwort = freigeben(client, client.get_transactions(konto, von, bis), warten)
            finally:
                abfrage["aktiv"] = False  # das Dialogende danach darf melden, was es will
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
    except Bankfehler as e:
        print(f"Abbruch: {e}", file=sys.stderr)
        return 1
    basis = privat / "laden-entlastung-2026-11"
    von = heute - timedelta(days=a.tage)
    ordner, alt = basis / "bank-export", basis / "bank-export-alt"
    datei = ablegen(csv_text(buchungen, iban), ordner, iban, datetime.now())
    historie_kuerzen(ordner, alt, von, datei.name)
    tage = sorted(d.get("entry_date") or d["date"] for d in buchungen)
    print(f"{len(buchungen)} Buchungen {tage[0] if tage else '-'} bis {tage[-1] if tage else '-'} -> {datei.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
