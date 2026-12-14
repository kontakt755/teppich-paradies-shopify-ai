import test from 'node:test';
import assert from 'node:assert/strict';
import { holeMitGeduld, classifyGedrosselt, classify } from '../menu-link-guard.mjs';

// #3035: HTTP 429 ist Ratenbegrenzung, kein toter Link.
const folge = (...status) => {
  const rest = [...status];
  const aufrufe = [];
  return { aufrufe, hole: async (url) => { aufrufe.push(url); return { status: rest.shift(), body: '' }; } };
};

test('429 wird nach Wartezeit wiederholt und dann normal bewertet', async () => {
  const f = folge(429, 200);
  const gewartet = [];
  const a = await holeMitGeduld('u', { hole: f.hole, warte: async (ms) => { gewartet.push(ms); }, wartezeitenMs: [5, 7] });
  assert.equal(a.status, 200);
  assert.deepEqual(gewartet, [5]);
  assert.equal(f.aufrufe.length, 2);
});

test('bleibt es bei 429, endet der Abruf nach allen Wartezeiten mit 429', async () => {
  const f = folge(429, 429, 429);
  const gewartet = [];
  const a = await holeMitGeduld('u', { hole: f.hole, warte: async (ms) => { gewartet.push(ms); }, wartezeitenMs: [5, 7] });
  assert.equal(a.status, 429);
  assert.deepEqual(gewartet, [5, 7]);
});

test('200 und 404 werden nicht wiederholt', async () => {
  for (const s of [200, 404]) {
    const f = folge(s);
    const a = await holeMitGeduld('u', { hole: f.hole, warte: async () => { throw new Error('darf nicht warten'); } });
    assert.equal(a.status, s);
    assert.equal(f.aufrufe.length, 1);
  }
});

test('gedrosselt heisst nicht pruefbar, 404 bleibt ein toter Link', () => {
  const g = classifyGedrosselt({ url: 'u', status: 429 });
  assert.equal(g.severity, 'offen');
  assert.equal(g.rule, 'MENU_LINK_UNGEPRUEFT');
  assert.equal(classify({ url: 'u', status: 404, body: '' }).rule, 'MENU_LINK_TOT');
});
