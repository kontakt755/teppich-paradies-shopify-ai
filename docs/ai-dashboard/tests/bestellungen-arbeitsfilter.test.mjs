import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { esc, plural } from '../kern/helfer.mjs';
import { bestellArbeitsstand, bestellungAusgeblendet, bestellPruefgruende } from '../lib/bestellarbeit.mjs';
import { bestellKundenKey, gruppiereBestellzeilenNachKunde, sortKundenname, sortiereNachWichtigkeit, sortiereNachAmpel } from '../lib/kunden-bestellgruppen.mjs';
import { warenArbeitsstand, bestellArtPasst, shopBestellarbeit, kontrollGruende, bestellAmpel, handgriffText, hakenUeberfaellig } from '../lib/shop-bestellarbeit.mjs';
import { zusatzGrund, zusatzGruende } from '../lib/bestell-zusatzgruende.mjs';
import { veralteteQuellen } from '../lib/datenstand.mjs';
import { bestellZahlungOffen } from '../lib/bestellarbeit.mjs';
import { bestellzeile } from '../../../operations/lib/bestellliste.mjs';
import { auftragsAblauf, einordnung, teilstandText } from '../lib/auftrags-ablauf.mjs';
import { lieferantName as lieferantAnzeige } from '../lib/einkauf-lieferanten.mjs';
import { warteWort, warteTitel } from '../lib/ampel.mjs';
import { ampelPlakette } from '../bausteine/ampel.mjs';
import { abAuskuenfte, abErwartetBis, KUNDE_INFORMIERT_VERMERK, terminSchonMitgeteilt, terminVorbei } from '../lib/ab-termin.mjs';
import { kettelmassBefund } from '../lib/kettel-masspruefung.mjs';
import { lieferzeitAbgleiche, gehtDirekt, terminNachricht } from '../lib/lieferzeit-abgleich.mjs';
import { woerterPassen } from '../lib/namenssuche.mjs';

// Echtes Ansichtsmodul mit denselben reinen Regeln; Browserzugriffe werden abgegrenzt.
const quelle = fs.readFileSync(new URL('../ansichten/kunden/bestellungen.mjs', import.meta.url), 'utf8')
  .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];\s*/gm, '').replace(/^export\s/gm, '');
const zeile = (orderId, extra = {}) => ({ orderId, orderName: orderId, kundenname: 'Testkunde',
  datum: '2026-10-20', zahlungsstatus: 'PAID', fulfillmentstatus: 'UNFULFILLED',
  tags: { beratung: [], typ: [], sonstige: [] }, auftrag: { positionen: [] }, ...extra });
function ansicht(query = 'tab=bestellungen', zeilen = [], { belege = { daten: null }, aktualisierung = null, extra = 'null', lesend = true, einkaufRecht = true } = {}) {
  const state = { route: { view: 'kunden', params: new URLSearchParams(query) } };
  const vorher = state.route.params.toString();
  const api = vm.runInNewContext(`${quelle}\n({html:viewKundenBestellungen(), gefiltert:bestellzeileGefiltert(kunden.bestellungen.zeilen,state.route.params), params:state.route.params.toString(), extra:(${extra})})`, { 
    URLSearchParams, woerterPassen, state, kunden: { bestellungen: { verfuegbar: true, zeilen }, erweitert: new Set() },
    bestellArbeitsstand, bestellungAusgeblendet, bestellPruefgruende, kontrollGruende,
    warenArbeitsstand, lieferantAnzeige, warteWort, warteTitel, ampelPlakette, einkauf: { aktualisierung }, ensureEinkaufLieferanten: () => {},
    bestellAmpel, handgriffText, hakenUeberfaellig, zusatzGrund, zusatzGruende, veralteteQuellen, sortiereNachAmpel,
    abAuskuenfte, abErwartetBis, kettelmassBefund, KUNDE_INFORMIERT_VERMERK, terminSchonMitgeteilt, terminVorbei, lieferzeitAbgleiche, gehtDirekt, terminNachricht, textDialog: () => {}, setzeSchritt: async () => true, orgSchreiben: async () => ({}), ladeNeu: async () => {},
    belege, ensureBelege: () => {}, stornoOhneBestellungHtml: () => '<i>OHNE-BESTELLUNG</i>', darfAnsicht: () => einkaufRecht, laufStand: d => (d?.letzterLauf?.alt ? { text: 'Postfach zuletzt gelesen vor 6 Stunden', ton: 'warn' } : { text: '', ton: '' }),
    bestellArtPasst, shopBestellarbeit, bestellZahlungOffen,
    bestellKundenKey, gruppiereBestellzeilenNachKunde, sortKundenname, sortiereNachWichtigkeit,
    esc, plural, istNurLesend: () => lesend, fmtDateTime: () => '', fmtDate: () => '', geldText: () => '',
    statusText: () => '', ZAHLUNG_TEXT: {}, emptyState: text => text,
    bestellinhalt: () => ({ muster: { anzahl: 0 }, ware: { anzahl: 0 } }),
  });
  assert.equal(api.params, vorher, 'Zeichnen darf bestehende Route/Suche/Sortierung nicht umschreiben');
  return api;
}
const filterKnoepfe = html => [...html.matchAll(/<button\b[^>]*\bdata-param="bfilter"[^>]*>[\s\S]*?<\/button>/g)].map(m => m[0]);
const werte = html => filterKnoepfe(html).map(x => x.match(/data-value="([^"]*)"/)[1]);
const haupt = html => html.match(/<div class="chips chips-zeile bq-filter-haupt"[\s\S]*?<\/div>/)?.[0];
const weitere = html => html.match(/<details class="bq-filter-extra"[\s\S]*?<\/details>/)?.[0];
const summary = html => weitere(html).match(/<summary>([\s\S]*?)<\/summary>/)[1];

