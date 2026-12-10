// Entscheidungen: Abschnitt "Vorbereitet - nur noch pruefen" (Freigabe-Liste). Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../kern/zustand.mjs';

// Minimale Seite: toast() braucht #toastRoot und createElement.
const element = () => ({ className: '', textContent: '', dataset: {}, children: [], append() {}, appendChild(k) { this.children.push(k); }, get firstElementChild() { return { remove: () => this.children.shift() }; }, remove() {} });
const toastRoot = element();
globalThis.document ||= {};
Object.assign(globalThis.document, {
  addEventListener() {}, querySelectorAll() { return []; }, getElementById() { return null; },
  querySelector: sel => (sel === '#toastRoot' ? toastRoot : null), createElement: element,
});
const abrufe = [];
let antwort;
globalThis.fetch = async (url, opt = {}) => {
  abrufe.push(`${opt.method || 'GET'} ${url}`);
  if (String(url).startsWith('/api/werkbank/')) return { ok: true, json: async () => ({ verfuegbar: true, offen: [], beantwortet: [] }) };
  return { ok: true, json: async () => antwort };
};

const MAIL = { nummer: 'F-aaaaaa', quelle: 'entwurf', art: 'Antwort-Entwurf prüfen', zusatz: 'Klasse F1', seit: '2026-12-01T08:00:00.000Z', link: 'https://mail.google.com/mail/u/0/#all/ab12cd34', intern: false };
const AUSSCHREIBUNG = { nummer: 'F-bbbbbb', quelle: 'ausschreibung', art: 'Neue Ausschreibung ansehen', zusatz: '<b>Bodenbelag</b> Rathaus', seit: null, link: '#/ausschreibungen', intern: true };
const EINKAUF = { nummer: 'F-dddddd', quelle: 'einkauf', art: 'Einkauf klären', zusatz: '#1067', seit: '2026-12-01T08:00:00.000Z', link: '#/einkauf?abq=%231067', intern: true, abhakbar: false };
const FREMD = { nummer: 'F-cccccc', quelle: 'entwurf', art: 'Antwort-Entwurf prüfen', zusatz: '', seit: null, link: 'javascript:alert(1)', intern: false };

test('Vorbereitet: Zeilen mit Nummer, Art, Zusatz, Links und Knöpfen; Werte maskiert, fremde Links ohne Knopf', async () => {
  const { viewFreigaben } = await import('../ansichten/freigaben.mjs');
  state.tasks = []; state.capabilities = {}; state.route = { view: 'test', params: new URLSearchParams() };
  antwort = { offen: [MAIL, AUSSCHREIBUNG, FREMD, EINKAUF], erledigtHeute: 2, fehler: [], quellen: [] };
  assert.match(viewFreigaben(), /Vorbereitetes wird geladen/);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(abrufe.filter(a => a.includes('/api/freigaben/liste')).length, 1, 'einmal geladen');
  const html = viewFreigaben();
  assert.match(html, /<h2>Vorbereitet – nur noch prüfen \(4\)<\/h2>/);
  assert.match(html, /heute abgehakt: 2/);
  assert.match(html, /data-freigabe="F-aaaaaa"/);
  assert.match(html, /Antwort-Entwurf prüfen/);
  assert.match(html, /<span>Klasse F1<\/span>/);
  assert.match(html, /href="https:\/\/mail\.google\.com\/mail\/u\/0\/#all\/ab12cd34" target="_blank" rel="noopener">In Gmail öffnen ↗/);
  assert.match(html, /href="#\/ausschreibungen">Ansehen<\/a>/);
  assert.doesNotMatch(html, /<b>Bodenbelag<\/b>/, 'Titel wird maskiert');
  assert.match(html, /&lt;b&gt;Bodenbelag&lt;\/b&gt; Rathaus/);
  assert.doesNotMatch(html, /javascript:/, 'fremde Adresse wird nie zum Link');
  // Einkauf klären: nur "Ansehen", nie "Erledigt" / "Nicht nötig" (verschwindet von selbst).
  const einkauf = html.slice(html.indexOf('data-freigabe="F-dddddd"'));
  assert.match(einkauf, /href="#\/einkauf\?abq=%231067">Ansehen<\/a>/);
  assert.doesNotMatch(einkauf, /data-freigabe-haken|data-freigabe-grund-auf/);
  assert.equal((html.match(/data-freigabe-haken="erledigt"/g) || []).length, 3);
  assert.equal((html.match(/data-freigabe-grund-auf/g) || []).length, 3, '"Nicht nötig" fragt zuerst nach dem Grund');
  assert.doesNotMatch(html, /Warum nicht nötig/, 'Gründe erst nach dem Klick');
  assert.ok(html.indexOf('Vorbereitet – nur noch prüfen') < html.indexOf('<h2>Offen ('), 'steht ganz oben, vor den offenen Entscheidungen');
});

