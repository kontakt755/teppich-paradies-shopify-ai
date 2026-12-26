import test from 'node:test';
import assert from 'node:assert/strict';
import { leiteTodosAb } from '../lib/todos.mjs';
import { buendleStoerungen } from '../lib/stoerungen.mjs';

const JETZT = new Date('2026-11-03T12:00:00Z');
const mit = routinen => leiteTodosAb({ shopwache: { verfuegbar: false, routinen } }, { sicht: 'website', jetzt: JETZT });

test('neue Claude-Version: gelbes To-do, kein Ausfall; ohne Hinweis keins', () => {
  const r = { id: 'claude-stand', titel: 'Claude-Code-Stand', ok: true, stumm: false };
  assert.deepEqual(mit([r]).filter(t => t.id === 'ki-stand'), []);
  const t = mit([{ ...r, hinweis: 'neu 2.1.317' }]);
  assert.equal(t.find(x => x.id === 'ki-stand').ton, 'warn');
  assert.equal(t.find(x => x.id === 'routinen'), undefined);
});

test('Codex-Kontingent (Limit, 80 %, nicht lesbar) ist kein gestoerter Mac-Dienst, sondern ein gelber Hinweis', () => {
  for (const art of ['limit', 'woche-80', 'nicht-lesbar']) {
    const r = { id: 'codex-stand', titel: 'Codex-Kontingent', ok: false, art, meldung: `Codex ${art}, Reset 09.11.`, seit: '2026-11-03T11:00:00Z' };
    const t = mit([r]);
    assert.equal(t.find(x => x.id === 'routinen'), undefined, `${art}: kein rotes To-do`);
    const h = t.find(x => x.id === 'codex-kontingent');
    assert.equal(h?.ton, 'warn', `${art}: gelber Hinweis`);
    assert.match(h.kontext, /Reset 09\.11\./);
    assert.match(h.titel, /Codex/);
  }
  assert.equal(mit([{ id: 'codex-stand', titel: 'Codex-Kontingent', ok: true }]).find(x => x.id === 'codex-kontingent'), undefined);
});

test('echter Ausfall bleibt rot: andere Routine und unlesbare Codex-Statusdatei', () => {
  const t = mit([
    { id: 'codex-stand', titel: 'Codex-Kontingent', ok: false, art: 'limit', meldung: 'Codex am Limit', seit: '2026-11-03T11:00:00Z' },
    { id: 'postfach', titel: 'Postfach', ok: false, art: 'fehler', meldung: 'claude endete mit Fehler', seit: '2026-11-03T10:00:00Z' },
  ]);
  const rot = t.find(x => x.id === 'routinen');
  assert.equal(rot.ton, 'crit');
  assert.equal(rot.titel, 'Mac-Dienst gestört: Postfach');
  assert.doesNotMatch(rot.kontext, /Codex/);
  const kaputt = mit([{ id: 'codex-stand', titel: 'Codex-Kontingent', ok: false, art: 'unlesbar', meldung: 'Statusdatei unlesbar' }]);
  assert.equal(kaputt.find(x => x.id === 'routinen').ton, 'crit');
});

test('Befund eines Dienstes (dienst-status --befund): gelb, kein gestoerter Mac-Dienst', () => {
  const r = { id: 'dienst-postfach-zustellung', titel: 'Zustellung kontakt@ → verkauf@', ok: true, befund: true, hinweis: '2 Weiterleitung(en) fehlen bei verkauf@' };
  const t = mit([r]);
  assert.equal(t.find(x => x.id === 'routinen'), undefined);
  const b = t.find(x => x.id === 'befund-dienst-postfach-zustellung');
  assert.equal(b?.ton, 'warn');
  assert.match(b.kontext, /2 Weiterleitung/);
  assert.equal(mit([{ ...r, befund: false }]).find(x => x.id.startsWith('befund-')), undefined, 'Hinweis ohne Befund: nichts');
});

test('Befund behält Zeile und Text, auch wenn mehrere Technik-Meldungen gebündelt werden', () => {
  const befund = { id: 'dienst-preisverlauf', titel: 'Preisverlauf', ok: true, befund: true, hinweis: 'Bezugspreis zu hoch' };
  const codex = { id: 'codex-stand', titel: 'Codex-Kontingent', ok: false, art: 'limit', meldung: 'Codex am Limit' };
  const kaputt = { id: 'postfach', titel: 'Postfach', ok: false, art: 'exit', meldung: 'Exit 2', seit: '2026-11-03T10:00:00Z' };
  for (const routinen of [[befund, codex], [befund, codex, kaputt]]) {
    const b = buendleStoerungen(mit(routinen)).find(t => t.id === 'befund-dienst-preisverlauf');
    assert.match(b?.kontext || '', /Bezugspreis zu hoch/);
  }
  const buendel = buendleStoerungen(mit([befund, codex, kaputt])).find(t => t.id === 'stoerungen');
  assert.deepEqual(buendel.teilIds.filter(id => id.startsWith('befund-')), [], 'zählt nicht als Störung');
});