test('vier Arbeitsfilter sind direkt sichtbar, alle sieben Sonderfilter bleiben im nativen Aufklappbereich', () => {
  const { html } = ansicht();
  assert.deepEqual(werte(haupt(html)), ['', 'fertig', 'pruefen', 'alle']);
  assert.match(haupt(html), /data-value="" aria-pressed="true">Offen<\/button>/);
  assert.doesNotMatch(haupt(html), /Nicht fertig|Zahlung offen|Testbestellung/);
  assert.deepEqual(werte(weitere(html)), ['offen', 'bezahlt', 'unerfuellt', 'storniert', 'beratung', 'muster', 'test']);
  assert.equal(summary(html), 'Weitere Filter');
  assert.doesNotMatch(weitere(html), /^<details[^>]*\sopen(?:\s|>)/);
  assert.equal(filterKnoepfe(html).length, 11, 'kein bisheriger Filter darf wegfallen');
});

test('jeder aktive Sonderfilter ist im Summary benannt und automatisch aufgeklappt', () => {
  const filter = { offen: 'Zahlung offen', bezahlt: 'Bezahlt', unerfuellt: 'Unerfüllt', storniert: 'Storniert',
    beratung: 'Beratung offen', muster: 'Muster', test: 'Testbestellung' };
  for (const [wert, label] of Object.entries(filter)) {
    const { html } = ansicht(`tab=bestellungen&bfilter=${wert}`);
    assert.match(weitere(html), /^<details class="bq-filter-extra" open>/);
    assert.equal(summary(html), `Weitere Filter · ${label}`);
    assert.ok(filterKnoepfe(weitere(html)).some(k => k.includes(`data-value="${wert}" aria-pressed="true"`)));
    assert.equal(filterKnoepfe(haupt(html)).filter(k => k.includes('aria-pressed="true"')).length, 0);
  }
});

test('Hauptfilter halten den Sonderbereich geschlossen und markieren die richtige vorhandene Auswahl', () => {
  for (const wert of ['nicht_fertig', 'fertig', 'pruefen', 'alle']) {
    const { html } = ansicht(`tab=bestellungen&bfilter=${wert}`);
    const routenwert = wert === 'nicht_fertig' ? '' : wert;
    assert.ok(filterKnoepfe(haupt(html)).some(k => k.includes(`data-value="${routenwert}" aria-pressed="true"`)));
    assert.doesNotMatch(weitere(html), /^<details[^>]*\sopen(?:\s|>)/);
  }
});

test('Musterfilter erhaelt Suche, Sortierrichtung und Blaetterparameter sowie den Suchweg in alle Bestellungen', () => {
  const query = 'tab=bestellungen&bfilter=muster&bq=Blau&bsort=orderName&bdir=asc&bseite=4';
  const zeilen = [zeile('B', { auftrag: { positionen: [{ istMuster: true, titel: 'Test Blau' }] } }),
    zeile('A', { tags: { beratung: [], typ: ['Muster'], sonstige: [] }, kundenname: 'Blau Test' }),
    zeile('C', { kundenname: 'Blau Test' }), zeile('D', { auftrag: { positionen: [{ istMuster: true, titel: 'Test Grau' }] } })];
  const { html, gefiltert } = ansicht(query, zeilen);
  assert.deepEqual(Array.from(gefiltert, z => z.orderId), ['A', 'B']);
  assert.match(html, /value="Blau" data-param="bq"/);
  assert.match(html, /Sortiert nach Bestellnr\. aufsteigend/);
  const href = html.match(/href="([^"]*)">In allen Bestellungen suchen/)[1].replaceAll('&amp;', '&');
  const params = new URLSearchParams(href.split('?')[1]);
  assert.equal(params.get('bfilter'), 'alle');
  assert.equal(params.get('bq'), 'Blau');
  assert.equal(params.get('bsort'), 'orderName');
  assert.equal(params.get('bdir'), 'asc');
  assert.equal(params.has('bseite'), false, 'Suchwechsel darf nicht auf einer alten leeren Seite landen');
});

test('Kontrolle und Abschluss bleiben echte Arbeitslisten mit alten Treffern statt verstecktem Archiv', () => {
  const zeilen = [zeile('PRUEFEN', { datum: '2020-01-01', abgehakt: {} }),
    zeile('FERTIG', { datum: '2020-01-01', fertig: true }), zeile('STORNO', { storniert: true }),
    zeile('TEST', { testbestellung: true })];
  const kontrolle = ansicht('tab=bestellungen&bfilter=pruefen', zeilen);
  assert.deepEqual(Array.from(kontrolle.gefiltert, z => z.orderId), ['PRUEFEN']);
  assert.match(kontrolle.html, /data-bq-toggle="PRUEFEN"/);
  const fertig = ansicht('tab=bestellungen&bfilter=fertig', zeilen);
  assert.match(fertig.html, /data-bq-toggle="FERTIG"/);
  assert.doesNotMatch(fertig.html, /ältere über die Suche/);
  const alle = ansicht('tab=bestellungen&bfilter=alle', zeilen);
  for (const id of ['PRUEFEN', 'FERTIG', 'STORNO']) assert.match(alle.html, new RegExp(`data-bq-toggle="${id}"`));
  assert.doesNotMatch(alle.html, /data-bq-toggle="TEST"/);
});

// ---------------------------------------------------------------------------
// Farben und naechster Schritt der Warenliste (Rundgang 06.11.2026, #1996)
// ---------------------------------------------------------------------------

const JETZT = Date.parse('2026-11-06T12:00:00Z');
const wp = (lineItemId, extra = {}) => ({ lineItemId, istMuster: false, menge: 1, lieferant: 'A', route: 'SUPPLIER_TO_TP',
  titel: 'Teppich', farbe: lineItemId === 'b' ? 'Blau' : 'Rot', grosshaendlerId: 'TEST-ARTIKEL', bestellmenge: { menge: 1, einheit: 'stk' }, ...extra });
