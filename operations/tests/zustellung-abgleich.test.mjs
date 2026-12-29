// Zustellungs-Waechter: reiner Vergleich und LIST-Auswertung, ohne Netz.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { vergleiche, normMid, ordnerAusList, berichtText, domainsAusAdressen, istRelevant, kopieAusKopf, mitEinemNeuversuch, istVoruebergehend,
  MERK_TAGE, STANDARD_TAGE, suchTage } from '../lib/zustellung-abgleich.mjs';
import { EXIT_BEFUND } from '../lib/routinen.mjs';
import { argumente, main, merkPfad } from '../scripts/postfach-zustellung.mjs';

const JETZT = new Date('2026-12-15T10:00:00Z');
const mail = (mid, min, extra = {}) => ({ mid, von: 'a@lieferant.example', betreff: `AB ${mid}`, zeit: new Date(JETZT.getTime() - min * 60_000).toISOString(), ...extra });

test('normMid: Klammern, Leerraum und Gross-/Kleinschreibung egal', () => {
  assert.equal(normMid('<ABC@Mail.Example>'), 'abc@mail.example');
  assert.equal(normMid('<ABC\r\n @mail.example>'), 'abc@mail.example');
  assert.equal(normMid(undefined), '');
});

test('vergleiche: angekommen, fehlend, zu jung', () => {
  const erg = vergleiche({
    erwartet: [mail('<a@x>', 120), mail('<b@x>', 90), mail('<c@x>', 10), mail('<d@x>', 600)],
    angekommen: new Set(['a@x']),
    jetzt: JETZT,
  });
  assert.equal(erg.erwartet, 4);
  assert.equal(erg.angekommen, 1);
  assert.equal(erg.zuJung, 1);
  assert.deepEqual(erg.fehlend.map(f => f.mid), ['<d@x>', '<b@x>'], 'aelteste zuerst');
});

test('vergleiche: Mail ohne Message-ID wird nicht als fehlend gezaehlt', () => {
  const erg = vergleiche({ erwartet: [mail('', 300)], angekommen: [], jetzt: JETZT });
  assert.equal(erg.fehlend.length, 0);
});

test('ordnerAusList: Noselect faellt weg, Namen mit Leerzeichen bleiben roh', () => {
  const z = [
    '* LIST (\\HasNoChildren) "/" "07 AB und Lieferscheine"',
    '* LIST (\\HasNoChildren) "/" INBOX',
    '* LIST (\\Noselect \\HasChildren) "/" "Ablage"',
    '* LIST (\\HasNoChildren) "/" "03 Auftr&AOQ-ge"',
  ];
  assert.deepEqual(ordnerAusList(z), ['07 AB und Lieferscheine', 'INBOX', '03 Auftr&AOQ-ge']);
});

test('berichtText nennt Zahlen und jede fehlende Mail', () => {
  const t = berichtText({ erwartet: 3, angekommen: 2, zuJung: 0, fehlend: [mail('<z@x>', 200)] });
  assert.match(t, /2 von 3 angekommen, 1 fehlen/);
  assert.match(t, /AB <z@x>/);
});

test('argumente: Tage begrenzt, --json', () => {
  assert.deepEqual(argumente([]), { tage: 3, json: false, lieferanten: false, domains: [], ohne: [] });
  assert.deepEqual(argumente(['--tage', '99', '--json']), { tage: 30, json: true, lieferanten: false, domains: [], ohne: [] });
  assert.deepEqual(argumente(['--lieferanten', '--domain', 'a.example, b.example']), { tage: 3, json: false, lieferanten: true, domains: ['a.example', 'b.example'], ohne: [] });
  assert.deepEqual(argumente(['--ohne', 'portal.example,x.example']).ohne, ['portal.example', 'x.example']);
});

test('domainsAusAdressen: nur fremde Firmendomains, ohne Freemail und eigene', () => {
  const d = domainsAusAdressen(['x@Lieferant.example', 'y@lieferant.example', 'z@gmail.com', 'k@teppich-paradies.net', 'v@tp-oranienburg.de', 'q@ebay.com', 'kaputt']);
  assert.deepEqual(d, ['lieferant.example']);
});

