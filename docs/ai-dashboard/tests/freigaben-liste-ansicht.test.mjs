// Entscheidungen: Abschnitt "Vorbereitet - nur noch pruefen" (Freigabe-Liste). Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../kern/zustand.mjs';

// Minimale Seite: toast() braucht #toastRoot und createElement.
const element = () => ({ className: '', textContent: '', dataset: {}, children: [], append() {}, appendChild(k) { this.children.push(k); }, remove() {} });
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
const FREMD = { nummer: 'F-cccccc', quelle: 'entwurf', art: 'Antwort-Entwurf prüfen', zusatz: '', seit: null, link: 'javascript:alert(1)', intern: false };

test('Vorbereitet: Zeilen mit Nummer, Art, Zusatz, Links und Knöpfen; Werte maskiert, fremde Links ohne Knopf', async () => {
  const { viewFreigaben } = await import('../ansichten/freigaben.mjs');
  state.tasks = []; state.capabilities = {}; state.route = { view: 'test', params: new URLSearchParams() };
  antwort = { offen: [MAIL, AUSSCHREIBUNG, FREMD], erledigtHeute: 2, fehler: [] };
  assert.match(viewFreigaben(), /Vorbereitetes wird geladen/);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(abrufe.filter(a => a.includes('/api/freigaben/liste')).length, 1, 'einmal geladen');
  const html = viewFreigaben();
  assert.match(html, /<h2>Vorbereitet – nur noch prüfen \(3\)<\/h2>/);
  assert.match(html, /heute abgehakt: 2/);
  assert.match(html, /data-freigabe="F-aaaaaa"/);
  assert.match(html, /Antwort-Entwurf prüfen/);
  assert.match(html, /<span>Klasse F1<\/span>/);
  assert.match(html, /href="https:\/\/mail\.google\.com\/mail\/u\/0\/#all\/ab12cd34" target="_blank" rel="noopener">In Gmail öffnen ↗/);
  assert.match(html, /href="#\/ausschreibungen">Ansehen<\/a>/);
  assert.doesNotMatch(html, /<b>Bodenbelag<\/b>/, 'Titel wird maskiert');
  assert.match(html, /&lt;b&gt;Bodenbelag&lt;\/b&gt; Rathaus/);
  assert.doesNotMatch(html, /javascript:/, 'fremde Adresse wird nie zum Link');
  assert.equal((html.match(/data-freigabe-haken="erledigt"/g) || []).length, 3);
  assert.equal((html.match(/data-freigabe-haken="nicht-noetig"/g) || []).length, 3);
  assert.ok(html.indexOf('Vorbereitet – nur noch prüfen') < html.indexOf('<h2>Offen ('), 'steht ganz oben, vor den offenen Entscheidungen');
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
