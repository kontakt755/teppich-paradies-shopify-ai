// "Seit gestern" und Feierabend-Uebergabe (23.12.2026): Ablage, Regeln, API, zwei Plaetze, Rollen.
// Nur erfundene Daten (Person A/B, Testkunde); Namen aus einer Wegwerf-Datei, nie aus dem Repository.
import './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { rueckrufePfad, rueckrufAusMailAnlegen } from '../../../operations/lib/rueckrufe.mjs';
import { ladenPersonenPfad, ladenAufgabenPfad, ladenZustaendigPfad, uebergebe, uebergaben, leseAufgaben, erledigeAufgabe } from '../../../operations/lib/laden.mjs';
import { seitWann, seitGestern, uebergabeStand, erledigtHeute, SEIT_GESTERN_MAX } from '../lib/uebergabe.mjs';
import { ladenTodos } from '../lib/laden.mjs';

const JETZT = new Date('2026-12-23T16:30:00Z'); // Mittwoch, 17:30 in Berlin
const vorStunden = h => new Date(JETZT.getTime() - h * 3600000).toISOString();
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cc-uebergabe-'));

// --- Ablage ---------------------------------------------------------------------------------------------

test('Ablage: erste Uebergabe des Tages legt genau einen Eintrag der Art "Übergabe" an, mit wer und wann', () => {
  const file = path.join(tmp(), 'laden-aufgaben.json');
  const e = uebergebe(file, { wer: 'Person A', text: 'Kunde ruft wegen Liefertermin an', stand: { erledigt: ['x'], offen: [], rot: [] }, personen: ['Person A'], jetzt: JETZT });
  assert.equal(e.art, 'Übergabe');
  assert.equal(e.tag, '2026-12-23');
  assert.deepEqual(e.teile.map(t => [t.wer, t.am, t.text]), [['Person A', JETZT.toISOString(), 'Kunde ruft wegen Liefertermin an']]);
  assert.equal(leseAufgaben(file).length, 1);
});

test('Ablage: dieselbe Person uebergibt erneut auf ihrem Stand -> ersetzt, kein zweiter Eintrag', () => {
  const file = path.join(tmp(), 'laden-aufgaben.json');
  const a = uebergebe(file, { wer: 'Person A', text: 'alt', jetzt: JETZT });
  const spaeter = new Date(JETZT.getTime() + 60000);
  uebergebe(file, { wer: 'Person A', text: 'neu', basis: a.teile[0].am, jetzt: spaeter });
  const alle = leseAufgaben(file);
  assert.equal(alle.length, 1);
  assert.deepEqual(alle[0].teile.map(t => t.text), ['neu']);
});

test('Ablage: zwei Plaetze gleichzeitig - verschiedene Personen und veralteter Stand gehen nicht verloren', () => {
  const file = path.join(tmp(), 'laden-aufgaben.json');
  const a = uebergebe(file, { wer: 'Person A', text: 'Platz 1', jetzt: JETZT });
  uebergebe(file, { wer: 'Person B', text: 'Platz 2', jetzt: JETZT });
  // Person A an einem zweiten Rechner, ohne den ersten Teil gesehen zu haben (basis fehlt): ergaenzt.
  uebergebe(file, { wer: 'Person A', text: 'Platz 3 ohne Stand', jetzt: JETZT });
  // Veralteter Stand (basis passt nicht mehr): ergaenzt ebenfalls.
  uebergebe(file, { wer: 'Person A', text: 'Platz 1 mit altem Stand', basis: 'alt', jetzt: JETZT });
  const [e] = leseAufgaben(file);
  assert.deepEqual(e.teile.map(t => `${t.wer}: ${t.text}`), ['Person A: Platz 1', 'Person B: Platz 2', 'Person A: Platz 3 ohne Stand', 'Person A: Platz 1 mit altem Stand']);
  assert.ok(a.id === e.id);
});

