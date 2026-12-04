import '../../docs/ai-dashboard/tests/_testumgebung.mjs'; // vor Server-Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../scripts/dashboard-api.mjs';
import { absagenPfad, leseAbsagen, schreibeAbsagen } from '../lib/muster-absagen.mjs';
import { offeneFaelle, suche, empfaenger, belegMail, notizText, nenntFarben, bestellnummern, TAGE } from '../lib/muster-informiert.mjs';
import { musterInformiertLauf, fallAusfuehren } from '../scripts/muster-informiert.mjs';

// Ausschliesslich synthetische Kunden, Anschriften und Artikel; Shopify und IMAP sind ersetzt.
const EMAIL = 'packen@example.invalid';
const ABSAGE = '2026-10-20T08:00:00.000Z';
const JETZT = new Date('2026-10-21T12:00:00Z');

/** Gesendete Mail wie von IMAP. */
const gesendet = ({ an = `"Testkunde Packen" <${EMAIL}>`, betreff = 'Ihre Musterbestellung bei Teppich Paradies (#T801)', datum = 'Tue, 20 Oct 2026 15:30:00 +0200',
  text = 'Guten Tag,\n\nleider sind diese Muster derzeit nicht verfügbar:\n\nTestlinea: Rot\n\nViele Grüße' } = {}) => Buffer.from([
  'From: Teppich Paradies <kontakt@teppich-paradies.net>', `To: ${an}`, `Subject: ${betreff}`, `Date: ${datum}`, 'Message-ID: <s@teppich-paradies.net>',
  'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '', text,
].join('\r\n'));

// --- Bestellungen wie in docs/ai-dashboard/tests/muster-packen-api.test.mjs -------------------
const quelle = { id: 'gid://shopify/ProductVariant/100', sku: 'ORIG-B', title: 'Sand', metafields: { nodes: [] }, product: { id: 'gid://shopify/Product/100', handle: 'testlinea-sand', title: 'Testlinea Sand – Klickvinyl', productType: 'Klickvinyl', metafields: { nodes: [] } } };
const muster = id => ({ id: `gid://shopify/LineItem/${id}`, sku: 'TP-MUSTER-000', title: 'Kostenloses Muster', variantTitle: null, quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1,
  customAttributes: [{ key: '_Quellvariante_ID', value: '100' }], originalUnitPriceSet: { shopMoney: { amount: '0', currencyCode: 'EUR' } },
  variant: { id: 'gid://shopify/ProductVariant/900', sku: 'TP-MUSTER-000', title: 'Default Title', metafields: { nodes: [] }, product: { handle: 'kostenloses-muster', title: 'Kostenloses Muster', productType: 'Musterservice', metafields: { nodes: [] } } } });
const FARBE = { 'GESPERRT-1': 'Rot (031)', 'GESPERRT-2': 'Grau (033)', 'FREI-1': 'Blau (032)' };
const einMuster = (id, sku) => { const m = muster(id); return { ...m, sku: `M-${sku}`, title: 'Muster Testlinea', variantTitle: FARBE[sku], customAttributes: [], variant: { ...m.variant, sku: `M-${sku}`, title: FARBE[sku], product: { ...m.variant.product, handle: 'muster-testlinea' } } }; };
const bestellung = (n, positionen, createdAt = '2026-10-18T06:00:00Z') => ({ id: `gid://shopify/Order/${n}`, name: `#T${n}`, createdAt, cancelledAt: null, displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', tags: [], customAttributes: [],
  customer: { id: 'gid://shopify/Customer/700', displayName: 'Testkunde Packen', email: EMAIL },
  shippingAddress: { name: 'Testkunde Packen', address1: 'Testweg 7', address2: null, zip: '00000', city: 'Musterstadt', country: 'Germany' },
  totalPriceSet: { shopMoney: { amount: '0', currencyCode: 'EUR' } }, fulfillments: [], lineItems: { nodes: positionen } });
const ohneZugang = () => ({ proxy: { execute: async () => { throw new Error('kein Zugang im Test'); } }, art: 'client-credentials' });

