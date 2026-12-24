// Paket ANGEBOTE-BAU (23.12.2026): "Kunde wartet auf uns", Erledigtes mit Grund ausblenden, Sortierung nach Nutzen,
// Wiedervorlage/Notiz/zustaendig/Ergebnis, Vertraulichkeit kontakt@, Rollen. Nur erfundene Angebote, Kunden und Mails.
import { PRIVAT_DIR } from './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { leseNachfass, setzeNachfassVermerk, angeboteAusLexware } from '../../../operations/lib/lexware-angebote.mjs';
import { mailStand, kalenderStand, eingangsOrdner, eingangLaden, angeboteAbgleichen, istAutomatik, kontaktMails } from '../../../operations/lib/lexware-angebote-abgleich.mjs';
import { SICHERUNGSPFADE } from '../../../operations/scripts/sicherung.mjs';
import {
  nachfassVorgaenge, nachfassStufe, erledigtGrund, chanceVon, heuteAnrufen, agSchluessel, NACHFASS_STATUS, ABSAGE_GRUENDE, HEUTE_ANRUFEN_MAX,
} from '../lib/angebote-nachfassen.mjs';
import { lexwareKennzahlen } from '../lib/lexware-kennzahlen.mjs';

const JETZT = new Date('2026-12-23T12:00:00');
const tageVor = n => new Date(JETZT.getTime() - n * 86_400_000).toISOString().slice(0, 10);
const isoVor = n => new Date(JETZT.getTime() - n * 86_400_000).toISOString();
const z = (id, kontaktId, alterTage, betrag, extra = {}) => ({ id, nummer: `AG9${id}`, kunde: `Testkunde ${kontaktId}`, kontaktId, datum: tageVor(alterTage), alterTage, betrag, ...extra });

// --- Erledigt erkennen ------------------------------------------------------------------

test('Ausblenden: Variante desselben Kontakts angenommen (31 Tage), Kalendertermin, Rechnung - mit Grund', () => {
  const angenommen = [{ id: 'g1', nummer: 'AG801', datum: tageVor(30), kontaktId: 'k1' }];
  assert.deepEqual(erledigtGrund(z('01', 'k1', 40, 900), { angenommen }), { art: 'variante', text: 'Variante AG801 angenommen' });
  assert.equal(erledigtGrund(z('02', 'k1', 80, 900), { angenommen }), null, '50 Tage Abstand ist keine Variante mehr');
  assert.equal(erledigtGrund(z('03', 'k2', 40, 900), { angenommen }), null, 'anderer Kontakt');
  assert.deepEqual(erledigtGrund(z('04', 'k3', 20, 900, { termin: '2027-01-04' })), { art: 'termin', text: 'Termin im Kalender am 04.01.2027' });
  assert.deepEqual(erledigtGrund(z('05', 'k3', 20, 900, { rechnungen: ['RE9001'] })), { art: 'rechnung', text: 'Rechnung RE9001 gestellt' });
  // Geschwister mit Termin: die andere Variante ist erledigt.
  const zeilen = [z('06', 'k4', 10, 900, { termin: '2027-01-10' }), z('07', 'k4', 12, 1200)];
  assert.deepEqual(erledigtGrund(zeilen[1], { zeilen }), { art: 'variante', text: 'Variante AG906 hat einen Termin im Kalender' });
});

test('Ausblenden: Rahmenkunde mit vielen angenommenen Angeboten bleibt offen', () => {
  const angenommen = Array.from({ length: 5 }, (_, i) => ({ id: `r${i}`, nummer: `AG70${i}`, datum: tageVor(10 + i), kontaktId: 'rahmen' }));
  assert.equal(erledigtGrund(z('10', 'rahmen', 12, 500), { angenommen }), null);
});

test('Rechnung zum Angebot wird aus dem Lexware-Abruf uebernommen, wenn er sie mitliefert', () => {
  const d = angeboteAusLexware({ quotations: [{ id: 'q1', voucherType: 'quotation', voucherStatus: 'open', voucherNumber: 'AG950', voucherDate: '2026-12-01T00:00:00.000+01:00', contactName: 'Testkunde', totalAmount: 100,
    relatedVouchers: [{ voucherType: 'invoice', voucherNumber: 'RE9100' }, { voucherType: 'orderconfirmation', voucherNumber: 'AB1' }] }] }, JETZT);
  assert.deepEqual(d.angebote[0].rechnungen, ['RE9100']);
});

// --- Mail- und Kalenderstand (nur Zeitpunkte) ----------------------------------------------

const ANGEBOTE = [
  { id: 'a1', nummer: 'AG 1901', datum: tageVor(30), kontaktId: 'k1' },
  { id: 'a2', nummer: 'AG902', datum: tageVor(10), kontaktId: 'k2' },
];
const KONTAKTE = { k1: { emails: ['eins@kunde.example'] }, k2: { emails: ['zwei@kunde.example'] } };
const am = n => JETZT.getTime() - n * 86_400_000;

test('Mailstand: Nummer im Betreff oder Kundenadresse; Abwesenheit, eigene Adressen und die Anfrage vom Angebotstag zaehlen nicht', () => {
  const s = mailStand({ angebote: ANGEBOTE, kontakte: KONTAKTE,
    eingang: [
      { von: 'kollege@kunde.example', betreff: 'Re: Angebot AG1901', am: am(2), postfach: 'kontakt@' }, // gleiche Firmendomain
      { von: 'zwei@kunde.example', betreff: 'Anfrage', am: am(10) + 3600_000, postfach: 'verkauf@' }, // Angebotstag: noch keine Antwort
      { von: 'zwei@kunde.example', betreff: 'Abwesenheitsnotiz', am: am(1), automatisch: true, postfach: 'verkauf@' },
      { von: 'laden@teppich-paradies.net', betreff: 'AG902 intern', am: am(1), postfach: 'verkauf@' },
    ],
    ausgang: [{ an: ['eins@kunde.example'], betreff: 'Ihr Angebot', am: am(5), postfach: 'verkauf@' }] });
  assert.equal(s.a1.kundeAm, new Date(am(2)).toISOString());
  assert.equal(s.a1.kundePostfach, 'kontakt@');
  assert.equal(s.a1.wirAm, new Date(am(5)).toISOString());
  assert.equal(s.a2, undefined, 'nur Anfrage, Abwesenheit und eigene Mail - kein Treffer');
  assert.equal(istAutomatik({ betreff: 'Automatische Antwort: Urlaub' }), true);
  assert.equal(istAutomatik({ betreff: 'Frage', autoSubmitted: 'auto-replied' }), true);
  assert.equal(istAutomatik({ betreff: 'Re: Angebot AG902' }), false);
  assert.equal(agSchluessel('AG 1901'), 'AG1901');
});

