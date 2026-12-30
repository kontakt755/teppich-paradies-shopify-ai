// Fragen von Claude unter "Entscheidungen": Karte mit vorgewaehlter Empfehlung, Zaehler und Zeile auf Heute. Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../kern/zustand.mjs';

globalThis.document ||= { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } };
const FRAGE = { id: 'q-w-901-1', werkbankId: 'w-901', titel: 'Beispielaufgabe', frage: 'Welche Farbe für den Knopf?',
  optionen: [{ label: 'Grau', beschreibung: 'ruhig' }, { label: 'Braun', beschreibung: '' }], empfehlung: 'Grau',
  freitextErlaubt: true, gestellt: '2026-11-18T08:00:00Z', antwort: null, uebernommen: null };
const abrufe = [];
globalThis.fetch = async (url) => { if (String(url).startsWith('/api/freigaben/')) return { ok: true, json: async () => ({ offen: [], erledigtHeute: 0, fehler: [] }) }; // Freigabe-Liste: eigener Test
  abrufe.push(String(url)); return { ok: true, json: async () => ({ verfuegbar: true, offen: [FRAGE],
  beantwortet: [{ ...FRAGE, id: 'q-w-902-1', werkbankId: 'w-902', antwort: { label: 'Braun', freitext: null, von: 'Ina', am: '2026-11-17T10:00:00Z' } }],
  fehlerWartend: [{ id: 'F-005', erstelltAm: '2026-12-09T10:00:00Z', von: 'Mona', ort: 'Einkauf', dringend: true, text: 'Knopf tut nichts' }, { id: 'F-006', erstelltAm: '2026-12-10T10:00:00Z', von: 'Lena', ort: '', dringend: false, text: 'Bild fehlt' }] }) }; };

test('Entscheidungen: Fragen von Claude als Karte, Empfehlung zuerst und vorgewaehlt; Zahl fuer Menue und Heute', async () => {
  const { viewFreigaben, werkbankFragenOffen, werkbankFragenZeile } = await import('../ansichten/freigaben.mjs');
  state.tasks = []; state.capabilities = {}; state.route = { view: 'test', params: new URLSearchParams() };
  assert.match(viewFreigaben(), /Fragen von Claude werden geladen/);
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(abrufe, ['/api/werkbank/fragen'], 'einmal geladen');
  const html = viewFreigaben();
  assert.match(html, /<h2>Fragen von Claude \(1\)<\/h2>/);
  assert.match(html, /data-werkbank-frage="q-w-901-1"/);
  assert.match(html, /<h3>w-901 · Beispielaufgabe<\/h3>/);
  assert.match(html, /value="Grau" checked>.*Empfehlung/, 'Empfehlung vorgewaehlt und markiert');
  assert.doesNotMatch(html, /value="Braun" checked/);
  assert.match(html, /<textarea name="freitext"/);
  assert.equal((html.match(/btn-primary" type="submit">Antwort senden/g) || []).length, 1, 'eine Hauptaktion je Karte');
  assert.match(html, /Zuletzt entschieden \(1\) – gilt für alle Chats/);
  assert.equal(werkbankFragenOffen(), 3, 'eine Frage plus zwei Fehlermeldungen');
  assert.match(werkbankFragenZeile(), /1 Frage von Claude/);
  // Fehlermeldungen, die auf die Uebernahme warten: eigene Zeile, mit dringenden rot, und Karte unter Entscheidungen.
  assert.match(werkbankFragenZeile(), /class="notice crit fehler-wartet-zeile">.*2 Fehlermeldungen warten auf Übernahme<\/b>.*\(1 dringend\)/s);
  assert.match(html, /<h2>Fehlermeldungen warten auf Übernahme \(2\)<\/h2>/);
  assert.match(html, /badge p0">dringend<\/span> F-005 · Knopf tut nichts/);
  assert.match(html, /F-006 · Bild fehlt/);
  assert.equal(abrufe.length, 1, 'kein zweiter Abruf');
});

test('Karte nennt gekuerzten Text, ungekuerzte Fragen bekommen keinen Hinweis', async () => {
  const karte = async (fall, felder) => {
    const vorher = globalThis.fetch;
    globalThis.fetch = async url => (String(url).startsWith('/api/freigaben/') ? vorher(url) : { ok: true, json: async () => ({ verfuegbar: true, offen: [{ ...FRAGE, ...felder }], beantwortet: [] }) });
    try {
      const { viewFreigaben } = await import(`../ansichten/freigaben.mjs?fall=${fall}`);
      viewFreigaben(); await new Promise(r => setTimeout(r, 0));
      return viewFreigaben();
    } finally { globalThis.fetch = vorher; }
  };
  assert.match(await karte('gekuerzt', { gekuerzt: ['frage'] }), /Text gekürzt, vollständig in der Werkbank \(w-901\)\./);
  const ohne = await karte('ganz', {});
  assert.match(ohne, /data-werkbank-frage="q-w-901-1"/);
  assert.doesNotMatch(ohne, /Text gekürzt/);
});