/** Privater Wegwerfordner mit Bestellung, gesperrtem Muster und einer Absage zu #T801. */
function umgebung(t, orders) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-muster-informiert-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'));
  fs.mkdirSync(path.join(dir, 'lexikon'));
  fs.writeFileSync(path.join(dir, 'bestelluebersicht/orders.json'), JSON.stringify({ orders, quellvarianten: [quelle] }));
  fs.writeFileSync(path.join(dir, 'lexikon/produkte.json'), JSON.stringify({ produkte: [{ handle: 'testlinea-sand', titel: 'Testlinea', eigenschaften: { marke: 'Testlinea' }, varianten: [
    { id: 'gid://shopify/ProductVariant/101', sku: 'GESPERRT-1', farbe: 'Rot', titel: 'Rot', einkauf: { produktname: 'Lieferant Rot', farbnummer: '1' } },
    { id: 'gid://shopify/ProductVariant/102', sku: 'FREI-1', farbe: 'Blau', titel: 'Blau', einkauf: { produktname: 'Lieferant Blau', farbnummer: '2' } },
  ] }] }));
  const sperre = { sku: 'M-GESPERRT-1', am: ABSAGE, von: 'Postfach-Automatik', grund: 'nicht verfuegbar', orderId: null, shopify: { geschrieben: false, aenderungMoeglich: false, fehler: 'Lieferant meldet', fehlerGrund: 'lieferant-meldet' } };
  fs.writeFileSync(path.join(dir, 'mustersperre.json'), JSON.stringify({ ereignisse: [sperre] }));
  schreibeAbsagen(absagenPfad(dir), { version: 1, mails: { a1: { am: ABSAGE, id: 'a1', absage: true, betreff: 'AW: Musterbestellung', datum: ABSAGE, skus: ['M-GESPERRT-1'], offen: [], auftraege: ['#T801'] } } });
  const api = createApi({ root: dir, privatDirPath: dir, gh: async () => '', rebuild: async () => null, shopifyZugang: ohneZugang, now: () => JETZT });
  return { dir, api };
}

/** Lauf mit ersetztem Postfach; `mails` sind die gesendeten Mails, die die Suche liefert. */
function lauf(dir, api, mails, extra = {}) {
  const suchen = [];
  const r = musterInformiertLauf({ privat: dir, jetzt: JETZT, env: {}, ...extra, deps: { zugangLesen: () => ({ zugang: {} }), api,
    holen: async (_z, s) => { suchen.push(...s); return { nachrichten: mails.map((roh, i) => ({ id: `s${i}`, suche: 0, roh })) }; }, ...(extra.deps || {}) } });
  return r.then(x => ({ ...x, suchen }));
}

const statusVon = dir => {
  const f = path.join(dir, 'auftragsstatus.json');
  if (!fs.existsSync(f)) return [];
  const s = JSON.parse(fs.readFileSync(f, 'utf8'));
  return Object.values(s.positionen || s).filter(e => e?.lineItemId).map(e => [e.lineItemId, e.status]);
};

// --- Regeln ----------------------------------------------------------------------------------

test('Faelle: je Auftrag einer ab der juengsten Absage, gemerkte und zu alte fallen weg', () => {
  const ablage = { mails: {
    a: { absage: true, datum: '2026-10-10T08:00:00Z', auftraege: ['#1', '#2'] },
    b: { absage: true, datum: '2026-10-12T08:00:00Z', auftraege: ['#2'] },
    c: { absage: false, datum: '2026-10-12T08:00:00Z' },
    d: { absage: true, datum: '2026-08-01T08:00:00Z', auftraege: ['#3'] },
  }, informiert: { '#1|2026-10-10T08:00:00.000Z': { status: 'erledigt' } } };
  assert.deepEqual(offeneFaelle(ablage, JETZT), [{ schluessel: '#2|2026-10-12T08:00:00.000Z', auftrag: '#2', seit: '2026-10-12T08:00:00.000Z' }]);
  assert.equal(TAGE, 30);
});

test('Suche: nur Gesendet, nur schlichte Adressen, ASCII', () => {
  assert.match(suche(EMAIL, ABSAGE), /^in:sent \{to:packen@example\.invalid cc:packen@example\.invalid\} subject:Musterbestellung after:\d+$/);
  for (const e of ['', 'kein-at', 'a b@example.invalid', 'x@exämple.invalid', 'a@b)(c.de']) assert.equal(suche(e, ABSAGE), null, e);
});

