import test from 'node:test';
import assert from 'node:assert/strict';
import { viewKundenMusterPacken, musterPackenOffen, erledigteBestellungen, ERLEDIGT_TAGE, versandFrageHtml, markeText } from '../ansichten/kunden/muster-packen.mjs';
import { state } from '../kern/zustand.mjs';
import { kunden } from '../ansichten/kunden/gemeinsam.mjs';
import { oeffneKundeInformieren } from '../ansichten/kunden/muster-gesperrt.mjs';
import { verbergeSuchbegriffe } from '../lib/suchverweis.mjs';
import { packMusterAmpel, packUmschlagAmpel } from '../lib/ampel.mjs';

const kunde = (nr, bereich) => ({ name: `Testkunde ${nr}`, schluessel: `kunde${nr}`, packSchluessel: `order${nr}`, bereich,
  adresse: {}, bestellungen: [{ orderId: `order${nr}`, orderName: `#TEST${nr}` }], wartetTage: 1,
  muster: [{ lineItemId: `line${nr}`, bestellt: { titel: 'Testmuster', farbe: 'Sand' }, etikett: { serie: 'Test', farbe: 'Sand' }, fehlt: [], stand: 'bestellt', anzahl: 1 }],
  fehlt: [], aufkleber: 2, gepackt: bereich === 'gepackt' ? { zeit: '2026-10-22T08:00:00Z' } : null });

/** Ampel setzen wie der Server (lib/muster-packen.mjs), mit festem Stichtag. */
const STICHTAG = new Date('2026-11-06T10:00:00Z');
const mitAmpel = (k, { versandProblem = null } = {}) => {
  const muster = k.muster.map(m => ({ ...m, ampel: packMusterAmpel(m, { jetzt: STICHTAG }) }));
  const u = { ...k, muster };
  return { ...u, ampel: packUmschlagAmpel(u, { versandProblem }) };
};

function ansicht(query, liste, ausserhalb = []) {
  globalThis.document ||= { addEventListener() {}, querySelector() {} };
  state.route.params = new URLSearchParams(query);
  verbergeSuchbegriffe(state.route.params);   // wie parseRoute: Suchbegriffe stehen nur als Verweis in den Parametern
  kunden.musterPacken = { verfuegbar: true, kunden: liste, ausserhalb };
  return viewKundenMusterPacken();
}

test('Standard zeigt alle offenen Umschlaege sofort, Packbereit zuerst, Gepacktes nicht (Inhaber 26.10.)', () => {
  const html = ansicht('tab=muster', [kunde(1, 'warten'), kunde(2, 'klaeren'), kunde(3, 'packen'), kunde(4, 'gepackt')]);
  const reihe = [...html.matchAll(/data-mp-kunde="(order\d)"/g)].map(m => m[1]);
  assert.deepEqual(reihe, ['order3', 'order2', 'order1']);
  assert.match(html, /aria-current="page">Alle offenen <span class="mp-filterzahl">3</);
  assert.match(html, /aria-current="page">Bestellung packen<[\s\S]*>Muster kommt an</);
  assert.equal((html.match(/mp-filterzahl/g) || []).length, 6);
  assert.doesNotMatch(html, /data-mp-kunde="[^"]*"[^>]* open/, 'ohne Suche oder Direktlink bleibt alles zu');
  const leer = ansicht('tab=muster', [kunde(5, 'gepackt')]);
  assert.match(leer, /Gerade keine offene Musterbestellung/);
});

test('Kopf am Handy verdichtet (w-234): Kurzanleitung einklappbar, Eigene Aufkleber neben der Suche, Filter als Wischzeile', () => {
  const h = ansicht('tab=muster', [kunde(1, 'packen')]);
  // Seit 13.11.2026 ueberall zugeklappt, bis jemand sie oeffnet - auch am Rechner steht der erste Umschlag weiter oben.
  assert.match(h, /<details class="mp-hier"><summary>So packst du – kurz erklärt<\/summary><p class="sub">Hier packst du je Bestellung/);
  assert.match(h, /<div class="toolbar mp-suche"><input type="search" data-param="mpq"[^>]*><button[^>]*data-mp-eigene>/);
  assert.doesNotMatch(ansicht('tab=muster&mpbereich=erledigt', [kunde(1, 'packen')]), /data-mp-eigene/, 'Erledigt bleibt ohne Aufkleberknopf');
});

test('Wartender Umschlag traegt die Anmerkung mit Bestelldatum und Automatik, das Muster seinen Stand', () => {
  const k = kunde(7, 'warten');
  k.muster = [{ ...k.muster[0], bestelltAm: '2026-10-24T07:00:00.000Z', automatisch: true },
    { ...k.muster[0], lineItemId: 'line7b', stand: 'da' }];
  const html = ansicht('tab=muster', [k]);
  assert.match(html, /Noch nicht da:<\/strong> 1 von 2 Mustern\. Beim Lieferanten bestellt am 24\.10\., automatisch per Mail\./);
  assert.match(html, /beim Lieferanten bestellt am 24\.10\. \(automatisch\)/);
  assert.match(html, /Sind alle abgehakt, ist der Umschlag packbereit/);
  const ohneBestellung = kunde(8, 'warten');
  ohneBestellung.muster = [{ ...ohneBestellung.muster[0], stand: 'offen' }];
  assert.match(ansicht('tab=muster', [ohneBestellung]), /1 Muster ist noch nicht bestellt/);
});

