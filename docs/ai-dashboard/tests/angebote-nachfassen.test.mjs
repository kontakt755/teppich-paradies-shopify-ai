// Paket Nachfassen (23.12.2026): Lexware-Angebote je Kunde nachfassen, Vermerke, Rechte, Zahl fuer Heute/Laden,
// Service-Anfragen-Stand aus Lexware im Dienst. Nur erfundene Daten.
import { PRIVAT_DIR } from './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { leseNachfass } from '../../../operations/lib/lexware-angebote.mjs';
import {
  nachfassVorgaenge, nachfassStufe, nachfassFaelligZahl, nachfassMailLink, nachfassText, telefonLink, telefonSchluessel,
} from '../lib/angebote-nachfassen.mjs';

const JETZT = new Date('2026-12-23T10:00:00');
const tageVor = n => new Date(JETZT.getTime() - n * 86_400_000).toISOString().slice(0, 10);
const z = (id, kontaktId, alterTage, betrag, extra = {}) => ({ id, nummer: `AG-${id}`, kunde: `Kunde ${kontaktId}`, kontaktId, datum: tageVor(alterTage), alterTage, betrag, ...extra });

test('Je Kunde nur das hoechste offene Angebot, die anderen als "weitere"; ohne Kontakt-ID zaehlt der Name', () => {
  const v = nachfassVorgaenge([z('1', 'k1', 9, 2450), z('2', 'k1', 10, 3100), z('3', 'k1', 9, 1980), z('4', null, 20, 500, { kunde: 'Ohne Kontakt' }), z('5', null, 21, 700, { kunde: 'ohne kontakt ' })], JETZT);
  assert.equal(v.length, 2);
  const k1 = v.find(x => x.schluessel === 'k:k1');
  assert.equal(k1.id, '2');
  assert.deepEqual(k1.weitere, ['AG-1', 'AG-3']);
  assert.equal(k1.betrag, 3100, 'genauer Betrag, keine Groessenordnung');
  assert.equal(v.find(x => x.schluessel.startsWith('n:')).id, '5');
});

test('Stufen: ab Tag 7 faellig, ueber 60 Tage entscheiden, Vermerke ruhen, Kein Interesse schliesst ab', () => {
  const s = (alterTage, vermerk = null) => nachfassStufe({ alterTage, datum: tageVor(alterTage), vermerk, jetzt: JETZT });
  const vor = n => new Date(JETZT.getTime() - n * 86_400_000).toISOString();
  assert.equal(s(6), 'spaeter');
  assert.equal(s(7), 'faellig');
  assert.equal(s(61), 'entscheiden');
  assert.equal(s(10, { status: 'angerufen', aktualisiertAm: vor(1), angerufenAm: vor(1) }), 'wartet');
  // Erster Anruf an Tag 8, heute Tag 15: zweites Nachfassen ist dran.
  assert.equal(s(15, { status: 'angerufen', aktualisiertAm: vor(7), angerufenAm: vor(7) }), 'faellig');
  // Zweiter Anruf nach Tag 14: Ruhe.
  assert.equal(s(20, { status: 'angerufen', aktualisiertAm: vor(2), angerufenAm: vor(2) }), 'wartet');
  assert.equal(s(20, { status: 'meldet_sich', aktualisiertAm: vor(3) }), 'wartet');
  assert.equal(s(30, { status: 'meldet_sich', aktualisiertAm: vor(15) }), 'faellig');
  assert.equal(s(10, { status: 'nicht_erreicht', aktualisiertAm: vor(0.1) }), 'wartet');
  assert.equal(s(10, { status: 'nicht_erreicht', aktualisiertAm: vor(1.1) }), 'faellig');
  assert.equal(s(90, { status: 'kein_interesse', aktualisiertAm: vor(1) }), 'abgeschlossen');
  assert.equal(s(90, { status: 'angerufen', aktualisiertAm: vor(20), angerufenAm: vor(20) }), 'entscheiden');
});