test('Kalender: erster Termin mit der Nummer am/nach dem Angebotsdatum; Aufmass ist noch kein Auftrag', () => {
  const termine = [
    { start: tageVor(40), summary: 'AG902 · Testkunde · alt' },
    { start: tageVor(5), summary: 'Aufmaß AG902 Testkunde' },
    { start: '2027-01-04', summary: 'AG902 · Testkunde · PVC verlegen' },
    { start: '2027-01-05', summary: 'Testkunde', description: 'Angebot AG 1901' },
  ];
  assert.deepEqual(kalenderStand(ANGEBOTE, termine), { a2: '2027-01-04', a1: '2027-01-05' });
});

// --- Vorgaenge: wartet auf uns, Chance, Nutzen, Heute anrufen ------------------------------

test('Kunde wartet auf uns: seine Mail ist juenger als unsere Mail, das Angebot und unser Kontakt-Vermerk', () => {
  const v = (extra, vermerk = null) => nachfassVorgaenge([z('20', 'k1', 20, 1000, { ...extra, vermerk })], JETZT)[0];
  assert.equal(v({ kundeAm: isoVor(1), wirAm: isoVor(3) }).stufe, 'wartet_auf_uns');
  assert.equal(v({ kundeAm: isoVor(3), wirAm: isoVor(1) }).stufe, 'faellig', 'wir haben danach geschrieben');
  assert.equal(v({ kundeAm: isoVor(3) }, { status: 'angerufen', aktualisiertAm: isoVor(1), angerufenAm: isoVor(1) }).stufe, 'wartet', 'danach gesprochen');
  assert.equal(v({ kundeAm: isoVor(3) }, { status: 'nicht_erreicht', aktualisiertAm: isoVor(1), nicht_erreichtAm: isoVor(1) }).stufe, 'wartet_auf_uns', 'nicht erreicht ist keine Antwort');
  assert.equal(v({ kundeAm: isoVor(25) }).stufe, 'faellig', 'Mail vor dem Angebot (Anfrage) zaehlt nicht');
  // Auch ein altes Angebot (Kundenmail vor 41 Tagen, nie beantwortet) steht oben.
  const alt = nachfassVorgaenge([z('21', 'k9', 91, 21500, { kundeAm: isoVor(41) })], JETZT)[0];
  assert.equal(alt.stufe, 'wartet_auf_uns');
  assert.equal(alt.chance, 'hoch');
});

test('Chance nach Regel (kein KI-Urteil) und Reihenfolge nach Nutzen statt nach Alter', () => {
  assert.equal(chanceVon({ alterTage: 10, betrag: 50000 }), 'mittel');
  assert.equal(chanceVon({ alterTage: 45, betrag: 2000 }), 'mittel');
  assert.equal(chanceVon({ alterTage: 45, betrag: 9000 }), 'gering');
  assert.equal(chanceVon({ alterTage: 90, betrag: 9000 }), 'gering');
  assert.equal(chanceVon({ alterTage: 90, betrag: 9000, kundeGemeldet: true }), 'mittel');
  assert.equal(chanceVon({ alterTage: 10, betrag: 100, kundeGemeldet: true }), 'hoch');
  const liste = nachfassVorgaenge([
    z('30', 'alt', 55, 20000), // gering: 2.000
    z('31', 'jung', 20, 9000), // mittel: 2.700
    z('32', 'klein', 12, 800, { kundeAm: isoVor(1) }), // wartet auf uns
    z('33', 'gross', 18, 30000), // mittel: 9.000
  ], JETZT);
  assert.deepEqual(liste.map(v => v.kunde), ['Testkunde klein', 'Testkunde gross', 'Testkunde jung', 'Testkunde alt']);
  assert.equal(liste[1].nutzen, 9000);
});

test('Varianten eines Kunden sind ein Vorgang; Vermerk-Felder ueber alle Angebote zusammengefuehrt', () => {
  const liste = nachfassVorgaenge([
    z('40', 'k1', 20, 1000, { vermerk: { notiz: 'erste Notiz', zustaendig: 'Ben', aktualisiertAm: isoVor(5) } }),
    z('41', 'k1', 19, 3000, { vermerk: { notiz: 'neue Notiz', geaendertAm: isoVor(1), aktualisiertAm: isoVor(1) } }),
  ], JETZT);
  assert.equal(liste.length, 1);
  assert.equal(liste[0].notiz, 'neue Notiz');
  assert.equal(liste[0].zustaendig, 'Ben');
  assert.deepEqual(liste[0].weitere, ['AG940']);
});

test('Heute anrufen: hoechstens fuenf Karten, wer auf uns wartet zuerst', () => {
  const zeilen = Array.from({ length: 8 }, (_, i) => z(`5${i}`, `k${i}`, 10 + i, 1000 * (i + 1)));
  zeilen[0].kundeAm = isoVor(1);
  const { karten, rest } = heuteAnrufen(nachfassVorgaenge(zeilen, JETZT));
  assert.equal(karten.length, HEUTE_ANRUFEN_MAX);
  assert.equal(karten[0].stufe, 'wartet_auf_uns');
  assert.equal(rest.length, 3);
});

test('Wiedervorlage: bis zum Tag Ruhe, ab dem Tag oben; Ergebnis Beauftragt/Abgesagt schliesst ab', () => {
  const s = vermerk => nachfassStufe({ alterTage: 30, datum: tageVor(30), vermerk, jetzt: JETZT });
  assert.equal(s({ status: 'meldet_sich', aktualisiertAm: isoVor(20), wiedervorlage: '2027-01-05' }), 'wartet');
  assert.equal(s({ status: 'meldet_sich', aktualisiertAm: isoVor(1), wiedervorlage: '2026-12-23' }), 'faellig');
  assert.equal(s({ status: 'beauftragt', aktualisiertAm: isoVor(1) }), 'abgeschlossen');
  assert.equal(s({ status: 'abgesagt', aktualisiertAm: isoVor(1), absagegrund: 'preis' }), 'abgeschlossen');
});

// --- Vermerke speichern -------------------------------------------------------------------

