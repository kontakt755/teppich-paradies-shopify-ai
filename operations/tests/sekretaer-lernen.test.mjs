import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { merkeAktion, neueVorschlaege, leseLernbuch, erkenneFilterBefehl, fuehreFilterBefehlAus, filterTakt, merkeLektion, LERN_SCHWELLE, FILTER_TAKT_MIN, lernPfad } from '../lib/sekretaer-lernen.mjs';
import { istFesterBefehl } from '../lib/sekretaer-fragen.mjs';

const JETZT = new Date('2026-12-07T09:00:00Z');
function privat(t) { const p = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-lernen-')); t.after(() => fs.rmSync(p, { recursive: true, force: true })); return p; }

test('Lernen: ab 3 gleichen Verschiebungen ein Vorschlag, nie bei Zurueckgeholtem, nie doppelt', t => {
  const p = privat(t);
  for (let i = 0; i < LERN_SCHWELLE - 1; i += 1) merkeAktion(p, { aktion: 'verschieben', ablage: 'Werbung', absender: ['News@Shop.example'] }, JETZT);
  assert.deepEqual(neueVorschlaege(p, JETZT), []);
  merkeAktion(p, { aktion: 'verschieben', ablage: 'Werbung', absender: ['news@shop.example', 'kein-absender'] }, JETZT);
  for (let i = 0; i < 3; i += 1) merkeAktion(p, { aktion: 'verschieben', ablage: 'Werbung', absender: ['kunde@kunde.example'] }, JETZT);
  merkeAktion(p, { aktion: 'zurueck', absender: ['kunde@kunde.example'] }, JETZT);
  const neu = neueVorschlaege(p, JETZT);
  assert.deepEqual(neu.map(r => [r.nr, r.absender, r.ablage, r.status]), [[1, 'news@shop.example', 'Werbung', 'vorgeschlagen']]);
  assert.deepEqual(neueVorschlaege(p, JETZT), [], 'nicht doppelt');
  assert.equal(fs.statSync(lernPfad(p)).mode & 0o777, 0o600);
  const roh = fs.readFileSync(lernPfad(p), 'utf8');
  assert.ok(!/betreff|subject/i.test(roh), 'nur Adresse und Zaehler');
});

test('Filterbefehle: F1 ja/nein/aus, Liste; feste Befehle gehen nie an die KI', t => {
  const p = privat(t);
  for (let i = 0; i < 3; i += 1) merkeAktion(p, { aktion: 'verschieben', ablage: 'Werbung', absender: ['news@shop.example'] }, JETZT);
  neueVorschlaege(p, JETZT);
  assert.deepEqual(erkenneFilterBefehl('F1 ja'), { nr: 1, aktion: 'ja' });
  assert.deepEqual(erkenneFilterBefehl('filter'), { aktion: 'liste' });
  assert.equal(erkenneFilterBefehl('Frage zu F1'), null);
  assert.equal(istFesterBefehl('F1 ja'), true);
  assert.equal(istFesterBefehl('Filter'), true);
  assert.match(fuehreFilterBefehlAus(p, { nr: 1, aktion: 'ja' }, JETZT), /F1 aktiv/);
  assert.match(fuehreFilterBefehlAus(p, { aktion: 'liste' }, JETZT), /F1 aktiv: news@shop\.example → nach „Werbung“/);
  assert.match(fuehreFilterBefehlAus(p, { nr: 9, aktion: 'ja' }, JETZT), /kenne ich nicht/);
  // Zurueckholen schaltet die Regel ab.
  merkeAktion(p, { aktion: 'zurueck', absender: ['news@shop.example'] }, JETZT);
  assert.equal(leseLernbuch(p).regeln[0].status, 'aus');
});

test('Filtertakt: meldet Vorschlag einmal, wendet aktive Regel hoechstens alle 15 Minuten an', async t => {
  const p = privat(t);
  for (let i = 0; i < 3; i += 1) merkeAktion(p, { aktion: 'verschieben', ablage: 'Werbung', absender: ['news@shop.example'] }, JETZT);
  const gesendet = [];
  const aufrufe = [];
  const beobachtet = [];
  const deps = { privat: p, senden: async x => gesendet.push(x), zugangLesen: () => ({ zugang: { benutzer: 'a', passwort: 'test-passwort' } }),
    suchen: async (_z, a) => (a === 'news@shop.example' ? ['aa1', 'aa2'] : []),
    verschieben: async (_z, ziel, ablage) => { aufrufe.push([ziel.verlaeufe, ablage]); return { verschoben: ziel.verlaeufe, fehlt: [], absender: {} }; },
    beobachten: async ({ eigene }) => { beobachtet.push([...eigene]); return 0; }, eigeneVerlaeufe: () => new Set() };
  assert.deepEqual(await filterTakt({ ...deps, jetzt: JETZT }), { gemeldet: 1, verschoben: 0, gelernt: 0 });
  assert.match(gesendet[0], /F1: Mails von news@shop\.example .* „F1 ja“/);
  assert.deepEqual(await filterTakt({ ...deps, jetzt: JETZT }), { gemeldet: 0, verschoben: 0, gelernt: 0 }, 'nur einmal melden (Takt: schon gelaufen)');
  fuehreFilterBefehlAus(p, { nr: 1, aktion: 'ja' }, JETZT);
  const spaeter = new Date(JETZT.getTime() + FILTER_TAKT_MIN * 60_000);
  assert.deepEqual(await filterTakt({ ...deps, jetzt: spaeter }), { gemeldet: 0, verschoben: 2, gelernt: 0 });
  assert.deepEqual(beobachtet.at(-1), ['aa1', 'aa2'], 'gefilterte Verlaeufe zaehlen nicht als selbst verschoben');
  assert.deepEqual(aufrufe, [[['aa1', 'aa2'], 'Werbung']]);
  const bald = new Date(spaeter.getTime() + (FILTER_TAKT_MIN - 1) * 60_000);
  assert.deepEqual(await filterTakt({ ...deps, jetzt: bald }), { gemeldet: 0, verschoben: 0, gelernt: 0 }, 'Takt');
  assert.equal(leseLernbuch(p).regeln[0].verschoben, 2);
  // Filter-Verschiebungen zaehlen nicht als neues Lernen.
  assert.equal(leseLernbuch(p).absender['news@shop.example'].ablagen.Werbung, 3);
});

test('Lektionen: ohne Doppel, hoechstens 100', t => {
  const p = privat(t);
  merkeLektion(p, 'Rechnungen von Lieferant A nie verschieben', JETZT);
  merkeLektion(p, 'Rechnungen von Lieferant A nie verschieben', JETZT);
  for (let i = 0; i < 120; i += 1) merkeLektion(p, `Regel ${i}`, JETZT);
  const n = leseLernbuch(p).notizen;
  assert.equal(n.length, 100);
  assert.equal(n.at(-1).text, 'Regel 119');
  assert.throws(() => merkeLektion(p, '   ', JETZT), /leer/);
});

test('Mitlernen: selbst in Gmail verschoben zaehlt, eigene Verschiebungen, Geloeschtes und eigene Adressen nicht', async t => {
  const { beobachtePosteingang, utf7Zurueck } = await import('../lib/sekretaer-lernen.mjs');
  const p = privat(t);
  assert.equal(utf7Zurueck('AB &- verf&APw-gbar'), 'AB & verfügbar');
  // Takt 1: vier Verlaeufe im Posteingang.
  let lage = 1;
  const sitzung = async (_z, arbeit) => arbeit({
    suche: async () => (lage === 1 ? [1, 2, 3, 4] : []),
    daten: async uids => uids.map(u => ({ uid: u, id: `m${u}`, thread: `t${u}`,
      labels: lage === 1 ? ['\\Inbox'] : { 1: ['07 AB und Lieferscheine'], 2: [], 3: ['Werbung'], 4: ['Werbung'] }[u] })).filter(x => !(lage === 2 && x.uid === 2 && false)),
    absender: async uids => uids.map(u => ({ id: `m${u}`, adressen: [{ 1: ['ab@lieferant-a.example'], 2: ['weg@x.example'], 3: ['news@shop.example'], 4: ['kontakt@teppich-paradies.net'] }[u][0]] })),
  });
  assert.equal(await beobachtePosteingang({ privat: p, zugang: {}, jetzt: JETZT, sitzung }), 0, 'erster Takt merkt nur');
  lage = 2;
  // t3 hat der Sekretaer selbst verschoben (Zuruf): zaehlt nicht doppelt.
  const n = await beobachtePosteingang({ privat: p, zugang: {}, jetzt: JETZT, sitzung, eigene: new Set(['t3']) });
  const a = leseLernbuch(p).absender;
  assert.equal(n, 3);
  assert.deepEqual(a['ab@lieferant-a.example'].ablagen, { '07 AB und Lieferscheine': 1 });
  assert.deepEqual(a['weg@x.example'].ablagen, { '(archiviert)': 1 });
  assert.equal(a['news@shop.example'], undefined);
  assert.equal(a['kontakt@teppich-paradies.net'], undefined, 'eigene Adresse nie');
});