test('Vermerk an einem kleineren Angebot gilt fuer den ganzen Kunden', () => {
  const v = nachfassVorgaenge([z('1', 'k1', 9, 900, { vermerk: { status: 'angerufen', aktualisiertAm: JETZT.toISOString(), angerufenAm: JETZT.toISOString(), aktualisiertVon: 'Laden' } }), z('2', 'k1', 9, 3000)], JETZT);
  assert.equal(v[0].id, '2');
  assert.equal(v[0].status, 'angerufen');
  assert.equal(v[0].vermerkVon, 'Laden');
  assert.equal(v[0].stufe, 'wartet');
});

test('Zahl fuer Heute/Laden: nur geladen und erlaubt; zaehlt faellig und entscheiden getrennt', () => {
  assert.equal(nachfassFaelligZahl(null), null);
  assert.equal(nachfassFaelligZahl({ verfuegbar: false }), null);
  assert.equal(nachfassFaelligZahl({ fehler: 'Kein Zugriff', verfuegbar: true }), null);
  assert.deepEqual(nachfassFaelligZahl({ verfuegbar: true, vorgaenge: [{ stufe: 'faellig' }, { stufe: 'faellig' }, { stufe: 'entscheiden' }, { stufe: 'wartet' }, { stufe: 'wartet_auf_uns' }] }), { faellig: 3, wartetAufUns: 1, entscheiden: 1 }, 'wer auf uns wartet, zaehlt als heute dran');
});

test('Nachfass-Mail als mailto (kein Versand), Telefon-Link', () => {
  const v = { nummer: 'AG-7', datum: '2026-11-30', email: 'kunde@example.com' };
  const link = nachfassMailLink(v);
  assert.match(link, /^mailto:kunde@example\.com\?subject=Ihr%20Angebot%20AG-7%20von%20Teppich%20Paradies&body=/);
  assert.match(decodeURIComponent(link.split('body=')[1]), /am 30\.11\.2026 haben wir Ihnen unser Angebot AG-7 geschickt/);
  assert.equal(nachfassMailLink({ ...v, email: 'keine-adresse' }), null);
  assert.equal(nachfassMailLink({ ...v, email: 'a@b.de?bcc=x@y.de' }), null);
  assert.doesNotMatch(nachfassText(v).text, /undefined/);
  assert.equal(telefonLink('+49 (30) 123 45-67'), 'tel:+49301234567');
  assert.equal(telefonLink('12'), null);
  assert.equal(telefonSchluessel('+49 170 1234567'), telefonSchluessel('0170/123 45 67'));
});

function lexwareAblage({ nachfass = null } = {}) {
  const ordner = path.join(PRIVAT_DIR, 'lexware-angebote');
  fs.rmSync(ordner, { recursive: true, force: true });
  fs.mkdirSync(ordner, { recursive: true });
  const angebote = [
    { id: 'x1', nummer: 'AG-T1', datum: tageVor(10), kunde: 'Testkunde Eins', kontaktId: 'k1', betrag: 2400, waehrung: 'EUR', url: null },
    { id: 'x2', nummer: 'AG-T2', datum: tageVor(9), kunde: 'Testkunde Eins', kontaktId: 'k1', betrag: 3100, waehrung: 'EUR', url: null },
    { id: 'x3', nummer: 'AG-T3', datum: tageVor(75), kunde: 'Testkunde Zwei', kontaktId: 'k2', betrag: 12800, waehrung: 'EUR', url: null },
    { id: 'x4', nummer: 'AG-T4', datum: tageVor(3), kunde: 'Testkunde Drei', kontaktId: 'k3', betrag: 400, waehrung: 'EUR', url: null },
  ];
  fs.writeFileSync(path.join(ordner, 'offen.json'), JSON.stringify({ version: 1, stand: JETZT.toISOString(), angebote, angenommen: [{ id: 'g1', nummer: 'AG-G1', datum: tageVor(30), kontaktId: 'k9' }], abschluss: { angenommen: 3, abgelehnt: 1, zeitraumTage: 365 } }));
  fs.writeFileSync(path.join(ordner, 'kontakte.json'), JSON.stringify({ kontakte: { k1: { emails: ['eins@example.com'], telefone: ['030 1111111'] }, k9: { emails: ['gewonnen@example.com'], telefone: [] } } }));
  if (nachfass) fs.writeFileSync(path.join(ordner, 'nachfass.json'), JSON.stringify(nachfass));
}

