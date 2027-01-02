// Bodenwissen anlegen (scripts/bodenwissen-anlegen.mjs): Plan, Schreiben, Rueckweg und
// Gegenprobe gegen eine nachgebaute Admin-API im Speicher - ohne Netz.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { argumente, plan, laufe, sollLaden, DEFINITIONEN, SEITEN } from '../../scripts/bodenwissen-anlegen.mjs';

const eintrag = (type, handle, felder) => ({ type, handle, fields: Object.entries(felder).map(([key, value]) => ({ key, value })) });
const soll = () => ({
  tp_lexikon: [
    eintrag('tp_lexikon', 'velours', { begriff: 'Velours', kurz: 'Kurz.', gruppe: 'Teppichboden', synonyme: '["Velour"]' }),
    eintrag('tp_lexikon', 'trittschall', { begriff: 'Trittschall', kurz: 'Kurz.', gruppe: 'Untergrund', artikel: 'teppichboden-trittschall' }),
  ],
  tp_bodenproblem: [eintrag('tp_bodenproblem', 'wellen', { symptom: 'Wellen', belag: 'Teppichboden', ursachen: '["a"]', artikel: 'x', profi_noetig: 'true' })],
  gesperrt: [],
});

/** Admin-API im Speicher: versteht genau die Abfrage und die Mutationen des Skripts. */
function shop(start = {}) {
  let nr = 0;
  const id = (art) => `gid://shopify/${art}/${++nr}`;
  const z = { definitionen: {}, eintraege: { tp_lexikon: [], tp_bodenproblem: [] }, seiten: [], weiterleitungen: [], mutationen: [], ...start };
  const frage = () => ({
    lexDef: z.definitionen.tp_lexikon ?? null,
    probDef: z.definitionen.tp_bodenproblem ?? null,
    lex: { nodes: z.eintraege.tp_lexikon, pageInfo: { hasNextPage: false } },
    prob: { nodes: z.eintraege.tp_bodenproblem, pageInfo: { hasNextPage: false } },
    pages: { nodes: z.seiten },
    urlRedirects: { nodes: z.weiterleitungen },
  });
  const schreibe = (mutation, v) => {
    const name = /\{\s*(\w+)\(/.exec(mutation)[1];
    z.mutationen.push(name);
    if (z.fehlerBei === name) return { [name]: { userErrors: [{ message: 'kaputt', code: 'INVALID' }] } };
    const alle = [...z.eintraege.tp_lexikon, ...z.eintraege.tp_bodenproblem];
    if (name === 'metaobjectDefinitionCreate') {
      z.definitionen[v.d.type] = { id: id('MetaobjectDefinition'), fieldDefinitions: v.d.fieldDefinitions.map((x) => ({ key: x.key })) };
      return { [name]: { metaobjectDefinition: { id: z.definitionen[v.d.type].id, type: v.d.type }, userErrors: [] } };
    }
    if (name === 'metaobjectCreate') {
      const neu = { id: id('Metaobject'), handle: v.m.handle, fields: v.m.fields };
      z.eintraege[v.m.type].push(neu);
      return { [name]: { metaobject: { id: neu.id, handle: neu.handle }, userErrors: [] } };
    }
    if (name === 'metaobjectUpdate') {
      const e = alle.find((x) => x.id === v.id);
      for (const neu of v.m.fields) {
        const alt = e.fields.find((x) => x.key === neu.key);
        if (alt) alt.value = neu.value || null; else e.fields.push({ ...neu });
      }
      return { [name]: { metaobject: { id: e.id, handle: e.handle }, userErrors: [] } };
    }
    if (name === 'pageCreate') {
      const neu = { id: id('Page'), ...v.p };
      z.seiten.push(neu);
      return { [name]: { page: neu, userErrors: [] } };
    }
    if (name === 'pageUpdate') {
      const s = z.seiten.find((x) => x.id === v.id);
      Object.assign(s, v.p);
      return { [name]: { page: s, userErrors: [] } };
    }
    if (name === 'urlRedirectDelete') {
      z.weiterleitungen = z.weiterleitungen.filter((x) => x.id !== v.id);
      return { [name]: { deletedUrlRedirectId: v.id, userErrors: [] } };
    }
    throw new Error(`Mutation im Test nicht nachgebaut: ${name}`);
  };
  return { z, frage, schreibe };
}

const ordner = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-bw-test-'));
const still = { log: () => {} };
const umleitung = () => [{ id: 'gid://shopify/UrlRedirect/9', path: '/pages/bodenlexikon', target: '/pages/ratgeber' }];

test('Argumente: Trockenlauf ist Standard, unbekannte Option bricht ab', () => {
  assert.deepEqual({ ...argumente([]), ausgabe: null }, { schreiben: false, veroeffentlichen: false, ausgabe: null, ist: null });
  assert.throws(() => argumente(['--ist', 'x.json', '--schreiben']), /nur im Trockenlauf/);
  assert.equal(argumente(['--schreiben', '--veroeffentlichen']).veroeffentlichen, true);
  assert.throws(() => argumente(['--live']), /unbekannte Option/);
  assert.throws(() => argumente(['--ausgabe']), /ohne Wert/);
});

test('Trockenlauf schreibt nichts in den Shop, nur plan.json', () => {
  const s = shop();
  const aus = ordner();
  const e = laufe({ schreiben: false, veroeffentlichen: true, ausgabe: aus }, s, { soll: soll(), ...still });
  assert.deepEqual(s.z.mutationen, []);
  assert.equal(e.plan.schritte.length, 2 + 3 + 3);
  assert.ok(fs.existsSync(path.join(aus, 'plan.json')));
  assert.ok(!fs.existsSync(path.join(aus, 'rollback.json')));
});

test('leerer Shop: alles anlegen, Seiten ohne --veroeffentlichen verborgen, zweiter Lauf schreibt nichts', () => {
  const s = shop({ weiterleitungen: umleitung() });
  const aus = ordner();
  const e = laufe({ schreiben: true, veroeffentlichen: false, ausgabe: aus }, s, { soll: soll(), ...still });
  assert.equal(e.fehler.length, 0);
  assert.equal(e.rest.schritte.length, 0);
  assert.equal(s.z.eintraege.tp_lexikon.length, 2);
  assert.deepEqual(s.z.seiten.map((x) => [x.handle, x.templateSuffix, x.isPublished]), SEITEN.map((x) => [x.handle, x.templateSuffix, false]));
  // Solange die Seite verborgen ist, bleibt die alte Weiterleitung stehen.
  assert.equal(s.z.weiterleitungen.length, 1);
  const vorher = s.z.mutationen.length;
  const zweiter = laufe({ schreiben: true, veroeffentlichen: false, ausgabe: aus }, s, { soll: soll(), ...still });
  assert.equal(zweiter.plan.schritte.length, 0);
  assert.equal(s.z.mutationen.length, vorher);
});

test('Livegang: verborgene Seiten werden sichtbar, erst dann faellt die Weiterleitung; Rueckweg in umgekehrter Reihenfolge', () => {
  const s = shop({ weiterleitungen: umleitung() });
  const aus = ordner();
  laufe({ schreiben: true, veroeffentlichen: false, ausgabe: aus }, s, { soll: soll(), ...still });
  s.z.mutationen.length = 0;
  const e = laufe({ schreiben: true, veroeffentlichen: true, ausgabe: aus }, s, { soll: soll(), ...still });
  assert.deepEqual(s.z.mutationen, ['pageUpdate', 'pageUpdate', 'pageUpdate', 'urlRedirectDelete']);
  assert.ok(s.z.seiten.every((x) => x.isPublished));
  assert.equal(s.z.weiterleitungen.length, 0);
  assert.equal(e.rest.schritte.length, 0);
  const rollback = JSON.parse(fs.readFileSync(path.join(aus, 'rollback.json'), 'utf8'));
  assert.equal(rollback.length, 4);
  assert.match(rollback[0].mutation, /urlRedirectCreate/);
  assert.deepEqual(rollback[0].variablen, { u: { path: '/pages/bodenlexikon', target: '/pages/ratgeber' } });
  assert.deepEqual(rollback[1].variablen.p, { isPublished: false });
});

test('abweichender Eintrag: nur das geaenderte Feld wird geschrieben, der alte Wert steht im Rueckweg', () => {
  const s = shop();
  const aus = ordner();
  laufe({ schreiben: true, veroeffentlichen: false, ausgabe: aus }, s, { soll: soll(), ...still });
  const tritt = s.z.eintraege.tp_lexikon.find((x) => x.handle === 'trittschall');
  tritt.fields.find((x) => x.key === 'artikel').value = null;
  // Gleiche Liste, andere Schreibweise: kein Unterschied.
  s.z.eintraege.tp_lexikon.find((x) => x.handle === 'velours').fields.find((x) => x.key === 'synonyme').value = '[ "Velour" ]';
  const p = plan(soll(), { definitionen: s.z.definitionen, eintraege: s.z.eintraege, seiten: s.z.seiten, weiterleitungen: [] });
  assert.deepEqual(p.schritte.map((x) => [x.art, x.ziel, x.felder]), [['eintrag-angleichen', 'tp_lexikon/trittschall', ['artikel']]]);
  laufe({ schreiben: true, veroeffentlichen: false, ausgabe: aus }, s, { soll: soll(), ...still });
  assert.equal(tritt.fields.find((x) => x.key === 'artikel').value, 'teppichboden-trittschall');
  const rollback = JSON.parse(fs.readFileSync(path.join(aus, 'rollback.json'), 'utf8'));
  assert.deepEqual(rollback[0].variablen.m.fields, [{ key: 'artikel', value: '' }]);
});

test('Fremdes bleibt unangetastet: Eintrag nur im Shop, Seite mit anderem Template, Definition mit fehlendem Feld', () => {
  const s = shop({
    definitionen: { tp_lexikon: { id: 'd1', fieldDefinitions: [{ key: 'begriff' }, { key: 'kurz' }] }, tp_bodenproblem: { id: 'd2', fieldDefinitions: DEFINITIONEN[1].fieldDefinitions.map((x) => ({ key: x.key })) } },
    eintraege: { tp_lexikon: [{ id: 'm1', handle: 'alt', fields: [] }], tp_bodenproblem: [] },
    seiten: [{ id: 'p1', handle: 'bodenlexikon', templateSuffix: 'page', isPublished: false }],
    weiterleitungen: umleitung(),
  });
  const p = plan(soll(), { definitionen: s.z.definitionen, eintraege: s.z.eintraege, seiten: s.z.seiten, weiterleitungen: s.z.weiterleitungen }, { veroeffentlichen: true });
  const arten = p.schritte.map((x) => `${x.art}:${x.ziel}`);
  assert.ok(!arten.some((x) => x.includes('/pages/bodenlexikon')));
  assert.ok(!arten.some((x) => x.startsWith('weiterleitung-loeschen')));
  assert.ok(!arten.some((x) => x.includes('tp_lexikon/alt')));
  const text = p.hinweise.join('\n');
  assert.match(text, /Feld\(er\) gruppe, synonyme, artikel, lang fehlen/);
  assert.match(text, /tp_lexikon\/alt steht nur im Shop/);
  assert.match(text, /Template "page" statt "bodenwissen-lexikon"/);
  assert.match(text, /bleibt, bis die Seite sichtbar ist/);
});

test('Seite ohne freigegebenen Inhalt wird nicht veroeffentlicht', () => {
  const leer = { ...soll(), tp_bodenproblem: [] };
  const p = plan(leer, { definitionen: {}, eintraege: {}, seiten: [], weiterleitungen: [] }, { veroeffentlichen: true });
  const seite = (h) => p.schritte.find((x) => x.ziel === `/pages/${h}`).variablen.p.isPublished;
  assert.equal(seite('bodenprobleme'), false);
  assert.equal(seite('bodenlexikon'), true);
  assert.equal(seite('boden-rechner'), true);
});

test('userErrors halten den Lauf an: nichts danach wird geschrieben, Exit-Grundlage ist der Fehler', () => {
  const s = shop({ fehlerBei: 'metaobjectCreate' });
  const aus = ordner();
  const e = laufe({ schreiben: true, veroeffentlichen: true, ausgabe: aus }, s, { soll: soll(), ...still });
  assert.equal(e.fehler.length, 1);
  assert.deepEqual(s.z.mutationen, ['metaobjectDefinitionCreate', 'metaobjectCreate']);
  assert.equal(s.z.seiten.length, 0);
  assert.ok(e.rest.schritte.length > 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(aus, 'rollback.json'), 'utf8')).length, 1);
});

test('Soll aus dem Repository: gesperrte Eintraege (fachpruefung, idee) kommen nie in den Plan', () => {
  const echt = sollLaden();
  const status = (ordnerName, handle) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../content', ordnerName, `${handle}.json`), 'utf8')).status;
  for (const e of echt.tp_lexikon) assert.equal(status('lexikon', e.handle), 'freigegeben');
  for (const e of echt.tp_bodenproblem) assert.equal(status('probleme', e.handle), 'freigegeben');
  assert.ok(echt.gesperrt.every((g) => g.gruende.length > 0));
  const dateien = fs.readdirSync(path.join(import.meta.dirname, '../../content/lexikon')).length + fs.readdirSync(path.join(import.meta.dirname, '../../content/probleme')).length;
  assert.equal(echt.tp_lexikon.length + echt.tp_bodenproblem.length + echt.gesperrt.length, dateien);
});