function warenZeile(id, positionen, status = {}) {
  const a = { id, name: `#TEST-${id}`, datum: '2026-10-20T08:00:00Z', offen: true, bezahlt: 'PAID', erfuellt: 'UNFULFILLED',
    ampel: 'gruen', checks: {}, positionen, details: { kunde: { name: `Testkunde ${id}` }, tags: [] } };
  const statusAlle = Object.fromEntries(Object.entries(status).map(([k, v]) => [`${id}::${k}`, v]));
  return { ...bestellzeile(a, { statusAlle }), orderName: `#TEST-${id}` };
}
const tag = n => new Date(JETZT - n * 864e5).toISOString();
const zeileHtml = (html, id) => html.match(new RegExp(`<tr class="bq-row[^"]*" data-bq-toggle="${id}"[\\s\\S]*?</tr>`))?.[0] || '';
const standKlasse = tr => tr.match(/class="bq-fortschritt ([a-z]+)"/)?.[1];
const naechster = tr => tr.match(/<td data-l="Nächster Schritt">([\s\S]*?)<\/td>/)?.[1];

test('Warenliste: Warten ist ruhig, Unbestelltes gelb, Rot nur aus der Ampel der Warenpositionen', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: JETZT });
  const zeilen = [
    warenZeile('NEU', [wp('a')]),
    warenZeile('WARTET', [wp('a')], { a: { status: 'bestellt', bestelltAm: tag(3) } }),
    warenZeile('ALT', [wp('a')], { a: { status: 'bestellt', bestelltAm: tag(15) } }),
    warenZeile('BLOCK', [wp('a', { grosshaendlerId: 'UNGEKLAERT' })]),
  ];
  const { html } = ansicht('tab=bestellungen&bart=ware&bsort=wichtigkeit', zeilen);
  const neu = zeileHtml(html, 'NEU'), wartet = zeileHtml(html, 'WARTET'), alt = zeileHtml(html, 'ALT'), block = zeileHtml(html, 'BLOCK');
  assert.equal(standKlasse(neu), 'offen', 'bezahlt, noch nicht bestellt: zu tun');
  assert.doesNotMatch(neu, /ampel-rot/, 'eine neue Bestellung ist kein Problem');
  assert.equal(standKlasse(wartet), 'unterwegs');
  assert.doesNotMatch(wartet, /ampel-/, 'Warten beim Lieferanten ohne Verzug bleibt ruhig');
  assert.equal(naechster(wartet), 'wartet auf Lieferant · seit 3 Tagen', 'der Stand "bestellt" wird nicht wiederholt');
  assert.match(alt, /<span class="ampel ampel-rot"[^>]*><span class="ampel-zeichen" aria-hidden="true">×<\/span>Überfällig · 15 Tage beim Lieferanten<\/span>/);
  assert.match(block, /ampel-rot[^>]*>[\s\S]*?Einkauf ungeklärt<\/span>/, 'fehlende Bestellangaben halten auf');
  // Bestell-Ampel (04.12.2026): Punkt vorn, Grund als Plakette, Handgriff daneben - Farbe nie allein.
  assert.match(neu, /<span class="bq-punkt gelb" aria-hidden="true"><\/span>/);
  assert.match(neu, /ampel-gelb[^>]*>[\s\S]*?Noch nicht bestellt<\/span>/);
  assert.match(naechster(neu), /<strong class="bq-handgriff">Beim Lieferanten bestellen · heute<\/strong>/);
  assert.match(naechster(alt), /<strong class="bq-handgriff">Lieferanten anrufen · heute<\/strong>/);
  assert.match(wartet, /<span class="bq-punkt" aria-hidden="true"><\/span>/, 'ruhig: leerer Ring, keine Farbe');
  assert.match(wartet, /class="bq-row bq-kompakt/, 'was nur wartet, steht als Einzeiler unten');
  // Zwei Abschnitte, oben rot vor gelb, je die aelteste zuerst.
  const dran = html.slice(html.indexOf('Wir sind dran'), html.indexOf('Wartet auf Lieferant'));
  assert.match(html, /Wir sind dran <span class="small muted">· 2 dringend, 1 zu tun<\/span>/);
  assert.match(html, /Wartet auf Lieferant <span class="small muted">· 1 Bestellung<\/span>/);
  assert.deepEqual([...dran.matchAll(/<tr class="bq-row[^"]*" data-bq-toggle="([A-Z]+)"/g)].map(m => m[1]), ['ALT', 'BLOCK', 'NEU']);
  assert.doesNotMatch(dran, /data-bq-toggle="WARTET"/);
  // Die Farben selbst: offen = gelb (zu tun), unterwegs = ruhig, nirgends Rot ueber die Klasse.
  const css = fs.readFileSync(new URL('../app.css', import.meta.url), 'utf8');
  assert.match(css, /\.bq-fortschritt\.offen \{ color: var\(--warn\); \}/);
  assert.match(css, /\.bq-fortschritt\.unterwegs \{ color: var\(--text-2\); \}/);
  assert.doesNotMatch(css, /\.bq-fortschritt[^{]*\{[^}]*--crit/);
});

test('Warenliste: Teillieferung zeigt denselben Satz wie "Je Auftrag", ein bestaetigter Termin bleibt', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: JETZT });
  const positionen = [wp('a'), wp('b')];
  const status = { a: { status: 'geliefert', bestelltAm: tag(5), geliefertAm: tag(1) }, b: { status: 'bestellt', bestelltAm: tag(5) } };
  const z = warenZeile('TEIL', positionen, status);
  const { html } = ansicht('tab=bestellungen&bart=ware', [z,
    warenZeile('TERMIN', [wp('a')], { a: { status: 'bestellt', bestelltAm: tag(2), beschaffung: { liefertermin: '2026-11-12' } } })]);
  // "Je Auftrag": Gruppen der Bestelluebersicht, Stand je Position aus dem Auftragsfluss.
  const ab = auftragsAblauf({ id: 'TEIL' }, { gruppen: [{ lieferant: 'A', positionen: positionen.map(p => ({ ...p, orderId: 'TEIL' })) }] },
    p => status[p.lineItemId]);
  const satz = teilstandText(ab, einordnung(ab, null, new Date(JETZT)), { lieferantName: id => lieferantAnzeige(id) });
  assert.equal(satz, 'Teillieferung: 1 von 2 Warenartikeln da – fehlt noch: Teppich · Blau (Lieferant A)');
  assert.equal(naechster(zeileHtml(html, 'TEIL')), satz);
  assert.equal(naechster(zeileHtml(html, 'TERMIN')), 'Ware kommt bis 12.11.2026');
});