test('Ablage: gelesen, danach kommt am selben Tag noch etwas dazu -> wieder offen; naechster Tag = neuer Eintrag', () => {
  const file = path.join(tmp(), 'laden-aufgaben.json');
  const e = uebergebe(file, { wer: 'Person A', text: 'eins', jetzt: JETZT });
  erledigeAufgabe(file, { id: e.id, jetzt: JETZT });
  assert.equal(uebergaben(leseAufgaben(file)).offen.length, 0);
  uebergebe(file, { wer: 'Person B', text: 'zwei', jetzt: JETZT });
  assert.equal(uebergaben(leseAufgaben(file)).offen.length, 1);
  uebergebe(file, { wer: 'Person A', text: 'morgen', jetzt: new Date('2026-12-24T07:00:00Z') });
  const u = uebergaben(leseAufgaben(file));
  assert.equal(u.offen.length, 2);
  assert.equal(u.offen[0].tag, '2026-12-24', 'neueste zuerst');
  assert.equal(u.letzte, '2026-12-24T07:00:00.000Z');
});

test('Ablage: Pruefungen - Name aus der Liste, Text hoechstens 1000 Zeichen, Momentaufnahme gekuerzt', () => {
  const file = path.join(tmp(), 'laden-aufgaben.json');
  assert.throws(() => uebergebe(file, { wer: '', jetzt: JETZT }), /wer übergibt/);
  assert.throws(() => uebergebe(file, { wer: 'Fremd', personen: ['Person A'], jetzt: JETZT }), /Namen gibt es/);
  assert.throws(() => uebergebe(file, { wer: 'Person A', text: 'x'.repeat(1001), jetzt: JETZT }), /1000 Zeichen/);
  const e = uebergebe(file, { wer: 'Person A', stand: { erledigt: Array(20).fill('y'.repeat(300)), offen: 'kein Array' }, jetzt: JETZT });
  assert.equal(e.teile[0].stand.erledigt.length, 8);
  assert.equal(e.teile[0].stand.erledigt[0].length, 160);
  assert.deepEqual(e.teile[0].stand.offen, []);
});

test('Laden "Zu tun": die Uebergabe ist keine Aufgabe und erscheint dort nicht', () => {
  const todos = ladenTodos({ aufgaben: [{ id: 'u1', art: 'Übergabe', text: 'Person A: x', erstelltAm: vorStunden(1), erledigtAm: null, teile: [] }, { id: 'a1', art: 'Sonstiges', text: 'y', erstelltAm: vorStunden(1), erledigtAm: null }] }, { jetzt: JETZT });
  assert.deepEqual(todos.map(t => t.schluessel), ['aufgabe:a1']);
});

// --- Regeln "Seit gestern" ------------------------------------------------------------------------------

test('seit: letzte Uebergabe, sonst gestern um diese Zeit (montags ab Samstag)', () => {
  assert.deepEqual(seitWann(vorStunden(15), JETZT), { seit: new Date(vorStunden(15)), durchUebergabe: true });
  assert.equal(seitWann(null, JETZT).seit.toISOString(), vorStunden(24));
  assert.equal(seitWann(vorStunden(24 * 5), JETZT).durchUebergabe, false, 'zu alte Uebergabe zaehlt nicht');
  const montag = new Date('2026-12-28T07:00:00Z');
  assert.equal(seitWann(null, montag).seit.toISOString(), '2026-12-26T07:00:00.000Z');
});

const auftrag = (id, extra = {}) => ({ id, name: `#${id}`, datum: vorStunden(2), bezahlt: 'PAID', details: { kunde: { name: `Testkunde ${id}` } }, positionen: [{ lineItemId: 'p1', istMuster: false }], ...extra });

