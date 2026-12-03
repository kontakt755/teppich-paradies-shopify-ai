import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  freigabeNummer, entwurfVorschlaege, ausschreibungVorschlaege, offeneFreigaben, hakeAb, liesAbgehakt,
  freigabenPfad, FreigabeFehler, ENTWURF_TAGE, ART,
} from '../lib/freigabe-liste.mjs';
import { messungPfad } from '../lib/postfach-entwuerfe.mjs';

// Nur erfundene Daten. Donnerstag, 03.12.2026, 10:00 Uhr Berlin.
const JETZT = new Date('2026-12-03T09:00:00Z');
const vorTagen = t => new Date(JETZT.getTime() - t * 86_400_000).toISOString();

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-freigaben-'));
const zeile = (mailId, extra = {}) => ({
  datum: '2026-12-01', erfasst: vorTagen(1), mailId, threadId: `${mailId}ff`, klasse: 'F1', stufe: 'ENTWURF', vertrauen: 0.9, grund: null, entwurf: true, ...extra,
});
function schreibeMessung(privat, zeilen) {
  const datei = messungPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  fs.writeFileSync(datei, zeilen.map(z => `${JSON.stringify(z)}\n`).join(''));
}
function schreibeStatus(privat, status) {
  fs.mkdirSync(path.join(privat, 'ausschreibungen'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'ausschreibungen', 'status.json'), JSON.stringify(status));
}

test('Nummer: stabil, aus Quelle und Kennung, Form F- plus 6 Hex', () => {
  assert.match(freigabeNummer('entwurf', 'abc123'), /^F-[0-9a-f]{6}$/);
  assert.equal(freigabeNummer('entwurf', 'abc123'), freigabeNummer('entwurf', 'abc123'));
  assert.notEqual(freigabeNummer('entwurf', 'abc123'), freigabeNummer('ausschreibung', 'abc123'), 'Quelle gehört zur Nummer');
  assert.notEqual(freigabeNummer('entwurf', 'abc123'), freigabeNummer('entwurf', 'abc124'));
});

test('fehlende Dateien: leere Liste, kein Fehler, kein Anlegen', () => {
  const privat = tmp();
  assert.deepEqual(offeneFreigaben(privat, JETZT), { offen: [], erledigtHeute: 0, fehler: [] });
  assert.equal(fs.existsSync(path.join(privat, 'sekretaer')), false, 'Lesen legt nichts an');
});

test('Entwürfe: nur Mails mit wirklich angelegtem Entwurf, nur die letzten 14 Tage, Link auf den Verlauf', () => {
  const privat = tmp();
  schreibeMessung(privat, [
    zeile('aa0001'),
    zeile('aa0002', { entwurf: false, grund: 'schon-beantwortet' }),
    zeile('aa0003', { erfasst: vorTagen(ENTWURF_TAGE - 0.5) }),
    zeile('aa0004', { erfasst: vorTagen(ENTWURF_TAGE + 0.5) }),
    zeile('aa0005', { erfasst: 'kein-datum' }),
    zeile('aa0006', { threadId: 'kein hex' }),
  ]);
  const v = entwurfVorschlaege(privat, JETZT);
  assert.deepEqual(v.map(x => x.nummer), ['aa0001', 'aa0003', 'aa0006'].map(id => freigabeNummer('entwurf', id)));
  assert.equal(v[0].art, ART.entwurf);
  assert.equal(v[0].zusatz, 'Klasse F1');
  assert.equal(v[0].link, 'https://mail.google.com/mail/u/0/#all/aa0001ff');
  assert.equal(v[0].intern, false);
  assert.equal(v[2].link, null, 'ohne gültige Verlaufskennung kein Link');
});