test('Dringendes zuerst ist die Voreinstellung; "Neueste zuerst" steht ausdruecklich in der Adresse', () => {
  const { html } = ansicht('tab=bestellungen', [zeile('A1')]);
  assert.match(html, /data-bq-dringend aria-pressed="true"/);
  assert.match(html, /data-bq-neueste aria-pressed="false"/);
  assert.doesNotMatch(html, /Sortiert nach/, 'die Voreinstellung braucht keinen Zusatz');
  assert.match(ansicht('tab=bestellungen&bsort=datum', [zeile('A1')]).html, /data-bq-neueste aria-pressed="true"/);
});

test('Von Hand abgehakt ohne Versandbuchung: nach 7 Tagen wieder gelb in der offenen Liste', (t) => {
  // Die Ansicht laeuft in einem eigenen vm-Kontext mit echter Uhr (30-Tage-Grenze von "Abgehakt / versandt").
  const neulich = new Date(Date.now() - 9 * 864e5).toISOString();
  t.mock.timers.enable({ apis: ['Date'], now: JETZT });
  const frisch = zeile('FRISCH', { datum: neulich, abgehakt: { zeit: tag(2) } }), alt = zeile('LANGE', { datum: neulich, abgehakt: { zeit: tag(8) } });
  const { html } = ansicht('tab=bestellungen', [frisch, alt]);
  const dran = html.slice(html.indexOf('Wir sind dran'), html.indexOf('bq-erledigt'));
  assert.match(dran, /data-bq-toggle="LANGE"/);
  assert.match(dran, /ampel-gelb[^>]*>[\s\S]*?Abgehakt, Versand nicht gebucht<\/span>/);
  assert.doesNotMatch(dran, /data-bq-toggle="FRISCH"/, 'ein frischer Haken blendet weiter aus');
  assert.match(html.slice(html.indexOf('bq-erledigt')), /data-bq-toggle="FRISCH"/);
});

test('Lieferzeit laut Auftragsbestaetigung steht an der Bestellung, mit Abgleich zur Lieferzeit im Shop', () => {
  const ab = { status: 'bestellt', ueber: 'kunde', bestelltAm: '2026-10-21T08:00:00.000Z', belegvermerke: { ab: { belegId: 'b1', datum: '2026-10-22T08:00:00.000Z', quelle: 'beleg', liefertermin: '2026-12-18',
    angaben: { kw: { woche: 51, jahr: 2026, teil: 'ende' }, ungefaehr: true, art: 'versand', versandart: { text: 'UPS Standard', weg: 'paket', dienst: 'UPS' } } } } };
  const ware = (eintrag, shop) => zeile('#2001', { offen: true, auftrag: { positionen: [{ lineItemId: 'l1', titel: 'Teppich nach Maß', handle: 'teppich', route: 'DROPSHIP', lieferant: 'D' }] },
    positionsstatus: { l1: eintrag }, ...(shop ? { shopLieferzeit: { l1: shop } } : {}) });
  const laenger = ansicht('tab=bestellungen', [ware(ab, 'ca. 2–3 Wochen')]).html;
  assert.match(laenger, /<span class="bq-ab-termin">Laut AB: Versand ab Werk ca\. Ende KW 51 \(bis 18\.12\.\) · UPS Standard<\/span>/);
  assert.match(laenger, /<span class="bq-ab-shop laenger"[^>]*>Shop: 2–3 Wochen – länger: rund 9 Wochen ab Bestellung, Shop-Angabe prüfen<\/span>/);
  assert.match(laenger, /title="Laut Auftragsbestätigung vom 22\.10\.: Versand ab Werk/);
  // Termin der AB liegt hinter uns, die Ware ist noch beim Lieferanten: das steht dabei.
  const alt = { ...ab, belegvermerke: { ab: { ...ab.belegvermerke.ab, liefertermin: '2026-10-30', angaben: { art: 'ankunft' } } } };
  assert.match(ansicht('tab=bestellungen', [ware(alt)]).html, /Laut AB: Anlieferung beim Kunden 30\.10\.2026<\/span> <span class="bq-ab-vorbei">Termin vorbei<\/span>/);
  // "Versand ab Werk" gestern: die Ware ist unterwegs, die Ampel sagt "Im Plan" - also noch kein "Termin vorbei".
  // Erst nach der Laufzeit (Paket: 3 Tage) steht es da.
  const tagVor = n => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(Date.now() - n * 864e5));
  const abWerk = n => ({ ...ab, belegvermerke: { ab: { ...ab.belegvermerke.ab, liefertermin: tagVor(n), angaben: { art: 'versand', versandart: { text: 'UPS Standard', weg: 'paket', dienst: 'UPS' } } } } });
  assert.doesNotMatch(ansicht('tab=bestellungen', [ware(abWerk(1))]).html, /bq-ab-vorbei/);
  assert.match(ansicht('tab=bestellungen', [ware(abWerk(5))]).html, /Versand ab Werk [^<]*<\/span> <span class="bq-ab-vorbei">Termin vorbei<\/span>/);
  // Geht die Ware erst zu uns, steht das dabei - am Telefon ist das nicht der Tag beim Kunden.
  const beiUns = zeile('#2001', { offen: true, auftrag: { positionen: [{ lineItemId: 'l1', titel: 'Teppich nach Maß', handle: 'teppich', route: 'DROPSHIP', lieferant: 'D' }] },
    positionsstatus: { l1: { ...alt, ueber: 'laden' } } });
  assert.match(ansicht('tab=bestellungen', [beiUns]).html, /Laut AB: Anlieferung bei uns 30\.10\.2026<\/span>/);
  // Ohne Shop-Text nur die Angabe der AB; ohne AB, bei gelieferter Ware und bei Storno nichts.
  const ohneShop = ansicht('tab=bestellungen', [ware(ab)]).html;
  assert.match(ohneShop, /bq-ab-termin/);
  assert.doesNotMatch(ohneShop, /bq-ab-shop/);
  for (const z of [ware({ status: 'bestellt' }), ware({ ...ab, status: 'geliefert' }), { ...ware(ab), storniert: true }]) {
    assert.doesNotMatch(ansicht('tab=bestellungen&bfilter=alle', [z]).html, /bq-ab/);
  }
});

