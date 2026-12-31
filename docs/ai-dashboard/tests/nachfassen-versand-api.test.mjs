// Zuerst: $TP_PRIVAT_DIR auf einen Wegwerf-Ordner (siehe _testumgebung.mjs).
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { postfachPfad, stopplistePfad, versandPfad, hinweisePfad, leseVersand, schreibeVersand, leseStoppliste } from '../../../operations/lib/nachfass-versand.mjs';
import { starteSmtpAttrappe, kopfzeile, rumpfText, betreffText } from '../../../operations/tests/smtp-attrappe.mjs';
import { bericht } from '../../../scripts/muster-nachfassen-senden.mjs';
import { sendeMail } from '../../../operations/lib/smtp.mjs';
import { setzeDirektmusterSchalter, schalterPfad } from '../../../operations/lib/direktmuster-schalter.mjs';
import { auftragsstatusPfad, setzeStatus } from '../../../operations/lib/auftragsstatus.mjs';

// Nur erfundene Daten: Testkunden unter example.invalid, Produktnamen erfunden, Platzhalter statt Passwort.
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

Ihre Muster sollten angekommen sein. Weitere Muster: {Link Muster}

Ihr gewähltes Produkt: {Link Produkt}

Freundliche Grüße
{Name}
Teppich Paradies Oranienburg

<small>Keine Nachfragen mehr? Antworten Sie mit „Abmelden“.</small>

---

## Text 2 – Kurze Erinnerung nach weiteren 10 Tagen

**Betreff:** Noch Fragen zu Ihrem neuen Boden?

Guten Tag {Anrede} {Nachname},

haben Sie sich schon entschieden?

