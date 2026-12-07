import '../../docs/ai-dashboard/tests/_testumgebung.mjs'; // vor Server-Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../scripts/dashboard-api.mjs';
import { absagenPfad, leseAbsagen, schreibeAbsagen } from '../lib/muster-absagen.mjs';
import { absagenJeAuftrag, gesendetSuche, mailFuer, notizText, offeneEntwuerfe, packstationNachziehen, TAGE } from '../lib/muster-entwurf.mjs';
import { musterEntwurfLauf } from '../scripts/muster-entwurf.mjs';

// Ausschliesslich erfundene Kunden, Anschriften und Artikel; Shopify und IMAP sind ersetzt.
const ABSAGE = '2026-10-20T08:00:00.000Z';
const JETZT = new Date('2026-10-21T12:00:00Z');
const ZUGANG = { zugang: { absender: 'kontakt@example.invalid', absenderName: 'Teppich Paradies' } };

// --- Bestellungen wie in docs/ai-dashboard/tests/muster-packen-api.test.mjs -------------------
const quelle = { id: 'gid://shopify/ProductVariant/100', sku: 'ORIG-B', title: 'Sand', metafields: { nodes: [] }, product: { id: 'gid://shopify/Product/100', handle: 'testlinea-sand', title: 'Testlinea Sand – Klickvinyl', productType: 'Klickvinyl', metafields: { nodes: [] } } };
const FARBE = { 'GESPERRT-1': 'Rot (031)', 'GESPERRT-2': 'Grau (033)', 'FREI-1': 'Blau (032)' };
const einMuster = (id, sku) => ({ id: `gid://shopify/LineItem/${id}`, sku: `M-${sku}`, title: 'Muster Testlinea', variantTitle: FARBE[sku], quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1,
  customAttributes: [], originalUnitPriceSet: { shopMoney: { amount: '0', currencyCode: 'EUR' } },
  variant: { id: 'gid://shopify/ProductVariant/900', sku: `M-${sku}`, title: FARBE[sku], metafields: { nodes: [] }, product: { handle: 'muster-testlinea', title: 'Kostenloses Muster', productType: 'Musterservice', metafields: { nodes: [] } } } });
// `email` ist die Kontaktadresse der Bestellung (order.email), `profil` die Adresse im Kundenprofil (customer.email).
const bestellung = (n, positionen, { kunde = 700, email = `kunde${kunde}@example.invalid`, profil = `profil${kunde}@example.invalid`, betrag = '0' } = {}) => ({ id: `gid://shopify/Order/${n}`, name: `#T${n}`, createdAt: '2026-10-18T06:00:00Z', cancelledAt: null,
  displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', tags: [], customAttributes: [], email,
  customer: { id: `gid://shopify/Customer/${kunde}`, displayName: `Testkunde ${kunde}`, email: profil },
  shippingAddress: { name: `Testkunde ${kunde}`, address1: `Testweg ${kunde}`, address2: null, zip: '00000', city: 'Musterstadt', country: 'Germany' },
  totalPriceSet: { shopMoney: { amount: betrag, currencyCode: 'EUR' } }, fulfillments: [], lineItems: { nodes: positionen } });
const ohneZugang = () => ({ proxy: { execute: async () => { throw new Error('kein Zugang im Test'); } }, art: 'client-credentials' });
const sperre = sku => ({ sku: `M-${sku}`, am: ABSAGE, von: 'Postfach-Automatik', grund: 'nicht verfuegbar', orderId: null, shopify: { geschrieben: false, aenderungMoeglich: false, fehler: 'Lieferant meldet', fehlerGrund: 'lieferant-meldet' } });
const absage = (id, skus, auftraege, extra = {}) => ({ [id]: { am: ABSAGE, id, absage: true, betreff: 'AW: Musterbestellung', datum: ABSAGE, skus: skus.map(s => `M-${s}`), offen: [], auftraege, ...extra } });