test('Beleg: Empfaenger, nach der Absage, Betreff und "nicht verfuegbar" im neuen Teil', () => {
  const f = { email: EMAIL, seit: ABSAGE, auftrag: '#T801', farben: ['Rot (031)'] };
  const n = roh => [{ id: 'x', roh }];
  assert.deepEqual(belegMail(n(gesendet()), f), { id: 'x', datum: '2026-10-20T13:30:00.000Z' });
  assert.ok(belegMail(n(gesendet({ betreff: 'Re: Musterbestellung', text: 'Hallo,\nzu Ihrer Bestellung #T801: leider ist das Muster in Rot nicht mehr verfuegbar.' })), f)?.id, 'Antwort im Kundenthread, Nummer im Text');
  assert.ok(belegMail(n(gesendet({ an: `Andere <andere@example.invalid>, ${EMAIL.toUpperCase()}` })), f), 'Adresse in der Liste, Gross/Klein egal');
  assert.equal(belegMail(n(gesendet({ datum: 'Tue, 20 Oct 2026 09:59:00 +0200' })), f), null, 'vor der Absage');
  assert.equal(belegMail(n(gesendet({ an: 'Andere <andere@example.invalid>' })), f), null, 'andere Adresse');
  const nurCc = gesendet({ an: 'Andere <andere@example.invalid>' }).toString('latin1').replace('Subject:', `Cc: ${EMAIL}\r\nSubject:`);
  assert.ok(belegMail(n(Buffer.from(nurCc, 'latin1')), f), 'Kunde nur unter Cc');
  assert.equal(belegMail(n(gesendet({ an: `"${EMAIL}" <andere@example.invalid>` })), f), null, 'Adresse nur im Anzeigenamen');
  assert.equal(belegMail(n(gesendet({ betreff: 'Ihre Bestellung' })), f), null, 'Betreff ohne Musterbestellung');
  assert.equal(belegMail(n(gesendet({ text: 'Ihre Muster sind unterwegs.' })), f), null, 'kein "nicht verfuegbar"');
  assert.equal(belegMail(n(gesendet({ text: 'Danke!\n\nAm 20.10.2026 schrieb Kunde:\n> ist das Muster nicht verfügbar?' })), f), null, 'nur im Zitat');
  assert.deepEqual(empfaenger(gesendet({ an: `"Name, mit Komma" <${EMAIL}>` })), [EMAIL]);
  // Bezug zum Auftrag (Codex-Review #2596): andere Nummer -> ohne Bezug; ohne Nummer nur einzig und mit allen Farben.
  const ohneNr = gesendet({ betreff: 'Re: Ihre Musterbestellung', text: 'Hallo,\nleider ist Grau (Farbe 33) nicht verfügbar.' });
  assert.deepEqual(belegMail(n(gesendet({ betreff: 'Ihre Musterbestellung bei Teppich Paradies (#T8010)' })), f), { ohneBezug: true, datum: '2026-10-20T13:30:00.000Z' });
  assert.equal(belegMail(n(ohneNr), { ...f, farben: ['Grau (033)'], einzig: true }).id, 'x');
  assert.equal(belegMail(n(ohneNr), { ...f, farben: ['Grau (033)'], einzig: false }).ohneBezug, true, 'mehrere Auftraege an die Adresse');
  assert.equal(belegMail(n(ohneNr), { ...f, farben: ['Grau (033)', 'Beige (040)'], einzig: true }).farbenFehlen, true, 'nicht alle Farben');
  assert.deepEqual([bestellnummern('(#1192)'), bestellnummern('#11920'), bestellnummern('# 1192')], [['1192'], ['11920'], ['1192']]);
  assert.deepEqual([nenntFarben('farbe 033', ['Grau (033)']), nenntFarben('grau', ['Grau (033)']), nenntFarben('133 graubeige', ['Grau (033)']), nenntFarben('x', [])], [true, true, false, false]);
  assert.equal(notizText('2026-10-20T13:30:00.000Z'), 'Kunde am 20.10. per Mail informiert');
});

// --- Lauf gegen die echte Serverlogik (Wegwerfordner) ------------------------------------------

