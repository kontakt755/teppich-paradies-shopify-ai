import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { meldungenPfad, abgleichPfad, meldungAnlegen, alleMeldungen, abgleichSetzen } from '../lib/fehlermeldungen.mjs';
import {
  warteschlangePfad, einreihen, offeneEintraege, abhaken, werkbankEintrag, wartendeFuerAnzeige,
} from '../lib/fehler-warteschlange.mjs';
import { main } from '../scripts/fehlermeldungen.mjs';

const MONA = { name: 'Mona Mitarbeiter', kuerzel: 'mona', rolle: 'mitarbeiter' };
const T0 = new Date('2026-12-10T08:00:00.000Z');
const spaeter = (min) => new Date(T0.getTime() + min * 60_000);

function ordner() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-fehler-schlange-'));
  return { dir, md: meldungenPfad(dir), ad: abgleichPfad(dir), sd: warteschlangePfad(dir) };
}

function anlegen(md) {
  meldungAnlegen(md, {
    text: 'Knopf „Bestellt“ tut nichts. Danach springt die Seite nach oben.', ort: 'Einkauf', dringend: true,
    technik: { adresse: '#/einkauf', browser: 'Safari auf iPhone', breite: 390, fehler: ['TypeError: x ist undefined'], schritte: ['14:31 Einkauf geöffnet', '14:32 Knopf Bestellt'] },
  }, { von: MONA, jetzt: T0, version: 'abc1234' });
  meldungAnlegen(md, { text: 'Lexikon zeigt keine Bilder' }, { von: MONA, jetzt: spaeter(1) });
}

test('einreihen: jede Meldung genau einmal, auch bei mehrfachem Aufruf', () => {
  const { md, ad, sd } = ordner();
  anlegen(md);
  const r1 = einreihen(md, ad, sd, { jetzt: spaeter(5) });
  assert.deepEqual(r1.neu, ['F-001', 'F-002']);
  assert.deepEqual(r1.dringend, ['F-001']);
  assert.equal(r1.offen, 2);
  const roh = fs.readFileSync(sd, 'utf8');
  const r2 = einreihen(md, ad, sd, { jetzt: spaeter(20) });
  assert.deepEqual(r2.neu, [], 'zweiter Lauf legt nichts mehr ab');
  assert.equal(fs.readFileSync(sd, 'utf8'), roh, 'Datei bleibt unveraendert');
  meldungAnlegen(md, { text: 'Dritte Meldung hier' }, { von: MONA, jetzt: spaeter(30) });
  assert.deepEqual(einreihen(md, ad, sd, { jetzt: spaeter(31) }).neu, ['F-003']);
  assert.equal(fs.statSync(sd).mode & 0o777, 0o600);
});

test('einreihen ohne Meldungen: keine Datei, nichts offen', () => {
  const { md, ad, sd } = ordner();
  assert.deepEqual(einreihen(md, ad, sd), { neu: [], dringend: [], offen: 0 });
  assert.equal(fs.existsSync(sd), false);
});