/** Privater Wegwerfordner mit Bestellungen, Sperren und Absagen; echte Serverlogik darauf. */
function umgebung(t, orders, { gesperrt = ['GESPERRT-1'], mails = absage('a1', ['GESPERRT-1'], ['#T801']) } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-muster-entwurf-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'));
  fs.mkdirSync(path.join(dir, 'lexikon'));
  fs.writeFileSync(path.join(dir, 'bestelluebersicht/orders.json'), JSON.stringify({ orders, quellvarianten: [quelle] }));
  fs.writeFileSync(path.join(dir, 'lexikon/produkte.json'), JSON.stringify({ produkte: [] }));
  fs.writeFileSync(path.join(dir, 'mustersperre.json'), JSON.stringify({ ereignisse: gesperrt.map(sperre) }));
  schreibeAbsagen(absagenPfad(dir), { version: 1, mails });
  const api = createApi({ root: dir, privatDirPath: dir, gh: async () => '', rebuild: async () => null, shopifyZugang: ohneZugang, now: () => JETZT });
  return { dir, api };
}

/**
 * Wirkt wie das Postfach: abgelegte Entwuerfe liegen in `mails` (Message-ID -> Faden). "Gesendet" sind die
 * Message-IDs in `gesendet` und die Faeden in `gesendeteFaeden` (Gmail hat beim Absenden eine neue Message-ID vergeben).
 * `ohneFaden`: die Faden-Suche liefert keinen X-GM-THRID.
 */
function postfach() {
  const p = { abgelegt: [], suchen: [], mails: new Map(), gesendet: new Set(), gesendeteFaeden: new Set(), ohneFaden: false };
  p.deps = {
    zugangLesen: () => ZUGANG,
    ablegen: async (_z, daten) => { p.abgelegt.push(String(daten)); p.mails.set(kopf(String(daten), 'Message-ID'), (0xa00 + p.mails.size).toString(16)); },
    faden: async (_z, id) => ({ gefunden: p.mails.has(id), thread: p.mails.has(id) && !p.ohneFaden ? p.mails.get(id) : null }),
    suchen: async (_z, suchen) => {
      p.suchen.push(...suchen);
      return suchen.map(q => (typeof q === 'string'
        ? ([...p.gesendet].some(id => q === gesendetSuche(id)) ? ['1'] : [])
        : (/^in:sent after:\d+$/.test(q.roh) && p.gesendeteFaeden.has(q.thread) ? ['2'] : [])));
    },
  };
  return p;
}
const lauf = (dir, api, p, extra = {}) => musterEntwurfLauf({ privat: dir, jetzt: JETZT, env: {}, ...extra, deps: { ...p.deps, api, ...(extra.deps || {}) } });
/** Takt vermerkt "gesendet", der Dashboard-Dienst bucht (musterEntwurfNachziehen), der naechste Takt meldet. */
async function takt(dir, api, p, extra = {}) {
  const vermerkt = await lauf(dir, api, p, extra);
  await api.musterEntwurfNachziehen();
  const r = await lauf(dir, api, p, extra);
  return { ...r, vermerkt };
}
const entwuerfe = dir => Object.values(leseAbsagen(absagenPfad(dir)).entwuerfe || {});
const statusVon = dir => {
  const f = path.join(dir, 'auftragsstatus.json');
  if (!fs.existsSync(f)) return [];
  const s = JSON.parse(fs.readFileSync(f, 'utf8'));
  return Object.values(s.positionen || s).filter(e => e?.lineItemId).map(e => [e.lineItemId, e.status]).sort();
};
const kopf = (daten, name) => new RegExp(`^${name}: (.*)$`, 'mi').exec(daten)?.[1];
const rumpf = daten => Buffer.from(daten.split('\r\n\r\n').slice(1).join('').replace(/\s+/g, ''), 'base64').toString('utf8');
const L = n => `gid://shopify/LineItem/${n}`;

// --- Regeln ----------------------------------------------------------------------------------