Freundliche Grüße
{Name}
`;

function umgebung({ weitere = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-nachfassen-'));
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), JSON.stringify({ orders: [
    bestellung(1, [muster(1, 'Sand'), muster(2, 'Greige')], { kunde: 1 }),
    bestellung(2, [muster(3, 'Sand')], { kunde: 2 }),
    bestellung(4, [muster(4, 'Kiesel')], { kunde: 4 }),
    ...weitere,
  ] }));
  fs.writeFileSync(path.join(dir, 'muster-nachfassen-texte.md'), VORLAGE);
  const uhr = { jetzt: new Date('2026-01-02T10:00:00Z') };
  // Kein Test spricht mit dem echten Postfach: Attrappe mit veraenderbarem Inhalt.
  const postfachLesen = { aufrufe: 0, nachrichten: [], fehler: null };
  const nachfassPostfachLesen = async (_zugang, _suchen, { auswahl }) => {
    postfachLesen.aufrufe += 1;
    if (postfachLesen.fehler) throw postfachLesen.fehler;
    postfachLesen.waehrend?.();
    return { nachrichten: postfachLesen.nachrichten.filter(n => auswahl(n.roh)), ohneOrdner: [] };
  };
  const api = createApi({ gh: async () => '', root: dir, privatDirPath: dir, now: () => uhr.jetzt, nachfassPostfachLesen });
  const schritt = (orderId, s) => api.einkaufAuftragsstatusSetzen({ aktion: 'schritt', orderId, schritt: s }, { name: 'Mitarbeiter 1', rolle: 'mitarbeiter' });
  const zeile = orderId => api.kundenBestellungen().zeilen.find(z => z.orderId === orderId);
  const nachgefasst = orderId => zeile(orderId).verlauf.find(s => s.schritt === 'nachgefasst');
  const postfach = (port, extra = {}) => {
    fs.mkdirSync(path.dirname(postfachPfad(dir)), { recursive: true });
    fs.writeFileSync(postfachPfad(dir), JSON.stringify({ host: '127.0.0.1', port, sicherheit: 'keine', benutzer: 'kontakt@example.invalid', passwort: 'platzhalter-1', absender: 'kontakt@example.invalid', unterschrift: 'Ihr Team von Teppich Paradies', ...extra }), { mode: 0o600 });
  };
  return { dir, uhr, api, schritt, zeile, nachgefasst, postfach, postfachLesen };
}

/** Alle drei Musterbestellungen bis "raus" bringen, dann fuenf Tage weiterdrehen. */
async function musterUnterwegs(u, nummern = [1, 2, 4]) {
  for (const n of nummern) { await u.schritt(ORDER(n), 'bestellt'); await u.schritt(ORDER(n), 'geliefert'); }
  u.uhr.jetzt = new Date('2026-01-05T10:00:00Z');
  for (const n of nummern) await u.schritt(ORDER(n), 'raus');
  u.uhr.jetzt = new Date('2026-01-11T09:30:00Z');
}

test('Trockenlauf (--probe): listet, schreibt nichts, braucht kein Postfach; ohne Postfach verschickt der echte Lauf nichts', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  u.api.kundenNachfassenAbmelden({ email: 'testkunde2@example.invalid', orderId: ORDER(2) }, { name: 'Anna', rolle: 'mitarbeiter' });

  const probe = await u.api.kundenNachfassenSenden({ probe: true, senden: async () => { throw new Error('darf in der Probe nicht senden'); } });
  assert.equal(probe.status, 'ok');
  assert.equal(probe.probe, true);
  assert.deepEqual(probe.geplant.map(e => [e.orderName, e.stufe, e.an]), [[ '#T1', 'erste', 'testkunde1@example.invalid' ], [ '#T4', 'erste', 'testkunde4@example.invalid' ]]);
  assert.match(probe.geplant[0].text, /^Guten Tag Testkunde 1,/);
  assert.doesNotMatch(probe.geplant[0].text, /[{}<>]/, 'kein Platzhalter, kein HTML');
  assert.doesNotMatch(probe.geplant[0].text, /gewähltes Produkt/, 'Zeile mit unsicherem Platzhalter faellt weg');
  assert.match(probe.geplant[0].text, /Freundliche Grüße\nIhr Team von Teppich Paradies/);
  assert.deepEqual(probe.uebersprungen, [{ orderId: ORDER(2), orderName: '#T2', stufe: 'erste', grund: 'abgemeldet' }]);
  assert.deepEqual(probe.verschickt, []);
  assert.equal(fs.existsSync(versandPfad(u.dir)), false, 'die Probe schreibt kein Protokoll');
  assert.equal(u.nachgefasst(ORDER(1)).zustand, 'offen');
  // Bericht fuer das Terminal: nennt Bestellnummer, Stufe und Adresse, nie den Text.
  const zeilen = bericht(probe);
  assert.match(zeilen[0], /^Trockenlauf/);
  assert.ok(zeilen.some(z => /würde senden\s+#T1\s+Erste Nachfrage\s+an testkunde1@example\.invalid/.test(z)));
  assert.ok(zeilen.some(z => /übersprungen\s+#T2\s+abgemeldet/.test(z)));
  assert.match(zeilen.at(-1), /^Anstehend: 2 · übersprungen: 1 · Fehler: 0$/);

  const echt = await u.api.kundenNachfassenSenden({ senden: async () => { throw new Error('darf ohne Postfach nicht senden'); } });
  assert.equal(echt.status, 'kein-zugang');
  assert.match(echt.hinweis, /nachfassen\/postfach\.json/);
  assert.deepEqual([echt.verschickt, echt.geplant], [[], []]);
  assert.equal(u.nachgefasst(ORDER(1)).zustand, 'offen');
  assert.match(bericht(echt).at(-1), /^Nichts verschickt: .*postfach\.json/);
});

test('Echter Lauf: Mail ueber das Postfach, Kopie ans Buero in der ersten Woche, Zeitleiste "nachgefasst" von automatisch, kein zweites Mal', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  u.api.kundenNachfassenAbmelden({ email: 'testkunde2@example.invalid' }, { name: 'Anna', rolle: 'mitarbeiter' });
  // #T4: Mail ging im letzten Lauf raus, dann brach er vor der Zeitleiste ab -> nur nachtragen.
  schreibeVersand(versandPfad(u.dir), { ersterVersandAm: null, letzterLauf: null, sendungen: [{ am: '2026-01-10T09:30:00.000Z', orderId: ORDER(4), orderName: '#T4', stufe: 'erste', an: 'testkunde4@example.invalid', betreff: 'Ihre Muster – passt die Farbe?', status: 'gesendet' }] });
  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port);
    const r = await u.api.kundenNachfassenSenden();
    assert.equal(r.status, 'ok');
    assert.equal(r.kopie, 'kontakt@example.invalid', 'erste Woche: Blindkopie ans Buero');
    assert.deepEqual(r.verschickt.map(e => [e.orderName, e.stufe, e.an, e.kopie]), [['#T1', 'erste', 'testkunde1@example.invalid', 'kontakt@example.invalid']]);
    assert.deepEqual(r.nachgetragen.map(e => e.orderName), ['#T4']);
    assert.deepEqual(r.uebersprungen.map(e => [e.orderName, e.grund]), [['#T2', 'abgemeldet']]);
    assert.deepEqual(r.fehler, []);

    // Genau eine Mail, an den Kunden plus Blindkopie, Betreff und Text aus der Vorlage, Kundenname eingesetzt.
    assert.equal(s.nachrichten.length, 1);
    const n = s.nachrichten[0];
    assert.equal(n.von, 'kontakt@example.invalid');
    assert.deepEqual(n.an, ['testkunde1@example.invalid', 'kontakt@example.invalid']);
    assert.equal(kopfzeile(n.daten, 'From'), 'Teppich Paradies <kontakt@example.invalid>');
    assert.equal(kopfzeile(n.daten, 'To'), 'testkunde1@example.invalid');
    assert.equal(betreffText(n.daten), 'Ihre Muster – passt die Farbe?');
    const text = rumpfText(n.daten).replace(/\r\n/g, '\n');
    assert.match(text, /^Guten Tag Testkunde 1,/);
    assert.match(text, /Antworten Sie mit „Abmelden“\.$/);
    assert.doesNotMatch(text, /[{}<>]/);
    assert.deepEqual(s.anmeldungen.map(a => a.benutzer), ['kontakt@example.invalid']);

    // Zeitleiste: nachgefasst, von "automatisch", Notiz nennt die Stufe und den Betreff.
    const z1 = u.nachgefasst(ORDER(1));
    assert.deepEqual([z1.zustand, z1.von, z1.am], ['erledigt', 'automatisch', '2026-01-11T09:30:00.000Z']);
    assert.match(z1.notiz, /^Erste Nachfrage automatisch per E-Mail: „Ihre Muster – passt die Farbe\?“$/);
    assert.deepEqual([u.nachgefasst(ORDER(4)).zustand, u.nachgefasst(ORDER(4)).von], ['erledigt', 'automatisch'], 'nachgetragen ohne neue Mail');
    assert.equal(u.nachgefasst(ORDER(2)).zustand, 'offen', 'Abgemeldete bleiben unberuehrt');

    // Protokoll: Sendung vermerkt, erster Versand gesetzt, letzter Lauf gezaehlt.
    const v = leseVersand(versandPfad(u.dir));
    assert.equal(v.ersterVersandAm, '2026-01-11T09:30:00.000Z');
    assert.deepEqual(v.sendungen.map(x => [x.orderName, x.stufe, x.status, x.kopie]), [['#T4', 'erste', 'vermerkt', undefined], ['#T1', 'erste', 'vermerkt', 'kontakt@example.invalid']]);
    assert.match(v.sendungen[1].messageId, /@example\.invalid>$/);
    assert.deepEqual(v.letzterLauf, { am: '2026-01-11T09:30:00.000Z', verschickt: 1, nachgetragen: 1, uebersprungen: 1, fehler: 0, kopie: 'kontakt@example.invalid' });

    // Die Karte sieht denselben Stand: Erledigt mit "automatisch", #T2 abgemeldet, Versand eingerichtet mit Kopie bis.
    const { musterNachfassen } = await import('../lib/muster-nachfassen.mjs');
    const t = u.api.kundenMusterTexte();
    assert.deepEqual([t.versand.eingerichtet, t.versand.hinweis, t.versand.letzterLauf.verschickt, t.versand.mitlesenBis], [true, null, 1, '2026-01-18T09:30:00.000Z']);
    assert.deepEqual(t.abgemeldet.map(e => e.email), ['testkunde2@example.invalid']);
    const stand = musterNachfassen(u.api.kundenBestellungen().zeilen, { jetzt: u.uhr.jetzt, abgemeldet: new Map(t.abgemeldet.map(e => [e.email, e])) });
    assert.deepEqual(stand.offen, []);
    assert.deepEqual(stand.abgemeldet.map(e => e.orderName), ['#T2']);
    assert.deepEqual(stand.erledigt.map(e => [e.orderName, e.von]).sort(), [['#T1', 'automatisch'], ['#T4', 'automatisch']]);

    // Gleich noch einmal: nichts mehr offen, keine zweite Mail.
    const r2 = await u.api.kundenNachfassenSenden();
    assert.deepEqual([r2.verschickt, r2.nachgetragen, s.nachrichten.length], [[], [], 1]);

    // Zehn Tage spaeter: Erinnerung - die Woche mit Kopie ist vorbei, also ohne Blindkopie.
    u.uhr.jetzt = new Date('2026-01-21T09:30:00Z');
    const r3 = await u.api.kundenNachfassenSenden();
    assert.equal(r3.kopie, null);
    assert.deepEqual(r3.verschickt.map(e => [e.orderName, e.stufe, e.kopie]).sort(), [['#T1', 'erinnerung', null], ['#T4', 'erinnerung', null]]);
    assert.equal(s.nachrichten.length, 3);
    const e1 = s.nachrichten.find(m => m.an.includes('testkunde1@example.invalid') && betreffText(m.daten).startsWith('Noch Fragen'));
    assert.deepEqual(e1.an, ['testkunde1@example.invalid'], 'keine Blindkopie mehr');
    assert.match(rumpfText(e1.daten), /schon entschieden\?/);
    assert.equal(u.nachgefasst(ORDER(1)).anzahl, 2);
    assert.match(u.nachgefasst(ORDER(1)).notiz, /^Erinnerung automatisch per E-Mail/);

    // Danach nie wieder (hoechstens eine Erinnerung).
    u.uhr.jetzt = new Date('2026-01-31T09:30:00Z');
    const r4 = await u.api.kundenNachfassenSenden();
    assert.deepEqual([r4.verschickt, s.nachrichten.length], [[], 3]);
  } finally { await s.schliessen(); }
});

test('Schutz: Platzhalter in der Vorlage, abgelehnte Anmeldung, kaputte Stoppliste - nichts geht raus, Zeitleiste bleibt offen', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  // Vorlage mit einem Platzhalter, den niemand fuellen kann: Betreff bleibt stehen -> Fehler je Kunde, nichts verschickt.
  fs.writeFileSync(path.join(u.dir, 'muster-nachfassen-texte.md'), VORLAGE.replace('**Betreff:** Ihre Muster – passt die Farbe?', '**Betreff:** Ihre Muster, {Vorname}'));
  const p = await u.api.kundenNachfassenSenden({ probe: true });
  assert.deepEqual(p.geplant, []);
  assert.deepEqual(p.fehler.map(e => [e.orderName, e.fehler]), [['#T1', 'In der Vorlage bliebe ein Platzhalter stehen – nicht verschickt.'], ['#T2', 'In der Vorlage bliebe ein Platzhalter stehen – nicht verschickt.'], ['#T4', 'In der Vorlage bliebe ein Platzhalter stehen – nicht verschickt.']]);
  fs.writeFileSync(path.join(u.dir, 'muster-nachfassen-texte.md'), VORLAGE);

  // Postfach lehnt die Anmeldung ab: Fehler je Kunde, Protokoll "fehler", Zeitleiste offen - der naechste Lauf versucht es wieder.
  const kaputt = await starteSmtpAttrappe({ authFehlschlag: true });
  try {
    u.postfach(kaputt.port);
    const r = await u.api.kundenNachfassenSenden();
    assert.equal(r.status, 'ok');
    assert.deepEqual(r.verschickt, []);
    assert.equal(r.fehler.length, 3);
    assert.match(r.fehler[0].fehler, /Anmeldung ab \(535\)/);
    assert.doesNotMatch(JSON.stringify(r), /platzhalter-1/, 'das Passwort steht nirgends im Ergebnis');
    assert.equal(kaputt.nachrichten.length, 0);
    assert.equal(u.nachgefasst(ORDER(1)).zustand, 'offen');
    const v = leseVersand(versandPfad(u.dir));
    assert.deepEqual(v.sendungen.map(x => x.status), ['fehler', 'fehler', 'fehler']);
    assert.equal(v.ersterVersandAm, null, 'ein Fehlversuch zaehlt nicht als erster Versand');
    assert.equal(v.letzterLauf.fehler, 3);
    assert.doesNotMatch(fs.readFileSync(versandPfad(u.dir), 'utf8'), /platzhalter-1/);
  } finally { await kaputt.schliessen(); }

  const heil = await starteSmtpAttrappe();
  try {
    u.postfach(heil.port);
    // Kaputte Stoppliste: lieber niemanden anschreiben als einen Abgemeldeten.
    fs.mkdirSync(path.dirname(stopplistePfad(u.dir)), { recursive: true });
    fs.writeFileSync(stopplistePfad(u.dir), '{kaputt');
    const st = await u.api.kundenNachfassenSenden();
    assert.equal(st.status, 'stoerung');
    assert.match(st.hinweis, /stoppliste\.json ist beschädigt/);
    assert.equal(heil.nachrichten.length, 0);
    fs.rmSync(stopplistePfad(u.dir));

    // Jetzt geht es: die drei Fehlversuche sperren nicht.
    const r = await u.api.kundenNachfassenSenden();
    assert.deepEqual(r.verschickt.map(e => e.orderName), ['#T1', '#T2', '#T4']);
    assert.equal(heil.nachrichten.length, 3);
  } finally { await heil.schliessen(); }
});

test('Abmelden: Rolle lesen darf nicht, Adresse Pflicht, Antwort traegt den frischen Kartenstand', () => {
  const u = umgebung();
  assert.throws(() => u.api.kundenNachfassenAbmelden({ email: 'a@example.invalid' }, { name: 'Lena', rolle: 'lesen' }), /Rolle „lesen“/);
  assert.throws(() => u.api.kundenNachfassenAbmelden({ email: 'a@example.invalid' }, null), /anmelden/);
  assert.throws(() => u.api.kundenNachfassenAbmelden({ email: 'ohne-at' }, { name: 'Anna', rolle: 'mitarbeiter' }), /gültige E-Mail/);
  const r = u.api.kundenNachfassenAbmelden({ email: 'Testkunde1@example.invalid', orderId: ORDER(1), orderName: '#T1' }, { name: 'Anna', rolle: 'mitarbeiter' });
  assert.deepEqual([r.ok, r.neu, r.eintrag.von, r.eintrag.orderId], [true, true, 'Anna', ORDER(1)]);
  assert.deepEqual(r.stand.abgemeldet.map(e => [e.email, e.von]), [['testkunde1@example.invalid', 'Anna']]);
  assert.equal(r.stand.versand.eingerichtet, false);
  assert.equal(u.api.kundenNachfassenAbmelden({ email: 'testkunde1@example.invalid' }, { name: 'Bernd', rolle: 'mitarbeiter' }).neu, false);
  assert.equal(Object.keys(leseStoppliste(stopplistePfad(u.dir))).length, 1);
});

async function mitServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try { return await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(r => server.close(r)); }
}

test('Server: POST /api/kunden/nachfassen-abmelden steht in der write-Liste (lesen 403, mitarbeiter 200), GET muster-texte zeigt die Stoppliste', async () => {
  const { schreibeBenutzer, benutzerAnlegen } = await import('../../../operations/lib/benutzer.mjs');
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-nachfassen-server-'));
  let liste = benutzerAnlegen([], { name: 'Lena Lesend', kuerzel: 'lena', passwort: 'platzhalter-lesen-1', rolle: 'lesen' });
  liste = benutzerAnlegen(liste, { name: 'Mona Mitarbeiter', kuerzel: 'mona', passwort: 'platzhalter-mitarbeiter-1', rolle: 'mitarbeiter' });
  schreibeBenutzer(liste, path.join(privat, 'benutzer.json'));
  process.env.TP_PRIVAT_DIR = privat;
  process.env.TP_DASHBOARD_PASSWORT = 'notzugang-testpasswort';
  const mod = await import('../../../scripts/serve-dashboard.mjs?case=nachfassen');
  delete process.env.TP_DASHBOARD_PASSWORT;

  await mitServer(mod.requestHandler, async base => {
    const anmelden = async (name, passwort) => {
      const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, passwort }) });
      assert.equal(r.status, 200);
      return r.headers.get('set-cookie').split(';')[0];
    };
    const abmelden = (keks, rumpf) => fetch(`${base}/api/kunden/nachfassen-abmelden`, { method: 'POST', headers: { 'content-type': 'application/json', ...(keks ? { cookie: keks } : {}) }, body: JSON.stringify(rumpf) });
    assert.equal((await abmelden(null, { email: 'a@example.invalid' })).status, 401);
    const lena = await anmelden('lena', 'platzhalter-lesen-1');
    assert.equal((await abmelden(lena, { email: 'a@example.invalid' })).status, 403);
    const mona = await anmelden('mona', 'platzhalter-mitarbeiter-1');
    assert.equal((await abmelden(mona, { email: 'ohne-at' })).status, 400);
    const ok = await abmelden(mona, { email: 'kunde@example.invalid', orderId: 'gid://shopify/Order/7', orderName: '#T7' });
    assert.equal(ok.status, 200);
    const j = await ok.json();
    assert.deepEqual([j.ok, j.neu, j.eintrag.von], [true, true, 'Mona Mitarbeiter'], 'wer eintraegt, kommt aus der Sitzung');
    const texte = await (await fetch(`${base}/api/kunden/muster-texte`, { headers: { cookie: lena } })).json();
    assert.deepEqual(texte.abgemeldet.map(e => e.email), ['kunde@example.invalid']);
    assert.equal(texte.versand.eingerichtet, false);

    // "Jetzt senden": ebenfalls in der write-Liste; ohne Postfach antwortet der Server 409 statt zu senden.
    const senden = keks => fetch(`${base}/api/kunden/nachfassen-senden`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: keks }, body: JSON.stringify({ orderId: 'gid://shopify/Order/7' }) });
    assert.equal((await senden(lena)).status, 403);
    const nein = await senden(mona);
    assert.equal(nein.status, 409);
    assert.match((await nein.json()).error || '', /postfach\.json/);
  });
});

test('Jetzt senden: eine Mail mit dem angepassten Text, Empfaenger aus den Bestelldaten, Zeitleiste vom Absender, kein zweites Mal', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  const anna = { name: 'Anna', rolle: 'mitarbeiter' };
  // Ohne Postfach: nichts geht raus, die Meldung nennt den Grund.
  await assert.rejects(u.api.kundenNachfassenEinzeln({ orderId: ORDER(1) }, anna), e => e.status === 409 && /postfach\.json/.test(e.message));
  await assert.rejects(u.api.kundenNachfassenEinzeln({ orderId: ORDER(1) }, { name: 'Lena', rolle: 'lesen' }), e => e.status === 403);
  await assert.rejects(u.api.kundenNachfassenEinzeln({ orderId: ORDER(1) }, null), e => e.status === 403);

  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port);
    // Platzhalter im angepassten Text: abgelehnt, nichts verschickt, nichts protokolliert.
    await assert.rejects(u.api.kundenNachfassenEinzeln({ orderId: ORDER(1), betreff: 'Hallo', text: 'Guten Tag {Nachname}' }, anna), e => e.status === 400 && /Platzhalter/.test(e.message));
    await assert.rejects(u.api.kundenNachfassenEinzeln({ orderId: ORDER(1), betreff: 'Zwei\nZeilen', text: 'Hallo' }, anna), e => e.status === 400);
    await assert.rejects(u.api.kundenNachfassenEinzeln({ orderId: ORDER(1), stufe: 'erinnerung', betreff: 'x', text: 'y' }, anna), e => e.status === 409 && /neu laden/.test(e.message));
    assert.equal(s.nachrichten.length, 0);

    // Eine Adresse aus dem Browser zaehlt nicht: der Empfaenger kommt aus der Bestellung.
    const r = await u.api.kundenNachfassenEinzeln({ orderId: ORDER(1), stufe: 'erste', an: 'fremd@example.invalid', betreff: ' Ihre Muster – kurze Frage ', text: 'Guten Tag Testkunde 1,\r\n\r\nangepasster Text.\r\n\r\nAnna' }, anna);
    assert.deepEqual([r.ok, r.an, r.stufe, r.kopie, r.zeitleisteFehler], [true, 'testkunde1@example.invalid', 'erste', 'kontakt@example.invalid', null]);
    assert.equal(s.nachrichten.length, 1);
    const n = s.nachrichten[0];
    assert.deepEqual(n.an, ['testkunde1@example.invalid', 'kontakt@example.invalid']);
    assert.equal(betreffText(n.daten), 'Ihre Muster – kurze Frage');
    assert.equal(rumpfText(n.daten).replace(/\r\n/g, '\n'), 'Guten Tag Testkunde 1,\n\nangepasster Text.\n\nAnna');

    const z = u.nachgefasst(ORDER(1));
    assert.deepEqual([z.zustand, z.von], ['erledigt', 'Anna']);
    assert.match(z.notiz, /^Erste Nachfrage per E-Mail aus dem Control Center: „Ihre Muster – kurze Frage“$/);
    const v = leseVersand(versandPfad(u.dir));
    assert.deepEqual(v.sendungen.map(x => [x.orderName, x.stufe, x.status, x.von]), [['#T1', 'erste', 'vermerkt', 'Anna']]);
    assert.equal(v.ersterVersandAm, '2026-01-11T09:30:00.000Z');
    assert.equal(r.stand.versand.eingerichtet, true);

    // Zweiter Klick: steht nicht mehr an, keine zweite Mail.
    await assert.rejects(u.api.kundenNachfassenEinzeln({ orderId: ORDER(1), betreff: 'x', text: 'y' }, anna), e => e.status === 409);
    // Der Lauf danach schreibt #T1 nicht noch einmal an, nur die anderen.
    const lauf = await u.api.kundenNachfassenSenden();
    assert.deepEqual(lauf.verschickt.map(e => e.orderName), ['#T2', '#T4']);
    assert.equal(s.nachrichten.length, 3);

    // Abgemeldet: abgelehnt, auch wenn die Zeile im Browser noch steht.
    u.uhr.jetzt = new Date('2026-01-21T09:30:00Z');
    u.api.kundenNachfassenAbmelden({ email: 'testkunde4@example.invalid' }, anna);
    await assert.rejects(u.api.kundenNachfassenEinzeln({ orderId: ORDER(4) }, anna), e => e.status === 409 && /abgemeldet/.test(e.message));
    // Ohne Text: Erinnerung aus der Vorlage, unterschrieben vom Absender.
    const r2 = await u.api.kundenNachfassenEinzeln({ orderId: ORDER(1) }, anna);
    assert.equal(r2.stufe, 'erinnerung');
    assert.equal(r2.kopie, null, 'die Woche mit Kopie ist vorbei');
    assert.match(rumpfText(s.nachrichten.at(-1).daten).replace(/\r\n/g, '\n'), /Freundliche Grüße\nAnna/);
  } finally { await s.schliessen(); }
});

test('Jetzt senden: Postfach lehnt ab -> 502, Protokoll "fehler", Zeitleiste offen, erneuter Versuch geht', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  const anna = { name: 'Anna', rolle: 'mitarbeiter' };
  const kaputt = await starteSmtpAttrappe({ authFehlschlag: true });
  try {
    u.postfach(kaputt.port);
    await assert.rejects(u.api.kundenNachfassenEinzeln({ orderId: ORDER(1) }, anna), e => e.status === 502 && /Anmeldung ab \(535\)/.test(e.message) && !/platzhalter-1/.test(e.message));
    assert.equal(u.nachgefasst(ORDER(1)).zustand, 'offen');
    assert.deepEqual(leseVersand(versandPfad(u.dir)).sendungen.map(x => x.status), ['fehler']);
  } finally { await kaputt.schliessen(); }
  const heil = await starteSmtpAttrappe();
  try {
    u.postfach(heil.port);
    const r = await u.api.kundenNachfassenEinzeln({ orderId: ORDER(1) }, anna);
    assert.equal(r.ok, true);
    assert.equal(heil.nachrichten.length, 1);
  } finally { await heil.schliessen(); }
});

// #2651: Der Mailserver hat die Nachricht schon, nur seine Antwort bleibt aus. Ein zweiter Versuch waere die zweite Mail.
// Die Grenze muss fuer Verbindung und Uebergabe auch auf einem ausgelasteten Mac reichen: Mit 150 ms brach eine
// Sendung schon vorher ab, und das Control Center zog deshalb keinen neuen Stand nach (22.12.2026).
const unklarSenden = (z, m) => sendeMail(z, m, { zeitLimitMs: 1500 });

test('Jetzt senden: Antwort des Mailservers bleibt aus -> 502 "unklar", Protokoll bleibt "sendet", kein zweiter Versand per Klick oder Lauf', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  const anna = { name: 'Anna', rolle: 'mitarbeiter' };
  const stumm = await starteSmtpAttrappe({ stummNachDaten: true });
  try {
    u.postfach(stumm.port);
    await assert.rejects(u.api.kundenNachfassenEinzeln({ orderId: ORDER(1) }, anna, { senden: unklarSenden }),
      e => e.status === 502 && /^Unklar, ob die E-Mail rausging/.test(e.message) && /nicht noch einmal/.test(e.message));
    assert.equal(stumm.nachrichten.length, 1, 'die Nachricht liegt beim Mailserver');
    const [eintrag] = leseVersand(versandPfad(u.dir)).sendungen;
    assert.equal(eintrag.status, 'sendet');
    assert.equal(eintrag.unklar, true);
    assert.equal(u.nachgefasst(ORDER(1)).zustand, 'offen');
    // Zweiter Klick: abgelehnt, ohne den Mailserver zu fragen.
    await assert.rejects(u.api.kundenNachfassenEinzeln({ orderId: ORDER(1) }, anna, { senden: unklarSenden }),
      e => e.status === 409 && /blieb unklar, ob diese E-Mail rausging/.test(e.message));
    assert.equal(stumm.nachrichten.length, 1);
  } finally { await stumm.schliessen(); }
  // Der Lauf sendet an diese Bestellung nichts mehr, traegt aber die Zeitleiste mit Hinweis nach.
  const an = [];
  const r = await u.api.kundenNachfassenSenden({ senden: async (_z, m) => { an.push(...m.an); return { messageId: '<lauf@example.invalid>' }; } });
  assert.ok(!an.includes('testkunde1@example.invalid'), 'keine zweite Mail an Kunde 1');
  assert.equal(an.length, 2);
  assert.deepEqual(r.nachgetragen.map(x => x.orderName), ['#T1']);
  assert.equal(u.nachgefasst(ORDER(1)).zustand, 'erledigt');
  assert.match(u.nachgefasst(ORDER(1)).notiz, /Zustellung unklar, bitte im Postfach nachsehen$/);
});

test('Lauf: Antwort des Mailservers bleibt aus -> Fehler "unklar", Eintraege bleiben "sendet", der naechste Lauf sendet nicht noch einmal', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  const stumm = await starteSmtpAttrappe({ stummNachDaten: true });
  let r;
  try {
    u.postfach(stumm.port);
    r = await u.api.kundenNachfassenSenden({ senden: unklarSenden });
  } finally { await stumm.schliessen(); }
  assert.equal(stumm.nachrichten.length, 3);
  assert.deepEqual(r.verschickt, []);
  assert.equal(r.fehler.length, 3);
  for (const f of r.fehler) assert.match(f.fehler, /^Unklar, ob die E-Mail rausging .* wird nicht noch einmal gesendet/);
  const protokoll = leseVersand(versandPfad(u.dir)).sendungen;
  assert.deepEqual(protokoll.map(x => [x.status, x.unklar]), [['sendet', true], ['sendet', true], ['sendet', true]]);
  for (const n of [1, 2, 4]) assert.equal(u.nachgefasst(ORDER(n)).zustand, 'offen');

  const mails = [];
  const r2 = await u.api.kundenNachfassenSenden({ senden: async (_z, m) => { mails.push(m); return { messageId: '<neu@example.invalid>' }; } });
  assert.equal(mails.length, 0, 'keine zweite Mail');
  assert.equal(r2.nachgetragen.length, 3);
  assert.deepEqual(r2.fehler, []);
  for (const n of [1, 2, 4]) assert.equal(u.nachgefasst(ORDER(n)).zustand, 'erledigt');
});

test('"kopie": false im Postfach: keine Blindkopie, weder per Knopf noch im Lauf, Karte nennt keine Kopie', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port, { kopie: false });
    const r = await u.api.kundenNachfassenEinzeln({ orderId: ORDER(1) }, { name: 'Anna', rolle: 'mitarbeiter' });
    assert.equal(r.kopie, null);
    assert.deepEqual(s.nachrichten[0].an, ['testkunde1@example.invalid']);
    const lauf = await u.api.kundenNachfassenSenden();
    assert.equal(lauf.kopie, null);
    assert.deepEqual(s.nachrichten.slice(1).map(n => n.an.length), [1, 1]);
    const t = u.api.kundenMusterTexte();
    assert.deepEqual([t.versand.eingerichtet, t.versand.kopie, t.versand.mitlesenBis], [true, null, null]);
  } finally { await s.schliessen(); }
});

// --- Buendelung und Postfach-Abgleich (Inhaber 03.11.2026) -------------------

const antwortMail = (text, { von = 'testkunde1@example.invalid', bezug = '<alt1@example.invalid>' } = {}) => Buffer.from(
  `From: Testkunde <${von}>\r\nSubject: Re: Ihre Muster\r\nIn-Reply-To: ${bezug}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${text}\r\n`);
const bounceMail = (an, id) => Buffer.from([
  'From: mailer-daemon@example.invalid', 'Subject: Delivery Status Notification (Failure)', 'Content-Type: multipart/report; boundary="b1"', '',
  '--b1', 'Content-Type: message/delivery-status', '', `Final-Recipient: rfc822; ${an}`, 'Action: failed', 'Status: 5.1.1', '',
  '--b1', 'Content-Type: message/rfc822', '', `Message-ID: ${id}`, 'Subject: Ihre Muster', '', 'x', '', '--b1--', ''].join('\r\n'));
// Fruehere Sendungen an Bestellungen, die hier keine Rolle spielen: nur die Antwort soll wirken.
const fruehere = () => ({ ersterVersandAm: '2025-12-01T09:00:00.000Z', letzterLauf: null, sendungen: [
  { am: '2025-12-01T09:00:00.000Z', orderId: 'gid://shopify/Order/901', orderName: '#A1', stufe: 'erste', an: 'testkunde1@example.invalid', betreff: 'Ihre Muster', status: 'vermerkt', messageId: '<alt1@example.invalid>' },
  { am: '2025-12-01T09:00:00.000Z', orderId: 'gid://shopify/Order/902', orderName: '#A2', stufe: 'erste', an: 'testkunde2@example.invalid', betreff: 'Ihre Muster', status: 'vermerkt', messageId: '<alt2@example.invalid>' },
  { am: '2025-12-01T09:00:00.000Z', orderId: 'gid://shopify/Order/904', orderName: '#A4', stufe: 'erste', an: 'testkunde4@example.invalid', betreff: 'Ihre Muster', status: 'vermerkt', messageId: '<alt4@example.invalid>' },
] });

test('Buendelung: drei Bestellungen an eine Adresse (auch in anderer Schreibweise) = eine Mail mit allen Mustern; je Bestellung Protokoll und Zeitleiste', async () => {
  const anders = bestellung(5, [muster(5, 'Moos')], { kunde: 1 });
  anders.customer.email = 'TestKunde1@Example.invalid';
  const u = umgebung({ weitere: [anders, bestellung(6, [muster(6, 'Torf')], { kunde: 1 })] });
  await musterUnterwegs(u, [1, 2, 4, 5, 6]);

  const probe = await u.api.kundenNachfassenSenden({ probe: true });
  assert.equal(probe.geplant.length, 3, 'die Probe zaehlt Mails, nicht Bestellungen');

  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port);
    const r = await u.api.kundenNachfassenSenden();
    assert.equal(r.status, 'ok');
    // #T2, #T4 und das Buendel - nicht fuenf Mails.
    assert.equal(s.nachrichten.length, 3);
    const anKunde1 = s.nachrichten.filter(m => m.an.some(a => a.toLowerCase() === 'testkunde1@example.invalid'));
    assert.equal(anKunde1.length, 1, 'eine Mail je Empfaengeradresse');
    const text = rumpfText(anKunde1[0].daten).replace(/\r\n/g, '\n');
    assert.match(text, /^Guten Tag Testkunde 1,\n\nDiese Nachricht gilt für alle Muster aus Ihren Bestellungen #T1, #T5, #T6:/);
    for (const farbe of ['Sand', 'Greige', 'Moos', 'Torf']) assert.match(text, new RegExp(farbe));
    assert.doesNotMatch(text, /[{}<>]/);

    const v = leseVersand(versandPfad(u.dir));
    const posten = v.sendungen.filter(x => ['#T1', '#T5', '#T6'].includes(x.orderName));
    assert.equal(posten.length, 3);
    assert.equal(new Set(posten.map(x => x.messageId)).size, 1, 'alle drei verweisen auf dieselbe Mail');
    assert.ok(posten.every(x => x.status === 'vermerkt' && x.stufe === 'erste'));
    for (const n of [1, 5, 6]) assert.deepEqual([u.nachgefasst(ORDER(n)).zustand, u.nachgefasst(ORDER(n)).von], ['erledigt', 'automatisch']);
    assert.equal(r.verschickt.length, 3);
    assert.equal(r.verschickt.find(e => e.bestellungen === 3).orderName, '#T1, #T5, #T6');

    // Zweiter Lauf am selben Tag: nichts mehr.
    const r2 = await u.api.kundenNachfassenSenden();
    assert.deepEqual([r2.verschickt, s.nachrichten.length], [[], 3]);
  } finally { await s.schliessen(); }
});

test('Buendelung: Postfach lehnt ab -> alle Bestellungen des Buendels bleiben offen und gehen beim naechsten Lauf zusammen raus', async () => {
  const u = umgebung({ weitere: [bestellung(5, [muster(5, 'Moos')], { kunde: 1 })] });
  await musterUnterwegs(u, [1, 5]);
  u.postfach(1);
  let versuche = 0;
  const r = await u.api.kundenNachfassenSenden({ senden: async () => { versuche += 1; throw new Error('abgelehnt'); } });
  assert.equal(versuche, 1);
  assert.deepEqual(r.fehler.map(f => f.orderName).sort(), ['#T1', '#T5']);
  assert.deepEqual(r.verschickt, []);
  for (const n of [1, 5]) assert.equal(u.nachgefasst(ORDER(n)).zustand, 'offen');
  const mails = [];
  const r2 = await u.api.kundenNachfassenSenden({ senden: async (_z, m) => { mails.push(m); return { messageId: '<neu@example.invalid>' }; } });
  assert.equal(mails.length, 1);
  assert.deepEqual(r2.fehler, []);
  for (const n of [1, 5]) assert.equal(u.nachgefasst(ORDER(n)).zustand, 'erledigt');
});

test('Abgleich: "Abmelden" und Unzustellbar sperren vor dem Versand; die Probe rechnet so, schreibt aber nichts; weiterer Text wird Hinweis', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  schreibeVersand(versandPfad(u.dir), fruehere());
  u.postfachLesen.nachrichten = [
    { id: 'm1', suche: 0, roh: antwortMail('Abmelden\r\n\r\nMit freundlichen Grüßen\r\nErika Beispiel\r\n\r\n> Antworten Sie mit „Abmelden“.') },
    { id: 'm2', suche: 1, roh: bounceMail('TESTKUNDE4@example.invalid', '<alt4@example.invalid>') },
  ];
  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port);
    const vorher = fs.readFileSync(versandPfad(u.dir), 'utf8');
    const probe = await u.api.kundenNachfassenSenden({ probe: true });
    assert.equal(s.nachrichten.length, 0);
    assert.deepEqual(probe.abgleich.neu.map(a => [a.email, a.grund]), [['testkunde1@example.invalid', 'Antwort „Abmelden“'], ['testkunde4@example.invalid', 'Unzustellbar (5.1.1)']]);
    assert.deepEqual(probe.geplant.map(e => e.orderName), ['#T2'], 'die Probe zeigt, was wirklich rausginge');
    assert.equal(fs.existsSync(stopplistePfad(u.dir)), false, 'die Probe traegt nichts ein');
    assert.equal(fs.existsSync(hinweisePfad(u.dir)), false);
    assert.equal(fs.readFileSync(versandPfad(u.dir), 'utf8'), vorher);
    assert.ok(bericht(probe).some(z => /würde sperren\s+#A1\s+testkunde1@example\.invalid/.test(z)));

    const r = await u.api.kundenNachfassenSenden();
    assert.deepEqual(r.verschickt.map(e => e.orderName), ['#T2']);
    assert.equal(s.nachrichten.length, 1);
    assert.deepEqual(r.uebersprungen.map(e => [e.orderName, e.grund]).sort(), [['#T1', 'abgemeldet'], ['#T4', 'abgemeldet']]);
    const stopp = leseStoppliste(stopplistePfad(u.dir));
    assert.deepEqual(Object.keys(stopp).sort(), ['testkunde1@example.invalid', 'testkunde4@example.invalid']);
    assert.deepEqual([stopp['testkunde1@example.invalid'].von, stopp['testkunde4@example.invalid'].grund], ['automatisch', 'Unzustellbar (5.1.1)']);

    // Gleiche Mails beim naechsten Lauf: keine neue Sperre, kein Fehler; ein Mensch-Eintrag bleibt stehen.
    const r2 = await u.api.kundenNachfassenSenden();
    assert.deepEqual([r2.abgleich.neu, r2.verschickt], [[], []]);

    // Abmelden plus Frage: gesperrt und als Hinweis fuer die Karte, je Mail nur einmal.
    u.postfachLesen.nachrichten = [{ id: 'm3', suche: 0, roh: antwortMail('Abmelden. Wo bleibt meine Rechnung?', { von: 'testkunde2@example.invalid', bezug: '<alt2@example.invalid>' }) }];
    await u.api.kundenNachfassenSenden();
    await u.api.kundenNachfassenSenden();
    const t = u.api.kundenMusterTexte();
    assert.deepEqual(t.antwortHinweise.map(h => [h.mailId, h.email, h.auszug]), [['m3', 'testkunde2@example.invalid', 'Abmelden. Wo bleibt meine Rechnung?']]);
    assert.equal(t.abgleichFehler, null);
    assert.ok(t.abgemeldet.some(e => e.email === 'testkunde4@example.invalid' && /^Unzustellbar/.test(e.grund)));
    // Nach einer Woche verschwindet der Hinweis von der Karte, die Sperre bleibt.
    u.uhr.jetzt = new Date('2026-01-19T09:30:00Z');
    assert.deepEqual(u.api.kundenMusterTexte().antwortHinweise, []);
    assert.ok(leseStoppliste(stopplistePfad(u.dir))['testkunde2@example.invalid']);
  } finally { await s.schliessen(); }
});

test('Abgleich: was waehrend der Suche geschrieben wurde, geht nicht verloren', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port);
    // Die Attrappe liest bei Bedarf: "Jetzt senden" und der Knopf "Abgemeldet" schlagen waehrend der Suche zu.
    const zwischendurch = { am: new Date().toISOString(), orderId: ORDER(1), orderName: '#T1', stufe: 'erste', an: 'testkunde1@example.invalid', betreff: 'x', status: 'vermerkt', messageId: '<z@example.invalid>' };
    u.postfachLesen.waehrend = () => {
      schreibeVersand(versandPfad(u.dir), { sendungen: [zwischendurch] });
      fs.mkdirSync(path.dirname(stopplistePfad(u.dir)), { recursive: true });
      fs.writeFileSync(stopplistePfad(u.dir), JSON.stringify({ version: 1, eintraege: { 'testkunde4@example.invalid': { am: zwischendurch.am, von: 'Mitarbeiter 1' } } }));
    };
    const r = await u.api.kundenNachfassenSenden();
    assert.equal(r.status, 'ok');
    const v = leseVersand(versandPfad(u.dir));
    assert.ok(v.sendungen.some(x => x.messageId === '<z@example.invalid>'), 'die Sendung aus der Zwischenzeit bleibt im Protokoll');
    assert.ok(r.uebersprungen.some(e => e.orderName === '#T4' && e.grund === 'abgemeldet'), 'die Abmeldung aus der Zwischenzeit zaehlt');
    assert.ok(!r.verschickt.some(e => e.orderName === '#T1'), 'keine zweite Mail fuer die Sendung aus der Zwischenzeit');
    assert.ok(!s.nachrichten.some(n => /testkunde[14]@/.test(JSON.stringify(n))), 'nur die dritte Adresse bekommt eine Mail');
  } finally { await s.schliessen(); }
});

test('Abgleich: ein voruebergehender Postfach-Fehler (Zeitlimit) wird genau einmal wiederholt, dann geht der Versand weiter', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port);
    u.postfachLesen.fehler = new Error('IMAP: Zeitlimit (120 s)');
    u.postfachLesen.waehrend = null;
    const echt = u.postfachLesen;
    // Erster Aufruf scheitert, der zweite gelingt.
    Object.defineProperty(echt, 'fehler', { get() { return echt.aufrufe <= 1 ? new Error('IMAP: Zeitlimit (120 s)') : null; }, configurable: true });
    const r = await u.api.kundenNachfassenSenden();
    assert.equal(r.status, 'ok');
    assert.equal(echt.aufrufe, 3, 'Suche, ihre Wiederholung, dann die Suche nach Kundenpost');
    assert.ok(r.verschickt.length > 0, 'nach der Wiederholung wird verschickt');
  } finally { await s.schliessen(); }
});

test('Abgleich: ein dauerhafter Postfach-Fehler wird nur einmal wiederholt, ein Anmeldefehler gar nicht', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port);
    u.postfachLesen.fehler = new Error('IMAP: Zeitlimit (120 s)');
    let r = await u.api.kundenNachfassenSenden();
    assert.deepEqual([r.status, u.postfachLesen.aufrufe, s.nachrichten.length], ['stoerung', 2, 0]);
    u.postfachLesen.aufrufe = 0;
    u.postfachLesen.fehler = new Error('IMAP: Anmeldung abgelehnt');
    r = await u.api.kundenNachfassenSenden();
    assert.deepEqual([r.status, u.postfachLesen.aufrufe], ['stoerung', 1]);
  } finally { await s.schliessen(); }
});

test('Abgleich: scheitert die Suche, geht nichts raus und die Karte sagt es; kaputte Stoppliste und Hinweisdatei stoppen ebenso', async () => {
  const u = umgebung();
  await musterUnterwegs(u);
  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port);
    u.postfachLesen.fehler = new Error('IMAP: ECONNRESET');
    const r = await u.api.kundenNachfassenSenden();
    assert.equal(r.status, 'stoerung');
    assert.match(r.hinweis, /Postfach-Suche fehlgeschlagen.*ECONNRESET/);
    assert.deepEqual([s.nachrichten.length, r.verschickt], [0, []]);
    assert.equal(u.nachgefasst(ORDER(1)).zustand, 'offen');
    assert.match(bericht(r).at(-1), /^Nichts verschickt: Postfach-Suche/);
    assert.match(u.api.kundenMusterTexte().abgleichFehler, /ECONNRESET/);
    // Die Probe merkt sich den Fehler nicht, sendet aber auch nichts.
    fs.rmSync(hinweisePfad(u.dir));
    const p = await u.api.kundenNachfassenSenden({ probe: true });
    assert.deepEqual([p.status, p.geplant, fs.existsSync(hinweisePfad(u.dir))], ['stoerung', [], false]);

    // Kaputte Stoppliste: es wird gar nicht erst gesucht.
    u.postfachLesen.fehler = null;
    const aufrufe = u.postfachLesen.aufrufe;
    fs.mkdirSync(path.dirname(stopplistePfad(u.dir)), { recursive: true });
    fs.writeFileSync(stopplistePfad(u.dir), '{kaputt');
    const st = await u.api.kundenNachfassenSenden();
    assert.equal(st.status, 'stoerung');
    assert.match(st.hinweis, /stoppliste\.json ist beschädigt/);
    assert.deepEqual([u.postfachLesen.aufrufe, s.nachrichten.length], [aufrufe, 0]);
    fs.rmSync(stopplistePfad(u.dir));

    // Kaputte Hinweisdatei: der Abgleich laesst sich nicht festhalten - nichts geht raus.
    fs.writeFileSync(hinweisePfad(u.dir), '{kaputt');
    const hk = await u.api.kundenNachfassenSenden();
    assert.equal(hk.status, 'stoerung');
    assert.equal(s.nachrichten.length, 0);
    assert.ok(u.api.kundenMusterTexte().abgleichFehler);
    fs.rmSync(hinweisePfad(u.dir));

    // Wieder heil: Lauf geht durch, der alte Fehler ist weg.
    const ok = await u.api.kundenNachfassenSenden();
    assert.equal(ok.status, 'ok');
    assert.equal(s.nachrichten.length, 3);
    assert.equal(u.api.kundenMusterTexte().abgleichFehler, null);
  } finally { await s.schliessen(); }
});

test('Datensicherung nimmt die Hinweise mit, die Zugangsdaten nicht', async () => {
  const { SICHERUNGSPFADE } = await import('../../../operations/scripts/sicherung.mjs');
  assert.ok(SICHERUNGSPFADE.includes('nachfassen/hinweise.json'));
  assert.ok(!SICHERUNGSPFADE.includes('nachfassen/postfach.json'));
});

// --- Direktmuster: 5 Werktage nach der Bestellmail "vermutlich beim Kunden" (Inhaber 25.12.2026) ---
const MO = '2026-01-05T10:00:00Z'; // Montag; Frist Montag 12.01., Nachfrage ab 16.01.
const LINE = id => `gid://shopify/LineItem/${id}`;
const perMail = (u, nr, id, am, extra = {}) => setzeStatus(auftragsstatusPfad(u.dir), { orderId: ORDER(nr), lineItemId: LINE(id), status: 'bestellt', actor: 'Musterautomatik', ueber: 'kunde', ueberQuelle: 'musterautomatik', jetzt: new Date(am), ...extra });
const niemals = async () => { throw new Error('hier darf keine Mail entstehen'); };
const geplant = async (u, tag) => {
  u.uhr.jetzt = new Date(`${tag}T10:00:00Z`);
  const r = await u.api.kundenNachfassenSenden({ probe: true, senden: niemals });
  assert.equal(r.status, 'ok');
  return r.geplant.map(e => [e.orderName, e.stufe]);
};

