// FinTS-Kontoabruf (Python) ohne Bank und ohne python-fints: Ablage mit Kuerzen der Altexporte und IBAN-Trennung.
// Alle Daten erfunden; Beispiel-IBANs mit gueltiger Pruefziffer, keine echten Konten. Nichts wird gesendet.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PYTHON = process.env.TP_ANALYSE_PYTHON || 'python3';

function python(skript) {
  const r = spawnSync(PYTHON, ['-c', `import sys\nsys.path.insert(0, "operations/scripts")\nimport bank_fints_abruf as f\n${skript}`], { cwd: WURZEL, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

// U03#0: der Abruf legt erst die neue Datei ab und kuerzt dann den Vortag; die gekuerzte Datei darf nicht juenger werden,
// sonst gleicht belege:eingang (neuester Export nach mtime) mit ihr statt mit dem frischen Export ab.
test('historie_kuerzen: gekuerzter Vortagsexport behaelt sein Aenderungsdatum, der neue Export bleibt der juengste', () => {
  const r = python(`
import json, os, tempfile
from datetime import date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
EIGEN = "DE89370400440532013000"
b = lambda tag: {"betrag": Decimal("-10"), "date": tag, "applicant_name": "Muster AG", "purpose": "RE 1"}
heute = date(2026, 12, 11)
von = heute - timedelta(days=89)
with tempfile.TemporaryDirectory() as t:
    ordner, alt = Path(t, "bank-export"), Path(t, "bank-export-alt")
    vortag = f.ablegen(f.csv_text([b(heute - timedelta(days=90)), b(heute - timedelta(days=1))], EIGEN), ordner, EIGEN, datetime(2026, 12, 10, 6, 30))
    gestern = 1_000_000_000
    os.utime(vortag, (gestern, gestern))
    neu = f.ablegen(f.csv_text([b(von), b(heute)], EIGEN), ordner, EIGEN, datetime(2026, 12, 11, 6, 30))
    gekuerzt = f.historie_kuerzen(ordner, alt, von, neu.name)
    zeilen = vortag.read_text(encoding="utf-8-sig").strip().splitlines()
    neueste = max(ordner.glob("*.csv"), key=lambda p: p.stat().st_mtime_ns).name
    print(json.dumps({"gekuerzt": gekuerzt == [vortag.name], "zeilen": len(zeilen), "mtime": vortag.stat().st_mtime, "neueste": neueste == neu.name}))
`);
  assert.equal(r.gekuerzt, true, 'der Vortag wurde gekuerzt');
  assert.equal(r.zeilen, 2, 'Kopf und die eine Buchung vor dem neuen Zeitraum');
  assert.equal(r.mtime, 1_000_000_000, 'altes Aenderungsdatum bleibt');
  assert.equal(r.neueste, true, 'der frische Export ist der juengste');
});

test('vorhandene Python-Tests zu IBAN-Trennung und Kuerzen der Altexporte bleiben gruen', () => {
  const r = spawnSync(PYTHON, ['-m', 'unittest', 'tests.test_bank_fints_abruf.Normalisieren', 'tests.test_bank_fints_abruf.Historie', 'tests.test_bank_fints_abruf.Export'], { cwd: WURZEL, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

// U03#4: Laender ausserhalb der alten SEPA-Tabelle; vorher wurde die Laenge geraten (kuerzester Praefix mit gueltiger Pruefsumme).
test('normalisieren: TR-IBAN mit zufaellig gueltigem kuerzerem Praefix wird ganz abgetrennt, unbekanntes Land wird nicht geraten', () => {
  const r = python(`
import json
def mit_pruefziffer(land, bban):
    n = int("".join(str(int(c, 36)) for c in bban + land + "00"))
    return f"{land}{98 - n % 97:02d}{bban}"
tr = next(i for i in (mit_pruefziffer("TR", f"{k:022d}") for k in range(1, 100000)) if any(f.iban_gueltig(i[:n]) for n in range(15, 26)))
d = f.normalisieren({"applicant_name": tr + "Muster Ltd"})
fremd = mit_pruefziffer("ZZ", "1234567890123456")
lief = "DE02120300000000202051"
u = f.normalisieren({"applicant_name": fremd + "Muster SA", "gvc_applicant_iban": lief})
print(json.dumps({"tr": [len(tr), d["applicant_iban"] == tr, d["applicant_name"]], "fremd": [u["applicant_iban"] == lief, u["applicant_name"] == fremd + "Muster SA"]}))
`);
  assert.deepEqual(r.tr, [26, true, 'Muster Ltd']);
  assert.deepEqual(r.fremd, [true, true], 'ohne bekannte Laenge keine Pseudo-IBAN, Rueckfall auf das IBAN-Feld im Verwendungszweck');
});