test('API: Vorgaenge je Kunde mit Telefon/E-Mail; Vermerk bleibt nach Neuladen; Lexware unberuehrt', async () => {
  lexwareAblage();
  const api = createApi({ privatDirPath: PRIVAT_DIR, now: () => JETZT });
  const d = api.lexwareAngebote();
  assert.equal(d.vorgaenge.length, 3, 'vier Angebote, drei Kunden');
  const eins = d.vorgaenge.find(v => v.kunde === 'Testkunde Eins');
  assert.equal(eins.id, 'x2');
  assert.equal(eins.telefon, '030 1111111');
  assert.equal(eins.email, 'eins@example.com');
  assert.equal(eins.stufe, 'faellig');
  assert.equal(d.vorgaenge.find(v => v.kunde === 'Testkunde Zwei').stufe, 'entscheiden');
  assert.deepEqual(nachfassFaelligZahl(d), { faellig: 1, wartetAufUns: 0, entscheiden: 1 });
  assert.deepEqual(d.zeilen.filter(z => z.faellig).map(z => z.id), ['x2'], 'Zahl am Reiter = Zeilen in "Heute anrufen"');

  const vorher = fs.readFileSync(path.join(PRIVAT_DIR, 'lexware-angebote', 'offen.json'), 'utf8');
  await api.lexwareAngebotSetzen({ id: 'x2', status: 'meldet_sich' }, { name: 'Laden', rolle: 'inhaber' });
  await api.lexwareAngebotSetzen({ id: 'x3', status: 'kein_interesse' }, { name: 'Buero', rolle: 'inhaber' });
  // "Neu laden": frische API-Instanz liest nur die Dateien.
  const neu = createApi({ privatDirPath: PRIVAT_DIR, now: () => JETZT }).lexwareAngebote();
  assert.equal(neu.vorgaenge.find(v => v.kunde === 'Testkunde Eins').status, 'meldet_sich');
  assert.equal(neu.vorgaenge.find(v => v.kunde === 'Testkunde Eins').stufe, 'wartet');
  assert.equal(neu.vorgaenge.find(v => v.kunde === 'Testkunde Zwei'), undefined, 'abgeschlossen: nicht mehr in der Liste');
  assert.equal(neu.ausgeblendet.find(x => x.kunde === 'Testkunde Zwei').grund, 'Kein Interesse (Buero)', 'sondern ausgeblendet mit Grund');
  assert.equal(fs.readFileSync(path.join(PRIVAT_DIR, 'lexware-angebote', 'offen.json'), 'utf8'), vorher, 'Lexware-Ablage unveraendert');
  await assert.rejects(api.lexwareAngebotSetzen({ id: 'x2', status: 'abgelehnt' }, { name: 'x', rolle: 'inhaber' }), /Unbekannter Status/);
});