test('Warnzeile: veralteter Bestelldatenstand steht ueber der Liste; der Postfach-Lauf seit 08.12.2026 nicht mehr', () => {
  assert.doesNotMatch(ansicht('tab=bestellungen', [zeile('A1')]).html, /Stand nicht aktuell/);
  const alt = new Date(Date.now() - 3 * 36e5).toISOString();
  const { html } = ansicht('tab=bestellungen', [zeile('A1')], {
    aktualisierung: { verfuegbar: true, teile: { bestellungen: { erfolg: true, zeitpunkt: alt } } },
    belege: { daten: { verfuegbar: true, letzterLauf: { alt: true } } } });
  assert.match(html, /<p class="notice warn" role="status"><strong>Stand nicht aktuell:<\/strong> Bestelldaten seit 3 Stunden nicht aktualisiert\./);
  assert.doesNotMatch(html, /Postfach/, 'Lieferantenpost steht nicht mehr im Dashboard (Inhaber 08.12.2026)');
  assert.match(html, /heißt dann nicht „alles in Ordnung“/);
});

test('Storno vom Lieferanten macht die Bestellung rot, sobald die Belege gelesen sind', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: JETZT });
  const z = warenZeile('S', [wp('a')], { a: { status: 'bestellt', bestelltAm: tag(2) } });
  const { html } = ansicht('tab=bestellungen', [z], { belege: { daten: { verfuegbar: true, letzterLauf: {}, abweichungen: [{ art: 'storno', orderId: 'S' }] } } });
  assert.match(zeileHtml(html, 'S'), /ampel-rot[^>]*>[\s\S]*?Storno vom Lieferanten<\/span>/);
});

test('Liefertermin an den Kunden: alle Artikel mit demselben Termin in einem Satz; der Haken gilt nur fuer den mitgeteilten Termin', () => {
  const ab = (tag, kw) => ({ status: 'bestellt', ueber: 'kunde', bestelltAm: '2026-11-17T08:00:00.000Z', belegvermerke: { ab: { belegId: 'b1', datum: '2026-11-19T08:00:00.000Z', quelle: 'beleg', liefertermin: tag,
    angaben: { kw, art: 'versand', versandart: { text: 'UPS Standard', weg: 'paket', dienst: 'UPS' } } } } });
  const pos = (id, titel) => ({ lineItemId: id, titel, handle: 'teppich', route: 'DROPSHIP', lieferant: 'D' });
  const z = (eintraege, extra = {}) => zeile('#2001', { offen: true, auftrag: { positionen: Object.keys(eintraege).map((id, i) => pos(id, `Teppich ${'ABC'[i]}`)) }, positionsstatus: eintraege, ...extra });
  const kw51 = ab('2026-12-18', { woche: 51, jahr: 2026 });
  const text = zeilen => ansicht('tab=bestellungen', zeilen, { extra: 'terminNachrichtFuer(kunden.bestellungen.zeilen[0])' }).extra;
  // Ein Artikel: beim Namen genannt.
  assert.match(text([z({ l1: kw51 })]).text, /Ihr Artikel „Teppich A“ verlässt das Werk/);
  // Zwei Artikel, eine AB: beide gemeint, nicht nur der erste.
  const beide = text([z({ l1: kw51, l2: kw51 })]);
  assert.match(beide.text, /Ihre Ware verlässt das Werk voraussichtlich in der Kalenderwoche 51/);
  assert.equal(beide.vermerk, 'Kunde über Liefertermin informiert: Versand ab Werk KW 51 (14.12.–18.12.)');
  // Drei Artikel, nur zwei mit Termin: die zwei beim Namen.
  assert.match(text([z({ l1: kw51, l2: kw51, l3: { status: 'bestellt' } })]).text, /Ihre Artikel „Teppich A“ und „Teppich B“ verlassen das Werk/);
  // Verschiedene Termine: je ein Satz.
  assert.match(text([z({ l1: kw51, l2: ab('2027-01-15', { woche: 2, jahr: 2027 }) })]).text, /Ihr Artikel „Teppich A“ verlässt[^\n]+\nIhr Artikel „Teppich B“ verlässt das Werk voraussichtlich in der Kalenderwoche 2 /);
  // Haken: nur solange der Vermerk denselben Termin nennt.
  const haken = zeilen => ansicht('tab=bestellungen', zeilen, { extra: 'terminMitgeteiltAktuell(kunden.bestellungen.zeilen[0], terminNachrichtFuer(kunden.bestellungen.zeilen[0]))' }).extra;
  const notiz = [{ am: '2026-11-20T09:00:00.000Z', von: 'Büro', text: beide.vermerk }];
  assert.equal(haken([z({ l1: kw51, l2: kw51 })]), false);
  assert.equal(haken([z({ l1: kw51, l2: kw51 }, { verlaufNotizen: notiz })]), true);
  const neu = ab('2027-01-15', { woche: 2, jahr: 2027 });
  assert.equal(haken([z({ l1: neu, l2: neu }, { verlaufNotizen: notiz })]), false, 'neuer Termin: der alte Vermerk gilt nicht mehr');
});