test('Entwürfe: kaputte Messung ist ein Fehler, nie still leer; die andere Quelle läuft weiter', () => {
  const privat = tmp();
  fs.mkdirSync(path.dirname(messungPfad(privat)), { recursive: true });
  fs.writeFileSync(messungPfad(privat), '{"mailId": "aa0001", "entwurf": tr\n');
  assert.throws(() => entwurfVorschlaege(privat, JETZT), FreigabeFehler);
  schreibeStatus(privat, { geprueftAm: vorTagen(1), neu: [{ id: 'x-1', titel: 'Bodenbelag Schule' }] });
  const r = offeneFreigaben(privat, JETZT);
  assert.equal(r.offen.length, 1, 'Ausschreibung bleibt sichtbar');
  assert.equal(r.fehler.length, 1);
  assert.match(r.fehler[0], /Antwort-Entwürfe/);
});

test('Ausschreibungen: aus "neu", Titel und interner Link, abgelaufene Frist und leere Kennung fallen weg', () => {
  const privat = tmp();
  schreibeStatus(privat, {
    geprueftAm: '2026-12-02T05:00:00Z',
    treffer: [{ id: 'nur-treffer', titel: 'Kein Neu-Eintrag' }],
    neu: [
      { id: 'a-1', titel: 'Bodenbelag Rathaus', frist: '2026-12-20 10:00' },
      { link: 'https://portal.example/n/2', titel: 'Linoleum Turnhalle' },
      { id: 'a-3', titel: 'Abgelaufen', frist: '2026-12-02' },
      { titel: 'Ohne Kennung' },
      'kein Objekt',
    ],
  });
  const v = ausschreibungVorschlaege(privat, JETZT);
  assert.deepEqual(v.map(x => x.zusatz), ['Bodenbelag Rathaus', 'Linoleum Turnhalle']);
  assert.equal(v[0].link, '#/ausschreibungen');
  assert.equal(v[0].intern, true);
  assert.equal(v[0].seit, '2026-12-02T05:00:00.000Z');
  assert.equal(v[0].nummer, freigabeNummer('ausschreibung', 'a-1'));
  assert.equal(v[1].nummer, freigabeNummer('ausschreibung', 'https://portal.example/n/2'), 'ohne id zählt der Link');
});

test('Ausschreibungen: beschädigtes status.json ist ein Fehler', () => {
  const privat = tmp();
  fs.mkdirSync(path.join(privat, 'ausschreibungen'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'ausschreibungen', 'status.json'), '{"neu": [');
  assert.throws(() => ausschreibungVorschlaege(privat, JETZT), /beschädigt/);
  assert.equal(offeneFreigaben(privat, JETZT).fehler.length, 1);
});

test('offene Liste: älteste zuerst, nach dem Abhaken weg, erledigt heute gezählt', () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile('bb0002', { erfasst: vorTagen(1) }), zeile('bb0001', { erfasst: vorTagen(5) })]);
  schreibeStatus(privat, { geprueftAm: vorTagen(3), neu: [{ id: 'c-1', titel: 'Fliesen Halle' }] });
  const vorher = offeneFreigaben(privat, JETZT);
  assert.deepEqual(vorher.offen.map(v => v.quelle), ['entwurf', 'ausschreibung', 'entwurf']);
  assert.deepEqual(vorher.offen.map(v => v.seit), [vorTagen(5), vorTagen(3), vorTagen(1)]);
  assert.equal(vorher.erledigtHeute, 0);

  const nummer = vorher.offen[0].nummer;
  assert.deepEqual(hakeAb(privat, { nummer, status: 'erledigt', von: 'Ina Inhaber', jetzt: JETZT }), { ok: true, nummer, status: 'erledigt' });
  const nachher = offeneFreigaben(privat, JETZT);
  assert.equal(nachher.offen.length, 2);
  assert.ok(!nachher.offen.some(v => v.nummer === nummer));
  assert.equal(nachher.erledigtHeute, 1);

  hakeAb(privat, { nummer: nachher.offen[0].nummer, status: 'nicht-noetig', von: 'Ina Inhaber', jetzt: JETZT });
  assert.equal(offeneFreigaben(privat, JETZT).erledigtHeute, 2);
  // Ein Haken von gestern zählt nicht als "heute".
  const spaeter = new Date(JETZT.getTime() + 86_400_000);
  assert.equal(offeneFreigaben(privat, spaeter).erledigtHeute, 0);
});

