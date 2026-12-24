// Bildschirm-Rundgang 24.12.2026: der AB-Dialog aus der Bestellliste, gleiche Aussage auf "Heute" wie in der Bestellliste,
// Angebote nachfassen auch fuer Mitarbeiter und kleine Anzeigefehler. Nur erfundene Daten.
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { esc, fmtDate } from '../kern/helfer.mjs';
import { AB_PRUEFPUNKTE, lieferantenStand } from '../lib/beschaffung.mjs';
import { lieferantName } from '../lib/einkauf-lieferanten.mjs';
import { lieferwegVon, istLagerware } from '../lib/lieferweg.mjs';
import { abTerminVorschlag } from '../lib/belegvermerke.mjs';
import { shopBestellarbeit } from '../lib/shop-bestellarbeit.mjs';
import { bestellAmpelKontext } from './_bestellansicht-kontext.mjs';
import { warenbestellungenBlock } from '../ansichten/heute/warenbestellungen.mjs';
import { angeboteZeile, inhaberZeile } from '../ansichten/heute/inhaber-zeile.mjs';
import { darfLexware } from '../ansichten/kunden/angebote.mjs';
import { angebotKarte } from '../ansichten/einkauf/angebot-bestelltext.mjs';
import { bestellzeile } from '../../../operations/lib/bestellliste.mjs';
import { state } from '../kern/zustand.mjs';

const quelle = datei => fs.readFileSync(new URL(`../${datei}`, import.meta.url), 'utf8');
const ohneImporte = datei => quelle(datei).replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];\s*/gm, '').replace(/^export\s/gm, '');

const BEFUND = { stand: 'abweichung', zeilen: [{ art: 'abweichung', text: 'Testteppich: Menge weicht ab <1>' }, { art: 'offen', text: 'Farbe nicht prüfbar' }] };
const beleg = teil => ({ daten: { verfuegbar: true, belege: [{ id: 'b1', betreff: 'AB Test' }], abweichungen: [{ art: 'ab_pruefen', orderId: 'O1', belegId: 'b1', datum: '2026-10-21', positionen: [{ lineItemId: 'L1' }], ...teil }] } });
const POS = { orderId: 'O1', lineItemId: 'L1', orderName: '#TEST-1', titel: 'Testteppich', kundenmenge: '2 m', ausfuehrung: [], lieferant: 'lieferant-a', route: 'SUPPLIER_DIRECT' };
const STAND = { verfuegbar: true, positionen: { L1: { status: 'bestellt', bestelltAm: '2026-10-20T08:00:00Z', ueber: 'laden' } } };

/** Klick auf "AB prüfen…" im echten Modul; `nachladen` ist der Stand, den der Server beim Nachladen liefert (null = Abruf scheitert). */
async function klick({ stand = null, nachladen = STAND, belege = beleg({ befund: BEFUND }), positionen = [POS] } = {}) {
  const root = { innerHTML: '' }, meldungen = [], geladen = [];
  const form = { querySelector: () => null, addEventListener: () => {} };
  const einkauf = { auftragsstatus: stand };
  const ctx = { $: s => (s === '#dialogRoot' ? root : form), esc, fmtDate, toast: t => meldungen.push(t), istNurLesend: () => false, AB_PRUEFPUNKTE, lieferantenStand, lieferantName, lieferwegVon, istLagerware,
    abTerminVorschlag, belege, einkauf, alleAuftraege: () => [{ positionen }], afEintragFuer: p => einkauf.auftragsstatus?.positionen[p.lineItemId] || null,
    ladeStandNeu: async () => { geladen.push(1); if (nachladen) einkauf.auftragsstatus = nachladen; } };
  const api = vm.runInNewContext(`${ohneImporte('ansichten/einkauf/lieferantenstand.mjs')}\n({lieferantenstandKlick})`, ctx);
  const knopf = { dataset: { afOrder: 'O1', afItem: 'L1', lsAbBeleg: 'b1' } };
  api.lieferantenstandKlick({ target: { closest: () => knopf }, preventDefault: () => {} });
  await new Promise(r => setImmediate(r));
  return { html: root.innerHTML, meldungen, geladen: geladen.length };
}