test('Mail gefunden, weiteres Muster im Umschlag: "ohne-muster" fuer das gesperrte, das andere bleibt; zweiter Lauf tut nichts', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1'), einMuster(8012, 'FREI-1')])]);
  const r = await lauf(dir, api, [gesendet()]);
  assert.equal(r.ok, true);
  assert.equal(r.erledigt, 1);
  assert.match(r.meldung, /#T801: ohne Muster weiter: Testlinea/);
  assert.deepEqual(r.suchen.length, 1);
  assert.deepEqual(statusVon(dir), [['gid://shopify/LineItem/8011', 'erledigt']], 'nur das gesperrte Muster');
  assert.deepEqual(api.kundenMusterPacken().kunden[0].muster.map(m => m.lineItemId), ['gid://shopify/LineItem/8012'], 'das andere kann raus');
  const merk = leseAbsagen(absagenPfad(dir)).informiert;
  assert.deepEqual(Object.values(merk).map(e => [e.auftrag, e.status, e.mail]), [['#T801', 'erledigt', '2026-10-20T13:30:00.000Z']]);
  assert.ok(leseAbsagen(absagenPfad(dir)).mails.a1, 'Absagen bleiben stehen');

  const zweiter = await lauf(dir, api, [gesendet()]);
  assert.equal(zweiter.erledigt, 0);
  assert.equal(zweiter.suchen.length, 0, 'kein IMAP mehr');
  assert.match(zweiter.meldung, /kein offener Fall/);
  assert.deepEqual(statusVon(dir), [['gid://shopify/LineItem/8011', 'erledigt']]);
});

test('Mail gefunden, nur das gesperrte Muster: Schritt "Muster nicht verfuegbar" mit Notiz, ohne Shop-Sperre', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1')])]);
  const sperreVorher = fs.readFileSync(path.join(dir, 'mustersperre.json'), 'utf8');
  const r = await lauf(dir, api, [gesendet()]);
  assert.equal(r.erledigt, 1);
  assert.match(r.meldung, /#T801: abgeschlossen: Muster nicht verfügbar/);
  assert.deepEqual(api.kundenMusterPacken().kunden, [], 'Umschlag ist weg');
  const verlauf = JSON.parse(fs.readFileSync(path.join(dir, 'auftragsverlauf.json'), 'utf8'));
  const ev = JSON.stringify(verlauf);
  assert.match(ev, /muster_nicht_verfuegbar/);
  assert.match(ev, /Nicht verfügbar: Testlinea: Rot \(031\) – Kunde am 20\.10\. per Mail informiert/);
  assert.match(ev, /Postfach-Automatik/);
  assert.equal(fs.readFileSync(path.join(dir, 'mustersperre.json'), 'utf8'), sperreVorher, 'keine Shop-Sperre ohne TP_MUSTER_ABSAGEN_SPERREN=an');
  const z = api.kundenBestellungen().zeilen.find(x => x.orderId === 'gid://shopify/Order/801');
  assert.equal(z.zeitleisteAbgeschlossen, true);
});

test('Keine Mail, Mail vor der Absage, abgeschaltet: nichts geschrieben, naechster Takt fragt wieder', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1'), einMuster(8012, 'FREI-1')])]);
  const ablageVorher = fs.readFileSync(absagenPfad(dir), 'utf8');
  const keine = await lauf(dir, api, []);
  assert.equal(keine.erledigt, 0);
  assert.match(keine.meldung, /1 Fall\/Fälle ohne gesendete Mail \(wartet\)/);
  const frueh = await lauf(dir, api, [gesendet({ datum: 'Mon, 19 Oct 2026 15:30:00 +0200' })]);
  assert.equal(frueh.erledigt, 0);
  const aus = await lauf(dir, api, [gesendet()], { env: { TP_MUSTER_INFORMIERT: 'aus' } });
  assert.match(aus.meldung, /abgeschaltet/);
  assert.equal(aus.suchen.length, 0);
  const trocken = await lauf(dir, api, [gesendet()], { trocken: true });
  assert.match(trocken.meldung, /TROCKEN · #T801: Kunde am 2026-10-20 informiert/);
  assert.deepEqual(statusVon(dir), [], 'nichts erledigt');
  assert.equal(fs.readFileSync(absagenPfad(dir), 'utf8'), ablageVorher, 'Merkliste unveraendert');
  assert.equal(api.kundenMusterPacken().kunden[0].muster.length, 2);
});

