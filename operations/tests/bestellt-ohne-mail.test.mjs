// Warnung "bestellt, aber keine Bestellmail gefunden". Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { kandidatenOhneMail, pruefeOhneMail, ohneMailJeBestellung, leseOhneMail, artikelKennung, gesendetAusKontakt } from '../lib/bestellt-ohne-mail.mjs';
import { leiteTodosAb } from '../../docs/ai-dashboard/lib/todos.mjs';
import { positionKey } from '../lib/auftragsstatus.mjs';

const JETZT = new Date('2026-12-16T10:00:00Z'); // Mittwoch
function lage({ eintrag = {}, treffer = {}, positionen = [{ lineItemId: 'p1', lieferant: 'A', titel: 'Testboden' }], weg = 'mail', sendungen = [] } = {}) {
  const modell = { auftraege: [{ id: 'o1', name: '#1234', offen: true, storniert: false, testbestellung: false, positionen }] };
  const statusAlle = { [positionKey('o1', 'p1')]: { orderId: 'o1', lineItemId: 'p1', status: 'bestellt', bestelltAm: '2026-12-14T10:00:00Z', ...eintrag } };
  const stammdaten = { lieferanten: { A: { ware: { weg, mail: 'bestellung@lieferant-a.example' } }, B: { ware: { weg: 'mail', mail: 'order@lieferant-b.example' } } } };
  const postfach = { geprueftAm: JETZT.toISOString(), geprueft: ['#1234'], abgedeckt: ['A', 'B'], treffer };
  return { modell, statusAlle, stammdaten, postfach, sendungen, jetzt: JETZT };
}
const anzahl = o => kandidatenOhneMail(lage(o)).length;
const mail = lieferant => ({ '#1234': [{ art: 'gesendet', am: '2026-12-14T09:00:00Z', lieferant }] });

