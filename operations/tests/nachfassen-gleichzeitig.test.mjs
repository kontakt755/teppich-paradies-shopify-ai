// Zuerst: $TP_PRIVAT_DIR auf einen Wegwerf-Ordner (wie die Dashboard-Tests).
import '../../docs/ai-dashboard/tests/_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../scripts/dashboard-api.mjs';
import { postfachPfad, versandPfad, leseVersand, schreibeVersand } from '../lib/nachfass-versand.mjs';

// "Muster nachfassen": der taegliche Lauf (eigener Prozess) und "Jetzt senden"/"Abgemeldet" im Dienst
// schreiben in dieselben Dateien. Nur erfundene Daten unter example.invalid, kein echter Versand.
const muster = (id, farbe) => ({
  id: `gid://shopify/LineItem/${id}`, sku: `M-TEST-${id}`, title: 'Muster Testvelours Teppich nach Maß', variantTitle: farbe, quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1,
  customAttributes: [{ key: 'Produkt', value: 'Testvelours' }], originalUnitPriceSet: { shopMoney: { amount: '0.00', currencyCode: 'EUR' } },
  variant: { id: `gid://shopify/ProductVariant/9${id}`, sku: `M-TEST-${id}`, title: farbe, metafields: { nodes: [] }, lieferant: { nodes: [] },
    product: { id: 'gid://shopify/Product/9', handle: 'muster-testvelours', title: 'Muster Testvelours', productType: 'Musterservice', metafields: { nodes: [] }, grosshandel: { nodes: [] } } },
});
const bestellung = (nr, zeilen, { kunde, datum = '2026-01-01T10:00:00Z' }) => ({
  id: `gid://shopify/Order/${nr}`, name: `#T${nr}`, createdAt: datum, cancelledAt: null,
  displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], tags: [],
  customer: { id: `gid://shopify/Customer/${kunde}`, displayName: `Testkunde ${kunde}`, email: `testkunde${kunde}@example.invalid`, phone: null },
  totalPriceSet: { shopMoney: { amount: '0.00', currencyCode: 'EUR' } }, fulfillments: [], lineItems: { nodes: zeilen },
});
const ORDER = n => `gid://shopify/Order/${n}`;

const VORLAGE = `# Musterkunden nachfassen

## Text 1 – E-Mail nach 4–5 Tagen

**Betreff:** Ihre Muster – passt die Farbe?

Guten Tag {Anrede} {Nachname},

Ihre Muster sollten angekommen sein.

Freundliche Grüße
{Name}

---

## Text 2 – Kurze Erinnerung nach weiteren 10 Tagen

**Betreff:** Noch Fragen zu Ihrem neuen Boden?

Guten Tag {Anrede} {Nachname},

haben Sie sich schon entschieden?

Freundliche Grüße
{Name}
`;

function umgebung({ imGesendet = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-nachfassen-gleichzeitig-'));
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), JSON.stringify({ orders: [
    bestellung(1, [muster(1, 'Sand')], { kunde: 1 }),
    bestellung(2, [muster(2, 'Sand')], { kunde: 2 }),
    bestellung(4, [muster(4, 'Kiesel')], { kunde: 4 }),
  ] }));
  fs.writeFileSync(path.join(dir, 'muster-nachfassen-texte.md'), VORLAGE);
  const uhr = { jetzt: new Date('2026-01-02T10:00:00Z') };
  // Kein Test spricht mit einem echten Postfach: die Suche findet nichts.
  const gesucht = [];
  const nachfassPostfachLesen = async (_z, suchen) => { gesucht.push(suchen); return { nachrichten: imGesendet && /^in:sent /.test(suchen[0]) ? [{ id: '1', suche: 0, roh: Buffer.from('x') }] : [], ohneOrdner: [] }; };
  const api = createApi({ gh: async () => '', root: dir, privatDirPath: dir, now: () => uhr.jetzt, nachfassPostfachLesen });
  const schritt = (orderId, s) => api.einkaufAuftragsstatusSetzen({ aktion: 'schritt', orderId, schritt: s }, { name: 'Mitarbeiter 1', rolle: 'mitarbeiter' });
  fs.mkdirSync(path.dirname(postfachPfad(dir)), { recursive: true });
  // Port 1: es wird nie verbunden, jeder Test reicht eine Versand-Attrappe hinein.
  fs.writeFileSync(postfachPfad(dir), JSON.stringify({ host: '127.0.0.1', port: 1, sicherheit: 'keine', benutzer: 'kontakt@example.invalid', passwort: 'platzhalter-1', absender: 'kontakt@example.invalid' }), { mode: 0o600 });
  return { dir, uhr, api, schritt, gesucht };
}

