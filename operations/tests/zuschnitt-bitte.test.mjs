import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zuschnittBittenLauf, zuschnittFaelle, zuschnittMail, zuschnittFuerBericht, fristText, zuschnittKonfigPfad, zuschnittJournalPfad } from '../lib/zuschnitt-bitte.mjs';
import { leseAufgaben, ladenAufgabenPfad } from '../lib/laden.mjs';

const JETZT = new Date('2026-12-07T10:00:00Z'); // Montag
const NEU = '2026-12-07T08:00:00Z';
const ALT = '2026-12-01T08:00:00Z';

function position(extra) {
  return { lineItemId: 'l1', titel: 'Testrolle', farbe: 'Grau', sku: 'TPR0001-VOR-ROLLE', menge: 1, kundenmenge: '3 lfm', istMuster: false, eigenleistung: false, ausfuehrung: ['Fertigmaß: 200 x 300 cm', 'Einfassung: Gekettelt'], ...extra };
}
function zeile(id, name, positionen, extra) {
  return { orderId: id, orderName: name, datum: NEU, kundenname: 'Erika Testmann', zahlungsstatus: 'PAID', fulfillmentstatus: 'UNFULFILLED', zustellmethode: 'Abholung', offen: true, testbestellung: false, storniert: false, archiviert: false, auftrag: { positionen }, positionsstatus: {}, ...extra };
}

function umgebung(t, { konfig = { aktiv: true, ab: '2026-12-06T00:00:00Z' }, zeilen } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-zuschnitt-bitte-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const datei = (name, data, mode = 0o600) => { const f = path.join(dir, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(data), { mode }); return f; };
  const quelle = datei('bestelluebersicht/orders.json', { orders: [] });
  fs.utimesSync(quelle, JETZT, JETZT);
  datei('nachfassen/postfach.json', { host: 'mail.example.invalid', port: 465, benutzer: 'buero@example.invalid', passwort: 'synthetisch', absender: 'buero@example.invalid' });
  datei('rechnungspruefung/einstellungen.json', { verkaufAn: 'verkauf@example.invalid' });
  if (konfig) datei('sekretaer/zuschnitt-bitte.json', konfig);
  const stand = { zeilen: zeilen || [zeile('o1', '#T1', [position()])] };
  const mails = [];
  const senden = async (_, mail) => { mails.push(mail); return { messageId: mail.messageId }; };
  const lauf = (extra = {}) => zuschnittBittenLauf({ dir, jetzt: JETZT, senden, holeDaten: () => ({ daten: { verfuegbar: true, zeilen: stand.zeilen }, statusAlle: null }), ...extra });
  return { dir, datei, stand, mails, lauf };
}

test('Erkennung: Restposten ja, normale Ware, Muster, Eigenleistung, Einzelstueck SP- nein', () => {
  const daten = { verfuegbar: true, zeilen: [zeile('o1', '#T1', [
    position({ lineItemId: 'a' }),
    position({ lineItemId: 'b', sku: 'NORMAL-100' }),
    position({ lineItemId: 'c', istMuster: true, sku: 'M-TPR0001-VOR-ROLLE' }),
    position({ lineItemId: 'd', eigenleistung: true }),
    position({ lineItemId: 'e', sku: 'SP-0042' }),
    position({ lineItemId: 'f', sku: 'TPR0002-VOR-ZS-150' }),
  ])] };
  const f = zuschnittFaelle({ daten, jetzt: JETZT });
  assert.deepEqual(f[0].positionen.map(p => p.lineItemId), ['a', 'f']);
});

test('Erkennung: Rollen-Komponente eines Bundles (Bestandsabgang) wird nicht zum Schneiden geschickt', async t => {
  const teppich = position({ lineItemId: 'k1', sku: 'TPR0001-VOR-KETTEL', titel: 'Testteppich Kettelteppich nach Maß' });
  const komponente = position({ lineItemId: 'k2', sku: 'TPR0001-VOR-ROLLE', titel: 'Testrolle – Restposten, 400 cm', menge: 8, kundenmenge: '8 Stk.', ausfuehrung: [], masspruefung: { status: 'bestand', hinweis: 'Bestandsabgang – nicht separat zuschneiden' } });
  const f = zuschnittFaelle({ daten: { verfuegbar: true, zeilen: [zeile('o1', '#T1', [teppich, komponente])] }, jetzt: JETZT });
  assert.deepEqual(f[0].positionen.map(p => p.lineItemId), ['k1']);
  // Eine direkt verkaufte Restrolle (ohne Bundle) bleibt dabei.
  assert.deepEqual(zuschnittFaelle({ daten: { verfuegbar: true, zeilen: [zeile('o1', '#T1', [position({ masspruefung: { status: 'ok' } })])] }, jetzt: JETZT })[0].positionen.length, 1);
  const u = umgebung(t, { zeilen: [zeile('o1', '#T1', [teppich, komponente])] });
  await u.lauf();
  assert.equal(u.mails.length, 1);
  assert.doesNotMatch(u.mails[0].betreff, /weitere/);
  assert.equal(leseAufgaben(ladenAufgabenPfad(u.dir)).length, 1);
});

