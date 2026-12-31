// Vom Eingang einer Anfrage bis zur Angebotsuebergabe: wo geht ein Kunde verloren?
// Befunde und Loesungsvorschlaege: docs/analyse/anfrage-bis-angebotsuebergabe-2026-12-31.md (gleiche Nummern).
//
// Nur erfundene Daten in Wegwerfordnern: kein Netz, keine Mails, kein Privatordner. Befunde 1 bis 3 sind behoben.
// Jeder Test mit `todo` beschreibt das SOLL und schlaegt heute fehl (der Lauf bleibt trotzdem gruen). Wer einen Befund
// behebt, streicht dort das `todo` - dann schuetzt der Test die Loesung. Tests ohne `todo` halten fest, was schon traegt.
import { PRIVAT_DIR } from '../../docs/ai-dashboard/tests/_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { wegwerfOrdner } from '../../scripts/test-temp.mjs';
import { createApi } from '../../scripts/dashboard-api.mjs';
import { uebernehmen } from '../scripts/serviceanfragen.mjs';
import { anlegen, aendern, leseAlle, serviceanfragenPfad } from '../lib/serviceanfragen.mjs';
import { leseAlle as leseRueckrufe, setzeStatus as setzeRueckruf, rueckrufePfad } from '../lib/rueckrufe.mjs';
import { serviceKontaktiertAbgleichen } from '../lib/service-kontaktiert.mjs';
import { serviceLexwareAbgleichen } from '../lib/service-lexware.mjs';
import { angeboteAusLexware, lexwareAngebotePfad, lexwareKontaktePfad } from '../lib/lexware-angebote.mjs';
import { serviceOffen } from '../../docs/ai-dashboard/lib/serviceanfragen.mjs';

const JETZT = new Date('2026-12-22T09:00:00Z');
const INHABER = { name: 'Chef', rolle: 'inhaber' };
const ordner = () => wegwerfOrdner('tp-anfrageweg-');
const skript = name => fileURLToPath(new URL(`../scripts/${name}`, import.meta.url));

/** Formular-Mail, wie der Postfach-Lauf sie uebergibt. */
const mail = (id, betreff, { name = 'Testkunde Eins', email = 'eins@example.com', text = 'Bitte melden.', datum = '2026-12-14T09:00:00Z' } = {}) => ({
  id, von: 'mailer@shopify.com', datum, betreff: 'Neue Kundennachricht',
  text: `Betreff:\n${betreff}\n\nName:\n${name}\n\nE-Mail:\n${email}\n\nText:\n${text}`,
});
const anfrage = (dir, felder, jetzt = JETZT) => anlegen(serviceanfragenPfad(dir),
  { leistung: 'verlegeservice', quelle: 'formular', datum: '2026-12-14', name: 'Testkunde Eins', email: 'eins@example.com', ...felder }, { actor: 'test', jetzt }).eintrag;
const lies = (dir, id) => leseAlle(serviceanfragenPfad(dir)).find(e => e.id === id);
const schreibe = (datei, daten) => { fs.mkdirSync(path.dirname(datei), { recursive: true }); fs.writeFileSync(datei, JSON.stringify(daten)); };

/** Lexware-Ablage: offene und angenommene Angebote, ein Kontakt k-1 = eins@example.com. */
function lexware(dir, { angebote = [], angenommen = [] }) {
  const voll = a => ({ kunde: 'Testkunde Eins', kontaktId: 'k-1', betrag: 1000, waehrung: 'EUR', ...a });
  schreibe(lexwareAngebotePfad(dir), { version: 1, stand: JETZT.toISOString(), angebote: angebote.map(voll), angenommen: angenommen.map(a => ({ kontaktId: 'k-1', ...a })) });
  schreibe(lexwareKontaktePfad(dir), { kontakte: { 'k-1': { emails: ['eins@example.com'], telefone: [], geholtAm: JETZT.toISOString() } } });
}

// --- 1 Eingang ---------------------------------------------------------------------------