test('Seit gestern: Uebergabe zuerst, dann zahlende Warenkunden, Muster als eine Sammelzeile zuletzt', () => {
  const r = seitGestern({
    uebergaben: [{ id: 'u1', tag: '2026-12-22', teile: [{ wer: 'Person A', am: vorStunden(20), text: 'x' }] }],
    seit: new Date(vorStunden(20)),
    auftraege: [
      auftrag('M1', { positionen: [{ istMuster: true }] }), auftrag('U1', { bezahlt: 'PENDING' }), auftrag('W1'),
      auftrag('ALT', { datum: vorStunden(30) }), auftrag('T1', { testbestellung: true }), auftrag('S1', { storniert: true }),
    ],
  }, { jetzt: JETZT });
  assert.deepEqual(r.zeilen.map(z => z.art), ['uebergabe', 'bestellung', 'bestellung', 'muster']);
  assert.match(r.zeilen[1].titel, /#W1 · Testkunde W1/);
  assert.equal(r.zeilen[1].kontext, 'bezahlt · Ware');
  assert.equal(r.zeilen[2].kontext, 'noch nicht bezahlt');
  assert.match(r.zeilen[1].href, /^#\/kunden\?tab=bestellungen&bfilter=alle&bq=%23W1$/);
  assert.equal(r.weitere, 0);
});

test('Seit gestern: was seitdem rot wurde, neue Rueckrufe und Anfragen, heute Faelliges - jede Zeile mit Link', () => {
  const seit = new Date(vorStunden(20));
  const zeilen = [
    // Rueckruf seit 7 Tagen, rot ab 7: gestern noch nicht rot -> neu rot.
    { schluessel: 'rueckruf:o1', art: 'Rückruf', von: 'Testkunde 1', text: 'Beratung', ton: 'crit', alterTage: 7, rotAb: 7, seit: vorStunden(7 * 24 + 2), href: '#/kunden?tab=rueckrufe&auftrag=o1&von=laden' },
    // seit 10 Tagen rot -> nicht neu.
    { schluessel: 'rueckruf:o2', art: 'Rückruf', von: 'Testkunde 2', text: 'Alt', ton: 'crit', alterTage: 10, rotAb: 7, seit: vorStunden(10 * 24) },
    // uebernommen -> nicht in "neu rot".
    { schluessel: 'aufgabe:a1', art: 'Sonstiges', text: 'x', ton: 'crit', alterTage: 2, rotAb: 2, zustaendig: { wer: 'Person A' } },
  ];
  const rueckrufe = [
    { orderId: 'mail-n1', kundenname: 'Testkunde 3', thema: 'Musterberatung', datum: vorStunden(3), status: 'offen' },
    { orderId: 'o9', kundenname: 'Testkunde 4', thema: 'Termin', datum: vorStunden(200), status: 'angerufen', wiedervorlage: '2026-12-23' },
  ];
  const anfragen = [
    { id: 's1', name: 'Testkunde 5', plz: '16515', status: 'neu', erstelltAm: vorStunden(5), leistung: 'verlegen' },
    { id: 's2', name: 'TEST Probe', status: 'neu', erstelltAm: vorStunden(5) },
    { id: 's3', name: 'Testkunde 6', status: 'neu', erstelltAm: vorStunden(50) },
  ];
  const r = seitGestern({ seit, zeilen, rueckrufe, anfragen }, { jetzt: JETZT });
  assert.deepEqual(r.zeilen.map(z => z.art), ['rot', 'rueckruf', 'anfrage', 'faellig']);
  assert.ok(r.zeilen.every(z => z.href?.startsWith('#/')));
  assert.equal(r.zeilen[0].href, '#/kunden?tab=rueckrufe&auftrag=o1&von=laden');
  assert.match(r.zeilen[3].titel, /Heute zurückrufen: Testkunde 4/);
});

test('Seit gestern: hoechstens fuenf Zeilen, der Rest als Zahl; leerer Tag = keine Zeile', () => {
  const r = seitGestern({ seit: new Date(vorStunden(20)), auftraege: Array.from({ length: 8 }, (_, i) => auftrag(`W${i}`)) }, { jetzt: JETZT });
  assert.equal(r.zeilen.length, SEIT_GESTERN_MAX);
  assert.equal(r.weitere, 3);
  assert.deepEqual(seitGestern({ seit: new Date(vorStunden(20)) }, { jetzt: JETZT }), { zeilen: [], weitere: 0 });
});

test('Storno erledigt (Klick an der Bestellung oder ohne Bestellung) steht namentlich in "heute erledigt"; andere Beleg-Klicks nicht', () => {
  const { dir, api } = umgebung();
  const beleg = (id, art) => ({ id, art, datum: vorStunden(5), domain: 'lieferant-a.example', betreff: 'Geheim Testkunde' });
  fs.mkdirSync(path.join(dir, 'lieferbelege'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lieferbelege', 'belege.json'), JSON.stringify({ version: 1, belege: Object.fromEntries([beleg('s1', 'storno'), beleg('s2', 'storno'), beleg('a1', 'ab')].map(b => [b.id, b])), absender: {}, geprueft: {}, laeufe: [] }));
  const ich = { name: 'Person B', rolle: 'mitarbeiter' };
  api.einkaufBelegSetzen({ aktion: 'erledigt', mailId: 's1', orderId: 'gid://shopify/Order/1' }, ich);
  api.einkaufBelegSetzen({ aktion: 'erledigt', mailId: 's2' }, ich);
  api.einkaufBelegSetzen({ aktion: 'erledigt', mailId: 'a1' }, ich);
  api.einkaufBelegSetzen({ aktion: 'wieder_offen', mailId: 's2' }, ich);
  assert.throws(() => api.einkaufBelegSetzen({ aktion: 'erledigt', mailId: 'fehlt' }, ich));
  assert.deepEqual(api.ladenUebersicht().uebergabeStand.erledigt.filter(z => /Storno|weiter/.test(z)), ['Stornos vom Lieferanten erledigt: 2 (Person B)']);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'audit.jsonl'), 'utf8'), /Geheim|Testkunde/, 'keine Betreffe im Protokoll');
});

test('Stand fuer die Uebergabe: heute erledigt aus dem Protokoll, offen je Person, rot geblieben', () => {
  const protokoll = [
    { at: vorStunden(3), actor: 'Person A', action: 'auftragsstatus' }, { at: vorStunden(2), actor: 'Person B', action: 'auftragsstatus' },
    { at: vorStunden(2), actor: 'Person A', action: 'selbstversand' }, { at: vorStunden(1), actor: 'Person A', action: 'laden-zustaendig' },
    { at: vorStunden(1), actor: 'Person A', action: 'etwas-neues' }, { at: vorStunden(40), actor: 'Person A', action: 'rueckruf' },
  ];
  assert.deepEqual(erledigtHeute(protokoll, { jetzt: JETZT }), ['Bestellschritte gesetzt: 2 (Person A, Person B)', 'Zugeschnitten oder gepackt: 1 (Person A)', '1 weiterer Schritt im Control Center']);
  const s = uebergabeStand({ protokoll, zeilen: [
    { art: 'Rückruf', von: 'Testkunde 1', text: 'Beratung', ton: 'crit', zustaendig: null },
    { art: 'Zuschneiden', von: '#1 · Testkunde 2', text: 'Testware', ton: '', zustaendig: { wer: 'Person B' } },
  ] }, { jetzt: JETZT });
  assert.deepEqual(s.offen, ['Person B: 1 Eintrag – Zuschneiden · #1 · Testkunde 2', 'Noch niemand: 1 Eintrag']);
  assert.deepEqual(s.rot, ['Rückruf · Testkunde 1: Beratung']);
});

// --- API ------------------------------------------------------------------------------------------------

function umgebung() {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), JSON.stringify({ orders: [] }));
  rueckrufAusMailAnlegen(rueckrufePfad(dir), { mailId: 'm1', name: 'Testkunde', telefon: '030 123', eingangAm: vorStunden(3), muster: ['Testteppich Sand'] }, { actor: 'test', jetzt: JETZT });
  fs.writeFileSync(ladenPersonenPfad(dir), JSON.stringify(['Person A', 'Person B']));
  const auditPfad = path.join(dir, 'audit.jsonl');
  fs.writeFileSync(auditPfad, `${JSON.stringify({ at: vorStunden(2), actor: 'Person A', action: 'auftragsstatus' })}\nkaputt\n`);
  const api = createApi({ gh: async () => '', root: dir, privatDirPath: dir, env: { TP_AUDIT_PATH: auditPfad }, now: () => JETZT });
  return { dir, api };
}

