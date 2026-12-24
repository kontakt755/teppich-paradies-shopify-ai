import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { mitDateisperre } from '../lib/dateisperre.mjs';
import { anlegen, aendern, leseAlle, serviceanfragenPfad, ServiceanfrageFehler, ServiceanfragenGesperrt } from '../lib/serviceanfragen.mjs';
import { SICHERUNGSPFADE } from '../scripts/sicherung.mjs';

function datei() { return serviceanfragenPfad(fs.mkdtempSync(path.join(os.tmpdir(), 'tp-service-'))); }
const BASIS = { datum: '2026-10-16', leistung: 'verlegeservice', quelle: 'formular', name: 'Max Muster' };

test('Anlegen vergibt fortlaufende Nummern, dieselbe Mail nur einmal', () => {
  const f = datei();
  assert.deepEqual(leseAlle(f), []);
  const a = anlegen(f, { ...BASIS, mailId: 'm-1' }, { actor: 'Ben' });
  const b = anlegen(f, BASIS, { actor: 'Ben' });
  assert.deepEqual([a.eintrag.id, b.eintrag.id], ['S-001', 'S-002']);
  const nochmal = anlegen(f, { ...BASIS, mailId: 'm-1', name: 'anders' }, { actor: 'Lauf' });
  assert.equal(nochmal.doppelt, true);
  assert.equal(nochmal.eintrag.id, 'S-001');
  assert.equal(leseAlle(f).length, 2);
});

test('Aendern: nur mitgeschickte Felder, Statuswechsel im Verlauf, Kontakt bleibt Pflicht', () => {
  const f = datei();
  anlegen(f, BASIS, { actor: 'Ben', jetzt: new Date('2026-10-16T08:00:00Z') });
  const e = aendern(f, 'S-001', { status: 'angebot', notiz: 'Angebot 1.240 €' }, { actor: 'Ina', jetzt: new Date('2026-10-17T09:00:00Z') });
  assert.equal(e.name, 'Max Muster');
  assert.equal(e.leistung, 'verlegeservice');
  assert.equal(e.aktualisiertVon, 'Ina');
  assert.deepEqual(e.verlauf.map(v => v.was), ['angelegt (Neu)', 'Neu → Angebot']);
  const ohneWechsel = aendern(f, 'S-001', { notiz: 'nachgefasst' }, { actor: 'Ina' });
  assert.equal(ohneWechsel.verlauf.length, 2);
  assert.throws(() => aendern(f, 'S-001', { name: '' }, { actor: 'Ina' }), /mindestens eins/);
  assert.throws(() => aendern(f, 'S-009', { status: 'neu' }, { actor: 'Ina' }), /gibt es nicht/);
});

test('Beschaedigte Datei wirft und bleibt stehen - wird gesichert', () => {
  const f = datei();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, '{"eintraege": [');
  assert.throws(() => leseAlle(f), /beschädigt/);
  assert.throws(() => anlegen(f, BASIS, { actor: 'Ben' }), /beschädigt/);
  assert.equal(fs.readFileSync(f, 'utf8'), '{"eintraege": [');
  assert.ok(SICHERUNGSPFADE.includes('serviceanfragen.json'));
});