test('Direktmuster, Schalter aus (Standard): Anzeige wechselt, aber nie eine Mail', async () => {
  const u = umgebung();
  perMail(u, 2, 3, MO);
  u.uhr.jetzt = new Date('2026-01-11T10:00:00Z');
  assert.match(u.zeile(ORDER(2)).naechsterSchritt.text, /direkt an den Kunden/);
  for (const tag of ['2026-01-12', '2026-01-16', '2026-01-25', '2026-02-08']) {
    assert.deepEqual(await geplant(u, tag), [], tag);
    const s = u.zeile(ORDER(2)).naechsterSchritt;
    assert.deepEqual([s.text, s.wer], ['Muster vermutlich beim Kunden', 'kunde'], tag);
    assert.equal(s.rot, false);
  }
  assert.equal(fs.existsSync(schalterPfad(u.dir)), false);
  // Eine Annahme, kein Beleg: der Verlauf traegt weder "raus" noch "Kunde hat Muster".
  assert.deepEqual(u.zeile(ORDER(2)).verlauf.filter(s => ['geliefert', 'raus', 'kunde_hat_muster'].includes(s.schritt) && s.zustand === 'erledigt'), []);
});

test('Direktmuster, Schalter an: Nachfrage 4 Tage nach der Frist, Altfaelle nie', async () => {
  const u = umgebung();
  perMail(u, 2, 3, MO);                          // Frist 12.01. = Einschalttag: Altfall
  perMail(u, 4, 4, '2026-01-06T10:00:00Z');      // Frist 13.01.: danach, zaehlt
  setzeDirektmusterSchalter(u.dir, true, { jetzt: new Date('2026-01-12T08:00:00Z') });
  assert.deepEqual(await geplant(u, '2026-01-16'), []);
  assert.deepEqual(await geplant(u, '2026-01-17'), [['#T4', 'erste']]);
  assert.deepEqual(await geplant(u, '2026-02-05'), [['#T4', 'erste']], 'der Altfall bleibt fuer immer draussen');
  // Kaputte Schalterdatei = aus.
  fs.writeFileSync(schalterPfad(u.dir), '{ kaputt');
  assert.deepEqual(await geplant(u, '2026-01-17'), []);
});