test('nur bestellte Ware ohne jede Spur ist ein Fall', () => {
  assert.equal(anzahl(), 1);
  assert.equal(anzahl({ treffer: mail('A') }), 0, 'Mail gefunden');
  assert.equal(anzahl({ treffer: mail('B') }), 0, 'beim Grosshaendler statt beim Hersteller bestellt');
  assert.equal(anzahl({ treffer: mail('B'), positionen: [{ lineItemId: 'p1', lieferant: 'A' }, { lineItemId: 'p2', lieferant: 'B' }] }), 1, 'Mail an B gehoert zur anderen Position');
  assert.equal(anzahl({ weg: 'telefon' }), 0); assert.equal(anzahl({ weg: 'portal' }), 0);
  assert.equal(anzahl({ eintrag: { beschaffung: { bestellung: { notiz: 'Telefonisch bestellt' } } } }), 0);
  assert.equal(anzahl({ eintrag: { beschaffung: { ab: { nummer: 'AB-1' } } } }), 0);
  assert.equal(anzahl({ eintrag: { belegvermerke: { ab: { belegId: 'b1' } } } }), 0);
  assert.equal(anzahl({ eintrag: { belegvermerke: { ab: { belegId: 'b1', gesperrt: true } } } }), 1);
  assert.equal(anzahl({ eintrag: { status: 'geliefert' } }), 0);
  assert.equal(anzahl({ positionen: [{ lineItemId: 'p1', lieferant: 'A', istMuster: true }] }), 0);
  assert.equal(anzahl({ sendungen: [{ orderId: 'o1', lieferant: 'A', status: 'vermerkt' }] }), 0, 'der Assistent hat selbst gesendet');
});
test('ungeprueft heisst keine Warnung', () => {
  const alt = lage(); alt.postfach.geprueftAm = '2026-12-16T08:00:00Z';
  assert.equal(kandidatenOhneMail(alt).length, 0);
  const ohneAdresse = lage(); ohneAdresse.postfach.abgedeckt = ['B'];
  assert.equal(kandidatenOhneMail(ohneAdresse).length, 0);
  assert.equal(kandidatenOhneMail({ ...lage(), postfach: null }).length, 0);
});
test('verkauf@ zaehlt mit, wird hoechstens stuendlich gelesen, und ein Ausfall wird genannt', async t => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-ohne-mail-')); t.after(() => fs.rmSync(privat, { recursive: true, force: true }));
  let abrufe = 0, mails = [{ an: ['bestellung@lieferant-a.example'], betreff: 'Bestellung #12345', am: 0 }];
  const laden = async () => { abrufe += 1; return mails; };
  assert.deepEqual(await pruefeOhneMail({ privat, laden, ...lage() }), { faelle: 1, ladenGeprueft: true }, '#12345 ist nicht #1234');
  await pruefeOhneMail({ privat, laden, ...lage() }); assert.equal(abrufe, 1);
  assert.deepEqual(ohneMailJeBestellung(privat, JETZT).get('o1'), { positionen: ['p1'], ladenGeprueft: true });
  assert.equal(ohneMailJeBestellung(privat, new Date(JETZT.getTime() + 3_600_000)).size, 0, 'altes Ergebnis zaehlt nicht');
  fs.rmSync(path.join(privat, 'sekretaer'), { recursive: true });
  mails = [{ an: ['bestellung@lieferant-a.example'], betreff: 'Bestellung #1234', am: 0 }];
  assert.equal((await pruefeOhneMail({ privat, laden, ...lage() })).faelle, 0);
  fs.rmSync(path.join(privat, 'sekretaer'), { recursive: true });
  assert.deepEqual(await pruefeOhneMail({ privat, laden: async () => { throw new Error('Netz'); }, ...lage() }), { faelle: 1, ladenGeprueft: false });
  assert.doesNotMatch(JSON.stringify(leseOhneMail(privat)), /lieferant-a|Testboden/, 'nur Kennungen');
});
test('Mail ohne Bestellnummer: Qualitaet und Farbnummer im Betreff reichen, wenn der Artikel eindeutig ist', async t => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-ohne-mail-')); t.after(() => fs.rmSync(privat, { recursive: true, force: true }));
  const pos = { lineItemId: 'p1', lieferant: 'A', titel: 'Marke Probe Kettelteppich nach Maß', farbe: 'Beige Dunkel (378)' };
  assert.deepEqual(artikelKennung(pos), { qualitaet: 'probe', code: '378' });
  assert.equal(artikelKennung({ ...pos, farbe: 'Beige' }), null);
  const faelle = async (betreff, { an = 'bestellung@lieferant-a.example', am = '2026-12-14T09:00:00Z', quelle = 'kontakt', zweite = false } = {}) => {
    fs.rmSync(path.join(privat, 'sekretaer'), { recursive: true, force: true });
    const l = lage({ positionen: [pos] });
    l.modell.auftraege[0].datum = '2026-12-13T10:00:00Z';
    if (zweite) l.modell.auftraege.push({ ...l.modell.auftraege[0], id: 'o2', name: '#1240' });
    return (await pruefeOhneMail({ privat, ...l, [quelle]: async () => [{ an: [an], betreff, am: Date.parse(am) }] })).faelle;
  };
  assert.equal(await faelle('Bestellung – Probe – Beige Dunkel (378)'), 0);
  assert.equal(await faelle('Lieferzeit Probe 3784/378', { quelle: 'laden' }), 0);
  assert.equal(await faelle('Bestellung Probe 3781'), 1, 'andere Farbe');
  assert.equal(await faelle('Bestellung Marke 378'), 1, 'andere Qualitaet');
  assert.equal(await faelle('Muster Probe 378'), 1);
  assert.equal(await faelle('Bestellung #1199 Probe 378'), 1, 'gehoert zu einer anderen Bestellung');
  assert.equal(await faelle('Bestellung Probe 378', { an: 'order@lieferant-b.example' }), 1);
  assert.equal(await faelle('Bestellung Probe 378', { am: '2026-12-01T09:00:00Z' }), 1, 'vor dem Kauf');
  assert.equal(await faelle('Bestellung Probe 378', { zweite: true }), 1, 'zwei offene Bestellungen mit dem Artikel');
});
test('kontakt@ liest nur eigene gesendete Mails an die gefragten Lieferanten', async () => {
  let frage;
  const koepfe = { 1: 'From: kontakt@teppich-paradies.example\r\nTo: bestellung@lieferant-a.example\r\nSubject: Probe 378\r\nDate: Mon, 14 Dec 2026 09:00:00 +0000', 2: 'From: fremd@kunde.example\r\nTo: bestellung@lieferant-a.example\r\nSubject: Probe 378' };
  const sitzung = (_z, arbeit) => arbeit({ suche: async q => { frage = q; return [1, 2]; }, kopf: async uid => Buffer.from(koepfe[uid]) });
  const mails = await gesendetAusKontakt({}, Date.parse('2026-12-02T00:00:00Z'), { stammdaten: lage().stammdaten, lieferanten: ['A'] }, sitzung);
  assert.equal(frage, 'in:sent to:(lieferant-a.example) after:2026/12/01');
  assert.deepEqual(mails, [{ an: ['bestellung@lieferant-a.example'], betreff: 'Probe 378', am: Date.parse('2026-12-14T09:00:00Z') }]);
});
test('To-do: rot, statt "AB fehlt" und "ueberfaellig", ab dem naechsten Werktag, weg bei Beleg', () => {
  const { modell, statusAlle } = lage();
  const zeile = (ohne = { positionen: ['p1'], ladenGeprueft: false }) => ({ orderId: 'o1', orderName: '#1234', kundenname: 'Kunde Probe', offen: true, zahlungsstatus: 'PAID', finanzstatus: 'PAID', bezahlt: 'PAID',
    datum: '2026-12-13T10:00:00Z', ampel: { ampel: 'gruen', hinweise: [] }, auftrag: { ...modell.auftraege[0], bezahlt: 'PAID' }, ohneBestellmail: ohne });
  const arten = (z, jetzt = JETZT, belegZeilen = []) => leiteTodosAb({ bestellzeilen: [z], statusAlle, belegZeilen }, { sicht: 'laden', alle: true, jetzt }).map(x => x.art);
  const todo = leiteTodosAb({ bestellzeilen: [zeile()], statusAlle, belegZeilen: [] }, { sicht: 'laden', alle: true, jetzt: JETZT });
  assert.deepEqual(todo.map(x => [x.art, x.ton]), [['ohne_bestellmail', 'crit']]);
  assert.match(todo[0].titel, /keine Bestellmail gefunden: #1234/); assert.match(todo[0].kontext, /verkauf@ konnte nicht geprüft werden/);
  assert.deepEqual(arten(zeile(null)), ['keine_bestaetigung']);
  assert.deepEqual(arten(zeile(), new Date('2026-12-14T15:00:00Z')), [], 'am Bestelltag noch ruhig');
  assert.deepEqual(arten(zeile(), new Date('2026-12-30T10:00:00Z')), ['ohne_bestellmail'], 'auch im Verzug nur eine Zeile');
  assert.deepEqual(arten(zeile(), JETZT, [{ orderId: 'o1', lieferant: 'A', ab: { art: 'ab', datum: '2026-12-15' } }]), []);
});