test('istRelevant: AB, Rechnung, Avis, Lieferschein ja; Werbung und Abwesenheit nein', () => {
  for (const b of ['Auftragsbestätigung 123', 'Rechnung 8191', 'Avisierung Vorgang 5', 'Ihr Lieferschein', 'Orderbevestiging 990007522', 'Bestellbestätigung B2026-1']) assert.equal(istRelevant(b), true, b);
  for (const b of ['Neue Kollektion 2027', 'Automatische Antwort: Auftragsbestätigung 1', 'Unzustellbar: Rechnung 4']) assert.equal(istRelevant(b), false, b);
});

test('berichtText trennt "Filter griff nie" von "Filter griff, kam nicht an"', () => {
  const t = berichtText({ erwartet: 4, angekommen: 2, zuJung: 0, fehlend: [mail('<a@x>', 300, { ohneFilter: true }), mail('<b@x>', 200, { ohneFilter: false })] });
  assert.match(t, /Filter griff nie.*: 1/);
  assert.match(t, /Filter griff, Mail kam nicht an: 1/);
});

test('nachgeleitete Kopie zaehlt als angekommen, fremde oder aeltere Mails nicht', () => {
  const datum = min => new Date(JETZT.getTime() - min * 60_000).toISOString();
  const eigene = 'Teppich Paradies <kontakt@teppich-paradies.net>';
  const kopie = kopieAusKopf({ von: eigene, betreff: 'Fwd: Auftragsbestätigung  4711001 Abholung ', datum: datum(90) });
  const ab = (nr, min) => mail(`<${nr}@x>`, min, { betreff: `Auftragsbestätigung ${nr} Abholung` });
  const erg = vergleiche({ erwartet: [ab(4711001, 120), ab(4711002, 120)], kopien: [kopie], jetzt: JETZT });
  assert.equal(erg.angekommen, 1);
  assert.equal(erg.alsKopie, 1);
  assert.deepEqual(erg.fehlend.map(f => f.mid), ['<4711002@x>']);
  assert.match(berichtText(erg), /1 von 2 angekommen \(1 nur als nachgeleitete Kopie\), 1 fehlen/);
  assert.equal(vergleiche({ erwartet: [ab(4711001, 60)], kopien: [kopie], jetzt: JETZT }).fehlend.length, 1, 'Kopie aelter als das Original');
  assert.equal(kopieAusKopf({ von: 'a@lieferant.example', betreff: 'Fwd: AB 4711001', datum: datum(1) }), null);
  assert.equal(kopieAusKopf({ von: eigene, betreff: 'AB 4711001', datum: datum(1) }), null, 'kein Fwd');
  assert.equal(kopieAusKopf({ von: eigene, betreff: 'Fwd: Auftragsbestätigung', datum: datum(1) }), null, 'ohne Belegnummer');
});

test('mitEinemNeuversuch: Zeitlimit wird genau einmal wiederholt, zweites Scheitern bleibt Fehler', async () => {
  let n = 0;
  const erg = await mitEinemNeuversuch(async () => { if (++n === 1) throw new Error('IMAP: Zeitlimit (120 s)'); return 'ok'; }, { warteMs: 0 });
  assert.equal(erg, 'ok');
  assert.equal(n, 2);
  n = 0;
  await assert.rejects(mitEinemNeuversuch(async () => { n++; throw new Error('IMAP: Zeitlimit (120 s)'); }, { warteMs: 0 }), /Zeitlimit/);
  assert.equal(n, 2);
});

