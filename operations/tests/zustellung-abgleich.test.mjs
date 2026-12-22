// Zustellungs-Waechter: reiner Vergleich und LIST-Auswertung, ohne Netz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { vergleiche, normMid, ordnerAusList, berichtText, domainsAusAdressen, istRelevant, kopieAusKopf, mitEinemNeuversuch, istVoruebergehend } from '../lib/zustellung-abgleich.mjs';
import { argumente } from '../scripts/postfach-zustellung.mjs';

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
  for (const b of ['Auftragsbestätigung 123', 'Rechnung 8191', 'Avisierung Vorgang 5', 'Ihr Lieferschein', 'Orderbevestiging 260007522', 'Bestellbestätigung B2026-1']) assert.equal(istRelevant(b), true, b);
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