test('Vermerk: Notiz, Wiedervorlage, zustaendig ohne Ergebnis; Abgesagt nur mit Grund; Verlauf wer/wann', () => {
  const datei = path.join(PRIVAT_DIR, 'vermerk-test', 'nachfass.json');
  const gr = Object.keys(ABSAGE_GRUENDE);
  setzeNachfassVermerk(datei, { id: 'q1', status: 'angerufen', actor: 'Ben', jetzt: new Date(am(2)) }, NACHFASS_STATUS, gr);
  setzeNachfassVermerk(datei, { id: 'q1', actor: 'Lea', notiz: 'Ruft nach Urlaub an', wiedervorlage: '2027-01-05', zustaendig: 'Ben', jetzt: JETZT }, NACHFASS_STATUS, gr);
  let e = leseNachfass(datei).q1;
  assert.equal(e.status, 'angerufen', 'Ergebnis bleibt');
  assert.equal(e.aktualisiertVon, 'Ben', 'Zeitpunkt des Ergebnisses bleibt');
  assert.equal(e.geaendertVon, 'Lea');
  assert.equal(e.wiedervorlage, '2027-01-05');
  assert.equal(e.zustaendig, 'Ben');
  assert.throws(() => setzeNachfassVermerk(datei, { id: 'q1', status: 'abgesagt', actor: 'Ben' }, NACHFASS_STATUS, gr), /Absagegrund/);
  assert.throws(() => setzeNachfassVermerk(datei, { id: 'q1', actor: 'Ben', wiedervorlage: 'morgen' }, NACHFASS_STATUS, gr), /Datum/);
  setzeNachfassVermerk(datei, { id: 'q1', status: 'abgesagt', absagegrund: 'woanders', actor: 'Ben', jetzt: JETZT }, NACHFASS_STATUS, gr);
  setzeNachfassVermerk(datei, { id: 'q1', actor: 'Ben', wiedervorlage: '', jetzt: JETZT }, NACHFASS_STATUS, gr);
  e = leseNachfass(datei).q1;
  assert.equal(e.absagegrund, 'woanders');
  assert.equal(e.wiedervorlage, '', 'geloescht als leerer Wert');
  assert.deepEqual(e.verlauf.map(x => [x.wer, x.status || null]), [['Ben', 'angerufen'], ['Lea', null], ['Ben', 'abgesagt'], ['Ben', null]]);
});

// --- API: Ansicht, Vertraulichkeit, Rollen -------------------------------------------------

const GEHEIMER_BETREFF = 'Streng vertraulich Rechtsstreit Vermieterin';

function ablage() {
  const ordner = path.join(PRIVAT_DIR, 'lexware-angebote');
  fs.rmSync(ordner, { recursive: true, force: true });
  fs.mkdirSync(ordner, { recursive: true });
  const angebote = [
    { id: 'w1', nummer: 'AG960', datum: tageVor(40), kunde: 'Testkunde Wartet', kontaktId: 'kw', betrag: 1290, waehrung: 'EUR' },
    { id: 'w2', nummer: 'AG961', datum: tageVor(20), kunde: 'Testkunde Verkauf', kontaktId: 'kv', betrag: 2500, waehrung: 'EUR' },
    { id: 'v1', nummer: 'AG962', datum: tageVor(30), kunde: 'Testkunde Variante', kontaktId: 'kx', betrag: 4000, waehrung: 'EUR' },
    { id: 't1', nummer: 'AG963', datum: tageVor(12), kunde: 'Testkunde Termin', kontaktId: 'kt', betrag: 3300, waehrung: 'EUR' },
    { id: 'n1', nummer: 'AG964', datum: tageVor(15), kunde: 'Testkunde Normal', kontaktId: 'kn', betrag: 9000, waehrung: 'EUR' },
  ];
  fs.writeFileSync(path.join(ordner, 'offen.json'), JSON.stringify({ version: 1, stand: JETZT.toISOString(), angebote,
    angenommen: [{ id: 'g1', nummer: 'AG959', datum: tageVor(28), kontaktId: 'kx' }], abschluss: { angenommen: 3, abgelehnt: 1, zeitraumTage: 365 } }));
  fs.writeFileSync(path.join(ordner, 'kontakte.json'), JSON.stringify({ kontakte: { kw: { emails: ['wartet@kunde.example'], telefone: [] }, kv: { emails: ['verkauf@kunde.example'], telefone: [] } } }));
  return ordner;
}

/** Fiktive Postfaecher und Kalender: kontakt@ liefert eine Kundenmail mit vertraulichem Betreff. */
const deps = (extra = {}) => ({
  ladenZugang: { host: 'imap.example', port: 993, benutzer: 'x', passwort: 'test-passwort' },
  hauptZugang: { benutzer: 'x', passwort: 'test-passwort' },
  kalenderIcs: ['https://kalender.example/test.ics'],
  holeIcs: async () => `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:1\r\nDTSTART;VALUE=DATE:20270104\r\nSUMMARY:AG963 · Testkunde Termin · Vinyl verlegen\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`,
  eingangLadenFn: async () => [{ von: 'verkauf@kunde.example', betreff: 'Frage zu AG961', am: am(1), postfach: 'verkauf@' }],
  gesendetLadenFn: async () => [{ an: ['verkauf@kunde.example'], betreff: 'Angebot AG961', am: am(3), bezug: [], automatisch: false }],
  kontaktMailsFn: async () => ({ eingang: [{ von: 'wartet@kunde.example', betreff: `AW: Angebot AG960 ${GEHEIMER_BETREFF}`, am: am(2), postfach: 'kontakt@' }], ausgang: [] }),
  ...extra,
});

test('Abgleich: speichert nur Zeitpunkte und Termin - kein Betreff, keine Adresse; Ausfall laesst den alten Stand stehen', async () => {
  const ordner = ablage();
  const api = createApi({ privatDirPath: PRIVAT_DIR, now: () => JETZT });
  const r = await api.lexwareAngeboteAbgleich({ deps: deps() });
  assert.deepEqual(r.fehler, []);
  const text = fs.readFileSync(path.join(ordner, 'abgleich.json'), 'utf8');
  assert.doesNotMatch(text, /Vermieterin|vertraulich|Frage zu|@kunde\.example|Testkunde/);
  const d = JSON.parse(text);
  assert.equal(d.mail.w1.kundePostfach, 'kontakt@');
  assert.equal(d.kalender.t1, '2027-01-04');
  // verkauf@ faellt aus: der alte Mailstand bleibt, der Fehler steht ohne Zugangsdaten drin.
  await api.lexwareAngeboteAbgleich({ deps: deps({ eingangLadenFn: async () => { throw new Error('Zeitlimit'); } }) });
  const d2 = JSON.parse(fs.readFileSync(path.join(ordner, 'abgleich.json'), 'utf8'));
  assert.deepEqual(d2.mail, d.mail);
  assert.deepEqual(d2.fehler, ['verkauf@: Zeitlimit']);
  assert.doesNotMatch(JSON.stringify(d2), /test-passwort/);
});

