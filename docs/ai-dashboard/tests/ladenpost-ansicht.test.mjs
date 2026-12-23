// Ladenpost, Ansicht (post.mjs, post-schreiben.mjs): was ein Klick an den Server schickt. Ohne Browser, nur erfundene Daten.
// Abnahmefaelle aus dem Pruefbericht vom 23.12.2026 (Ladenpost fuer zwei Plaetze), Teil Ansicht: Z2, Z3, Z4, Z11, Meldung nach Entwurf.
// `bekannt(...)`: heute falsch, scheitert genau aus dem gemeldeten Grund (siehe ladenpost-zweiplatz.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as lp from '../lib/ladenpost.mjs';

const ohneImporte = datei => fs.readFileSync(new URL(datei, import.meta.url), 'utf8').replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];\s*/gm, '').replace(/^export\s/gm, '');
const POST = ohneImporte('../ansichten/post.mjs');
const BRIEF = ohneImporte('../ansichten/post-schreiben.mjs');
const ruhe = async () => { for (let i = 0; i < 20; i += 1) await new Promise(r => { setImmediate(r); }); };
const esc = v => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function bekannt(name, { paket, heute }, fn) {
  test(`${name} [bleibt rot bis ${paket}]`, async () => {
    let fehler = null;
    try { await fn(); } catch (e) { fehler = e; }
    assert.ok(fehler, `${name} ist jetzt gruen: Markierung "bekannt" entfernen (${paket})`);
    assert.ok(fehler instanceof assert.AssertionError, `${name} scheitert an etwas anderem: ${fehler?.stack || fehler}`);
    assert.deepEqual(fehler.actual, heute, `${name} scheitert aus einem anderen Grund als gemeldet: ${fehler.message}`);
  });
}

/** post.mjs mit nachgebauter Umgebung; `antwort` liefert je Abruf die Daten des Servers. */
function ansicht() {
  const u = { gesendet: [], geholt: [], toasts: [], beginnen: [], antwort: {}, html: '' };
  const ctx = {
    ...lp, state: { route: { view: 'post' } }, esc, fmtDate: v => v, fmtDateTime: v => v, kundenLinkWert: v => v,
    toast: (text, art) => u.toasts.push([text, art]),
    fetchEinkauf: async pfad => { u.geholt.push(pfad); const name = /post-(\w+)/.exec(pfad)?.[1]; return structuredClone(u.antwort[name] ?? { fehler: true, hinweis: 'nicht nachgebaut' }); },
    orgSchreiben: async (pfad, body) => { u.gesendet.push({ pfad, body: structuredClone(body) }); if (u.wirf) throw u.wirf; return structuredClone(u.antwort.schreiben ?? { ok: true }); },
    andereReiter() {}, briefBeginnen: (art, mail, o) => { u.beginnen.push({ art, ...o }); return null; }, briefEingabe: () => false, briefFuer: () => null,
    briefHinweis: () => '', briefKlick: () => false, briefMaske: () => '', briefOhneMail: () => '', letzteNeue: () => null, mailsGesehen() {}, netzText: e => e.message,
    document: { activeElement: null, hidden: false, title: '', querySelector: () => null, querySelectorAll: () => [], getElementById: () => null },
    window: { confirm: () => true, getSelection: () => null, print() {} },
    localStorage: { getItem: () => JSON.stringify([lp.tagVon(new Date()), 'Person B']), setItem() {} },
    CSS: { escape: s => s }, setInterval: () => 1, clearInterval() {}, queueMicrotask() {}, structuredClone, URLSearchParams,
  };
  const api = vm.runInNewContext(`${POST}\n({ viewPost, postKlick, holeArbeit, holeKunde, zustand: () => post })`, ctx);
  ctx.render = () => { u.html = api.viewPost(); };
  u.post = api.zustand();
  u.zeige = () => ctx.render();
  /** Klick auf ein Element mit genau diesem data-Attribut. */
  u.klick = (attribut, dataset = {}) => api.postKlick({ target: { closest: sel => (sel === `[${attribut}]` ? { dataset } : null) } });
  return { ...api, ...u, u };
}
const PERSONEN = ['Person A', 'Person B'];
const zeile = (adresse, am, mehr = {}) => ({ id: `${adresse}-mail`, adresse, name: adresse, betreff: 'Frage', stand: { art: 'wir', grund: 'Antwort da', am, wer: null }, ...mehr });
const arbeit = vorgaenge => ({ vorgaenge, personen: PERSONEN, hinweise: [], adressen: [], stand: '2026-12-23T10:00:00.000Z' });