test('AB prüfen aus der Bestellliste: ohne Einkaufsstand erst nachladen - derselbe Lieferweg wie mit geladenem Stand, nie geraten', async () => {
  const weg = html => html.match(/Lieferweg: ([^<]+)</)?.[1];
  const geladen = await klick({ stand: STAND });
  assert.equal(geladen.geladen, 0, 'Stand da: sofort offen');
  assert.match(weg(geladen.html), /über uns/, 'vermerkt, nicht der Standardweg');
  const spaeter = await klick();
  assert.equal(spaeter.geladen, 1);
  assert.equal(weg(spaeter.html), weg(geladen.html));
  const gescheitert = await klick({ nachladen: null });
  assert.equal(gescheitert.html, '', 'kein Dialog mit geratenen Angaben');
  assert.match(gescheitert.meldungen.join(), /Einkaufsstand ist gerade nicht lesbar/);
  // Nach einem Abruffehler liegt die Fehlerantwort im Speicher (ensureEinkaufAuftragsstatus) - das ist kein Stand.
  const fehler = { verfuegbar: false, fehler: true, hinweis: 'HTTP 500' };
  const erholt = await klick({ stand: fehler });
  assert.equal(erholt.geladen, 1, 'Fehlerantwort: neu laden');
  assert.equal(weg(erholt.html), weg(geladen.html));
  const kaputt = await klick({ stand: fehler, nachladen: null });
  assert.equal(kaputt.html, '');
  assert.match(kaputt.meldungen.join(), /Einkaufsstand ist gerade nicht lesbar/);
});