test('Werkbank-Eintrag: alle Felder des Auftragstexts, ohne KI zusammengesetzt', () => {
  const { md, ad } = ordner();
  anlegen(md);
  const m = alleMeldungen(md, ad).find(x => x.id === 'F-001');
  const e = werkbankEintrag(m, spaeter(10));
  assert.equal(e.id, 'F-001');
  assert.equal(e.meldung, 'F-001');
  assert.equal(e.art, 'fehler');
  assert.equal(e.titel, 'Knopf „Bestellt“ tut nichts');
  assert.equal(e.gemeldetVon, 'Mona Mitarbeiter');
  assert.equal(e.gemeldetAm, T0.toISOString());
  assert.equal(e.dringend, true);
  assert.equal(e.quelle, 'teppich-dashboard');
  assert.equal(e.prio, 1);
  assert.equal(e.phase, 'heute');
  assert.equal(e.status, 'als-naechstes');
  assert.equal(e.bereich, 'dashboard');
  assert.equal(e.verweis, 'Meldung F-001');
  assert.deepEqual(e.bilder, []);
  assert.equal(e.verlauf.length, 1);
  assert.equal(e.erstellt, spaeter(10).toISOString());
  const zeilen = e.notiz.split('\n');
  assert.equal(zeilen[0], 'Blockiert die Arbeit.');
  assert.match(e.notiz, /Gemeldet von Mona Mitarbeiter im Teppich Dashboard, Seite „Einkauf“, am 10\.12\. 09:00\./);
  assert.match(e.notiz, /Letzte Schritte: Einkauf geöffnet → Knopf Bestellt/);
  assert.match(e.notiz, /Technik: Adresse #\/einkauf, Safari auf iPhone, 390 px, Stand abc1234\./);
  assert.match(e.notiz, /Letzte Fehler im Browser:\nTypeError/);
  const ohne = werkbankEintrag(alleMeldungen(md, ad).find(x => x.id === 'F-002'), spaeter(10));
  assert.equal(ohne.dringend, false);
  assert.doesNotMatch(ohne.notiz, /Blockiert/);
});

test('offen: Eintraege samt Bildpfaden; abhaken nimmt sie aus der Warteschlange und setzt "Bei der Technik"', () => {
  const { md, ad, sd } = ordner();
  anlegen(md);
  const offen = offeneEintraege(md, ad, sd, { jetzt: spaeter(5) });
  assert.deepEqual(offen.map(o => o.eintrag.id), ['F-001', 'F-002'], 'aelteste zuerst');
  assert.deepEqual(offen[0].bilder, []);
  const stand = abhaken(md, ad, sd, 'F-001', { jetzt: spaeter(6) });
  assert.equal(stand.status, 'uebernommen');
  assert.equal(stand.werkbankId, 'F-001');
  assert.deepEqual(offeneEintraege(md, ad, sd).map(o => o.eintrag.id), ['F-002']);
  // Einmal abgehakt, nie wieder neu eingereiht - auch nicht nach einem weiteren Lauf des Dienstes.
  assert.deepEqual(einreihen(md, ad, sd).neu, []);
  assert.equal(alleMeldungen(md, ad).find(m => m.id === 'F-001').status, 'uebernommen');
});

test('Uebernahme auf anderem Weg (fehler uebernommen --werkbank): faellt von selbst aus der Warteschlange', () => {
  const { md, ad, sd } = ordner();
  anlegen(md);
  einreihen(md, ad, sd);
  abgleichSetzen(md, ad, 'F-002', { status: 'uebernommen', werkbankId: 'F-002' });
  assert.deepEqual(wartendeFuerAnzeige(md, ad, sd).map(w => w.id), ['F-001']);
});

test('Anzeige: nur Nummer, Melder, Ort, dringend und gekuerzter Text - ohne Technik und Bilder', () => {
  const { md, ad, sd } = ordner();
  anlegen(md);
  const w = wartendeFuerAnzeige(md, ad, sd);
  assert.deepEqual(w.map(x => x.id), ['F-001', 'F-002']);
  assert.equal(w[0].dringend, true);
  assert.equal(w[0].von, 'Mona Mitarbeiter');
  assert.deepEqual(Object.keys(w[0]).sort(), ['dringend', 'erstelltAm', 'id', 'ort', 'text', 'von']);
});

test('Skript: offen gibt die Warteschlange aus, uebernommen ohne --werkbank hakt ab, Rueckmeldung (werkbank-stand) bleibt', () => {
  const { dir, md, ad, sd } = ordner();
  const vorher = process.env.TP_PRIVAT_DIR;
  process.env.TP_PRIVAT_DIR = dir;
  try {
    anlegen(md);
    const aus = [];
    const io = { aus: t => aus.push(t), fehler: t => aus.push(`FEHLER ${t}`) };
    assert.equal(main(['offen'], io), 0);
    const o = JSON.parse(aus.pop());
    assert.equal(o.offen, 2);
    assert.equal(o.eintraege[0].eintrag.id, 'F-001');
    assert.ok(fs.existsSync(sd), 'offen reiht vorher ein');
    assert.equal(main(['uebernommen', 'F-001'], io), 0);
    assert.equal(JSON.parse(aus.pop()).status, 'uebernommen');
    assert.equal(main(['offen'], io), 0);
    assert.deepEqual(JSON.parse(aus.pop()).eintraege.map(e => e.eintrag.id), ['F-002']);
    // abgleich (vom Dienst-Lauf genutzt): neu ist leer, F-001 laeuft, F-002 wartet.
    assert.equal(main(['abgleich'], io), 0);
    const d = JSON.parse(aus.pop());
    assert.deepEqual(d.neu, []);
    assert.deepEqual(d.laufend, [{ id: 'F-001', werkbankId: 'F-001' }]);
    assert.deepEqual(d.wartetAufUebernahme, ['F-002']);
    // Rueckmeldung an den Melder: Werkbank erledigt -> behoben, wie bisher.
    const items = path.join(dir, 'items');
    fs.mkdirSync(items);
    fs.writeFileSync(path.join(items, 'F-001.json'), JSON.stringify({ status: 'erledigt', ergebnis: 'Knopf speichert wieder.' }));
    assert.equal(main(['werkbank-stand', '--ordner', items], io), 0);
    assert.deepEqual(JSON.parse(aus.pop()).geaendert, [{ id: 'F-001', status: 'behoben', werkbank: 'erledigt' }]);
    assert.equal(alleMeldungen(md, ad).find(m => m.id === 'F-001').ergebnis, 'Knopf speichert wieder.');
    assert.equal(main(['einreihen'], io), 0);
    assert.deepEqual(JSON.parse(aus.pop()).neu, []);
  } finally {
    if (vorher === undefined) delete process.env.TP_PRIVAT_DIR; else process.env.TP_PRIVAT_DIR = vorher;
  }
});

test('beschaedigte Warteschlange: Fehler statt stilles Ueberschreiben', () => {
  const { md, ad, sd } = ordner();
  anlegen(md);
  fs.writeFileSync(sd, '{kaputt');
  assert.throws(() => einreihen(md, ad, sd), /beschädigt/);
  assert.equal(fs.readFileSync(sd, 'utf8'), '{kaputt');
});