test('Ansicht: wartende Kunden oben, Variante und Termin ausgeblendet mit Grund, Lexware-Ablage unveraendert', async () => {
  const ordner = ablage();
  const api = createApi({ privatDirPath: PRIVAT_DIR, now: () => JETZT });
  await api.lexwareAngeboteAbgleich({ deps: deps() });
  const vorher = fs.readFileSync(path.join(ordner, 'offen.json'), 'utf8');
  const d = api.lexwareAngebote({ name: 'Chef', rolle: 'inhaber' });
  assert.deepEqual(d.vorgaenge.map(v => [v.nummer, v.stufe]), [['AG961', 'wartet_auf_uns'], ['AG960', 'wartet_auf_uns'], ['AG964', 'faellig']]);
  assert.deepEqual(d.ausgeblendet.map(x => [x.nummer, x.grund]).sort(), [['AG962', 'Variante AG959 angenommen'], ['AG963', 'Termin im Kalender am 04.01.2027']]);
  assert.equal(lexwareKennzahlen(d).offen, 3, 'Kennzahl zaehlt dieselbe Menge wie die Liste');
  assert.equal(d.vorgaenge.find(v => v.nummer === 'AG960').kundeQuelle, 'kontakt@', 'Inhaber sieht die Quelle');

  await api.lexwareAngebotSetzen({ id: 'n1', status: 'abgesagt', absagegrund: 'preis' }, { name: 'Ben', rolle: 'mitarbeiter' });
  await api.lexwareAngebotSetzen({ id: 'w1', status: 'angerufen' }, { name: 'Ben', rolle: 'mitarbeiter' });
  const neu = createApi({ privatDirPath: PRIVAT_DIR, now: () => JETZT }).lexwareAngebote({ name: 'Chef', rolle: 'inhaber' });
  assert.equal(neu.vorgaenge.find(v => v.nummer === 'AG960').stufe, 'wartet', 'nach dem Gespraech wartet er nicht mehr auf uns');
  assert.ok(neu.ausgeblendet.some(x => x.nummer === 'AG964' && x.grund === 'Abgesagt: zu teuer (Ben)'));
  assert.equal(fs.readFileSync(path.join(ordner, 'offen.json'), 'utf8'), vorher, 'Lexware-Ablage unveraendert');
});

async function ruf(benutzer, method = 'GET', body = null) {
  const { handleApi } = await import('../../../scripts/serve-dashboard.mjs');
  const res = { code: null, body: null, writeHead(c) { this.code = c; return this; }, end(b) { this.body = b; }, setHeader() {}, getHeader() { return null; } };
  const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, url: '/api/angebote/lexware', headers: { host: 'localhost:8001', 'content-type': 'application/json' } });
  await handleApi(req, res, '/api/angebote/lexware', benutzer);
  return { code: res.code, text: String(res.body || '') };
}

test('Rollen und kontakt@: Mitarbeiter und Notzugang erfahren nichts von eingehenden kontakt@-Mails, keine Quote; lesen 403', async () => {
  ablage();
  await createApi({ privatDirPath: PRIVAT_DIR, now: () => JETZT }).lexwareAngeboteAbgleich({ deps: deps() });
  for (const benutzer of [{ name: 'Ben', kuerzel: 'ben', rolle: 'mitarbeiter' }, null]) {
    const m = await ruf(benutzer);
    assert.equal(m.code, 200);
    assert.doesNotMatch(m.text, /kontakt@|Vermieterin|vertraulich|Frage zu AG961/);
    const md = JSON.parse(m.text);
    const w = md.vorgaenge.find(v => v.nummer === 'AG960');
    // Der Kunde schrieb nur an kontakt@: fuer den Laden ist das unsichtbar (kein Zeitpunkt, keine andere Stufe).
    assert.equal(w.stufe, 'faellig', benutzer?.rolle || 'Notzugang');
    assert.equal(w.kundeAm, null);
    assert.equal(w.kundeQuelle, null);
    assert.equal(md.vorgaenge.find(v => v.nummer === 'AG961').kundeQuelle, 'verkauf@', 'eigenes Postfach des Ladens darf genannt werden');
    assert.equal(md.vorgaenge.find(v => v.nummer === 'AG961').betrag, 2500, 'Mitarbeiter sehen den genauen Betrag');
    assert.equal(md.abschluss, null, `Abschlussquote nur Inhaber (${benutzer?.rolle || 'Notzugang'})`);
  }
  const md = JSON.parse((await ruf({ name: 'Ben', kuerzel: 'ben', rolle: 'mitarbeiter' })).text);
  assert.equal(md.abschluss, null, 'Abschlussquote nur Inhaber');
  const mp = await ruf({ name: 'Ben', kuerzel: 'ben', rolle: 'mitarbeiter' }, 'POST', { id: 'w2', wiedervorlage: '2027-01-05', zustaendig: 'Ben', notiz: 'Muster am Freitag' });
  assert.equal(mp.code, 200);
  const l = await ruf({ name: 'Lea', kuerzel: 'lea', rolle: 'lesen' }, 'POST', { id: 'w2', status: 'beauftragt' });
  assert.equal(l.code, 403);
  assert.equal(leseNachfass(path.join(PRIVAT_DIR, 'lexware-angebote', 'nachfass.json')).w2.status, undefined, '"lesen" hat nichts vermerkt');
  const i = JSON.parse((await ruf({ name: 'Chef', kuerzel: 'chef', rolle: 'inhaber' })).text);
  assert.deepEqual(i.abschluss, { angenommen: 3, abgelehnt: 1, zeitraumTage: 365 });
  assert.equal(i.vorgaenge.find(v => v.nummer === 'AG960').kundeQuelle, 'kontakt@');
  assert.equal(i.vorgaenge.find(v => v.nummer === 'AG961').zustaendig, 'Ben');
});