test('Befund 1: eine zweite, andere Anfrage desselben Kunden innerhalb von 7 Tagen bleibt sichtbar', () => {
  const dir = ordner();
  uebernehmen([mail('m1', 'Anfrage Malerarbeiten')], { privatDir: dir, jetzt: JETZT });
  aendern(serviceanfragenPfad(dir), 'S-001', { status: 'verloren' }, { actor: 'Ina', jetzt: JETZT });
  uebernehmen([mail('m2', 'Anfrage Treppenverlegung', { text: 'Jetzt geht es um 14 Stufen.', datum: '2026-12-17T09:00:00Z' })], { privatDir: dir, jetzt: JETZT });
  // Eigener Eintrag oder Ergaenzung mit Wiedereroeffnung: beides ist recht, nur nicht "nirgends".
  const offen = leseAlle(serviceanfragenPfad(dir)).filter(serviceOffen);
  assert.match(JSON.stringify(offen), /14 Stufen/, 'die Treppenanfrage steht in keiner offenen Anfrage');
});

const wege = (dir, mails) => uebernehmen(mails, { privatDir: dir, jetzt: JETZT });
const anfragen = dir => leseAlle(serviceanfragenPfad(dir));

test('Befund 1: dieselbe Nachricht, zweimal zugestellt, erscheint nur einmal - auch wenn die Notiz schon bearbeitet ist', () => {
  const dir = ordner();
  wege(dir, [mail('d1', 'Anfrage Treppenverlegung'), mail('d2', 'Anfrage Treppenverlegung')]);
  assert.equal(anfragen(dir).length, 1);
  assert.equal(anfragen(dir)[0].notiz, 'Bitte melden.');
  aendern(serviceanfragenPfad(dir), 'S-001', { status: 'kontaktiert', notiz: 'Angerufen, 14 Stufen' }, { actor: 'Ina', jetzt: JETZT });
  const r = wege(dir, [mail('d3', 'Anfrage Treppenverlegung')]);
  assert.deepEqual(r.uebersprungen, [{ mailId: 'd3', grund: 'schon erfasst als S-001' }]);
  assert.deepEqual(anfragen(dir).map(e => e.notiz), ['Angerufen, 14 Stufen']);
});

test('Befund 1: ein Eintrag von vor der Umstellung (ohne Fingerabdruck) wird lesbar weitergefuehrt', () => {
  const dir = ordner();
  const alt = { id: 'S-007', datum: '2026-12-14', leistung: 'treppe', quelle: 'formular', status: 'neu', name: 'Testkunde Eins', email: 'eins@example.com', telefon: '', plz: '', herkunft: 'Anfrage Treppenverlegung', notiz: 'Bitte melden.', mailId: 'alt1' };
  schreibe(serviceanfragenPfad(dir), { version: 1, eintraege: [alt] });
  schreibe(path.join(dir, 'serviceanfragen-postfach.json'), { version: 1, geprueft: { alt1: { am: '2026-12-14T10:00:00.000Z', ergebnis: 'angelegt S-007' } } });
  wege(dir, [mail('alt1', 'Anfrage Treppenverlegung'), mail('alt2', 'Anfrage Treppenverlegung')]);
  assert.deepEqual(anfragen(dir), [alt]);
});

test('Befund 1: neue Nachricht zur selben unbearbeiteten Anfrage wird ergaenzt, mit allen Angaben', () => {
  const dir = ordner();
  const zweite = mail('e2', 'Anfrage Treppenverlegung', { text: 'Nachtrag: 14 Stufen.' });
  zweite.text = zweite.text.replace('\n\nText:', '\n\nTelefon:\n03301 000000\n\nText:').replace('Testkunde Eins', 'Testkunde Eins GmbH');
  wege(dir, [mail('e1', 'Anfrage Treppenverlegung'), zweite]);
  const [e, ...rest] = anfragen(dir);
  assert.deepEqual([rest.length, e.status, e.telefon, e.weitereMailIds], [0, 'neu', '03301 000000', ['e2']]);
  assert.equal(e.notiz, 'Bitte melden.\nWeitere Nachricht vom 2026-12-14 (Anfrage Treppenverlegung):\nName: Testkunde Eins GmbH\nNachtrag: 14 Stufen.');
  fs.rmSync(path.join(dir, 'serviceanfragen-postfach.json')); // Abbruch vor dem Merken: trotzdem nicht noch einmal
  wege(dir, [zweite]);
  assert.deepEqual(anfragen(dir), [e]);
});