test('Direktmuster und Muster ueber uns in einem Auftrag: offen bleibt der eigene Weg, keine Nachfrage zu frueh', async () => {
  const u = umgebung();
  setzeDirektmusterSchalter(u.dir, true, { jetzt: new Date('2026-01-02T08:00:00Z') });
  perMail(u, 1, 1, MO);
  perMail(u, 1, 2, MO, { ueber: 'laden', ueberQuelle: 'musterautomatik' });
  assert.deepEqual(await geplant(u, '2026-01-20'), []);
  const s = u.zeile(ORDER(1)).naechsterSchritt;
  assert.doesNotMatch(s.text, /vermutlich beim Kunden/, 'das Muster ueber uns fehlt noch');
  assert.equal(s.wer, 'lieferant');
});

test('Kunde vermisst sein Muster: rot bis der Rueckruf erledigt ist, und nie eine Nachfrage', async () => {
  const u = umgebung();
  setzeDirektmusterSchalter(u.dir, true, { jetzt: new Date('2026-01-02T08:00:00Z') });
  perMail(u, 2, 3, MO);
  assert.deepEqual(await geplant(u, '2026-01-17'), [['#T2', 'erste']]);
  const wer = { name: 'Mitarbeiter 1', rolle: 'mitarbeiter' };
  await u.api.kundenRueckrufSetzen({ orderId: ORDER(2), status: 'offen', thema: 'Muster vermisst: nichts angekommen' }, wer);
  assert.deepEqual(await geplant(u, '2026-01-17'), []);
  const s = u.zeile(ORDER(2)).naechsterSchritt;
  assert.match(s.text, /^Kunde vermisst sein Muster/);
  assert.deepEqual([s.rot, s.stufe], [true, 'problem']);
  await u.api.kundenRueckrufSetzen({ orderId: ORDER(2), status: 'erledigt' }, wer);
  assert.equal(u.zeile(ORDER(2)).naechsterSchritt.text, 'Muster vermutlich beim Kunden');
  assert.deepEqual(await geplant(u, '2026-01-17'), [], 'nach der Klaerung fragt niemand automatisch "Passt die Farbe?"');
});