test('Postfach: nur Service-Betreffe, jede Mail einmal, von Hand Erfasstes nicht doppelt', async () => {
  const { uebernehmen, bekannt, berlinerTag, AKTEUR } = await import('../scripts/serviceanfragen.mjs');
  const privatDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-postfach-'));
  const mail = (id, betreff, extra = '') => ({
    id, von: 'mailer@shopify.com', datum: '2026-10-15T22:30:00Z', betreff: 'Neue Kundennachricht vom 16. Oktober 2026 um 00:30',
    text: `Betreff:\n${betreff}\n\nName:\nMax Muster ${id}\n\nE-Mail:\n${id}@example.com\n${extra}\nText:\nBitte Angebot.`,
  });
  anlegen(serviceanfragenPfad(privatDir), { ...BASIS, datum: '2026-10-14', email: 'hand@example.com' }, { actor: 'Ben' });
  const mails = [
    mail('m1', 'Anfrage Treppenverlegung', '\nHerkunft:\nGoogle-Anzeige\n'),
    mail('m2', 'Anfrage Teppichreinigung'),
    { ...mail('m3', 'Anfrage Vinylboden verlegen'), text: mail('m3', 'Anfrage Vinylboden verlegen').text.replace('m3@example.com', 'hand@example.com') },
    { ...mail('m4', 'Anfrage Treppenverlegung'), von: 'jemand@example.com' },
    mail('m5', 'Anfrage von der Startseite', '\nAnliegen:\nAufmaß und Angebot\n'),
  ];
  const jetzt = new Date('2026-10-16T06:00:00Z');
  const r = uebernehmen(mails, { privatDir, jetzt });
  assert.deepEqual(r.angelegt.map(a => [a.id, a.mailId, a.leistung, a.quelle]), [['S-002', 'm1', 'treppe', 'werbung'], ['S-003', 'm5', 'aufmass', 'formular']]);
  assert.deepEqual(r.uebersprungen.map(u => u.mailId), ['m2', 'm3', 'm4']);
  assert.match(r.uebersprungen[1].grund, /schon erfasst als S-001/);
  assert.doesNotMatch(JSON.stringify(r), /Muster|example/, 'Ausgabe ohne Kundendaten');
  const alle = leseAlle(serviceanfragenPfad(privatDir));
  assert.equal(alle.find(e => e.id === 'S-002').datum, '2026-10-16', 'Datum aus dem Betreff');
  assert.equal(alle.find(e => e.id === 'S-002').erstelltVon, AKTEUR);
  assert.equal(alle.find(e => e.id === 'S-002').status, 'neu');
  // zweiter Lauf: nichts Neues, nichts doppelt
  const nochmal = uebernehmen(mails, { privatDir, jetzt });
  assert.deepEqual(nochmal, { angelegt: [], uebersprungen: [], rueckrufe: [] });
  assert.equal(leseAlle(serviceanfragenPfad(privatDir)).length, 3);
  assert.deepEqual(bekannt({ privatDir }).mailIds, ['m1', 'm2', 'm3', 'm4', 'm5']);
  assert.equal(berlinerTag('2026-10-15T22:30:00Z'), '2026-10-16');
  assert.ok(SICHERUNGSPFADE.includes('serviceanfragen-postfach.json'));
});

test('Postfach: Anfrage Schablone aus dem Mass-Konfigurator wird angelegt, Musteranfrage nicht', async () => {
  const { uebernehmen } = await import('../scripts/serviceanfragen.mjs');
  const privatDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-postfach-mass-'));
  const mail = (id, text) => ({ id, von: 'mailer@shopify.com', datum: '2026-11-28T09:00:00Z', betreff: 'Neue Kundennachricht vom 28. November 2026 um 10:00', text });
  const r = uebernehmen([
    mail('s1', 'Id:\nTPEinfassAnfrage-abc\n\nProdukt:\nBeispielteppich\n\nFarbe:\nGrau\n\nForm:\nSchablone · Kettelteppich\n\nName:\nErika Beispiel\n\nE-Mail:\nerika@example.com\n\nPhone:\n03301 000000\n\nText:\nMit Aussparung.'),
    mail('s2', 'Id:\nContactForm-sample\n\nBetreff:\n\nProdukt:\nBeispielboden\n\nName:\nMax Muster\n\nE-Mail:\nmax@example.com\n\nText:\nBitte ein Muster.'),
  ], { privatDir, jetzt: new Date('2026-11-28T10:00:00Z') });
  assert.deepEqual(r.angelegt.map(a => [a.id, a.mailId, a.leistung, a.quelle]), [['S-001', 's1', 'sonstiges', 'formular']]);
  assert.deepEqual(r.uebersprungen.map(u => u.mailId), ['s2']);
  assert.match(r.uebersprungen[0].grund, /Musteranfrage/);
  const [e] = leseAlle(serviceanfragenPfad(privatDir));
  assert.equal(e.telefon, '03301 000000');
  assert.equal(e.notiz, 'Produkt: Beispielteppich\nFarbe: Grau\nForm: Schablone · Kettelteppich\nMit Aussparung.');
});