test('Befund 1: ist die erste Anfrage schon in Arbeit oder ihre Notiz voll, entsteht eine eigene', () => {
  for (const vorher of [{ status: 'kontaktiert' }, { notiz: 'x'.repeat(1990) }]) {
    const dir = ordner();
    wege(dir, [mail('v1', 'Anfrage Treppenverlegung')]);
    aendern(serviceanfragenPfad(dir), 'S-001', vorher, { actor: 'Ina', jetzt: JETZT });
    wege(dir, [mail('v2', 'Anfrage Treppenverlegung', { text: 'Wann kommen Sie?', datum: '2026-12-17T09:00:00Z' })]);
    assert.deepEqual(anfragen(dir).map(e => [e.id, e.notiz.includes('Wann kommen Sie?')]), [['S-001', false], ['S-002', true]]);
  }
});

test('Befund 2: ein Rueckrufwunsch, der waehrend eines Klicks im Control Center eintrifft, bleibt erhalten', () => {
  const dir = ordner();
  const datei = rueckrufePfad(dir);
  setzeRueckruf(datei, { orderId: 'bestellung-1', status: 'offen', actor: 'Ina', jetzt: JETZT });
  const mails = [mail('r1', 'RÜCKRUF – Musterberatung', { name: 'Testkunde Zwei', email: 'zwei@example.com' })];
  schreibe(path.join(dir, 'mails.json'), mails);
  // Der Postfach-Lauf ist ein eigener Prozess. Er laeuft hier genau zwischen Lesen und Schreiben des Klicks.
  const echt = fs.writeFileSync;
  let lauf = null;
  fs.writeFileSync = (ziel, ...rest) => {
    if (!lauf && String(ziel).startsWith(`${datei}.`) && String(ziel).endsWith('.tmp')) {
      lauf = spawnSync(process.execPath, [skript('serviceanfragen.mjs'), 'uebernehmen', '--datei', path.join(dir, 'mails.json')], { env: { ...process.env, TP_PRIVAT_DIR: dir }, encoding: 'utf8' });
    }
    return echt(ziel, ...rest);
  };
  try { setzeRueckruf(datei, { orderId: 'bestellung-1', status: 'angerufen', actor: 'Ina', jetzt: JETZT }); } finally { fs.writeFileSync = echt; }
  assert.ok(lauf, 'Probe: der Postfach-Lauf kam dazwischen');
  // Der naechste stuendliche Lauf darf es nachholen, falls der erste wegen einer Sperre aussetzen musste.
  uebernehmen(mails, { privatDir: dir, jetzt: JETZT });
  const alle = leseRueckrufe(datei);
  assert.equal(alle['bestellung-1'].status, 'angerufen', 'der Klick bleibt');
  assert.ok(alle['mail-r1'], 'der Rueckrufwunsch fehlt, und die Mail gilt als geprueft');
});

test('Traegt: Abbruch mitten im Stapel - nach der Reparatur kommt jede Anfrage an, keine doppelt', () => {
  const dir = ordner();
  const mails = [mail('a1', 'Anfrage Treppenverlegung'), mail('a2', 'RÜCKRUF – Musterberatung', { email: 'zwei@example.com' }), mail('a3', 'Anfrage Malerarbeiten', { email: 'drei@example.com' })];
  fs.writeFileSync(rueckrufePfad(dir), '{kaputt');
  assert.throws(() => uebernehmen(mails, { privatDir: dir, jetzt: JETZT }), /beschädigt/);
  assert.deepEqual(leseAlle(serviceanfragenPfad(dir)).map(e => e.mailId), ['a1'], 'a3 wartet, solange rueckrufe.json kaputt ist');
  fs.rmSync(rueckrufePfad(dir));
  uebernehmen(mails, { privatDir: dir, jetzt: JETZT });
  assert.deepEqual(leseAlle(serviceanfragenPfad(dir)).map(e => e.mailId), ['a1', 'a3']);
  assert.deepEqual(Object.keys(leseRueckrufe(rueckrufePfad(dir))), ['mail-a2']);
});

// --- 2 Bearbeitung -----------------------------------------------------------------------

