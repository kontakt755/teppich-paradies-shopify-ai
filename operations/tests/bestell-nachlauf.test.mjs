import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { schreibeNachlauf, liesNachlauf, nachlaufPfad, nachlaufEintraege, NACHLAUF_KENNUNGEN, nachlaufLink } from '../lib/bestell-nachlauf.mjs';
import { offeneFreigaben, hakeAb, uebernimm, freigabeNummer, QUELLEN_MITARBEITER, ART_NACHLAUF, FreigabeFehler, NACHLAUF_MAX_STUNDEN } from '../lib/freigabe-liste.mjs';

// Nur erfundene Daten.
const JETZT = new Date('2026-12-04T09:00:00Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-nachlauf-'));
const eintrag = (art, nr, extra = {}) => ({ art, nr, seit: '2026-11-10T08:00:00.000Z', stufe: 'rot', link: '#/einkauf?ab=verzug', ...extra });

test('Datei: schreiben und lesen, nur Nummer, Art, Datum, Stufe und interner Link', () => {
  const privat = tmp();
  schreibeNachlauf(privat, [eintrag('verzug', '1234'), eintrag('ab-fehlt', '1250', { stufe: 'gelb' })], { jetzt: JETZT, belege: true });
  assert.equal(fs.statSync(nachlaufPfad(privat)).mode & 0o777, 0o600);
  const r = liesNachlauf(privat);
  assert.equal(r.erzeugtAm, JETZT.toISOString());
  assert.equal(r.belege, true);
  assert.deepEqual(r.eintraege.map(e => Object.keys(e).sort()), [['art', 'link', 'nr', 'seit', 'stufe'], ['art', 'link', 'nr', 'seit', 'stufe']]);
});

test('Lesen ist streng: fremde Art, falsche Nummer und fremder Link kommen nicht durch; fehlende Datei ist null', () => {
  const privat = tmp();
  assert.equal(liesNachlauf(privat), null);
  fs.mkdirSync(path.dirname(nachlaufPfad(privat)), { recursive: true });
  fs.writeFileSync(nachlaufPfad(privat), JSON.stringify({ erzeugtAm: JETZT.toISOString(), belege: true, eintraege: [
    eintrag('verzug', '1234', { link: 'https://boese.example/x', name: 'Erika Mustermann' }),
    eintrag('unbekannt', '1235'), eintrag('verzug', 'Erika'), null,
  ] }));
  const r = liesNachlauf(privat);
  assert.equal(r.eintraege.length, 1);
  assert.equal(r.eintraege[0].link, '#/einkauf?ab=verzug', 'der Link kommt nie aus der Datei');
  assert.equal(nachlaufLink('ab-fehlt', '1250'), '#/einkauf?abq=%231250');
  assert.ok(!('name' in r.eintraege[0]));
  fs.writeFileSync(nachlaufPfad(privat), '{kaputt');
  assert.throws(() => liesNachlauf(privat), SyntaxError);
});

test('Ableitung ohne Bestellungen ist leer und kennt nur die vier Arten', () => {
  assert.deepEqual(nachlaufEintraege({ bestellzeilen: [], statusAlle: {}, belegZeilen: [], jetzt: JETZT }), []);
  assert.deepEqual([...NACHLAUF_KENNUNGEN].sort(), ['ab-abweichung', 'ab-fehlt', 'termin', 'verzug']);
});

test('Freigabe-Liste: Karten je Bestellung, nicht abhakbar, übernehmbar, auch für Mitarbeiter', () => {
  const privat = tmp();
  schreibeNachlauf(privat, [eintrag('verzug', '1234'), eintrag('ab-fehlt', '1250'), eintrag('termin', '1260'), eintrag('ab-abweichung', '1270')], { jetzt: JETZT, belege: true });
  const r = offeneFreigaben(privat, JETZT, { quellen: QUELLEN_MITARBEITER });
  const karten = r.offen.filter(v => v.quelle === 'nachlauf');
  assert.deepEqual(karten.map(v => [v.art, v.zusatz, v.abhakbar]).sort(), [
    [ART_NACHLAUF['ab-abweichung'], '#1270', false], [ART_NACHLAUF['ab-fehlt'], '#1250', false],
    [ART_NACHLAUF.termin, '#1260', false], [ART_NACHLAUF.verzug, '#1234', false],
  ].sort());
  assert.deepEqual(r.quellen.find(q => q.name === 'Bestell-Nachlauf'), { name: 'Bestell-Nachlauf', zuletzt: JETZT.toISOString(), ok: true, hinweis: '' });
  const nummer = freigabeNummer('nachlauf', 'verzug:1234');
  assert.throws(() => hakeAb(privat, { nummer, status: 'erledigt', jetzt: JETZT }), FreigabeFehler);
  assert.equal(uebernimm(privat, { nummer, aktion: 'nehmen', von: 'test-mitarbeiter', jetzt: JETZT, quellen: QUELLEN_MITARBEITER }).zustaendig.wer, 'test-mitarbeiter');
});

test('Herzschlag: alter Stand, fehlende Belege und kaputte Datei sind sichtbar, nie „nichts da“', () => {
  const privat = tmp();
  const quelle = (jetzt = JETZT) => offeneFreigaben(privat, jetzt).quellen.find(q => q.name === 'Bestell-Nachlauf');
  assert.deepEqual(quelle(), { name: 'Bestell-Nachlauf', zuletzt: null, ok: false, hinweis: 'noch kein Lauf' });
  schreibeNachlauf(privat, [], { jetzt: JETZT, belege: false });
  assert.match(quelle().hinweis, /Belege nicht geladen/);
  schreibeNachlauf(privat, [], { jetzt: JETZT, belege: true });
  assert.equal(quelle(new Date(JETZT.getTime() + (NACHLAUF_MAX_STUNDEN * 60 + 5) * 60_000)).hinweis, 'zu alt');
  fs.writeFileSync(nachlaufPfad(privat), '{kaputt');
  const r = offeneFreigaben(privat, JETZT);
  assert.match(r.fehler.join(' '), /Bestell-Nachlauf nicht lesbar: beschädigt/);
});

test('Dashboard-Dienst: ohne Bestelldaten wird nichts geschrieben (alter Stand veraltet sichtbar)', async () => {
  const { createApi } = await import('../../scripts/dashboard-api.mjs');
  const privat = tmp();
  const api = createApi({ privatDirPath: privat, now: () => JETZT });
  const r = api.nachlaufSchreiben();
  assert.equal(r.ok, false);
  assert.equal(fs.existsSync(nachlaufPfad(privat)), false);
});
