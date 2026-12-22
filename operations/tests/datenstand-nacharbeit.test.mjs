import './../../docs/ai-dashboard/tests/_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { nacharbeit } from '../lib/datenstand-nacharbeit.mjs';

const produkt = (id, titel, status = 'ACTIVE') => ({ adminUrl: `https://admin.example/products/${id}`, handle: `h-${id}`, titel, status, varianten: [{ id: `v${id}` }] });

function umgebung() {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-nacharbeit-'));
  const lexikon = (erstellt, produkte) => {
    fs.mkdirSync(path.join(privat, 'lexikon'), { recursive: true });
    fs.writeFileSync(path.join(privat, 'lexikon', 'produkte.json'), JSON.stringify({ erstellt, produkte }));
  };
  return { privat, lexikon, ordner: path.join(privat, 'routinen', 'datenstand') };
}

test('Produktvergleich: erster Lauf merkt, danach werden neue, entfernte und Statuswechsel gemeldet', () => {
  const { privat, lexikon, ordner } = umgebung();
  lexikon('2026-11-29T06:00:00Z', [produkt(1, 'Alpha'), produkt(2, 'Beta')]);
  const erster = nacharbeit(privat);
  assert.match(erster.zeilen[0], /Ausgangsstand 2 Produkte/);
  assert.equal(erster.mitteilung, null);
  lexikon('2026-11-30T06:00:00Z', [produkt(1, 'Alpha', 'DRAFT'), produkt(3, 'Gamma')]);
  const zweiter = nacharbeit(privat);
  assert.match(zweiter.zeilen[0], /2 \/ 2 Varianten · 1 neu, 1 entfernt, 1 Statuswechsel/);
  assert.equal(zweiter.mitteilung, '1 Produkt(e) aus dem Lexikon verschwunden: Beta');
  const [eintrag] = JSON.parse(fs.readFileSync(path.join(ordner, 'produkte-aenderungen.json'), 'utf8'));
  assert.deepEqual([eintrag.neu, eintrag.entfernt, eintrag.statuswechsel], [['Gamma'], ['Beta'], ['Alpha: ACTIVE → DRAFT']]);
  // Derselbe Lexikonstand wird nicht noch einmal gemeldet. Eigene Zeit: in derselben Millisekunde zaehlten Befunde noch als neu.
  assert.deepEqual(nacharbeit(privat, { jetzt: new Date(Date.now() + 60_000) }), { zeilen: [], mitteilung: null, fehler: null });
});

test('--trocken schreibt nichts', () => {
  const { privat, lexikon, ordner } = umgebung();
  lexikon('2026-11-30T06:00:00Z', [produkt(1, 'Alpha')]);
  nacharbeit(privat, { trocken: true });
  assert.equal(fs.existsSync(ordner), false);
});

test('Bestelluebersicht wird aus juengerer orders.json gebaut; kaputte Datei ist ein Fehler und laesst die alte Seite stehen', () => {
  const { privat } = umgebung();
  const ordner = path.join(privat, 'bestelluebersicht');
  const quelle = path.join(ordner, 'orders.json');
  const ziel = path.join(ordner, 'bestelluebersicht.html');
  fs.mkdirSync(ordner, { recursive: true });
  fs.writeFileSync(quelle, JSON.stringify({ orders: [], quellvarianten: [] }));
  const r = nacharbeit(privat);
  assert.deepEqual([r.zeilen, r.fehler], [['Bestelluebersicht neu gebaut.'], null]);
  assert.match(fs.readFileSync(ziel, 'utf8'), /<html/i);
  assert.deepEqual(nacharbeit(privat).zeilen, [], 'unveraenderte Quelle: nichts zu tun');
  const seite = fs.readFileSync(ziel, 'utf8');
  fs.writeFileSync(quelle, '{kaputt');
  fs.utimesSync(quelle, new Date(), new Date(Date.now() + 60_000));
  assert.match(nacharbeit(privat).fehler, /^Bestelluebersicht: /);
  assert.equal(fs.readFileSync(ziel, 'utf8'), seite);
});

test('Produktpruefung: schreibt den Stand, meldet bekannte Befunde nicht neu', () => {
  const { privat, lexikon } = umgebung();
  const status = path.join(privat, 'produktpruefung', 'status.json');
  lexikon('2026-11-30T06:00:00Z', [produkt(1, 'Alpha')]);
  nacharbeit(privat, { trocken: true });
  assert.equal(fs.existsSync(status), false, '--trocken schreibt nichts');
  const erst = nacharbeit(privat, { jetzt: new Date('2026-11-30T07:00:00Z') });
  assert.ok(erst.zeilen.some(z => /^Produktpruefung: \d+ offen, \d+ neu/.test(z)), erst.zeilen.join('\n'));
  const dann = nacharbeit(privat, { jetzt: new Date('2026-11-30T08:00:00Z') });
  assert.deepEqual(dann, { zeilen: [], mitteilung: null, fehler: null });
  const stand = JSON.parse(fs.readFileSync(status, 'utf8'));
  assert.equal(stand.geprueftAm, '2026-11-30T08:00:00.000Z');
  assert.ok(stand.befunde.length && stand.befunde.every(b => b.seit === '2026-11-30T07:00:00.000Z'));
});

test('Produktpruefung: ein eigener Fehler macht den Datenstand nicht rot und laesst den alten Stand stehen', () => {
  const { privat, lexikon } = umgebung();
  const status = path.join(privat, 'produktpruefung', 'status.json');
  fs.mkdirSync(path.dirname(status), { recursive: true });
  fs.writeFileSync(status, '{kaputt');
  lexikon('2026-11-30T06:00:00Z', [produkt(1, 'Alpha')]);
  const r = nacharbeit(privat);
  assert.equal(r.fehler, null);
  assert.ok(r.zeilen.some(z => z.startsWith('Produktpruefung: FEHLER')), r.zeilen.join('\n'));
  assert.equal(fs.readFileSync(status, 'utf8'), '{kaputt');
  // Ein Export ohne Ware darf den letzten Stand nicht leeren (sonst waere danach alles wieder "neu").
  fs.writeFileSync(status, '{"befunde":[{"schluessel":"x"}]}');
  lexikon('2026-11-30T07:00:00Z', []);
  const leer = nacharbeit(privat);
  assert.equal(leer.fehler, null);
  assert.equal(fs.readFileSync(status, 'utf8'), '{"befunde":[{"schluessel":"x"}]}');
});
