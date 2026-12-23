// Technik-Freigaben (GitHub) am Laden-PC (Paket CC-ROLLEN-BAU, 23.12.2026): Der Notzugang meldet sich als "inhaber" ohne
// Kuerzel. Er darf Technik-Aufgaben lesen, aber nicht freigeben, Status setzen oder kommentieren - das Detail zeigt dann
// keine Aktionsknoepfe. Durchgesetzt im Server (tests/rollen-laden-pc.test.mjs). Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../kern/zustand.mjs';
import { darfTechnikFreigeben, istNotzugang } from '../kern/sitzung.mjs';

const wurzel = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
const dialog = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
const toasts = [];
const element = () => ({ className: '', set textContent(t) { toasts.push(t); }, dataset: {}, children: [], append() {}, appendChild() {}, remove() {}, addEventListener() {} });
const toastRoot = { ...element(), appendChild() {}, children: [] };
globalThis.document ||= {};
Object.assign(globalThis.document, {
  querySelector: sel => (sel === '#sheetRoot' ? wurzel : sel === '#dialogRoot' ? dialog : sel === '#toastRoot' ? toastRoot : null),
  querySelectorAll: () => [], body: { style: {} }, addEventListener() {}, createElement: element, getElementById: () => null,
});
globalThis.fetch = () => new Promise(() => {});

const NOTZUGANG = { benutzer: { name: 'Inhaber', kuerzel: null, rolle: 'inhaber' } };
const INHABER = { benutzer: { name: 'Ina Inhaber', kuerzel: 'ina', rolle: 'inhaber' } };

test('darfTechnikFreigeben: Inhaber mit Konto und ohne Passwortschutz ja; Notzugang, Mitarbeiter, lesen nein', () => {
  const fall = session => { state.session = session; return [darfTechnikFreigeben(), istNotzugang()]; };
  assert.deepEqual(fall(INHABER), [true, false]);
  assert.deepEqual(fall(NOTZUGANG), [false, true]);
  assert.deepEqual(fall({ benutzer: { name: 'Max', kuerzel: 'max', rolle: 'mitarbeiter' } }), [false, false]);
  assert.deepEqual(fall({ benutzer: { name: 'Lena', kuerzel: 'lena', rolle: 'lesen' } }), [false, false]);
  assert.deepEqual(fall({ required: false, authenticated: true }), [true, false], 'ohne Passwort nur lokal: wie bisher');
});

test('Aufgaben-Detail: am Notzugang keine Aktionsknoepfe, nur der Hinweis; der Inhaber mit Konto behaelt sie', async () => {
  const { renderSheet } = await import('../bausteine/aufgaben-panel.mjs');
  state.tasks = [{ number: 9001, id: '#9001', title: 'Testfreigabe', open: true, status: 'review', labels: [], triage: [], statusConflicts: [], dependencies: [], acceptance: null, updatedAt: '2026-12-21T09:00:00Z', createdAt: '2026-12-20T09:00:00Z' }];
  state.capabilities = { actions: true };
  state.detailCache.set(9001, { events: [] });
  state.route = { view: 'heute', params: new URLSearchParams('task=9001') };
  state.session = NOTZUGANG;
  await renderSheet();
  assert.doesNotMatch(wurzel.innerHTML, /data-act=/);
  assert.match(wurzel.innerHTML, /Nur zum Lesen/);
  state.session = INHABER;
  await renderSheet();
  assert.match(wurzel.innerHTML, /data-act="comment"/);
  assert.doesNotMatch(wurzel.innerHTML, /Nur zum Lesen/);
});

const ENTSCHEIDUNG = { number: 9002, id: '#9002', title: 'Testentscheidung', open: true, status: 'freigabe', isDecision: true, labels: [], triage: [], statusConflicts: [],
  dependencies: [], decision: { question: 'Testfrage?', options: ['A', 'B'], recommendation: 'A' }, updatedAt: '2026-12-21T09:00:00Z', createdAt: '2026-12-20T09:00:00Z', priorityRank: 1 };

test('Entscheidungen: am Notzugang keine Freigeben/Ablehnen-Knoepfe, nur der Hinweis (PRUEF-CC-ROLLEN P2-2)', async () => {
  const { viewFreigaben } = await import('../ansichten/freigaben.mjs');
  state.tasks = [ENTSCHEIDUNG]; state.capabilities = { actions: true };
  state.route = { view: 'test', params: new URLSearchParams() };
  state.session = NOTZUGANG;
  const notzugang = viewFreigaben();
  assert.match(notzugang, /Testfrage\?/, 'die Entscheidung bleibt lesbar');
  assert.doesNotMatch(notzugang, /data-decide=/);
  assert.match(notzugang, /Nur zum Lesen/);
  state.session = INHABER;
  const inhaber = viewFreigaben();
  assert.match(inhaber, /data-decide="approve"/);
  assert.doesNotMatch(inhaber, /Nur zum Lesen/);
});

test('Aktionsdialog: am Notzugang zentral kein Dialog (auch nicht beim Ziehen im Board), der Inhaber bekommt ihn', async () => {
  const { openActionDialog } = await import('../bausteine/aktions-dialog.mjs');
  state.capabilities = { actions: true };
  state.session = NOTZUGANG;
  dialog.innerHTML = '';
  for (const act of ['approve', 'reject', 'comment', 'move']) openActionDialog(ENTSCHEIDUNG, act, act === 'move' ? { target: 'bereit' } : {});
  assert.equal(dialog.innerHTML, '', 'kein Formular, keine Begruendung umsonst getippt');
  assert.ok(toasts.some(t => /Nur zum Lesen/.test(t)));
  state.session = INHABER;
  try { openActionDialog(ENTSCHEIDUNG, 'approve'); } catch { /* das Formular braucht echte DOM-Knoten; gezeichnet ist es schon */ }
  assert.match(dialog.innerHTML, /Freigabe erteilen/);
});

test('Board: am Notzugang nichts ziehbar', async () => {
  const quelle = (await import('node:fs')).readFileSync(new URL('../ansichten/arbeit.mjs', import.meta.url), 'utf8');
  assert.match(quelle, /const canDrag = state\.capabilities\.actions === true && darfTechnikFreigeben\(\);/);
  const ereignisse = (await import('node:fs')).readFileSync(new URL('../ereignisse.mjs', import.meta.url), 'utf8');
  assert.match(ereignisse, /dragover[^\n]*darfTechnikFreigeben\(\)/);
});