test('kontakt@-Antworten zaehlen fuer den Laden nur an Adressen mit Ladenpost-Beleg; Fehlertext verraet kontakt@ nicht', async () => {
  ablage();
  const api = createApi({ privatDirPath: PRIVAT_DIR, now: () => JETZT });
  // Kunde AG961 schrieb gestern an verkauf@, der Inhaber antwortete heute aus kontakt@.
  const mitAntwort = extra => deps({ kontaktMailsFn: async () => ({ eingang: [], ausgang: [{ an: ['verkauf@kunde.example', 'kollege@firma.example'], betreff: 'Re: AG961', am: am(0.5), postfach: 'kontakt@' }] }), ...extra });
  await api.lexwareAngeboteAbgleich({ deps: mitAntwort({ belegt: new Set() }) });
  const stufe = b => api.lexwareAngebote(b).vorgaenge.find(v => v.nummer === 'AG961').stufe;
  assert.equal(stufe({ name: 'Ben', rolle: 'mitarbeiter' }), 'wartet_auf_uns', 'ohne Beleg zaehlt die kontakt@-Antwort fuer den Laden nicht');
  assert.equal(stufe({ name: 'Chef', rolle: 'inhaber' }), 'faellig', 'der Inhaber sieht seine Antwort');
  await api.lexwareAngeboteAbgleich({ deps: mitAntwort({ belegt: new Set(['verkauf@kunde.example']) }) });
  assert.equal(stufe({ name: 'Ben', rolle: 'mitarbeiter' }), 'faellig', 'mit Beleg: dass und wann geantwortet wurde');
  // Nur kontakt@ faellt aus: der Laden sieht keinen Hinweis; faellt verkauf@ aus, einen allgemeinen Satz ohne Postfachnamen.
  await api.lexwareAngeboteAbgleich({ deps: deps({ kontaktMailsFn: async () => { throw new Error('Zeitlimit'); } }) });
  assert.deepEqual(api.lexwareAngebote({ name: 'Ben', rolle: 'mitarbeiter' }).abgleich.fehler, []);
  assert.deepEqual(api.lexwareAngebote({ name: 'Chef', rolle: 'inhaber' }).abgleich.fehler, ['kontakt@: Zeitlimit']);
  await api.lexwareAngeboteAbgleich({ deps: deps({ eingangLadenFn: async () => { throw new Error('Zeitlimit'); } }) });
  const f = api.lexwareAngebote(null).abgleich.fehler;
  assert.equal(f.length, 1);
  assert.doesNotMatch(f[0], /@|Zeitlimit/);
});

// --- Postfach nur lesend ------------------------------------------------------------------