test('Vorbereitet: "Nicht nötig" zeigt vier feste Gründe an der Zeile, ein Klick darauf schreibt mit Grund', async () => {
  const { freigabenKlick, viewFreigaben } = await import('../ansichten/freigaben.mjs');
  const auf = { dataset: { nummer: 'F-aaaaaa' } };
  const klick = (sel, knopf) => ({ target: { closest: s => (s === sel ? knopf : null) }, preventDefault() {} });
  assert.equal(freigabenKlick(klick('[data-freigabe-grund-auf]', auf)), true);
  let html = viewFreigaben();
  const zeile = html.slice(html.indexOf('data-freigabe="F-aaaaaa"'), html.indexOf('data-freigabe="F-bbbbbb"'));
  assert.match(zeile, /Warum nicht nötig\?/);
  for (const g of ['schon erledigt', 'Entwurf unbrauchbar', 'nicht relevant', 'doppelt']) assert.match(zeile, new RegExp(`>${g}</button>`));
  assert.equal((zeile.match(/data-freigabe-haken="nicht-noetig" data-grund=/g) || []).length, 4);
  assert.doesNotMatch(zeile, /data-freigabe-haken="erledigt"/, 'während der Frage keine zweite Aktion');
  assert.doesNotMatch(html.slice(html.indexOf('data-freigabe="F-bbbbbb"')), /Warum nicht nötig/, 'nur diese eine Zeile fragt');
  // Zurück bricht ab.
  assert.equal(freigabenKlick(klick('[data-freigabe-grund-zu]', {})), true);
  assert.doesNotMatch(viewFreigaben(), /Warum nicht nötig/);
  // Ein Klick auf einen Grund sendet Nummer, Status und Grund.
  freigabenKlick(klick('[data-freigabe-grund-auf]', auf));
  const gewaehlt = { dataset: { nummer: 'F-aaaaaa', freigabeHaken: 'nicht-noetig', grund: 'doppelt' }, disabled: false };
  const gesendet = [];
  const alt = globalThis.fetch;
  globalThis.fetch = async (url, opt = {}) => { if (opt.method === 'POST') gesendet.push(JSON.parse(opt.body)); return alt(url, opt); };
  antwort = { ok: true };
  assert.equal(freigabenKlick(klick('[data-freigabe-haken]', gewaehlt)), true);
  await new Promise(r => setTimeout(r, 0));
  globalThis.fetch = alt;
  assert.deepEqual(gesendet, [{ nummer: 'F-aaaaaa', status: 'nicht-noetig', grund: 'doppelt' }]);
  antwort = { offen: [], erledigtHeute: 1, fehler: [] };
  await new Promise(r => setTimeout(r, 0));
  assert.doesNotMatch(viewFreigaben(), /Warum nicht nötig/, 'nach dem Abhaken ist die Frage zu');
});

test('Vorbereitet: Klick auf Erledigt schreibt, meldet und lädt neu', async () => {
  const { freigabenKlick, viewFreigaben } = await import('../ansichten/freigaben.mjs');
  const knopf = { dataset: { nummer: 'F-aaaaaa', freigabeHaken: 'erledigt' }, disabled: false };
  const e = { target: { closest: sel => (sel === '[data-freigabe-haken]' ? knopf : null) }, preventDefault() {} };
  antwort = { ok: true };
  abrufe.length = 0;
  assert.equal(freigabenKlick({ target: { closest: () => null } }), false, 'fremde Klicks bleiben unberührt');
  assert.equal(freigabenKlick(e), true);
  assert.equal(knopf.disabled, true);
  await new Promise(r => setTimeout(r, 0));
  antwort = { offen: [], erledigtHeute: 3, fehler: [] };
  await new Promise(r => setTimeout(r, 0));
  assert.ok(abrufe.includes('POST /api/freigaben/abhaken'));
  assert.ok(abrufe.includes('GET /api/freigaben/liste'), 'danach neu geladen');
  assert.match(viewFreigaben(), /Nichts vorbereitet\./);
});