test('Regeln: Anlass nur aus sicheren Absagen der letzten 30 Tage, Suche nur nach der eigenen Message-ID', () => {
  const ablage = { mails: {
    ...absage('a', ['X'], ['#1']),
    ...absage('b', ['Y'], ['#2'], { offen: ['Linie Farbe 9'] }),
    ...absage('c', ['Z'], ['#3'], { datum: '2026-08-01T08:00:00Z' }),
    d: { absage: false, datum: ABSAGE },
  } };
  const je = absagenJeAuftrag(ablage, JETZT);
  assert.deepEqual([...je.keys()], ['#1', '#2']);
  assert.equal(je.get('#1').unklar, false);
  assert.equal(je.get('#2').unklar, true, 'nicht zugeordneter Artikel in der Absage');
  assert.equal(TAGE, 30);
  assert.equal(gesendetSuche('<muster-absage.abc-1@example.invalid>'), 'in:sent rfc822msgid:muster-absage.abc-1@example.invalid');
  assert.throws(() => gesendetSuche('<a b"@x>'));
  assert.equal(notizText('2026-10-20T13:30:00.000Z', 'Testlinea: Rot'), 'Nicht verfügbar: Testlinea: Rot – Kunde am 20.10. per Mail informiert');
  const m = mailFuer({ name: 'Testkunde 700', auftrag: '#T801', positionen: [{ bestellt: { titel: 'Muster Testlinea', farbe: 'Rot' }, lagerErsatz: [{ farbe: 'Gelb', frei: 3 }] }] });
  assert.equal(m.betreff, 'Ihre Musterbestellung bei Teppich Paradies (#T801)');
  assert.match(m.text, /– Testlinea: Rot/);
  assert.match(m.text, /sofort da .*Gelb/);
  assert.deepEqual(offeneEntwuerfe({ entwuerfe: { x: { status: 'entwurf', messageId: '<a@b>', am: '2026-09-01T00:00:00Z' } } }, JETZT), [], 'aelter als 30 Tage');
});

// --- Lauf gegen die echte Serverlogik (Wegwerfordner) ------------------------------------------

test('Entwurf angelegt: an die Adresse der Bestellung, nur das gesperrte Muster, eigene Message-ID gemerkt; kein zweiter', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1'), einMuster(8012, 'FREI-1')])]);
  const p = postfach();
  const r = await lauf(dir, api, p);
  assert.equal(r.ok, true, r.meldung);
  assert.equal(r.angelegt, 1);
  assert.equal(p.abgelegt.length, 1);
  const d = p.abgelegt[0];
  assert.equal(kopf(d, 'To'), 'kunde700@example.invalid');
  assert.equal(kopf(d, 'Subject'), 'Ihre Musterbestellung bei Teppich Paradies (#T801)');
  const text = rumpf(d);
  assert.match(text, /Guten Tag Testkunde 700,/);
  assert.match(text, /– Testlinea: Rot \(031\)/);
  assert.doesNotMatch(text, /Blau/, 'das lieferbare Muster steht nicht darin');
  const [e] = entwuerfe(dir);
  assert.deepEqual([e.auftrag, e.orderId, e.lineItemIds, e.status, e.am], ['#T801', 'gid://shopify/Order/801', [L(8011)], 'entwurf', JETZT.toISOString()]);
  assert.equal(kopf(d, 'Message-ID'), e.messageId);
  assert.match(e.messageId, /^<muster-absage\.[0-9a-f-]+@example\.invalid>$/);
  assert.deepEqual(statusVon(dir), [], 'nichts gebucht');

  // Nicht gesendet: nichts aendert sich, kein zweiter Entwurf.
  const zweiter = await lauf(dir, api, p);
  assert.equal(zweiter.angelegt, 0);
  assert.equal(p.abgelegt.length, 1);
  assert.deepEqual(p.suchen, [gesendetSuche(e.messageId), { thread: e.thread, roh: `in:sent after:${Math.floor(JETZT.getTime() / 1000)}` }]);
  assert.match(zweiter.meldung, /1 Entwurf\/Entwürfe noch nicht gesendet/);
  assert.deepEqual(statusVon(dir), []);
  assert.equal(entwuerfe(dir)[0].status, 'entwurf');
  assert.equal(api.kundenMusterPacken().kunden[0].muster.length, 2);
});

test('Gesendet, weiteres Muster im Umschlag: "ohne-muster" fuer genau die gemerkte Position; danach nichts mehr', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1'), einMuster(8012, 'FREI-1')])]);
  const p = postfach();
  await lauf(dir, api, p);
  p.gesendet.add(entwuerfe(dir)[0].messageId);
  const r = await takt(dir, api, p);
  assert.equal(r.erledigt, 1, r.meldung);
  assert.match(r.meldung, /#T801: Kunde informiert, ohne Muster weiter: Testlinea: Rot \(031\)/);
  assert.deepEqual(statusVon(dir), [[L(8011), 'erledigt']]);
  assert.deepEqual(api.kundenMusterPacken().kunden[0].muster.map(m => m.lineItemId), [L(8012)], 'das andere geht raus');
  assert.deepEqual(entwuerfe(dir).map(e => [e.status, e.aktionen.length, e.gesendetAm]), [['erledigt', 1, JETZT.toISOString()]]);
  const dritter = await lauf(dir, api, p);
  assert.equal(dritter.erledigt + dritter.angelegt, 0);
  assert.equal(p.abgelegt.length, 1, 'kein neuer Entwurf fuer erledigte Positionen');
  assert.deepEqual(statusVon(dir), [[L(8011), 'erledigt']]);
});

