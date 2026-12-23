// "Heute", Kennzahlen des Inhabers: waehrend des Ladens "…", erst ein geladener Stand ohne Export heisst "nicht verfügbar".
// Pruefung 23.12.2026: die vier Kacheln zeigten bei jedem Oeffnen erst "nicht verfügbar" neben "Lade …".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const quelle = fs.readFileSync(new URL('../ansichten/heute.mjs', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from ['"][^'"]+['"];\n/gm, '').replace(/^export\s/gm, '');

function kennzahlen(k) {
  const api = vm.runInNewContext(`${quelle}\n({ kennzahlenBlock })`, {
    einkauf: { kennzahlen: k }, esc: s => String(s ?? ''), fmtDateTime: () => '23.12., 08:00', schnittJeBezahlter: () => null,
    state: { route: { params: new URLSearchParams() } },
  });
  return api.kennzahlenBlock();
}

test('laedt noch: "…" statt "nicht verfügbar"', () => {
  const html = kennzahlen(undefined);
  assert.match(html, /Lade …/);
  assert.doesNotMatch(html, /nicht verfügbar/);
  assert.match(html, /30 Tage: …/);
});

test('geladen, Export fehlt: "nicht verfügbar" mit Hinweis', () => {
  const html = kennzahlen({ verfuegbar: false });
  assert.match(html, /noch nicht exportiert/);
  assert.match(html, /nicht verfügbar/);
});

test('geladen mit Zahlen: Zahlen statt Platzhalter', () => {
  const html = kennzahlen({ verfuegbar: true, erstellt: '2026-12-23T07:00:00Z', zeitraeume: { 7: { bestellungen: 5, umsatz: 100, waehrung: 'EUR' }, 30: { bestellungen: 20, umsatz: 400, waehrung: 'EUR' } } });
  assert.match(html, />5</);
  assert.match(html, /30 Tage: 20/);
  assert.doesNotMatch(html, /…<\/div>/);
});