test('Karte zeigt ohne Aufklappen das Bestelldatum und bei fehlenden Mustern die Lieferantenbestellung (Inhaber 28.10.)', () => {
  const kopf = html => html.match(/<summary class="mp-kopf">([\s\S]*?)<\/summary>/)[1];
  const k = kunde(1, 'warten');
  Object.assign(k, { seit: '2026-10-20T08:00:00Z', wartetTage: 8 });
  k.bestellungen[0].datum = k.seit;
  k.muster = [{ ...k.muster[0], bestelltAm: '2026-10-24T07:00:00.000Z' }, { ...k.muster[0], lineItemId: 'line1b', stand: 'da' }];
  const html = ansicht('tab=muster', [k]);
  // Neutral: ob das Warten ein Problem ist, sagt die Ampel (7/14 Tage beim Lieferanten), nicht mehr "ab 2 Tagen".
  assert.match(kopf(html), /<span class="small muted">bestellt am Di\., 20\.10\. · wartet seit 8 Tagen<\/span>/);
  assert.doesNotMatch(kopf(html), /wait-warn/);
  assert.match(kopf(html), /beim Lieferanten bestellt am Sa\., 24\.10\./);
  assert.doesNotMatch(html, /mp-bestelldaten/, 'eine Bestellung braucht keine Einzelaufstellung');

  // Packbereit (alles da) und gepackt: das Lieferanten-Bestelldatum steht trotzdem in der Kopfzeile (29.10.).
  for (const bereich of ['packen', 'gepackt']) {
    const da = kunde(9, bereich);
    da.muster = [{ ...da.muster[0], stand: 'da', abgehakt: true, bestelltAm: '2026-10-24T07:00:00.000Z' }];
    assert.match(kopf(ansicht('tab=muster&umschlag=order9', [da])), /beim Lieferanten bestellt am Sa\., 24\.10\./, bereich);
  }

  // Zwei Bestellungen in einem Umschlag: oben die erste, aufgeklappt jede mit Datum.
  const zwei = kunde(2, 'packen');
  Object.assign(zwei, { seit: '2026-10-20T08:00:00Z', wartetTage: 1 });
  zwei.bestellungen = [{ orderId: 'order2', orderName: '#TEST2', datum: '2026-10-20T08:00:00Z' }, { orderId: 'order3', orderName: '#TEST3', datum: '2026-10-22T21:30:00Z' }];
  zwei.muster = [{ ...zwei.muster[0], stand: 'da', abgehakt: true }];
  const beide = ansicht('tab=muster', [zwei]);
  assert.match(kopf(beide), /<span class="small muted">erste Bestellung am Di\., 20\.10\. · wartet seit 1 Tag<\/span>/);
  assert.doesNotMatch(kopf(beide), /beim Lieferanten/, 'ohne belegtes Lieferantendatum keine Lieferantenzeile');
  assert.match(beide, /<p class="small muted mp-bestelldaten">#TEST2 bestellt am Di\., 20\.10\. · #TEST3 bestellt am Do\., 22\.10\.<\/p>/);

  // Gepackt behaelt das Lieferantendatum (29.10.); ohne Bestelldatum bleibt es bei der Wartezeit.
  const gepackt = { ...k, bereich: 'gepackt', gepackt: { zeit: '2026-10-28T08:00:00Z' } };
  assert.match(kopf(ansicht('tab=muster&umschlag=order1', [gepackt])), /beim Lieferanten bestellt am Sa\., 24\.10\./);
  assert.match(kopf(ansicht('tab=muster', [kunde(4, 'warten')])), /<span class="small muted">wartet seit 1 Tag<\/span>/);
});

test('Eine Tageszahl je Karte (#1996): zaehlt die Plakette schon Tage, steht nur "Kunde bestellt TT.MM."', () => {
  const kopf = html => html.match(/<summary class="mp-kopf">([\s\S]*?)<\/summary>/)[1];
  // Wie #1049 in der Datenkopie: Kunde bestellt 19.10., beim Lieferanten seit 20.10. - am 06.11. 17 Tage.
  const k = kunde(1, 'warten');
  Object.assign(k, { seit: '2026-10-19T08:00:00Z', wartetTage: 18 });
  k.bestellungen[0].datum = k.seit;
  k.muster = [{ ...k.muster[0], bestelltAm: '2026-10-20T07:00:00.000Z' }];
  const html = kopf(ansicht('tab=muster', [mitAmpel(k)]));
  assert.match(html, /×<\/span>Überfällig · 17 Tage beim Lieferanten</);
  assert.match(html, /<span class="small muted">Kunde bestellt 19\.10\.<\/span>/);
  assert.doesNotMatch(html, /wartet seit/, 'keine zweite Tageszahl auf der Karte');
  const sichtbar = html.replace(/<[^>]*>/g, ' ');   // ohne Tooltips (title) - die liest am Handy niemand
  assert.equal((sichtbar.match(/\d+ (Tag|Werktag)/g) || []).length, 1, sichtbar);
  // Gelb (Nachhaken) ebenso; mehrere Bestellungen sagen, dass es die erste ist.
  const zwei = { ...k, muster: [{ ...k.muster[0], bestelltAm: '2026-10-28T07:00:00.000Z' }],
    bestellungen: [k.bestellungen[0], { orderId: 'order1b', orderName: '#TEST1b', datum: '2026-10-25T08:00:00Z' }] };
  assert.match(kopf(ansicht('tab=muster', [mitAmpel(zwei)])), /!<\/span>Nachhaken · 9 Tage beim Lieferanten<[\s\S]*Kunde bestellt 19\.10\. \(erste von 2\)/);
  // Plakette ohne Tage ("Termin … vorbei", "Kommt nicht") oder ruhig: die Wartezeit des Kunden bleibt die eine Zahl.
  const termin = { ...k, muster: [{ ...k.muster[0], liefertermin: '2026-11-04' }] };
  assert.match(kopf(ansicht('tab=muster', [mitAmpel(termin)])), /bestellt am Mo\., 19\.10\. · wartet seit 18 Tagen/);
  const ruhig = { ...k, muster: [{ ...k.muster[0], bestelltAm: '2026-11-04T07:00:00.000Z' }] };
  assert.match(kopf(ansicht('tab=muster', [mitAmpel(ruhig)])), /bestellt am Mo\., 19\.10\. · wartet seit 18 Tagen/);
});

test('Filter "Umschlag" zaehlt und zeigt noch vorzubereitende, vorbereitete und angefangene Umschlaege (Inhaber 28.10.)', () => {
  const reihe = html => [...html.matchAll(/data-mp-kunde="(order\d)"/g)].map(m => m[1]);
  const chip = (html, label) => html.match(new RegExp(`<a class="chip" href="([^"]*)"( aria-current="page")?>${label}<span class="c">(\\d+)</span>`));
  const vorbereitet = { ...kunde(2, 'warten'), gedruckt: { zeit: '2026-10-26T09:00:00Z' } };
  const drin = kunde(3, 'warten');
  drin.muster = [{ ...drin.muster[0], abgehakt: true }, { ...drin.muster[0], lineItemId: 'line3b' }];
  const liste = [kunde(1, 'packen'), vorbereitet, drin, kunde(4, 'klaeren'), kunde(5, 'gepackt')];

  const alle = ansicht('tab=muster', liste);
  assert.deepEqual(['alle', 'noch vorbereiten', 'vorbereitet', 'Muster schon drin'].map(l => Number(chip(alle, l)[3])), [4, 2, 1, 1]);
  assert.ok(chip(alle, 'alle')[2], '"alle" ist ohne Parameter aktiv');
  assert.match(chip(alle, 'noch vorbereiten')[1], /mpumschlag=vorbereiten/);
  assert.match(alle, /data-mp-alle>Alle Packbereiten drucken/);

  const offen = ansicht('tab=muster&mpumschlag=vorbereiten', liste);
  assert.deepEqual(reihe(offen), ['order1', 'order4'], 'packbereit vor zu klären, wie in der Liste');
  assert.ok(chip(offen, 'noch vorbereiten')[2]);
  assert.match(offen, /<button type="button" class="btn btn-sm" data-mp-vorbereiten="order1 order4">Diese 2 Umschläge vorbereiten \(4 Aufkleber\)<\/button>/);
  assert.doesNotMatch(offen, /data-mp-alle>/, 'nur ein Druckknopf');
  assert.match(offen, /<h2 class="mp-titel">Alle offenen · Umschlag noch vorbereiten/);

  // Mit dem Reiter kombiniert; die Chipzahlen zaehlen nur den gewaehlten Reiter.
  const wartend = ansicht('tab=muster&mpbereich=warten&mpumschlag=vorbereitet', liste);
  assert.deepEqual(reihe(wartend), ['order2']);
  assert.equal(Number(chip(wartend, 'alle')[3]), 2);
  assert.match(chip(wartend, 'Muster schon drin')[1], /mpbereich=warten/);
  assert.deepEqual(reihe(ansicht('tab=muster&mpumschlag=drin', liste)), ['order3']);

  // Ohne vollstaendige Zuordnung kein Aufkleber, aber ein Hinweis; leere Auswahl sagt, was los ist.
  const ohne = { ...kunde(6, 'packen'), fehlt: ['Farbe'] };
  const teils = ansicht('tab=muster&mpumschlag=vorbereiten', [kunde(1, 'packen'), ohne]);
  assert.match(teils, /data-mp-vorbereiten="order1">Diesen Umschlag vorbereiten \(2 Aufkleber\)/);
  assert.match(teils, /1 Umschlag ohne vollständige Musterzuordnung – erst im Lexikon klären/);
  const leer = ansicht('tab=muster&mpbereich=warten&mpumschlag=vorbereiten', liste);
  assert.match(leer, /Alle Umschläge in dieser Liste sind vorbereitet\.[\s\S]*Alle 2 Umschläge dieser Liste zeigen/);

  // Suche, Direktlink und Gepacktes verstecken nichts.
  assert.doesNotMatch(ansicht('tab=muster&mpbereich=gepackt&mpumschlag=vorbereiten', liste), /mp-umschlagfilter/);
  assert.match(ansicht('tab=muster&mpumschlag=drin&mpq=TEST1', liste), /data-mp-kunde="order1"/);
  assert.match(ansicht('tab=muster&mpumschlag=vorbereitet&umschlag=order1', liste), /data-mp-kunde="order1"[^>]* open/);
});

test('Arbeitsfilter zeigt nur gewaehlten Bereich; Umschlagdirektlink oeffnet auch andere Bereiche', () => {
  const liste = [kunde(1, 'packen'), kunde(2, 'klaeren'), kunde(3, 'gepackt')];
  const html = ansicht('tab=muster&mpbereich=klaeren', liste);
  assert.match(html, /data-mp-kunde="order2"/);
  assert.doesNotMatch(html, /data-mp-kunde="order1"|data-mp-kunde="order3"/);
  const direkt = ansicht('tab=muster&umschlag=order3', liste);
  assert.match(direkt, /data-mp-kunde="order3"[^>]* open/);
  assert.doesNotMatch(direkt, /data-mp-kunde="order1"/);
  assert.match(direkt, /Wiegen und messen…/);
});

test('Suche findet Umschlaege ueber alle Arbeitslisten und erklaert den Umfang', () => {
  const html = ansicht('tab=muster&mpbereich=packen&mpq=TEST2', [kunde(1, 'packen'), kunde(2, 'warten')]);
  assert.match(html, /data-mp-kunde="order2"/);
  assert.doesNotMatch(html, /data-mp-kunde="order1"/);
  assert.match(html, /Suche berücksichtigt alle offenen Umschläge und auch Musterbestellungen außerhalb der Packliste – auch Hersteller/);
});

test('Suche nach dem Herstelleretikett klappt den Umschlag auf und markiert das Muster', () => {
  const k = kunde(9, 'warten');
  k.muster = [{ ...k.muster[0], lineItemId: 'line9a', vorher: { produktname: 'Herstellerware Modena 3N55 400 cm', farbnummer: '3N55', hersteller: 'Testwerk' } },
    { ...k.muster[0], lineItemId: 'line9b', vorher: { produktname: 'Herstellerware Modena 1B28 400 cm', farbnummer: '1B28', hersteller: 'Testwerk' } }];
  const html = ansicht('tab=muster&mpq=Testwerk%20Modena%20TSU%203N55', [kunde(1, 'packen'), k]);
  assert.match(html, /data-mp-kunde="order9"[^>]* open/);
  assert.doesNotMatch(html, /data-mp-kunde="order1"/);
  assert.equal((html.match(/mp-treffer"/g) || []).length, 1);
  assert.match(html, /Nicht gefunden: „tsu“ – gezeigt ist der Umschlag, der zu den übrigen Wörtern am besten passt/);
});

test('gebuendelter Umschlag verlinkt jede Bestellung und behaelt gewaehlten Partnerladen als Rueckweg', () => {
  const k = kunde(4, 'gepackt');
  k.bestellungen.push({ orderId: 'order5', orderName: '#TEST5' });
  const html = ansicht('tab=muster&umschlag=order4&laden=Partner%20A', [k]);
  assert.match(html, /auftrag=order4/);
  assert.match(html, /auftrag=order5/);
  assert.match(html, /mp=laden&amp;laden=Partner%20A/);
  const waren = ansicht('tab=muster&mp=laden&laden=Partner%20A', [{ ...kunde(6, 'warten'), muster: [{ ...kunde(6, 'warten').muster[0], lieferant: 'Partner A' }] }]);
  assert.match(waren, /umschlag=order6&amp;laden=Partner%20A/);
});

test('Packer-Info: Herstelleretiketten ab, ausser bei Vorwerk und JAB (Inhaber 26.10.)', () => {
  for (const query of ['tab=muster', 'tab=muster&mpbereich=gepackt']) {
    const html = ansicht(query, [kunde(1, 'packen'), kunde(2, 'gepackt')]);
    assert.match(html, /<p class="mp-packer-info small"><strong>Wichtig beim Packen:<\/strong> Herstelleretiketten von den Mustern entfernen – außer bei Vorwerk und JAB\. Dort bleibt das Herstelleretikett dran\.<\/p>/);
    assert.equal((html.match(/mp-packer-info/g) || []).length, 1, 'genau einmal, nicht je Umschlag');
  }
  const k = { ...kunde(6, 'warten'), muster: [{ ...kunde(6, 'warten').muster[0], lieferant: 'Partner A' }] };
  assert.equal((ansicht('tab=muster&mp=laden', [k]).match(/mp-packer-info/g) || []).length, 1, 'auch im Wareneingang wird aufgeklebt');
});

test('Neu etikettieren: einzelnes Muster leise nachdrucken, gepackte Umschlaege alle Aufkleber erneut', () => {
  const k = kunde(1, 'warten');
  k.muster = [{ ...k.muster[0], anzahl: 2 }, { ...k.muster[0], lineItemId: 'line1b', fehlt: ['Serie'] }];
  const html = ansicht('tab=muster&umschlag=order1', [k]);
  assert.match(html, /btn btn-sm btn-ghost mp-druck1" data-mp-drucken-muster="line1">Nur diesen nachdrucken \(2\)</);
  assert.doesNotMatch(html, /data-mp-drucken-muster="line1b"/, 'ohne Zuordnung kein Aufkleber');
  const gepackt = ansicht('tab=muster&umschlag=order2', [kunde(2, 'gepackt')]);
  assert.match(gepackt, /data-mp-drucken-muster="line2">Nur diesen nachdrucken</);
  assert.match(gepackt, /class="mp-mehr"[\s\S]*data-mp-drucken="order2" data-mp-alle-aufkleber="1">Alle Aufkleber erneut drucken \(2\)</);
});

const schritt = html => (html.match(/<li class="mp-jetzt"><span class="mp-schritt-titel">([^<]+)</) || [])[1];
// Nur im Umschlag zaehlen; Ansichtswahl und Arbeitsfilter markieren die Auswahl ebenfalls mit btn-primary.
const hauptknoepfe = html => (html.slice(html.indexOf('<details class="mp-kunde')).match(/class="btn[^"]*btn-primary"[^>]*>[^<]+/g) || []).map(x => x.replace(/^.*>/, ''));

test('Bestellung packen in drei Schritten: drucken, was ist da, zukleben – genau ein Hauptknopf', () => {
  // 1 · Nichts gedruckt, nichts abgehakt: nur "drucken" leuchtet, Packen steht unter "Mehr".
  const neu = kunde(1, 'packen');
  neu.muster = [neu.muster[0], { ...neu.muster[0], lineItemId: 'line1b' }];
  const eins = ansicht('tab=muster&umschlag=order1', [neu]);
  assert.equal(schritt(eins), '1 · Bestellung drucken');
  assert.deepEqual(hauptknoepfe(eins), ['Aufkleber und Adresse drucken (3)']);
  assert.match(eins, /data-mp-gedruckt="order1">Schon gedruckt – weiter</);
  assert.match(eins, /<strong>Da: 0 von 2<\/strong> · Fehlt: Test, Test/);
  assert.doesNotMatch(eins, /data-mp-aktion="gepackt"/);
  assert.match(eins, /class="mp-mehr"[\s\S]*data-mp-alle-eingelegt="order1">Alle 2 da – gepackt, verschicken…</);
  // 2 · Ein Muster abgehakt: was ist da / was fehlt, Antworten ohne Hauptknopf.
  const halb = { ...neu, muster: [{ ...neu.muster[0], abgehakt: { zeit: 'x' } }, { ...neu.muster[1], vorher: { produktname: 'Herstellerware', farbnummer: '30' } }] };
  const zwei = ansicht('tab=muster&umschlag=order1', [halb]);
  assert.equal(schritt(zwei), '2 · Was ist da?');
  assert.deepEqual(hauptknoepfe(zwei), []);
  assert.match(zwei, /<strong>Da: 1 von 2<\/strong> · Fehlt: Herstellerware \(Farbnr\. 30\)</);
  assert.match(zwei, /data-mp-aktion="klaeren"[^>]*>Fehlt noch – zurücklegen \(1\)</);
  assert.match(zwei, /data-mp-alle-eingelegt="order1">Alle 2 da – gepackt, verschicken…</);
  // 3 · Alles abgehakt: nur noch "Umschlag gepackt" - und schon davor steht, dass das verschickt (06.11.).
  const voll = { ...neu, muster: neu.muster.map(m => ({ ...m, abgehakt: { zeit: 'x' } })) };
  const drei = ansicht('tab=muster&umschlag=order1', [voll]);
  assert.equal(schritt(drei), '3 · Zukleben und verschicken');
  assert.deepEqual(hauptknoepfe(drei), ['Umschlag gepackt – verschicken…']);
  assert.match(drei, /„Gepackt“ trägt ihn als verschickt ein, der Kunde bekommt sofort die Versandmail/);
  assert.match(drei, /Gepackt heißt verschickt: „Umschlag gepackt“ trägt ihn als verschickt ein/, 'auch der Kopftext sagt es');
  assert.match(drei, /data-mp-drucken="order1">Adressaufkleber drucken</, 'Muster einzeln eingelegt: Adresse fehlt noch');
  assert.match(drei, /class="mp-mehr"[\s\S]*Alle Aufkleber erneut drucken \(2\)/, 'Zahl aus dem Server (Fixture)');
});

test('Umschlag vorbereitet: gedruckt steht fuer alle Geraete in der Kopfzeile, Schritt 1 mit Zeit und Person (#1718)', () => {
  const vermerk = { zeit: '2026-10-25T13:05:00Z', von: 'Laden' };
  const html = ansicht('tab=muster&umschlag=order1', [{ ...kunde(1, 'warten'), gedruckt: vermerk }]);
  assert.match(html, /class="mp-stempel">Umschlag vorbereitet · 25\.10\.</);
  assert.equal(schritt(html), '2 · Was ist da?', 'gedruckt: weiter bei Schritt 2');
  assert.match(html, /1 · Bestellung drucken<\/span><span class="small muted">gedruckt 25\.10\.[^<]* · Laden</);
  assert.match(html, /class="mp-mehr"[\s\S]*data-mp-gedruckt-weg="order1">Druckvermerk zurücknehmen</);
  assert.doesNotMatch(html, /Schon gedruckt/);
  // Ohne Vermerk: keine Marke, Schritt 1 leuchtet.
  const ohne = ansicht('tab=muster&umschlag=order2', [kunde(2, 'warten')]);
  assert.doesNotMatch(ohne, /Umschlag vorbereitet|data-mp-gedruckt-weg/);
  assert.equal(schritt(ohne), '1 · Bestellung drucken');
  // Zu klaeren (Muster fehlen seit Tagen): nachtragen unter "Mehr", der Hauptknopf bleibt.
  const kl = { ...kunde(3, 'klaeren'), klaeren: { fehlt: ['line3'], zeit: '2026-10-22T08:00:00Z' } };
  const klOhne = ansicht('tab=muster&umschlag=order3', [kl]);
  assert.deepEqual(hauptknoepfe(klOhne), ['Fehlendes ist da – weiter packen']);
  assert.match(klOhne, /class="mp-mehr"[\s\S]*data-mp-gedruckt="order3">Schon gedruckt – Umschlag vorbereitet</);
  const klMit = ansicht('tab=muster&umschlag=order3', [{ ...kl, gedruckt: vermerk }]);
  assert.match(klMit, /class="mp-stempel">Umschlag vorbereitet · 25\.10\.</);
  assert.match(klMit, /Umschlag vorbereitet: Aufkleber und Adresse gedruckt 25\.10\.[^<]* · Laden\. Er wartet auf die fehlenden Muster\./);
  assert.match(klMit, /data-mp-gedruckt-weg="order3"/);
  assert.doesNotMatch(klMit, /data-mp-gedruckt="order3"/);
  // In der Liste "Alle offenen" (zugeklappt) ist der Stand ohne Aufklappen zu sehen.
  const liste = ansicht('tab=muster', [{ ...kunde(4, 'warten'), gedruckt: vermerk }, kunde(5, 'warten')]);
  assert.equal((liste.match(/Umschlag vorbereitet · /g) || []).length, 1);
});

test('Muster schon im Umschlag: Bernstein-Marke in der Kopfzeile, Randbalken, oben in der Gruppe (#1720)', () => {
  const vermerk = { zeit: '2026-10-25T13:05:00Z', von: 'Laden' };
  const drei = k => ({ ...k, muster: ['a', 'b', 'c'].map(x => ({ ...k.muster[0], lineItemId: `${k.packSchluessel}${x}` })) });
  const halb = k => ({ ...k, muster: k.muster.map((m, i) => (i ? m : { ...m, abgehakt: { zeit: 'x' } })) });
  const leer = { ...drei(kunde(1, 'warten')), gedruckt: vermerk };
  const angefangen = halb({ ...drei(kunde(2, 'warten')), gedruckt: vermerk });
  const liste = ansicht('tab=muster', [kunde(3, 'klaeren'), leer, angefangen]);
  assert.deepEqual([...liste.matchAll(/data-mp-kunde="(order\d)"/g)].map(m => m[1]), ['order3', 'order2', 'order1'], 'innerhalb der Gruppe zuerst');
  assert.match(liste, /class="mp-kunde mp-warten mp-angefangen"[^>]*data-mp-kunde="order2"/);
  assert.doesNotMatch(liste, /mp-angefangen"[^>]*data-mp-kunde="order1"/);
  assert.match(liste, /data-mp-kunde="order2"[\s\S]*?<div class="mp-stempelzeile"><span class="mp-stempel">Umschlag vorbereitet · 25\.10\.<\/span><span class="mp-stempel mp-stempel-drin mp-stempel-teil">1 von 3 Mustern schon im Umschlag</);
  assert.doesNotMatch(liste, /abgehakt<\/span>/, 'keine stille Zaehlzeile mehr in den Metadaten');
  const nurWarten = ansicht('tab=muster&mpbereich=warten', [leer, angefangen]);
  assert.deepEqual([...nurWarten.matchAll(/data-mp-kunde="(order\d)"/g)].map(m => m[1]), ['order2', 'order1']);
  const voll = { ...kunde(4, 'packen'), muster: [{ ...kunde(4, 'packen').muster[0], abgehakt: { zeit: 'x' } }] };
  assert.match(ansicht('tab=muster', [voll]), /mp-stempel-drin">Muster liegt im Umschlag</);
  assert.doesNotMatch(ansicht('tab=muster&mpbereich=gepackt', [{ ...halb(drei(kunde(5, 'gepackt'))), gedruckt: vermerk }]), /mp-stempel|mp-angefangen/);
  // Schon ein Muster drin, Druck nie vermerkt: Schritt 2 leuchtet, der Vermerk ist unter "Mehr" nachzutragen.
  const ohneVermerk = halb(drei(kunde(6, 'warten')));
  const offen = ansicht('tab=muster&umschlag=order6', [ohneVermerk]);
  assert.equal(schritt(offen), '2 · Was ist da?');
  assert.match(offen, /class="mp-mehr"[\s\S]*data-mp-gedruckt="order6">Schon gedruckt – Umschlag vorbereitet</);
  assert.doesNotMatch(offen, /class="mp-stempel">/);
  // Muster kommt an: die Karte sagt, dass der Ziel-Umschlag schon vorbereitet ist und was drin liegt.
  const mitName = { ...angefangen, muster: angefangen.muster.map(m => ({ ...m, vorher: { produktname: 'Herstellerware Modena', farbnummer: '3N55' } })) };
  const karte = ansicht('tab=muster&mp=laden&mh=3N55', [mitName]);
  assert.match(karte, /mp-karte-ziel[\s\S]*Umschlag vorbereitet · 25\.10\.[\s\S]*1 von 3 Mustern schon im Umschlag/);
});

test('Zu klaeren und Gepackt: ein Hauptknopf fuer das Naechstliegende, Rest unter "Mehr"', () => {
  const kl = { ...kunde(4, 'klaeren'), klaeren: { fehlt: ['line4'], zeit: '2026-10-26T08:00:00Z' } };
  const klaeren = ansicht('tab=muster&umschlag=order4', [kl]);
  assert.deepEqual(hauptknoepfe(klaeren), ['Fehlendes ist da – weiter packen']);
  assert.doesNotMatch(klaeren, /data-mp-alle-eingelegt|mp-schritte/);
  const adresse = { ...kunde(5, 'klaeren'), adressFehlt: ['PLZ'] };
  assert.deepEqual(hauptknoepfe(ansicht('tab=muster&umschlag=order5', [adresse])), ['#TEST5 – Lieferadresse prüfen']);
  const sonst = ansicht('tab=muster&umschlag=order6', [kunde(6, 'klaeren')]);
  assert.deepEqual(hauptknoepfe(sonst), ['#TEST6 – Bestellstand prüfen']);
  const gepackt = ansicht('tab=muster&umschlag=order2', [kunde(2, 'gepackt')]);
  assert.match(gepackt, /data-mp-versand-frage="order2" data-mp-art="verschickt">Verschickt – Kunde informieren…</);
  assert.doesNotMatch(gepackt, /Eingeworfen|eingeworfen/);
  assert.match(gepackt, /data-mp-grossbrief="order2">Wiegen und messen…/);
  assert.match(gepackt, /class="mp-mehr"[\s\S]*data-mp-wert="0">Zurücknehmen</);
});

test('Muster kommt an: ein Feld, eine Karte mit Ziel-Umschlag; ohne Eingabe der Wareneingang je Laden', () => {
  const k = { ...kunde(6, 'warten'), muster: [{ ...kunde(6, 'warten').muster[0], lieferant: 'Partner A', vorher: { produktname: 'Herstellerware Modena', farbnummer: '3N55' } }] };
  const leer = ansicht('tab=muster&mp=laden', [k]);
  assert.match(leer, /aria-current="page">Muster kommt an</);
  assert.match(leer, /<label class="mp-hand-label" for="mpHandFeld">Was steht auf dem Muster\?<\/label>[\s\S]*id="mpHandFeld" type="search" class="mp-hand-feld" data-param="mh"/);
  assert.match(leer, /mp-sortzeile[\s\S]*data-mp-haken="line6"[\s\S]*data-mp-drucken-muster="line6">Aufkleber drucken</);
  const andere = { ...kunde(7, 'packen'), muster: [{ ...kunde(7, 'packen').muster[0], vorher: { produktname: 'Herstellerware Modena', farbnummer: '3N55' } }] };
  const gesucht = ansicht('tab=muster&mp=laden&mh=modena%203n55', [k, andere]);
  assert.match(gesucht, /2 offene Muster passen – ältere Bestellung zuerst/);
  assert.equal((gesucht.match(/<article class="mp-karte/g) || []).length, 2);
  assert.match(gesucht, /mp-karte mp-karte-erste[\s\S]*Gehört in · wartet am längsten[\s\S]*#TEST6/);
  assert.match(gesucht, /data-mp-drucken-muster="line6">Aufkleber drucken<[\s\S]*data-mp-eingelegt="line6">Eingelegt ✓</);
  assert.match(gesucht, /letztes offenes Muster – danach komplett/);
  assert.doesNotMatch(gesucht, /mp-sortzeile/, 'mit Eingabe nur die Karten');
  const eingelegt = { ...k, muster: [{ ...k.muster[0], abgehakt: { zeit: 'x' } }] };
  const schon = ansicht('tab=muster&mp=laden&mh=3N55', [eingelegt]);
  assert.match(schon, /Schon eingelegt[\s\S]*#TEST6[\s\S]*liegt schon im Umschlag/);
  assert.doesNotMatch(schon, /data-mp-eingelegt/);
  assert.match(ansicht('tab=muster&mp=laden&mh=gibtsnicht', [k]), /Nichts gefunden\. Weniger Wörter versuchen/);
  // Die alte Suche (mpq) zeigt weiter die Umschlaege; der Wechsel hebt sie auf.
  const alt = ansicht('tab=muster&mp=laden&mpq=TEST6', [k, kunde(7, 'packen')]);
  assert.match(alt, /data-mp-kunde="order6"[^>]* open/);
  assert.match(alt, /href="#\/kunden\?tab=muster&amp;mp=laden">Muster kommt an</);
});

test('Muster kommt an: passt das Muster nur zu Gepacktem, steht das da statt "Nichts gefunden" (29.10.)', () => {
  const k = kunde(6, 'gepackt');
  const html = ansicht('tab=muster&mp=laden&mh=TEST6', [k]);
  assert.match(html, /Kein offener Umschlag braucht dieses Muster – es passt nur zu schon gepackten oder versandten Bestellungen/);
  assert.doesNotMatch(html, /Nichts gefunden\. Weniger Wörter versuchen/);
  assert.match(html, /mpfertig=sv-[a-z0-9]+-\d+">Trotzdem zeigen</);
  assert.match(ansicht('tab=muster&mp=laden&mh=TEST6&mpfertig=TEST6', [k]), /Schon eingelegt[\s\S]*Umschlag ist schon gepackt/);
});

test('Suche zeigt passende Musterbestellungen ausserhalb der Packliste mit Grund und Link, ohne Aktion', () => {
  const aussen = [{ orderId: 'order9', orderName: '#TEST9', name: 'Testkunde Neun', datum: '2026-10-20T08:00:00Z', grund: 'erledigt',
    muster: [{ lineItemId: 'line9', bestellt: { titel: 'Testmuster', farbe: 'Grau' }, etikett: { serie: 'Test', farbe: 'Grau', sku: 'T-GR' }, vorher: { produktname: 'Herstellerware Grau', farbnummer: '9G9' }, lieferant: null }] }];
  // Schon versandt ist fertig (Mitarbeiter 29.10.): standardmaessig nur gezaehlt, ein Klick zeigt es.
  const standard = ansicht('tab=muster&mpq=9G9', [kunde(1, 'packen')], aussen);
  assert.match(standard, /Kein offener Umschlag passt – nur schon gepackte oder versandte Bestellungen/);
  assert.match(standard, /1 fertige Bestellung passt auch – schon gepackt oder versandt, deshalb nicht gezeigt\. <a href="#\/kunden\?tab=muster&amp;mpq=sv-[a-z0-9]+-\d+&amp;mpfertig=sv-[a-z0-9]+-\d+">Trotzdem zeigen</);
  assert.doesNotMatch(standard, /Außerhalb der Packliste/);
  const storniert = ansicht('tab=muster&mpq=9G9', [kunde(1, 'packen')], [{ ...aussen[0], grund: 'storniert' }]);
  assert.match(storniert, /Außerhalb der Packliste[\s\S]*storniert – nicht verschicken/, 'Warnungen bleiben in der Suche');
  // "Trotzdem zeigen" gilt nur fuer genau diese Suche.
  assert.match(ansicht('tab=muster&mpq=9G8&mpfertig=9G9', [kunde(1, 'packen')], aussen), /Nichts gefunden – weder in der Packliste/);
  // Andere Suche, die dieselbe fertige Bestellung trifft: wieder ausgeblendet.
  const andere = ansicht('tab=muster&mpq=T-GR&mpfertig=9G9', [kunde(1, 'packen')], aussen);
  assert.match(andere, /1 fertige Bestellung passt auch/);
  assert.doesNotMatch(andere, /Außerhalb der Packliste/);
  // Aus dem Reiter Erledigt gesucht: das Fertige ist gemeint und steht gleich mit drin.
  assert.match(ansicht('tab=muster&mpbereich=erledigt&mpq=9G9', [kunde(1, 'packen')], aussen), /Außerhalb der Packliste[\s\S]*#TEST9/);
  const html = ansicht('tab=muster&mpq=9G9&mpfertig=9G9', [kunde(1, 'packen')], aussen);
  assert.doesNotMatch(html, /data-mp-kunde="order1"/);
  assert.match(html, /Kein offener Umschlag passt – siehe unten/);
  assert.match(html, /Schon gepackte und versandte Bestellungen sind mit drin\. <a href="#\/kunden\?tab=muster&amp;mpq=sv-[a-z0-9]+-\d+">Fertige wieder ausblenden</);
  assert.match(html, /Außerhalb der Packliste[\s\S]*#TEST9[\s\S]*schon versandt oder erledigt[\s\S]*Farbnr\. 9G9/);
  assert.match(html, /bq=%23TEST9">#TEST9 – Bestellung ansehen</);
  assert.doesNotMatch(html.slice(html.indexOf('Außerhalb der Packliste')), /data-mp-(haken|drucken|aktion|alle)/);
  assert.match(ansicht('tab=muster&mpq=gibtsnicht', [kunde(1, 'packen')], aussen), /Nichts gefunden – weder in der Packliste noch in anderen Musterbestellungen/);
});

test('Als fehlend gemeldet, laut Bestand aber da: "nicht eingelegt · im Regal suchen" statt "fehlt · angekommen" (Rundgang 26.10.)', () => {
  const k = kunde(11, 'klaeren');
  k.klaeren = { fehlt: ['line11', 'line11b'], zeit: '2026-10-26T08:00:00Z' };
  k.muster = [{ ...k.muster[0], stand: 'da' }, { ...k.muster[0], lineItemId: 'line11b', stand: 'bestellt' }];
  const html = ansicht('tab=muster&umschlag=order11', [k]);
  assert.match(html, /<strong class="mp-fehlt">nicht eingelegt<\/strong> · <span class="muted">laut Bestand da – im Regal suchen<\/span>/);
  assert.match(html, /<strong class="mp-fehlt">fehlt<\/strong> · <span class="muted">beim Lieferanten bestellt<\/span>/);
  assert.doesNotMatch(html, /fehlt<\/strong> · <span class="muted">angekommen/);
  // Ohne Fehlmeldung bleibt es beim gewohnten Stand.
  assert.match(ansicht('tab=muster&umschlag=order12', [{ ...kunde(12, 'packen'), muster: [{ ...kunde(12, 'packen').muster[0], stand: 'da' }] }]), /<span class="muted">angekommen<\/span>/);
});

test('Kopfzeile nennt weitere Umschlaege desselben Empfaengers mit Bestelldatum und Stand (Rueckmeldung 29.10.)', () => {
  const kopf = html => html.match(/<summary class="mp-kopf">([\s\S]*?)<\/summary>/)[1];
  const k = kunde(1, 'packen');
  k.weitere = [{ packSchluessel: 'order2', bestellungen: ['#TEST2'], seit: '2026-10-20T08:00:00Z', bereich: 'warten' }];
  const html = ansicht('tab=muster', [k]);
  assert.match(kopf(html), /<div class="small mp-weitere">Weiterer Umschlag für diesen Empfänger: <a href="#\/kunden\?tab=muster&amp;umschlag=order2">#TEST2<\/a> \(bestellt am Di\., 20\.10\., wartet auf Ware\)<\/div>/);
  k.weitere.push({ packSchluessel: 'order3', bestellungen: ['#TEST3', '#TEST4'], seit: null, bereich: 'gepackt' });
  assert.match(kopf(ansicht('tab=muster', [k])), /2 weitere Umschläge für diesen Empfänger: .*#TEST2.* · .*#TEST3 \/ #TEST4<\/a> \(gepackt\)/);
  assert.doesNotMatch(ansicht('tab=muster', [kunde(5, 'warten')]), /mp-weitere/, 'ohne weitere Umschlaege keine Zeile');
  assert.match(ansicht('tab=muster', [k]), /nur Bestellungen vom selben Tag kommen zusammen/);
});

test('Gepackt -> "Verschickt": Reiter Erledigt zeigt nur versandte Musterbestellungen der letzten Tage (Inhaber 29.10.)', () => {
  const jetzt = Date.parse('2026-10-29T12:00:00Z');
  const b = (nr, grund, datum) => ({ orderId: `order${nr}`, orderName: `#TEST${nr}`, name: `Testkunde ${nr}`, grund, datum, muster: [{ lineItemId: `line${nr}` }] });
  const ausserhalb = [b(1, 'erledigt', '2026-10-28T08:00:00Z'), b(2, 'storniert', '2026-10-28T08:00:00Z'), b(3, 'erledigt', '2026-10-01T08:00:00Z'), b(4, 'erledigt', null)];
  assert.deepEqual(erledigteBestellungen(ausserhalb, jetzt).map(x => x.orderName), ['#TEST1'], `nur erledigt, nur ${ERLEDIGT_TAGE} Tage, nur mit Datum`);
  const html = ansicht('tab=muster&mpbereich=erledigt', [kunde(5, 'gepackt')], [b(1, 'erledigt', new Date().toISOString())]);
  assert.match(html, /aria-current="page">Erledigt <span class="mp-filterzahl">1<\/span>/);
  assert.match(html, /<strong>#TEST1<\/strong> · Testkunde 1 · 1 Muster/);
  assert.match(html, /href="#\/einkauf\?auftrag=order1">Bestellung ansehen/);
  assert.doesNotMatch(html, /Testkunde 5/, 'Gepacktes steht nicht unter Erledigt');
  assert.match(ansicht('tab=muster&mpbereich=erledigt', []), /keine Musterbestellung erledigt worden/);
});

test('Kopfzeile sagt ohne Aufklappen, was schon hier liegt (mit Lagerort) und was noch nicht bestellt ist (Inhaber 29.10.)', () => {
  const kopf = html => html.match(/<summary class="mp-kopf">([\s\S]*?)<\/summary>/)[1];
  const k = kunde(1, 'packen');
  k.muster = [{ ...k.muster[0], stand: 'lager', lagerOrt: 'Resteladen' }, { ...k.muster[0], lineItemId: 'l2', stand: 'lager', lagerOrt: 'Resteladen' },
    { ...k.muster[0], lineItemId: 'l3', stand: 'da' }, { ...k.muster[0], lineItemId: 'l4', stand: 'da', abgehakt: { zeit: 'x' } }];
  assert.match(kopf(ansicht('tab=muster', [k])), /<span class="small mp-hier-da">Liegt hier: 1 im Umschlag · 1 angekommen<\/span>/);
  assert.match(kopf(ansicht('tab=muster', [k])), /2 von 4 Mustern bereits im Lager – Fach Resteladen/);
  const w = kunde(2, 'warten');
  w.muster = [{ ...w.muster[0], stand: 'offen' }];
  const h = kopf(ansicht('tab=muster', [w]));
  assert.doesNotMatch(h, /Liegt hier/, 'nur Bestelltes: keine Hier-Zeile');
  assert.match(h, /1 Muster noch nicht bestellt/);
});

test('Kurze Zahl passt nur als ganze Zahl, und eine genauer passende fertige Bestellung faellt auf', () => {
  const mit = (k, titel, farbe, nummer) => { k.muster = [{ ...k.muster[0], bestellt: { titel, farbe }, etikett: { serie: titel, farbe, sku: 'SKU' }, vorher: { produktname: titel, farbnummer: nummer } }]; return k; };
  const offenVerwandt = mit(kunde(1, 'warten'), 'Andere Ware', 'Grau (8H73)', '8H73');
  const offenRichtig = mit(kunde(2, 'warten'), 'Andere Ware', 'Grau (073)', '073');
  const treffer = ansicht('tab=muster&mpq=Andere%2073', [offenVerwandt, offenRichtig]);
  assert.match(treffer, /data-mp-kunde="order2"/);
  assert.doesNotMatch(treffer, /data-mp-kunde="order1"/, '73 passt nicht auf 8H73');
  const fertig = mit(kunde(3, 'gepackt'), 'Gesuchte Ware', 'Blau (051)', '051');
  const offen = mit(kunde(4, 'warten'), 'Gesuchte Linie', 'Rot (099)', '099');
  const html = ansicht('tab=muster&mpq=Gesuchte%20Ware%2051', [fertig, offen]);
  assert.match(html, /<p class="notice warn mp-fertig">1 fertige Bestellung passt genauer als die Umschläge hier/);
  assert.match(html, /Nicht gefunden: „ware“, „51“/);
  // Mit den Fertigen steht das Wort da: dann darf es nicht mehr als "nicht gefunden" gelten.
  assert.doesNotMatch(ansicht('tab=muster&mpq=Gesuchte%20Ware%2051&mpfertig=Gesuchte%20Ware%2051', [fertig, offen]), /Nicht gefunden: /);
});

test('Umschlag-Filterzeile erscheint nur, wenn sie etwas unterscheidet', () => {
  const gedruckt = nr => ({ ...kunde(nr, 'packen'), gedruckt: { zeit: '2026-10-26T09:00:00Z' } });
  const gleich = [gedruckt(1), gedruckt(2)];
  assert.doesNotMatch(ansicht('tab=muster', gleich), /mp-umschlagfilter/);
  // Ein gesetzter Filter bleibt sichtbar, sonst fuehrt kein Weg zurueck.
  assert.match(ansicht('tab=muster&mpumschlag=drin', gleich), /mp-umschlagfilter/);
});

test('Sind alle Umschlaege noch vorzubereiten, fuehrt die Filterzeile weiter zum Sammeldruck (Inhaber 28.10.)', () => {
  const frisch = [kunde(1, 'warten'), kunde(2, 'warten'), kunde(3, 'warten')];
  const liste = ansicht('tab=muster&mpbereich=warten', frisch);
  assert.match(liste, /<a class="chip" href="[^"]*mpumschlag=vorbereiten[^"]*">noch vorbereiten<span class="c">3<\/span>/);
  assert.match(ansicht('tab=muster&mpbereich=warten&mpumschlag=vorbereiten', frisch), /data-mp-vorbereiten="order1 order2 order3">Diese 3 Umschläge vorbereiten \(6 Aufkleber\)/);
  assert.match(ansicht('tab=muster', [kunde(1, 'klaeren')]), /mp-umschlagfilter/, 'auch fuer einen einzelnen Umschlag');
  assert.doesNotMatch(ansicht('tab=muster', []), /mp-umschlagfilter/, 'leere Liste braucht keine Zeile');
});

test('Erledigt zaehlt ab dem Versand, nicht ab der Bestellung; eine noch offene Bestellung zaehlt nicht (Review 29.10.)', t => {
  const jetzt = Date.parse('2026-11-04T12:00:00Z');
  // Die Ansicht rechnet mit der Uhr: festgesetzt, sonst faellt der Eintrag nach 14 Tagen aus dem Fenster.
  t.mock.method(Date, 'now', () => jetzt);
  const b = (name, datum, extra = {}) => ({ orderId: name, orderName: name, name: 'Test', grund: 'erledigt', datum, muster: [], ...extra });
  const liste = [
    b('alt-frisch-verschickt', '2026-10-01T09:00:00Z', { erledigtAm: '2026-11-03T09:00:00Z' }),
    b('alt-lange-verschickt', '2026-10-01T09:00:00Z', { erledigtAm: '2026-10-10T09:00:00Z' }),
    b('neu-ohne-versanddatum', '2026-11-01T09:00:00Z'),
    b('noch-offen', '2026-11-02T09:00:00Z', { erledigtAm: '2026-11-03T09:00:00Z', teilweise: true }),
  ];
  assert.deepEqual(erledigteBestellungen(liste, jetzt).map(x => x.orderName), ['alt-frisch-verschickt', 'neu-ohne-versanddatum'], 'zuletzt Erledigtes zuerst');
  const html = ansicht('tab=muster&mpbereich=erledigt', [], liste);
  assert.match(html, /aria-current="page">Erledigt <span class="mp-filterzahl">/);
  assert.match(html, /verschickt oder erledigt am 03\.11\.2026/);
});

test('Gesperrte Muster im Hinweis: Shopname und Farbe statt zweimal derselbe Lieferantenname (05.11.)', () => {
  const k = kunde(1, 'klaeren');
  const gesperrt = { imShop: true };
  const zeile = (lineItemId, titel, farbe, extra = {}) => ({ ...k.muster[0], lineItemId, stand: 'bestellt', bestellt: { titel, farbe }, vorher: { produktname: 'Teppichboden Linie 400cm', farbnummer: '1' }, ...extra });
  k.muster = [
    zeile('a', 'Muster Wovena Teppich nach Maß', 'Leinen (439)', { gesperrt }),
    zeile('b', 'Muster Wovena Teppich nach Maß', 'Sandbeige (132)', { gesperrt }),
    zeile('c', 'Muster Regalia Teppichboden', 'Creme (511)', { gesperrt }),
    zeile('d', 'Muster Kalvea Teppichboden', 'Sand (1)'),
  ];
  const html = ansicht('tab=muster', [k]);
  assert.match(html, /Diese 3 Muster kommen nicht – Wovena Teppich nach Maß: Leinen \(439\), Sandbeige \(132\); Regalia Teppichboden: Creme \(511\)\. Der Kunde erfährt das nicht von selbst, bitte informieren\. Die übrigen Muster können danach ohne diese raus\./);
  const notiz = html.match(/<p class="notice crit">.*?<\/p>/)[0];
  assert.doesNotMatch(notiz, /Linie 400cm/, 'kein Lieferantenname im Hinweis');
});

test('URL-Parameter mit Objektnamen zaehlt nicht als Umschlagfilter (Review 29.10.)', () => {
  for (const wert of ['constructor', '__proto__', 'toString']) {
    const html = ansicht(`tab=muster&mpumschlag=${wert}`, [kunde(1, 'warten')]);
    assert.match(html, /data-mp-kunde="order1"/, wert);
    assert.match(html, /<a class="chip"[^>]*aria-current="page">alle</, wert);
  }
});

test('Gesperrtes Muster: rot statt "wartet", Kunde informieren zuerst, ohne-Knopf nur wenn etwas im Umschlag bleibt (w-210)', () => {
  const gesperrt = { imShop: true, seit: '2026-10-28T09:00:00Z' };
  const k = kunde(1, 'klaeren');
  k.muster = [{ ...k.muster[0], stand: 'bestellt', gesperrt, bestelltAm: '2026-10-20T07:00:00Z' }, { ...k.muster[0], lineItemId: 'line1b', stand: 'bestellt' }];
  const html = ansicht('tab=muster', [mitAmpel(k)]);
  const kopf = html.match(/<summary class="mp-kopf">([\s\S]*?)<\/summary>/)[1];
  assert.match(kopf, /<span class="ampel ampel-rot"[^>]*><span class="ampel-zeichen" aria-hidden="true">×<\/span>1 Muster kommt nicht<\/span>/, 'ohne Aufklappen, mit Zeichen und Wort');
  assert.doesNotMatch(kopf, /mp-gesperrt/, 'die Zeile darunter wiederholt es nicht');
  assert.match(html, /class="mp-kunde mp-klaeren ampel-karte rot"/, 'roter Rand am Umschlag');
  assert.match(html, /<li class="mp-zeile ampel-zeile rot">[\s\S]*?×<\/span>Kommt nicht<\/span> <span class="muted">im Shop gesperrt<\/span>/, 'Muster: Rand, Plakette, Grund');
  assert.match(html, /class="notice crit">Dieses Muster kommt nicht – Testmuster: Sand\./);
  assert.match(html, /class="btn btn-sm btn-primary" data-mp-informieren="order1">Kunde informieren…/);
  assert.match(ansicht('tab=muster', [k]), /im Shop gesperrt – kommt nicht/, 'ohne Ampel im Datenstand wie bisher');
  assert.equal((html.match(/data-mp-ohne="line1"/g) || []).length, 1, 'nur am gesperrten Muster');
  assert.doesNotMatch(html, /data-mp-ohne="line1b"/);

  const allein = kunde(2, 'klaeren');
  allein.muster = [{ ...allein.muster[0], stand: 'offen', gesperrt: { imShop: false } }];
  const nurDas = ansicht('tab=muster', [mitAmpel(allein)]);
  assert.match(nurDas, /×<\/span>Kommt nicht<\/span> <span class="muted">als nicht lieferbar gemeldet<\/span>/, 'im Shop noch nicht bestaetigt');
  assert.doesNotMatch(nurDas, /data-mp-ohne/, 'sonst nichts im Umschlag');
  assert.doesNotMatch(nurDas, /noch nicht bestellt/, 'kommt nicht ersetzt "noch nicht bestellt"');
  assert.match(ansicht('tab=muster&mp=laden', [allein]), /als nicht lieferbar gemeldet – kommt nicht/, 'auch im Wareneingang');

  // Mit Ware in der Bestellung kein Abschluss, aber das Muster geht einzeln weg - sonst bliebe der Umschlag haengen.
  const mitWare = kunde(4, 'klaeren');
  mitWare.muster = [{ ...mitWare.muster[0], orderId: 'order4', stand: 'offen', gesperrt: { imShop: true } }];
  mitWare.bestellungen[0].mitWare = true;
  const gemischt = ansicht('tab=muster', [mitWare]);
  assert.match(gemischt, /data-mp-ohne="line4"/);
  assert.match(gemischt, /die Ware der Bestellung bleibt davon unberührt/);

  const hinweis = ansicht('tab=muster', [kunde(3, 'warten')]);
  assert.doesNotMatch(hinweis, /Gesperrte Muster nicht lesbar/);
  state.route.params = new URLSearchParams('tab=muster');
  kunden.musterPacken = { verfuegbar: true, kunden: [kunde(3, 'warten')], sperrenFehler: 'mustersperre.json ist beschädigt' };
  assert.match(viewKundenMusterPacken(), /Gesperrte Muster nicht lesbar.*mustersperre\.json ist beschädigt/);
});

test('Kunde informieren: Abschliessen nur ohne Ware und ohne lieferbares Muster im Umschlag (Review 04.11.)', t => {
  // Kleinster Ersatz fuer den Dialog-Knoten; die Vorlage bleibt der eingebaute Vorschlag.
  const form = { addEventListener() {}, querySelector: () => null, isConnected: false };
  const wurzel = { innerHTML: '' };
  globalThis.document ||= { addEventListener() {}, querySelector() {} };
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('kein Netz im Test'); });
  t.mock.method(document, 'querySelector', sel => (sel.endsWith('form') ? form : wurzel));
  const dialog = (mitWare, weitere = []) => {
    const k = kunde(1, 'klaeren');
    k.muster = [{ ...k.muster[0], orderId: 'order1', gesperrt: { imShop: true } }, ...weitere];
    if (mitWare) k.bestellungen[0].mitWare = true;
    oeffneKundeInformieren(k);
    return wurzel.innerHTML;
  };
  assert.match(dialog(false), /Kunde ist informiert – abschließen/);
  const gemischt = dialog(true);
  assert.doesNotMatch(gemischt, /type="submit"/, 'Ware wird hier nie abgeschlossen');
  assert.match(gemischt, /Zu #TEST1 gehört auch Ware, sie bleibt davon unberührt/);
  const mitAnderem = dialog(false, [{ lineItemId: 'line2', bestellt: { titel: 'Frei' } }]);
  assert.doesNotMatch(mitAnderem, /type="submit"/);
  assert.match(mitAnderem, /Die übrigen Muster bleiben im Umschlag/);
});

test('Begleitblatt: in jedem Umschlag direkt unter dem Kopf und nie unter "Mehr", Direktversand ohne Knopf', () => {
  for (const [bereich, query] of [['packen', 'tab=muster&mpbereich=packen'], ['warten', 'tab=muster&mpbereich=warten'], ['klaeren', 'tab=muster&mpbereich=klaeren'], ['gepackt', 'tab=muster&mpbereich=gepackt']]) {
    const html = ansicht(query, [kunde(9, bereich)]);
    const kopf = html.indexOf('class="mp-kopf"');
    const knopf = html.indexOf('data-mp-blatt="TEST9"', kopf);
    assert.ok(kopf >= 0 && knopf > html.indexOf('</summary>', kopf), `${bereich}: im aufgeklappten Teil`);
    assert.ok(knopf < html.indexOf('class="mp-liste"', kopf), `${bereich}: vor den Mustern`);
    const mehr = html.indexOf('class="mp-mehr"', kopf);
    assert.ok(mehr < 0 || knopf < mehr, `${bereich}: nicht unter "Mehr"`);
  }
  const direkt = { ...kunde(10, 'warten'), direktversand: true };
  assert.doesNotMatch(ansicht('tab=muster&mpbereich=warten', [direkt]), /data-mp-blatt/);
});

test('Reiter Gepackt (06.11.): nur nie Eingetragenes, aelteste Bestellung zuerst, keine Sammelaktion', () => {
  const heute = new Date().toISOString();
  const k = (nr, seit, zeit) => ({ ...kunde(nr, 'gepackt'), seit, gepackt: { zeit } });
  const html = ansicht('tab=muster&mpbereich=gepackt', [
    k(1, '2026-10-25T08:00:00Z', '2026-10-26T08:00:00Z'), k(2, '2026-10-20T08:00:00Z', '2026-10-28T08:00:00Z'), k(3, '2026-11-01T08:00:00Z', heute),
  ]);
  assert.match(html, /<strong>Gepackt heißt verschickt\.<\/strong> Hier steht nur, was gepackt, aber nie als verschickt eingetragen wurde/);
  assert.match(html, /Gepackt, nicht verschickt · 3 Umschläge/);
  assert.deepEqual([...html.matchAll(/data-mp-kunde="(order\d)"/g)].map(m => m[1]), ['order2', 'order1', 'order3']);
  assert.equal((html.match(/data-mp-versand-frage="order\d"/g) || []).length, 3, 'je Umschlag ein Knopf');
  assert.deepEqual(hauptknoepfe(html), [], 'bei mehreren leuchtet keiner');
  assert.match(html, /data-mp-frueher="order2"[^>]*>War schon früher raus…/);
  assert.doesNotMatch(html, /data-mp-frueher="order3"/, 'heute gepackt kann nicht schon laengst raus sein');
  assert.doesNotMatch(html, /Alle \d+ eingeworfen|Eingeworfen|Rückgängig/);
  assert.deepEqual(hauptknoepfe(ansicht('tab=muster&mpbereich=gepackt', [k(4, '2026-10-20T08:00:00Z', '2026-10-28T08:00:00Z')])), ['Verschickt – Kunde informieren…']);
  assert.match(ansicht('tab=muster&mpbereich=gepackt', []), /Nichts offen: jeder gepackte Umschlag ist als verschickt eingetragen/);
});

test('Versandhinweis vom Server steht oben, bis jemand "Verstanden" drueckt', () => {
  state.route.params = new URLSearchParams('tab=muster&mpbereich=gepackt');
  kunden.musterPacken = { verfuegbar: true, ausserhalb: [], kunden: [], versandProbleme: [{ packSchluessel: 'order9', orderIds: ['order9'], bestellungen: ['#TEST9'], meldung: 'Versand nicht gebucht' }] };
  const fehler = viewKundenMusterPacken();
  assert.match(fehler, /Gepackt, aber nicht sauber als verschickt eingetragen/);
  assert.match(fehler, /#TEST9<\/a>: Versand nicht gebucht/);
  assert.match(fehler, /data-mp-versand-ok="order9">Verstanden/);
});

test('Rueckfrage vor dem Verschicken sagt, was passiert: Versandmail, ohne Mail, nicht angekommen, Restumfang', () => {
  globalThis.document ||= { addEventListener() {}, querySelector() {} };
  const k = { ...kunde(1, 'packen'), muster: [{ ...kunde(1, 'packen').muster[0], stand: 'bestellt' }, { ...kunde(1, 'packen').muster[0], lineItemId: 'line1b', stand: 'da' }] };
  const alle = versandFrageHtml(k, 'alle');
  assert.match(alle, /<strong>Gepackt heißt verschickt\.<\/strong> Eingetragen wird „An Kunden raus“ und in Shopify versendet – Testkunde 1 bekommt sofort die Versandmail\. Zurücknehmen geht danach nicht mehr\./);
  assert.match(alle, /Alle 2 Muster werden abgehakt/);
  assert.match(alle, /<strong>Laut Bestellstand ist 1 Muster noch nicht angekommen\.<\/strong> Nur bestätigen, wenn trotzdem alle überklebt im Umschlag liegen/);
  assert.match(alle, /data-mp-frage-weg>Abbrechen<\/button><button type="button" class="btn btn-sm btn-primary" id="mpVersandJa" data-focus-erhalten data-mp-versand-ja="order1" data-mp-art="alle">Ja, gepackt und verschickt</);
  assert.doesNotMatch(versandFrageHtml(k, 'gepackt'), /noch nicht angekommen|werden abgehakt/);
  assert.match(versandFrageHtml(k, 'restumfang'), /Teilweise erstattet: nur bestätigen/);
  const alt = versandFrageHtml({ ...kunde(2, 'gepackt') }, 'verschickt');
  assert.match(alt, /Umschlag #TEST2 ist bei der Post\?/);
  assert.match(alt, />Ja, verschickt – Kunde informieren</);
  const vorbei = versandFrageHtml({ ...k, muster: k.muster.map(m => ({ ...m, persoenlich: true })) }, 'gepackt');
  assert.match(vorbei, /Persönlich übergeben: Eingetragen wird „An Kunden raus“, ohne Versandmail/);
  assert.match(vorbei, />Ja, als übergeben eintragen</);
  assert.doesNotMatch(vorbei, /bekommt sofort die Versandmail/);
  const name = versandFrageHtml({ ...k, name: '<b>X</b>' }, 'gepackt');
  assert.match(name, /&lt;b&gt;X&lt;\/b&gt; bekommt/);
});

test('Ampel (06.11.): Reiter zaehlen rote Umschlaege, Rot steht oben, ein Rand je Karte, Zeichen und Wort', () => {
  const vor = tage => new Date(STICHTAG.getTime() - tage * 864e5).toISOString();
  const mit = (k, muster) => mitAmpel({ ...k, muster: muster.map((m, i) => ({ ...k.muster[0], lineItemId: `${k.packSchluessel}-${i}`, ...m })) });
  const ueberfaellig = mit(kunde(1, 'warten'), [{ stand: 'bestellt', bestelltAm: vor(16) }]);
  const nachhaken = mit(kunde(2, 'warten'), [{ stand: 'bestellt', bestelltAm: vor(9) }]);
  const ruhig = mit(kunde(3, 'warten'), [{ stand: 'bestellt', bestelltAm: vor(2) }]);
  const angefangen = mit(kunde(4, 'warten'), [{ stand: 'da', abgehakt: { zeit: 'x' } }, { stand: 'bestellt', bestelltAm: vor(3) }]);
  const gesperrt = mit(kunde(5, 'klaeren'), [{ stand: 'bestellt', gesperrt: { imShop: true } }]);
  const zuKlaeren = mit({ ...kunde(6, 'klaeren'), klaeren: { fehlt: ['order6-0'], zeit: vor(1) } }, [{ stand: 'da' }]);
  const zuordnung = mit({ ...kunde(7, 'klaeren'), fehlt: ['Testmuster – Sand'], zuordnungFehlt: ['Testmuster – Sand'] }, [{ stand: 'bestellt', fehlt: ['Farbe'] }]);
  const nichtBestellt = mit(kunde(8, 'warten'), [{ stand: 'offen', automatikGrund: 'Farbnummer fehlt' }]);
  const altfall = mitAmpel(kunde(9, 'gepackt'));
  const liste = [ruhig, nachhaken, angefangen, ueberfaellig, gesperrt, zuKlaeren, zuordnung, nichtBestellt, altfall];
  const html = ansicht('tab=muster', liste);
  const reiter = label => html.match(new RegExp(`>${label} <span class="mp-filterzahl">(\\d+)</span>(<span class="mp-filterampel">[\\s\\S]*?</span></span>)?</a>`));
  assert.equal(reiter('Wartet auf Ware')[1], '5');
  assert.match(reiter('Wartet auf Ware')[2], /ampel-rot"><span class="ampel-zeichen" aria-hidden="true">×<\/span>1 überfällig</, '"Wartet auf Ware 5 · × 1 überfällig"');
  assert.match(reiter('Zu klären')[2], /×<\/span>2 blockiert</);
  assert.match(reiter('Gepackt')[2], /×<\/span>nicht eingetragen</, 'alle rot: nur das Wort, die Zahl steht daneben');
  assert.equal(reiter('Alle offenen')[2], undefined, 'die Summe nicht ein zweites Mal');
  assert.equal(reiter('Packbereit')[2], undefined, 'ohne Rot keine Plakette');

  // In jeder Gruppe zuerst Rot, dann angefangene, dann nach Wartezeit (Reihenfolge der Liste).
  const reihe = [...html.matchAll(/data-mp-kunde="(order\d)"/g)].map(m => m[1]);
  assert.deepEqual(reihe, ['order5', 'order7', 'order6', 'order1', 'order4', 'order3', 'order2', 'order8']);

  const karte = pk => html.match(new RegExp(`<details class="([^"]*)"[^>]*data-mp-kunde="${pk}"[\\s\\S]*?</summary>`));
  assert.match(karte('order1')[1], /ampel-karte rot/);
  assert.match(karte('order1')[0], /×<\/span>Überfällig · 16 Tage beim Lieferanten</);
  assert.match(karte('order2')[1], /ampel-karte gelb/);
  assert.match(karte('order2')[0], /!<\/span>Nachhaken · 9 Tage beim Lieferanten</);
  assert.doesNotMatch(karte('order3')[0], /ampel/, 'ruhig: kein Rand, keine Plakette, nichts Gruenes');
  assert.match(karte('order4')[1], /mp-angefangen/);
  assert.doesNotMatch(karte('order4')[1], /ampel-karte/, 'angefangen ist kein eigener Rand mehr, die Marke bleibt');
  assert.match(karte('order4')[0], /mp-stempel-drin mp-stempel-teil">1 von 2 Mustern schon im Umschlag/);
  assert.match(karte('order6')[0], /!<\/span>Fehlt noch</, 'Zu klären ist mindestens gelb');
  assert.match(karte('order7')[0], /×<\/span>Zuordnung fehlt</);
  assert.match(karte('order8')[0], /!<\/span>Nicht bestellt</);
  assert.match(karte('order8')[0], /<span class="small mp-hier-offen">1 Muster noch nicht bestellt: Farbnummer fehlt<\/span>/, 'Grund bleibt, Farbe nur auf der Plakette');

  // Musterzeilen aufgeklappt: Rand, Plakette, der Text sagt nur noch die Einzelheit.
  const offen = pk => ansicht(`tab=muster&umschlag=${pk}`, liste);
  assert.match(offen('order7'), /<li class="mp-zeile ampel-zeile rot">[\s\S]*?Kein eindeutiger Aufkleber für Testmuster – Sand[\s\S]*?×<\/span>Zuordnung fehlt</);
  assert.match(offen('order7'), /<p class="notice crit">Musterzuordnung unvollständig/);
  assert.match(offen('order8'), /<li class="mp-zeile ampel-zeile gelb">[\s\S]*?!<\/span>Nicht bestellt<\/span> <span class="muted">Farbnummer fehlt<\/span>/);
  assert.match(offen('order2'), /!<\/span>Nachhaken · 9 Tage beim Lieferanten<\/span> <span class="muted">beim Lieferanten bestellt am 28\.10\.<\/span>/);
  assert.match(offen('order4'), /<li class="mp-zeile mp-ab">/, 'eingelegt: ruhig');
  assert.match(offen('order3'), /<p class="notice mp-anmerkung"><strong>Noch nicht da:/, 'ruhiger Umschlag: Auskunft ohne Bernstein');
  assert.match(offen('order2'), /<p class="notice warn mp-anmerkung"><strong>Noch nicht da:/, 'gelber Umschlag: Bernstein');
  const eingelegtOffen = mit(kunde(10, 'packen'), [{ stand: 'offen', abgehakt: { zeit: 'x' } }]);
  assert.match(ansicht('tab=muster&umschlag=order10', [eingelegtOffen]), /<li class="mp-zeile mp-ab">[\s\S]*?<span class="muted">noch nicht bestellt<\/span>/, 'eingelegt, Stand nie nachgetragen: ruhig, kein Bernstein');
  assert.doesNotMatch(html, /wait-warn/, 'keine zweite Bernstein-Regel neben der Ampel');
});

test('Kopf am Handy: Suche, Aufkleber und Druckknoepfe teilen eine Werkzeugzeile, der Platzhalter ist kurz', () => {
  const html = ansicht('tab=muster', [kunde(1, 'packen')]);
  const druck = html.match(/<div class="mp-summe mp-drucken">[\s\S]*?<\/div>/)[0];
  assert.match(druck, /data-mp-alle/);
  assert.match(druck, /data-mp-blatt/);
  const zeile = html.match(/<div class="toolbar mp-suche">[\s\S]*?<\/div><\/div>/)[0];
  assert.match(zeile, /data-mp-eigene[\s\S]*data-mp-alle[\s\S]*data-mp-blatt/, 'Suche, Eigene Aufkleber und beide Druckknoepfe in einer Zeile');
  assert.match(druck, /btn btn-sm" data-mp-alle/, 'kleine Knoepfe');
  assert.match(html, /placeholder="Muster oder Kunde"/);
});

test('Bereits im Lager (26.11.): Stempel in der Kopfzeile, Filter und Hinweis unter Packbereit', () => {
  const kopf = html => html.match(/<summary class="mp-kopf">([\s\S]*?)<\/summary>/)[1];
  const reihe = html => [...html.matchAll(/data-mp-kunde="(order\d)"/g)].map(m => m[1]);
  const teils = kunde(2, 'warten');
  teils.muster = [{ ...teils.muster[0], stand: 'lager', lagerOrt: 'Büro' }, { ...teils.muster[0], lineItemId: 'l2b', stand: 'bestellt' }];
  const ganz = kunde(3, 'klaeren');
  ganz.muster = [{ ...ganz.muster[0], stand: 'bestellt', lagerMoeglich: { id: 'ml-1', ort: null } }];
  const liste = [kunde(1, 'packen'), teils, ganz];

  const alle = ansicht('tab=muster', liste);
  assert.match(alle, /<span class="mp-stempel mp-stempel-lager">✓ 1 von 2 Mustern bereits im Lager – Fach Büro<\/span>/);
  assert.match(alle, /<span class="mp-stempel mp-stempel-lager">✓ Muster bereits im Lager<\/span>/);
  assert.match(alle, /bereits im Lager<span class="c">2<\/span>/);
  assert.deepEqual(reihe(ansicht('tab=muster&mpumschlag=lager', liste)).sort(), ['order2', 'order3']);
  assert.match(ansicht('tab=muster&mpbereich=packen', liste), /<a href="#\/kunden\?tab=muster&amp;mpbereich=offen&amp;mpumschlag=lager">2 weitere Umschläge haben Muster bereits im Lager<\/a>/);

  // Eingelegt, gesperrt oder gepackt: kein Stempel.
  const drin = kunde(4, 'packen');
  drin.muster = [{ ...drin.muster[0], stand: 'lager', abgehakt: { zeit: 'x' } }];
  const zu = kunde(5, 'klaeren');
  zu.muster = [{ ...zu.muster[0], stand: 'bestellt', lagerMoeglich: { id: 'ml-2' }, gesperrt: { imShop: true } }];
  const ohne = ansicht('tab=muster', [drin, zu]);
  assert.doesNotMatch(kopf(ohne), /mp-stempel-lager/);
  assert.doesNotMatch(ohne, /mp-stempel-lager/);
});

test('Muster im Lager stehen oben (15.12.2026): nach Packbereit, vor Klaeren und Warten, mit Gruppenkoepfen und Hinweis bei langer Wartezeit', () => {
  const reihe = html => [...html.matchAll(/data-mp-kunde="(order\d)"/g)].map(m => m[1]);
  const imLager = (nr, bereich, tage) => {
    const k = kunde(nr, bereich);
    k.muster = [{ ...k.muster[0], stand: 'lager', lagerOrt: 'Büro' }, { ...k.muster[0], lineItemId: `l${nr}b`, stand: 'bestellt' }];
    k.wartetTage = tage;
    return k;
  };
  const alt = imLager(3, 'warten', 22);
  const liste = [kunde(1, 'warten'), kunde(2, 'klaeren'), alt, kunde(4, 'packen')];
  const html = ansicht('tab=muster', liste);
  assert.deepEqual(reihe(html), ['order4', 'order3', 'order2', 'order1']);
  assert.deepEqual([...html.matchAll(/<h3 class="mp-gruppe [^"]*">([^<]*?) <span/g)].map(m => m[1]), ['Packbereit', 'Muster schon im Lager', 'Wartet auf Ware oder Klärung']);
  assert.match(html, /mp-stempel-lange">Kunde wartet seit 22 Tagen: Muster aus dem Lager jetzt verschicken, beim Rest dem Kunden Bescheid geben</);
  // Im Reiter "Wartet auf Ware" steht es ebenfalls zuerst, aber ohne Gruppenkoepfe; kurze Wartezeit: kein Hinweis.
  const jung = imLager(5, 'warten', 3);
  const warten = ansicht('tab=muster&mpbereich=warten', [kunde(1, 'warten'), jung]);
  assert.deepEqual(reihe(warten), ['order5', 'order1']);
  assert.doesNotMatch(warten, /mp-gruppe|mp-stempel-lange/);
  // Nur eine Gruppe: keine Ueberschrift.
  assert.doesNotMatch(ansicht('tab=muster', [kunde(1, 'warten')]), /class="mp-gruppe /);
});

test('Knopf "Kunde fragen" (15.12.2026): ab 21 Wartetagen, mit Muster im Lager ab 14, nie bei Gepacktem', () => {
  const knopf = html => /data-mp-kundefragen="order\d"/.test(html);
  const mit = (nr, bereich, tage, lager = false) => {
    const k = kunde(nr, bereich);
    k.wartetTage = tage;
    if (lager) k.muster = [{ ...k.muster[0], stand: 'lager', lagerOrt: 'Büro' }];
    return k;
  };
  assert.ok(knopf(ansicht('tab=muster', [mit(1, 'warten', 21)])));
  assert.ok(!knopf(ansicht('tab=muster', [mit(1, 'warten', 20)])));
  assert.ok(knopf(ansicht('tab=muster', [mit(1, 'warten', 14, true)])));
  assert.ok(!knopf(ansicht('tab=muster', [mit(1, 'warten', 13, true)])));
  assert.ok(!knopf(ansicht('tab=muster&mpbereich=gepackt', [mit(1, 'gepackt', 40)])));
});

test('Vermerk "Kunde gefragt" (15.12.2026): Stempel mit Datum und Namen, nach 7 Tagen ohne Antwort hervorgehoben, Knopf wechselt', () => {
  const k = kunde(1, 'warten');
  k.wartetTage = 25;
  k.gefragt = { zeit: new Date(Date.now() - 2 * 86400000).toISOString(), von: 'Tobias' };
  const frisch = ansicht('tab=muster', [k]);
  assert.match(frisch, /mp-stempel mp-stempel-gefragt">Kunde gefragt am \d\d\.\d\d\., Tobias – wartet auf Antwort</);
  assert.match(frisch, />Kunde nochmals fragen…</);
  assert.match(frisch, /data-mp-gefragt-weg="order1"/);
  k.gefragt = { zeit: new Date(Date.now() - 9 * 86400000).toISOString(), von: 'Tobias' };
  assert.match(ansicht('tab=muster', [k]), /mp-stempel-gefragt mp-stempel-lange">Kunde gefragt am [^<]*seit 9 Tagen keine Antwort</);
  // Ohne Vermerk: weder Stempel noch Zuruecknehmen-Knopf.
  const ohne = kunde(2, 'warten'); ohne.wartetTage = 25;
  const html = ansicht('tab=muster', [ohne]);
  assert.doesNotMatch(html, /mp-stempel-gefragt|data-mp-gefragt-weg/);
  assert.match(html, />Kunde fragen, ob er die Muster noch möchte…</);
});

test('Filter "Kunde fragen fällig" (15.12.2026): zeigt nur nicht gefragte, alte Umschlaege; wer gefragt wurde, faellt heraus', () => {
  const reihe = html => [...html.matchAll(/data-mp-kunde="(order\d)"/g)].map(m => m[1]);
  const alt = nr => { const k = kunde(nr, 'warten'); k.wartetTage = 30; return k; };
  const liste = [alt(1), alt(2), kunde(3, 'warten')];
  liste[1].gefragt = { zeit: new Date().toISOString(), von: 'Tobias' };
  const html = ansicht('tab=muster&mpumschlag=fragen', liste);
  assert.deepEqual(reihe(html), ['order1']);
  assert.match(html, /Kunde fragen fällig<span class="c">1<\/span>/);
  // Niemand faellig: der Chip zaehlt 0, der Direktlink zeigt den Leersatz.
  assert.match(ansicht('tab=muster', [kunde(3, 'warten')]), /Kunde fragen fällig<span class="c">0<\/span>/);
  assert.match(ansicht('tab=muster&mpumschlag=fragen', [kunde(3, 'warten')]), /muss gerade kein Kunde gefragt werden/);
});

test('Kopfzeile nennt die fehlenden Muster mit Lieferant (26.11.)', () => {
  const kopf = html => html.match(/<summary class="mp-kopf">([\s\S]*?)<\/summary>/)[1];
  const k = kunde(1, 'warten');
  const m = k.muster[0];
  k.muster = [{ ...m, lieferant: 'Lieferant A' }, { ...m, lineItemId: 'l2', etikett: { serie: 'Test', farbe: 'Grau' }, stand: 'offen' },
    { ...m, lineItemId: 'l3', stand: 'da' }, { ...m, lineItemId: 'l4', stand: 'lager' }, { ...m, lineItemId: 'l5', stand: 'bestellt', abgehakt: { zeit: 'x' } }];
  assert.match(kopf(ansicht('tab=muster', [k])), /<span class="small mp-fehlt-liste">Fehlt: Test Sand – Lieferant A; Test Grau<\/span>/);
  k.muster = [1, 2, 3, 4, 5].map(n => ({ ...m, lineItemId: `x${n}` }));
  assert.match(kopf(ansicht('tab=muster', [k])), /Fehlt: Test Sand · Test Sand · Test Sand · \+2 weitere/);
  assert.doesNotMatch(ansicht('tab=muster', [kunde(2, 'packen')].map(u => ({ ...u, muster: [{ ...u.muster[0], stand: 'da' }] }))), /mp-fehlt-liste/);
});

test('Reiner Direktversand steht im Reiter "Vom Hersteller", nicht unter "Zu klären" (26.11.)', () => {
  const direkt = { ...kunde(1, 'klaeren'), direktversand: true, nurDirekt: true };
  const liste = [direkt, kunde(2, 'klaeren'), kunde(3, 'warten')];
  const reihe = html => [...html.matchAll(/data-mp-kunde="(order\d)"/g)].map(m => m[1]);
  const alle = ansicht('tab=muster', liste);
  assert.match(alle, /Zu klären <span class="mp-filterzahl">1</);
  assert.match(alle, /Vom Hersteller <span class="mp-filterzahl">1</);
  assert.deepEqual(reihe(alle), ['order2', 'order3', 'order1']);
  assert.deepEqual(reihe(ansicht('tab=muster&mpbereich=klaeren', liste)), ['order2']);
  const h = ansicht('tab=muster&mpbereich=direkt', liste);
  assert.deepEqual(reihe(h), ['order1']);
  assert.match(h, /kommt vom Hersteller/);
  assert.deepEqual(reihe(ansicht('tab=muster&umschlag=order1', liste)), ['order1']);
});

test('Vom Hersteller: Direktmuster seit mehr als 7 Tagen ohne Versandmeldung zeigt gelb "beim Hersteller nachfragen" (07.12.2026)', () => {
  const direkt = (nr, tage, extra = {}) => {
    const k = { ...kunde(nr, 'klaeren'), direktversand: true, nurDirekt: true };
    k.muster = [{ ...k.muster[0], direkt: true, weg: 'hersteller_kunde', lieferant: 'Lieferant C', bestelltAm: new Date(STICHTAG.getTime() - tage * 864e5).toISOString(), ...extra }];
    return mitAmpel(k);
  };
  const h = ansicht('tab=muster&mpbereich=direkt', [direkt(1, 10), direkt(2, 3), direkt(3, 12, { herstellerVersand: 'verschickt' })]);
  const karte = nr => h.split('data-mp-kunde=').find(t => t.startsWith(`"order${nr}"`)) || '';
  assert.match(karte(1), /ampel-gelb[^>]*>.*Seit 10 Tagen ohne Versandmeldung/);
  assert.match(karte(1), /Beim Hersteller nachfragen: Test Sand – Lieferant C/);
  assert.doesNotMatch(karte(2), /Versandmeldung|nachfragen/, '3 Tage: noch nichts');
  assert.doesNotMatch(karte(3), /ohne Versandmeldung/, 'Haken gesetzt: kein Hinweis');
  assert.doesNotMatch(h, /ampel-rot/, 'nie rot');
});

test('Ueberfaelliger Umschlag traegt je Lieferant den Knopf "nachhaken" (27.11.)', () => {
  const k = kunde(1, 'warten');
  const rot = { ...k.muster[0], lieferantId: 'A', lieferant: 'Lieferant A', ampel: { stufe: 'rot', grund: 'ueberfaellig', wort: 'Überfällig', titel: '' } };
  k.muster = [rot, { ...rot, lineItemId: 'l2' }, { ...rot, lineItemId: 'l3', lieferantId: 'B', lieferant: 'Lieferant B' }];
  const html = ansicht('tab=muster', [k]);
  assert.deepEqual([...html.matchAll(/data-mp-nachhaken="([^"]+)">([^<]+)</g)].map(x => [x[1], x[2]]), [['A', 'Bei Lieferant A nachhaken…'], ['B', 'Bei Lieferant B nachhaken…']]);
  assert.doesNotMatch(ansicht('tab=muster', [kunde(2, 'warten')]), /data-mp-nachhaken/);
});

test('Umschlag-Chips sind eingeklappt und gehen nur bei aktivem Filter auf (06.12.2026)', () => {
  const liste = [kunde(1, 'packen'), kunde(2, 'klaeren')];
  assert.match(ansicht('tab=muster', liste), /<details class="mp-umschlagwahl"><summary>Umschlag filtern<\/summary><nav class="chips chips-zeile mp-umschlagfilter"/);
  assert.match(ansicht('tab=muster&mpumschlag=vorbereiten', liste), /<details class="mp-umschlagwahl" open><summary>Umschlag filtern · noch vorbereiten<\/summary>/);
  assert.match(ansicht('tab=muster', liste), /<nav class="chips-zeile mp-modus no-print"[\s\S]*class="mp-reiter mp-reiter-aktiv"[^>]*>Bestellung packen</, 'Reiter statt Knoepfe');
});

test('Sammelleiste: fertig eingelegte Umschlaege gemeinsam waehlen, drucken und mit einer Rueckfrage bestaetigen (09.12.2026)', () => {
  const fertig = nr => { const k = kunde(nr, 'packen'); k.muster = k.muster.map(m => ({ ...m, abgehakt: true, stand: 'da' })); k.gedruckt = { zeit: '2026-12-09T08:00:00Z' }; return k; };
  const offen = kunde(3, 'packen');
  const teil = { ...fertig(4), restumfangPruefen: true };
  const direkt = { ...fertig(5), direktversand: true };
  const html = ansicht('tab=muster', [fertig(1), fertig(2), offen, teil, direkt, kunde(6, 'warten')]);
  assert.match(html, /Fertig eingelegt · 2 Umschläge/);
  assert.deepEqual([...html.matchAll(/data-mp-sammel-wahl="(order\d)" checked/g)].map(m => m[1]), ['order1', 'order2'], 'nur vollstaendig eingelegte, ohne Restumfang und Direktversand');
  assert.match(html, /data-mp-sammel-druck>Adressaufkleber drucken \(2\)</);
  assert.match(html, /data-mp-sammel-frage>Diese 2 Umschläge sind verschickt…</);
  assert.doesNotMatch(html, /data-mp-sammel-ja/, 'gebucht wird erst nach der Rueckfrage');
  assert.match(html, /Marke: bis \d cm und/, 'ohne Messung die Faustregel des Tages, nie geschaetzt');
  assert.match(html, /Umschlag gepackt – verschicken…/, 'der Einzelknopf bleibt');
  assert.doesNotMatch(ansicht('tab=muster', [offen, kunde(6, 'warten')]), /mp-sammel"/, 'ohne fertigen Umschlag keine Leiste');
  assert.doesNotMatch(ansicht('tab=muster&mpbereich=klaeren', [fertig(1)]), /mp-sammel"/, 'nur in Alle offenen und Packbereit');
  const gemessen = fertig(7);
  gemessen.grossbrief = { kontext: 'x', version: 1, messung: { gramm: '200', dickeMm: '15', laengeMm: '320', breiteMm: '230' } };
  assert.match(markeText(gemessen), /^Marke: Großbrief \d,\d\d €$/);
  assert.match(ansicht('tab=muster', [gemessen]), /Marke: Großbrief[^<]*<\/span><\/li>[\s\S]*data-mp-grossbrief="order7">Wiegen und messen…/);
});

test('Menue-Zahl Packstation zaehlt packbereite und selbst zu schneidende Umschlaege, nicht alle offenen (Paket CC-ROLLEN-BAU, 23.12.2026)', () => {
  // Wie im Test des Rollen-Berichts: 3 offen (zu klaeren, wartet), 0 packbereit - im Menue stand 3.
  kunden.musterPacken = { verfuegbar: true, kunden: [], offen: 3, zahlen: { packen: 0, schneiden: 0, klaeren: 2, warten: 1 } };
  assert.equal(musterPackenOffen(), 0);
  kunden.musterPacken = { verfuegbar: true, kunden: [], offen: 3, zahlen: { packen: 2, klaeren: 1 } };
  assert.equal(musterPackenOffen(), 2);
  // Restposten-Muster schneiden wir selbst (Inhaber 01.12.2026) - das ist Arbeit am Packplatz und zaehlt mit.
  kunden.musterPacken = { verfuegbar: true, kunden: [], offen: 4, zahlen: { packen: 0, schneiden: 4 } };
  assert.equal(musterPackenOffen(), 4, 'nur zu schneiden: nicht 0');
  kunden.musterPacken = { verfuegbar: true, kunden: [], offen: 9, zahlen: { packen: 3, schneiden: 4, klaeren: 2 } };
  assert.equal(musterPackenOffen(), 7);
  kunden.musterPacken = { verfuegbar: true, kunden: [], offen: 5, zahlen: { packen: 1, schneiden: 1, lager: 2, warten: 3 } };
  assert.equal(musterPackenOffen(), 4, 'Muster im eigenen Lager zaehlen mit (Inhaber 15.12.2026)');
  kunden.musterPacken = { verfuegbar: false };
  assert.equal(musterPackenOffen(), 0, 'nicht geladen: keine Zahl');
});