test('Erkennung: Storno, unbezahlt, Test, schon zugeschnitten und raus nie', () => {
  const p = position();
  const daten = { verfuegbar: true, zeilen: [
    zeile('o1', '#1', [p], { storniert: true }),
    zeile('o2', '#2', [p], { zahlungsstatus: 'PENDING' }),
    zeile('o3', '#3', [p], { testbestellung: true }),
    zeile('o4', '#4', [p], { positionsstatus: { l1: { selbstversand: { zugeschnitten: { am: ALT } } } } }),
    zeile('o5', '#5', [p], { positionsstatus: { l1: { status: 'raus' } } }),
    zeile('o6', '#6', [p]),
  ] };
  assert.deepEqual(zuschnittFaelle({ daten, jetzt: JETZT }).map(f => f.orderName), ['#6']);
});

test('Erkennung: Unterlage aus Lagerrolle (Zeile "Jetzt schneiden") zaehlt mit', () => {
  const unterlage = position({ lineItemId: 'u', sku: 'UNT-1', lagerware: true, farbe: '1 mm, 180 cm breit (je lfm)', kundenmenge: '6 lfm' });
  const f = zuschnittFaelle({ daten: { verfuegbar: true, zeilen: [zeile('o1', '#T1', [unterlage])] }, jetzt: JETZT });
  assert.equal(f[0].positionen[0].art, 'lagerware');
  assert.match(zuschnittMail(f[0], { jetzt: JETZT }).text, /180 cm breit × 6 m/);
});

