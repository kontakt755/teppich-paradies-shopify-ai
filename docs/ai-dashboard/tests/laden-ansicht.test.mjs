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

function zeichne(todos, { lesen = false, ware = undefined, vorbereitet = '', start = null } = {}) {
  const daten = { verfuegbar: true, personen: ['Person A'], jetzt: JETZT.toISOString(), mails: { eingerichtet: true, stand: JETZT.toISOString(), eintraege: [] }, todos, ware };
  const api = vm.runInNewContext(`${quelle}\nladen.daten = __daten; ({ viewLaden })`, {
    __daten: daten, state: { route: { view: 'laden', params: new URLSearchParams() } },
    esc: s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
    toast: () => {}, since: () => 'seit 1 Std.', fetchEinkauf: async () => ({}), orgSchreiben: async () => ({}), render: () => {},
    istNurLesend: () => lesen, stoerungState: () => '', liegtZuLange, teileSpalte, wochenZeile: () => ({ text: '' }),
    document: { querySelector: () => null, querySelectorAll: () => [] }, URLSearchParams,
    seitGesternKarte: () => '<section>Seit gestern</section>', ueb: { formOffen: false },
    vorbereitetBlock: opt => (opt?.fuer === 'laden' ? vorbereitet : 'FALSCHE-LISTE'), ensureFreigabenListe: () => {},
    startseiteGewaehlt: () => start, startseiteSetzen: () => {},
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

// Paket CC-ROLLEN-BAU (23.12.2026): Der Laden-PC arbeitet mit dem Notzugang - "Vorbereitet" stand nur fuer die Rolle
// "mitarbeiter" auf Heute, hier gar nicht. Die Seite steht jetzt im Menue und braucht einen Rueckweg.
test('Laden: "Vorbereitet" (Laden-Liste) direkt unter "Seit gestern", Rueckweg ins Menue', () => {
  const html = zeichne([], { vorbereitet: '<section class="card vorbereitet">Vorbereitet – nur noch prüfen (2)</section>' });
  assert.match(html, /Vorbereitet – nur noch prüfen \(2\)/);
  assert.doesNotMatch(html, /FALSCHE-LISTE/, 'die Liste mit den Laden-Arten, nicht die des Inhabers');
  assert.ok(html.indexOf('Seit gestern') < html.indexOf('Vorbereitet') && html.indexOf('Vorbereitet') < html.indexOf('laden-spalten'));
  assert.match(html, /href="#\/heute">Alle Bereiche</);
});

test('Laden: "Ware unterwegs" eingeklappt mit Zahl; Startwahl je Rechner, nicht fuer "lesen"', () => {
  const ware = { eingerichtet: true, fehler: null, stand: JETZT.toISOString(), eintraege: [{ schluessel: 'w1', von: 'Lieferant A', text: 'Rechnung 1', alter: 'heute' }, { schluessel: 'w2', von: 'Lieferant B', text: 'Rechnung 2', alter: 'heute' }] };
  const html = zeichne([], { ware });
  assert.match(html, /<details class="laden-kuemmert" data-laden="ware"><summary><h2 id="laden-ware" class="laden-ware-titel">Ware unterwegs \(2\)<\/h2><\/summary>/);
  assert.match(html, /data-laden-startseite>/, 'ohne Wahl nicht angehakt');
  assert.match(zeichne([], { start: 'laden' }), /data-laden-startseite checked/);
  assert.doesNotMatch(zeichne([], { lesen: true }), /data-laden-startseite/);
});

/** Ansicht mit Klickweg: `offen` sind die im Dokument aufgeklappten Teile, `render` zeichnet wie im Betrieb neu. */
function bediene({ ware } = {}) {
  const u = { html: '', offen: [], gesetzt: [], hinweise: [] };
  const daten = { verfuegbar: true, personen: ['Person A'], jetzt: JETZT.toISOString(), mails: { eingerichtet: true, stand: JETZT.toISOString(), eintraege: [] }, todos: [], ware };
  const api = vm.runInNewContext(`${quelle}\nladen.daten = __daten; ({ viewLaden, ladenKlick })`, {
    __daten: daten, state: { route: { view: 'laden', params: new URLSearchParams() } }, esc: s => String(s ?? ''),
    toast: t => u.hinweise.push(t), since: () => '', fetchEinkauf: async () => ({}), orgSchreiben: async () => ({}), render: () => { u.html = api.viewLaden(); },
    istNurLesend: () => false, stoerungState: () => '', liegtZuLange, teileSpalte, wochenZeile: () => ({ text: '' }),
    document: { querySelector: () => null, querySelectorAll: s => (s === '#main details[data-laden]' ? u.offen : []) }, URLSearchParams,
    seitGesternKarte: () => '', ueb: { formOffen: false }, vorbereitetBlock: () => '', ensureFreigabenListe: () => {},
    startseiteGewaehlt: () => null, startseiteSetzen: v => u.gesetzt.push(v),
  });
  u.html = api.viewLaden();
  u.klick = (attribut, el = {}) => api.ladenKlick({ target: { closest: s => (s === `[${attribut}]` ? el : null) } });
  return u;
}

test('Laden: "Ware unterwegs" bleibt nach "Aufgabe dazu" so, wie es war - auf oder zu (Pruefung 25.12.2026)', () => {
  const u = bediene({ ware: { eingerichtet: true, fehler: null, eintraege: [{ schluessel: 'w1', von: 'Lieferant A', text: 'Rechnung 1' }] } });
  assert.match(u.html, /data-laden="ware"><summary>/, 'zuerst zu');
  u.offen = [{ dataset: { laden: 'ware' }, open: true }];
  assert.equal(u.klick('data-laden-neu'), true);
  assert.match(u.html, /data-laden="ware" open>/, 'aufgeklappt bleibt offen');
  u.offen = [{ dataset: { laden: 'ware' }, open: false }];
  u.klick('data-laden-abbrechen');
  assert.match(u.html, /data-laden="ware"><summary>/, 'zugeklappt bleibt zu');
});

test('Laden: der Haken "hier starten" speichert die Wahl und nimmt sie zurueck', () => {
  const u = bediene();
  assert.equal(u.klick('data-laden-startseite', { checked: true }), true);
  assert.equal(u.klick('data-laden-startseite', { checked: false }), true);
  assert.deepEqual(u.gesetzt, ['laden', null]);
  assert.match(u.hinweise[0], /startet ab jetzt mit „Laden“/);
  assert.match(u.html, /Öffnet sich trotzdem „Heute“, ist es ein Lesezeichen/, 'sagt, wann die Wahl nicht greift');
});