test('Rechte: Mitarbeiter sehen und vermerken die Liste mit Betrag (Inhaber 23.12.), "lesen" 403, Abschlussquote nur Inhaber', async () => {
  lexwareAblage();
  const { handleApi } = await import('../../../scripts/serve-dashboard.mjs');
  const ruf = async (benutzer, method = 'GET') => {
    const res = { code: null, body: null, writeHead(c) { this.code = c; return this; }, end(b) { this.body = b; }, setHeader() {}, getHeader() { return null; } };
    const body = method === 'POST' ? [Buffer.from(JSON.stringify({ id: 'x2', status: 'kein_interesse' }))] : [];
    const req = Object.assign(Readable.from(body), { method, url: '/api/angebote/lexware', headers: { host: 'localhost:8001', 'content-type': 'application/json' } });
    await handleApi(req, res, '/api/angebote/lexware', benutzer);
    return { code: res.code, text: String(res.body || '') };
  };
  const nachfassDatei = path.join(PRIVAT_DIR, 'lexware-angebote', 'nachfass.json');
  for (const method of ['GET', 'POST']) {
    const r = await ruf({ name: 'Lea', kuerzel: 'lea', rolle: 'lesen' }, method);
    assert.equal(r.code, 403, `lesen ${method}`);
    assert.doesNotMatch(r.text, /Testkunde|eins@example|1111111|AG-T|3100/);
  }
  assert.equal(fs.existsSync(nachfassDatei), false, 'kein Vermerk durch "lesen"');

  const m = await ruf({ name: 'Ben', kuerzel: 'ben', rolle: 'mitarbeiter' });
  assert.equal(m.code, 200);
  const md = JSON.parse(m.text);
  assert.equal(md.vorgaenge.length, 3);
  assert.equal(md.vorgaenge.find(v => v.kunde === 'Testkunde Eins').betrag, 3100, 'genauer Betrag brutto');
  assert.equal(md.vorgaenge.find(v => v.kunde === 'Testkunde Zwei').betrag, 12800);
  assert.equal(md.abschluss, null, 'Abschlussquote bleibt Inhabersache');
  const mp = await ruf({ name: 'Ben', kuerzel: 'ben', rolle: 'mitarbeiter' }, 'POST');
  assert.equal(mp.code, 200, 'Mitarbeiter darf vermerken');
  assert.equal(leseNachfass(nachfassDatei).x2.status, 'kein_interesse');
  assert.equal(leseNachfass(nachfassDatei).x2.aktualisiertVon, 'Ben');

  // Abschlussquote nur fuer den Inhaber mit eigenem Konto; Notzugang (Laden-PC) wie Mitarbeiter (Pruefung PR 3509, P2-5).
  const notzugang = await ruf(null);
  assert.equal(notzugang.code, 200);
  assert.equal(JSON.parse(notzugang.text).abschluss, null);
  const chef = await ruf({ name: 'Chef', kuerzel: 'chef', rolle: 'inhaber' });
  assert.deepEqual(JSON.parse(chef.text).abschluss, { angenommen: 3, abgelehnt: 1, zeitraumTage: 365 });
});

test('Dienst: Service-Anfrage wird aus Lexware "Gewonnen", Postfach-Abgleich laeuft ohne Laden-Ansicht mit, Mitarbeiter sehen keine Angebotsnummer', async () => {
  lexwareAblage();
  const datei = path.join(PRIVAT_DIR, 'serviceanfragen.json');
  fs.writeFileSync(datei, JSON.stringify({ version: 1, eintraege: [
    { id: 'S-001', datum: tageVor(40), status: 'kontaktiert', leistung: 'treppe', quelle: 'werbung', name: 'Testkunde Gewonnen', email: 'gewonnen@example.com', verlauf: [] },
    { id: 'S-002', datum: tageVor(1), status: 'neu', leistung: 'verlegeservice', quelle: 'formular', name: 'Testkunde Neu', email: 'neu@example.com', verlauf: [] },
  ] }));
  const api = createApi({ privatDirPath: PRIVAT_DIR, now: () => JETZT });
  let aufgerufen = null;
  const kontaktiert = async (pfad, o) => { aufgerufen = { pfad, ladenZugang: o.ladenZugang, hauptZugang: o.hauptZugang }; o.melde('verkauf@', new Error('Testfehler')); return []; };
  const r = await api.serviceStatusAbgleich({ kontaktiert });
  assert.deepEqual(r.lexware, { gesetzt: 1, pruefen: 0 });
  assert.equal(aufgerufen.pfad, datei);
  assert.deepEqual(r.fehler, ['verkauf@: Testfehler']);
  const liste = await api.kundenServiceanfragen();
  const s1 = liste.eintraege.find(e => e.id === 'S-001');
  assert.equal(s1.status, 'gewonnen');
  assert.equal(s1.verlauf.at(-1).wer, 'automatisch aus Lexware');
  assert.doesNotMatch(JSON.stringify(liste), /AG-G1|AG-T/);
  fs.rmSync(datei);
});
