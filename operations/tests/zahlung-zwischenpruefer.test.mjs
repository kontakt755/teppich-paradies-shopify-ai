// Zwischenpruefer (Python) gegen den Erzeuger: dieselbe Rechnung muss bei beiden durchgehen (S03#1).
// Alle Daten erfunden; Beispiel-IBANs mit gueltiger Pruefziffer, keine echten Konten. Nichts wird gesendet.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pdfRechnungPruefen } from '../lib/zahlung-sammeldatei.mjs';

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PYTHON = process.env.TP_ANALYSE_PYTHON || 'python3';
const EIGEN = 'DE89370400440532013000';
const LIEF = 'DE02120300000000202051';

const TEXT = `Rechnung | 990001234Muster BV\nVST 2% Skonto innerhalb 8 Tagen, 30 Tagen netoZahlungsbedingung\n:\nKundenservice      :     Muster       Datum         :     09-12-2026\nRechnung : 990001234      Fälligkeitsdatum   :  08-01-2027\nWährung EUR:\n 30,10  269,40m2 14  8,95Muster 10-01\n AddTransport Frachtkosten 1 28,00 1,00 28,00Stück\nBite beachten Sie: Das oben genannte Datum entspricht dem Versanddatum. Das voraussichtliche Lieferdatum ist der 14.12.2026\nGesamt  297,40\nMwSt 0,00%  0,00\nTotal inkl Mwst € 297,40\nIBAN: ${LIEF}`;
const VORLAGE = { skontoTage: 8, skontoProzent: 2, datumZeile: 'Datum', frachtImGesamt: true, bedingungen: '2% Skonto innerhalb 8 Tagen, 30 Tagen neto' };

const pain = (nummer, betrag, zweck) => {
  const s = betrag.toFixed(2);
  return `<GrpHdr><NbOfTxs>1</NbOfTxs><CtrlSum>${s}</CtrlSum></GrpHdr><PmtInf><NbOfTxs>1</NbOfTxs><CtrlSum>${s}</CtrlSum><DbtrAcct><Id><IBAN>${EIGEN}</IBAN></Id></DbtrAcct>`
    + `<CdtTrfTxInf><PmtId><EndToEndId>RE-${nummer}</EndToEndId></PmtId><Amt><InstdAmt Ccy="EUR">${s}</InstdAmt></Amt><Cdtr><Nm>Muster BV</Nm></Cdtr><CdtrAcct><Id><IBAN>${LIEF}</IBAN></Id></CdtrAcct><RmtInf><Ustrd>${zweck}</Ustrd></RmtInf></CdtTrfTxInf></PmtInf>`;
};

const SKRIPT = `
import json, sys
sys.path.insert(0, "operations/scripts")
import zahlung_zwischenpruefer as z
d = json.load(sys.stdin)
b = dict(d["beleg"])
b["text"] = lambda t=d["text"]: t
f, h = z.datei_pruefen("neu.xml", d["xml"], lieferanten=d["lieferanten"], belege=[b], buchungen=d.get("buchungen", []), andere={}, heute=d["heute"], entschieden=d.get("entschieden"))
print(json.dumps({"fehler": f, "hinweise": h}))
`;

