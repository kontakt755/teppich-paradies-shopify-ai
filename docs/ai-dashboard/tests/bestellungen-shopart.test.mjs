import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { bestellzeile } from '../../../operations/lib/bestellliste.mjs';
import { esc, plural } from '../kern/helfer.mjs';
import { bestellArbeitsstand, bestellungAusgeblendet, bestellPruefgruende, bestellZahlungOffen } from '../lib/bestellarbeit.mjs';
import { bestellArtPasst, warenArbeitsstand, shopBestellarbeit, kontrollGruende } from '../lib/shop-bestellarbeit.mjs';
import { bestellKundenKey, gruppiereBestellzeilenNachKunde, sortKundenname, sortiereNachWichtigkeit } from '../lib/kunden-bestellgruppen.mjs';
import { lieferantName as lieferantAnzeige } from '../lib/einkauf-lieferanten.mjs';
import { warteWort, warteTitel } from '../lib/ampel.mjs';
import { ampelPlakette } from '../bausteine/ampel.mjs';
import { bestellAmpelKontext } from './_bestellansicht-kontext.mjs';

const quelle = fs.readFileSync(new URL('../ansichten/kunden/bestellungen.mjs', import.meta.url), 'utf8')
  .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];\s*/gm, '').replace(/^export\s/gm, '');
function zeile(id, arten = [false], staende = [], extra = {}) {
  const a = { id, name: `#TEST-${id}`, datum: '2026-10-22T08:00:00Z', offen: true, bezahlt: 'PAID', erfuellt: 'UNFULFILLED',
    ampel: 'gruen', checks: {}, details: { kunde: { name: 'Testkunde' }, tags: [] },
    positionen: arten.map((istMuster, i) => ({ lineItemId: `p${i}`, istMuster, menge: 1,
      bestellmenge: { menge: 1, einheit: istMuster ? 'muster' : 'paket' } })) };
  const statusAlle = Object.fromEntries(staende.map((status, i) => [`${id}::p${i}`, status ? (typeof status === 'object' ? status : { status }) : null]));
  return { ...bestellzeile(a, { statusAlle }), ...extra };
}
function ansicht(query, zeilen, extras = {}, kontext = {}) {
  const state = { route: { view: 'kunden', params: new URLSearchParams(query) } };
  const vorher = state.route.params.toString();
  const bestellungen = { verfuegbar: true, zeilen, ...extras };
  const r = vm.runInNewContext(`${quelle}\n({ html:viewKundenBestellungen(),
    liste:bestellzeileGefiltert(kunden.bestellungen.zeilen,state.route.params),
    offen:bestellungenOffen({art:'ware'}), gesamt:bestellungenOffen(),
    sichtbar:bestellzeileGefiltert(kunden.bestellungen.zeilen,state.route.params).filter(z=>!istErledigt(z)).map(z=>z.orderId),
    params:state.route.params.toString() })`, { 
    URLSearchParams, state, kunden: { bestellungen, erweitert: new Set() },
    bestellArbeitsstand, bestellungAusgeblendet, bestellPruefgruende, kontrollGruende, bestellZahlungOffen,
    bestellArtPasst, warenArbeitsstand, shopBestellarbeit,
    lieferantAnzeige, warteWort, warteTitel, ampelPlakette, ...bestellAmpelKontext, einkauf: {}, ensureEinkaufLieferanten: () => {},
    bestellKundenKey, gruppiereBestellzeilenNachKunde, sortKundenname, sortiereNachWichtigkeit,
    esc, plural, istNurLesend: () => true, fmtDateTime: () => '', fmtDate: () => '', geldText: () => '',
    statusText: () => '', ZAHLUNG_TEXT: {}, emptyState: t => t, stoerungState: () => 'Lesefehler',
    bestellinhalt: () => ({ muster: { anzahl: 0 }, ware: { anzahl: 0 } }), ...kontext,
  });
  assert.equal(r.params, vorher, 'Darstellung darf Art-, Such- oder Statuskontext nicht umschreiben');
  return { ...r, ids: Array.from(r.liste, z => z.orderId), sichtbar: Array.from(r.sichtbar) };
}

test('ohne Art bleiben alte direkte Suchlinks vollstaendig einschliesslich Muster und gemischt', () => {
  const z = [zeile('W'), zeile('M', [true]), zeile('G', [false, true])];
  const r = ansicht('tab=bestellungen&bfilter=alle&bq=TEST&bsort=orderName&bdir=asc', z);
  assert.deepEqual(r.ids, ['G', 'M', 'W']);
  assert.match(r.html, /data-param="bart" data-value="" aria-pressed="true">Waren und Muster/);
});