/** Kleinste Seite fuer den echten Dialog: liest die Startwerte aus seinem HTML und faengt das Absenden ab. */
function dialogSeite() {
  const klar = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const ding = () => ({ innerHTML: '', dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, focus() {}, append() {}, remove() {}, setAttribute() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], contains: () => false });
  const wurzel = ding();
  let form = null;
  const baue = () => {
    const html = wurzel.innerHTML;
    const elements = {};
    for (const m of html.matchAll(/<input\b[^>]*\bname="(\w+)" value="([^"]*)"/g)) elements[m[1]] = { value: klar(m[2]) };
    for (const m of html.matchAll(/<select\b[^>]*\bname="(\w+)"[^>]*>(.*?)<\/select>/gs)) elements[m[1]] = { value: /value="([^"]*)" selected/.exec(m[2])?.[1] ?? '' };
    for (const m of html.matchAll(/<textarea\b[^>]*\bname="(\w+)"[^>]*>(.*?)<\/textarea>/gs)) elements[m[1]] = { value: klar(m[2]) };
    const hoerer = {};
    return { ...ding(), elements, querySelector: s => (s === '[type=submit]' ? { disabled: false } : null), addEventListener: (art, fn) => { hoerer[art] = fn; }, absenden: () => hoerer.submit({ preventDefault() {} }) };
  };
  const document = { ...ding(), activeElement: null, body: ding(), documentElement: ding(), createElement: ding,
    querySelector: s => (s === '#dialogRoot' ? wurzel : s === '#dialogRoot form' ? (form ||= baue()) : ding()) };
  return { document, form: () => form };
}

test('Befund 3: ein aelterer Bearbeiten-Dialog setzt Stand und Notiz des Kollegen nicht zurueck', async () => {
  const dir = ordner();
  const a = anfrage(dir, {});
  const api = createApi({ root: dir, privatDirPath: dir, env: {}, gh: async () => '', now: () => JETZT });
  const seite = dialogSeite();
  const vorher = { document: globalThis.document, fetch: globalThis.fetch };
  let gesendet = 0;
  globalThis.document = seite.document;
  globalThis.fetch = async (_pfad, o) => {
    gesendet += 1;
    try { return Response.json(api.kundenServiceanfrageSetzen(JSON.parse(o.body), { name: 'Lea', rolle: 'mitarbeiter' })); } catch (e) { return Response.json({ error: e.message }, { status: e.status || 500 }); }
  };
  try {
    const { openServiceDialog } = await import('../../docs/ai-dashboard/ansichten/kunden/serviceanfragen.mjs');
    const { kunden } = await import('../../docs/ai-dashboard/ansichten/kunden/gemeinsam.mjs');
    kunden.serviceanfragen = { verfuegbar: true, eintraege: [structuredClone(a)] };
    openServiceDialog(a.id); // Lea oeffnet den Dialog (Stand "Neu", Notiz leer) ...
    aendern(serviceanfragenPfad(dir), a.id, { status: 'termin', notiz: 'Aufmaß am 05.01. um 10 Uhr' }, { actor: 'Ben', jetzt: JETZT }); // ... Ben arbeitet weiter ...
    seite.form().elements.plz.value = '16515'; // ... und Lea traegt nur die PLZ nach.
    await Promise.resolve(seite.form().absenden()).catch(() => {}); // das Neuzeichnen danach braucht eine ganze Seite
  } finally { Object.assign(globalThis, vorher); }
  assert.equal(gesendet, 1, 'Probe: der Dialog hat gespeichert');
  const e = lies(dir, a.id);
  assert.deepEqual({ status: e.status, notiz: e.notiz }, { status: 'termin', notiz: 'Aufmaß am 05.01. um 10 Uhr' });
});

test('Befund 3: haben beide dasselbe Feld geaendert, wird nichts ueberschrieben, sondern gemeldet', () => {
  const dir = ordner();
  const a = anfrage(dir, {});
  const api = createApi({ root: dir, privatDirPath: dir, env: {}, gh: async () => '', now: () => JETZT });
  aendern(serviceanfragenPfad(dir), a.id, { notiz: 'Aufmaß am 05.01.' }, { actor: 'Ben', jetzt: JETZT });
  const lea = felder => api.kundenServiceanfrageSetzen({ id: a.id, ...felder }, { name: 'Lea', rolle: 'mitarbeiter' });
  assert.throws(() => lea({ notiz: 'Ruft zurück', plz: '16515', vorher: { notiz: '', plz: '' } }), e => e.status === 409 && /^Notiz inzwischen geändert \(zuletzt Ben\)/.test(e.message));
  assert.deepEqual([lies(dir, a.id).notiz, lies(dir, a.id).plz || ''], ['Aufmaß am 05.01.', '']);
  assert.equal(lea({ notiz: 'Aufmaß am 05.01., Hund im Haus', vorher: { notiz: 'Aufmaß am 05.01.' } }).eintrag.notiz, 'Aufmaß am 05.01., Hund im Haus');
  assert.equal('vorher' in lies(dir, a.id), false, 'der Vergleichsstand wird nicht gespeichert');
});