// ---------- Z4: stiller Abruf, Klick in der alten Zeile (L1) ----------
test('Z4 Neue Mail kommt beim Tippen, "Erledigt" in der alten Zeile: es zaehlt der gezeigte Stand', async () => {
  const a = ansicht();
  a.post.bereich = 'wir';
  a.post.arbeit = arbeit([zeile('kunde@example.com', '2026-12-23T09:00:00.000Z')]);
  a.u.zeige();
  // Beim Tippen holt die Ansicht still neu und zeichnet nicht.
  a.u.antwort.vorgaenge = arbeit([zeile('kunde@example.com', '2026-12-23T10:00:30.000Z')]);
  await a.holeArbeit({ still: true });
  a.u.klick('data-post-haken', { postHaken: 'kunde@example.com' });
  await ruhe();
  assert.equal(a.u.gesendet.length, 1);
  assert.equal(a.u.gesendet[0].body.liste[0].gesehen, '2026-12-23T09:00:00.000Z');
});

test('Z4 "Alle n erledigt" hakt nur die gezeigten Zeilen ab', async () => {
  const a = ansicht();
  const best = (n, am) => zeile(`b${n}@example.com`, am, { betreff: `Auftragsbestätigung ${n}` });
  Object.assign(a.post, { bereich: 'wir', gruppe: 'bestaetigung' });
  a.post.arbeit = arbeit([best(1, '2026-12-22T09:00:00.000Z'), best(2, '2026-12-22T09:00:00.000Z')]);
  a.u.zeige();
  a.u.antwort.vorgaenge = arbeit([best(1, '2026-12-22T09:00:00.000Z'), best(2, '2026-12-22T09:00:00.000Z'), best(3, '2026-12-23T10:00:30.000Z')]);
  await a.holeArbeit({ still: true });
  a.u.klick('data-post-alle', { postAlle: 'bestaetigung' });
  await ruhe();
  assert.equal(a.u.gesendet[0].body.liste.length, 2);
});

test('Review 3 P2: "Neue Mail" nach einem stillen Abruf nimmt den gezeigten Stand, nicht den unsichtbaren', async () => {
  const a = ansicht();
  a.post.bereich = 'wir';
  a.post.arbeit = arbeit([zeile('kunde@example.com', '2026-12-23T09:00:00.000Z')]);
  a.u.zeige();
  a.u.antwort.vorgaenge = { ...arbeit([zeile('kunde@example.com', '2026-12-23T10:01:00.000Z')]), stand: '2026-12-23T10:02:00.000Z' };
  await a.holeArbeit({ still: true });
  a.u.klick('data-post-schreib', { postSchreib: 'neu' });
  assert.equal(a.u.beginnen.at(-1)?.seit, '2026-12-23T10:00:00.000Z');
});

// ---------- Z2: "Mail nicht mehr da: Erledigt" schickt den gezeigten Stand mit (L1) ----------
test('Z2 "Mail nicht mehr da: Erledigt" schickt mit, bis wann die Zeile den Kunden kannte', async () => {
  const a = ansicht();
  a.post.bereich = 'wir';
  a.post.arbeit = arbeit([zeile('kunde@example.com', '2026-12-23T09:00:00.000Z', { id: null })]);
  a.u.zeige();
  a.u.klick('data-post-abschliessen', { postAbschliessen: 'kunde@example.com' });
  await ruhe();
  assert.equal(a.u.gesendet[0].body.gesehen, '2026-12-23T09:00:00.000Z');
});

// ---------- Z3: eine neuere, ungeoeffnete Mail gilt nie als gesehen (L1) ----------
const mitNeuererMail = a => {
  a.post.arbeit = arbeit([]);
  Object.assign(a.post, {
    wahl: 'm1', mail: { id: 'm1', am: '2026-12-23T09:00:00.000Z', gesehen: '2026-12-23T09:00:00.000Z', betreff: 'Frage', text: '', dateien: [], von: {} },
    kunde: { name: 'Testkunde', adresse: 'kunde@example.com', gesehen: '2026-12-23T09:59:00.000Z', hinweise: [], bestellungen: [], personen: PERSONEN,
      verlauf: [{ art: 'ein', id: 'm2', am: '2026-12-23T09:50:00.000Z', text: 'Noch eine Frage' }, { art: 'ein', id: 'm1', am: '2026-12-23T09:00:00.000Z', text: 'Frage' }],
      vorgang: { adresse: 'kunde@example.com', stand: { art: 'wir', am: '2026-12-23T09:50:00.000Z' }, wer: null, eintraege: [] } },
  });
  a.u.zeige();
};
test('Z3 "Erledigt" rechts, waehrend eine neuere Mail ungeoeffnet ist: gesehen ist nur die offene Mail', async () => {
  const a = ansicht(); mitNeuererMail(a);
  a.u.antwort.schreiben = { ...a.post.kunde.vorgang, stand: { art: 'erledigt', am: '2026-12-23T10:00:00.000Z' } };
  a.u.klick('data-post-aktion', { postAktion: 'erledigt' });
  await ruhe();
  assert.equal(a.u.gesendet[0].body.gesehen, '2026-12-23T09:00:00.000Z');
});
test('Z3 "Antworten" auf die aeltere Mail: die Antwort kennt nur diese Mail', async () => {
  const a = ansicht(); mitNeuererMail(a);
  a.u.klick('data-post-schreib', { postSchreib: 'antwort' });
  assert.equal(a.u.beginnen[0].gesehen, '2026-12-23T09:00:00.000Z');
});