function zwischenpruefer({ text = TEXT, vorlage = VORLAGE, xml, heute = '2026-12-15', buchungen = [], entschieden = null }) {
  const eingabe = {
    text, xml, heute, buchungen, entschieden,
    lieferanten: { 'nl.example': { name: 'Muster BV', iban: LIEF, ...(vorlage ? { vorlage } : {}) } },
    beleg: { xml: false, schluessel: 'nl.example', nummer: '990001234', brutto: 297.4, datum: '2026-12-09', rechnungsdatum: null, art: 'rechnung', datei: '990001234.pdf' },
  };
  const r = spawnSync(PYTHON, ['-c', SKRIPT], { cwd: WURZEL, input: JSON.stringify(eingabe), encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr || r.error?.message);
  return JSON.parse(r.stdout);
}

test('S03#1: Skonto „2% Skonto innerhalb 8 Tagen“ mit Fracht als Position und Datum TT-MM-JJJJ – Erzeuger und Zwischenpruefer stimmen überein', () => {
  const erzeuger = pdfRechnungPruefen({ text: TEXT, nummer: '990001234', brutto: 297.4, waehrung: 'EUR', datum: '2026-12-09T12:00:00.000Z', rechnungsdatum: null }, { iban: LIEF, vorlage: VORLAGE });
  assert.equal(erzeuger.status, 'ok', erzeuger.grund);
  assert.equal(erzeuger.skonto.zahlbetrag, 291.45);
  const xml = pain('990001234', erzeuger.skonto.zahlbetrag, 'RE 990001234 abzgl Skonto 5,95 EUR');
  const r = zwischenpruefer({ xml });
  assert.deepEqual(r.fehler, []);
  assert.ok(r.hinweise.some(h => /Skonto 5,95 EUR \(2\.0 %\), Frist 2026-12-17/.test(h)), r.hinweise.join('\n'));
});

test('S03#1: Zwischenpruefer bleibt so streng wie der Erzeuger (Gegenbeispiele sperren)', () => {
  const xml = pain('990001234', 291.45, 'RE 990001234 abzgl Skonto 5,95 EUR');
  const faelle = [
    { text: TEXT, heute: '2026-12-18' },
    { text: TEXT, vorlage: { ...VORLAGE, frachtImGesamt: false } },
    { text: TEXT, vorlage: null },
    { text: TEXT.replace('09-12-2026', '9.12.26') },
    { text: `${TEXT}\nDatum : 10-12-2026` },
    { text: TEXT.replace('2% Skonto innerhalb 8', '3% Skonto innerhalb 8') },
    { text: `${TEXT}\nSkonto nicht auf Frachtkosten` },
    { text: TEXT.replace('Frachtkosten 1 28,00', 'Frachtkosten ohne Abzug 1 28,00') },
    { text: `${TEXT}\nzzgl. Fracht` },
    { text: `Rechnungsdatum: 03/11/2026\n${TEXT}` },
    { text: `Belegdatum 03/11/2026\n${TEXT}` },
    { text: `${TEXT}\nVersandkosten 12,00` },
    { text: `${TEXT}\nFrachtkosten sind in voller Höhe zu zahlen.` },
  ];
  for (const f of faelle) {
    const erzeuger = pdfRechnungPruefen({ text: f.text, nummer: '990001234', brutto: 297.4, waehrung: 'EUR', datum: '2026-12-09T12:00:00.000Z', rechnungsdatum: null }, { iban: LIEF, ...(f.vorlage === null ? {} : { vorlage: f.vorlage || VORLAGE }) });
    const r = zwischenpruefer({ ...f, xml });
    assert.notDeepEqual(r.fehler, [], JSON.stringify(f));
    // Wo der Erzeuger schon unklar meldet, darf der Pruefer erst recht nicht frei geben (Frist: nur der Pruefer kennt heute).
    if (!f.heute) assert.equal(erzeuger.status, 'unklar', JSON.stringify(f));
  }
});

test('Python-Tests des Zwischenpruefers bleiben grün', () => {
  const r = spawnSync(PYTHON, ['-m', 'unittest', 'tests/test_zahlung_zwischenpruefer.py'], { cwd: WURZEL, encoding: 'utf8', timeout: 120_000 });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
});

test('Lastschrift-Vermerk: Zwischenpruefer laesst ihn nur mit Entscheidung und frischem Kontoauszug durch', () => {
  const text = `${TEXT}\nZahlung per Lastschrift`;
  const xml = pain('990001234', 297.4, 'RE 990001234');
  const eintrag = { '990001234.pdf': { nummer: '990001234', brutto: 297.4, trotzLastschrift: { auszugAb: '2026-12-28' } } };
  const buchung = (datum, betrag = -5, name = 'Post', t = 'Porto') => ({ datum, betrag, name, ibans: [], text: t });
  const einzug = extra => zwischenpruefer({ text, xml, heute: '2026-12-30', ...extra }).fehler;
  const passt = f => f.some(x => /Lastschrift oder Einzug/.test(x));
  assert.equal(passt(einzug({ buchungen: [buchung('2026-12-29')] })), true, 'ohne Entscheidung');
  assert.equal(passt(einzug({ entschieden: eintrag, buchungen: [buchung('2026-12-16')] })), true, 'Auszug zu alt');
  assert.deepEqual(einzug({ entschieden: eintrag, buchungen: [buchung('2026-12-29')] }), []);
  assert.equal(passt(einzug({ entschieden: eintrag, buchungen: [buchung('2026-12-29'), buchung('2026-12-20', -900, 'Muster BV', 'Sammeleinzug')] })), true, 'ungeklaerte Abbuchung');
  assert.equal(passt(einzug({ entschieden: { '990001234.pdf': { ...eintrag['990001234.pdf'], trotzLastschrift: { auszugAb: '2026-02-31' } } }, buchungen: [buchung('2026-12-29')] })), true, 'kein echter Tag');
  assert.ok(einzug({ entschieden: eintrag, buchungen: [buchung('2026-12-29'), buchung('2026-12-20', -297.4, 'Muster BV', 'RE 990001234')] }).some(x => /schon bezahlt/.test(x)));
});
