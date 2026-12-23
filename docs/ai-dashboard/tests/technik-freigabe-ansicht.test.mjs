// Technik-Freigaben (GitHub) am Laden-PC (Paket CC-ROLLEN-BAU, 23.12.2026): Der Notzugang meldet sich als "inhaber" ohne
// Kuerzel. Er darf Technik-Aufgaben lesen, aber nicht freigeben, Status setzen oder kommentieren - das Detail zeigt dann
// keine Aktionsknoepfe. Durchgesetzt im Server (tests/rollen-laden-pc.test.mjs). Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../kern/zustand.mjs';
import { darfTechnikFreigeben, istNotzugang } from '../kern/sitzung.mjs';

const wurzel = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
globalThis.document ||= {};
Object.assign(globalThis.document, { querySelector: sel => (sel === '#sheetRoot' ? wurzel : null), querySelectorAll: () => [], body: { style: {} }, addEventListener() {} });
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