test('L3 Klick schickt den gezeigten Klick-Stand mit; war jemand schneller (409), laedt die Ansicht Liste und Kunde neu', async () => {
  const a = ansicht(); mitNeuererMail(a);
  a.post.kunde.vorgang.klick = { am: '2026-12-23T09:55:00.000Z', wer: null };
  const ctxFehler = Object.assign(new Error('Person A kümmert sich seit 10:01 Uhr darum. Bitte kurz ansehen und dann noch einmal klicken.'), { status: 409 });
  a.u.wirf = ctxFehler;
  a.u.klick('data-post-aktion', { postAktion: 'angerufen' });
  await ruhe();
  assert.deepEqual(a.u.gesendet[0].body.klick, { am: '2026-12-23T09:55:00.000Z', wer: null });
  assert.match(a.u.toasts.at(-1)[0], /^Person A kümmert sich/);
  assert.deepEqual([a.u.geholt.some(p => p.includes('post-vorgaenge')), a.u.geholt.some(p => p.includes('post-kunde'))], [true, true]);
});

// ---------- Z11: Notiz und Datum vom anderen Platz ziehen die rechte Spalte nach (L4) ----------
test('Z11 Uebersicht meldet eine neue Notiz beim offenen Kunden: die rechte Spalte wird neu geholt', async () => {
  const a = ansicht();
  Object.assign(a.post, { wahl: 'm1', mail: { id: 'm1', am: '2026-12-23T09:00:00.000Z', betreff: 'Frage', text: '', dateien: [], von: {} },
    kunde: { name: 'Testkunde', adresse: 'kunde@example.com', verlauf: [], hinweise: [], bestellungen: [], personen: PERSONEN,
      vorgang: { adresse: 'kunde@example.com', stand: { art: 'kunde', am: '2026-12-23T09:30:00.000Z' }, wer: null, eintraege: [], zuletzt: 'e1' } } });
  a.u.antwort.vorgaenge = arbeit([zeile('kunde@example.com', '2026-12-23T09:30:00.000Z', { id: 'm1', stand: { art: 'kunde', am: '2026-12-23T09:30:00.000Z' }, zuletzt: 'e2' })]);
  a.u.antwort.kunde = { ...structuredClone(a.post.kunde), vorgang: { ...a.post.kunde.vorgang, eintraege: [{ id: 'e2', art: 'notiz', text: 'ruft morgen an' }], zuletzt: 'e2' } };
  await a.holeArbeit();
  await ruhe();
  assert.equal(a.u.geholt.some(p => p.includes('post-kunde')), true);
  assert.equal(a.post.kunde.vorgang.zuletzt, 'e2');
  // Gegenprobe: nichts Neues, kein zweites Nachladen.
  a.u.geholt.length = 0;
  await a.holeArbeit();
  await ruhe();
  assert.equal(a.u.geholt.some(p => p.includes('post-kunde')), false);
});