test('explizite Waren- und Musterwahl sind orthogonal zu allen vorhandenen Statusfiltern', () => {
  const z = [zeile('W'), zeile('M', [true]), zeile('G', [false, true]),
    zeile('MW-PENDING', [false, true], [], { zahlungsstatus: 'PENDING' }),
    zeile('M-PENDING', [true], [], { zahlungsstatus: 'PENDING' }),
    zeile('W-STORNO', [false], [], { storniert: true }), zeile('M-STORNO', [true], [], { storniert: true })];
  assert.deepEqual(ansicht('tab=bestellungen&bart=ware&bfilter=alle&bsort=orderName&bdir=asc', z).ids,
    ['G', 'MW-PENDING', 'W', 'W-STORNO']);
  assert.deepEqual(ansicht('tab=bestellungen&bart=muster&bfilter=alle&bsort=orderName&bdir=asc', z).ids,
    ['G', 'M', 'M-PENDING', 'M-STORNO', 'MW-PENDING']);
  assert.deepEqual(ansicht('tab=bestellungen&bart=ware&bfilter=offen', z).ids, ['MW-PENDING']);
  assert.deepEqual(ansicht('tab=bestellungen&bart=ware&bfilter=storniert', z).ids, ['W-STORNO']);
});

test('Warenliste zeigt bei gemischt den Warenstand, laesst Ursprung und Gesamtbestellaktionen unangetastet', () => {
  const z = zeile('G', [false, true], ['geliefert', null], { naechsterSchritt: { text: 'Muster bestellen' } });
  const r = ansicht('tab=bestellungen&bart=ware&bsort=wichtigkeit', [z]);
  assert.match(r.html, /Ware eingetroffen/);
  assert.match(r.html, /Eingetroffen – noch packen/, 'derselbe Schritt wie "Von uns abschicken" und "Laden"');
  assert.doesNotMatch(r.html, /Muster bestellen/);
  assert.equal(r.liste[0].fortschritt.stufe, 'offen', 'Originalfortschritt bleibt an der Gesamtbestellung');
  assert.equal(r.liste[0].auftrag.positionen.length, 2, 'Details verlieren keine Musterposition');
  assert.equal(z.fortschritt.stufe, 'offen', 'Ableitung aendert keine Quelle');
});

test('offene Warenliste, Navigationszahl und Startseitenprojektion zaehlen exakt dieselben Auftraege', () => {
  const z = [zeile('W'), zeile('M', [true]), zeile('G-W-FERTIG', [false, true], [{ status: 'erledigt', shopifyVersand: { status: 'gebucht' } }]),
    zeile('LEGACY-OHNE-VERSAND', [false], ['erledigt']),
    zeile('G-M-FERTIG', [false, true], [null, 'erledigt']),
    zeile('HAKEN', [false], [], { abgehakt: {} }),
    zeile('VERSANDT', [false], [], { fulfillmentstatus: 'FULFILLED' }),
    zeile('VERSANDT-ZAHLUNG', [false], [], { fulfillmentstatus: 'FULFILLED', zahlungsstatus: 'PENDING' }),
    zeile('TEST', [false], [], { testbestellung: true }), zeile('STORNO', [false], [], { storniert: true })];
  const r = ansicht('tab=bestellungen&bart=ware&bsort=wichtigkeit', z);
  const arbeit = shopBestellarbeit({ verfuegbar: true, zeilen: z });
  assert.equal(r.offen, 5);
  assert.equal(r.offen, r.sichtbar.length);
  assert.equal(r.offen, arbeit.offen);
  assert.deepEqual(r.sichtbar.sort(), arbeit.zeilen.map(a => a.zeile.orderId).sort());
  assert.ok(r.sichtbar.includes('LEGACY-OHNE-VERSAND'), 'lokaler Abschluss ohne Versandbeleg bleibt in allen drei Warenwegen sichtbar');
  assert.match(r.html, /5 Bestellungen ·/);
});

test('Offenes Storno vom Lieferanten: Navigationszahl und Warenliste zaehlen dieselben Auftraege', () => {
  const fertig = { fulfillmentstatus: 'FULFILLED' };
  const z = [zeile('W'), zeile('VERSENDET', [false], [], fertig), zeile('RUHIG', [false], [], fertig), zeile('M-VERSENDET', [true], [], fertig),
    zeile('KUNDE-STORNIERT', [false], [], { ...fertig, storniert: true })];
  const storno = orderId => ({ art: 'storno', orderId, orderName: orderId, belegId: `m-${orderId}`, datum: '2026-10-21' });
  const belege = { daten: { verfuegbar: true, belege: [], abweichungen: [...['VERSENDET', 'M-VERSENDET', 'KUNDE-STORNIERT'].map(storno), { ...storno('RUHIG'), art: 'ab_pruefen' }] } };
  const r = ansicht('tab=bestellungen&bart=ware', z, {}, { belege });
  assert.deepEqual(r.sichtbar.sort(), ['VERSENDET', 'W']);
  assert.equal(r.offen, 2);
  assert.equal(ansicht('tab=bestellungen&bart=ware', z).offen, 1, 'ohne Belege wie bisher');
});

