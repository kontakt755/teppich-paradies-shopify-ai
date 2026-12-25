// Baustein "Vorbereitet" (Freigabe-Liste) fuer Mitarbeiter und Inhaber: Zustaendigkeit, Sortierung, Knoepfe. Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../kern/zustand.mjs';

const element = () => ({ className: '', textContent: '', dataset: {}, children: [], append() {}, appendChild(k) { this.children.push(k); }, get firstElementChild() { return { remove: () => this.children.shift() }; }, remove() {} });
const toastRoot = element();
globalThis.document ||= {};
Object.assign(globalThis.document, {
  addEventListener() {}, querySelectorAll() { return []; }, getElementById() { return null; },
  querySelector: sel => (sel === '#toastRoot' ? toastRoot : null), createElement: element,
});
const abrufe = [];
const gesendet = [];
let antwort;
let postAntwort = { ok: true };
globalThis.fetch = async (url, opt = {}) => {
  abrufe.push(`${opt.method || 'GET'} ${url}`);
  if (opt.method === 'POST') { gesendet.push(JSON.parse(opt.body)); return { ok: true, json: async () => postAntwort }; }
  return { ok: true, json: async () => antwort };
};

const karte = (nummer, extra = {}) => ({ nummer, quelle: 'entwurf', art: 'Antwort-Entwurf prüfen', zusatz: '', seit: '2026-12-01T08:00:00.000Z', link: null, intern: false, abhakbar: true, zustaendig: null, ...extra });
const EINKAUF = karte('F-dddddd', { quelle: 'einkauf', art: 'Einkauf klären', zusatz: '#1067', link: '#/einkauf?abq=%231067', intern: true, abhakbar: false });
const FREI = karte('F-aaaaaa');
const MEINE = karte('F-bbbbbb', { zustaendig: { wer: 'test-mitarbeiter', seit: '2026-12-03T07:00:00.000Z', ich: true } });
const FREMDE = karte('F-cccccc', { zustaendig: { wer: '<b>test-kollegin</b>', seit: '2026-12-03T07:30:00.000Z', ich: false } });

const warten = () => new Promise(r => setTimeout(r, 5));
/** Liste "vom Server" laden: ein Klick auf einen Knopf holt sie nach dem POST neu - so wie im Betrieb. */
async function ladeListe(baustein, daten) {
  antwort = daten;
  const knopf = { dataset: { nummer: 'F-aaaaaa', freigabeUebernehmen: 'nehmen' }, disabled: false };
  baustein.freigabenKlick({ target: { closest: s => (s === '[data-freigabe-uebernehmen]' ? knopf : null) }, preventDefault() {} });
  await warten(); await warten();
}
const klick = (sel, knopf) => ({ target: { closest: s => (s === sel ? knopf : null) }, preventDefault() {} });

test('Sortierung: eigene Karten zuerst, dann freie, dann fremde - innerhalb jeder Gruppe die Reihenfolge der Liste', async () => {
  const b = await import('../bausteine/vorbereitet-liste.mjs');
  const ids = l => b.nachZustaendigkeit(l).map(v => v.nummer);
  assert.deepEqual(ids([FREMDE, FREI, EINKAUF, MEINE]), ['F-bbbbbb', 'F-aaaaaa', 'F-dddddd', 'F-cccccc']);
  assert.deepEqual(ids([FREI, EINKAUF]), ['F-aaaaaa', 'F-dddddd'], 'ohne Zuständige bleibt die Reihenfolge');
});