test('Direktmuster: mehrere Fristen - eine einzige aus der Zeit vor dem Einschalten sperrt den Auftrag', async () => {
  const u = umgebung();
  perMail(u, 1, 1, MO);                      // Frist 12.01.: Altfall
  perMail(u, 1, 2, '2026-01-07T10:00:00Z');  // Frist 14.01.
  setzeDirektmusterSchalter(u.dir, true, { jetzt: new Date('2026-01-12T08:00:00Z') });
  for (const tag of ['2026-01-18', '2026-01-25', '2026-02-05']) assert.deepEqual(await geplant(u, tag), [], tag);
  // Gegenprobe: vor allen Fristen eingeschaltet zaehlt die spaeteste.
  const v = umgebung();
  perMail(v, 1, 1, MO); perMail(v, 1, 2, '2026-01-07T10:00:00Z');
  setzeDirektmusterSchalter(v.dir, true, { jetzt: new Date('2026-01-08T08:00:00Z') });
  assert.deepEqual(await geplant(v, '2026-01-17'), []);
  assert.deepEqual(await geplant(v, '2026-01-18'), [['#T1', 'erste']]);
});

test('Direktmuster: ein nach dem Einschalten gelesener Herstellertermin macht keinen Altfall mailfaehig', async () => {
  const u = umgebung();
  perMail(u, 2, 3, MO);
  setzeDirektmusterSchalter(u.dir, true, { jetzt: new Date('2026-01-12T08:00:00Z') });
  const datei = auftragsstatusPfad(u.dir);
  const inhalt = JSON.parse(fs.readFileSync(datei, 'utf8'));
  const eintraege = inhalt.positionen || inhalt;
  const key = Object.keys(eintraege).find(k => k.includes(LINE(3)));
  eintraege[key].beschaffung = { ...eintraege[key].beschaffung, liefertermin: '2026-01-20' };
  fs.writeFileSync(datei, JSON.stringify(inhalt));
  u.uhr.jetzt = new Date('2026-01-26T10:00:00Z');
  assert.equal(u.zeile(ORDER(2)).direktmuster.ab, '2026-01-21', 'die Anzeige folgt dem Termin');
  assert.equal(u.zeile(ORDER(2)).direktmuster.nachfassAb, null);
  assert.deepEqual(await geplant(u, '2026-01-26'), []);
});