test('eine Mail je Bestellung, Inhalt, Empfaenger aus der Rechnungspruefung, Laden-Aufgabe je Position', async t => {
  const u = umgebung(t, { zeilen: [zeile('o1', '#T1', [position(), position({ lineItemId: 'l2', sku: 'TPR0001-VOR-KETTEL', farbe: 'Blau' })])] });
  const r = await u.lauf();
  assert.equal(r.gesendet, 1);
  assert.equal(u.mails.length, 1);
  assert.deepEqual(u.mails[0].an, ['verkauf@example.invalid']);
  assert.match(u.mails[0].betreff, /^Bitte schneiden: #T1 – Testrolle 200 x 300 cm/);
  const text = u.mails[0].text;
  assert.match(text, /Kommission #T1 Testmann/);
  assert.match(text, /Rolle TPR0001/);
  assert.match(text, /Einfassung: Gekettelt/);
  assert.match(text, /Versandart laut Bestellung: Abholung/);
  assert.match(text, /Bitte bis Dienstag, 08\.12\.2026 schneiden/);
  assert.doesNotMatch(text, /Erika|Telefon|Straße/);
  const aufgaben = leseAufgaben(ladenAufgabenPfad(u.dir));
  assert.equal(aufgaben.length, 2);
  assert.ok(aufgaben.every(a => a.art === 'Rolle schneiden'));
});

test('kein Doppelversand und Laden-Aufgabe genau einmal, auch nach neuem Lauf', async t => {
  const u = umgebung(t);
  await u.lauf(); await u.lauf(); await u.lauf();
  assert.equal(u.mails.length, 1);
  assert.equal(leseAufgaben(ladenAufgabenPfad(u.dir)).length, 1);
  assert.equal(zuschnittFuerBericht(u.dir, JETZT).gesendetHeute[0], '#T1');
});

test('Aufgabe wird nicht doppelt angelegt, wenn das Journal fehlt, aber die Aufgabe schon steht', async t => {
  const u = umgebung(t);
  await u.lauf();
  fs.rmSync(zuschnittJournalPfad(u.dir));
  const zweiter = await u.lauf({ senden: async () => ({}) });
  assert.equal(zweiter.status, 'ok');
  assert.equal(leseAufgaben(ladenAufgabenPfad(u.dir)).length, 1);
});

test('unklarer Versand wird nie wiederholt und steht im Bericht', async t => {
  const u = umgebung(t);
  let versuche = 0;
  const kaputt = async () => { versuche += 1; throw new Error('Zeitlimit'); };
  assert.equal((await u.lauf({ senden: kaputt })).unklar, 1);
  await u.lauf({ senden: kaputt });
  await u.lauf();
  assert.equal(versuche, 1);
  assert.equal(u.mails.length, 0);
  const b = zuschnittFuerBericht(u.dir, JETZT);
  assert.deepEqual(b.offenUnklar.map(x => [x.bestellung, x.status]), [['#T1', 'unklar']]);
  assert.deepEqual(b.gesendetHeute, []);
});

test('ohne Schalter nichts gesendet, nur vorbereitet (Text im Journal), keine Aufgabe', async t => {
  const u = umgebung(t, { konfig: null });
  const r = await u.lauf();
  assert.equal(r.status, 'inaktiv');
  assert.equal(r.vorbereitet, 0); // erster Lauf setzt den Stichtag auf jetzt
  const u2 = umgebung(t, { konfig: { aktiv: false, ab: '2026-12-05T00:00:00Z' } });
  assert.equal((await u2.lauf()).vorbereitet, 1);
  assert.equal(u2.mails.length, 0);
  const j = JSON.parse(fs.readFileSync(zuschnittJournalPfad(u2.dir), 'utf8'));
  assert.equal(j.mails[0].status, 'vorbereitet');
  assert.match(j.mails[0].text, /Bitte bis/);
  assert.equal(leseAufgaben(ladenAufgabenPfad(u2.dir)).length, 0);
  assert.equal(zuschnittFuerBericht(u2.dir, JETZT).vorbereitet, 1);
});

test('Bestellungen vor dem Stichtag werden nie angeschrieben; Standard-Stichtag ist der erste Lauf', async t => {
  const u = umgebung(t, { konfig: { aktiv: true, ab: '2026-12-06T00:00:00Z' }, zeilen: [zeile('o1', '#ALT', [position()], { datum: ALT }), zeile('o2', '#NEU', [position()])] });
  await u.lauf();
  assert.equal(u.mails.length, 1);
  assert.match(u.mails[0].betreff, /#NEU/);
  const v = umgebung(t, { konfig: { aktiv: true }, zeilen: [zeile('o1', '#VOR', [position()], { datum: '2026-12-07T09:00:00Z' })] });
  assert.equal((await v.lauf()).gesendet, 0); // Bestellung lag vor dem ersten Lauf (10:00)
  assert.equal(v.mails.length, 0);
});

test('alte Bestelldaten, fehlendes Postfach, beschaedigtes Journal: nichts gesendet', async t => {
  const u = umgebung(t);
  const alt = new Date(JETZT.getTime() - 60 * 60_000);
  fs.utimesSync(path.join(u.dir, 'bestelluebersicht/orders.json'), alt, alt);
  assert.equal((await u.lauf()).status, 'daten-alt');
  const v = umgebung(t);
  fs.rmSync(path.join(v.dir, 'nachfassen/postfach.json'));
  assert.equal((await v.lauf()).status, 'postfach-fehlt');
  const w = umgebung(t);
  fs.mkdirSync(path.dirname(zuschnittJournalPfad(w.dir)), { recursive: true });
  fs.writeFileSync(zuschnittJournalPfad(w.dir), '{kaputt');
  await assert.rejects(() => w.lauf(), /beschädigt/);
  assert.equal(w.mails.length + v.mails.length + u.mails.length, 0);
  assert.equal(zuschnittFuerBericht(w.dir, JETZT).hinweis.includes('beschädigt'), true);
});

test('Frist: naechster Werktag, Freitag springt auf Montag', () => {
  assert.equal(fristText(new Date('2026-12-07T10:00:00Z')), 'Dienstag, 08.12.2026');
  assert.equal(fristText(new Date('2026-12-04T10:00:00Z')), 'Montag, 07.12.2026');
  assert.ok(zuschnittKonfigPfad('/x').endsWith('sekretaer/zuschnitt-bitte.json'));
});

test('Frist: geschlossene Tage (24./31.12.) und Feiertage zaehlen wie Wochenende', () => {
  assert.equal(fristText(new Date('2026-12-23T10:00:00Z')), 'Montag, 28.12.2026');
  assert.equal(fristText(new Date('2026-12-30T10:00:00Z')), 'Montag, 04.01.2027');
  assert.equal(fristText(new Date('2026-12-22T23:30:00Z')), 'Montag, 28.12.2026', '00:30 Berlin ist schon der 23.');
  assert.equal(fristText(new Date('2027-01-05T10:00:00Z')), 'Mittwoch, 06.01.2027', 'normaler Dienstag');
});