test('AB-Abgleich an der Bestellung: Abweichung gelb und unter "Wir sind dran", nicht Pruefbares leise, passt nur als Zeichen; ohne Ergebnis aendert sich nichts', () => {
  const befunde = {
    ABW: { stand: 'abweichung', verglichen: [], nichtVerglichen: [], zeilen: [{ art: 'abweichung', text: 'Testteppich: Menge weicht ab <1>' }, { art: 'offen', text: 'Farbe nicht prüfbar' }] },
    OFFEN: { stand: 'offen', verglichen: [], nichtVerglichen: [], auch: ['#9009'], zeilen: [{ art: 'offen', text: 'Artikel nicht prüfbar' }, { art: 'offen', text: 'Zweiter Punkt' }] },
    HINW: { stand: 'hinweis', verglichen: [], nichtVerglichen: [], zeilen: [{ art: 'hinweis', text: 'mehr bestätigt als bestellt' }] },
    PASST: { stand: 'passt', verglichen: ['Menge', 'Maß'], nichtVerglichen: ['Artikelnummer'], zeilen: [] } };
  const belege = mit => ({ daten: { verfuegbar: true, belege: Object.keys(befunde).map(id => ({ id: `b-${id}`, viewUrl: `https://mail.example/${id}` })),
    abweichungen: Object.keys(befunde).map(id => ({ art: 'ab_pruefen', orderId: id, orderName: id, belegId: `b-${id}`, datum: '2026-10-21', positionen: [{ lineItemId: 'L1', titel: 'Testteppich' }], ...(mit ? { befund: befunde[id] } : {}) })) } });
  const zeilen = Object.keys(befunde).map(id => warenZeile(id, [wp('L1')], { L1: { status: 'bestellt', bestelltAm: new Date().toISOString() } }));
  const zeig = (opt, query = 'tab=bestellungen') => ansicht(query, zeilen, { lesend: false, ...opt }).html;
  const ohne = zeig({ belege: belege(false) });
  assert.equal(ohne, zeig({ belege: { daten: { verfuegbar: true, belege: [], abweichungen: [] } } }), 'Schalter aus: kein Zeichen anders');
  assert.doesNotMatch(ohne, /bq-abgleich|AB weicht ab/);

  const html = zeig({ belege: belege(true) });
  const [dran, wartet] = html.split('<section class="bq-wartet">');
  assert.match(dran, /AB weicht ab/);
  assert.match(dran, /class="bq-ab-warn">Testteppich: Menge weicht ab &lt;1&gt;</);
  assert.match(dran, /class="bq-ab-leise">Farbe nicht prüfbar</);
  assert.equal(dran.split('data-ls-ab-beleg="b-ABW" data-af-order="ABW" data-af-item="L1"').length - 1, 2, 'Tabelle und Karte');
  assert.doesNotMatch(wartet, /bq-ab-warn|AB weicht ab/, 'Warnfarbe nur fuer Abweichungen');
  assert.match(wartet, /AB nicht ganz prüfbar: Artikel nicht prüfbar · und 1 weiterer Hinweis</);
  assert.match(wartet, /class="bq-ab-leise">AB mit Hinweis: mehr bestätigt als bestellt</);
  assert.doesNotMatch(wartet, /data-ls-ab-beleg|AB verglichen/, 'Einzeiler bleiben Einzeiler');

  const auf = ansicht('tab=bestellungen', zeilen, { lesend: false, belege: belege(true), extra: "(kunden.erweitert.add('OFFEN'), kunden.bestellungen.zeilen.map(z => abgleichHtml(z)).join(''))" }).extra;
  assert.match(auf, /Zweiter Punkt/);
  assert.match(auf, /gilt auch für #9009/);
  assert.match(auf, /data-ls-ab-beleg="b-OFFEN"/);
  assert.match(auf, /class="bq-ab-leise"[^>]*>AB verglichen: Menge, Maß passt \(Artikelnummer nicht verglichen\)\. Alles andere bitte selbst ansehen, auch Lieferweg und Zuschläge\./);
  const lesen = zeig({ belege: belege(true), lesend: true });
  assert.match(lesen, /AB weicht ab/);
  assert.doesNotMatch(lesen, /data-ls-ab-beleg/);
  // geprueft und vermerkt: der Hinweis verschwindet sofort, nicht erst mit dem naechsten Abruf der Belege
  const geprueft = zeilen.map(z => ({ ...z, positionsstatus: { L1: { ...z.positionsstatus.L1, beschaffung: { ab: { nummer: '1' } } } } }));
  assert.doesNotMatch(ansicht('tab=bestellungen', geprueft, { belege: belege(true) }).html, /bq-abgleich|AB weicht ab/);
});

test('AB weicht ab ist immer als Plakette da: auch wenn ein anderer Grund die Ampel gewinnt oder die Bestellung abgehakt ist, sonst genau einmal', () => {
  const mit = teil => ({ daten: { verfuegbar: true, belege: [{ id: 'alt', viewUrl: 'https://mail.example/alt' }, { id: 'neu', viewUrl: 'https://mail.example/neu' }],
    abweichungen: [{ art: 'ab_pruefen', orderId: 'X', orderName: 'X', belegId: 'neu', datum: '2026-10-21', positionen: [{ lineItemId: 'L1', titel: 'Testteppich' }], ...teil }] } });
  const abweichung = { stand: 'abweichung', verglichen: [], nichtVerglichen: [], zeilen: [{ art: 'abweichung', text: 'Menge weicht ab' }] };
  const bestellt = { L1: { status: 'bestellt', bestelltAm: new Date().toISOString() } };
  const plaketten = html => html.split('</span>AB weicht ab</span>').length - 1;
  const zeig = (extra, teil = { befund: abweichung }, opt = {}) => ansicht('tab=bestellungen&bfilter=alle', [{ ...warenZeile('X', [wp('L1')], bestellt), orderId: 'X', ...extra }], { belege: mit(teil), lesend: false, ...opt }).html;
  // Tabelle und Karte: je eine Plakette
  assert.equal(plaketten(zeig({})), 2, 'gewinnt selbst: nicht doppelt');
  const rueckruf = zeig({ rueckrufThema: 'Testthema' });
  assert.match(rueckruf, /Rückruf offen/, 'die Rangfolge der Ampel bleibt');
  assert.equal(plaketten(rueckruf), 2, 'roter Grund gewinnt');
  const termin = zeig({ terminOffen: true });
  assert.match(termin, /Liefertag mit Kunde ausmachen/);
  assert.equal(plaketten(termin), 2, 'anderer gelber Zusatzgrund gewinnt');
  assert.equal(plaketten(zeig({ abgehakt: { zeit: new Date().toISOString() } })), 2, 'abgehakt');
  assert.equal(plaketten(zeig({ rueckrufThema: 'Testthema' }, { befund: { ...abweichung, stand: 'offen', zeilen: [{ art: 'offen', text: 'nicht prüfbar' }] } })), 0, 'nur bei Abweichung');

  // aeltere AB wich ab, die neueste ist ungelesen (ohne Befund) oder nicht pruefbar
  const aeltere = [{ ...abweichung, belegId: 'alt', datum: '2026-10-12' }];
  const ungelesen = zeig({}, { aeltere });
  assert.equal(plaketten(ungelesen), 2);
  assert.match(ungelesen, /class="bq-handgriff">Auftragsbestätigung mit der Bestellung vergleichen</, 'die Bestellung ist dran, nicht nur beschriftet');
  assert.match(ungelesen, /class="bq-ab-warn">Menge weicht ab</);
  assert.match(ungelesen, /class="bq-ab-hinweis">Neuere AB vom  noch nicht geprüft</);
  assert.match(ungelesen, /mail\.example\/alt"[^>]*>Ältere AB ansehen<[\s\S]*mail\.example\/neu"[^>]*>Neuere AB ansehen</);
  assert.match(ungelesen, /data-ls-ab-beleg="neu"/, 'geprueft wird die neueste');
  const offen = zeig({}, { aeltere, befund: { stand: 'offen', zeilen: [{ art: 'offen', text: 'Farbe <x>' }] } });
  assert.match(offen, /noch nicht geprüft<[\s\S]*AB nicht ganz prüfbar: Farbe &lt;x&gt;</);
  // weicht auch die neuere ab: beide Punkte, eine Plakette, ein Knopf je Ansicht
  const beide = zeig({ rueckrufThema: 'Testthema' }, { aeltere, befund: { ...abweichung, zeilen: [{ art: 'abweichung', text: 'Farbe weicht ab' }] } });
  assert.match(beide, />Menge weicht ab<[\s\S]*>Farbe weicht ab</);
  assert.equal(plaketten(beide), 2);
  assert.equal(beide.split('data-ls-ab-beleg="neu"').length - 1, 2);
  assert.equal(plaketten(zeig({ rueckrufThema: 'Testthema' }, { aeltere, befund: { stand: 'passt', verglichen: ['Menge'], zeilen: [] } })), 2, 'neuere passt zu einer anderen Position');
  assert.doesNotMatch(zeig({}, { aeltere }, { lesend: true }), /data-ls-ab-beleg/);
  // neue Fassung derselben AB-Nummer, nicht pruefbar: eigener Wortlaut statt "Neuere AB"; beides zusammen nennt beides
  const fassung = [{ ...aeltere[0], neuereFassung: '2026-10-21' }];
  const f = zeig({}, { aeltere: fassung });
  assert.equal(plaketten(f), 2);
  assert.match(f, />Frühere Fassung der AB vom [^<]*<[\s\S]*>Menge weicht ab<[\s\S]*>Neuere Fassung vom [^<]*noch nicht prüfbar</);
  assert.doesNotMatch(f, /Neuere AB vom/);
  assert.match(zeig({}, { aeltere: [...fassung, ...aeltere] }), /Neuere Fassung vom [\s\S]*Neuere AB vom/);
});

test('Storno vom Lieferanten: Knopf "Storno erledigt" an der Bestellung, auch an abgehakten und versendeten; "lesen" sieht nur die Mail', () => {
  const abw = (orderId, belegId) => ({ art: 'storno', orderId, orderName: orderId, belegId, lieferant: 'A', datum: '2026-10-21' });
  const belege = { daten: { verfuegbar: true, belege: [{ id: 'm1', betreff: 'Storno <1>', viewUrl: 'https://mail.example/1' }, { id: 'm2' }, { id: 'm3' }, { id: 'm4' }],
    abweichungen: [abw('OFFEN', 'm1'), abw('OFFEN', 'm2'), abw('VERSENDET', 'm3'), abw('ABGEHAKT', 'm4'), { ...abw('ANDERE', 'm9'), art: 'ab_pruefen' }] } };
  const zeilen = [zeile('OFFEN'), zeile('VERSENDET', { datum: new Date().toISOString(), fulfillmentstatus: 'FULFILLED', fertig: true }), zeile('ABGEHAKT', { abgehakt: { zeit: new Date().toISOString() } }), zeile('ANDERE')];
  const { html } = ansicht('tab=bestellungen', zeilen, { belege, lesend: false });
  const arbeit = html.split('<details class="bq-erledigt"')[0];
  for (const [order, beleg] of [['OFFEN', 'm1'], ['OFFEN', 'm2'], ['VERSENDET', 'm3'], ['ABGEHAKT', 'm4']]) {
    // je einmal in der Tabelle (Desktop) und in der Karte (Handy)
    assert.equal(arbeit.split(`data-bl-erledigt="${beleg}" data-bl-order="${order}"`).length - 1, 2, `${order}/${beleg}`);
  }
  assert.doesNotMatch(html, /data-bl-erledigt="m9"/);
  assert.match(html, /href="https:\/\/mail\.example\/1"[^>]*title="Storno &lt;1&gt;"/);
  assert.doesNotMatch(ansicht('tab=bestellungen&bfilter=fertig', zeilen, { belege }).html, /data-bq-toggle="VERSENDET"/, 'erledigt ist sie erst ohne offenes Storno');
  const lesen = ansicht('tab=bestellungen', zeilen, { belege }).html;
  assert.doesNotMatch(lesen, /data-bl-erledigt/);
  assert.match(lesen, /https:\/\/mail\.example\/1/);
  // nach dem Klick: der neue Stand ohne Storno - keine Ampel, kein Knopf, versendete wieder im Bereich "Abgehakt / versandt"
  const danach = ansicht('tab=bestellungen', zeilen, { belege: { daten: { verfuegbar: true, belege: [], abweichungen: [] } }, lesend: false }).html;
  assert.doesNotMatch(danach, /Storno vom Lieferanten|data-bl-erledigt/);
  assert.match(danach.split('<details class="bq-erledigt"')[1], /data-bq-toggle="VERSENDET"/);
  // vom Kunden stornierte Bestellung: kein Hinweis
  assert.doesNotMatch(ansicht('tab=bestellungen&bfilter=alle', [zeile('OFFEN', { storniert: true })], { belege, lesend: false }).html, /data-bl-erledigt/);
});

test('Storno ohne Bestellung steht ueber der Liste, dorthin fuehrt der Link von "Heute" - nicht bei Suche, Sonderfiltern oder ohne Einkauf-Recht', () => {
  const zeig = (query, opt) => ansicht(query, [zeile('OFFEN')], opt).html;
  const html = zeig('tab=bestellungen');
  assert.equal(html.split('OHNE-BESTELLUNG').length - 1, 1);
  assert.ok(html.indexOf('OHNE-BESTELLUNG') < html.indexOf('Wir sind dran'), 'oben');
  assert.match(zeig('tab=bestellungen&bfilter=alle'), /OHNE-BESTELLUNG/);
  assert.match(ansicht('tab=bestellungen', []).html, /OHNE-BESTELLUNG/, 'auch ohne offene Bestellung');
  for (const q of ['tab=bestellungen&bq=Test', 'tab=bestellungen&bfilter=fertig']) assert.doesNotMatch(zeig(q), /OHNE-BESTELLUNG/, q);
  assert.doesNotMatch(zeig('tab=bestellungen', { einkaufRecht: false }), /OHNE-BESTELLUNG/);
});

test('Rueckfrage am Storno sagt, dass der Dienst danach wieder automatisch vermerken darf und keine Nachricht rausgeht', () => {
  const belege = { daten: { verfuegbar: true, belege: [{ id: 'm1' }], abweichungen: [{ art: 'storno', orderId: 'OFFEN', orderName: 'OFFEN', belegId: 'm1', lieferant: 'A', datum: '2026-10-21' }] } };
  const frage = ansicht('tab=bestellungen', [zeile('OFFEN')], { belege, lesend: false }).html.match(/data-bl-frage="([^"]*)"/)[1];
  assert.match(frage, /^Storno zu OFFEN abhaken\?/);
  assert.match(frage, /wieder automatisch vermerken/);
  assert.match(frage, /keine Nachricht/);
  assert.match(frage, /Zurücknehmen geht im Control Center nicht/);
});