async function musterUnterwegs(u) {
  for (const n of [1, 2, 4]) { await u.schritt(ORDER(n), 'bestellt'); await u.schritt(ORDER(n), 'geliefert'); }
  u.uhr.jetzt = new Date('2026-01-06T10:00:00Z');
  for (const n of [1, 2, 4]) await u.schritt(ORDER(n), 'raus');
  u.uhr.jetzt = new Date('2026-01-11T09:30:00Z');
}

const anna = { name: 'Anna', rolle: 'mitarbeiter' };

test('Lauf: "Jetzt senden" und "Abgemeldet" waehrend des Versands - keine zweite Mail, keine Mail an Abgemeldete, kein Eintrag geht verloren', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  const mails = [];
  // Waehrend die erste Mail (#T1) rausgeht, klickt jemand im Dienst "Jetzt senden" fuer #T4 und "Abgemeldet" fuer #T2.
  const senden = async (_z, m) => {
    mails.push(m.an[0]);
    if (mails.length === 1) {
      await u.api.kundenNachfassenEinzeln({ orderId: ORDER(4) }, anna, { senden: async () => ({ messageId: '<klick@example.invalid>' }) });
      u.api.kundenNachfassenAbmelden({ email: 'testkunde2@example.invalid', orderId: ORDER(2) }, anna);
    }
    return { messageId: `<lauf${mails.length}@example.invalid>` };
  };
  const r = await u.api.kundenNachfassenSenden({ senden });
  assert.equal(r.status, 'ok');
  assert.deepEqual(mails, ['testkunde1@example.invalid'], 'nur Kunde 1 bekommt eine Mail vom Lauf');
  assert.deepEqual(r.verschickt.map(e => e.orderName), ['#T1']);
  assert.deepEqual(r.uebersprungen.map(e => [e.orderName, e.grund]).sort(), [['#T2', 'abgemeldet'], ['#T4', 'inzwischen anderweitig verschickt']]);
  const v = leseVersand(versandPfad(u.dir));
  assert.deepEqual(v.sendungen.map(x => [x.orderName, x.status, x.messageId]).sort(),
    [['#T1', 'vermerkt', '<lauf1@example.invalid>'], ['#T4', 'vermerkt', '<klick@example.invalid>']], 'der Eintrag des Klicks bleibt im Protokoll');
  assert.equal(v.ersterVersandAm, '2026-01-11T09:30:00.000Z');
  assert.equal(v.letzterLauf.verschickt, 1);

  // Auch der naechste Lauf schickt #T4 nichts mehr.
  const nochmal = [];
  await u.api.kundenNachfassenSenden({ senden: async (_z, m) => { nochmal.push(m.an[0]); return { messageId: '<n@example.invalid>' }; } });
  assert.deepEqual(nochmal, []);
});

test('Jetzt senden: ein Eintrag, den der Lauf waehrend des Sendens schreibt (Ausgang unklar), bleibt im Protokoll und sperrt', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  const vomLauf = { id: 'lauf-test-1', am: '2026-01-11T09:30:00.000Z', orderId: ORDER(2), orderName: '#T2', stufe: 'erste', an: 'testkunde2@example.invalid', betreff: 'x', status: 'sendet', unklar: true, messageId: null, fehler: 'Zeitlimit' };
  const senden = async () => {
    // Der Lauf (anderer Prozess) schreibt genau jetzt seinen Eintrag.
    const v = leseVersand(versandPfad(u.dir));
    v.sendungen.push(vomLauf);
    schreibeVersand(versandPfad(u.dir), v);
    return { messageId: '<klick@example.invalid>' };
  };
  const r = await u.api.kundenNachfassenEinzeln({ orderId: ORDER(1) }, anna, { senden });
  assert.equal(r.ok, true);
  const v = leseVersand(versandPfad(u.dir));
  assert.deepEqual(v.sendungen.map(x => [x.orderName, x.status]), [['#T1', 'vermerkt'], ['#T2', 'sendet']]);
  assert.ok(v.sendungen[0].id, 'der eigene Eintrag traegt eine id');
  assert.equal(v.ersterVersandAm, '2026-01-11T09:30:00.000Z');
  // Die Sperre fuer #T2 wirkt: der naechste Lauf schickt dorthin nichts, er traegt nur die Zeitleiste nach.
  const an = [];
  const lauf = await u.api.kundenNachfassenSenden({ senden: async (_z, m) => { an.push(...m.an); return { messageId: '<n@example.invalid>' }; } });
  assert.ok(!an.includes('testkunde2@example.invalid'), 'keine zweite Mail an Kunde 2');
  assert.deepEqual(lauf.nachgetragen.map(x => x.orderName), ['#T2']);
  assert.deepEqual(lauf.verschickt.map(x => x.orderName), ['#T4']);
});