test('mitEinemNeuversuch: abgelehnte Anmeldung und Schreibschutz-Abbruch werden nie wiederholt', async () => {
  for (const text of ['IMAP LOGIN: NO Authentication failed', 'IONOS-Ordner nicht schreibgeschuetzt geoeffnet – Abbruch']) {
    let n = 0;
    await assert.rejects(mitEinemNeuversuch(async () => { n++; throw new Error(text); }, { warteMs: 0 }));
    assert.equal(n, 1, text);
  }
  assert.equal(istVoruebergehend(Object.assign(new Error('read'), { code: 'ECONNRESET' })), true);
  assert.equal(istVoruebergehend(new Error('IMAP LOGIN: NO')), false);
});

// ---- Gedaechtnis: einmal Fehlendes bleibt gemeldet (Issue 3635) ----

const tag = n => new Date(Date.UTC(2026, 11, n, 7, 10));
const beleg = (nr, tagNr) => ({ mid: `<${nr}@lieferant.example>`, von: 'a@lieferant.example', betreff: `Auftragsbestätigung ${nr}`, zeit: new Date(Date.UTC(2026, 11, tagNr, 5)).toISOString() });

/** Nachgestellter Dienst: Gmail liefert nur das 3-Tage-Fenster, verkauf@ das angefragte Fenster. */
function dienst(t) {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-zustellung-'));
  t.after(() => fs.rmSync(privat, { recursive: true, force: true }));
  const d = { privat, datei: merkPfad(privat), gmail: [], laden: [], kopien: [] };
  d.merk = () => JSON.parse(fs.readFileSync(d.datei, 'utf8')).offen;
  d.lauf = async (jetzt, argv = [], extra = {}) => {
    const imFenster = tage => e => Date.parse(e.zeit) >= jetzt.getTime() - tage * 86_400_000;
    const zeilen = { out: [], err: [] };
    const [log, error] = [console.log, console.error];
    console.log = z => zeilen.out.push(z);
    console.error = z => zeilen.err.push(z);
    try {
      const code = await main(argv, {
        privat, jetzt, gmail: { zugang: {} }, laden: { zugang: {} },
        warteMs: 0,
        holeErwartet: async (_z, { tage }) => d.gmail.filter(imFenster(tage)),
        holeAngekommen: async (_z, { tage }) => ({ ids: new Set(d.laden.filter(imFenster(tage + 1)).map(e => normMid(e.mid))), kopien: d.kopien }),
        ...extra,
      });
      return { code, out: zeilen.out.join('\n'), err: zeilen.err.join('\n') };
    } finally { console.log = log; console.error = error; }
  };
  return d;
}

test('Gedaechtnis: Beleg fehlt an Tag 1, an Tag 5 steht er nicht mehr im Fenster und bleibt trotzdem gemeldet', async (t) => {
  const d = dienst(t);
  d.gmail = [beleg(4711001, 1)];
  assert.equal((await d.lauf(tag(1))).code, EXIT_BEFUND);
  const r = await d.lauf(tag(5));
  assert.equal(r.code, EXIT_BEFUND);
  assert.match(r.out, /Auftragsbestätigung 4711001/);
  assert.match(r.err.split('\n').at(-1), /^1 Weiterleitung\(en\) fehlen bei verkauf@, z\. B\. Auftragsbestätigung 4711001$/, 'Text des To-dos unveraendert');
  assert.equal(d.merk()[0].seit, tag(1).toISOString(), 'Beginn bleibt die erste Meldung');
  assert.equal(fs.statSync(d.datei).mode & 0o777, 0o600);
});

test('Gedaechtnis: Beleg kommt spaeter an (auch mit altem Datum oder als Kopie), Meldung weg', async (t) => {
  const d = dienst(t);
  d.gmail = [beleg(4711001, 1), beleg(4711002, 1)];
  await d.lauf(tag(1));
  d.laden = [beleg(4711001, 1)];
  const r = await d.lauf(tag(9));
  assert.equal(r.code, EXIT_BEFUND, 'der zweite fehlt noch');
  assert.match(r.err, /Inzwischen in verkauf@ gefunden: Auftragsbestätigung 4711001/);
  assert.deepEqual(d.merk().map(e => e.mid), ['<4711002@lieferant.example>']);
  d.kopien = [kopieAusKopf({ von: 'kontakt@teppich-paradies.net', betreff: 'Fwd: Auftragsbestätigung 4711002', datum: tag(9).toISOString() })];
  assert.equal((await d.lauf(tag(10))).code, 0);
  assert.deepEqual(d.merk(), []);
  assert.equal((await d.lauf(tag(11))).err, '', 'danach still');
});