test('Postfach: Startseite mit "mehrere Wohnungen" und Wunschzeitraum wird angelegt', async () => {
  const { uebernehmen } = await import('../scripts/serviceanfragen.mjs');
  const privatDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-postfach-'));
  const text = 'Betreff:\nAnfrage von der Startseite\n\nName:\nVera Vermieter\n\nPlz:\n16515\n\nE-Mail:\nvera@example.com\n\n'
    + 'Telefon:\n\nAnliegen:\nMieterwechsel / mehrere Wohnungen\n\nWunschzeitraum:\nvor dem 15. Dezember\n\nText:\nDrei Wohnungen.';
  const r = uebernehmen([{ id: 'w1', von: 'mailer@shopify.com', datum: '2026-10-26T09:00:00Z', betreff: 'Neue Kundennachricht', text }], { privatDir, jetzt: new Date('2026-10-26T10:00:00Z') });
  assert.deepEqual(r.angelegt.map(a => [a.id, a.leistung, a.quelle]), [['S-001', 'verlegeservice', 'formular']]);
  const e = leseAlle(serviceanfragenPfad(privatDir))[0];
  assert.equal(e.plz, '16515');
  assert.match(e.notiz, /^Anliegen: Mieterwechsel \/ mehrere Wohnungen\nWunschzeitraum: vor dem 15\. Dezember\nDrei Wohnungen\.$/);
});

test('Postfach: ungueltiges Mail-Datum bricht den Stapel nicht ab (Issue 2776)', async () => {
  const { uebernehmen } = await import('../scripts/serviceanfragen.mjs');
  const privatDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-postfach-'));
  const text = (name, mail) => `Betreff:\nAnfrage von der Startseite\n\nName:\n${name}\n\nPlz:\n16515\n\nE-Mail:\n${mail}\n\nTelefon:\n\nAnliegen:\nMieterwechsel / mehrere Wohnungen\n\nText:\nHallo.`;
  const mails = [
    { id: 'w1', von: 'mailer@shopify.com', datum: 'kein Datum', betreff: 'Neue Kundennachricht', text: text('Vera Eins', 'eins@example.com') },
    { id: 'w2', von: 'mailer@shopify.com', datum: '2026-10-26T09:00:00Z', betreff: 'Neue Kundennachricht', text: text('Willi Zwei', 'zwei@example.com') },
  ];
  const r = uebernehmen(mails, { privatDir, jetzt: new Date('2026-10-26T10:00:00Z') });
  assert.equal(r.angelegt.length, 2);
  assert.equal(leseAlle(serviceanfragenPfad(privatDir))[0].datum, '2026-10-26');
});

test('Zwei Schreiber: jede Aenderung bleibt erhalten, danach ist die Sperre weg und das Format unveraendert', async () => {
  const f = datei();
  anlegen(f, BASIS, { actor: 'Ben' });
  const lib = new URL('../lib/serviceanfragen.mjs', import.meta.url).href;
  const schreiber = n => new Promise((gut, schlecht) => execFile(process.execPath, ['--input-type=module', '-e',
    `import { anlegen } from ${JSON.stringify(lib)}; for (let i = 0; i < 40; i++) anlegen(${JSON.stringify(f)}, { ...${JSON.stringify(BASIS)}, mailId: 'p${n}-' + i }, { actor: 'P${n}' });`],
  (e, _o, fehler) => (e ? schlecht(new Error(fehler)) : gut())));
  await Promise.all([schreiber(1), schreiber(2), schreiber(3)]);
  const alle = leseAlle(f);
  assert.equal(alle.length, 121);
  assert.equal(new Set(alle.map(e => e.id)).size, 121, 'keine Nummer doppelt');
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(f, 'utf8'))), ['version', 'eintraege']);
  assert.deepEqual(fs.readdirSync(path.dirname(f)), ['serviceanfragen.json']);
});