test('Ohne Postfach-Zugang oder ohne Absage: kein Server, kein IMAP', async t => {
  const { dir } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1')])]);
  const verboten = () => assert.fail('darf nicht aufgerufen werden');
  const r = await musterInformiertLauf({ privat: dir, jetzt: JETZT, env: {}, deps: { zugangLesen: () => ({ zugang: null, hinweis: 'fehlt' }), holen: verboten, api: { kundenMusterPacken: verboten } } });
  assert.match(r.meldung, /kein Postfach-Zugang/);
  schreibeAbsagen(absagenPfad(dir), { version: 1, mails: {} });
  const leer = await musterInformiertLauf({ privat: dir, jetzt: JETZT, env: {}, deps: { zugangLesen: verboten, holen: verboten } });
  assert.match(leer.meldung, /kein offener Fall/);
});

test('Schon von Hand erledigt: kein IMAP, Fall gemerkt als nicht offen', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1'), einMuster(8012, 'FREI-1')])]);
  const k = api.kundenMusterPacken().kunden[0];
  await api.kundenMusterPackenSchreiben({ aktion: 'ohne-muster', packSchluessel: k.packSchluessel, lineItemId: k.muster[0].lineItemId }, { name: 'Laden', rolle: 'mitarbeiter' });
  const r = await lauf(dir, api, [gesendet()]);
  assert.equal(r.suchen.length, 0);
  assert.equal(r.erledigt, 0);
  assert.deepEqual(Object.values(leseAbsagen(absagenPfad(dir)).informiert).map(e => e.status), ['nicht-offen']);
});

// --- Fehler und Sonderfaelle mit ersetzter Serverlogik -------------------------------------------

/** Packliste wie aus kundenMusterPacken: ein Umschlag je Auftrag. */
const umschlag = (n, muster, extra = {}, weitere = []) => ({ packSchluessel: `pk${n}`, email: EMAIL, bestellungen: [{ orderId: `o${n}`, orderName: `#${n}`, ...extra }, ...weitere],
  muster: muster.map((g, i) => ({ lineItemId: `l${n}${i}`, orderId: `o${n}`, gesperrt: g ? { imShop: false } : null, bestellt: { titel: 'Muster Testlinea', farbe: g ? 'Rot' : 'Blau' } })) });