test('Gedaechtnis: Obergrenze beendet die Meldung mit Protokollzeile', async (t) => {
  const d = dienst(t);
  d.gmail = [beleg(4711001, 1)];
  await d.lauf(tag(1));
  assert.equal((await d.lauf(new Date(tag(1 + MERK_TAGE).getTime() - 60_000))).code, EXIT_BEFUND, 'kurz vorher noch gemeldet');
  const r = await d.lauf(tag(1 + MERK_TAGE));
  assert.equal(r.code, 0);
  assert.match(r.err, /Nach 14 Tagen nicht mehr gemeldet, nie in verkauf@ gefunden: Auftragsbestätigung 4711001/);
  assert.equal((await d.lauf(tag(2 + MERK_TAGE))).err, '', 'Protokollzeile nur einmal');
});

test('Gedaechtnis: fehlende oder kaputte Datei verhaelt sich wie ohne Gedaechtnis und heilt sich', async (t) => {
  for (const inhalt of [null, '', '{halb', 'null', '[]', '{"offen":{}}', '{"offen":[null,7,{"mid":"<a@x>"},{"mid":"","zeit":"2026-12-01"}]}']) {
    const d = dienst(t);
    if (inhalt !== null) { fs.mkdirSync(path.dirname(d.datei), { recursive: true }); fs.writeFileSync(d.datei, inhalt); }
    const r = await d.lauf(tag(5));
    assert.equal(r.code, 0, String(inhalt));
    assert.equal(/Gemerkte fehlende Mails/.test(r.err), inhalt !== null, String(inhalt));
    d.gmail = [beleg(4711001, 5)];
    assert.equal((await d.lauf(tag(6))).code, EXIT_BEFUND);
    assert.equal(d.merk().length, 1, String(inhalt));
  }
});

test('Gedaechtnis: nicht speicherbar ist kein Absturz', async (t) => {
  const d = dienst(t);
  fs.mkdirSync(d.datei, { recursive: true });
  d.gmail = [beleg(4711001, 1)];
  const r = await d.lauf(tag(1));
  assert.equal(r.code, EXIT_BEFUND);
  assert.match(r.err, /nicht gespeichert/);
  assert.match(r.err.split('\n').at(-1), /fehlen bei verkauf@/);
});

test('Gedaechtnis: gescheiterter Abruf und eigener Zeitraum lassen den Merkstand unberuehrt', async (t) => {
  const d = dienst(t);
  d.gmail = [beleg(4711001, 1)];
  await d.lauf(tag(1));
  const vorher = fs.readFileSync(d.datei, 'utf8');
  assert.equal((await d.lauf(tag(2), [], { holeAngekommen: async () => { throw new Error('IMAP LOGIN: NO'); } })).code, 2);
  assert.equal(fs.readFileSync(d.datei, 'utf8'), vorher);
  d.laden = [beleg(4711001, 1)];
  assert.equal((await d.lauf(tag(2), ['--tage', '7'])).code, 0);
  assert.equal(fs.readFileSync(d.datei, 'utf8'), vorher);
});

