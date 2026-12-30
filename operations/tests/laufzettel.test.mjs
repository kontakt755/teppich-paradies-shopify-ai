import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  agNummern, abArt, leseIcs, kalenderAuftraege, terminName, terminOrt, ordneZu, ordnerName, zettelDaten, zettelMail,
  nameWoerter, kommissionAusText, dropboxArg, laufzettelLauf, einstellungenPfad, registerPfad, belegePfad, terminText,
} from '../lib/laufzettel.mjs';

const JETZT = new Date('2026-12-08T09:00:00Z'); // Dienstag

const ICS = [
  'BEGIN:VCALENDAR',
  'BEGIN:VEVENT', 'UID:a1', 'DTSTART:20261217T064500Z', 'SUMMARY:AG901 · Beispiel · PVC verlegen',
  'LOCATION:Muster-Beispiel-Str. 5\\, 16515 Oranienburg\\, EG rechts', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:a2', 'DTSTART:20261216T110000Z', 'SUMMARY:AG 902 Oranienburg PVC verlegen',
  'DESCRIPTION:L-1001 / AG902\\nKundin: Frau Platzhalter\\nTelefon: 0162', 'LOCATION:Musterstraße 19\\, 16515 Oranienburg', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:a3', 'DTSTART;VALUE=DATE:20270115', 'SUMMARY:AG500 · Weit · Laminat', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:a4', 'DTSTART;VALUE=DATE:20261214', 'SUMMARY:HV · Beispielallee 4 · Endschliff', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:a7', 'DTSTART:20261210T050000Z', 'SUMMARY:Büro · AG902 Dämmung bestellen', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:a6', 'DTSTART:20261208T130000Z', 'SUMMARY:AG300 · Heute · Teppich', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:a5', 'DTSTART:20261216T090000Z', 'RRULE:FREQ=WEEKLY', 'SUMMARY:AG999 Serie', 'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

test('AG-Nummern in allen Schreibweisen, ohne Doppelte', () => {
  assert.deepEqual(agNummern('AG902, AG 902 und AG-0905 / ag: 904'), ['AG902', 'AG905', 'AG904']);
  assert.deepEqual(agNummern('Tagung AGB 12345 Rechnung'), []);
});

test('AB-Einordnung: Shop, Muster, Kandidat', () => {
  assert.equal(abArt({ art: 'ab', betreff: 'Auftr.-Best. KD050/0001 #1001 - KOM. TESTKUNDE', refs: { betreffNummern: ['#1001'] } }), 'shop');
  assert.equal(abArt({ art: 'ab', betreff: 'Auftrag_1', refs: { pdfNummern: ['#1002'] } }), 'shop');
  assert.equal(abArt({ art: 'ab', betreff: 'Handmuster Kollektion' }), 'muster');
  assert.equal(abArt({ art: 'ab', betreff: 'Ihre Auftragsbestätigung AT1000001 Herr K. Testname', refs: { kommission: 'Herr K. Testname' } }), 'kandidat');
  assert.equal(abArt({ art: 'lieferschein' }), 'keine-ab');
});

test('iCal: Zeiten in Berliner Zeit, Serien und Termine ohne AG raus', () => {
  const t = leseIcs(ICS);
  assert.equal(t.length, 6);
  const a = kalenderAuftraege(t, { heute: '2026-12-08' });
  assert.deepEqual(a.map(x => x.nr), ['AG300', 'AG902', 'AG901', 'AG500']);
  const beispiel = a.find(x => x.nr === 'AG901');
  assert.equal(beispiel.name, 'Beispiel'); assert.equal(beispiel.zeit, '07:45'); assert.equal(beispiel.ort, 'Oranienburg');
  assert.equal(a.find(x => x.nr === 'AG902').name, 'Platzhalter');
  assert.equal(a.find(x => x.nr === 'AG902').start.slice(0, 10), '2026-12-16'); // Bueroerinnerung zaehlt nicht
  assert.equal(terminText('2026-12-17', '07:45'), 'Do 17.12. 07:45');
});

test('Name und Ort aus Terminen', () => {
  assert.equal(terminName({ summary: 'AG904 · Testfrau · Treppe verlegen' }), 'Testfrau');
  assert.equal(terminName({ summary: 'X', description: 'Kunde laut exakt passendem Angebot: Beispiel; Kundennummer 10001.' }), 'Beispiel');
  assert.equal(terminOrt({ location: 'Musterstraße 21a, 12345 Berlin' }), 'Berlin');
});

test('Zuordnung: AG-Nummer schlaegt Name, Name nur eindeutig', () => {
  const auftraege = [{ nr: 'AG901', name: 'Beispiel' }, { nr: 'AG902', name: 'Platzhalter' }, { nr: 'AG903', name: 'Platzhalter-Weber' }];
  assert.deepEqual(ordneZu({ beleg: { betreff: 'AB 123 Kom. AG901' }, auftraege }), { nr: 'AG901', quelle: 'ag-nummer' });
  assert.equal(ordneZu({ beleg: { betreff: 'AB', refs: { kommission: 'Frau Beispiel' } }, auftraege }).nr, 'AG901');
  assert.equal(ordneZu({ beleg: { betreff: 'AB' }, pdfText: 'Kommission: BEISPIEL\nMenge 3', auftraege }).nr, 'AG901');
  assert.equal(ordneZu({ beleg: { betreff: 'AB', refs: { kommission: 'Platzhalter' } }, auftraege }).grund, 'Name mehrdeutig');
  assert.equal(ordneZu({ beleg: { betreff: 'AB', refs: { kommission: 'tel. H. Testname' } }, auftraege }).grund, 'Name nicht im Kalender');
  assert.equal(ordneZu({ beleg: { betreff: 'NADELVLIES ROT' }, auftraege }).grund, 'kein Name');
  assert.deepEqual(nameWoerter('Herr K. Testname, Kommission Teppich Paradies'), ['testname']);
  assert.deepEqual(kommissionAusText('Ihre Referenz: Müsterling Bad\nKOM. TESTKUNDE'), ['Müsterling Bad', 'TESTKUNDE']);
});

test('Ordnername, Zettel und Mail', () => {
  assert.equal(ordnerName('AG902', 'Frau Platzhalter/Weber'), 'AG902 Platzhalter Weber');
  const a = { nr: 'AG901', name: 'Beispiel', ort: 'Oranienburg', arbeit: 'PVC verlegen', start: '2026-12-17', zeit: '07:45', url: 'u', anlass: 'ab' };
  assert.deepEqual(zettelDaten(a), { nr: 'AG901', kunde: 'Beispiel, Oranienburg – PVC verlegen', termin: 'Do 17.12. 07:45', url: 'u' });
  const m = zettelMail(a);
  assert.equal(m.betreff, '[LAUFZETTEL] AG901 · Beispiel · Do 17.12. 07:45');
  assert.match(m.text, /Auftragsbestätigung/);
  assert.equal(dropboxArg({ path: '/Aufträge' }), '{"path":"/Auftr\\u00e4ge"}');
});

function privatMit({ einst, belege = {}, register = null }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laufzettel-'));
  fs.mkdirSync(path.dirname(einstellungenPfad(dir)), { recursive: true });
  fs.writeFileSync(einstellungenPfad(dir), JSON.stringify(einst));
  fs.mkdirSync(path.dirname(belegePfad(dir)), { recursive: true });
  fs.writeFileSync(belegePfad(dir), JSON.stringify({ belege }));
  if (register) fs.writeFileSync(registerPfad(dir), JSON.stringify(register));
  return dir;
}

function deps(log) {
  return {
    holeIcs: async () => ICS,
    holePdfTexte: async bs => Object.fromEntries(bs.map(b => [b.id, [b.id === 'b2' ? 'Kommission: Beispiel' : '']])),
    dropbox: {
      ordner: async p => { log.push(`ordner ${p}`); },
      dateianfrage: async (t, z) => { log.push(`anfrage ${z}`); return `https://x/${encodeURIComponent(z)}`; },
      hochladen: async p => { log.push(`upload ${p}`); },
    },
    erzeugePdf: async (d, ziel) => { fs.mkdirSync(path.dirname(ziel), { recursive: true }); fs.writeFileSync(ziel, `PDF ${d.nr} ${d.url}`); log.push(`pdf ${d.nr}`); },
    senden: async m => { for (const a of m.anhaenge || []) assert.match(a.name, /^[A-Za-z0-9._-]{1,100}$/); log.push(`mail ${m.betreff}`); }, // Dateiname wie smtp.mjs verlangt
  };
}

const BELEGE = {
  b1: { id: 'b1', art: 'ab', datum: '2026-12-08T08:00:00Z', aufgenommenAm: '2026-12-08T08:00:00Z', betreff: 'Auftr.-Best. #1003', refs: { betreffNummern: ['#1003'] } },
  b2: { id: 'b2', art: 'ab', datum: '2026-12-08T08:00:00Z', aufgenommenAm: '2026-12-08T08:00:00Z', betreff: 'Auftrag_1000002', refs: {} },
  b3: { id: 'b3', art: 'ab', datum: '2026-12-08T08:00:00Z', aufgenommenAm: '2026-12-08T08:00:00Z', betreff: 'NADELVLIES ROT', refs: {} },
};

test('Schalter aus: nur vorbereiten, nichts nach aussen', async () => {
  const dir = privatMit({ einst: { kalenderIcs: ['k'], ab: '2026-12-01' }, belege: BELEGE });
  const log = [];
  const r = await laufzettelLauf({ dir, jetzt: JETZT, deps: deps(log) });
  assert.equal(r.aktiv, false);
  assert.deepEqual(log, []);
  assert.match(r.meldung, /vorbereitet/);
});

test('Lauf: AB per Name zugeordnet, Kalender-Auffang, Shop raus, nie doppelt', async () => {
  const dir = privatMit({ einst: { aktiv: true, kalenderIcs: ['k'], ab: '2026-12-01', vorlaufTage: 10 }, belege: BELEGE });
  const log = [];
  const r = await laufzettelLauf({ dir, jetzt: JETZT, deps: deps(log) });
  assert.deepEqual(r.neu.sort(), ['AG901', 'AG902']); // AG901 aus AB (Name Beispiel im PDF), AG902 aus Kalender; AG500 erst 2027, AG300 heute (zu spaet)
  assert.ok(log.includes('anfrage /Aufträge/2026/AG901 Beispiel'));
  assert.ok(log.some(l => l.startsWith('mail [LAUFZETTEL] AG901 · Beispiel')));
  assert.ok(log.includes('upload /Aufträge/2026/AG901 Beispiel/Laufzettel AG901.pdf'));
  const reg = JSON.parse(fs.readFileSync(registerPfad(dir), 'utf8'));
  assert.equal(reg.belege.b1.ergebnis, 'shop');
  assert.equal(reg.belege.b2.nr, 'AG901');
  assert.equal(reg.belege.b3.ergebnis, 'offen');
  assert.equal(reg.auftraege.AG901.status, 'gesendet');
  assert.equal(reg.auftraege.AG901.anlass, 'ab');
  const log2 = [];
  const r2 = await laufzettelLauf({ dir, jetzt: JETZT, deps: deps(log2) });
  assert.deepEqual(r2.neu, []);
  assert.deepEqual(log2, []);
});

test('Mailfehler: Status unklar, kein zweiter Versuch', async () => {
  const dir = privatMit({ einst: { aktiv: true, kalenderIcs: ['k'], ab: '2026-12-01' } });
  const d = deps([]); d.senden = async () => { throw new Error('SMTP weg'); };
  await laufzettelLauf({ dir, jetzt: JETZT, deps: d });
  const reg = JSON.parse(fs.readFileSync(registerPfad(dir), 'utf8'));
  assert.equal(reg.auftraege.AG901.status, 'unklar');
  const log = [];
  await laufzettelLauf({ dir, jetzt: JETZT, deps: deps(log) });
  assert.ok(!log.some(l => l.includes('AG901')));
});

test('Dropbox-Fehler: nichts im Register, naechster Lauf versucht erneut', async () => {
  const dir = privatMit({ einst: { aktiv: true, kalenderIcs: ['k'], ab: '2026-12-01' } });
  const d = deps([]); d.dropbox.dateianfrage = async () => { throw new Error('401'); };
  const r = await laufzettelLauf({ dir, jetzt: JETZT, deps: d });
  assert.ok(r.fehler.length);
  const reg = JSON.parse(fs.readFileSync(registerPfad(dir), 'utf8'));
  assert.equal(reg.auftraege.AG901, undefined);
});

test('Dropbox-Fehler beim AB-Zettel: naechster Lauf holt ihn mit Anlass ab nach', async () => {
  // vorlaufTage 5: der Kalenderweg greift fuer AG901 (17.12.) noch nicht, nur die AB kann den Zettel ausloesen.
  const dir = privatMit({ einst: { aktiv: true, kalenderIcs: ['k'], ab: '2026-12-01', vorlaufTage: 5 }, belege: { b2: BELEGE.b2 } });
  const d = deps([]); d.dropbox.dateianfrage = async () => { throw new Error('503'); };
  const r1 = await laufzettelLauf({ dir, jetzt: JETZT, deps: d });
  assert.ok(r1.fehler.some(f => f.startsWith('AG901')));
  let reg = JSON.parse(fs.readFileSync(registerPfad(dir), 'utf8'));
  assert.equal(reg.belege.b2.nr, 'AG901');
  assert.equal(reg.auftraege.AG901, undefined);

  const log = [];
  const r2 = await laufzettelLauf({ dir, jetzt: new Date('2026-12-08T10:00:00Z'), deps: deps(log) });
  assert.deepEqual(r2.neu, ['AG901']);
  assert.ok(log.includes('ordner /Aufträge/2026/AG901 Beispiel'));
  assert.ok(log.some(l => l.startsWith('mail [LAUFZETTEL] AG901 · Beispiel')));
  reg = JSON.parse(fs.readFileSync(registerPfad(dir), 'utf8'));
  assert.equal(reg.auftraege.AG901.status, 'gesendet');
  assert.equal(reg.auftraege.AG901.anlass, 'ab');
  assert.equal(reg.auftraege.AG901.beleg, 'b2');

  // Danach kein zweiter Zettel.
  const log3 = [];
  await laufzettelLauf({ dir, jetzt: new Date('2026-12-08T11:00:00Z'), deps: deps(log3) });
  assert.deepEqual(log3, []);
});

test('AB-Zettel wird nicht nachgeholt: Termin vorbei, Termin heute oder Kalender nicht lesbar', async () => {
  const start = async () => {
    const dir = privatMit({ einst: { aktiv: true, kalenderIcs: ['k'], ab: '2026-12-01', vorlaufTage: 5 }, belege: { b2: BELEGE.b2 } });
    const d = deps([]); d.dropbox.dateianfrage = async () => { throw new Error('503'); };
    await laufzettelLauf({ dir, jetzt: JETZT, deps: d });
    return dir;
  };
  for (const jetzt of ['2026-12-17T10:00:00Z', '2026-12-18T10:00:00Z']) { // AG901 ist am 17.12.
    const log = [];
    const r = await laufzettelLauf({ dir: await start(), jetzt: new Date(jetzt), deps: deps(log) });
    assert.ok(!r.neu.includes('AG901'), jetzt);
    assert.ok(!log.some(l => l.includes('AG901')), jetzt);
  }
  const dir = await start();
  const gestoert = deps([]); gestoert.holeIcs = async () => { throw new Error('503'); };
  assert.deepEqual((await laufzettelLauf({ dir, jetzt: new Date('2026-12-08T10:00:00Z'), deps: gestoert })).neu, []);
  assert.deepEqual((await laufzettelLauf({ dir, jetzt: new Date('2026-12-08T11:00:00Z'), deps: deps([]) })).neu, ['AG901'], 'naechster Lauf mit Kalender holt nach');
});

test('Zuordnung aus einem Lauf mit Schalter aus loest nach dem Einschalten keinen AB-Zettel aus', async () => {
  const einst = { kalenderIcs: ['k'], ab: '2026-12-01', vorlaufTage: 5 };
  const dir = privatMit({ einst, belege: { b2: BELEGE.b2 } });
  await laufzettelLauf({ dir, jetzt: JETZT, deps: deps([]) });
  assert.equal(JSON.parse(fs.readFileSync(registerPfad(dir), 'utf8')).belege.b2.nr, 'AG901');
  fs.writeFileSync(einstellungenPfad(dir), JSON.stringify({ ...einst, aktiv: true }));
  const log = [];
  const r = await laufzettelLauf({ dir, jetzt: new Date('2026-12-08T10:00:00Z'), deps: deps(log) });
  assert.deepEqual(r.neu, []);
  assert.deepEqual(log, []);
});