test('API: Uebersicht traegt Seit gestern und Stand; Uebergabe speichern, lesen, gelesen abhaken', () => {
  const { dir, api } = umgebung();
  let d = api.ladenUebersicht();
  assert.equal(d.seitGestern.durchUebergabe, false);
  assert.deepEqual(d.seitGestern.zeilen.map(z => z.art), ['rueckruf'], 'neuer Rueckruf aus der Mail von heute');
  assert.deepEqual(d.uebergabeStand.erledigt, ['Bestellschritte gesetzt: 1 (Person A)'], 'kaputte Protokollzeile stoert nicht');
  assert.deepEqual(d.uebergaben, []);

  api.ladenZustaendigSetzen({ schluessel: 'rueckruf:mail-m1', wer: 'Person B' });
  const { uebergabe } = api.ladenUebergeben({ wer: 'Person A', text: 'Testkunde zurückrufen' }, { name: 'Mona' });
  assert.deepEqual(uebergabe.teile[0].stand.offen, ['Person B: 1 Eintrag – Rückruf · Testkunde'], 'Momentaufnahme vom Server');
  d = api.ladenUebersicht();
  assert.equal(d.uebergaben.length, 1);
  assert.equal(d.seitGestern.zeilen[0].art, 'uebergabe');
  assert.equal(d.seitGestern.durchUebergabe, true);
  assert.equal(api.ladenUebergabeLesen().uebergaben[0].teile[0].text, 'Testkunde zurückrufen');
  assert.ok(!d.todos.some(t => t.art === 'Übergabe'));

  api.ladenAufgabeErledigen({ id: uebergabe.id }, { name: 'Mona' });
  assert.deepEqual(api.ladenUebergabeLesen().uebergaben, [], 'gelesen = weg');
  assert.deepEqual(JSON.parse(fs.readFileSync(ladenZustaendigPfad(dir), 'utf8')), { 'rueckruf:mail-m1': { wer: 'Person B', seit: JETZT.toISOString() } });
  assert.throws(() => api.ladenUebergeben({ wer: 'Fremd' }, null), e => e.status === 400);
  // Der angemeldete Benutzer darf auch ohne Eintrag in der Namensliste uebergeben.
  assert.equal(api.ladenUebergeben({ wer: 'Mona', text: '' }, { name: 'Mona' }).ok, true);
  assert.equal(leseAufgaben(ladenAufgabenPfad(dir)).filter(a => a.art === 'Übergabe').length, 1, 'ein Eintrag je Tag');
});