test('Gedaechtnis: scheitert das weite Fenster, laeuft der zweite Versuch mit 3 Tagen und laesst den Merkstand stehen', async (t) => {
  const d = dienst(t);
  d.gmail = [beleg(4711001, 1)];
  await d.lauf(tag(1));
  const vorher = fs.readFileSync(d.datei, 'utf8');
  const fenster = [];
  const nurEng = { holeAngekommen: async (_z, { tage }) => {
    fenster.push(tage);
    if (tage > STANDARD_TAGE) throw new Error('IMAP: Zeitlimit (120 s)');
    return { ids: new Set(), kopien: [] };
  } };
  d.gmail.push(beleg(4711002, 9));
  const r = await d.lauf(tag(9), [], nurEng);
  assert.deepEqual(fenster, [9, STANDARD_TAGE]);
  assert.equal(r.code, EXIT_BEFUND);
  assert.match(r.out, /4711001[^]*4711002/, 'neu Fehlendes wird genannt, Gemerktes weiter gemeldet');
  assert.match(r.err, /Zweiter Versuch nur mit 3 Tagen; gemerkte fehlende Mails bleiben unveraendert gemerkt/);
  assert.equal(fs.readFileSync(d.datei, 'utf8'), vorher);
  await d.lauf(tag(1 + MERK_TAGE), [], nurEng);
  assert.equal(d.merk().length, 0, 'nach der Obergrenze wieder enges Fenster und normaler Stand');
});

test('Gedaechtnis: gestoerter Abruf ohne erweitertes Fenster wird normal wiederholt und gemerkt', async (t) => {
  const d = dienst(t);
  d.gmail = [beleg(4711001, 1)];
  let n = 0;
  const r = await d.lauf(tag(1), [], { holeAngekommen: async () => { if (++n === 1) throw new Error('IMAP: Zeitlimit (120 s)'); return { ids: new Set(), kopien: [] }; } });
  assert.equal(r.code, EXIT_BEFUND);
  assert.doesNotMatch(r.err, /nur mit 3 Tagen/);
  assert.equal(d.merk().length, 1);
});

test('Gedaechtnis: Beginn in der Zukunft zaehlt ab jetzt, die Obergrenze greift trotzdem', async (t) => {
  const d = dienst(t);
  fs.mkdirSync(path.dirname(d.datei), { recursive: true });
  fs.writeFileSync(d.datei, JSON.stringify({ schema: 1, offen: [{ ...beleg(4711001, 1), seit: '2099-01-01T00:00:00.000Z' }] }));
  assert.equal((await d.lauf(tag(5))).code, EXIT_BEFUND);
  assert.equal(d.merk()[0].seit, tag(5).toISOString());
  assert.equal((await d.lauf(tag(5 + MERK_TAGE))).code, 0);
});

test('Gedaechtnis: zurueckgestellte Uhr laesst Gemerktes nicht als gefunden verschwinden', async (t) => {
  const d = dienst(t);
  d.gmail = [beleg(4711001, 5)];
  await d.lauf(tag(5));
  const r = await d.lauf(tag(4));
  assert.equal(r.code, EXIT_BEFUND);
  assert.doesNotMatch(r.err, /Inzwischen/);
  assert.equal(d.merk().length, 1);
});

test('Gedaechtnis: --lieferanten aendert die Zustandsdatei nicht', async (t) => {
  const d = dienst(t);
  d.gmail = [beleg(4711001, 1)];
  await d.lauf(tag(1));
  const vorher = fs.readFileSync(d.datei, 'utf8');
  const r = await d.lauf(tag(2), ['--lieferanten'], { holeLieferanten: async () => ({ erwartet: [beleg(4711003, 1)], domains: ['lieferant.example'] }) });
  assert.equal(r.code, EXIT_BEFUND);
  assert.match(r.out, /4711003/);
  assert.doesNotMatch(r.out, /4711001/);
  assert.equal(fs.readFileSync(d.datei, 'utf8'), vorher);
});

test('suchTage: so weit wie noetig, nach oben begrenzt', () => {
  assert.equal(suchTage([], STANDARD_TAGE, tag(20)), STANDARD_TAGE);
  assert.equal(suchTage([beleg(1, 10)], STANDARD_TAGE, tag(20)), 11);
  assert.equal(suchTage([{ zeit: '2020-01-01T00:00:00Z' }], STANDARD_TAGE, tag(20)), MERK_TAGE + STANDARD_TAGE);
});
