// Ansicht "Laden" (#/laden): Knoepfe je Zeile. Nur erfundene Daten (Person A, Testkunde).
// Pruefung 23.12.2026: eigene Aufgaben liessen sich erst nach "Uebernehmen" abhaken, und von einem
// Rueckruf fuehrte im Laden (ohne Menue) kein Weg dorthin, wo er abgeschlossen wird.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { ladenTodos, liegtZuLange, teileSpalte } from '../lib/laden.mjs';
import { rueckweg } from '../ansichten/kunden/rueckrufe.mjs';

const JETZT = new Date('2026-12-23T10:00:00Z');
const vorTagen = n => new Date(JETZT.getTime() - n * 86400000).toISOString();

const quelle = fs.readFileSync(new URL('../ansichten/laden.mjs', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from ['"][^'"]+['"];\n/gm, '').replace(/^export\s/gm, '');

function zeichne(todos, { lesen = false } = {}) {
  const daten = { verfuegbar: true, personen: ['Person A'], jetzt: JETZT.toISOString(), mails: { eingerichtet: true, stand: JETZT.toISOString(), eintraege: [] }, todos };
  const api = vm.runInNewContext(`${quelle}\nladen.daten = __daten; ({ viewLaden })`, {
    __daten: daten, state: { route: { view: 'laden', params: new URLSearchParams() } },
    esc: s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
    toast: () => {}, since: () => 'seit 1 Std.', fetchEinkauf: async () => ({}), orgSchreiben: async () => ({}), render: () => {},
    istNurLesend: () => lesen, stoerungState: () => '', liegtZuLange, teileSpalte, wochenZeile: () => ({ text: '' }),
    document: { querySelector: () => null, querySelectorAll: () => [] }, URLSearchParams,
    seitGesternKarte: () => '<section>Seit gestern</section>', ueb: { formOffen: false },
  });
  return api.viewLaden();
}

const AUFGABE = { id: 'a1', art: 'Rolle schneiden', text: '3 m Testware', erstelltAm: vorTagen(1), erledigtAm: null };
const RUECKRUF = { orderId: '1001', kundenname: 'Testkunde', thema: 'Beratung', telefon: '030 1', datum: vorTagen(3), status: 'offen' };

test('eigene Aufgabe: "Erledigt" steht schon ohne Uebernehmen in der Zeile (ein Klick statt drei)', () => {
  const html = zeichne(ladenTodos({ aufgaben: [AUFGABE] }, { jetzt: JETZT }));
  assert.match(html, /data-laden-uebernehmen="aufgabe:a1"/);
  assert.match(html, /data-laden-erledigt="a1"/);
});

test('eigene Aufgabe, schon uebernommen: "Erledigt" genau einmal', () => {
  const [z] = ladenTodos({ aufgaben: [AUFGABE] }, { jetzt: JETZT });
  const html = zeichne([{ ...z, zustaendig: { wer: 'Person A', seit: vorTagen(0) } }]);
  assert.equal(html.match(/data-laden-erledigt="a1"/g)?.length, 1);
});

test('Rolle "lesen": kein Erledigt-Knopf, aber der Link zum Rueckruf', () => {
  const html = zeichne(ladenTodos({ aufgaben: [AUFGABE], rueckrufe: [RUECKRUF] }, { jetzt: JETZT }), { lesen: true });
  assert.doesNotMatch(html, /data-laden-erledigt/);
  assert.match(html, />Öffnen</);
});

test('Rueckruf: Link "Öffnen" in die Rueckrufliste des Auftrags, mit Rueckweg zum Laden', () => {
  const [z] = ladenTodos({ rueckrufe: [RUECKRUF] }, { jetzt: JETZT });
  assert.equal(z.href, '#/kunden?tab=rueckrufe&auftrag=1001&von=laden');
  const html = zeichne([z]);
  assert.match(html, /<a class="btn laden-knopf" href="#\/kunden\?tab=rueckrufe&amp;auftrag=1001&amp;von=laden">Öffnen<\/a>/);
});

test('andere Zeilen (eigene Aufgabe) tragen keinen Link', () => {
  const [z] = ladenTodos({ aufgaben: [AUFGABE] }, { jetzt: JETZT });
  assert.equal(z.href, undefined);
  assert.doesNotMatch(zeichne([z]), />Öffnen</);
});

test('Rueckrufliste: Rueckweg zum Laden, wenn der Sprung von dort kam, sonst zu Heute', () => {
  assert.match(rueckweg('laden'), /href="#\/laden">← Zurück zum Laden/);
  assert.match(rueckweg('heute'), /href="#\/heute">← Zurück zu Heute/);
  assert.match(rueckweg(null), /Zurück zu Heute/);
});