test('Direktmuster nach der Frist stehen im eigenen Abschnitt, nicht unter "Wartet auf Lieferant"', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: JETZT });
  const wartend = id => warenZeile(id, [wp('a')], { a: { status: 'bestellt', bestelltAm: tag(3) } });
  const da = { ...wartend('DA'), direktmuster: { ab: '2026-10-20', erreicht: true, nachfassAb: null }, naechsterSchritt: { wer: 'kunde', text: 'Muster vermutlich beim Kunden', stufe: 'warten' } };
  // Nachfrage faellig (Schalter an): "wir" sind dran, das Muster ist trotzdem beim Kunden. Fehlt noch eins ueber uns: nicht.
  const nachfrage = { ...wartend('NACHFRAGE'), direktmuster: { ab: '2026-10-20', erreicht: true, nachfassAb: '2026-10-20' }, naechsterSchritt: { wer: 'wir', text: 'Muster nach Versand nachfassen', stufe: 'faellig' } };
  const teils = { ...wartend('TEILS'), direktmuster: { ab: '2026-10-20', erreicht: true, nachfassAb: null, restOffen: true } };
  const { html } = ansicht('tab=bestellungen&bsort=wichtigkeit', [wartend('WARTET'), da, nachfrage, teils]);
  const [vorher, danach] = html.split('Muster vermutlich beim Kunden <span class="small muted">· 2 Bestellungen</span>');
  assert.match(vorher, /Wartet auf Lieferant <span class="small muted">· 2 Bestellungen<\/span>/);
  assert.match(vorher, /data-bq-toggle="WARTET"/);
  assert.match(vorher, /data-bq-toggle="TEILS"/);
  assert.match(danach, /data-bq-toggle="NACHFRAGE"/);
  assert.doesNotMatch(vorher, /data-bq-toggle="DA"/);
  assert.match(danach, /data-bq-toggle="DA"/);
});