test('Ein Fehler bei einem Fall haelt die anderen nicht auf; Umschlag mit fremder Warenbestellung geht von Hand', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-muster-informiert-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  schreibeAbsagen(absagenPfad(dir), { version: 1, mails: { a: { absage: true, datum: ABSAGE, auftraege: ['#101', '#102', '#103'] } } });
  let kunden = [umschlag(101, [true, false]), umschlag(102, [true, false]), umschlag(103, [true], {}, [{ orderId: 'o104', orderName: '#104', mitWare: true }])];
  const geschrieben = [];
  const api = {
    kundenMusterPacken: () => ({ verfuegbar: true, kunden }),
    async kundenMusterPackenSchreiben(p) {
      if (p.packSchluessel === 'pk101') throw new Error('Shopify antwortet nicht');
      geschrieben.push(p);
      kunden = kunden.map(k => ({ ...k, muster: k.muster.filter(m => m.lineItemId !== p.lineItemId) }));
      return { ok: true };
    },
    einkaufAuftragsstatusSetzen: () => assert.fail('kein Abschluss: im Umschlag liegt eine Warenbestellung'),
  };
  const r = await musterInformiertLauf({ privat: dir, jetzt: JETZT, env: {}, deps: { zugangLesen: () => ({ zugang: {} }), api,
    holen: async () => ({ nachrichten: [101, 102, 103].map(n => ({ id: `s${n}`, roh: gesendet({ betreff: `Ihre Musterbestellung bei Teppich Paradies (#${n})` }) })) }) } });
  assert.equal(r.erledigt, 1);
  assert.deepEqual(geschrieben.map(p => [p.aktion, p.lineItemId]), [['ohne-muster', 'l1020']]);
  assert.equal(r.vonHand.length, 2);
  assert.match(r.vonHand.join(' | '), /#101: Shopify antwortet nicht/);
  assert.match(r.vonHand.join(' | '), /#103: im Umschlag liegt noch eine andere Bestellung/);
  const merk = leseAbsagen(absagenPfad(dir)).informiert;
  assert.deepEqual(Object.values(merk).map(e => [e.auftrag, e.status]).sort(), [['#101', 'fehler'], ['#102', 'erledigt'], ['#103', 'von-hand']]);
  // Jeder Fall nur einmal: auch der Fehler wird nicht wiederholt.
  const zweiter = await musterInformiertLauf({ privat: dir, jetzt: JETZT, env: {}, deps: { zugangLesen: () => ({ zugang: {} }), api, holen: async () => assert.fail('kein IMAP') } });
  assert.match(zweiter.meldung, /kein offener Fall/);
});

test('Mit TP_MUSTER_ABSAGEN_SPERREN=an traegt der Abschluss die Muster mit (wie der Knopf)', async () => {
  let kunden = [umschlag(5, [true, true])];
  const schritte = [];
  const api = {
    kundenMusterPacken: () => ({ verfuegbar: true, kunden }),
    kundenMusterPackenSchreiben: () => assert.fail('kein ohne-muster: sonst nichts im Umschlag'),
    async einkaufAuftragsstatusSetzen(p) { schritte.push(p); kunden = []; return { ok: true }; },
  };
  const r = await fallAusfuehren(api, { auftrag: '#5' }, { datum: '2026-10-20T13:30:00.000Z' }, { sperren: true });
  assert.equal(r.status, 'erledigt');
  assert.deepEqual(schritte, [{ aktion: 'schritt', orderId: 'o5', schritt: 'muster_nicht_verfuegbar', notiz: 'Kunde am 20.10. per Mail informiert', muster: ['l50', 'l51'] }]);
});

test('Zwei Bestellungen an dieselbe Adresse: die Mail zu #T801 schliesst #T802 nicht ab (Codex-Review #2596)', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1'), einMuster(8012, 'FREI-1')]),
    bestellung(802, [einMuster(8021, 'GESPERRT-1'), einMuster(8022, 'FREI-1')], '2026-10-19T06:00:00Z')]);
  const ablage = leseAbsagen(absagenPfad(dir));
  ablage.mails.a1.auftraege = ['#T801', '#T802'];
  schreibeAbsagen(absagenPfad(dir), ablage);
  assert.equal(api.kundenMusterPacken().kunden.length, 2, 'zwei Umschlaege');
  const r = await lauf(dir, api, [gesendet()]);
  assert.equal(r.erledigt, 1);
  assert.deepEqual(statusVon(dir), [['gid://shopify/LineItem/8011', 'erledigt']], 'nur das Muster von #T801');
  assert.match(r.vonHand.join(' | '), /#T802: Mail an den Kunden gehört zu einer anderen oder keiner eindeutigen Bestellung/);
  const merk = Object.values(leseAbsagen(absagenPfad(dir)).informiert).map(e => [e.auftrag, e.status]).sort();
  assert.deepEqual(merk, [['#T801', 'erledigt'], ['#T802', 'von-hand']]);
});

test('Bezahlter Musterversand: weder "ohne-muster" noch Abschluss - von Hand, der Erstattungshinweis bleibt (Codex-Review #2596)', async () => {
  for (const muster of [[true, false], [true]]) {
    const kunden = [umschlag(7, muster, { musterversand: 'bezahlt' })];
    const api = {
      kundenMusterPacken: () => ({ verfuegbar: true, kunden }),
      kundenMusterPackenSchreiben: () => assert.fail('kein ohne-muster bei bezahltem Versand'),
      einkaufAuftragsstatusSetzen: () => assert.fail('kein Abschluss bei bezahltem Versand'),
    };
    // eslint-disable-next-line no-await-in-loop
    const r = await fallAusfuehren(api, { auftrag: '#7' }, { datum: '2026-10-20T13:30:00.000Z' });
    assert.equal(r.status, 'von-hand', JSON.stringify(muster));
    assert.match(r.grund, /4,99 € in Shopify erstatten/);
    assert.deepEqual(r.aktionen, []);
  }
});