async function mitServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try { return await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(r => server.close(r)); }
}

test('Server: zwei Plaetze speichern gleichzeitig - beide Uebergaben bleiben; "lesen" darf sehen, nicht schreiben', async () => {
  const { schreibeBenutzer, benutzerAnlegen } = await import('../../../operations/lib/benutzer.mjs');
  const { dir } = umgebung();
  let liste = benutzerAnlegen([], { name: 'Lena Lesend', kuerzel: 'lena', passwort: 'platzhalter-lesen-1', rolle: 'lesen' });
  liste = benutzerAnlegen(liste, { name: 'Mona Mitarbeiter', kuerzel: 'mona', passwort: 'platzhalter-mitarbeiter-1', rolle: 'mitarbeiter' });
  liste = benutzerAnlegen(liste, { name: 'Max Mitarbeiter', kuerzel: 'max', passwort: 'platzhalter-mitarbeiter-2', rolle: 'mitarbeiter' });
  schreibeBenutzer(liste, path.join(dir, 'benutzer.json'));
  process.env.TP_PRIVAT_DIR = dir;
  process.env.TP_DASHBOARD_PASSWORT = 'notzugang-testpasswort';
  const mod = await import('../../../scripts/serve-dashboard.mjs?case=uebergabe');
  delete process.env.TP_DASHBOARD_PASSWORT;
  await mitServer(mod.requestHandler, async (base) => {
    const anmelden = async (name, passwort) => {
      const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, passwort }) });
      assert.equal(r.status, 200);
      return r.headers.get('set-cookie').split(';')[0];
    };
    const post = (keks, rumpf) => fetch(`${base}/api/laden/uebergabe`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: keks }, body: JSON.stringify(rumpf) });
    const lena = await anmelden('lena', 'platzhalter-lesen-1');
    const mona = await anmelden('mona', 'platzhalter-mitarbeiter-1');
    const max = await anmelden('max', 'platzhalter-mitarbeiter-2');
    assert.equal((await post(lena, { wer: 'Person A', text: 'x' })).status, 403);
    assert.equal((await fetch(`${base}/api/laden/uebergabe`, { headers: { cookie: lena } })).status, 200, 'lesen sieht die Uebergabe');
    const [r1, r2] = await Promise.all([post(mona, { wer: 'Person A', text: 'Platz 1' }), post(max, { wer: 'Person B', text: 'Platz 2' })]);
    assert.deepEqual([r1.status, r2.status], [200, 200]);
    const zweiter = await (await fetch(`${base}/api/laden/uebergabe`, { headers: { cookie: max } })).json();
    assert.equal(zweiter.uebergaben.length, 1);
    assert.deepEqual(zweiter.uebergaben[0].teile.map(t => t.text).sort(), ['Platz 1', 'Platz 2']);
    assert.equal((await post(mona, { wer: 'Niemand', text: 'x' })).status, 400);
  });
  delete process.env.TP_PRIVAT_DIR;
});