test('Lauf: was "Jetzt senden" zwischen zwei Mails des Laufs speichert, ueberschreibt der Lauf nicht', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  const fremd = { id: 'klick-test-1', am: '2026-01-11T09:30:01.000Z', orderId: 'gid://shopify/Order/99', orderName: '#T99', stufe: 'erste', an: 'andere@example.invalid', betreff: 'x', status: 'sendet', unklar: true, messageId: null, fehler: 'Zeitlimit' };
  let erste = true;
  const senden = async () => {
    if (erste) {
      erste = false;
      const v = leseVersand(versandPfad(u.dir));
      v.sendungen.push(fremd);
      schreibeVersand(versandPfad(u.dir), v);
    }
    return { messageId: '<lauf@example.invalid>' };
  };
  const r = await u.api.kundenNachfassenSenden({ senden });
  assert.equal(r.verschickt.length, 3);
  const v = leseVersand(versandPfad(u.dir));
  assert.ok(v.sendungen.some(x => x.id === 'klick-test-1' && x.status === 'sendet' && x.unklar === true), 'der fremde Eintrag bleibt stehen');
  assert.equal(v.sendungen.filter(x => x.messageId === '<lauf@example.invalid>' && x.status === 'vermerkt').length, 3);
  assert.equal(v.letzterLauf.verschickt, 3);
});

const nachgefasst = (u, n) => u.api.kundenBestellungen().zeilen.find(z => z.orderId === ORDER(n)).verlauf.filter(s => s.schritt === 'nachgefasst');

test('Lauf: "Jetzt senden" wartet gerade auf den Mailserver - der Lauf laesst den Eintrag liegen und traegt nichts nach', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  const klick = { id: 'klick-test-2', am: '2026-01-11T09:29:50.000Z', orderId: ORDER(4), orderName: '#T4', stufe: 'erste', an: 'testkunde4@example.invalid', betreff: 'x', von: 'Anna', status: 'sendet', messageId: null, fehler: null };
  schreibeVersand(versandPfad(u.dir), { ersterVersandAm: null, letzterLauf: null, sendungen: [klick] });
  const an = [];
  const r = await u.api.kundenNachfassenSenden({ senden: async (_z, m) => { an.push(...m.an); return { messageId: '<lauf@example.invalid>' }; } });
  assert.ok(!an.includes('testkunde4@example.invalid'), 'keine zweite Mail an Kunde 4');
  assert.deepEqual(r.nachgetragen, []);
  assert.ok(r.uebersprungen.some(e => e.orderName === '#T4' && e.grund === 'Versand läuft gerade'));
  assert.deepEqual(nachgefasst(u, 4).filter(s => s.zustand !== 'offen'), [], 'kein Zeitleisten-Schritt fuer den laufenden Klick');
  const v = leseVersand(versandPfad(u.dir));
  assert.deepEqual(v.sendungen.filter(x => x.id === 'klick-test-2').map(x => x.status), ['sendet']);
});

test('Lauf: einen nachgetragenen fremden Eintrag, den "Jetzt senden" inzwischen auf "fehler" setzt, schreibt der Lauf nicht wieder ueber', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  // Haengt seit 30 Minuten auf "sendet": sieht aus wie ein abgebrochener Versand, der Lauf traegt nach.
  const klick = { id: 'klick-test-3', am: '2026-01-11T09:00:00.000Z', orderId: ORDER(4), orderName: '#T4', stufe: 'erste', an: 'testkunde4@example.invalid', betreff: 'x', von: 'Anna', status: 'sendet', messageId: null, fehler: null };
  schreibeVersand(versandPfad(u.dir), { ersterVersandAm: null, letzterLauf: null, sendungen: [klick] });
  let erste = true;
  const senden = async () => {
    if (erste) {
      erste = false;
      // Der Klick (anderer Prozess) bekommt jetzt die eindeutige Ablehnung und schreibt "fehler".
      const v = leseVersand(versandPfad(u.dir));
      const i = v.sendungen.findIndex(x => x.id === 'klick-test-3');
      v.sendungen[i] = { ...klick, status: 'fehler', fehler: 'abgelehnt' };
      schreibeVersand(versandPfad(u.dir), v);
    }
    return { messageId: '<lauf@example.invalid>' };
  };
  const r = await u.api.kundenNachfassenSenden({ senden });
  assert.deepEqual(r.nachgetragen.map(e => e.orderName), ['#T4']);
  const v = leseVersand(versandPfad(u.dir));
  assert.deepEqual(v.sendungen.filter(x => x.id === 'klick-test-3').map(x => [x.status, x.fehler]), [['fehler', 'abgelehnt']]);
});