test('Vorbereitet: Ausfall einer Quelle steht als Hinweis da, nie als "Nichts vorbereitet"', async () => {
  const { viewFreigaben } = await import('../ansichten/freigaben.mjs');
  const { freigabenKlick } = await import('../ansichten/freigaben.mjs');
  antwort = { offen: [], erledigtHeute: 0, fehler: ['Ausschreibungen: status.json ist beschädigt'] };
  const knopf = { dataset: { nummer: 'F-aaaaaa', freigabeHaken: 'erledigt' }, disabled: false };
  freigabenKlick({ target: { closest: () => knopf }, preventDefault() {} });
  await new Promise(r => setTimeout(r, 5));
  await new Promise(r => setTimeout(r, 5));
  const html = viewFreigaben();
  assert.match(html, /Nicht vollständig: Ausschreibungen: status\.json ist beschädigt/);
  assert.doesNotMatch(html, /Nichts vorbereitet\./);
});

const AKTUELL = (name, zuletzt) => ({ name, zuletzt, ok: true, hinweis: '' });

test('Quellenstand: ruhige Zeile unter der Liste; nicht aktuelle Quelle in Warnfarbe mit Klartext, nie "Nichts vorbereitet"', async () => {
  const { viewFreigaben, freigabenKlick } = await import('../ansichten/freigaben.mjs');
  const vorMin = m => new Date(Date.now() - m * 60_000).toISOString();
  const laden = async daten => {
    antwort = daten;
    freigabenKlick({ target: { closest: () => ({ dataset: { nummer: 'F-aaaaaa', freigabeHaken: 'erledigt' }, disabled: false }) }, preventDefault() {} });
    await new Promise(r => setTimeout(r, 5));
    await new Promise(r => setTimeout(r, 5));
    return viewFreigaben();
  };
  // Alles aktuell, nichts offen: ruhiger Satz plus Stand-Zeile.
  let html = await laden({ offen: [], erledigtHeute: 0, fehler: [], quellen: [AKTUELL('Antwort-Entwürfe', vorMin(120)), AKTUELL('Ausschreibungen', '2026-11-30T03:30:00.000Z'), AKTUELL('Einkauf', vorMin(40))] });
  assert.match(html, /Nichts vorbereitet\./);
  assert.match(html, /Stand: <span>Antwort-Entwürfe vor 2 Std\.<\/span> · <span>Ausschreibungen \S+ \d\d:\d\d<\/span> · <span>Einkauf vor 40 Min\.<\/span>/);
  assert.doesNotMatch(html, /stand-warn|nicht aktualisiert/);
  // Eine Quelle veraltet: Warnung statt Leerzustand, Quelle in Warnfarbe.
  html = await laden({ offen: [], erledigtHeute: 0, fehler: [], quellen: [{ name: 'Antwort-Entwürfe', zuletzt: vorMin(60 * 30), ok: false, hinweis: 'zu alt' }, AKTUELL('Ausschreibungen', vorMin(60)), AKTUELL('Einkauf', vorMin(40))] });
  assert.doesNotMatch(html, /Nichts vorbereitet\./);
  assert.match(html, /Antwort-Entwürfe seit 30 Std\. nicht aktualisiert – die Liste kann unvollständig sein\./);
  assert.match(html, /<span class="stand-warn">Antwort-Entwürfe vor 30 Std\.<\/span>/);
  // Nie gelaufen.
  html = await laden({ offen: [EINKAUF], erledigtHeute: 0, fehler: [], quellen: [{ name: 'Einkauf', zuletzt: null, ok: false, hinweis: 'noch kein Export' }] });
  assert.match(html, /Einkauf noch nicht gelaufen – die Liste kann unvollständig sein\./);
  assert.match(html, /<span class="stand-warn">Einkauf noch kein Export<\/span>/);
  assert.match(html, /<h2>Vorbereitet – nur noch prüfen \(1\)<\/h2>/);
  // Unlesbare Quelle: steht schon als Fehler, nicht doppelt.
  html = await laden({ offen: [], erledigtHeute: 0, fehler: ['Einkauf: Bestelldaten nicht lesbar (beschädigt)'], quellen: [{ name: 'Einkauf', zuletzt: null, ok: false, hinweis: 'nicht lesbar' }] });
  assert.equal((html.match(/Einkauf/g) || []).length, 2, 'Fehlerzeile + Stand-Zeile, keine zweite Warnung');
  assert.doesNotMatch(html, /noch nicht gelaufen/);
});