// ---------- Meldung nach gescheitertem Entwurf (L4) ----------
function schreibfenster() {
  const u = { toasts: [], gesendet: [], antworten: null };
  const speicher = new Map();
  const ctx = {
    esc, toast: t => u.toasts.push(t), betreffMit: lp.betreffMit, offenerPlatzhalter: lp.offenerPlatzhalter,
    orgSchreiben: async (pfad, body) => {
      u.gesendet.push({ pfad, body: structuredClone(body) });
      const a = u.antworten?.shift();
      if (a) { if (a.status) throw Object.assign(new Error(a.message), a); return a; }
      throw Object.assign(new Error('Claude konnte gerade keinen Entwurf schreiben. Du kannst selbst schreiben oder es später noch einmal versuchen.'), { status: 503 });
    },
    localStorage: { getItem: k => speicher.get(k) ?? null, setItem: (k, v) => speicher.set(k, v), removeItem: k => speicher.delete(k), key: () => null, length: 0 },
    document: { querySelector: () => null }, window: { confirm: () => true }, crypto: globalThis.crypto, Object, JSON, structuredClone,
  };
  const api = vm.runInNewContext(`${BRIEF}\n({ briefBeginnen, briefHinweis, briefMaske, briefFuer, briefKlick })`, ctx);
  return { ...api, u };
}
test('Entwurf scheitert: oben steht nicht "Senden nicht abgeschlossen"', async () => {
  const s = schreibfenster();
  const key = s.briefBeginnen('antwort', { id: 'm1', betreff: 'Frage', antwortAn: ['kunde@example.com'], an: 'laden@example.invalid', kopie: '', postfach: 'laden@example.invalid', dateien: [] }, { gesehen: '2026-12-23T09:00:00.000Z' });
  s.briefKlick({ target: { closest: sel => (sel === '.post-brief' ? { dataset: { brief: key } } : sel === '[data-brief-ki]' ? {} : null) } }, { wer: 'Person A', zeichne() {} });
  await ruhe();
  assert.match(s.briefMaske(s.briefFuer(key)), /keinen Entwurf/);
  assert.equal(/Senden nicht abgeschlossen/.test(s.briefHinweis(null, null)), false);
  // Gegenprobe: ein gescheitertes Senden heisst weiter so.
  s.briefFuer(key).fehler = 'Der Mailserver antwortet gerade nicht.';
  assert.match(s.briefHinweis(null, null), /Senden nicht abgeschlossen/);
});

test('L2 Rueckfrage beim Senden: der Text bleibt, der naechste Klick bestaetigt genau diesen Konflikt', async () => {
  const s = schreibfenster();
  const klick = { am: '2026-12-23T09:55:00.000Z', wer: null };
  const key = s.briefBeginnen('antwort', { id: 'm1', betreff: 'Frage', antwortAn: ['kunde@example.com'], an: 'laden@example.invalid', kopie: '', postfach: 'laden@example.invalid', dateien: [] }, { gesehen: '2026-12-23T09:00:00.000Z', klick, seit: '2026-12-23T10:00:00.000Z' });
  s.briefFuer(key).text = 'Ja, gern.';
  const satz = 'Person A hat um 11:01 Uhr schon eine Mail an kunde@example.com geschickt. Deine Mail ist noch nicht raus. Soll sie zusätzlich rausgehen, klicke noch einmal auf „Senden“.';
  const konflikt = 'gesendet:kunde@example.com:2026-12-23T10:01:00.000Z';
  s.u.antworten = [{ status: 409, message: satz, daten: { konflikt } }, { gesendet: true, hinweis: null }];
  const klickSenden = () => s.briefKlick({ target: { closest: sel => (sel === '.post-brief' ? { dataset: { brief: key } } : sel === '[data-brief-senden]' ? {} : null) } }, { wer: 'Person B', zeichne() {}, gesendet() {} });
  klickSenden(); await ruhe();
  assert.equal(s.briefFuer(key).fehler, satz);
  klickSenden(); await ruhe();
  const [erst, dann] = s.u.gesendet;
  assert.deepEqual([erst.body.klick, erst.body.seit, erst.body.bestaetigt, dann.body.bestaetigt, dann.body.beantwortet, erst.body.sendeId === dann.body.sendeId], [klick, '2026-12-23T10:00:00.000Z', null, konflikt, false, false]);
  assert.equal(s.briefFuer(key), null, 'gesendet und verworfen');
});

test('Review P1: eine andere 409 (Mail schon beantwortet) bestaetigt keinen Konflikt je Kunde', async () => {
  const s = schreibfenster();
  const key = s.briefBeginnen('antwort', { id: 'm1', betreff: 'Frage', antwortAn: ['kunde@example.com'], an: '', kopie: '', postfach: 'laden@example.invalid', dateien: [] }, {});
  s.briefFuer(key).text = 'Ja.';
  s.u.antworten = [{ status: 409, message: 'Auf diese Mail hat inzwischen schon jemand geantwortet.' }, { gesendet: true }];
  const klickSenden = () => s.briefKlick({ target: { closest: sel => (sel === '.post-brief' ? { dataset: { brief: key } } : sel === '[data-brief-senden]' ? {} : null) } }, { wer: 'Person B', zeichne() {}, gesendet() {} });
  klickSenden(); await ruhe(); klickSenden(); await ruhe();
  assert.deepEqual([s.u.gesendet[1].body.beantwortet, s.u.gesendet[1].body.bestaetigt], [true, null]);
});