test('Befund 2: ist rueckrufe.json gerade gesperrt, meldet der Klick 409 statt eines Serverfehlers', async () => {
  const dir = ordner();
  const api = createApi({ root: dir, privatDirPath: dir, env: {}, gh: async () => '', now: () => JETZT });
  schreibe(`${rueckrufePfad(dir)}.lock`, { pid: process.pid, kennung: 'fremd' });
  await assert.rejects(api.kundenRueckrufSetzen({ orderId: 'bestellung-1', status: 'offen' }, { name: 'Ina' }), e => e.status === 409 && /gleich noch einmal/.test(e.message));
  assert.equal(fs.existsSync(rueckrufePfad(dir)), false);
});

test('Befund 4: eine Rechnung an den Kunden ist keine Antwort auf seine neue Anfrage', { todo: 'service-kontaktiert.mjs zaehlt jede Mail, der Angebots-Abgleich nicht' }, async () => {
  const dir = ordner();
  const a = anfrage(dir, {});
  const gesendetLadenFn = async () => [{ an: ['eins@example.com'], am: Date.parse('2026-12-15T10:00:00Z'), betreff: 'Ihre Rechnung RE9001', bezug: [], automatisch: false }];
  await serviceKontaktiertAbgleichen(serviceanfragenPfad(dir), { ladenZugang: { host: 'imap.example.com' }, gesendetLadenFn, jetzt: JETZT });
  assert.equal(lies(dir, a.id).status, 'neu', 'die Anfrage verliert ihre Frist, obwohl niemand geantwortet hat');
});

// --- 3 Zuordnung zum Angebot -------------------------------------------------------------

test('Befund 5: das angenommene Angebot des vorigen Auftrags schliesst eine neue Anfrage nicht', { todo: 'serviceStandAusLexware() sieht die schon gewonnene Anfrage nicht' }, () => {
  const dir = ordner();
  const alt = anfrage(dir, { datum: '2026-12-01', leistung: 'treppe' });
  lexware(dir, { angenommen: [{ id: 'g1', nummer: 'AG901', datum: '2026-12-12', angenommenAm: '2026-12-13' }] });
  serviceLexwareAbgleichen(dir, { jetzt: JETZT });
  assert.equal(lies(dir, alt.id).status, 'gewonnen', 'Probe: AG901 gehoert zur ersten Anfrage');
  const neu = anfrage(dir, { datum: '2026-12-14', leistung: 'maler' });
  serviceLexwareAbgleichen(dir, { jetzt: JETZT });
  assert.equal(serviceOffen(lies(dir, neu.id)), true, 'die neue Anfrage gilt als gewonnen und verschwindet, ohne dass jemand geantwortet hat');
});

test('Befund 6: ein Angebot, das erst nach der Annahme des vorigen entstand, ist keine Variante davon', { todo: 'erledigtGrund() prueft nur den Abstand von 31 Tagen, nicht angenommenAm' }, () => {
  const dir = ordner();
  lexware(dir, { angebote: [{ id: 'n1', nummer: 'AG905', datum: '2026-12-12' }], angenommen: [{ id: 'g1', nummer: 'AG901', datum: '2026-12-01', angenommenAm: '2026-12-04' }] });
  const d = createApi({ root: dir, privatDirPath: dir, env: {}, gh: async () => '', now: () => JETZT }).lexwareAngebote(INHABER);
  assert.deepEqual(d.vorgaenge.map(v => v.nummer), ['AG905'], `ausgeblendet als „${d.ausgeblendet[0]?.grund}“`);
});