test('AB prüfen nennt die gefundene Abweichung in Warnfarbe und beantwortet nichts vor; ohne Abgleich bleibt der Dialog gleich', async () => {
  const { html } = await klick({ stand: STAND });
  assert.match(html, /Beim automatischen Vergleich gefunden/);
  assert.match(html, /class="small wait-warn">Testteppich: Menge weicht ab &lt;1&gt;</);
  assert.match(html, /class="small muted">Farbe nicht prüfbar</);
  assert.doesNotMatch(html, /\schecked/, 'verglichen wird weiter von Hand');
  const aelter = await klick({ stand: STAND, belege: beleg({ aeltere: [{ belegId: 'b0', datum: '2026-10-19', zeilen: [{ art: 'abweichung', text: 'Alte Menge weicht ab' }] }] }) });
  assert.match(aelter.html, /Ältere AB vom 19\.10\.2026:[\s\S]*wait-warn">Alte Menge weicht ab</);
  const ohne = (await klick({ stand: STAND, belege: beleg({}) })).html;
  assert.doesNotMatch(ohne, /automatischen Vergleich/);
  assert.equal((await klick({ stand: STAND, belege: beleg({ befund: { stand: 'passt', zeilen: [] } }) })).html, ohne);
  const fremd = beleg({ befund: BEFUND }); fremd.daten.abweichungen[0].orderId = 'O2';
  assert.equal((await klick({ stand: STAND, belege: fremd })).html, ohne, 'Befund einer anderen Bestellung');
});

const gestern = new Date(Date.now() - 864e5).toISOString();
const WARE = { lineItemId: 'L1', titel: 'Testteppich', istMuster: false, menge: 1, lieferant: 'A', route: 'SUPPLIER_TO_TP', grosshaendlerId: 'TEST-ARTIKEL', bestellmenge: { menge: 1, einheit: 'stk' } };
const bestellung = (id, extra = {}) => ({ ...bestellzeile({ id, name: `#${id}`, datum: gestern, offen: true, bezahlt: 'PAID', erfuellt: 'UNFULFILLED', ampel: 'gruen', checks: {}, positionen: [WARE],
  details: { kunde: { name: 'Testkunde' }, tags: [] } }, { statusAlle: { [`${id}::L1`]: { status: 'bestellt', bestelltAm: gestern } } }), ...extra });
/** Die echte Ableitung der Bestellliste (belegWarnung) mit den gegebenen Belegen. */
function warnungMit(abweichungen) {
  const belege = { daten: abweichungen ? { verfuegbar: true, belege: [], abweichungen } : null };
  const ctx = { ...bestellAmpelKontext, belege, einkauf: {}, kunden: { erweitert: new Set() }, state, lieferantAnzeige: lieferantName, esc };
  return vm.runInNewContext(`${ohneImporte('ansichten/kunden/bestellungen.mjs')}\n({belegWarnung, stornoIds})`, ctx);
}
const abweichung = orderId => ({ art: 'ab_pruefen', orderId, belegId: 'b1', positionen: [{ lineItemId: 'L1' }], befund: BEFUND });
const storno = orderId => ({ art: 'storno', orderId, belegId: 'b2', datum: '2026-10-22' });

test('Heute › Warenbestellungen sagt bei Storno und AB-Abweichung dasselbe wie die Bestellliste - und die Zeile gilt nicht als "wartet"', () => {
  const zeilen = [bestellung('RUHIG'), bestellung('ABW'), bestellung('STORNO')];
  const daten = { verfuegbar: true, zeilen };
  const v = warnungMit([abweichung('ABW'), storno('STORNO')]);
  assert.equal(v.belegWarnung(zeilen[0]), null);
  const html = warenbestellungenBlock({ daten, stornos: v.stornoIds(), warnungFuer: v.belegWarnung });
  const teil = id => html.split('<div class="heute-bestellzeile">').find(x => x.includes(`#${id}<`));
  for (const id of ['ABW', 'STORNO']) {
    const w = v.belegWarnung(zeilen.find(z => z.orderId === id));
    assert.ok(w.stufe, id);
    assert.ok(teil(id).includes(`${esc(w.wort)}</span>`), `${id}: Plakette der Liste`);
    assert.ok(teil(id).includes(esc(w.handgriff)), `${id}: Handgriff der Liste`);
    assert.doesNotMatch(teil(id), /Beim Lieferanten bestellt/);
    assert.match(teil(id), /Bestellung bearbeiten/);
  }
  assert.match(teil('ABW'), /AB weicht ab/);
  assert.match(teil('STORNO'), /Storno-Mail lesen, Kunde informieren/);
  assert.match(teil('RUHIG'), /Beim Lieferanten bestellt/);
  assert.ok(html.indexOf('#RUHIG<') > html.indexOf('#ABW<') && html.indexOf('#RUHIG<') > html.indexOf('#STORNO<'));
});

test('Heute: gewinnt ein anderer Grund, steht "AB weicht ab" daneben; ohne Storno und Abweichung bleibt alles gleich', () => {
  const z = bestellung('BEIDES');
  const v = warnungMit([abweichung('BEIDES'), storno('BEIDES')]);
  const daten = { verfuegbar: true, zeilen: [z] };
  const html = warenbestellungenBlock({ daten, stornos: v.stornoIds(), warnungFuer: v.belegWarnung });
  assert.match(html, /Storno vom Lieferanten<\/span>[\s\S]*AB weicht ab<\/span>/);
  assert.equal(html.split('AB weicht ab').length, 2, 'genau einmal');
  for (const a of [null, [], [{ ...abweichung('BEIDES'), befund: undefined }]]) {
    const leer = warnungMit(a);
    assert.equal(warenbestellungenBlock({ daten, stornos: leer.stornoIds(), warnungFuer: leer.belegWarnung }), warenbestellungenBlock({ daten }));
  }
  const fertig = bestellung('BEIDES', { fulfillmentstatus: 'FULFILLED' });
  assert.equal(shopBestellarbeit({ verfuegbar: true, zeilen: [fertig] }, { warnungFuer: () => assert.fail('Fertiges wird nicht nach Warnungen gefragt') }).offen, 0);
});

test('Heute: eine abweichende AB steht unter den fuenf sichtbaren Zeilen, auch wenn aeltere Bestellungen dran sind; Stornos allein aendern die Reihenfolge nicht', () => {
  const alt = n => new Date(Date.now() - n * 864e5).toISOString();
  const zeilen = [...Array.from({ length: 8 }, (_, i) => bestellung(`ALT${i}`, { datum: alt(30 + i), positionsstatus: {} })), bestellung('ABW')];
  const daten = { verfuegbar: true, zeilen };
  const folge = v => [...warenbestellungenBlock({ daten, stornos: v.stornoIds(), warnungFuer: v.belegWarnung }).matchAll(/ · #(\w+)</g)].map(m => m[1]);
  assert.ok(!folge(warnungMit([])).includes('ABW'), 'ohne Abgleich wie bisher hinten');
  assert.equal(folge(warnungMit([abweichung('ABW')]))[0], 'ABW');
  assert.equal(folge(warnungMit([abweichung('ABW'), storno('ABW')]))[0], 'ABW', 'auch wenn das Storno die Ampel bestimmt');
  const nurStorno = warnungMit([storno('ALT0')]);
  assert.deepEqual(folge(nurStorno), folge(warnungMit([])));
});

test('Menuezahl: wer Bestellungen laedt, laedt die Belege mit - nur mit Recht auf den Einkauf und nur beim ersten Mal', () => {
  const laeufe = (recht, bestellungen = null) => {
    const geladen = [];
    const ctx = { ...bestellAmpelKontext, belege: { daten: null }, einkauf: {}, kunden: { bestellungen, erweitert: new Set() }, state, lieferantAnzeige: lieferantName, esc,
      darfAnsicht: () => recht, ensureBelege: () => geladen.push('belege'), fetchEinkauf: p => { geladen.push(p); return new Promise(() => {}); } };
    vm.runInNewContext(`${ohneImporte('ansichten/kunden/bestellungen.mjs')}\nensureKundenBestellungen(); ensureKundenBestellungen();`, ctx);
    return geladen.join();
  };
  assert.equal(laeufe(true), 'belege,/api/kunden/bestellungen');
  assert.equal(laeufe(false), '/api/kunden/bestellungen');
  assert.equal(laeufe(true, { verfuegbar: true, zeilen: [] }), '');
  assert.match(quelle('ansichten/einkauf/belege.mjs'), /\['einkauf', 'heute', 'kunden', 'zuschnitt'\]\.includes\(state\.route\.view\)\) render/);
});

test('Angebote auf Heute: wer auf uns wartet, steht rot davor; zusammen die Zahl am Reiter', () => {
  const html = inhaberZeile({ lexwareFaellig: 5, lexwareWarten: 2 });
  assert.match(html, /class="inhaber-teil crit" href="#\/kunden\?tab=angebote">2 Kunden warten auf Antwort zum Angebot</);
  assert.match(html, /class="inhaber-teil warn" href="#\/kunden\?tab=angebote">3 Angebote nachfassen</);
  assert.match(html, /aria-label="Überblick für den Inhaber"/);
  assert.doesNotMatch(inhaberZeile({ lexwareFaellig: 1, lexwareWarten: 1 }), /nachfassen/);
  const nur = angeboteZeile({ lexwareFaellig: 5, lexwareWarten: 2 });
  assert.match(nur, /2 Kunden warten[\s\S]*3 Angebote nachfassen/);
  assert.doesNotMatch(nur, /Inhaber"|Kennzahlen|Shop-Kontrolle|Entscheidung/, 'sonst keine Inhaberteile');
  assert.equal(angeboteZeile({ lexwareFaellig: 0 }), '');
  assert.equal(angeboteZeile({}), '');
});

test('Angebote sehen Inhaber und Mitarbeiter, die Rolle "lesen" nicht', () => {
  const vorher = state.session;
  try {
    for (const [rolle, darf] of [['inhaber', true], ['mitarbeiter', true], ['lesen', false]]) { state.session = { benutzer: { rolle } }; assert.equal(darfLexware(), darf, rolle); }
  } finally { state.session = vorher; }
});

test('Bestelltext aus dem Angebot: das Textfeld ist hoch genug fuer den ganzen Text', () => {
  const text = [...Array.from({ length: 30 }, (_, i) => `Position ${i}`), 'x'.repeat(200), 'Mit freundlichen Grüßen'].join('\n');
  const html = angebotKarte({ nummer: 'AN-TEST', kunde: 'Testkunde', datum: '2026-10-20', ergebnis: 'vollstaendig', hinweise: [], unklar: [], bestand: [], leistungMitMaterial: [], arbeit: [],
    bestellungen: [{ name: 'Lieferant A', kontakt: '', hinweise: [], betreff: 'Bestellung', text }] });
  assert.ok(Number(html.match(/class="kopier-text" readonly rows="(\d+)"/)[1]) >= 38);
  assert.match(quelle('app.css'), /\.kopier-text \{[^}]*field-sizing: content/);
});

test('Aufklappbares zeigt ein Zeichen, auch auf dem iPhone (display:flex nimmt den Pfeil des Browsers weg)', () => {
  for (const [datei, klasse] of [['stile/heute.css', '.sg-stand-auf'], ['stile/onlineshop.css', '.os-rechnung'], ['stile/laden.css', '.laden-kuemmert'], ['app.css', 'details.card']]) {
    const regeln = quelle(datei).split('\n').filter(z => z.startsWith(klasse) && z.includes('summary::before'));
    assert.ok(regeln.some(z => z.includes("'▸'")) && regeln.some(z => z.includes('[open]') && z.includes("'▾'")), `${datei}: ${klasse}`);
  }
  assert.match(quelle('stile/angebote-nachfassen.css'), /\.nachfass-felder input \{ min-height: 42px;/);
});