test('Zeilen: frei = "Ich kümmere mich"; bei mir = "Ich kümmere mich" + "Abgeben"; bei anderem = "<Name> kümmert sich" + "Ich kümmere mich", Name maskiert', async () => {
  const b = await import('../bausteine/vorbereitet-liste.mjs');
  state.session = { benutzer: { name: 'Test', rolle: 'mitarbeiter' } };
  state.route = { view: 'test', params: new URLSearchParams() };
  await ladeListe(b, { offen: [FREMDE, FREI, EINKAUF, MEINE], erledigtHeute: 0, fehler: [], quellen: [] });
  const html = b.vorbereitetBlock();
  const zeile = nr => html.slice(html.indexOf(`data-freigabe="${nr}"`)).split('<div class="row')[0];
  assert.match(zeile('F-aaaaaa'), /data-freigabe-uebernehmen="nehmen"[^>]*>Ich kümmere mich</);
  assert.match(zeile('F-aaaaaa'), /title="Trägt nur deinen Namen ein, damit es kein Kollege doppelt macht\. Es wird nichts gesendet\."/);
  assert.doesNotMatch(zeile('F-aaaaaa'), /kümmert sich|Abgeben|Übernehmen|Ich bin dran/);
  assert.match(zeile('F-bbbbbb'), /vorbereitet-dran ich">Ich kümmere mich</);
  assert.match(zeile('F-bbbbbb'), /data-freigabe-uebernehmen="abgeben"[^>]*>Abgeben</);
  assert.doesNotMatch(zeile('F-bbbbbb'), /data-freigabe-uebernehmen="nehmen"/);
  assert.match(zeile('F-cccccc'), /&lt;b&gt;test-kollegin&lt;\/b&gt; kümmert sich/);
  assert.doesNotMatch(html, /<b>test-kollegin/, 'Name wird maskiert');
  assert.match(zeile('F-cccccc'), /data-freigabe-uebernehmen="nehmen"[^>]*>Ich kümmere mich</, 'auch bei fremder Karte übernehmbar');
  // Einkauf klaeren: uebernehmbar, aber nie "Erledigt"/"Nicht nötig".
  assert.match(zeile('F-dddddd'), /data-freigabe-uebernehmen="nehmen"/);
  assert.doesNotMatch(zeile('F-dddddd'), /data-freigabe-haken|data-freigabe-grund-auf/);
  // Reihenfolge: eigene, freie, fremde.
  assert.ok(html.indexOf('F-bbbbbb') < html.indexOf('F-aaaaaa') && html.indexOf('F-dddddd') < html.indexOf('F-cccccc'));
  assert.match(html, /bei mir: 1/);
});

test('Übernehmen und Abgeben: POST mit Nummer und Aktion, Rückmeldung mit Vorgänger, danach neu geladen', async () => {
  const b = await import('../bausteine/vorbereitet-liste.mjs');
  gesendet.length = 0; abrufe.length = 0;
  const knopf = { dataset: { nummer: 'F-cccccc', freigabeUebernehmen: 'nehmen' }, disabled: false };
  postAntwort = { ok: true, zustaendig: { wer: 'test-mitarbeiter' }, vorher: 'test-kollegin' };
  assert.equal(b.freigabenKlick(klick('[data-freigabe-uebernehmen]', knopf)), true);
  assert.equal(knopf.disabled, true, 'gegen Doppelklick');
  await warten(); await warten();
  assert.deepEqual(gesendet, [{ nummer: 'F-cccccc', aktion: 'nehmen' }]);
  assert.ok(abrufe.includes('POST /api/freigaben/uebernehmen'));
  assert.ok(abrufe.includes('GET /api/freigaben/liste'), 'danach neu geladen');
  gesendet.length = 0;
  const ab = { dataset: { nummer: 'F-bbbbbb', freigabeUebernehmen: 'abgeben' }, disabled: false };
  postAntwort = { ok: true, zustaendig: null };
  assert.equal(b.freigabenKlick(klick('[data-freigabe-uebernehmen]', ab)), true);
  await warten(); await warten();
  assert.deepEqual(gesendet, [{ nummer: 'F-bbbbbb', aktion: 'abgeben' }]);
});

test('Heute (kompakt): nichts beim Laden und bei leerer Liste; nur die ersten Karten, der Rest hinter "weitere"; Warnung bleibt sichtbar', async () => {
  const b = await import('../bausteine/vorbereitet-liste.mjs');
  state.session = { benutzer: { name: 'Test', rolle: 'mitarbeiter' } };
  await ladeListe(b, { offen: [], erledigtHeute: 0, fehler: [], quellen: [{ name: 'Einkauf', zuletzt: new Date().toISOString(), ok: true, hinweis: '' }] });
  assert.equal(b.vorbereitetBlock({ kompakt: true }), '', 'nichts vorbereitet: auf Heute kein Abschnitt');
  assert.match(b.vorbereitetBlock(), /Nichts vorbereitet/, 'auf Entscheidungen weiter der ruhige Satz');
  const viele = Array.from({ length: 8 }, (_, i) => karte(`F-00000${i}`));
  await ladeListe(b, { offen: viele, erledigtHeute: 0, fehler: [], quellen: [] });
  const html = b.vorbereitetBlock({ kompakt: true });
  assert.match(html, /Vorbereitet – nur noch prüfen \(8\)/);
  assert.match(html, /<summary>3 weitere<\/summary>/);
  assert.equal((html.match(/data-freigabe="F-/g) || []).length, 8, 'alle da, drei davon eingeklappt');
  assert.ok(html.indexOf('<details class="vorbereitet-rest"') > html.indexOf('data-freigabe="F-000004"'));
  // Aufgeklappt bleibt aufgeklappt, wenn neu gezeichnet wird (Pruefung PRUEF-CC-ROLLEN P3).
  assert.doesNotMatch(html, /vorbereitet-rest"[^>]* open/);
  const auf = { dataset: { vorbereitetRest: 'alle' }, open: true };
  assert.equal(b.vorbereitetToggle({ target: { closest: s => (s === 'details[data-vorbereitet-rest]' ? auf : null) } }), true);
  assert.match(b.vorbereitetBlock({ kompakt: true }), /<details class="vorbereitet-rest" data-vorbereitet-rest="alle" open>/);
  auf.open = false;
  b.vorbereitetToggle({ target: { closest: () => auf } });
  assert.doesNotMatch(b.vorbereitetBlock({ kompakt: true }), /vorbereitet-rest"[^>]* open/);
  assert.equal(b.vorbereitetToggle({ target: { closest: () => null } }), false, 'fremder Aufklapper: nicht meiner');
  // Veraltete Quelle: auch bei leerer Liste ein Abschnitt (nie still leer).
  await ladeListe(b, { offen: [], erledigtHeute: 0, fehler: [], quellen: [{ name: 'Einkauf', zuletzt: '2026-12-01T00:00:00.000Z', ok: false, hinweis: 'Zahlstatus fehlt im Export – es werden alle offenen Bestellungen gezeigt, auch unbezahlte' }] });
  assert.match(b.vorbereitetBlock({ kompakt: true }), /Einkauf: Zahlstatus fehlt im Export/);
});

test('Rolle "lesen": kein Abschnitt, kein Abruf; Mitarbeiter und Inhaber laden', async () => {
  const b = await import('../bausteine/vorbereitet-liste.mjs');
  state.session = { benutzer: { name: 'Test', rolle: 'lesen' } };
  assert.equal(b.darfVorbereitet(), false);
  assert.equal(b.vorbereitetBlock(), '');
  state.session = { benutzer: { name: 'Test', rolle: 'inhaber' } };
  assert.equal(b.darfVorbereitet(), true);
  assert.equal(b.istMitarbeiter(), false);
  state.session = { benutzer: { name: 'Test', rolle: 'mitarbeiter' } };
  assert.equal(b.istMitarbeiter(), true);
  state.session = null;
  assert.equal(b.darfVorbereitet(), true, 'Notzugang ohne Benutzer gilt als Inhaber');
});

test('Karte "Lieferant hat geliefert": Klartext unter dem Titel (maskiert), Knopf "Auftrag öffnen", nicht abhakbar', async () => {
  const b = await import('../bausteine/vorbereitet-liste.mjs');
  state.session = { benutzer: { name: 'Test', rolle: 'mitarbeiter' } };
  state.route = { view: 'test', params: new URLSearchParams() };
  const GELIEFERT = karte('F-eeeeee', { quelle: 'nachlauf', art: 'Lieferant hat geliefert – Bestellung abschließen', zusatz: '#1234 · Rechnung vom 13.11.', klartext: 'Der Lieferant hat laut Rechnung vom 13.11. geliefert. <b>x</b>', link: '#/einkauf?abq=%231234', intern: true, abhakbar: false });
  const VERZUG = karte('F-ffffff', { quelle: 'nachlauf', art: 'Lieferung überfällig – nachfragen', zusatz: '#1235', link: '#/einkauf?ab=verzug', intern: true, abhakbar: false });
  await ladeListe(b, { offen: [GELIEFERT, VERZUG], erledigtHeute: 0, fehler: [], quellen: [] });
  const html = b.vorbereitetBlock();
  const zeile = nr => html.slice(html.indexOf(`data-freigabe="${nr}"`)).split('<div class="row')[0];
  assert.match(zeile('F-eeeeee'), /href="#\/einkauf\?abq=%231234">Auftrag öffnen</);
  assert.match(zeile('F-eeeeee'), /vorbereitet-klartext">Der Lieferant hat laut Rechnung vom 13\.11\. geliefert\. &lt;b&gt;x&lt;\/b&gt;</);
  assert.doesNotMatch(zeile('F-eeeeee'), /data-freigabe-haken|Nachfragen|<b>x/);
  assert.match(zeile('F-ffffff'), />Nachfragen</, 'Verzug behält seinen Knopf');
  assert.doesNotMatch(zeile('F-ffffff'), /vorbereitet-klartext/, 'ohne Klartext keine leere Zeile');
});

test('Vertretung: liegen gebliebene Karte eines anderen steht bei den freien und bittet ums Übernehmen', async () => {
  const b = await import('../bausteine/vorbereitet-liste.mjs');
  const LIEGT = { ...FREMDE, nummer: 'F-eeeeee', zustaendig: { ...FREMDE.zustaendig, liegt: true, werktage: 3 } };
  assert.deepEqual(b.nachZustaendigkeit([FREMDE, LIEGT, FREI, MEINE]).map(v => v.nummer), [MEINE.nummer, 'F-eeeeee', FREI.nummer, FREMDE.nummer]);
  state.session = { benutzer: { name: 'Test', rolle: 'mitarbeiter' } };
  state.route = { view: 'test', params: new URLSearchParams() };
  await ladeListe(b, { offen: [LIEGT], erledigtHeute: 0, fehler: [], quellen: [] });
  const html = b.vorbereitetBlock();
  assert.match(html, /vorbereitet-dran liegt"[^>]*>Liegt seit 3 Werktagen bei [^<]+ – bitte übernehmen</);
  assert.match(html, /data-freigabe-uebernehmen="nehmen"[^>]*>Ich kümmere mich</);
});

test('Laden-PC (Notzugang, Paket CC-ROLLEN-BAU): eigene Liste mit fuer=laden, Karten auch ohne Rolle "mitarbeiter"', async () => {
  const b = await import('../bausteine/vorbereitet-liste.mjs');
  // Der Notzugang meldet sich als Inhaber ohne Kuerzel (scripts/dashboard-auth.mjs).
  state.session = { benutzer: { name: 'Inhaber', kuerzel: null, rolle: 'inhaber' } };
  state.route = { view: 'test', params: new URLSearchParams() };
  abrufe.length = 0;
  antwort = { offen: [EINKAUF, FREI], erledigtHeute: 0, fehler: [], quellen: [] };
  assert.equal(b.vorbereitetOffen({ fuer: 'laden' }), null, 'vor dem Laden keine Zahl');
  b.ensureFreigabenListe({ fuer: 'laden' });
  await warten(); await warten();
  assert.ok(abrufe.includes('GET /api/freigaben/liste?fuer=laden'), 'der Server filtert die Arten des Ladens');
  const html = b.vorbereitetBlock({ kompakt: true, fuer: 'laden' });
  assert.match(html, /Vorbereitet – nur noch prüfen \(2\)/);
  assert.match(html, /Einkauf klären/);
  assert.equal(b.vorbereitetOffen({ fuer: 'laden' }), 2);
  // Ein Klick laedt jede schon geladene Liste neu - auch die des Ladens.
  abrufe.length = 0;
  const knopf = { dataset: { nummer: 'F-aaaaaa', freigabeUebernehmen: 'nehmen' }, disabled: false };
  b.freigabenKlick(klick('[data-freigabe-uebernehmen]', knopf));
  await warten(); await warten();
  assert.ok(abrufe.includes('GET /api/freigaben/liste?fuer=laden'));
});

test('Aufklapper "n weitere": ereignisse.mjs leitet das toggle-Ereignis an vorbereitetToggle weiter (Pruefung P3)', async () => {
  const fs = await import('node:fs');
  const quelle = fs.readFileSync(new URL('../ereignisse.mjs', import.meta.url), 'utf8');
  assert.match(quelle, /^import \{[^}]*\bvorbereitetToggle\b[^}]*\} from '\.\/bausteine\/vorbereitet-liste\.mjs';$/m, 'importiert');
  const hoerer = quelle.match(/document\.addEventListener\('toggle', e => \{([\s\S]*?)\}, true\);/);
  assert.ok(hoerer, 'toggle-Hoerer in der Einfangphase (toggle steigt nicht auf)');
  assert.match(hoerer[1], /if \(vorbereitetToggle\(e\)\) return;/);
  // Der Waehler im Baustein passt zum gezeichneten Attribut.
  const baustein = fs.readFileSync(new URL('../bausteine/vorbereitet-liste.mjs', import.meta.url), 'utf8');
  assert.match(baustein, /closest\?\.\('details\[data-vorbereitet-rest\]'\)/);
  assert.match(baustein, /<details class="vorbereitet-rest" data-vorbereitet-rest=/);
});