test('Kontroll- und Abschlussfilter beziehen sich bewusst auf den gewaehlten Warenanteil', () => {
  const z = [zeile('WARE-FERTIG', [false, true], [{ status: 'erledigt', shopifyVersand: { status: 'gebucht' } }]), zeile('MUSTER-FERTIG', [false, true], [null, 'erledigt']),
    zeile('LEGACY-OHNE-VERSAND', [false], ['erledigt']),
    zeile('HAKEN', [false, true], [], { abgehakt: {} }), zeile('MUSTER', [true], [], { abgehakt: {} })];
  assert.deepEqual(ansicht('tab=bestellungen&bart=ware&bfilter=fertig', z).ids, ['WARE-FERTIG']);
  assert.deepEqual(ansicht('tab=bestellungen&bart=ware&bfilter=pruefen', z).ids.sort(), ['HAKEN', 'LEGACY-OHNE-VERSAND']);
  const r = ansicht('tab=bestellungen&bart=ware', z);
  // Kontrolle steht nur noch einmal: als Zahl am Filter (kein gelber Kasten mehr), und der Filter erhaelt die Art.
  assert.match(r.html, /data-param="bfilter" data-value="pruefen" aria-pressed="false">Kontrolle nötig<span class="chip-zahl bq-pruef-zahl">2<\/span>/);
  assert.doesNotMatch(r.html, /brauchen Kontrolle/);
});

test('Artwahl bewahrt Suche, Sortierung und weitere Filter im Weg zu allen Treffern', () => {
  const q = 'tab=bestellungen&bart=ware&bfilter=offen&bq=TEST&bsort=orderName&bdir=asc&bseite=4';
  const r = ansicht(q, []);
  assert.match(r.html, /data-param="bart" data-value="ware" aria-pressed="true">Waren/);
  const href = r.html.match(/href="([^"]*)">In allen Bestellungen suchen/)[1].replaceAll('&amp;', '&');
  const p = new URLSearchParams(href.split('?')[1]);
  assert.equal(p.get('bart'), 'ware');
  assert.equal(p.get('bfilter'), 'alle');
  assert.equal(p.get('bq'), 'TEST');
  assert.equal(p.get('bsort'), 'orderName');
  assert.equal(p.get('bdir'), 'asc');
  assert.equal(p.has('bseite'), false);
});

test('Navigation gibt bei Fehler keine scheinbar fertige Null zurueck', () => {
  assert.equal(ansicht('tab=bestellungen&bart=ware', [], { verfuegbar: false }).offen, null);
  assert.equal(ansicht('tab=bestellungen&bart=ware', [], { fehler: ['Fehler'] }).offen, null);
});

test('Shopify-Archivierung bleibt bewusst fertig; offene Zahlung und fehlender Versand bleiben sichtbar', () => {
  const zeilen = [
    zeile('ARCHIV-BEZAHLT', [false], [], { archiviert: true, offen: false }),
    zeile('ARCHIV-ZAHLUNG', [false], [], { archiviert: true, offen: false, zahlungsstatus: 'PENDING' }),
    zeile('AKTIV-OHNE-VERSAND', [false], ['erledigt']),
  ];
  const r = ansicht('tab=bestellungen&bart=ware', zeilen);
  assert.deepEqual(r.sichtbar.sort(), ['AKTIV-OHNE-VERSAND', 'ARCHIV-ZAHLUNG']);
  assert.equal(r.offen, 2);
  assert.equal(shopBestellarbeit({ verfuegbar: true, zeilen }).offen, 2);
  assert.deepEqual(ansicht('tab=bestellungen&bart=ware&bfilter=fertig', zeilen).ids, ['ARCHIV-BEZAHLT']);
  assert.equal(ansicht('tab=bestellungen&bart=ware&bfilter=alle', zeilen).ids.length, 3);
});

test('Warteliste zeigt höchstens 8 Einzeiler, der Rest liegt unter "Weitere n wartende Bestellungen"', () => {
  const z = Array.from({ length: 11 }, (_, i) => zeile(`R${i}`, [false], ['bestellt']));
  const r = ansicht('tab=bestellungen&bart=ware&bsort=wichtigkeit', z);
  const wartet = r.html.match(/<section class="bq-wartet">[\s\S]*<\/section>/)?.[0] || '';
  assert.ok(wartet, 'Warteliste vorhanden');
  const gesamt = (wartet.match(/class="row bq-karte bq-kompakt"/g) || []).length;
  const rest = wartet.match(/<details class="bq-wartet-rest"><summary>Weitere (\d+) wartende Bestellungen<\/summary>([\s\S]*?)<\/details>/);
  assert.equal(gesamt, 11);
  assert.ok(rest, 'Rest eingeklappt');
  assert.equal(rest[1], '3');
  assert.doesNotMatch(r.html, /Stand und nächster Schritt beziehen sich auf die Ware[^"]*<\/p>/, 'kein Dauersatz unter der Liste');
});