test('Direktmuster: erste Nachfrage verschickt, dann Schalter aus - keine Erinnerung; aus und wieder an auch nicht', async () => {
  const u = umgebung();
  perMail(u, 2, 3, MO);
  setzeDirektmusterSchalter(u.dir, true, { jetzt: new Date('2026-01-02T08:00:00Z') });
  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port);
    u.uhr.jetzt = new Date('2026-01-17T10:00:00Z');
    assert.deepEqual((await u.api.kundenNachfassenSenden()).verschickt.map(e => [e.orderName, e.stufe]), [['#T2', 'erste']]);
  } finally { await s.schliessen(); }
  assert.equal(leseVersand(versandPfad(u.dir)).sendungen.at(-1).vermutlich, true);
  assert.equal(u.nachgefasst(ORDER(2)).vermutlich, true);
  assert.deepEqual(await geplant(u, '2026-01-28'), [['#T2', 'erinnerung']], 'Schalter an: Erinnerung wie sonst');
  setzeDirektmusterSchalter(u.dir, false, { jetzt: new Date('2026-01-18T08:00:00Z') });
  assert.deepEqual(await geplant(u, '2026-01-28'), []);
  setzeDirektmusterSchalter(u.dir, true, { jetzt: new Date('2026-01-19T08:00:00Z') });
  assert.deepEqual(await geplant(u, '2026-01-28'), []);
});