test('Runde 2 a: nennt die Mail eine andere Bestellnummer, gilt sie nicht - auch nicht als einziger Auftrag mit passenden Farben', () => {
  const f = { email: EMAIL, seit: ABSAGE, auftrag: '#T222', farben: ['Rot (031)'], einzig: true };
  const fremd = gesendet({ betreff: 'Ihre Musterbestellung bei Teppich Paradies (#T111)', text: 'Guten Tag,\nleider ist Rot (031) nicht verfügbar.' });
  assert.equal(belegMail([{ id: 'x', roh: fremd }], f).ohneBezug, true, 'Nummer im Betreff');
  const imText = gesendet({ betreff: 'Re: Ihre Musterbestellung', text: 'Guten Tag,\nzu #T111: leider ist Rot (031) nicht verfügbar.' });
  assert.equal(belegMail([{ id: 'x', roh: imText }], f).ohneBezug, true, 'Nummer im Text');
  const beide = gesendet({ betreff: 'Re: Ihre Musterbestellung (#T111)', text: 'Guten Tag,\nauch zu #T222: leider ist Rot (031) nicht verfügbar.' });
  assert.equal(belegMail([{ id: 'x', roh: beide }], f).id, 'x', 'die eigene Nummer steht darunter');
  const ohne = gesendet({ betreff: 'Re: Ihre Musterbestellung', text: 'Guten Tag,\nleider ist Rot (031) nicht verfügbar.' });
  assert.equal(belegMail([{ id: 'x', roh: ohne }], f).id, 'x', 'gar keine Nummer: Farben-Fallback');
  assert.deepEqual(bestellnummern('(#T801) und # 1192, nicht #12 oder #11920x'), ['T801', '1192']);
});

test('Runde 2 b: Mail nennt nur eine von zwei abgesagten Farben - nichts geteilt erledigt, ganzer Auftrag von Hand', async t => {
  const { dir, api } = umgebung(t, [bestellung(801, [einMuster(8011, 'GESPERRT-1'), einMuster(8013, 'GESPERRT-2'), einMuster(8012, 'FREI-1')])]);
  const sperren = JSON.parse(fs.readFileSync(path.join(dir, 'mustersperre.json'), 'utf8'));
  sperren.ereignisse.push({ ...sperren.ereignisse[0], sku: 'M-GESPERRT-2' });
  fs.writeFileSync(path.join(dir, 'mustersperre.json'), JSON.stringify(sperren));
  assert.equal(api.kundenMusterPacken().kunden[0].muster.filter(m => m.gesperrt).length, 2, 'Rot und Grau gesperrt');
  const nurRot = gesendet({ text: 'Guten Tag,\nleider ist dieses Muster derzeit nicht verfügbar:\n\nTestlinea: Rot (031)\n\nViele Grüße' });
  const r = await lauf(dir, api, [nurRot]);
  assert.equal(r.erledigt, 0);
  assert.deepEqual(statusVon(dir), [], 'auch Rot nicht erledigt');
  assert.match(r.vonHand.join(' | '), /#T801: Mail nennt nicht alle abgesagten Muster/);
  assert.deepEqual(Object.values(leseAbsagen(absagenPfad(dir)).informiert).map(e => [e.auftrag, e.status, e.grund]), [['#T801', 'von-hand', 'Mail nennt nicht alle abgesagten Muster']]);
  // Ersatzfarben aus dem Musterlager zaehlen nicht als abgesagt.
  const ersatz = gesendet({ text: 'Guten Tag,\nleider ist dieses Muster derzeit nicht verfügbar:\n\nTestlinea: Rot (031)\n\nAußerdem haben wir diese Farben sofort da: Grau\n' });
  assert.equal(belegMail([{ id: 'x', roh: ersatz }], { email: EMAIL, seit: ABSAGE, auftrag: '#T801', farben: ['Rot (031)', 'Grau (033)'] }).farbenFehlen, true);
  const beide = gesendet({ text: 'Guten Tag,\nleider sind diese Muster derzeit nicht verfügbar:\n\nTestlinea: Rot (031), Grau (033)\n' });
  assert.equal(belegMail([{ id: 'x', roh: beide }], { email: EMAIL, seit: ABSAGE, auftrag: '#T801', farben: ['Rot (031)', 'Grau (033)'] }).id, 'x');
});

test('Runde 2 b: kommt nach der Pruefung eine gesperrte Farbe dazu, die die Mail nicht nennt, wird nichts erledigt', async () => {
  const kunden = [{ ...umschlag(9, [true, true, false]) }];
  kunden[0].muster[1].bestellt.farbe = 'Grau';
  const api = { kundenMusterPacken: () => ({ verfuegbar: true, kunden }), kundenMusterPackenSchreiben: () => assert.fail('nichts geteilt'), einkaufAuftragsstatusSetzen: () => assert.fail('kein Abschluss') };
  const r = await fallAusfuehren(api, { auftrag: '#9' }, { datum: '2026-10-20T13:30:00.000Z' }, { farben: ['Rot'] });
  assert.deepEqual([r.status, r.grund, r.aktionen], ['von-hand', 'Mail nennt nicht alle abgesagten Muster', []]);
});