test('Gesperrt: nichts wird geschrieben, der Fehler ist kein Eingabefehler (sonst gaelte die Mail als geprueft)', () => {
  const f = datei();
  anlegen(f, BASIS, { actor: 'Ben' });
  const vorher = fs.readFileSync(f, 'utf8');
  fs.writeFileSync(`${f}.lock`, JSON.stringify({ pid: process.pid, kennung: 'fremd' }));
  const gesperrt = e => e instanceof ServiceanfragenGesperrt && !(e instanceof ServiceanfrageFehler) && /gleich noch einmal/.test(e.message);
  assert.throws(() => aendern(f, 'S-001', { status: 'kontaktiert' }, { actor: 'Ina' }), gesperrt);
  assert.equal(fs.readFileSync(f, 'utf8'), vorher);
  assert.equal(JSON.parse(fs.readFileSync(`${f}.lock`, 'utf8')).kennung, 'fremd', 'fremde Sperre bleibt');
  fs.rmSync(`${f}.lock`);
  // Verwaiste Sperre eines abgestuerzten Prozesses haelt nicht auf.
  fs.writeFileSync(`${f}.lock`, '');
  const alt = new Date(Date.now() - 60_000);
  fs.utimesSync(`${f}.lock`, alt, alt);
  assert.equal(aendern(f, 'S-001', { status: 'kontaktiert' }, { actor: 'Ina' }).status, 'kontaktiert');
  assert.equal(fs.existsSync(`${f}.lock`), false);
});

test('Dateisperre: hat inzwischen ein anderer Prozess die Sperre, bleibt seine stehen', () => {
  const f = datei();
  const fremd = JSON.stringify({ pid: process.pid, kennung: 'fremd' });
  mitDateisperre(f, () => fs.writeFileSync(`${f}.lock`, fremd), () => new Error('gesperrt'));
  assert.equal(fs.readFileSync(`${f}.lock`, 'utf8'), fremd);
});

test('Control Center: gesperrte Datei ist 409 mit der Bitte um einen zweiten Versuch, kein Eingabefehler und kein 500', async () => {
  const { createApi } = await import('../../scripts/dashboard-api.mjs');
  const privatDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-service-409-'));
  const api = createApi({ root: privatDir, privatDirPath: privatDir, env: {}, gh: async () => '' });
  const { eintrag } = api.kundenServiceanfrageSetzen(BASIS, { name: 'Ina', rolle: 'mitarbeiter' });
  fs.writeFileSync(`${serviceanfragenPfad(privatDir)}.lock`, JSON.stringify({ pid: process.pid, kennung: 'fremd' }));
  assert.throws(() => api.kundenServiceanfrageSetzen({ id: eintrag.id, status: 'kontaktiert' }, { name: 'Ina', rolle: 'mitarbeiter' }), e => e.status === 409 && /gleich noch einmal/.test(e.message));
});

test('Postfach-Abgleich waehrend einer Sperre: die Mail gilt nicht als geprueft, der naechste Lauf legt sie an', async () => {
  const { uebernehmen, bekannt } = await import('../scripts/serviceanfragen.mjs');
  const privatDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-postfach-sperre-'));
  const mails = [{ id: 'g1', von: 'mailer@shopify.com', datum: '2026-10-15T09:00:00Z', betreff: 'Neue Kundennachricht', text: 'Betreff:\nAnfrage Treppenverlegung\n\nName:\nMax Muster\n\nE-Mail:\ng1@example.com\n\nText:\nBitte Angebot.' }];
  const o = { privatDir, jetzt: new Date('2026-10-16T06:00:00Z') };
  const sperre = `${serviceanfragenPfad(privatDir)}.lock`;
  fs.writeFileSync(sperre, JSON.stringify({ pid: process.pid, kennung: 'fremd' }));
  const r = uebernehmen(mails, o);
  assert.deepEqual([r.angelegt.length, r.uebersprungen.map(u => u.mailId), bekannt({ privatDir }).mailIds], [0, ['g1'], []]);
  fs.rmSync(sperre);
  assert.deepEqual(uebernehmen(mails, o).angelegt.map(a => a.mailId), ['g1']);
});

test('aendern mit nurBei: hat inzwischen jemand den Status geaendert, bleibt sein Stand', () => {
  const f = datei();
  anlegen(f, BASIS, { actor: 'Ben' });
  aendern(f, 'S-001', { status: 'termin' }, { actor: 'Ina' });
  assert.equal(aendern(f, 'S-001', { status: 'kontaktiert' }, { actor: 'Lauf', nurBei: 'neu' }), null);
  assert.equal(leseAlle(f)[0].status, 'termin');
});