test('"Jetzt senden" haelt die Annahme ebenso fest; aus einer Anfrage kommt das Feld nie', async () => {
  const u = umgebung();
  perMail(u, 2, 3, MO);
  setzeDirektmusterSchalter(u.dir, true, { jetzt: new Date('2026-01-02T08:00:00Z') });
  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port);
    u.uhr.jetzt = new Date('2026-01-17T10:00:00Z');
    await u.api.kundenNachfassenEinzeln({ orderId: ORDER(2), stufe: 'erste' }, { name: 'Mitarbeiter 1', rolle: 'mitarbeiter' });
  } finally { await s.schliessen(); }
  assert.equal(u.nachgefasst(ORDER(2)).vermutlich, true);
  setzeDirektmusterSchalter(u.dir, false, { jetzt: new Date('2026-01-18T08:00:00Z') });
  assert.deepEqual(await geplant(u, '2026-01-28'), []);
  await u.api.einkaufAuftragsstatusSetzen({ aktion: 'schritt', orderId: ORDER(4), schritt: 'nachgefasst', vermutlich: true }, { name: 'Mitarbeiter 1', rolle: 'mitarbeiter' });
  assert.equal(u.nachgefasst(ORDER(4)).vermutlich, undefined);
});

test('Normaler Auftrag, Schalter aus: ein spaeter nach hinten gerutschtes Versanddatum nimmt keine Erinnerung weg', async () => {
  const raus = (u, nr, id, am) => setzeStatus(auftragsstatusPfad(u.dir), { orderId: ORDER(nr), lineItemId: LINE(id), status: 'raus', actor: 'Mitarbeiter 1', jetzt: new Date(am) });
  const shop = (u, sendungen) => {
    const datei = path.join(u.dir, 'bestelluebersicht', 'orders.json');
    const d = JSON.parse(fs.readFileSync(datei, 'utf8'));
    const o = d.orders.find(x => x.id === ORDER(2));
    o.displayFulfillmentStatus = 'FULFILLED';
    o.lineItems.nodes[0].unfulfilledQuantity = 0;
    o.fulfillments = sendungen.map(am => ({ createdAt: am, status: 'SUCCESS', displayStatus: 'FULFILLED', trackingInfo: [] }));
    fs.writeFileSync(datei, JSON.stringify(d));
  };
  const T1 = '2026-01-05T09:00:00Z', T2 = '2026-01-12T10:00:00Z';
  const faelle = {
    'Shopify meldet den Versand, spaeter klickt jemand "raus"': { nr: 2, vorher: u => shop(u, [T1]), spaeter: u => raus(u, 2, 3, T2) },
    // Ohne schon uebernommenen Positionsstatus (wie bei aelteren Auftraegen) gilt die spaeteste Sendung aus Shopify.
    'zweite Sendung oder Ersatz in Shopify': { nr: 2, vorher: u => shop(u, [T1]), spaeter: u => { shop(u, [T1, T2]); fs.rmSync(auftragsstatusPfad(u.dir), { force: true }); } },
    'ein Muster wird nachgeschickt': { nr: 1, vorher: u => { raus(u, 1, 1, T1); raus(u, 1, 2, T1); }, spaeter: u => raus(u, 1, 2, T2) },
  };
  for (const [name, f] of Object.entries(faelle)) {
    const u = umgebung();
    f.vorher(u);
    const s = await starteSmtpAttrappe();
    try {
      u.postfach(s.port);
      u.uhr.jetzt = new Date('2026-01-09T10:00:00Z');
      assert.deepEqual((await u.api.kundenNachfassenSenden()).verschickt.map(e => [e.orderId, e.stufe]), [[ORDER(f.nr), 'erste']], name);
    } finally { await s.schliessen(); }
    assert.equal(u.nachgefasst(ORDER(f.nr)).vermutlich, undefined, name);
    f.spaeter(u);
    u.uhr.jetzt = new Date('2026-01-20T10:00:00Z');
    const versand = u.zeile(ORDER(f.nr)).verlauf.find(x => x.schritt === 'raus');
    assert.ok(Date.parse(versand.am) > Date.parse('2026-01-09T10:00:00Z'), `${name}: das Versanddatum liegt jetzt nach der Nachfrage (${versand.am})`);
    assert.deepEqual(await geplant(u, '2026-01-20'), [[`#T${f.nr}`, 'erinnerung']], name);
  }
});