test('Traegt: Variante aus derselben Zeit bleibt nach der Annahme ausgeblendet', () => {
  const dir = ordner();
  lexware(dir, { angebote: [{ id: 'n1', nummer: 'AG902', datum: '2026-12-01' }], angenommen: [{ id: 'g1', nummer: 'AG901', datum: '2026-12-01', angenommenAm: '2026-12-04' }] });
  const d = createApi({ root: dir, privatDirPath: dir, env: {}, gh: async () => '', now: () => JETZT }).lexwareAngebote(INHABER);
  assert.deepEqual([d.vorgaenge.length, d.ausgeblendet.map(x => x.nummer)], [0, ['AG902']]);
});

test('Befund 7: ersetzt ein neues Angebot das alte, bleiben Wiedervorlage und Zustaendigkeit des Kunden stehen', { todo: 'nachfass.json haengt an der Angebots-ID; ohne das alte Angebot liest den Vermerk niemand mehr' }, async () => {
  const dir = ordner();
  const api = createApi({ root: dir, privatDirPath: dir, env: {}, gh: async () => '', now: () => JETZT });
  lexware(dir, { angebote: [{ id: 'alt', nummer: 'AG903', datum: '2026-12-10' }] });
  await api.lexwareAngebotSetzen({ id: 'alt', wiedervorlage: '2026-12-22', zustaendig: 'Ben', notiz: 'Will Muster in Grau' }, { name: 'Ben', rolle: 'mitarbeiter' });
  assert.equal(api.lexwareAngebote(INHABER).vorgaenge[0].stufe, 'faellig', 'Probe: heute ist Wiedervorlage');
  lexware(dir, { angebote: [{ id: 'neu', nummer: 'AG904', datum: '2026-12-21' }] }); // AG903 in Lexware abgelehnt, AG904 ersetzt es
  const [v] = api.lexwareAngebote(INHABER).vorgaenge;
  assert.deepEqual({ stufe: v.stufe, wiedervorlage: v.wiedervorlage, zustaendig: v.zustaendig }, { stufe: 'faellig', wiedervorlage: '2026-12-22', zustaendig: 'Ben' });
});

// --- 4 Uebergabe aus Lexware -------------------------------------------------------------

const lexAngebot = (id, o = {}) => ({ id, voucherType: 'quotation', voucherStatus: 'open', voucherNumber: `AG90${id}`, voucherDate: '2026-12-10T00:00:00.000+01:00', contactId: `k-${id}`, contactName: `Testkunde ${id}`, totalAmount: 900, archived: false, ...o });
const ablegen = (dir, eingabe) => spawnSync(process.execPath, [skript('lexware-angebote-ablegen.mjs')], { input: JSON.stringify(eingabe), env: { ...process.env, TP_PRIVAT_DIR: dir }, encoding: 'utf8' });

test('Befund 8: bricht der Lexware-Abruf nach der ersten Seite ab, verschwinden keine offenen Angebote', { todo: 'angeboteAusLexware() ueberspringt eine Fehlerseite still' }, () => {
  const dir = ordner();
  assert.equal(ablegen(dir, [{ quotations: [lexAngebot('1')] }, { quotations: [lexAngebot('2')] }]).status, 0);
  const r = ablegen(dir, [{ quotations: [lexAngebot('1')] }, { error: 'HTTP 500' }]);
  const ids = JSON.parse(fs.readFileSync(lexwareAngebotePfad(dir), 'utf8')).angebote.map(a => a.id);
  assert.deepEqual(ids, ['1', '2'], `Exit ${r.status}: „${r.stdout.trim()}“`);
});

test('Befund 9: ein nie abgeschickter Angebotsentwurf hinterlaesst eine Spur', { todo: 'Status draft faellt beim Ablegen weg, niemand sieht den Entwurf' }, () => {
  const d = angeboteAusLexware([{ quotations: [lexAngebot('1'), lexAngebot('2', { voucherStatus: 'draft', voucherNumber: '' })] }], JETZT);
  assert.deepEqual(d.angebote.map(a => a.id), ['1'], 'Probe: ein Entwurf ist kein offenes Angebot');
  const { angebote, ...rest } = d;
  assert.match(JSON.stringify(rest), /"id":"2"/, 'der Entwurf kommt in der Ablage nicht vor');
});

test('Probe: die Testdaten liegen nur in Wegwerfordnern', () => {
  assert.equal(process.env.TP_PRIVAT_DIR, PRIVAT_DIR);
  assert.equal(fs.existsSync(serviceanfragenPfad(PRIVAT_DIR)), false);
});