test('verkauf@-Eingang: nur EXAMINE und BODY.PEEK, ohne Gesendet/Papierkorb/Entwuerfe/Spam', async () => {
  const LIST = ['* LIST (\\HasNoChildren) "/" "INBOX"', '* LIST (\\HasNoChildren \\Sent) "/" "Gesendete Objekte"', '* LIST (\\HasNoChildren \\Trash) "/" "Papierkorb"',
    '* LIST (\\HasNoChildren) "/" "02 Anfragen"', '* LIST (\\HasNoChildren \\Drafts) "/" "Entw&APw-rfe"', '* LIST (\\HasNoChildren \\Junk) "/" "Spam"', '* LIST (\\HasNoChildren) "/" "Archives/2026"'];
  assert.deepEqual(eingangsOrdner(LIST), ['INBOX', '02 Anfragen', 'Archives/2026']);
  const befehle = [];
  const verbindeFn = async () => ({ schliessen: async () => {}, befehl: async (text) => {
    befehle.push(text);
    const ok = { status: 'OK', text: '', zeilen: [], eintraege: [] };
    if (text.startsWith('LIST')) return { ...ok, zeilen: LIST };
    if (text.startsWith('EXAMINE')) return { ...ok, text: '[READ-ONLY] ok' };
    if (text.startsWith('UID SEARCH')) return { ...ok, zeilen: ['* SEARCH 4'] };
    if (text.startsWith('UID FETCH')) return { ...ok, eintraege: [{ aussen: '* 1 FETCH (UID 4 INTERNALDATE "22-Dec-2026 10:30:00 +0100" BODY[HEADER.FIELDS (FROM)] {})', literale: [Buffer.from('From: Test <kunde@kunde.example>\r\nSubject: Re: Angebot AG960\r\n\r\n')] }] };
    return ok;
  } });
  const mails = await eingangLaden({ host: 'imap.example', port: 993, benutzer: 'x', passwort: 'test-passwort' }, am(30), verbindeFn);
  assert.equal(mails.length, 3);
  assert.equal(mails[0].von, 'kunde@kunde.example');
  assert.equal(befehle.filter(b => b.startsWith('EXAMINE')).length, 3);
  assert.equal(befehle.some(b => /^(SELECT|UID STORE|STORE|COPY|MOVE|EXPUNGE|APPEND)\b|BODY\[/.test(b)), false);
  await assert.rejects(eingangLaden({ host: 'x', port: 993, benutzer: 'x', passwort: 'test-passwort' }, am(30), async () => ({ schliessen: async () => {}, befehl: async t => ({ status: 'OK', text: t.startsWith('EXAMINE') ? '[READ-WRITE]' : '', zeilen: t.startsWith('LIST') ? LIST : [], eintraege: [] }) })), /schreibgesch/);
});

test('Schalter: beide Hintergrund-Abgleiche laufen im Dienst erst, wenn sie eingeschaltet sind (Standard aus)', async () => {
  const ordner = ablage();
  const api = createApi({ privatDirPath: PRIVAT_DIR, now: () => JETZT });
  assert.deepEqual(await api.lexwareAngeboteAbgleichImDienst(), { aus: true });
  assert.deepEqual(await api.serviceStatusAbgleichImDienst(), { aus: true });
  assert.equal(fs.existsSync(path.join(ordner, 'abgleich.json')), false, 'ohne Schalter liest der Dienst kein Postfach');
  fs.writeFileSync(path.join(ordner, 'einstellungen.json'), '{ kaputt');
  assert.deepEqual(await api.lexwareAngeboteAbgleichImDienst(), { aus: true }, 'unlesbar = aus');
  fs.writeFileSync(path.join(ordner, 'einstellungen.json'), JSON.stringify({ angeboteAbgleich: true }));
  const r = await api.lexwareAngeboteAbgleichImDienst();
  assert.equal(r.aus, undefined);
  assert.equal(fs.existsSync(path.join(ordner, 'abgleich.json')), true);
  assert.deepEqual(await api.serviceStatusAbgleichImDienst(), { aus: true }, 'jeder Schalter einzeln');
  // Der Dienst startet nur die Varianten mit Schalter.
  const server = fs.readFileSync(new URL('../../../scripts/serve-dashboard.mjs', import.meta.url), 'utf8');
  assert.match(server, /api\.serviceStatusAbgleichImDienst\(\)/);
  assert.match(server, /api\.lexwareAngeboteAbgleichImDienst\(\)/);
  assert.doesNotMatch(server, /api\.(serviceStatusAbgleich|lexwareAngeboteAbgleich)\(\)/);
});

test('Sicherung: der ganze Ordner lexware-angebote (Vermerke, Abgleich) ist im Tagesarchiv', () => {
  assert.ok(SICHERUNGSPFADE.includes('lexware-angebote'));
});

// --- Befunde der Pruefung vom 23.12. (je Punkt ein Test, erfundene Daten) -----------------

test('P2-1: ein altes "Abgesagt" versteckt kein neueres Angebot desselben Kunden', () => {
  const alt = z('51', 'kp1', 90, 2400, { vermerk: { status: 'abgesagt', absagegrund: 'preis', aktualisiertAm: isoVor(60), abgesagtAm: isoVor(60) } });
  const neu = z('52', 'kp1', 10, 8000);
  const [v] = nachfassVorgaenge([alt, neu], JETZT);
  assert.notEqual(v.stufe, 'abgeschlossen', 'neues Angebot nach der Absage muss sichtbar sein');
  assert.equal(v.nummer, 'AG952');
  assert.equal(v.status, 'offen');
  // Ohne neueres Angebot bleibt die Absage bestehen.
  const [w] = nachfassVorgaenge([alt], JETZT);
  assert.equal(w.stufe, 'abgeschlossen');
});

test('P2-2: schreibt der Kunde nach Abschluss oder Termin, ist er wieder oben (Kunde hat geschrieben schlaegt Ausblenden)', async () => {
  // Kein Interesse vor 5 Tagen, Kundenmail gestern -> wartet auf uns; Mail vor dem Vermerk -> bleibt abgeschlossen.
  const ki = { status: 'kein_interesse', aktualisiertAm: isoVor(5), kein_interesseAm: isoVor(5) };
  const [v] = nachfassVorgaenge([z('53', 'kp2', 30, 1800, { vermerk: ki, kundeAm: isoVor(1) })], JETZT);
  assert.equal(v.stufe, 'wartet_auf_uns');
  const [w] = nachfassVorgaenge([z('54', 'kp3', 30, 1800, { vermerk: ki, kundeAm: isoVor(8) })], JETZT);
  assert.equal(w.stufe, 'abgeschlossen');
  // Termin am 04.01. im Kalender, Kunde schreibt gestern an verkauf@: nicht ausgeblendet, Grund als Hinweis.
  const ordner = ablage();
  fs.writeFileSync(path.join(ordner, 'kontakte.json'), JSON.stringify({ kontakte: { kt: { emails: ['termin@kunde.example'], telefone: [] } } }));
  const api = createApi({ privatDirPath: PRIVAT_DIR, now: () => JETZT });
  await api.lexwareAngeboteAbgleich({ deps: deps({ eingangLadenFn: async () => [{ von: 'termin@kunde.example', betreff: 'Frage zu AG963', am: am(1), postfach: 'verkauf@' }] }) });
  const d = api.lexwareAngebote({ name: 'Ben', rolle: 'mitarbeiter' });
  const t = d.vorgaenge.find(x => x.nummer === 'AG963');
  assert.ok(t, 'AG963 bleibt in der Liste');
  assert.equal(t.stufe, 'wartet_auf_uns');
  assert.equal(t.hinweis, 'Termin im Kalender am 04.01.2027');
  assert.ok(!d.ausgeblendet.some(x => x.nummer === 'AG963'));
});

test('P2-3: ein altes Formular loescht weder Notiz noch Zustaendigen des Kollegen; der Verlauf behaelt den Text', async () => {
  const { geaenderteFelder } = await import('../lib/angebote-nachfassen.mjs');
  assert.equal(typeof geaenderteFelder, 'function', 'Hilfsfunktion fuer geaenderte Felder fehlt');
  const datei = path.join(PRIVAT_DIR, 'p23-nachfass.json');
  fs.rmSync(datei, { force: true });
  const gr = Object.keys(ABSAGE_GRUENDE);
  // Lea oeffnet das Formular (alles leer), Ben speichert in der Zwischenzeit Notiz und Zustaendig.
  const leaVorher = { notiz: '', wiedervorlage: '', zustaendig: '' };
  setzeNachfassVermerk(datei, { id: 'q9', actor: 'Ben', notiz: 'Will Muster in Grau', zustaendig: 'Ben', jetzt: JETZT }, NACHFASS_STATUS, gr);
  // Lea traegt nur die Wiedervorlage ein; ihr Formular haelt fuer Notiz/Zustaendig noch die leeren Werte.
  const neu = geaenderteFelder({ notiz: '', wiedervorlage: '2027-01-08', zustaendig: '' }, leaVorher);
  assert.deepEqual(neu, { wiedervorlage: '2027-01-08' });
  setzeNachfassVermerk(datei, { id: 'q9', actor: 'Lea', ...neu, jetzt: new Date(JETZT.getTime() + 60_000) }, NACHFASS_STATUS, gr);
  const e = leseNachfass(datei).q9;
  assert.equal(e.notiz, 'Will Muster in Grau');
  assert.equal(e.zustaendig, 'Ben');
  assert.equal(e.wiedervorlage, '2027-01-08');
  assert.equal(e.verlauf[0].notiz, 'Will Muster in Grau', 'Verlauf behaelt den Text der Notiz');
  assert.deepEqual(geaenderteFelder({ notiz: 'x ', wiedervorlage: '', zustaendig: 'Ben' }, { notiz: 'x', wiedervorlage: '', zustaendig: 'Ben' }), {}, 'nichts geaendert');
});

test('P2-4: interne Weiterleitung ist keine Antwort an den Kunden, Lieferantenmail mit der Nummer keine Kundenmail', () => {
  const angebote = [
    { id: 'p1', nummer: 'AG971', datum: tageVor(20), kontaktId: 'kb' }, // Kundenadresse bekannt
    { id: 'p2', nummer: 'AG972', datum: tageVor(20), kontaktId: 'ku' }, // keine Adresse hinterlegt
  ];
  const kontakte = { kb: { emails: ['kunde@familie.example'] } };
  const s = mailStand({ angebote, kontakte, lieferanten: ['lieferant-c.example'],
    eingang: [
      { von: 'auftrag@lieferant-c.example', betreff: 'AB zu AG972', am: am(2), postfach: 'verkauf@' },
      { von: 'fremder@irgendwo.example', betreff: 'AW: AG971', am: am(2), postfach: 'verkauf@' },
    ],
    ausgang: [
      { an: ['kollegin@teppich-paradies.net'], betreff: 'WG: Angebot AG971', am: am(1), postfach: 'verkauf@' },
      { an: ['bestellung@lieferant-c.example'], betreff: 'Bestellung zu AG972', am: am(1), postfach: 'verkauf@' },
    ] });
  // Fremder Absender mit Nummer zaehlt seit PR 3528 (P2-1) als Antwort; die Weiterleitung an die Kollegin beantwortet nichts.
  assert.equal(s.p1.kundeAm, new Date(am(2)).toISOString());
  assert.equal(s.p1.wirAm, undefined, 'Weiterleitung an Kollegin zaehlt nicht');
  assert.equal(s.p2, undefined, 'Lieferant schreibt bzw. bekommt die Nummer: weder Kunde noch Antwort');
  // Gegenprobe: der Kunde selbst und unbekannter Kunde ohne hinterlegte Adresse zaehlen weiter.
  const t = mailStand({ angebote, kontakte, lieferanten: ['lieferant-c.example'],
    eingang: [{ von: 'kunde@familie.example', betreff: 'AW: AG971', am: am(2), postfach: 'verkauf@' }, { von: 'neu@privat.example', betreff: 'Frage AG972', am: am(2), postfach: 'verkauf@' }],
    ausgang: [{ an: ['kunde@familie.example', 'kollegin@teppich-paradies.net'], betreff: 'AG971', am: am(1), postfach: 'verkauf@' }] });
  assert.equal(t.p1.kundeAm, new Date(am(2)).toISOString());
  assert.equal(t.p1.wirAm, new Date(am(1)).toISOString());
  assert.equal(t.p2.kundeAm, new Date(am(2)).toISOString());
});

test('P2-6: Rueckruf, Nachfassen, Anruf, Ausmessen, Absage und Storno im Kalender sind kein Auftrag', () => {
  const angebote = [{ id: 'c1', nummer: 'AG981', datum: tageVor(20) }];
  for (const summary of ['Rückruf AG981', 'Angebot AG981 nachfassen', 'Anruf Testkunde AG981', 'Ausmessen AG981', 'AG981 Absage Kunde', 'AG981 storniert', 'Rueckruf AG981']) {
    assert.deepEqual(kalenderStand(angebote, [{ start: '2027-01-04', summary }]), {}, summary);
  }
  assert.deepEqual(kalenderStand(angebote, [{ start: '2027-01-04', summary: 'AG981 · Testkunde · Teppich verlegen' }]), { c1: '2027-01-04' });
});

test('P3: erreichte Wiedervorlage ist nach "Gesprochen" erledigt; vorher gesetzter Status haelt sie nicht auf', async () => {
  const wv = tageVor(2);
  // Wiedervorlage vor 2 Tagen erreicht, heute "Gesprochen" vermerkt -> nicht mehr faellig.
  const nach = nachfassStufe({ alterTage: 20, datum: tageVor(20), vermerk: { status: 'angerufen', aktualisiertAm: isoVor(0), angerufenAm: isoVor(0), wiedervorlage: wv }, jetzt: JETZT });
  assert.equal(nach, 'wartet');
  // "Meldet sich" mit Wiedervorlage in der Zukunft gesetzt -> bis dahin Ruhe, ab dem Tag faellig.
  const vorher = { status: 'meldet_sich', aktualisiertAm: isoVor(10), wiedervorlage: wv };
  assert.equal(nachfassStufe({ alterTage: 20, datum: tageVor(20), vermerk: vorher, jetzt: JETZT }), 'faellig');
});

test('P3: "Urlaub" im Betreff ist keine Automatik; automatische Mail im Ausgang zaehlt nicht als Antwort', () => {
  assert.equal(istAutomatik({ betreff: 'Re: Angebot AG902 nach unserem Urlaub' }), false);
  assert.equal(istAutomatik({ betreff: 'Abwesenheitsnotiz: Urlaub' }), true);
  const s = mailStand({ angebote: ANGEBOTE, kontakte: KONTAKTE,
    eingang: [{ von: 'zwei@kunde.example', betreff: 'Re: Angebot AG902 nach unserem Urlaub', am: am(2), postfach: 'verkauf@' }],
    ausgang: [{ an: ['zwei@kunde.example'], betreff: 'Automatische Antwort: AG902', am: am(1), automatisch: true, postfach: 'verkauf@' }] });
  assert.equal(s.a2.kundeAm, new Date(am(2)).toISOString(), 'echte Kundenmail zaehlt');
  assert.equal(s.a2.wirAm, undefined, 'unsere Automatik ist keine Antwort');
});

test('P3: kontakt@-Suche nur in Eingang (ohne Gesendet/Spam/Papierkorb/Chats) und Gesendet, Kopfzeilen nur lesend', async () => {
  const abfragen = [];
  const sitzung = {
    suche: async (q) => { abfragen.push(q); return [7]; },
    kopf: async () => Buffer.from('From: zwei@kunde.example\r\nTo: zwei@kunde.example\r\nSubject: AW: AG902\r\nDate: Mon, 21 Dec 2026 10:00:00 +0100\r\nAuto-Submitted: auto-replied\r\n\r\n'),
  };
  const r = await kontaktMails({ benutzer: 'x' }, { nummern: ['AG902'], adressen: ['zwei@kunde.example'], tage: 30, mitNurLesenFn: async (_z, fn) => fn(sitzung) });
  assert.ok(abfragen.some(q => q.startsWith('-in:sent -in:spam -in:trash -in:chats newer_than:30d {') && q.includes('subject:"AG902"') && q.includes('subject:"AG 902"') && q.includes('from:zwei@kunde.example')));
  assert.ok(abfragen.some(q => q.startsWith('in:sent newer_than:30d {') && q.includes('to:zwei@kunde.example')));
  assert.equal(abfragen.length, 2);
  assert.equal(r.eingang[0].automatisch, true);
  assert.equal(r.ausgang[0].automatisch, true, 'automatische Mail im Ausgang ist markiert');
});

test('P3: faellt ein Postfach aus, zeigt die Ansicht "Stand von"; fuer den Laden hinterlaesst ein kontakt@-Ausfall keine Spur', async () => {
  const { mailStandAlt } = await import('../lib/angebote-nachfassen.mjs');
  assert.equal(typeof mailStandAlt, 'function');
  assert.equal(mailStandAlt({ stand: isoVor(0), mailAm: isoVor(1) }), isoVor(1));
  assert.equal(mailStandAlt({ stand: isoVor(0), mailAm: isoVor(0) }), null);
  ablage();
  const api = createApi({ privatDirPath: PRIVAT_DIR, now: () => JETZT });
  await api.lexwareAngeboteAbgleich({ deps: deps() });
  const spaeter = createApi({ privatDirPath: PRIVAT_DIR, now: () => new Date(JETZT.getTime() + 3 * 3600_000) });
  await spaeter.lexwareAngeboteAbgleich({ deps: deps({ kontaktMailsFn: async () => { throw new Error('Zeitlimit'); } }) });
  const chef = spaeter.lexwareAngebote({ name: 'Chef', rolle: 'inhaber' }).abgleich;
  const ben = spaeter.lexwareAngebote({ name: 'Ben', rolle: 'mitarbeiter' }).abgleich;
  assert.equal(mailStandAlt(chef), JETZT.toISOString(), 'Inhaber: Stand von vor drei Stunden');
  assert.equal(mailStandAlt(ben), null, 'Laden: verkauf@ ist frisch, kein Hinweis auf kontakt@');
  assert.deepEqual(ben.fehler, []);
});

// --- Zweite Pruefung vom 23.12. --------------------------------------------------------------

test('R2-1: Laden liest "bitte pruefen, ob schon geantwortet wurde", der Inhaber die genaue Aussage', async () => {
  const { wartetText } = await import('../lib/angebote-nachfassen.mjs');
  assert.equal(typeof wartetText, 'function');
  const v = { kundeAm: '2026-12-22T09:00:00Z', kundeQuelle: 'kontakt@' };
  const laden = wartetText({ ...v, kundeQuelle: null });
  assert.match(laden, /aus verkauf@ keine Antwort/);
  assert.match(laden, /prüfen, ob schon jemand geantwortet hat/);
  assert.doesNotMatch(laden, /Bitte antworten|kontakt@|nichts von uns/);
  assert.equal(wartetText(v, { inhaber: true }), 'Kunde hat am 22.12. geschrieben (kontakt@) – seitdem kam nichts von uns. Bitte antworten.');
});

test('R2-2: Absage und neues Angebot am selben Tag - das neue ist sichtbar; "vorher anrufen" im Montagetermin ist ein Auftrag', () => {
  const heute = isoVor(0);
  const alt = z('55', 'kp5', 0, 2400, { nummer: 'AG9055', vermerk: { orderId: '55', status: 'abgesagt', absagegrund: 'preis', aktualisiertAm: heute, abgesagtAm: heute } });
  const neu = z('56', 'kp5', 0, 1900, { nummer: 'AG9056' });
  const [v] = nachfassVorgaenge([alt, neu], JETZT);
  assert.notEqual(v.stufe, 'abgeschlossen', 'neues Angebot vom selben Tag mit hoeherer Nummer bleibt sichtbar');
  assert.equal(nachfassVorgaenge([alt], JETZT)[0].stufe, 'abgeschlossen', 'ohne neues Angebot bleibt die Absage');
  const angebote = [{ id: 'c2', nummer: 'AG982', datum: tageVor(20) }];
  assert.deepEqual(kalenderStand(angebote, [{ start: '2027-01-04', summary: 'AG982 Teppich verlegen, bitte vorher anrufen' }]), { c2: '2027-01-04' });
  assert.deepEqual(kalenderStand(angebote, [{ start: '2027-01-04', summary: 'Anruf AG982' }]), {});
});

test('R2-3: Privat-Mailanbieter gelten nie als gleiche Firmendomain', () => {
  const angebote = [{ id: 'f1', nummer: 'AG991', datum: tageVor(20), kontaktId: 'kf' }];
  for (const dom of ['vodafone.de', 'kabelmail.de', 'proton.me', 'ymail.com', 't-online.de', 'web.de', 'gmx.net', 'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.de', 'icloud.com', 'me.com', 'yahoo.de', 'freenet.de', 'arcor.de', 'posteo.de', 'mailbox.org', 'aol.com']) {
    const s = mailStand({ angebote, kontakte: { kf: { emails: [`kunde@${dom}`] } },
      ausgang: [{ an: [`fremder@${dom}`], betreff: 'AW: AG991', am: am(2), postfach: 'verkauf@' }] });
    assert.equal(s.f1, undefined, dom);
  }
  const firma = mailStand({ angebote, kontakte: { kf: { emails: ['chef@baufirma.example'] } },
    ausgang: [{ an: ['buero@baufirma.example'], betreff: 'AW: AG991', am: am(2), postfach: 'verkauf@' }] });
  assert.equal(firma.f1.wirAm, new Date(am(2)).toISOString(), 'echte Firmendomain zaehlt');
});

test('R2-4: Angebot mit Termin und neuer Kundenmail ist nach "Gesprochen" wieder ausgeblendet', async () => {
  const ordner = ablage();
  fs.writeFileSync(path.join(ordner, 'kontakte.json'), JSON.stringify({ kontakte: { kt: { emails: ['termin@kunde.example'], telefone: [] } } }));
  const api = createApi({ privatDirPath: PRIVAT_DIR, now: () => JETZT });
  await api.lexwareAngeboteAbgleich({ deps: deps({ eingangLadenFn: async () => [{ von: 'termin@kunde.example', betreff: 'Frage zu AG963', am: am(1), postfach: 'verkauf@' }] }) });
  assert.ok(api.lexwareAngebote({ name: 'Ben', rolle: 'mitarbeiter' }).vorgaenge.some(x => x.nummer === 'AG963'));
  await api.lexwareAngebotSetzen({ id: 't1', status: 'angerufen' }, { name: 'Ben', rolle: 'mitarbeiter' });
  const d = createApi({ privatDirPath: PRIVAT_DIR, now: () => JETZT }).lexwareAngebote({ name: 'Ben', rolle: 'mitarbeiter' });
  assert.ok(!d.vorgaenge.some(x => x.nummer === 'AG963'), 'nach dem Gespraech nicht mehr in der Liste');
  assert.ok(d.ausgeblendet.some(x => x.nummer === 'AG963' && x.grund === 'Termin im Kalender am 04.01.2027'));
});