test('Lauf: nach langer Pause sucht der Postfach-Abgleich bis zur aeltesten Sendung im Protokoll zurueck', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  const alt = { id: 'alt-1', am: '2025-11-05T10:00:00.000Z', orderId: 'gid://shopify/Order/99', orderName: '#T99', stufe: 'erste', an: 'andere@example.invalid', betreff: 'x', status: 'vermerkt', messageId: '<alt@example.invalid>', fehler: null };
  schreibeVersand(versandPfad(u.dir), { ersterVersandAm: alt.am, letzterLauf: null, sendungen: [alt] });
  await u.api.kundenNachfassenSenden({ senden: async () => ({ messageId: '<lauf@example.invalid>' }) });
  // 05.11.2025 10:00 bis 11.01.2026 09:30: knapp 67 Tage, plus ein Tag Puffer.
  assert.deepEqual(u.gesucht[0], ['(abmelden OR abmeldung) -from:me newer_than:68d', 'from:(mailer-daemon OR postmaster) newer_than:68d']);
});

const UNKLAR = { id: 'unklar-1', am: '2026-01-10T09:30:00.000Z', orderId: ORDER(2), orderName: '#T2', stufe: 'erste', an: 'testkunde2@example.invalid', betreff: 'Ihre Muster – passt die Farbe?', status: 'sendet', unklar: true, messageId: null, fehler: 'Zeitlimit' };

test('Lauf: unklare Zustellung im Gesendet-Ordner gefunden -> gesendet, Zeitleiste nachgetragen, nie erneut gesendet', async () => {
  const u = umgebung({ imGesendet: true });
  await musterUnterwegs(u);
  schreibeVersand(versandPfad(u.dir), { ersterVersandAm: null, letzterLauf: null, sendungen: [UNKLAR] });
  const an = [];
  const r = await u.api.kundenNachfassenSenden({ senden: async (_z, m) => { an.push(...m.an); return { messageId: '<n@example.invalid>' }; } });
  assert.ok(!an.includes('testkunde2@example.invalid'), 'keine zweite Mail');
  assert.deepEqual(r.fehler, []);
  assert.deepEqual(r.unklar, []);
  assert.deepEqual(r.nachgetragen.map(e => e.orderName), ['#T2']);
  const e = leseVersand(versandPfad(u.dir)).sendungen.find(x => x.id === 'unklar-1');
  assert.equal(e.status, 'vermerkt');
  assert.equal(e.unklar, undefined);
  assert.match(u.gesucht.flat().find(q => q.startsWith('in:sent ')), /^in:sent to:testkunde2@example\.invalid subject:"Ihre Muster – passt die Farbe\?" after:2026\/01\/09$/);
});

test('Lauf: unklare Zustellung nicht gefunden -> genau einmal gemeldet, kein Fehler, nie erneut gesendet', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  schreibeVersand(versandPfad(u.dir), { ersterVersandAm: null, letzterLauf: null, sendungen: [UNKLAR] });
  const an = [];
  const senden = async (_z, m) => { an.push(...m.an); return { messageId: '<n@example.invalid>' }; };
  const r1 = await u.api.kundenNachfassenSenden({ senden });
  assert.deepEqual(r1.unklar.map(x => x.orderName), ['#T2']);
  assert.deepEqual(r1.fehler, [], 'unklar allein faerbt den Lauf nicht rot');
  const r2 = await u.api.kundenNachfassenSenden({ senden });
  assert.deepEqual(r2.unklar, [], 'zweite Meldung bleibt aus');
  assert.deepEqual(r2.fehler, []);
  assert.ok(!an.includes('testkunde2@example.invalid'));
  const e = leseVersand(versandPfad(u.dir)).sendungen.find(x => x.id === 'unklar-1');
  assert.equal(e.unklar, true);
  assert.equal(e.unklarGemeldet, true);
});

test('Lauf: Zeitueberschreitung beim Senden -> Eintrag unklar und schon gemeldet; naechster Lauf meldet nicht erneut', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  const r1 = await u.api.kundenNachfassenSenden({ senden: async (_z, m) => { if (m.an[0] === 'testkunde2@example.invalid') throw Object.assign(new Error('Keine Antwort vom Mailserver innerhalb von 60 s'), { unklar: true }); return { messageId: '<n@example.invalid>' }; } });
  assert.equal(r1.fehler.length, 1);
  const r2 = await u.api.kundenNachfassenSenden({ senden: async () => assert.fail('nichts mehr zu senden') });
  assert.deepEqual([r2.fehler.length, r2.unklar.length], [0, 0]);
});
