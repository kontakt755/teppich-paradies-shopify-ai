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

/** localStorage zum Nachbauen: Eintraege sind eigene Felder (Object.keys sieht sie), die Methoden nicht. */
function speicherVon(map = new Map()) {
  const s = {};
  Object.defineProperties(s, {
    getItem: { value: k => (map.has(k) ? map.get(k) : null) },
    setItem: { value: (k, v) => { map.set(k, String(v)); s[k] = String(v); } },
    removeItem: { value: k => { map.delete(k); delete s[k]; } },
  });
  for (const [k, v] of map) s[k] = v;
  return s;
}
const PLATZ = 'platz-test-0001';
/** "Ich bin" von heute und die Platz-Kennung dieses Browsers (post.mjs schickt sie bei jeder Schreibaktion mit). */
const WER = (wer = 'Person B') => new Map([['tp-post-wer', JSON.stringify([lp.tagVon(new Date()), wer])], ['tp-post-platz', PLATZ]]);

/** post.mjs mit nachgebauter Umgebung; `antwort` liefert je Abruf die Daten des Servers. `speicher`: localStorage des Rechners. */
function ansicht({ speicher = WER(), briefKlick = () => false } = {}) {
  const u = { gesendet: [], geholt: [], toasts: [], beginnen: [], antwort: {}, html: '' };
  const ctx = {
    ...lp, state: { route: { view: 'post' } }, esc, fmtDate: v => v, fmtDateTime: v => v, kundenLinkWert: v => v,
    // kern/helfer.mjs: merkt beim Klick, was steht; `u.weg` zaehlt, wann es weggenommen wird.
    stehendeHinweise: (text = null) => () => { (u.weg ||= []).push([text, u.toasts.length]); },
    toast: (text, art) => u.toasts.push([text, art]),
    fetchEinkauf: async pfad => { u.geholt.push(pfad); const name = /post-(\w+)/.exec(pfad)?.[1]; return structuredClone(u.antwort[name] ?? { fehler: true, hinweis: 'nicht nachgebaut' }); },
    orgSchreiben: async (pfad, body) => { u.gesendet.push({ pfad, body: structuredClone(body) }); if (u.wirf) throw u.wirf; return structuredClone(u.antwort.schreiben ?? { ok: true }); },
    andereReiter() {}, briefBeginnen: (art, mail, o) => { u.beginnen.push({ art, ...o }); return null; }, briefEingabe: () => false, briefFuer: () => null,
    briefHinweis: () => '', briefKlick, beiBriefWeg: fn => { u.wegMelden = fn; }, offeneBriefe: () => u.briefe || [], briefMaske: () => '', briefOhneMail: () => '', letzteNeue: () => null, mailsGesehen() {}, netzText: e => e.message,
    document: { get activeElement() { return u.aktiv ?? null; }, hidden: false, title: '', querySelector: sel => u.felder?.[sel] ?? null, querySelectorAll: sel => (sel === '#main .post-mails [data-post-mail]' ? u.zeilen || [] : []), getElementById: () => null },
    window: { confirm: frage => { (u.fragen ||= []).push(frage); return u.confirmJa ?? true; }, getSelection: () => null, print() {} },
    // bausteine/rueckfrage.mjs ("Abbrechen" als Vorgabe): wie confirm, nur asynchron; `u.knoepfe` merkt die Beschriftung.
    rueckfrage: async (frage, { ja } = {}) => { (u.fragen ||= []).push(frage); (u.knoepfe ||= []).push(ja); if (u.frageHaelt) await u.frageHaelt; return u.confirmJa ?? true; },
    localStorage: speicherVon(speicher), location: (u.location = {}),
    CSS: { escape: s => s }, setInterval: () => 1, clearInterval() {}, setTimeout: fn => { (u.uhren ||= []).push(fn); return 1; }, queueMicrotask() {}, structuredClone, URLSearchParams,
    // Fensterbreite und Rollen (LP-LAYOUT): `u.schmal` = Handy bis 860 px; `u.rollen` merkt scrollTo.
    matchMedia: q => ({ matches: Boolean(u.schmal) && q === '(max-width: 860px)' }),
    get scrollY() { return u.scrollY ?? 0; }, scrollTo: (x, y) => { (u.rollen ||= []).push(y); u.scrollY = y; },
  };
  const api = vm.runInNewContext(`${POST}\n({ viewPost, postKlick, postEingabe, notizenVerwerfen, abmeldenErlaubt, postSuchen, postTaste, holeArbeit, holeKunde, auffrischen, werBinIch, zustand: () => post })`, ctx);
  ctx.render = () => { u.html = api.viewPost(); };
  u.state = ctx.state;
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

// ---------- Gegenpruefung P3-5: "Erledigt" in der Zeile einer Sammelzeile (Unzustellbar) ----------
test('P3-5 "Erledigt" in der Zeile schickt gesehenBis mit; "Alle erledigt" bleibt beim Stand der Zeile', async () => {
  const a = ansicht();
  a.post.bereich = 'wir';
  a.post.arbeit = arbeit([zeile('mailer-daemon@example.net', '2026-12-23T09:10:00.000Z', { gesehenBis: '2026-12-23T09:00:00.000Z' })]);
  a.u.zeige();
  a.u.klick('data-post-haken', { postHaken: 'mailer-daemon@example.net' });
  await ruhe();
  assert.equal(a.u.gesendet.at(-1).body.liste[0].gesehen, '2026-12-23T09:00:00.000Z');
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
  assert.match(a.u.toasts.at(-1)[0], /^Mail „Frage“: Person A kümmert sich/);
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
  const speicher = new Map();
  const u = { toasts: [], gesendet: [], antworten: null, speicher };
  const ctx = {
    esc, stehendeHinweise: () => () => { u.weg = (u.weg || 0) + 1; }, toast: t => u.toasts.push(t), betreffMit: lp.betreffMit, offenerPlatzhalter: lp.offenerPlatzhalter,
    orgSchreiben: async (pfad, body) => {
      u.gesendet.push({ pfad, body: structuredClone(body) });
      const a = u.antworten?.shift();
      if (a) { if (a.status) throw Object.assign(new Error(a.message), a); return a; }
      throw Object.assign(new Error('Claude konnte gerade keinen Entwurf schreiben. Du kannst selbst schreiben oder es später noch einmal versuchen.'), { status: 503 });
    },
    localStorage: { getItem: k => speicher.get(k) ?? null, setItem: (k, v) => speicher.set(k, v), removeItem: k => speicher.delete(k), key: () => null, length: 0 },
    document: { querySelector: sel => u.felder?.[sel] ?? null }, window: { confirm: () => true }, crypto: globalThis.crypto, Object, JSON, structuredClone,
    addEventListener: (art, fn) => { if (art === 'storage') u.reiter = fn; },
  };
  const api = vm.runInNewContext(`${BRIEF}\n({ briefBeginnen, briefHinweis, briefMaske, briefFuer, briefKlick, offeneBriefe, andereReiter })`, ctx);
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

test('F Rueckfrage beim Senden ruft rueckfrage(b) auf, andere Fehler nicht (Vorfuehrung Uebung 6)', async () => {
  const s = schreibfenster();
  const key = s.briefBeginnen('antwort', { id: 'm1', betreff: 'Frage', antwortAn: ['kunde@example.com'], an: 'laden@example.invalid', kopie: '', postfach: 'laden@example.invalid', dateien: [] }, { gesehen: '2026-12-23T09:00:00.000Z', seit: '2026-12-23T10:00:00.000Z' });
  s.briefFuer(key).text = 'Ja, gern.';
  const gerufen = [];
  const klickSenden = () => s.briefKlick({ target: { closest: sel => (sel === '.post-brief' ? { dataset: { brief: key } } : sel === '[data-brief-senden]' ? {} : null) } }, { wer: 'Person B', zeichne() {}, gesendet() {}, rueckfrage: b => gerufen.push(b.id) });
  s.u.antworten = [{ status: 400, message: 'Bitte einen Betreff eintragen.' }, { status: 409, message: 'Ben hat um 11:01 Uhr schon eine Mail an kunde@example.com geschickt.', daten: { konflikt: ['spur:kunde@example.com:x'] } }];
  klickSenden(); await ruhe();
  assert.deepEqual(gerufen, []);
  klickSenden(); await ruhe();
  assert.deepEqual(gerufen, ['m1']);
});

test('F Nach einer Rueckfrage beim Senden holt die Ansicht die rechte Spalte sofort neu: der naechste Klick (Erledigt) zaehlt', async () => {
  let optionen = null;
  const a = ansicht({ briefKlick: (e, o) => { optionen = o; return true; } });
  offenerKunde(a);
  a.u.zeige();
  a.u.klick('data-brief-senden');
  assert.equal(typeof optionen?.rueckfrage, 'function');
  a.u.geholt.length = 0;
  optionen.rueckfrage({ id: 'm1' }); await ruhe();
  assert.equal(a.u.geholt.some(p => p.includes('post-kunde')), true);
});

// ---------- P3: eine angefangene Notiz uebersteht Neuladen, Speichern und Abmelden raeumen sie weg ----------
const offenerKunde = (a, mehr = {}) => Object.assign(a.post, {
  wahl: 'm1', mail: { id: 'm1', am: '2026-12-23T09:00:00.000Z', gesehen: '2026-12-23T09:00:00.000Z', betreff: 'Frage', text: '', dateien: [], von: {} },
  kunde: { name: 'Testkunde', adresse: 'kunde@example.com', gesehen: '2026-12-23T09:00:00.000Z', hinweise: [], bestellungen: [], personen: PERSONEN, verlauf: [],
    vorgang: { adresse: 'kunde@example.com', stand: { art: 'wir', am: '2026-12-23T09:00:00.000Z' }, wer: null, eintraege: [], klick: { am: null, wer: null } } },
  ...mehr,
});
const tippeNotiz = (a, text) => a.postEingabe({ type: 'input', target: { id: 'postNotiz', value: text } });

test('P3 Notiz tippen, Seite neu laden: der Text steht noch im Feld', async () => {
  const speicher = WER();
  const a = ansicht({ speicher });
  offenerKunde(a);
  tippeNotiz(a, 'Kunde ruft nach 15 Uhr zurück');
  // Neuladen: eine frische Ansicht mit demselben Browser-Speicher.
  const b = ansicht({ speicher });
  offenerKunde(b);
  b.u.zeige();
  assert.match(b.u.html, /<textarea id="postNotiz"[^>]*>\nKunde ruft nach 15 Uhr zurück<\/textarea>/);
});

test('P3 Nach "Nur Notiz speichern" ist die Notiz aus dem Speicher weg, beim Abmelden alle', async () => {
  const speicher = WER();
  const a = ansicht({ speicher });
  offenerKunde(a);
  tippeNotiz(a, 'Muster liegt bereit');
  tippeNotiz(a, 'Muster liegt bereit');
  a.u.antwort.schreiben = { ...a.post.kunde.vorgang, zuletzt: 'e1' };
  a.u.klick('data-post-aktion', { postAktion: 'notiz' });
  await ruhe();
  assert.equal(a.u.gesendet[0].body.text, 'Muster liegt bereit');
  assert.deepEqual([...speicher.keys()].filter(k => k.startsWith('tp-post-notiz:')), []);
  // Gegenprobe Abmelden: eine zweite, ungespeicherte Notiz verschwindet mit.
  offenerKunde(a, { kunde: { ...a.post.kunde, adresse: 'zwei@example.com' } });
  tippeNotiz(a, 'zweite Notiz');
  assert.equal([...speicher.keys()].some(k => k === 'tp-post-notiz:zwei@example.com'), true);
  a.notizenVerwerfen();
  assert.deepEqual([...speicher.keys()].filter(k => k.startsWith('tp-post-notiz:')), []);
  const b = ansicht({ speicher });
  offenerKunde(b, { kunde: { ...a.post.kunde, adresse: 'zwei@example.com' } });
  b.u.zeige();
  assert.doesNotMatch(b.u.html, /zweite Notiz/);
});

test('Ladentag 11: Abmelden am gemeinsamen Rechner loescht "Ich bin", die Naechste handelt nicht unter fremdem Namen', () => {
  const speicher = WER('Person A');
  const a = ansicht({ speicher });
  a.u.post.arbeit = arbeit([]);
  a.notizenVerwerfen();
  assert.equal(speicher.has('tp-post-wer'), false);
  const b = ansicht({ speicher });
  b.u.post.arbeit = arbeit([]);
  b.u.zeige();
  assert.match(b.u.html, /<option value="">bitte wählen<\/option><option>Person A<\/option>/);
});

test('P3 Getippt, bevor der Kunde geladen war: die Notiz zieht zur Adresse mit', async () => {
  const speicher = WER();
  const a = ansicht({ speicher });
  Object.assign(a.post, { wahl: 'm1', mail: { id: 'm1', am: '2026-12-23T09:00:00.000Z', betreff: 'Frage', text: '', dateien: [], von: {} }, kunde: null });
  tippeNotiz(a, 'früh getippt');
  a.u.antwort.kunde = { name: 'Testkunde', adresse: 'kunde@example.com', hinweise: [], bestellungen: [], personen: PERSONEN, verlauf: [], vorgang: null };
  await a.holeKunde('m1');
  assert.equal(speicher.has('tp-post-notiz:kunde@example.com'), true);
  assert.equal(speicher.has('tp-post-notiz:m1'), false);
});

// ---------- P4: Uebergeben an eine Person, Rueckruf vereinbart ----------
test('P4 "Übergeben an …" klappt Knoepfe je Kollege auf; ein Klick schickt Person, Notiz und gezeigten Stand', async () => {
  const a = ansicht();
  offenerKunde(a);
  a.post.kunde.vorgang.wer = 'Person B';
  a.u.zeige();
  assert.match(a.u.html, /data-post-uebergeben-auf[^>]*>Übergeben an …</);
  a.u.klick('data-post-uebergeben-auf');
  assert.match(a.u.html, />An Person A übergeben</);
  assert.doesNotMatch(a.u.html, />An Person B übergeben</, 'nicht an sich selbst');
  tippeNotiz(a, 'Kunde will Grau');
  a.u.antwort.schreiben = { ...a.post.kunde.vorgang, wer: 'Person A', zuletzt: 'e9' };
  a.u.klick('data-post-uebergeben', { postUebergeben: 'Person A' });
  await ruhe();
  const { body } = a.u.gesendet[0];
  assert.deepEqual([body.aktion, body.an, body.text, body.wer], ['uebergeben', 'Person A', 'Kunde will Grau', 'Person B']);
  assert.deepEqual(body.klick, { am: null, wer: null });
  assert.equal(a.u.toasts.at(-1)[0], 'Übergeben an Person A');
  assert.doesNotMatch(a.u.html, />An Person A übergeben</, 'Klappe ist zu');
});

test('P4 Bei "Wir sind dran" heisst das Datum "Wieder melden am", beim Warten "Nachfassen am"', async () => {
  const a = ansicht();
  offenerKunde(a);
  a.u.zeige();
  assert.match(a.u.html, /Wieder melden am <input type="date" id="postNachfassen"/);
  a.post.kunde.vorgang.stand = { art: 'kunde', am: '2026-12-23T09:00:00.000Z', nachfassenAm: '2026-12-30' };
  a.u.zeige();
  assert.match(a.u.html, /Nachfassen am <input type="date" id="postNachfassen" value="2026-12-30"/);
});

// ---------- P5: Startansicht "Was ist zu tun" mit Statuszeile ----------
test('P5 Statuszeile beantwortet die Fragen ohne Klick', () => {
  const jetzt = new Date('2026-12-23T12:00:00Z');
  const text = v => lp.statusTeile(v, { ich: 'Person B', jetzt }).map(t => t.text).join(' · ');
  assert.equal(text({ stand: { art: 'kunde', wer: 'Anna', am: '2026-12-22T13:10:00Z', nachfassenAm: '2026-12-29', faellig: false }, letzte: { antwort: { am: '2026-12-22T13:10:00Z', wer: null, haupt: false } } }),
    'Anna kümmert sich · geantwortet gestern 14:10 · wartet auf Kunde · nachfassen am 29.12.');
  assert.equal(text({ stand: { art: 'neu', am: '2026-12-23T08:05:00Z', wer: null }, letzte: {} }), 'niemand kümmert sich · noch nicht geantwortet · Kunde wartet seit heute 09:05');
  assert.equal(text({ stand: { art: 'wir', am: '2026-12-23T09:00:00Z', wer: 'Person A', nachfassenAm: '2026-12-23', faellig: true, wiedermelden: true }, letzte: { anruf: { art: 'rueckruf', am: '2026-12-20T09:00:00Z', wer: 'Person A' }, antwort: { am: '2026-12-19T09:00:00Z', haupt: true } } }),
    'Person A kümmert sich · geantwortet 19.12. 10:00 aus kontakt@ · Rückruf vereinbart 20.12. 10:00 (Person A) · wieder melden heute');
  assert.equal(text({ stand: { art: 'erledigt', am: '2026-12-23T10:00:00Z' }, letzte: { erledigt: { am: '2026-12-23T10:00:00Z', wer: 'Person A' } } }), 'erledigt heute 11:00 (Person A)');
  assert.equal(text({ stand: { art: 'wir', am: '2026-12-23T10:00:00Z', wer: 'Person B' }, uebergabe: { von: 'Person A', an: 'Person B', am: '2026-12-23T10:00:00Z' }, schreibt: [{ wer: 'Person A', seit: '2026-12-23T11:30:00Z' }, { wer: 'Person B', seit: '2026-12-23T11:00:00Z' }], letzte: {} }),
    'Person A schreibt gerade (seit 12:30 Uhr) · von Person A an dich übergeben · noch nicht geantwortet · wir sind dran seit heute 11:00');
});

test('P5 Beim Oeffnen steht "Was ist zu tun": an mich Uebergebenes, wer wartet (aelteste zuerst), Faelliges, wir warten, Erledigtes zu', async () => {
  const a = ansicht();
  const z = (adresse, stand, mehr = {}) => ({ id: `${adresse}-m`, adresse, name: adresse.split('@')[0], betreff: 'Frage', stand: { wer: null, ...stand }, letzte: {}, ...mehr });
  a.u.antwort.vorgaenge = arbeit([
    z('erledigt@example.com', { art: 'erledigt', am: '2026-12-23T08:00:00.000Z' }),
    z('wartet@example.com', { art: 'kunde', am: '2026-12-22T08:00:00.000Z', nachfassenAm: '2026-12-29' }),
    z('jung@example.com', { art: 'wir', grund: 'Antwort da', am: '2026-12-23T09:00:00.000Z' }),
    z('faellig@example.com', { art: 'kunde', am: '2026-12-10T08:00:00.000Z', nachfassenAm: '2026-12-17', faellig: true }),
    z('alt@example.com', { art: 'neu', am: '2026-12-23T07:00:00.000Z' }),
    z('fuermich@example.com', { art: 'wir', am: '2026-12-23T09:30:00.000Z', wer: 'Person B' }, { uebergabe: { von: 'Person A', an: 'Person B', am: '2026-12-23T09:30:00.000Z', notiz: 'bitte Muster schicken' } }),
    z('spaeter@example.com', { art: 'wir', am: '2026-12-23T09:00:00.000Z', wer: 'Person A', nachfassenAm: '2026-12-30', wiedermelden: true }),
  ]);
  a.u.antwort.ordner = { ordner: [{ schluessel: 'SU5CT1g', name: 'Posteingang', art: 'eingang', ungelesen: 3, mails: 10 }], personen: PERSONEN, bausteine: [] };
  await a.holeArbeit();
  a.post.ordner = a.u.antwort.ordner;
  a.u.zeige();
  const h = a.u.html;
  const pos = t => h.indexOf(t);
  assert.equal(a.post.bereich, 'start');
  assert.ok(pos('aria-label="An dich übergeben"') > 0);
  const reihe = ['fuermich@', 'alt@', 'jung@', 'faellig@', 'wartet@', 'spaeter@', 'erledigt@'].map(t => pos(`data-post-mail="${t}`));
  assert.deepEqual([...reihe].sort((x, y) => x - y), reihe, `Reihenfolge ${reihe}`);
  assert.ok(reihe.every(x => x > 0));
  assert.match(h, /<details class="post-alt post-abschnitt" data-post-klapp="erledigt"><summary>Erledigt \(1\)<\/summary>/);
  assert.match(h, /„bitte Muster schicken“/);
  assert.match(h, /data-post-ordner="SU5CT1g">Zum Posteingang \(3 ungelesen\)</);
  // Links: "Übersicht" ist gewaehlt, Wieder melden hat eine eigene Liste, "Wir sind dran" zaehlt den vorgemerkten nicht.
  assert.match(h, /data-post-bereich="start" aria-current="true"><svg[^>]*>.*?<\/svg><span>Übersicht<\/span>/);
  assert.match(h, /data-post-bereich="spaeter"><svg[^>]*>.*?<\/svg><span>Wieder melden<\/span><span class="post-zahl">1<\/span>/);
  assert.match(h, /data-post-bereich="wir"><svg[^>]*>.*?<\/svg><span>Wir sind dran<\/span><span class="post-zahl post-neu">2<\/span>/);
});

// ---------- P6: angefangene Mails melden "schreibt gerade", der zweite Platz sieht es ----------
test('P6 Auffrischen meldet jede angefangene Mail mit Kunde und Namen, nie den Text; Verwerfen meldet "fertig"', async () => {
  const a = ansicht();
  a.post.arbeit = arbeit([]);
  a.u.briefe = [{ id: 'm1', an: 'kunde@example.com' }, { id: null, an: 'neu@example.com' }];
  a.auffrischen();
  await ruhe();
  const meldungen = a.u.gesendet.filter(x => x.pfad === '/api/laden/post-schreibt').map(x => x.body);
  assert.deepEqual(meldungen, [{ id: 'm1', an: 'kunde@example.com', wer: 'Person B', platz: PLATZ }, { id: null, an: 'neu@example.com', wer: 'Person B', platz: PLATZ }]);
  a.u.wegMelden({ id: 'm1', an: 'kunde@example.com', text: 'geheimer Text' });
  await ruhe();
  assert.deepEqual(a.u.gesendet.at(-1).body, { id: 'm1', an: 'kunde@example.com', wer: 'Person B', platz: PLATZ, fertig: true });
});

test('P6 Rechts beim Kunden steht, wer gerade an ihn schreibt (nicht man selbst)', () => {
  const a = ansicht();
  offenerKunde(a);
  a.post.kunde.vorgang.schreibt = [{ wer: 'Person A', seit: '2026-12-23T09:05:00.000Z' }, { wer: 'Person B', seit: '2026-12-23T09:06:00.000Z' }];
  a.u.zeige();
  assert.match(a.u.html, /Person A schreibt gerade eine Mail an diesen Kunden \(seit \d\d:05 Uhr\)/);
  assert.doesNotMatch(a.u.html, /Person B schreibt gerade/);
});

test('P6 Nur angefangene Mails mit Empfaenger aus der letzten Viertelstunde gelten als "schreibt gerade"', () => {
  const s = schreibfenster();
  const mail = { id: 'm1', betreff: 'Frage', antwortAn: ['kunde@example.com'], an: 'laden@example.invalid', kopie: '', postfach: 'laden@example.invalid', dateien: [] };
  const key = s.briefBeginnen('antwort', mail, { gesehen: '2026-12-23T09:00:00.000Z' });
  const offen = () => JSON.parse(JSON.stringify(s.offeneBriefe()));
  assert.deepEqual(offen(), [], 'noch kein Text');
  s.briefFuer(key).text = 'Guten Tag';
  assert.deepEqual(offen(), [{ id: 'm1', an: 'kunde@example.com' }]);
  s.briefFuer(key).am = Date.now() - 16 * 60_000;
  assert.deepEqual(offen(), [], 'liegt seit einer Viertelstunde');
});

// ---------- Kleines: "Rueckgaengig" 10 Sekunden nach Erledigt, Kundenakte in der Suche ----------
test('Nach "Erledigt" steht 10 Sekunden ein Knopf "Rückgängig"; er schickt genau den neuen Eintrag zurueck', async () => {
  const a = ansicht();
  offenerKunde(a);
  // Nach jedem Klick holt die Ansicht Liste und Kunde neu: dieselben Daten liefern.
  Object.assign(a.u.antwort, { vorgaenge: arbeit([]), kunde: structuredClone(a.post.kunde) });
  a.u.antwort.schreiben = { ...a.post.kunde.vorgang, stand: { art: 'erledigt', am: '2026-12-23T10:00:00.000Z' }, zuletzt: 'e7' };
  a.u.klick('data-post-aktion', { postAktion: 'erledigt' });
  await ruhe();
  assert.match(a.u.html, /Erledigt: Testkunde\. <button type="button" class="btn" data-post-rueck>Rückgängig<\/button>/);
  a.u.antwort.schreiben = { ok: true, anzahl: 1 };
  a.u.klick('data-post-rueck');
  await ruhe();
  assert.deepEqual(a.u.gesendet.at(-1).body, { aktion: 'rueckgaengig', wer: 'Person B', liste: [{ adresse: 'kunde@example.com', eintrag: 'e7' }], platz: PLATZ });
  assert.doesNotMatch(a.u.html, /data-post-rueck>/);
  // Ohne Klick: nach 10 Sekunden ist der Knopf weg.
  a.u.antwort.schreiben = { ...a.post.kunde.vorgang, stand: { art: 'erledigt', am: '2026-12-23T10:01:00.000Z' }, zuletzt: 'e8' };
  a.u.klick('data-post-aktion', { postAktion: 'erledigt' });
  await ruhe();
  assert.match(a.u.html, /data-post-rueck>/);
  a.u.uhren.at(-1)();
  assert.doesNotMatch(a.u.html, /data-post-rueck>/);
});

test('Suche zeigt Kunden aus der Kundenakte ueber den Mails, mit Sprung zur Akte und zu seinen Mails', () => {
  const a = ansicht();
  Object.assign(a.post, { q: '#1001', bereich: null, liste: { mails: [], gesamt: 0, weiter: null, kunden: [{ key: 'email:kunde@example.com', name: 'Testkunde', adresse: 'kunde@example.com', nummer: '#1001' }] } });
  a.u.zeige();
  assert.match(a.u.html, /In der Kundenakte.*<strong>Testkunde<\/strong> · Bestellung #1001/s);
  assert.match(a.u.html, /href="#\/kunden\?kunde=email%3Akunde%40example\.com">Kundenakte öffnen/);
  assert.match(a.u.html, /data-post-adresse="kunde@example.com">Mails dieses Kunden/);
  assert.match(a.u.html, /Keine Mail gefunden/);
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

// ---------- Monats-Haertetest Teil 2: wer nicht im Laden ist ----------
test('Teil 2 "Ohne Vertretung – bitte übernehmen" steht oben; rechts ist "Von … übernehmen" der Hauptknopf, Übergeben nur an Anwesende', async () => {
  const a = ansicht();
  const heute = lp.tagVon(new Date());
  const z = (adresse, stand, mehr = {}) => ({ id: `${adresse}-m`, adresse, name: adresse.split('@')[0], betreff: 'Frage', stand: { wer: null, ...stand }, letzte: {}, ...mehr });
  a.u.antwort.vorgaenge = { ...arbeit([
    z('neu@example.com', { art: 'neu', am: '2026-12-23T07:00:00.000Z' }),
    z('urlaub@example.com', { art: 'wir', am: '2026-12-23T09:00:00.000Z', wer: 'Person A' }, { ohneVertretung: { wer: 'Person A', bis: heute } }),
  ]), abwesend: [{ id: 'a1', wer: 'Person A', von: heute, bis: heute }] };
  await a.holeArbeit();
  a.u.zeige();
  const h = a.u.html;
  assert.ok(h.indexOf('aria-label="Ohne Vertretung – bitte übernehmen"') > 0);
  assert.ok(h.indexOf('data-post-mail="urlaub@') < h.indexOf('data-post-mail="neu@'), 'vor „Kunde wartet auf uns“');
  assert.match(h, /Person A ist nicht da \(bis \d\d\.\d\d\.\)/);
  assert.match(h, /<h2 class="post-gruppe">Nicht im Laden<\/h2><ul class="post-liste post-abwesend"><li class="small"><span>Person A: \d\d\.\d\d\.<\/span> <button type="button" class="btn btn-sm" data-post-abwesend-weg="a1"/);
  // Rechte Spalte: Hinweis und Hauptknopf; Person A ist kein Ziel fuer "Übergeben".
  offenerKunde(a);
  Object.assign(a.post.kunde.vorgang, { wer: 'Person A', ohneVertretung: { wer: 'Person A', bis: heute } });
  a.post.kunde.personen = ['Person A', 'Person B', 'Person C'];
  a.post.arbeit.personen = ['Person A', 'Person B', 'Person C'];
  a.u.zeige();
  assert.match(a.u.html, /Person A ist bis \d\d\.\d\d\. nicht da\. Bitte übernehmen\./);
  assert.match(a.u.html, /class="btn btn-primary" data-post-aktion="abloesen">Von Person A übernehmen</);
  a.u.klick('data-post-uebergeben-auf');
  assert.match(a.u.html, />An Person C übergeben</);
  assert.doesNotMatch(a.u.html, />An Person A übergeben</, 'nicht an jemanden, der nicht da ist');
});

test('Teil 2 Abwesenheit eintragen schickt Person, von, bis und "Ich bin"; Entfernen schickt die Kennung', async () => {
  const a = ansicht();
  a.post.arbeit = { ...arbeit([]), abwesend: [] };
  a.u.zeige();
  assert.match(a.u.html, /Alle sind da\./);
  a.u.klick('data-post-abwesend-auf');
  assert.match(a.u.html, /Wer\? <select id="postAbwesendWer"><option>Person A<\/option>/);
  a.u.felder = { '#postAbwesendWer': { value: 'Person A' }, '#postAbwesendVon': { value: '2026-12-28' }, '#postAbwesendBis': { value: '2026-12-30' } };
  a.u.antwort.schreiben = { abwesend: [{ id: 'a1', wer: 'Person A', von: '2026-12-28', bis: '2026-12-30' }] };
  a.u.klick('data-post-abwesend-setzen');
  await ruhe();
  assert.deepEqual(a.u.gesendet[0], { pfad: '/api/laden/post-abwesend', body: { aktion: 'setzen', person: 'Person A', von: '2026-12-28', bis: '2026-12-30', wer: 'Person B', platz: PLATZ } });
  assert.equal(a.u.toasts.at(-1)[0], 'Eingetragen: Person A ist vom 28.12. bis 30.12. nicht da.');
  assert.match(a.u.html, /Person A: 28\.12\. bis 30\.12\./);
  a.u.antwort.schreiben = { abwesend: [] };
  a.u.klick('data-post-abwesend-weg', { postAbwesendWeg: 'a1' });
  await ruhe();
  assert.deepEqual(a.u.gesendet.at(-1).body, { aktion: 'entfernen', id: 'a1', wer: 'Person B', platz: PLATZ });
});

// ---------- LP-LAYOUT (Bildschirm-Rundgang CC-RUNDGANG, 24.12.) ----------
/** @media-Bloecke aus post.css: [Bedingung, Inhalt]. Nur fuer die Layout-Pruefung, ohne CSS-Parser. */
function mediaBloecke(css) {
  const bloecke = [];
  for (const m of css.matchAll(/@media\s*([^{]+)\{/g)) {
    let tiefe = 1; let i = m.index + m[0].length;
    for (; i < css.length && tiefe; i += 1) tiefe += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
    bloecke.push([m[1].trim(), css.slice(m.index + m[0].length, i - 1)]);
  }
  return bloecke;
}
test('LP-LAYOUT A1 861 bis 1250 px: Spalten rollen einzeln, Kundenspalte neben der Mail, nicht unter der Liste', () => {
  const css = fs.readFileSync(new URL('../stile/post.css', import.meta.url), 'utf8');
  const mitte = mediaBloecke(css).filter(([b]) => /min-width:\s*861px/.test(b) && /max-width:\s*1250px/.test(b));
  assert.equal(mitte.length, 1, 'ein Block fuer 861 bis 1250 px');
  const [, inhalt] = mitte[0];
  assert.match(inhalt, /\.post-spalte\.post-lesen\s*\{\s*grid-area:\s*1 \/ 2 \/ 3 \/ 3;/);
  assert.match(inhalt, /\.post-spalte\.post-kunde\s*\{\s*grid-area:\s*1 \/ 3 \/ 3 \/ 4;/);
  // Die Seite darf hier nicht mitwachsen: sonst stehen die Knoepfe wieder unter der ganzen Liste.
  for (const [bedingung, block] of mediaBloecke(css)) {
    if (/max-width:\s*860px/.test(bedingung) || /print/.test(bedingung)) continue;
    assert.doesNotMatch(block, /height:\s*auto|overflow:\s*visible|post-kunde\s*\{[^}]*grid-column:\s*1 \/ -1/, `@media ${bedingung}`);
  }
  // Ohne Media-Query: feste Hoehe, jede Spalte rollt fuer sich.
  assert.match(css, /\.page:has\(> \.post-raster\) \{[^}]*display: flex;[^}]*height: calc\(100vh - var\(--post-oben, 0px\) - var\(--hinweis-h, 0px\)\)/);
  assert.match(css, /\.post-raster \{[^}]*flex: 1 1 0;[^}]*overflow: hidden/);
  assert.match(css, /\.post-spalte \{[^}]*overflow-y: auto/);
});

test('LP-LAYOUT A1 Handy: Klick auf eine Mail springt an ihren Anfang, auch nach dem Laden; „Zurück zur Liste“ an die alte Stelle', async () => {
  const a = ansicht();
  a.post.arbeit = arbeit([zeile('kunde@example.com', '2026-12-23T09:00:00.000Z')]);
  a.u.zeige();
  const sprung = [];
  a.u.felder = { '#main [data-post-rolle="lesen"]': { dataset: {}, scrollIntoView: o => sprung.push(o) } };
  a.u.antwort.mail = { id: 'kunde@example.com-mail', am: '2026-12-23T09:00:00.000Z', gelesen: true, betreff: 'Frage', text: '', dateien: [], von: {} };
  a.u.schmal = true; a.u.scrollY = 3000;
  a.u.klick('data-post-mail', { postMail: 'kunde@example.com-mail' });
  // Objekte aus dem vm-Kontext: nur den Wert vergleichen (anderer Prototyp).
  assert.deepEqual(sprung.map(o => o.block), ['start'], 'sofort');
  await ruhe();
  assert.deepEqual(sprung.map(o => o.block), ['start', 'start'], 'noch einmal, sobald die Mail geladen ist');
  // Ein Verlauf-Link bei offener Mail aendert die gemerkte Stelle der Liste nicht.
  a.u.scrollY = 120;
  a.u.klick('data-post-mail', { postMail: 'kunde@example.com-mail' }); await ruhe();
  a.u.klick('data-post-zurueck');
  assert.deepEqual(a.u.rollen, [3000]);
  assert.equal(a.post.wahl, null);
  // Breit: kein Springen, kein Zurueckrollen (die Spalten rollen einzeln).
  const b = ansicht();
  b.post.arbeit = arbeit([zeile('kunde@example.com', '2026-12-23T09:00:00.000Z')]);
  const breit = [];
  b.u.felder = { '#main [data-post-rolle="lesen"]': { dataset: {}, scrollIntoView: o => breit.push(o) } };
  b.u.antwort.mail = a.u.antwort.mail; b.u.scrollY = 500;
  b.u.klick('data-post-mail', { postMail: 'kunde@example.com-mail' }); await ruhe();
  b.u.klick('data-post-zurueck');
  assert.deepEqual([breit.length, (b.u.rollen ?? []).length], [0, 0]);
});

test('LP-LAYOUT A7 Verlauf markiert genau die Mails, nach denen „Bitte erst alle ansehen“ fragt', () => {
  const a = ansicht();
  offenerKunde(a, { wahl: 'm2', mail: { id: 'm2', am: '2026-12-23T09:50:00.000Z', gesehen: '2026-12-23T09:55:00.000Z', betreff: 'Noch eine Frage', text: '', dateien: [], von: {} } });
  a.post.kunde.verlauf = [{ art: 'ein', id: 'm2', am: '2026-12-23T09:50:00.000Z', text: 'Noch eine Frage' }, { art: 'ein', id: 'm1', am: '2026-12-23T09:00:00.000Z', text: 'Frage' }, { art: 'aus', id: 'o1', am: '2026-12-22T15:00:00.000Z', text: 'AW: Angebot' }];
  a.u.zeige();
  assert.match(a.u.html, /data-post-mail="m1">Frage<\/button> <strong class="post-wichtig">· noch nicht geöffnet<\/strong>/);
  assert.equal(a.u.html.match(/noch nicht geöffnet<\/strong>/g).length, 1, 'die offene Mail und unsere eigene nicht');
  a.post.kunde.verlauf[1].gelesen = true;
  a.u.zeige();
  assert.doesNotMatch(a.u.html, /noch nicht geöffnet<\/strong>/);
});

test('LP-LAYOUT A8 Unzustellbar-Meldung: „Mail kam nicht an“ statt „Kunde wartet“', () => {
  const jetzt = new Date('2026-12-23T12:00:00Z');
  const text = v => lp.statusTeile(v, { ich: 'Person B', jetzt }).map(t => t.text).join(' · ');
  const stand = { art: 'neu', am: '2026-12-23T08:05:00Z', wer: null };
  assert.equal(text({ adresse: 'mailer-daemon@mx.example.net', stand, letzte: {} }), 'niemand kümmert sich · Mail kam nicht an (gemeldet heute 09:05)');
  assert.equal(text({ adresse: 'Postmaster@example.org', stand: { ...stand, art: 'wir', grund: 'Antwort da' }, letzte: {} }), 'niemand kümmert sich · Mail kam nicht an (gemeldet heute 09:05)');
  assert.equal(text({ adresse: 'kunde@example.com', stand, letzte: {} }), 'niemand kümmert sich · noch nicht geantwortet · Kunde wartet seit heute 09:05');
  assert.equal(lp.UNZUSTELLBAR.test('mailer-daemon.fan@example.com'), false);
});

test('LP-LAYOUT A10 Abwesenheit entfernen: Knopf statt Textlink, „Rückgängig“ trägt sie wieder ein', async () => {
  const a = ansicht();
  a.post.arbeit = { ...arbeit([]), abwesend: [{ id: 'a1', wer: 'Person A', von: '2026-12-28', bis: '2026-12-30' }] };
  a.u.zeige();
  assert.match(a.u.html, /<button type="button" class="btn btn-sm" data-post-abwesend-weg="a1"/);
  a.u.antwort.schreiben = { abwesend: [] };
  a.u.klick('data-post-abwesend-weg', { postAbwesendWeg: 'a1' }); await ruhe();
  assert.match(a.u.html, />Entfernt: Person A, 28\.12\. bis 30\.12\. <button type="button" class="btn" data-post-rueck>Rückgängig<\/button>/);
  a.u.antwort.schreiben = { abwesend: [{ id: 'a2', wer: 'Person A', von: '2026-12-28', bis: '2026-12-30' }] };
  a.u.klick('data-post-rueck'); await ruhe();
  assert.deepEqual(a.u.gesendet.at(-1), { pfad: '/api/laden/post-abwesend', body: { aktion: 'setzen', person: 'Person A', von: '2026-12-28', bis: '2026-12-30', wer: 'Person B', platz: PLATZ } });
  assert.equal(a.u.gesendet.filter(x => x.pfad.includes('post-vorgang')).length, 0, 'kein Rueckgaengig an Vorgaengen');
  assert.match(a.u.html, /Person A: 28\.12\. bis 30\.12\./);
  // Ohne Klick: nach 10 Sekunden ist der Knopf weg.
  a.u.antwort.schreiben = { abwesend: [] };
  a.u.klick('data-post-abwesend-weg', { postAbwesendWeg: 'a2' }); await ruhe();
  a.u.uhren.at(-1)();
  assert.doesNotMatch(a.u.html, /data-post-rueck>/);
});

// ---------- LP-LAYOUT-REST (Pruefung PR 3561, P3) ----------
const MAIL_K = { id: 'kunde@example.com-mail', am: '2026-12-23T09:00:00.000Z', gelesen: true, betreff: 'Frage', text: '', dateien: [], von: {} };
function handyListe() {
  const a = ansicht();
  a.post.arbeit = arbeit([zeile('kunde@example.com', '2026-12-23T09:00:00.000Z')]);
  a.u.zeige();
  const sprung = []; const fokus = [];
  a.u.felder = { '#main [data-post-rolle="lesen"]': { dataset: {}, scrollIntoView: o => sprung.push(o.block) }, '#main .post-lesen .post-titel[tabindex="-1"]': { focus: o => fokus.push(o.preventScroll) } }; // nur die Mailueberschrift, nie die des Schreibfelds (Pruefung PR 3564, P3)
  a.u.antwort.mail = structuredClone(MAIL_K);
  a.u.schmal = true; a.u.scrollY = 3000;
  return { a, sprung, fokus };
}
test('LP-LAYOUT-REST Handy: wer beim Laden schon rollt oder in einem Feld steht, wird nicht zurückgeholt; sonst Fokus auf die Mailüberschrift', async () => {
  // Ruhig: zweiter Sprung und Fokus auf die Ueberschrift, ohne dabei zu rollen.
  const r = handyListe();
  r.a.u.klick('data-post-mail', { postMail: MAIL_K.id }); await ruhe();
  assert.deepEqual([r.sprung, r.fokus], [['start', 'start'], [true]]);
  assert.match(r.a.u.html, /<h2 class="post-titel" tabindex="-1">Frage<\/h2>/);
  // Der Kunde laedt nach und alles wird neu gezeichnet: der Fokus bleibt auf der Ueberschrift.
  r.a.u.aktiv = { matches: sel => sel.includes('.post-titel'), closest: () => null };
  r.a.u.antwort.kunde = structuredClone(r.a.post.kunde ?? { name: 'Testkunde', adresse: 'kunde@example.com', hinweise: [], bestellungen: [], personen: PERSONEN, verlauf: [] });
  await r.a.holeKunde(MAIL_K.id);
  assert.deepEqual(r.fokus, [true, true]);
  // Gerollt, waehrend die Mail laedt: nur der erste Sprung, kein Fokuswechsel.
  const g = handyListe();
  g.a.u.klick('data-post-mail', { postMail: MAIL_K.id });
  g.a.u.scrollY = 3400;
  await ruhe();
  assert.deepEqual([g.sprung, g.fokus], [['start'], []]);
  // In ein Feld geklickt (etwa die Suche): ebenso.
  const f = handyListe();
  f.a.u.klick('data-post-mail', { postMail: MAIL_K.id });
  f.a.u.aktiv = { matches: sel => /input/.test(sel), closest: () => null };
  await ruhe();
  assert.deepEqual([f.sprung, f.fokus], [['start'], []]);
});

test('LP-LAYOUT-REST Handy: nach Suche oder Ordnerwechsel springt „Zurück zur Liste“ nicht an eine alte Stelle', async () => {
  for (const wechsel of ['suche', 'ordner', 'gleich']) {
    const { a } = handyListe();
    a.u.klick('data-post-mail', { postMail: MAIL_K.id }); await ruhe();
    if (wechsel === 'suche') Object.assign(a.post, { q: 'Teppich', wahl: null, mail: null, kunde: null });
    if (wechsel === 'ordner') Object.assign(a.post, { bereich: null, schluessel: 'INBOX', wahl: null, mail: null, kunde: null });
    // "Neue Mail" und dann "Zurück": die Liste hinter der neuen Mail ist die der Suche bzw. des Ordners.
    a.u.klick('data-post-zurueck');
    assert.deepEqual(a.u.rollen ?? [], wechsel === 'gleich' ? [3000] : [], wechsel);
  }
});

test('LP-LAYOUT-REST „Entfernen“ verdrängt ein offenes „Rückgängig“ nach „Erledigt“ nicht', async () => {
  const a = ansicht();
  offenerKunde(a);
  a.post.arbeit = { ...arbeit([]), abwesend: [{ id: 'a1', wer: 'Person A', von: '2026-12-28', bis: '2026-12-30' }] };
  Object.assign(a.u.antwort, { vorgaenge: { ...arbeit([]), abwesend: [{ id: 'a1', wer: 'Person A', von: '2026-12-28', bis: '2026-12-30' }] }, kunde: structuredClone(a.post.kunde) });
  a.u.antwort.schreiben = { ...a.post.kunde.vorgang, stand: { art: 'erledigt', am: '2026-12-23T10:00:00.000Z' }, zuletzt: 'e7' };
  a.u.klick('data-post-aktion', { postAktion: 'erledigt' }); await ruhe();
  assert.match(a.u.html, /Erledigt: Testkunde\. <button type="button" class="btn" data-post-rueck>/);
  a.u.antwort.schreiben = { abwesend: [] };
  a.u.klick('data-post-abwesend-weg', { postAbwesendWeg: 'a1' }); await ruhe();
  assert.match(a.u.html, /Erledigt: Testkunde\. <button type="button" class="btn" data-post-rueck>/, 'Rückgängig von „Erledigt“ bleibt');
  assert.doesNotMatch(a.u.html, /Entfernt: Person A/);
  a.u.klick('data-post-rueck'); await ruhe();
  assert.deepEqual(a.u.gesendet.at(-1).body.aktion, 'rueckgaengig', 'nimmt „Erledigt“ zurück, nicht die Abwesenheit');
});

// "Zustellung verzögert": ladenpost-zustellung.test.mjs (Pruefung PR 3564).

test('LP-LAYOUT-REST Handy: Scroll Anchoring ist auf der Ladenpost aus (sonst springt Chrome nach dem Nachladen mitten in die Mail)', () => {
  const css = fs.readFileSync(new URL('../stile/post.css', import.meta.url), 'utf8');
  const handy = mediaBloecke(css).filter(([b, inhalt]) => /^\(max-width:\s*860px\)$/.test(b) && /overflow-anchor/.test(inhalt));
  assert.equal(handy.length, 1, 'im Handy-Block');
  assert.match(handy[0][1], /body:has\(\.post-raster\)\s*\{\s*overflow-anchor:\s*none;\s*\}/);
  assert.doesNotMatch(css.replace(handy[0][1], ''), /overflow-anchor/, 'nur dort, breit bleibt das Verhalten des Browsers');
});

test('Weg 2 Papierkorb schickt "Ich bin" mit; steht der Kunde danach unter "Erledigt", sagt es die Meldung', async () => {
  const a = ansicht();
  offenerKunde(a);
  a.u.antwort.schreiben = { nach: 'Papierkorb', art: 'papierkorb', erledigt: true };
  a.u.klick('data-post-korb', { postKorb: 'Papierkorb' });
  await ruhe();
  assert.deepEqual(a.u.gesendet[0].body, { id: 'm1', ziel: 'Papierkorb', wer: 'Person B', klick: { am: null, wer: null }, platz: PLATZ });
  assert.equal(a.u.toasts.at(-1)[0], 'Verschoben nach Papierkorb. Testkunde steht jetzt unter „Erledigt“.');
});

test('Fünf-Minuten-Test: jeder Klick rechts sagt, was jetzt gilt; „Kunde meldet sich später“ statt „Kunde meldet sich“', async () => {
  const a = ansicht();
  offenerKunde(a);
  a.u.zeige();
  assert.match(a.u.html, /data-post-aktion="meldet-sich">Kunde meldet sich später</);
  assert.match(a.u.html, /data-post-aktion="im-laden">Kunde war im Laden</);
  const melde = async (aktion, antwort) => {
    a.u.antwort.schreiben = { ...a.post.kunde.vorgang, ...antwort, zuletzt: 'e1' };
    a.u.klick('data-post-aktion', { postAktion: aktion });
    await ruhe();
    return a.u.toasts.at(-1)[0];
  };
  assert.equal(await melde('uebernehmen'), 'Du kümmerst dich um Testkunde');
  assert.equal(await melde('angerufen'), 'Anruf eingetragen bei Testkunde');
  assert.equal(await melde('zurueckgeben'), 'Zurückgegeben: Testkunde. Jetzt kümmert sich niemand.');
  a.u.felder = { '#postNachfassen': { value: '2026-12-30', checkValidity: () => true } };
  assert.equal(await melde('nachfassen', { stand: { art: 'wir', am: '2026-12-23T09:00:00.000Z', nachfassenAm: '2026-12-30', wiedermelden: true } }), 'Am 30.12. steht Testkunde unter „Heute fällig“.');
});

// ---------- LP-FIX: Eigenschaften ohne Test aus dem Mutationslauf der Gegenpruefung, unklarer Versand ----------
test('LP-FIX "Ich bin" gilt nur heute: der Name von gestern zaehlt am gemeinsamen Rechner nicht mehr', () => {
  const gestern = lp.tagVon(new Date(Date.now() - 86_400_000));
  const alt = ansicht({ speicher: new Map([['tp-post-wer', JSON.stringify([gestern, 'Person B'])]]) });
  alt.post.arbeit = arbeit([]);
  const heute = ansicht();
  heute.post.arbeit = arbeit([]);
  assert.deepEqual([alt.werBinIch(), heute.werBinIch()], ['', 'Person B']);
});

const MAIL = { id: 'm1', betreff: 'Frage', antwortAn: ['kunde@example.com'], an: 'laden@example.invalid', kopie: '', postfach: 'laden@example.invalid', dateien: [] };
const klickSendenIn = (s, key) => s.briefKlick({ target: { closest: sel => (sel === '.post-brief' ? { dataset: { brief: key } } : sel === '[data-brief-senden]' ? {} : null) } }, { wer: 'Person B', zeichne() {}, gesendet() {} });

test('LP-FIX Senden nur, wenn Bildschirm und Speicher uebereinstimmen: sonst geht nichts raus', async () => {
  const s = schreibfenster();
  const key = s.briefBeginnen('antwort', MAIL, { gesehen: '2026-12-23T09:00:00.000Z' });
  s.briefFuer(key).text = 'Ja, gern.';
  s.u.felder = { '#briefAn': { value: 'anders@example.com' }, '#briefText': { value: 'Ja, gern.' } };
  klickSendenIn(s, key); await ruhe();
  assert.deepEqual([s.u.gesendet.length, /Anzeige war nicht aktuell/.test(s.briefFuer(key).fehler)], [0, true]);
  s.u.felder = { '#briefAn': { value: 'kunde@example.com' }, '#briefText': { value: 'Ja, gern, aber anders.' } };
  klickSendenIn(s, key); await ruhe();
  assert.equal(s.u.gesendet.length, 0, 'Text auf dem Bildschirm weicht ab');
  // Gegenprobe: stimmt beides, geht genau dieser Text raus.
  s.u.felder = { '#briefAn': { value: 'kunde@example.com' }, '#briefText': { value: 'Ja, gern.' } };
  s.u.antworten = [{ gesendet: true, hinweis: null }];
  klickSendenIn(s, key); await ruhe();
  assert.deepEqual(s.u.gesendet.map(g => g.body.text), ['Ja, gern.']);
});

test('LP-FIX Zweiter Reiter ersetzt nie die sichtbare Mail; im Hintergrund wird sie nachgezogen', () => {
  const s = schreibfenster();
  s.andereReiter(() => {});
  const key = s.briefBeginnen('antwort', MAIL, { gesehen: '2026-12-23T09:00:00.000Z' });
  s.briefFuer(key).text = 'Mein Text';
  const anders = JSON.stringify({ ...JSON.parse(JSON.stringify(s.briefFuer(key))), text: 'Text aus dem anderen Reiter', am: Date.now() });
  s.u.felder = { '#main .post-brief': { dataset: { brief: key } } };
  s.u.reiter({ key: `tp-post-brief:${key}`, newValue: anders });
  assert.equal(s.briefFuer(key).text, 'Mein Text', 'sichtbar: nie ausgetauscht');
  s.u.reiter({ key: `tp-post-brief:${key}`, newValue: null });
  assert.deepEqual([s.briefFuer(key)?.text, s.briefFuer(key)?.woanders], ['Mein Text', true], 'anderswo gesendet: bleibt stehen, mit Hinweis');
  // Gegenprobe: nicht sichtbar, dann gilt der neuere Stand des anderen Reiters.
  s.u.felder = {};
  s.u.reiter({ key: `tp-post-brief:${key}`, newValue: anders });
  assert.equal(s.briefFuer(key).text, 'Text aus dem anderen Reiter');
});

test('LP-FIX Unklarer Versand: rechts Hinweis mit richtigem Rat und zwei Knoepfen, Statuszeile nennt es', async () => {
  const a = ansicht();
  offenerKunde(a);
  a.post.kunde.vorgang.unklar = [{ wer: 'Person A', am: '2026-12-23T10:01:00.000Z' }];
  a.u.zeige();
  assert.match(a.u.html, /Ob sie rausging, ist unklar; unter „Gesendet“ steht sie in diesem Fall nicht\. Bitte Person A fragen oder den Kunden anrufen\./);
  assert.match(a.u.html, /data-post-aktion="versand-angekommen">Ist angekommen<\/button><button type="button" class="btn" data-post-aktion="versand-nicht-angekommen">Nicht angekommen</);
  assert.doesNotMatch(a.u.html, /Gesendet“ nachsehen/);
  Object.assign(a.u.antwort, { vorgaenge: arbeit([]), kunde: structuredClone(a.post.kunde) });
  a.u.antwort.schreiben = { ...a.post.kunde.vorgang, unklar: undefined };
  a.u.klick('data-post-aktion', { postAktion: 'versand-nicht-angekommen' });
  await ruhe();
  assert.equal(a.u.gesendet.at(-1).body.aktion, 'versand-nicht-angekommen');
  const teile = lp.statusTeile({ stand: { art: 'neu', am: '2026-12-23T09:00:00.000Z' }, unklar: [{ wer: 'Person A', am: '2026-12-23T10:01:00.000Z' }] }, { jetzt: new Date('2026-12-23T12:00:00.000Z') });
  assert.equal(teile.some(t => t.wichtig && /^Mail von Person A .*unklar, ob sie rausging$/.test(t.text)), true);
});

// ---------- LP-LUECKEN: Platz-Kennung (Gegenpruefung P2-2) und Spam-Zaehler (Monatslauf, Weg 3) ----------
test('LP-LUECKEN P2-2 Jede Schreibaktion schickt dieselbe Platz-Kennung; fehlt sie, wird sie einmal erzeugt; Abmelden laesst sie stehen', async () => {
  const speicher = new Map([['tp-post-wer', JSON.stringify([lp.tagVon(new Date()), 'Person B'])]]);
  const a = ansicht({ speicher });
  offenerKunde(a);
  a.post.arbeit = arbeit([]);
  a.u.antwort.schreiben = structuredClone(a.post.kunde.vorgang);
  a.klick('data-post-aktion', { postAktion: 'angerufen' }); await ruhe();
  a.u.wegMelden({ id: 'm1', an: 'kunde@example.com', text: 'x' }); await ruhe();
  const kennung = speicher.get('tp-post-platz');
  assert.match(kennung || '', /^[A-Za-z0-9_-]{8,64}$/);
  const mitPlatz = a.u.gesendet.filter(g => /post-(vorgang|schreibt)$/.test(g.pfad));
  assert.ok(mitPlatz.length >= 2, JSON.stringify(a.u.gesendet.map(g => g.pfad)));
  assert.deepEqual([...new Set(mitPlatz.map(g => g.body.platz))], [kennung]);
  a.notizenVerwerfen();
  assert.equal(speicher.get('tp-post-platz'), kennung, 'die Kennung gehoert zum Platz, nicht zur Person');
  speicher.set('tp-post-wer', JSON.stringify([lp.tagVon(new Date()), 'Person A'])); // die Naechste waehlt ihren Namen
  const b = ansicht({ speicher });
  b.u.post.arbeit = arbeit([]);
  offenerKunde(b);
  b.u.antwort.schreiben = structuredClone(b.post.kunde.vorgang);
  b.klick('data-post-aktion', { postAktion: 'angerufen' }); await ruhe();
  assert.equal(b.u.gesendet.at(-1).body.platz, kennung, 'nach dem Neuladen dieselbe Kennung');
});

test('LP-LUECKEN P2-2 Derselbe Name an einem anderen Platz ist nicht "du": rechts, in der Zeile und bei "schreibt gerade"', () => {
  const a = ansicht();
  offenerKunde(a);
  Object.assign(a.post.kunde.vorgang, { wer: 'Person B', werPlatz: 'platz-anders-0002', stand: { art: 'wir', am: '2026-12-23T09:00:00.000Z' }, schreibt: [{ wer: 'Person B', platz: 'platz-anders-0002', seit: '2026-12-23T09:05:00.000Z' }, { wer: 'Person B', platz: PLATZ, seit: '2026-12-23T09:06:00.000Z' }] });
  a.u.zeige();
  assert.match(a.u.html, /Person B an einem anderen Platz kümmert sich/);
  assert.match(a.u.html, /data-post-aktion="abloesen">Von Person B an einem anderen Platz übernehmen/);
  assert.doesNotMatch(a.u.html, /Zurückgeben|Du kümmerst dich/);
  assert.match(a.u.html, /Person B an einem anderen Platz schreibt gerade eine Mail an diesen Kunden \(seit \d\d:05 Uhr\)/);
  assert.equal((a.u.html.match(/schreibt gerade eine Mail/g) || []).length, 1, 'der eigene Platz steht nicht da');
  // Am eigenen Platz (oder ohne Kennung am Eintrag) bleibt es "du".
  a.post.kunde.vorgang.werPlatz = PLATZ; a.u.zeige();
  assert.match(a.u.html, /Du kümmerst dich/);
  delete a.post.kunde.vorgang.werPlatz; a.u.zeige();
  assert.match(a.u.html, /Du kümmerst dich/);
  const teile = v => lp.statusTeile(v, { ich: 'Person B', platz: PLATZ }).map(x => x.text);
  const z = { stand: { art: 'wir', am: '2026-12-23T09:00:00.000Z', wer: 'Person B' }, werPlatz: 'platz-anders-0002', schreibt: [{ wer: 'Person B', platz: 'platz-anders-0002', seit: '2026-12-23T09:05:00.000Z' }] };
  assert.ok(teile(z).includes('Person B an einem anderen Platz kümmert sich'), teile(z).join(' · '));
  assert.ok(teile(z).some(x => /^Person B an einem anderen Platz schreibt gerade/.test(x)));
  assert.ok(teile({ ...z, werPlatz: PLATZ, schreibt: [] }).includes('du kümmerst dich'));
});

test('LP-LUECKEN Spam-Ordner: Startansicht zaehlt ungelesene Mails und fuehrt hin, verschiebt nichts', () => {
  const a = ansicht();
  a.post.arbeit = arbeit([]);
  a.post.ordner = { ordner: [{ schluessel: 'SU5CT1g', name: 'Posteingang', art: 'eingang', mails: 4, ungelesen: 1 }, { schluessel: 'U3BhbQ', name: 'Spam', art: 'spam', mails: 9, ungelesen: 3 }], personen: PERSONEN, bausteine: [] };
  a.u.zeige();
  assert.match(a.u.html, /Im Ordner „Spam“ liegen 3 ungelesene Mails\. Bitte einmal am Tag nachsehen, ob eine Kundenmail dabei ist/);
  assert.match(a.u.html, /data-post-ordner="U3BhbQ">Ansehen/);
  a.post.ordner.ordner[1].ungelesen = 0; a.u.zeige();
  assert.doesNotMatch(a.u.html, /post-spam/, 'nichts Neues im Spam: kein Hinweis');
  assert.deepEqual(a.u.gesendet, [], 'nichts verschoben, nichts markiert');
});

test('LP-LUECKEN P2-2 Senden schickt die Platz-Kennung mit', async () => {
  const s = schreibfenster();
  const key = s.briefBeginnen('antwort', { id: 'm1', betreff: 'Frage', antwortAn: ['kunde@example.com'], an: 'laden@example.invalid', kopie: '', postfach: 'laden@example.invalid', dateien: [] }, { gesehen: '2026-12-23T09:00:00.000Z' });
  s.briefFuer(key).text = 'Ja.';
  s.u.antworten = [{ gesendet: true, hinweis: null }];
  s.briefKlick({ target: { closest: sel => (sel === '.post-brief' ? { dataset: { brief: key } } : sel === '[data-brief-senden]' ? {} : null) } }, { wer: 'Person B', platz: PLATZ, zeichne() {}, gesendet() {} });
  await ruhe();
  assert.deepEqual([s.u.gesendet[0].pfad, s.u.gesendet[0].body.wer, s.u.gesendet[0].body.platz], ['/api/laden/post-senden', 'Person B', PLATZ]);
});

test('LP-LUECKEN Vertraulichkeit P3-1: Rueckfragetext und bestaetigte Schluessel (kontakt@-Uhrzeit) stehen nie im Browser-Speicher', async () => {
  const s = schreibfenster();
  const key = s.briefBeginnen('antwort', { id: 'm1', betreff: 'Frage', antwortAn: ['kunde@example.com'], an: 'laden@example.invalid', kopie: '', postfach: 'laden@example.invalid', dateien: [] }, { gesehen: '2026-12-23T09:00:00.000Z' });
  s.briefFuer(key).text = 'Ja, gern.';
  const satz = 'Aus dem Hauptpostfach (kontakt@) wurde um 10:55 Uhr an kunde@example.com geschrieben. Deine Mail ist noch nicht raus.';
  s.u.antworten = [{ status: 409, message: satz, daten: { konflikt: ['kontakt:kunde@example.com:2026-12-23T09:55:00.000Z', 'an:kunde@example.com'] } }];
  s.briefKlick({ target: { closest: sel => (sel === '.post-brief' ? { dataset: { brief: key } } : sel === '[data-brief-senden]' ? {} : null) } }, { wer: 'Person B', zeichne() {}, gesendet() {} });
  await ruhe();
  assert.equal(s.briefFuer(key).fehler, satz, 'auf dem Bildschirm steht die Rueckfrage');
  const gespeichert = [...s.u.speicher.values()].join(' ');
  assert.match(gespeichert, /Ja, gern\./, 'die Mail selbst bleibt gespeichert');
  assert.doesNotMatch(gespeichert, /kontakt@|kontakt:kunde|10:55/);
  // Aeltere Staende mit Rueckfrage im Speicher werden beim Laden bereinigt.
  const alt = { key: 'm2', id: 'm2', art: 'antwort', an: 'kunde@example.com', kopie: '', betreff: 'AW', text: 'x', am: Date.now(), dateien: [], original: [], ki: {}, fehler: satz, bestaetigt: ['kontakt:kunde@example.com:2026-12-23T09:55:00.000Z'] };
  const map = new Map([['tp-post-brief:m2', JSON.stringify(alt)]]);
  const ctx = { esc, stehendeHinweise: () => () => {}, toast() {}, betreffMit: lp.betreffMit, offenerPlatzhalter: lp.offenerPlatzhalter, orgSchreiben: async () => ({}), localStorage: Object.assign(Object.create({ getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) }), { 'tp-post-brief:m2': map.get('tp-post-brief:m2') }), document: { querySelector: () => null }, window: { confirm: () => true }, crypto: globalThis.crypto, Object, JSON, structuredClone };
  vm.runInNewContext(`${BRIEF}\n0`, ctx);
  assert.doesNotMatch(map.get('tp-post-brief:m2'), /kontakt/);
  assert.match(map.get('tp-post-brief:m2'), /"text":"x"/);
});

test('LP-LUECKEN Gesamtpruefung P3-2: Abmelden mit ungespeicherter Notiz fragt erst; ohne Notiz nicht', async () => {
  const speicher = WER();
  const a = ansicht({ speicher });
  offenerKunde(a);
  a.u.zeige();
  assert.equal(a.abmeldenErlaubt(), true);
  assert.equal(a.u.fragen, undefined, 'ohne Notiz keine Frage');
  tippeNotiz(a, 'Kunde will Rueckruf nach 15 Uhr');
  a.u.confirmJa = false;
  assert.equal(a.abmeldenErlaubt(), false, 'Nein: nicht abmelden, die Notiz bleibt');
  assert.match(a.u.fragen.at(-1), /^Eine ungespeicherte Notiz geht beim Abmelden verloren\. Trotzdem abmelden\?$/);
  assert.ok([...speicher.keys()].some(k => k.startsWith('tp-post-notiz:')));
  a.u.confirmJa = true;
  assert.equal(a.abmeldenErlaubt(), true);
  const ereignisse = fs.readFileSync(new URL('../ereignisse.mjs', import.meta.url), 'utf8');
  assert.equal((ereignisse.match(/if \(!abmeldenErlaubt\(\)\) return; verwerfeProzessKontext\(\);/g) || []).length, 2, 'beide Abmeldeknoepfe fragen vorher');
});

// ---------- LP-LUECKEN-4: mehrere neue Mails, nur die neueste geoeffnet (Weg 16) ----------
test('Weg 16 Zwei neue Mails, nur die neueste offen: vor „Erledigt“, „Wieder melden“, „Rückruf“, „Kunde meldet sich“, „Warten auf Kunde/Lieferant“ fragt die Ansicht; „Abbrechen“ schickt nichts', async () => {
  const zwei = a => offenerKunde(a, {
    wahl: 'm2', mail: { id: 'm2', am: '2026-12-23T09:50:00.000Z', gesehen: '2026-12-23T09:55:00.000Z', betreff: 'Noch eine Frage', text: '', dateien: [], von: {} },
  });
  for (const [aktion, felder] of [['erledigt', null], ['meldet-sich', null], ['warten-kunde', null], ['warten-lieferant', null], ['nachfassen', { '#postNachfassen': { value: '2026-12-28', checkValidity: () => true } }], ['rueckruf', { '#postRueckruf': { value: '2026-12-28', checkValidity: () => true } }]]) {
    const a = ansicht();
    zwei(a);
    a.post.kunde.verlauf = [{ art: 'ein', id: 'm2', am: '2026-12-23T09:50:00.000Z', text: 'Noch eine Frage' }, { art: 'ein', id: 'm1', am: '2026-12-23T09:00:00.000Z', text: 'Frage', gelesen: false }, { art: 'aus', id: 'o1', am: '2026-12-22T15:00:00.000Z', text: 'AW: Angebot' }];
    a.u.felder = felder || {};
    a.post.arbeit = arbeit([]); a.u.antwort.vorgaenge = arbeit([]);
    a.u.antwort.schreiben = { ...a.post.kunde.vorgang, stand: { art: 'erledigt', am: '2026-12-23T10:00:00.000Z' } };
    a.u.confirmJa = false;
    a.u.klick('data-post-aktion', { postAktion: aktion }); await ruhe();
    assert.equal(a.u.fragen?.length, 1, aktion);
    assert.match(a.u.fragen[0], /Von Testkunde sind 2 neue Mails da, eine davon ist noch nicht geöffnet\. Bitte erst alle ansehen\./);
    assert.equal(a.u.gesendet.filter(x => x.pfad.includes('post-vorgang')).length, 0, `${aktion}: Abbrechen schickt nichts`);
    a.u.confirmJa = true;
    a.u.klick('data-post-aktion', { postAktion: aktion }); await ruhe();
    assert.equal(a.u.gesendet.filter(x => x.pfad.includes('post-vorgang')).length, 1, `${aktion}: „Trotzdem“ trägt ein`);
  }
});

test('Weg 16 Gegenproben: „Ich übernehme“ fragt nicht; ist die ältere Mail gelesen oder hier geöffnet, fragt auch „Erledigt“ nicht', async () => {
  const verlauf = gelesen => [{ art: 'ein', id: 'm2', am: '2026-12-23T09:50:00.000Z', text: 'Noch eine Frage' }, { art: 'ein', id: 'm1', am: '2026-12-23T09:00:00.000Z', text: 'Frage', gelesen }];
  const a = ansicht();
  offenerKunde(a, { wahl: 'm2', mail: { id: 'm2', am: '2026-12-23T09:50:00.000Z', gesehen: '2026-12-23T09:55:00.000Z', betreff: 'Noch eine Frage', text: '', dateien: [], von: {} } });
  a.post.arbeit = arbeit([]); a.u.antwort.vorgaenge = arbeit([]);
  a.u.antwort.schreiben = { ...a.post.kunde.vorgang, stand: { art: 'wir', am: '2026-12-23T10:00:00.000Z' } };
  a.post.kunde.verlauf = verlauf(false);
  a.u.klick('data-post-aktion', { postAktion: 'uebernehmen' }); await ruhe();
  assert.equal(a.u.fragen?.length ?? 0, 0);
  a.post.kunde.verlauf = verlauf(true);
  a.u.klick('data-post-aktion', { postAktion: 'erledigt' }); await ruhe();
  assert.equal(a.u.fragen?.length ?? 0, 0);
  assert.equal(a.u.gesendet.filter(x => x.pfad.includes('post-vorgang')).length, 2);
});

// ---------- LP-LUECKEN-6: Papierkorb und Mehrplatz-Schutz (Nachtpruefung P2-A) ----------
test('LP6 Papierkorb schickt Name, Platz und den gezeigten Klick-Stand mit (wie „Erledigt“)', async () => {
  const a = ansicht();
  offenerKunde(a);
  a.post.kunde.vorgang.klick = { am: '2026-12-23T09:30:00.000Z', wer: 'Person A' };
  a.post.arbeit = arbeit([]); a.u.antwort.vorgaenge = arbeit([]);
  a.u.antwort.schreiben = { nach: 'Papierkorb', art: 'papierkorb', erledigt: true };
  a.u.klick('data-post-korb', { postKorb: 'Papierkorb' }); await ruhe();
  const b = a.u.gesendet.find(x => x.pfad.endsWith('post-verschieben'))?.body;
  assert.deepEqual([b?.wer, b?.platz, b?.klick], ['Person B', PLATZ, { am: '2026-12-23T09:30:00.000Z', wer: 'Person A' }]);
});

// ---------- LP-LUECKEN-5 (Pruefung PR 3549) ----------
const M1 = { id: 'm1', am: '2026-12-23T09:00:00.000Z', gesehen: '2026-12-23T09:00:00.000Z', betreff: 'Frage', text: '', dateien: [], von: {} };
const M2 = { id: 'm2', am: '2026-12-23T09:50:00.000Z', gesehen: '2026-12-23T09:55:00.000Z', betreff: 'Noch eine Frage', text: '', dateien: [], von: {} };
const ZWEI = (gelesen = false) => [{ art: 'ein', id: 'm2', am: M2.am, text: 'Noch eine Frage' }, { art: 'ein', id: 'm1', am: M1.am, text: 'Frage', gelesen }, { art: 'aus', id: 'o1', am: '2026-12-22T15:00:00.000Z', text: 'AW: Angebot' }];

test('LP5 Senden: neueste Mail offen, ältere nie geöffnet: dieselbe Frage wie vor „Erledigt“ („Trotzdem senden“); Weiterleiten, neue Mail und ältere offen fragen nicht', async () => {
  let o = null;
  const a = ansicht({ briefKlick: (e, opt) => { o = opt; return false; } });
  offenerKunde(a, { wahl: 'm2', mail: { ...M2 } });
  a.post.kunde.verlauf = ZWEI();
  a.u.klick('data-nichts');
  assert.equal(typeof o?.vorDemSenden, 'function', 'die Ansicht gibt dem Schreibfenster die Frage mit');
  a.u.confirmJa = false;
  assert.equal(await o.vorDemSenden({ art: 'antwort', id: 'm2' }), false, 'Abbrechen: nicht senden');
  assert.match(a.u.fragen[0], /^Von Testkunde sind 2 neue Mails da, eine davon ist noch nicht geöffnet\. Bitte erst alle ansehen\.$/);
  assert.equal(a.u.knoepfe[0], 'Trotzdem senden');
  a.u.confirmJa = true;
  assert.equal(await o.vorDemSenden({ art: 'allen', id: 'm2' }), true, '„Trotzdem senden“');
  for (const b of [{ art: 'weiter', id: 'm2' }, { art: 'neu', id: null }, { art: 'antwort', id: 'm9' }]) assert.equal(await o.vorDemSenden(b), true, b.art);
  assert.equal(a.u.fragen.length, 2, 'nur Antworten auf die gezeigte Mail fragen');
  // Aeltere Mail offen: die Antwort kennt nur sie, die neuere haelt den Kunden in "zu tun" (vorgangStand, `gesehen`).
  Object.assign(a.post, { wahl: 'm1', mail: { ...M1 } });
  assert.equal(await o.vorDemSenden({ art: 'antwort', id: 'm1' }), true);
  assert.equal(a.u.fragen.length, 2);
});

test('LP5 Schreibfenster: „Abbrechen“ in der Frage sendet nichts und lässt den Entwurf, wie er ist; ein zweiter Klick währenddessen fragt nicht doppelt', async () => {
  const s = schreibfenster();
  const key = s.briefBeginnen('antwort', { id: 'm2', betreff: 'Noch eine Frage', antwortAn: ['kunde@example.com'], an: 'laden@example.invalid', kopie: '', postfach: 'laden@example.invalid', dateien: [] }, { gesehen: '2026-12-23T09:55:00.000Z' });
  const b = s.briefFuer(key);
  b.text = 'Guten Tag, anbei das Angebot.';
  const vorher = JSON.stringify(b);
  let fragen = 0; let ja = false; let antworte = null;
  const vorDemSenden = () => { fragen += 1; return new Promise(r => { antworte = () => r(ja); }); };
  const klick = () => s.briefKlick({ target: { closest: sel => (sel === '.post-brief' ? { dataset: { brief: key } } : sel === '[data-brief-senden]' ? {} : null) } }, { wer: 'Person A', zeichne() {}, gesendet() {}, vorDemSenden });
  klick(); klick(); await ruhe();
  assert.equal(fragen, 1, 'solange die Frage steht, fragt ein zweiter Klick nicht noch einmal');
  let fokus = 0;
  s.u.felder = { '[data-brief-senden]': { focus: () => { fokus += 1; } } };
  antworte(); await ruhe();
  assert.equal(s.u.gesendet.length, 0, 'nichts gesendet');
  assert.equal(fokus, 1, 'nach „Abbrechen“ steht der Fokus wieder auf „Senden“');
  assert.equal(JSON.stringify(s.briefFuer(key)), vorher, 'Entwurf unverändert');
  ja = true; s.u.antworten = [{ ok: true }];
  klick(); await ruhe(); antworte(); await ruhe();
  assert.equal(fragen, 2);
  assert.deepEqual(s.u.gesendet.map(x => x.pfad), ['/api/laden/post-senden']);
  assert.equal(s.u.gesendet[0].body.text, 'Guten Tag, anbei das Angebot.');
});

test('LP5 Ältere Mail wirklich an diesem Platz geöffnet (Klick in der Liste), danach die neueste: „Erledigt“ fragt nicht; ohne das Öffnen fragt es', async () => {
  for (const auchM1 of [true, false]) {
    const a = ansicht();
    a.post.arbeit = arbeit([]); a.u.antwort.vorgaenge = arbeit([]);
    a.u.antwort.kunde = { name: 'Testkunde', adresse: 'kunde@example.com', gesehen: '2026-12-23T09:55:00.000Z', hinweise: [], bestellungen: [], personen: PERSONEN, verlauf: ZWEI(false),
      vorgang: { adresse: 'kunde@example.com', stand: { art: 'wir', am: M2.am }, wer: null, eintraege: [], klick: { am: null, wer: null } } };
    for (const m of auchM1 ? [M1, M2] : [M2]) {
      a.u.antwort.mail = { ...m, gelesen: true, antwortAn: ['kunde@example.com'] };
      a.u.klick('data-post-mail', { postMail: m.id }); await ruhe();
    }
    assert.equal(a.post.wahl, 'm2'); assert.equal(a.post.kunde?.name, 'Testkunde');
    a.u.antwort.schreiben = { ...a.post.kunde.vorgang, stand: { art: 'erledigt', am: '2026-12-23T10:00:00.000Z' } };
    a.u.confirmJa = false;
    a.u.klick('data-post-aktion', { postAktion: 'erledigt' }); await ruhe();
    assert.equal(a.u.fragen?.length ?? 0, auchM1 ? 0 : 1, auchM1 ? 'm1 hier geöffnet' : 'm1 nie geöffnet');
    assert.equal(a.u.gesendet.filter(x => x.pfad.includes('post-vorgang')).length, auchM1 ? 1 : 0);
  }
});

test('LP5 Während der Frage vor dem Senden Ansicht oder Mail gewechselt: „Trotzdem senden“ sendet nicht', async () => {
  for (const wechsel of ['ansicht', 'mail']) {
    let o = null;
    const a = ansicht({ briefKlick: (e, opt) => { o = opt; return false; } });
    offenerKunde(a, { wahl: 'm2', mail: { ...M2 } });
    a.post.kunde.verlauf = ZWEI();
    a.u.klick('data-nichts');
    let weiter;
    a.u.frageHaelt = new Promise(r => { weiter = r; });
    a.u.confirmJa = true;
    const antwort = o.vorDemSenden({ art: 'antwort', id: 'm2' });
    await ruhe();
    if (wechsel === 'ansicht') a.u.state.route.view = 'heute'; else a.post.wahl = 'm1';
    weiter();
    // Nicht senden, aber nie still: das Schreibfenster bekommt den Grund (Pruefung PR 3553, zweite Runde).
    const r = await antwort;
    if (wechsel === 'ansicht') {
      // Seite gewechselt: Grund beim Entwurf, aber keine Meldung auf der fremden Seite (Pruefung PR 3553, dritte Runde, P3).
      assert.match(r?.nichtGesendet || '', /^Nicht gesendet: Du hattest die Seite gewechselt\. Dein Entwurf ist gespeichert/, wechsel);
      assert.equal(r.still, true, wechsel);
    } else {
      // Andere Mail offen oder verschoben: der Text nennt den Weg ueber "Als neue Mail weiterschreiben".
      assert.match(r?.nichtGesendet || '', /^Nicht gesendet: Die Mail ist nicht mehr offen\. Dein Entwurf ist gespeichert\..*„Als neue Mail weiterschreiben“/, wechsel);
      assert.equal(r.still, undefined, wechsel);
    }
  }
  // Ohne Wechsel bleibt "Abbrechen" ein schlichtes Nein (keine Meldung).
  let o = null;
  const a = ansicht({ briefKlick: (e, opt) => { o = opt; return false; } });
  offenerKunde(a, { wahl: 'm2', mail: { ...M2 } });
  a.post.kunde.verlauf = ZWEI();
  a.u.klick('data-nichts');
  a.u.confirmJa = false;
  assert.equal(await o.vorDemSenden({ art: 'antwort', id: 'm2' }), false);
});

test('LP5 Schreibfenster: Mail während der Frage nicht mehr offen: nichts gesendet, sichtbare Meldung, Entwurf bleibt mit Hinweis oben', async () => {
  const s = schreibfenster();
  const key = s.briefBeginnen('antwort', { id: 'm2', betreff: 'Noch eine Frage', antwortAn: ['kunde@example.com'], an: 'laden@example.invalid', kopie: '', postfach: 'laden@example.invalid', dateien: [] }, { gesehen: '2026-12-23T09:55:00.000Z' });
  s.briefFuer(key).text = 'Guten Tag, anbei das Angebot.';
  const grund = 'Nicht gesendet: Die Mail ist nicht mehr offen. Dein Entwurf ist gespeichert, bitte noch einmal auf „Senden“ klicken.';
  s.briefKlick({ target: { closest: sel => (sel === '.post-brief' ? { dataset: { brief: key } } : sel === '[data-brief-senden]' ? {} : null) } }, { wer: 'Person A', zeichne() {}, gesendet() {}, vorDemSenden: async () => ({ nichtGesendet: grund }) });
  await ruhe();
  assert.equal(s.u.gesendet.length, 0, 'nichts gesendet');
  assert.deepEqual(s.u.toasts, [`Mail an kunde@example.com: ${grund}`], 'sichtbare Meldung');
  assert.equal(s.briefFuer(key)?.text, 'Guten Tag, anbei das Angebot.', 'Entwurf bleibt');
  assert.match(s.briefHinweis(null, null), /Senden nicht abgeschlossen:<\/strong> Mail an kunde@example\.com/, 'oben auffindbar');
});

test('LP5-P3 Schreibfenster: Seite während der Frage gewechselt: kein Toast, Grund und Entwurf bleiben', async () => {
  const s = schreibfenster();
  const key = s.briefBeginnen('antwort', { id: 'm2', betreff: 'Noch eine Frage', antwortAn: ['kunde@example.com'], an: 'laden@example.invalid', kopie: '', postfach: 'laden@example.invalid', dateien: [] }, { gesehen: '2026-12-23T09:55:00.000Z' });
  s.briefFuer(key).text = 'Guten Tag.';
  const grund = 'Nicht gesendet: Du hattest die Seite gewechselt. Dein Entwurf ist gespeichert, bitte noch einmal auf „Senden“ klicken.';
  s.briefKlick({ target: { closest: sel => (sel === '.post-brief' ? { dataset: { brief: key } } : sel === '[data-brief-senden]' ? {} : null) } }, { wer: 'Person A', zeichne() {}, gesendet() {}, vorDemSenden: async () => ({ nichtGesendet: grund, still: true }) });
  await ruhe();
  assert.equal(s.u.gesendet.length, 0);
  assert.deepEqual(s.u.toasts, [], 'keine Meldung auf der fremden Seite');
  assert.equal(s.briefFuer(key)?.fehler, grund, 'Grund steht beim Entwurf');
  assert.match(s.briefHinweis(null, null), /Senden nicht abgeschlossen:<\/strong> Mail an kunde@example\.com/, 'oben auffindbar');
});

test('LP5-P3 Schreibfenster: Mail nicht mehr offen UND Entwurf im zweiten Reiter verworfen: kein „Entwurf ist gespeichert“', async () => {
  const s = schreibfenster();
  const key = s.briefBeginnen('antwort', { id: 'm2', betreff: 'Noch eine Frage', antwortAn: ['kunde@example.com'], an: 'laden@example.invalid', kopie: '', postfach: 'laden@example.invalid', dateien: [] }, { gesehen: '2026-12-23T09:55:00.000Z' });
  s.briefFuer(key).text = 'Guten Tag.';
  let ja;
  const ziel = attr => ({ target: { closest: sel => (sel === '.post-brief' ? { dataset: { brief: key } } : sel === attr ? { dataset: { briefWeg: key } } : null) } });
  s.briefKlick(ziel('[data-brief-senden]'), { wer: 'Person A', zeichne() {}, gesendet() {}, vorDemSenden: () => new Promise(r => { ja = r; }) });
  await ruhe();
  s.briefKlick(ziel('[data-brief-weg]'), { wer: 'Person A', zeichne() {} });
  ja({ nichtGesendet: 'Nicht gesendet: Die Mail ist nicht mehr offen. Dein Entwurf ist gespeichert.' }); await ruhe();
  assert.equal(s.u.gesendet.length, 0);
  assert.deepEqual(s.u.toasts, ['Nicht gesendet: Die Mail an kunde@example.com wurde inzwischen verworfen.']);
  assert.equal(s.briefFuer(key), null, 'nicht wieder angelegt');
});

test('LP5 Schreibfenster: Entwurf während der Frage verworfen: „Trotzdem senden“ sendet nichts und sagt es', async () => {
  const s = schreibfenster();
  const key = s.briefBeginnen('antwort', { id: 'm2', betreff: 'Noch eine Frage', antwortAn: ['kunde@example.com'], an: 'laden@example.invalid', kopie: '', postfach: 'laden@example.invalid', dateien: [] }, { gesehen: '2026-12-23T09:55:00.000Z' });
  s.briefFuer(key).text = 'Guten Tag.';
  let ja;
  const ziel = attr => ({ target: { closest: sel => (sel === '.post-brief' ? { dataset: { brief: key } } : sel === attr ? { dataset: { briefWeg: key } } : null) } });
  s.briefKlick(ziel('[data-brief-senden]'), { wer: 'Person A', zeichne() {}, gesendet() {}, vorDemSenden: () => new Promise(r => { ja = r; }) });
  await ruhe();
  s.briefKlick(ziel('[data-brief-weg]'), { wer: 'Person A', zeichne() {} });
  assert.equal(s.briefFuer(key), null, 'verworfen');
  ja(true); await ruhe();
  assert.equal(s.u.gesendet.length, 0);
  assert.deepEqual(s.u.toasts, ['Nicht gesendet: Die Mail an kunde@example.com wurde inzwischen verworfen.']);
});

// ---------- Fehlerhinweise bleiben stehen (kern/helfer.mjs, tests/hinweis-bleibt.test.mjs) ----------
test('Hinweis bleibt: erst eine gelungene Aktion nimmt alte Fehlerhinweise weg, eine gescheiterte nicht', async () => {
  const a = ansicht();
  offenerKunde(a);
  a.post.arbeit = arbeit([]); a.u.antwort.vorgaenge = arbeit([]);
  a.u.wirf = Object.assign(new Error('Bestelldaten sind gerade nicht lesbar.'), { status: 503 });
  a.u.klick('data-post-korb', { postKorb: 'Papierkorb' }); await ruhe();
  assert.deepEqual(a.u.toasts.at(-1), ['Mail „Frage“: Bestelldaten sind gerade nicht lesbar.', 'err']);
  assert.equal(a.u.weg, undefined, 'gescheitert: nichts wegnehmen');
  a.u.wirf = null;
  a.u.antwort.schreiben = { nach: 'Archiv', art: 'ordner' };
  a.u.klick('data-post-korb', { postKorb: 'Archiv' }); await ruhe();
  assert.equal(a.u.toasts.length, 2);
  assert.deepEqual(a.u.weg, [[null, 1]], 'gelungen: einmal, vor der Erfolgsmeldung');
});

test('Hinweis bleibt: „Ich bin“ gewählt nimmt nur die Bitte darum weg', () => {
  const a = ansicht();
  a.postEingabe({ type: 'change', target: { id: 'postWer', value: 'Person A', matches: sel => sel === '[data-post-wer]', blur() {} } });
  assert.deepEqual(a.u.weg, [['Bitte oben auswählen, wer du bist.', 0]]);
});

test('Hinweis bleibt: Senden nimmt alte Fehlerhinweise erst weg, wenn die Mail raus ist', async () => {
  const s = schreibfenster();
  const key = s.briefBeginnen('antwort', MAIL);
  s.briefFuer(key).text = 'Ja, gern.';
  const senden = async () => { s.briefKlick({ target: { closest: sel => (sel === '.post-brief' ? { dataset: { brief: key } } : sel === '[data-brief-senden]' ? {} : null) } }, { wer: 'Person B', zeichne() {}, gesendet() {} }); await ruhe(); };
  s.u.antworten = [{ status: 503, message: 'Postfach nicht erreichbar.' }, { ok: true }];
  await senden();
  assert.equal(s.u.weg, undefined);
  await senden();
  assert.equal(s.u.weg, 1);
  assert.equal(s.u.toasts.at(-1), 'Mail gesendet');
});

test('Hinweis nennt die Mail des Klicks, auch wenn inzwischen eine andere offen ist; ohne Betreff den Kunden', async () => {
  const a = ansicht();
  offenerKunde(a);
  a.post.arbeit = arbeit([]); a.u.antwort.vorgaenge = arbeit([]);
  a.post.mail.betreff = 'Muster für das Wohnzimmer und noch eine lange Frage dazu';
  a.u.wirf = Object.assign(new Error('Die Mail ist noch nicht verschoben.'), { status: 503 });
  a.u.klick('data-post-korb', { postKorb: 'Papierkorb' });
  a.post.mail = { ...a.post.mail, betreff: 'Ganz andere Mail' };
  await ruhe();
  assert.equal(a.u.toasts.at(-1)[0], 'Mail „Muster für das Wohnzimmer und noch eine…“: Die Mail ist noch nicht verschoben.');
  a.post.mail.betreff = '';
  a.u.klick('data-post-korb', { postKorb: 'Papierkorb' }); await ruhe();
  assert.equal(a.u.toasts.at(-1)[0], `${a.post.kunde.name}: Die Mail ist noch nicht verschoben.`);
});

// ---------- Neun Korrekturen vom 25.12. (Inhaber): Punkte 2, 7, 8 und 9, Teil Ansicht ----------
test('Neun-8 Papierkorb: „Rückgängig“ schickt nur die Kennung des Servers zurück; ohne Kennung kein Knopf', async () => {
  const a = ansicht();
  offenerKunde(a);
  a.post.arbeit = arbeit([]); a.u.antwort.vorgaenge = arbeit([]);
  a.u.antwort.schreiben = { nach: 'Papierkorb', art: 'papierkorb', erledigt: true, rueck: 'kennung-1' };
  a.u.klick('data-post-korb', { postKorb: 'Papierkorb' }); await ruhe();
  assert.match(a.u.html, /In den Papierkorb gelegt: [^<]+ <button type="button" class="btn" data-post-rueck>Rückgängig<\/button>/);
  a.u.antwort.schreiben = { nach: 'Posteingang', art: 'eingang', zurueck: true, standBleibt: true };
  a.u.klick('data-post-rueck'); await ruhe();
  assert.deepEqual(a.u.gesendet.at(-1), { pfad: '/api/laden/post-verschieben', body: { aktion: 'rueckgaengig', korb: 'kennung-1', wer: 'Person B', platz: PLATZ } });
  assert.equal(a.u.toasts.at(-1)[0], 'Rückgängig gemacht: Die Mail liegt wieder in „Posteingang“. Beim Kunden wurde inzwischen etwas eingetragen, darum wurde sein Stand nicht zurückgesetzt. Bitte ansehen.');
  assert.doesNotMatch(a.u.html, /data-post-rueck>/);
  const o = ansicht();
  offenerKunde(o);
  o.u.antwort.schreiben = { nach: 'Papierkorb', art: 'papierkorb' };
  o.u.klick('data-post-korb', { postKorb: 'Papierkorb' }); await ruhe();
  assert.doesNotMatch(o.u.html, /data-post-rueck>/);
});

test('Neun-8 Störung beim „Rückgängig“: Knopf mit derselben Kennung steht wieder da und sagt, wo die Mail liegt; nach einer Ablehnung nicht', async () => {
  for (const [status, wieder] of [[503, true], [undefined, true], [400, false], [404, false]]) {
    const a = ansicht();
    offenerKunde(a);
    a.post.arbeit = arbeit([]); a.u.antwort.vorgaenge = arbeit([]);
    a.u.antwort.schreiben = { nach: 'Papierkorb', art: 'papierkorb', rueck: 'kennung-1' };
    a.u.klick('data-post-korb', { postKorb: 'Papierkorb' }); await ruhe();
    a.u.wirf = Object.assign(new Error('Das Postfach antwortet gerade nicht.'), { status });
    a.u.klick('data-post-rueck'); await ruhe();
    assert.equal(a.u.toasts.at(-1)[1], 'err');
    assert.equal(/Noch nicht rückgängig gemacht\. Die Mail liegt vermutlich noch im Papierkorb\. <button type="button" class="btn" data-post-rueck>/.test(a.u.html), wieder, String(status));
    if (!wieder) continue;
    a.u.wirf = null; a.u.antwort.schreiben = { nach: null, art: null, zurueck: true };
    a.u.klick('data-post-rueck'); await ruhe();
    assert.equal(a.u.gesendet.at(-1).body.korb, 'kennung-1');
    assert.match(a.u.toasts.at(-1)[0], /^Die Mail liegt nicht mehr im Papierkorb, vermutlich hat schon der erste Versuch geklappt\. Bitte im alten Ordner nachsehen\.$/);
    assert.doesNotMatch(a.u.html, /data-post-rueck>/);
  }
});

test('Neun-8 Ohne „Ich bin“ weggeworfen (Werbung): „Rückgängig“ geht ebenfalls ohne Namen', async () => {
  const a = ansicht({ speicher: new Map([['tp-post-platz', PLATZ]]) });
  offenerKunde(a);
  a.u.antwort.schreiben = { nach: 'Papierkorb', art: 'papierkorb', rueck: 'kennung-2' };
  a.u.klick('data-post-korb', { postKorb: 'Papierkorb' }); await ruhe();
  a.u.klick('data-post-rueck'); await ruhe();
  assert.deepEqual([a.u.gesendet.at(-1).body.aktion, a.u.gesendet.at(-1).body.wer], ['rueckgaengig', null]);
});

test('Neun-9 „Ist angekommen“ bei fremdem Rückruf: Frage mit dem Text des Servers; „Abbrechen“ schickt nichts weiter, „Trotzdem eintragen“ bestätigt genau diesen Rückruf', async () => {
  for (const ja of [false, true]) {
    const a = ansicht();
    offenerKunde(a);
    a.u.antwort.vorgaenge = arbeit([]); a.u.antwort.kunde = structuredClone(a.post.kunde);
    a.u.confirmJa = ja;
    a.u.wirf = Object.assign(new Error('Für den 28.12. ist ein Rückruf vorgemerkt (Person A).'), { status: 409, daten: { rueckruf: 'e1|2026-12-28|Person A' } });
    // Nur der erste Versuch wird abgelehnt.
    const push = a.u.gesendet.push.bind(a.u.gesendet);
    a.u.gesendet.push = x => { if (x.body.bestaetigt) a.u.wirf = null; return push(x); };
    a.u.antwort.schreiben = { ...a.post.kunde.vorgang };
    a.u.klick('data-post-aktion', { postAktion: 'versand-angekommen' }); await ruhe();
    assert.deepEqual([a.u.fragen, a.u.knoepfe], [['Für den 28.12. ist ein Rückruf vorgemerkt (Person A).'], ['Trotzdem eintragen']]);
    assert.deepEqual(a.u.gesendet.map(x => x.body.bestaetigt), ja ? [undefined, 'e1|2026-12-28|Person A'] : [undefined]);
    assert.equal(a.u.toasts.filter(t => t[1] === 'err').length, 0, 'eine Frage ist keine Fehlermeldung');
    assert.equal(a.u.toasts.length, ja ? 1 : 0);
  }
});

test('Neun-7 Linke Spalte am Handy: zugeklappt mit Namen der offenen Liste, Auswahl klappt wieder zu', async () => {
  const a = ansicht();
  a.post.arbeit = arbeit([]); a.post.ordner = { ordner: [{ schluessel: 'x1', name: 'Aufträge', art: 'ordner', mails: 2, ungelesen: 0 }] };
  a.u.zeige();
  assert.match(a.u.html, /data-post-klappe aria-expanded="false"><span><strong>Übersicht<\/strong> <span class="small muted">Aufgaben, Ordner, Nicht im Laden</);
  assert.match(a.u.html, /class="post-ordner-inhalt post-zu"/);
  a.u.klick('data-post-klappe');
  assert.match(a.u.html, /data-post-klappe aria-expanded="true"/);
  assert.match(a.u.html, /class="post-ordner-inhalt"/);
  a.u.klick('data-post-ordner', { postOrdner: 'x1' }); await ruhe();
  assert.match(a.u.html, /aria-expanded="false"><span><strong>Aufträge<\/strong>/);
  // Eine Warnung steht ueber allen Spalten, nicht in der zugeklappten Liste (Pruefung PR 3648, P3-2): auch bei offener Mail sichtbar.
  a.post.arbeit = { ...arbeit([]), hinweise: ['Testwarnung: ob sie rausging, ist unklar.'] };
  a.u.zeige();
  assert.match(a.u.html, /<p class="notice warn small post-warnung" role="status">Testwarnung[^<]*<\/p>\s*<div class="post-raster/);
  assert.equal(a.u.html.split('Testwarnung').length, 2, 'nur einmal');
  a.post.ordner = { fehler: true, hinweis: 'Postfach nicht erreichbar.' };
  a.u.zeige();
  assert.match(a.u.html, /class="post-ordner-inhalt"/, 'eine Störung bleibt sichtbar');
  const css = fs.readFileSync(new URL('../stile/post.css', import.meta.url), 'utf8');
  const handy = mediaBloecke(css).filter(([b]) => /^\(max-width:\s*860px\)$/.test(b)).map(([, x]) => x).join('');
  assert.match(handy, /\.post-ordner-inhalt\.post-zu \{ display: none; \}/);
  assert.doesNotMatch(css, /max-height: 220px/, 'kein Kasten zum Rollen mehr');
  assert.equal((css.match(/\.post-zu(?![a-z])/g) || []).length, 1, 'breit steht immer alles da');
  // Der breit unsichtbare Klappknopf ist nie der Rueckfall fuer den Fokus (Pruefung PR 3648, P3-6).
  assert.match(fs.readFileSync(new URL('../ansichten/post.mjs', import.meta.url), 'utf8'), /\[data-post-rolle="\$\{spalte\}"\] button:not\(\.post-klappknopf\)/);
});

test('Neun-2 Suche von „Angebote nachfassen“ aus: Suchbegriff gesetzt, Ansicht offen, nichts davon in der Adresse', async () => {
  const a = ansicht();
  a.post.ordner = { ordner: [] };
  a.u.antwort.liste = { mails: [], gesamt: 0, weiter: null };
  a.postSuchen(' kunde@example.com '); await ruhe();
  assert.equal(a.post.q, 'kunde@example.com');
  assert.match(a.u.geholt.at(-1), /post-liste\?.*q=kunde%40example\.com/);
  assert.match(a.u.html, /Keine Mail gefunden\. Gesucht wird nur im Laden-Postfach\. Vielleicht wurde mit einer anderen Adresse geschrieben/);
  assert.equal(a.u.location.hash, '#/post');
});

// ---------- LP-OPTIK (29.12.2026): klare Spalten, Kopfzeilen, Pfeiltasten ----------
test('LP-OPTIK initialen und tagGruppe', () => {
  assert.deepEqual(['Karl Kettelkante', 'info@example.com', 'Öztürk', '', 'A. van der Berg'].map(lp.initialen), ['KK', 'I', 'Ö', '?', 'AB']);
  const jetzt = new Date('2026-12-29T12:00:00.000Z');
  assert.deepEqual(['2026-12-29T07:00:00Z', '2026-12-28T07:00:00Z', '2026-12-24T07:00:00Z', '2026-12-22T07:00:00Z', ''].map(x => lp.tagGruppe(x, jetzt)), ['Heute', 'Gestern', 'Letzte 7 Tage', 'Älter', '']);
});
test('LP-OPTIK Pfeiltaste oeffnet die naechste Mail nur aus der Liste heraus, gehalten nur einmal', async () => {
  const a = ansicht();
  a.post.arbeit = arbeit([]);
  const z = ['m1', 'm2'].map(id => ({ dataset: { postMail: id }, offsetParent: {}, focus() {}, closest: sel => (sel.startsWith('.post-mails') ? z.find(x => x.dataset.postMail === id) : null) }));
  a.u.zeilen = z; a.u.antwort.mail = { fehler: true };
  const taste = (key, mehr = {}) => { let halt = 0; const da = a.postTaste({ key, preventDefault: () => { halt += 1; }, ...mehr }); return [da, halt]; };
  assert.deepEqual(taste('ArrowDown'), [false, 0], 'ohne Fokus in der Liste rollt die Seite');
  a.u.aktiv = z[0];
  assert.deepEqual(taste('ArrowDown', { repeat: true }), [true, 1]);
  assert.equal(a.post.wahl, null, 'gehaltene Taste laedt nichts');
  assert.deepEqual(taste('ArrowDown'), [true, 1]); await ruhe();
  assert.equal(a.post.wahl, 'm2');
  a.u.aktiv = z[1];
  taste('ArrowDown'); assert.equal(a.post.wahl, 'm2', 'am Ende bleibt es stehen');
});