test('Gesendet, nur gesperrte Muster: Schritt "Muster nicht verfuegbar" mit Notiz, ohne Shop-Sperre', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1')])]);
  const p = postfach();
  await lauf(dir, api, p);
  const sperreVorher = fs.readFileSync(path.join(dir, 'mustersperre.json'), 'utf8');
  p.gesendet.add(entwuerfe(dir)[0].messageId);
  const r = await takt(dir, api, p);
  assert.equal(r.erledigt, 1, r.meldung);
  assert.match(r.meldung, /#T801: Kunde informiert, abgeschlossen: Muster nicht verfügbar/);
  assert.deepEqual(api.kundenMusterPacken().kunden, [], 'Umschlag ist weg');
  const ev = fs.readFileSync(path.join(dir, 'auftragsverlauf.json'), 'utf8');
  assert.match(ev, /muster_nicht_verfuegbar/);
  assert.match(ev, /Nicht verfügbar: [^"]*Rot \(031\) – Kunde am 21\.10\. per Mail informiert/);
  assert.match(ev, /Postfach-Automatik/);
  assert.equal(fs.readFileSync(path.join(dir, 'mustersperre.json'), 'utf8'), sperreVorher, 'keine Shop-Sperre ohne TP_MUSTER_ABSAGEN_SPERREN=an');
  assert.equal(entwuerfe(dir)[0].status, 'erledigt');
});

test('Von Hand statt Entwurf: bezahlter Musterversand, keine Adresse, unsichere Absage, Sperre ohne Absage - je einmal', async t => {
  const { dir, api } = umgebung(t, [
    bestellung(801, [einMuster(8011, 'GESPERRT-1')], { kunde: 701, betrag: '4.99' }),
    bestellung(802, [einMuster(8021, 'GESPERRT-1')], { kunde: 702, email: null }),
    bestellung(803, [einMuster(8031, 'GESPERRT-1')], { kunde: 703 }),
    bestellung(804, [einMuster(8041, 'GESPERRT-2')], { kunde: 704 }),
  ], { gesperrt: ['GESPERRT-1', 'GESPERRT-2'], mails: {
    ...absage('a1', ['GESPERRT-1'], ['#T801', '#T802']),
    ...absage('a2', ['GESPERRT-1'], ['#T803'], { grund: 'gemischte Antwort' }),
    ...absage('a3', ['GESPERRT-1'], ['#T804']),
  } });
  const p = postfach();
  const r = await lauf(dir, api, p);
  assert.equal(r.angelegt, 0);
  assert.equal(p.abgelegt.length, 0, 'kein Entwurf');
  const grund = Object.fromEntries(r.vonHand.map(v => v.split(': ')));
  assert.match(grund['#T801'], /Musterversand bezahlt/);
  assert.match(grund['#T802'], /keine verwendbare E-Mail-Adresse in der Bestellung/);
  assert.match(grund['#T803'], /nicht eindeutig zugeordnet/);
  assert.match(grund['#T804'], /ohne sichere Absage/);
  assert.deepEqual(entwuerfe(dir).map(e => e.status), ['von-hand', 'von-hand', 'von-hand', 'von-hand']);
  assert.deepEqual(statusVon(dir), []);
  const zweiter = await lauf(dir, api, p);
  assert.deepEqual(zweiter.vonHand, [], 'jeder Fall nur einmal gemeldet');
  assert.equal(p.abgelegt.length, 0);
});

test('Nach dem Entwurf kommt ein weiteres gesperrtes Muster dazu: nur die gemerkte Position, kein Abschluss', async t => {
  // a) Im Umschlag bleibt ein lieferbares Muster: die gemerkte Position geht "ohne-muster", die neue bleibt gesperrt.
  {
    const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1'), einMuster(8012, 'GESPERRT-2'), einMuster(8013, 'FREI-1')])]);
    const p = postfach();
    await lauf(dir, api, p);
    assert.deepEqual(entwuerfe(dir)[0].lineItemIds, [L(8011)]);
    // Neue Absage und Sperre fuer GESPERRT-2, dann sendet ein Mensch den ersten Entwurf.
    fs.writeFileSync(path.join(dir, 'mustersperre.json'), JSON.stringify({ ereignisse: [sperre('GESPERRT-1'), sperre('GESPERRT-2')] }));
    const ablage = leseAbsagen(absagenPfad(dir));
    schreibeAbsagen(absagenPfad(dir), { ...ablage, mails: { ...ablage.mails, ...absage('a2', ['GESPERRT-2'], ['#T801']) } });
    p.gesendet.add(entwuerfe(dir)[0].messageId);
    const r = await takt(dir, api, p);
    assert.equal(r.erledigt, 1, r.meldung);
    assert.deepEqual(statusVon(dir), [[L(8011), 'erledigt']], 'nur die gemerkte Position');
    const muster = api.kundenMusterPacken().kunden[0].muster;
    assert.deepEqual(muster.map(m => [m.lineItemId, !!m.gesperrt]), [[L(8012), true], [L(8013), false]]);
    assert.equal(p.abgelegt.length, 2, 'eigener Entwurf nur fuer die neue Position');
    assert.deepEqual(entwuerfe(dir).find(e => e.status === 'entwurf').lineItemIds, [L(8012)]);
    assert.doesNotMatch(rumpf(p.abgelegt[1]), /Rot \(031\)/, 'die schon gemeldete Farbe nicht noch einmal');
  }
  // b) Nur gesperrte Muster: kein Abschluss (die neue Position wuerde mit abgeschlossen) - von Hand.
  {
    const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1'), einMuster(8012, 'GESPERRT-2')])]);
    const p = postfach();
    await lauf(dir, api, p);
    fs.writeFileSync(path.join(dir, 'mustersperre.json'), JSON.stringify({ ereignisse: [sperre('GESPERRT-1'), sperre('GESPERRT-2')] }));
    p.gesendet.add(entwuerfe(dir)[0].messageId);
    const r = await takt(dir, api, p);
    assert.equal(r.erledigt, 0);
    assert.match(r.vonHand.join(' '), /#T801: Entwurf gesendet, seit dem Entwurf ist ein weiteres Muster dieser Bestellung gesperrt/);
    assert.deepEqual(statusVon(dir), [], 'nichts gebucht');
    assert.equal(fs.existsSync(path.join(dir, 'auftragsverlauf.json')), false, 'kein Schritt');
    assert.equal(api.kundenMusterPacken().kunden[0].muster.length, 2);
  }
});

test('Ein Fehler bei einem Fall haelt die anderen nicht auf', async t => {
  const { dir, api } = umgebung(t, [
    bestellung(801, [einMuster(8011, 'GESPERRT-1'), einMuster(8012, 'FREI-1')], { kunde: 701 }),
    bestellung(802, [einMuster(8021, 'GESPERRT-1'), einMuster(8022, 'FREI-1')], { kunde: 702 }),
  ], { mails: absage('a1', ['GESPERRT-1'], ['#T801', '#T802']) });
  const p = postfach();
  // Der erste Entwurf scheitert beim Ablegen, der zweite nicht.
  let n = 0;
  const r1 = await lauf(dir, api, p, { deps: { ablegen: async (z, daten) => { n += 1; if (n === 1) throw new Error('Netz weg'); return p.deps.ablegen(z, daten); } } });
  assert.equal(r1.ok, false);
  assert.equal(r1.angelegt, 1);
  assert.match(r1.vonHand.join(' '), /Entwurf nicht sicher angelegt \(Netz weg\)/);
  const wartend = entwuerfe(dir).find(e => e.abgelegt === false);
  assert.ok(wartend?.nachricht, 'gemerkt mit Nachricht, aber nicht als abgelegt bestaetigt');
  const r2 = await lauf(dir, api, p);
  assert.equal(r2.angelegt, 1, 'naechster Takt holt ihn nach');
  assert.equal(kopf(p.abgelegt.at(-1), 'Message-ID'), wartend.messageId, 'mit derselben Message-ID');
  assert.deepEqual(entwuerfe(dir).map(e => [e.abgelegt, 'nachricht' in e]), [[true, false], [true, false]]);
  // Beide gesendet; die Packstation scheitert beim ersten Auftrag.
  for (const e of entwuerfe(dir)) p.gesendet.add(e.messageId);
  const echt = api.kundenMusterPackenSchreiben.bind(api);
  const kaputt = Object.create(api);
  kaputt.kundenMusterPackenSchreiben = async (payload, b) => { if (payload.lineItemId === L(8011)) throw new Error('Platte voll'); return echt(payload, b); };
  const r3 = await takt(dir, kaputt, p);
  assert.equal(r3.erledigt, 1);
  assert.match(r3.vonHand.join(' '), /#T801: Entwurf gesendet, Platte voll/);
  assert.deepEqual(statusVon(dir), [[L(8021), 'erledigt']]);
  assert.deepEqual(entwuerfe(dir).map(e => [e.auftrag, e.status]).sort(), [['#T801', 'fehler'], ['#T802', 'erledigt']]);
  const r4 = await takt(dir, api, p);
  assert.equal(r4.erledigt, 0, 'jeder Fall nur einmal');
  assert.deepEqual(statusVon(dir), [[L(8021), 'erledigt']]);
});

test('Abschalter, Trockenlauf, ohne Zugang, nach 30 Tagen', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1')])]);
  const p = postfach();
  const ablageVorher = fs.readFileSync(absagenPfad(dir), 'utf8');
  const aus = await lauf(dir, api, p, { env: { TP_MUSTER_ENTWURF: 'aus' } });
  assert.match(aus.meldung, /abgeschaltet \(TP_MUSTER_ENTWURF=aus\)/);
  const trocken = await lauf(dir, api, p, { trocken: true });
  assert.match(trocken.meldung, /^TROCKEN · #T801: Entwurf „Ihre Musterbestellung bei Teppich Paradies \(#T801\)“ \(1 Muster\)/);
  const ohne = await lauf(dir, api, p, { deps: { zugangLesen: () => ({ zugang: null, hinweis: 'fehlt' }) } });
  assert.match(ohne.meldung, /kein Postfach-Zugang/);
  assert.equal(p.abgelegt.length, 0);
  assert.equal(fs.readFileSync(absagenPfad(dir), 'utf8'), ablageVorher, 'Merkliste unveraendert');

  // Entwurf liegt seit 31 Tagen, niemand hat ihn gesendet (geloescht): bleibt stehen, wird nicht mehr gesucht,
  // kein neuer Entwurf fuer dieselben Positionen - auch wenn eine neue Absage kommt.
  await lauf(dir, api, p);
  assert.equal(p.abgelegt.length, 1);
  const spaeter = new Date(JETZT.getTime() + 31 * 24 * 3600_000);
  const ablage = leseAbsagen(absagenPfad(dir));
  schreibeAbsagen(absagenPfad(dir), { ...ablage, mails: { ...ablage.mails, ...absage('a9', ['GESPERRT-1'], ['#T801'], { datum: spaeter.toISOString(), am: spaeter.toISOString() }) } });
  p.suchen.length = 0;
  const r = await musterEntwurfLauf({ privat: dir, jetzt: spaeter, env: {}, deps: { ...p.deps, api } });
  assert.deepEqual(p.suchen, []);
  assert.equal(p.abgelegt.length, 1);
  assert.equal(r.angelegt, 0);
  assert.deepEqual(entwuerfe(dir).map(e => e.status), ['abgelaufen']);
});

test('Gesendet ueber den Faden: andere Message-ID im Ordner "Gesendet" zaehlt; Faden ohne Gesendetes nicht', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1'), einMuster(8012, 'FREI-1')])]);
  const p = postfach();
  await lauf(dir, api, p);
  const [e] = entwuerfe(dir);
  assert.equal(e.thread, p.mails.get(e.messageId), 'Faden beim Anlegen gemerkt');
  assert.equal(e.abgelegt, true);
  // Faden ohne gesendete Nachricht (nur ein fremder Faden ist gesendet): nichts.
  p.gesendeteFaeden.add('fff');
  const nichts = await takt(dir, api, p);
  assert.equal(nichts.erledigt, 0);
  assert.deepEqual(p.suchen.slice(-2), [gesendetSuche(e.messageId), { thread: e.thread, roh: `in:sent after:${Math.floor(JETZT.getTime() / 1000)}` }]);
  assert.deepEqual(statusVon(dir), []);
  // Im Faden liegt jetzt eine gesendete Nachricht mit anderer Message-ID: gilt als gesendet.
  p.gesendeteFaeden.add(e.thread);
  const r = await takt(dir, api, p);
  assert.equal(r.erledigt, 1, r.meldung);
  assert.deepEqual(statusVon(dir), [[L(8011), 'erledigt']]);
});

test('Faden nicht ermittelbar: Hinweis, kein Fehler; gesendet dann nur ueber die Message-ID', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1'), einMuster(8012, 'FREI-1')])]);
  const p = postfach();
  p.ohneFaden = true;
  const r = await lauf(dir, api, p);
  assert.equal(r.ok, true);
  assert.equal(r.angelegt, 1);
  assert.match(r.meldung, /Hinweis: #T801: Gmail-Faden nicht ermittelt/);
  const [e] = entwuerfe(dir);
  assert.equal(e.thread, null);
  await lauf(dir, api, p);
  assert.deepEqual(p.suchen, [gesendetSuche(e.messageId)], 'nur die Message-ID');
  p.gesendet.add(e.messageId);
  assert.equal((await takt(dir, api, p)).erledigt, 1);
});

test('Zeitueberschreitung nach dem Ablegen: naechster Takt findet den Entwurf, kein zweiter', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1')])]);
  const p = postfach();
  const r1 = await lauf(dir, api, p, { deps: { ablegen: async (z, daten) => { await p.deps.ablegen(z, daten); throw new Error('Zeitüberschreitung'); } } });
  assert.equal(r1.ok, false);
  assert.equal(entwuerfe(dir)[0].abgelegt, false);
  const r2 = await lauf(dir, api, p);
  assert.equal(r2.angelegt, 0);
  assert.equal(p.abgelegt.length, 1, 'kein zweiter Entwurf');
  assert.deepEqual(entwuerfe(dir).map(e => [e.abgelegt, e.thread, 'nachricht' in e]), [[true, p.mails.get(entwuerfe(dir)[0].messageId), false]]);
});

test('E-Mail-Adresse: Kontaktadresse der Bestellung (order.email), nicht das Kundenprofil; fehlt sie, von Hand', async t => {
  const { dir, api } = umgebung(t, [
    bestellung(801, [einMuster(8011, 'GESPERRT-1')], { kunde: 701, email: 'bestellung801@example.invalid', profil: 'profil701@example.invalid' }),
    bestellung(802, [einMuster(8021, 'GESPERRT-1')], { kunde: 702, email: null, profil: 'profil702@example.invalid' }),
  ], { mails: absage('a1', ['GESPERRT-1'], ['#T801', '#T802']) });
  const p = postfach();
  const r = await lauf(dir, api, p);
  assert.equal(p.abgelegt.length, 1);
  assert.equal(kopf(p.abgelegt[0], 'To'), 'bestellung801@example.invalid');
  assert.match(r.vonHand.join(' '), /#T802: keine verwendbare E-Mail-Adresse in der Bestellung/, 'kein Rueckgriff aufs Profil');
});

test('Der Takt bucht nicht selbst: er vermerkt "gesendet", der Dashboard-Dienst bucht einmal, der Takt meldet', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1'), einMuster(8012, 'FREI-1')])]);
  const p = postfach();
  await lauf(dir, api, p);
  p.gesendet.add(entwuerfe(dir)[0].messageId);
  const vermerkt = await lauf(dir, api, p);
  assert.match(vermerkt.meldung, /#T801: Entwurf gesendet – Packstation folgt/);
  assert.deepEqual([entwuerfe(dir)[0].status, entwuerfe(dir)[0].sperren], ['gesendet', false]);
  assert.deepEqual(statusVon(dir), [], 'der Takt schreibt nicht in die Statusdateien');
  // Laeuft der Dienst nicht, sagt der Takt es nach zwei Stunden.
  const spaeter = new Date(JETZT.getTime() + 3 * 3600_000);
  const wartet = await musterEntwurfLauf({ privat: dir, jetzt: spaeter, env: {}, deps: { ...p.deps, api } });
  assert.match(wartet.meldung, /Hinweis: #T801: gesendet, die Packstation hat es noch nicht gebucht/);
  assert.deepEqual(await api.musterEntwurfNachziehen(), { neu: 1 });
  assert.deepEqual(await api.musterEntwurfNachziehen(), { neu: 0 }, 'jeder Fall nur einmal');
  assert.deepEqual(statusVon(dir), [[L(8011), 'erledigt']]);
  const r = await lauf(dir, api, p);
  assert.equal(r.erledigt, 1);
  assert.equal(entwuerfe(dir)[0].status, 'erledigt');
  assert.equal((await lauf(dir, api, p)).erledigt, 0, 'einmal gemeldet');
});

test('Ueberlappende Buchungslaeufe im Dienst: zweiter wird uebersprungen, nie "nicht-offen" ueber einen laufenden Fall', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1'), einMuster(8012, 'FREI-1')])]);
  const p = postfach();
  await lauf(dir, api, p);
  p.gesendet.add(entwuerfe(dir)[0].messageId);
  await lauf(dir, api, p);
  // a) Ueber die Dienst-Methode: der zweite Aufruf waehrend des ersten wird uebersprungen.
  const [erster, zweiter] = await Promise.all([api.musterEntwurfNachziehen(), api.musterEntwurfNachziehen()]);
  assert.deepEqual([erster, zweiter], [{ neu: 1 }, { neu: 0, uebersprungen: true }]);
  const stand = () => JSON.parse(fs.readFileSync(path.join(dir, 'muster-entwurf-packstation.json'), 'utf8')).faelle;
  assert.deepEqual(Object.values(stand()).map(f => f.status), ['erledigt']);
  assert.equal((await lauf(dir, api, p)).erledigt, 1);
});

test('Ueberlappung ohne Dienst-Sperre: der zweite Lauf sieht "in-arbeit" und schreibt kein Ergebnis darueber', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1'), einMuster(8012, 'FREI-1')])]);
  const p = postfach();
  await lauf(dir, api, p);
  p.gesendet.add(entwuerfe(dir)[0].messageId);
  await lauf(dir, api, p);
  const optionen = { privatDir: dir, jetzt: JETZT, env: {}, leseAblage: d => leseAbsagen(absagenPfad(d)) };
  // Beide Laeufe direkt, ohne die Sperre der Dienst-Methode: der erste bucht (await in der Serverlogik), der zweite
  // startet waehrenddessen und sieht nach dem lokalen Abschluss keine gesperrte Position mehr.
  const [a, b] = await Promise.all([packstationNachziehen(api, optionen), packstationNachziehen(api, optionen)]);
  assert.deepEqual([a.neu + b.neu], [1], 'genau ein Lauf hat gebucht');
  const faelle = JSON.parse(fs.readFileSync(path.join(dir, 'muster-entwurf-packstation.json'), 'utf8')).faelle;
  assert.deepEqual(Object.values(faelle).map(f => f.status), ['erledigt'], 'kein "nicht-offen" vom zweiten Lauf');
  assert.deepEqual(statusVon(dir), [[L(8011), 'erledigt']]);
  // Haengengebliebenes "in-arbeit" (Dienst neu gestartet): nach 30 Minuten Fehler, nie ein zweites Mal buchen.
  const [schluessel] = Object.keys(faelle);
  fs.writeFileSync(path.join(dir, 'muster-entwurf-packstation.json'), JSON.stringify({ version: 1, faelle: { [schluessel]: { status: 'in-arbeit', lauf: 'alt', am: JETZT.toISOString() } } }));
  const takt = await lauf(dir, api, p);
  assert.equal(takt.erledigt, 0, 'in-arbeit ist kein Ergebnis');
  assert.equal(entwuerfe(dir)[0].status, 'gesendet');
  await packstationNachziehen(api, { ...optionen, jetzt: new Date(JETZT.getTime() + 31 * 60_000) });
  const nach = JSON.parse(fs.readFileSync(path.join(dir, 'muster-entwurf-packstation.json'), 'utf8')).faelle[schluessel];
  assert.equal(nach.status, 'fehler');
  assert.match(nach.grund, /unterbrochen/);
});

test('Erneutes Ablegen nach gescheitertem Versuch: Muster nicht mehr gesperrt -> kein Entwurf, Fall geschlossen', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1')])]);
  const p = postfach();
  const r1 = await lauf(dir, api, p, { deps: { ablegen: async () => { throw new Error('Netz weg'); } } });
  assert.equal(r1.ok, false);
  assert.equal(entwuerfe(dir)[0].abgelegt, false);
  // Inzwischen wieder verfuegbar: die Sperre ist weg.
  fs.writeFileSync(path.join(dir, 'mustersperre.json'), JSON.stringify({ ereignisse: [] }));
  const r2 = await lauf(dir, api, p);
  assert.equal(p.abgelegt.length, 0, 'kein Entwurf');
  assert.equal(r2.angelegt, 0);
  assert.match(r2.meldung, /#T801: kein Entwurf mehr nötig/);
  assert.deepEqual(entwuerfe(dir).map(e => [e.status, 'nachricht' in e]), [['nicht-offen', false]]);
  assert.equal((await lauf(dir, api, p)).angelegt, 0);
});