// #3650 Punkt 1: Die Mail ging auf die Annahme raus, dann brach der Lauf vor der Zeitleiste ab. Der naechste Lauf
// traegt den Schritt nach - mit dem Vermerk aus dem Protokoll, auch wenn die Lage inzwischen anders aussieht
// (Versand nachgetragen). Antworten seit der ersten Mail muessen auch nach dem Nachtrag zaehlen.
test('Direktmuster: Lauf bricht nach dem Mailversand ab - der naechste Lauf traegt den Vermerk "vermutlich" nach, ohne zweite Mail', async () => {
  const u = umgebung();
  perMail(u, 2, 3, MO);
  setzeDirektmusterSchalter(u.dir, true, { jetzt: new Date('2026-01-02T08:00:00Z') });
  u.postfach(1);
  u.uhr.jetzt = new Date('2026-01-17T10:00:00Z');
  const verlaufDatei = path.join(u.dir, 'auftragsverlauf.json');
  const mails = [];
  // Abbruch nach dem Versand: die Mail ist raus, die Zeitleiste laesst sich nicht schreiben.
  const r1 = await u.api.kundenNachfassenSenden({ senden: async (_z, m) => {
    mails.push(m);
    fs.rmSync(verlaufDatei, { force: true });
    fs.mkdirSync(verlaufDatei);
    return { messageId: '<erste@example.invalid>' };
  } });
  fs.rmdirSync(verlaufDatei);
  assert.equal(mails.length, 1);
  assert.match(r1.fehler.map(f => f.fehler).join(' '), /E-Mail verschickt, Zeitleiste nicht geschrieben/);
  assert.deepEqual(leseVersand(versandPfad(u.dir)).sendungen.map(s => [s.orderName, s.status, s.vermutlich]), [['#T2', 'gesendet', true]]);
  assert.equal(u.nachgefasst(ORDER(2)).zustand, 'offen');

  // Inzwischen traegt jemand den Versand nach: die Bestellung ist jetzt "belegt" faellig, nicht mehr aus der Annahme.
  setzeStatus(auftragsstatusPfad(u.dir), { orderId: ORDER(2), lineItemId: LINE(3), status: 'raus', actor: 'Mitarbeiter 1', jetzt: new Date('2026-01-12T10:00:00Z') });
  u.uhr.jetzt = new Date('2026-01-19T10:00:00Z');
  const r2 = await u.api.kundenNachfassenSenden({ senden: niemals });
  assert.deepEqual([r2.nachgetragen.map(e => e.orderName), r2.verschickt, r2.fehler], [['#T2'], [], []]);
  assert.equal(mails.length, 1, 'keine zweite Mail');
  const n = u.nachgefasst(ORDER(2));
  assert.equal(Date.parse(n.am), Date.parse('2026-01-17T10:00:00Z'), 'Mailtag statt Nachtragstag');
  assert.deepEqual([n.zustand, n.von, n.vermutlich], ['erledigt', 'automatisch', true]);
  assert.equal(leseVersand(versandPfad(u.dir)).sendungen.at(-1).status, 'vermerkt');
  await u.api.einkaufAuftragsstatusSetzen({ aktion: 'schritt', orderId: ORDER(2), schritt: 'zurueck', bezug: 'nachgefasst' }, { name: 'Test', rolle: 'mitarbeiter' });
  assert.equal(u.nachgefasst(ORDER(2)).zustand, 'offen');
  const r3 = await u.api.kundenNachfassenSenden({ senden: niemals });
  assert.equal(r3.nachgetragen.length, 0);
  assert.ok(r3.uebersprungen.some(e => e.grund === 'Versand bereits vermerkt'));
});