test('Abhaken: Stand mit Status, Zeit und Benutzer; Datei 0600, Ordner 0700, kein Rest-tmp', () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile('cc0001')]);
  const nummer = freigabeNummer('entwurf', 'cc0001');
  hakeAb(privat, { nummer, status: 'nicht-noetig', von: 'Ina Inhaber', jetzt: JETZT });
  assert.deepEqual(liesAbgehakt(privat), { [nummer]: { status: 'nicht-noetig', am: JETZT.toISOString(), von: 'Ina Inhaber' } });
  assert.equal(fs.statSync(freigabenPfad(privat)).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.dirname(freigabenPfad(privat))).mode & 0o777, 0o700);
  assert.deepEqual(fs.readdirSync(path.dirname(freigabenPfad(privat))), ['freigaben.json']);
  // Erneutes Abhaken darf den Status ändern.
  hakeAb(privat, { nummer, status: 'erledigt', von: 'Ina Inhaber', jetzt: JETZT });
  assert.equal(liesAbgehakt(privat)[nummer].status, 'erledigt');
});

test('Abhaken: unbekannte Nummer und unbekannter Status werden abgelehnt, nichts wird geschrieben', () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile('dd0001')]);
  const nummer = freigabeNummer('entwurf', 'dd0001');
  assert.throws(() => hakeAb(privat, { nummer: 'F-000000', status: 'erledigt', jetzt: JETZT }), /Nummer unbekannt/);
  assert.throws(() => hakeAb(privat, { nummer: '../x', status: 'erledigt', jetzt: JETZT }), /Nummer unbekannt/);
  assert.throws(() => hakeAb(privat, { nummer: undefined, status: 'erledigt', jetzt: JETZT }), /Nummer unbekannt/);
  assert.throws(() => hakeAb(privat, { nummer, status: 'offen', jetzt: JETZT }), /Status unbekannt/);
  assert.throws(() => hakeAb(privat, { nummer, jetzt: JETZT }), /Status unbekannt/);
  assert.equal(fs.existsSync(freigabenPfad(privat)), false);
});

test('Abhak-Stand beschädigt: Fehler, Datei bleibt Byte für Byte stehen', () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile('ee0001')]);
  const kaputt = '{"F-123456": {"status": "erledigt"';
  fs.mkdirSync(path.dirname(freigabenPfad(privat)), { recursive: true });
  fs.writeFileSync(freigabenPfad(privat), kaputt);
  assert.throws(() => offeneFreigaben(privat, JETZT), /beschädigt/);
  assert.throws(() => hakeAb(privat, { nummer: freigabeNummer('entwurf', 'ee0001'), status: 'erledigt', jetzt: JETZT }), /beschädigt/);
  assert.equal(fs.readFileSync(freigabenPfad(privat), 'utf8'), kaputt);
  // Ein Array statt eines Objekts ist ebenso beschädigt.
  fs.writeFileSync(freigabenPfad(privat), '[]');
  assert.throws(() => liesAbgehakt(privat), /beschädigt/);
});

test('Datensparsamkeit: die Liste enthält weder Mail-Kennungen im Klartext noch Inhalte', () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile('ff0001', { betreff: 'Geheimer Betreff', absender: 'erika@example.net' })]);
  const v = entwurfVorschlaege(privat, JETZT);
  const json = JSON.stringify(v);
  assert.ok(!/Geheim|erika@/.test(json));
  assert.ok(!json.includes('ff0001"'), 'mailId steht nicht in der Liste, nur die Nummer');
});
