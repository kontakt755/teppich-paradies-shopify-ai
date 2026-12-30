/*
 * Verlegeservice fuer Rollenware: eine Quelle fuer die Zahlen, klare Grenzen
 * fuer die Aussagen.
 *
 * Anlass (2026-09-11):
 * - Dieselben Preise und Schwellen standen an mehreren Stellen von Hand und
 *   widersprachen sich: "ab 649 EUR ... im Umkreis von 15 km", "diese Kosten
 *   gelten unabhaengig vom Warenwert", "ab 649 EUR: alles inklusive - feste
 *   Verlegung". Richtig ist: lose Verlegung inklusive, Fixierung und
 *   Verklebung immer als Zusatz.
 * - /pages/liefer-verlegeservice zeigte live die B2B-Gewerbeseite, weil ihr
 *   Template fehlte und Shopify still auf page.json zurueckfiel.
 * - Der kostenlose Service gilt nur fuer Rollenware. Klickvinyl & Co. duerfen
 *   ihn weder auf der Produktseite noch auf ihren Verlegeseiten zugesagt
 *   bekommen.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const WURZEL = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const lesen = (...teile) => readFileSync(path.join(WURZEL, ...teile), 'utf8');
const vorlage = (name) => {
  const roh = lesen('templates', `${name}.json`);
  return JSON.parse(roh.slice(roh.indexOf('{')));
};

const GRUPPE = JSON.parse(lesen('config', 'settings_schema.json')).find((g) => g.name === 'TP Verlegeservice');
const standard = (id) => GRUPPE?.settings.find((s) => s.id === id)?.default;

/** Liquid ohne Kommentare, doc-Bloecke und CSS-Kommentare. */
const ohneKommentare = (code) => code
  .replace(/{%-?\s*(comment|doc)\s*-?%}[\s\S]*?{%-?\s*end\1\s*-?%}/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*#.*$/gm, '');

const ohneSchema = (code) => code.replace(/{%-?\s*schema\s*-?%}[\s\S]*?{%-?\s*endschema\s*-?%}/g, '');

/** Aktionspreis-Regel des Inhabers, Wortlaut wie in sections/tp-verlegeservice.liquid. */
const AKTION_SATZ = 'Den kostenlosen Vor-Ort-Liefer- und Verlegeservice gibt es nur zum regulären Preis und bei Restrollen.';

const SERVICE_DATEIEN = [
  ['sections', 'tp-verlegeservice.liquid'],
  ['sections', 'tp-verlegeservice-kontakt.liquid'],
  ['sections', 'teppichboden-verlegen.liquid'],
  ['snippets', 'tp-verlegeservice-stufen.liquid'],
  ['blocks', 'tp-verlegeservice-hinweis.liquid'],
];

test('Schwelle, Zonen und Preise stehen zentral in den Theme-Einstellungen', () => {
  // Stand: Vorgabe des Inhabers vom 2026-09-12 - kostenlos nur ab 649 EUR bis
  // 15 km; sonst Lieferung/Anfahrt 39/49/69 EUR und lose Verlegung 8,95 EUR/m2
  // mit 129 EUR Mindestpauschale je Auftrag.
  //
  // Aenderung gegenueber dem 2026-09-11: die lose Verlegung stand mit
  // 4,95 EUR/m2 und 49 EUR Mindestbetrag da - beides deckte den Aufwand einer
  // Anfahrt nicht. Die Komplettpreise unter der Schwelle sind um denselben
  // Betrag mitgezogen, damit die Staffel (je +1,00 EUR ueber der losen
  // Verlegung) erhalten bleibt: sonst kostete Verlegeband so viel wie die
  // Fluessigfixierung.
  assert.ok(GRUPPE, 'Gruppe "TP Verlegeservice" fehlt in config/settings_schema.json.');
  assert.equal(standard('tp_vs_schwelle'), 649);
  assert.equal(standard('tp_vs_radius_basis'), 15);
  assert.equal(standard('tp_vs_radius_mitte'), 30);
  assert.equal(standard('tp_vs_radius_premium'), 50);
  assert.equal(standard('tp_vs_anfahrt_nah'), '39 €');
  assert.equal(standard('tp_vs_anfahrt_mitte'), '49 €');
  assert.equal(standard('tp_vs_anfahrt_fern'), '69 €');
  assert.equal(standard('tp_vs_lose'), '8,95 €/m²');
  assert.equal(standard('tp_vs_lose_mindest'), '129 €');
  assert.equal(standard('tp_vs_band_basis'), '9,95 €/m²');
  assert.equal(standard('tp_vs_fluessig_basis'), '10,95 €/m²');
  assert.equal(standard('tp_vs_kleber_basis'), '11,95 €/m²');
  assert.equal(standard('tp_vs_band_premium'), 'ca. 25 € pro Raum');
  assert.equal(standard('tp_vs_fluessig_premium'), '3,95 €/m²');
  assert.equal(standard('tp_vs_kleber_premium'), '4,95 €/m²');
  assert.ok(standard('tp_vs_lieferung_hinweis').includes('ebenerdige'),
    'Der Hinweis zur ebenerdigen Anlieferung fehlt - sonst gilt der Lieferpreis auch fuer die dritte Etage.');
});

test('unter der Schwelle kostet jede Fixierung mehr als die lose Verlegung', () => {
  // 2026-09-12: die lose Verlegung stieg von 4,95 auf 8,95 EUR/m2. Waeren die
  // Komplettpreise stehen geblieben, haette Verlegeband (8,95) genauso viel
  // gekostet wie die lose Verlegung ohne Fixierung - und die Seite haette wie
  // ein Tippfehler ausgesehen.
  const zahl = (id) => Number(standard(id).replace(/[^\d,]/g, '').replace(',', '.'));
  const lose = zahl('tp_vs_lose');
  const staffel = ['tp_vs_band_basis', 'tp_vs_fluessig_basis', 'tp_vs_kleber_basis'].map(zahl);
  assert.ok(staffel[0] > lose, `Verlegeband (${staffel[0]}) kostet nicht mehr als die lose Verlegung (${lose}).`);
  assert.deepEqual(staffel, [...staffel].sort((a, b) => a - b),
    'Band, Fluessigfixierung und Verklebung muessen in dieser Reihenfolge teurer werden.');
  assert.equal(new Set(staffel).size, staffel.length, 'Zwei Verlegearten kosten gleich viel.');
});

test('ausserhalb der kostenlosen Zone gilt die lose Verlegung auch ab der Schwelle', () => {
  // Vorgabe des Inhabers (2026-09-12): Warenwert UND Entfernung, nicht oder.
  // Ohne den Nachsatz lasen Kunden aus 40 km "ich zahle nur die Anfahrt".
  const zonen = ohneKommentare(lesen('sections', 'tp-verlegegebiet.liquid'))
    .match(/<ul class="tp-vg__stufen tp-vg__stufen--zonen"[\s\S]*?<\/ul>/)[0]
    .split('<li')
    .slice(2, 4);
  for (const zone of zonen) {
    assert.match(zone, /auch ab \{\{ settings\.tp_vs_schwelle \}\}/,
      'Eine Zone jenseits der kostenlosen nennt die Bedingung nicht.');
  }
  assert.match(lesen('assets', 'tp-verlegegebiet.js'), /auch ab ' \+ s\.schwelle/,
    'Die Ortspruefung nennt die Bedingung nicht.');
  const karte = ohneKommentare(lesen('snippets', 'tp-verlegeservice-stufen.liquid'));
  assert.match(karte, /Beides muss zusammentreffen/, 'Die Karte ab der Schwelle nennt die Und-Bedingung nicht.');
});

test('ein Begriff fuer die Schwelle: nirgends im Theme "ab 649 EUR Warenwert"', () => {
  // Zur Schwelle zaehlt nur die Ware aus tp-vs-ware ohne Aktion (29.12.2026).
  const funde = alleSaetze()
    .filter(({ satz }) => /Warenwert/.test(satz) && /649|schwelle/i.test(satz))
    .map(({ satz, herkunft }) => `${herkunft}: ${satz}`);
  assert.deepEqual(funde, []);
  assert.doesNotMatch(lesen('assets', 'tp-verlegegebiet.js'), /Warenwert/);
});

test('die Kurzform sagt, dass die Schwelle der Einkaufswert ist, kein Preis der Verlegung', () => {
  for (const [datei, form] of [
    ['blocks/tp-rollware-rechner.liquid', /: ab \{\{ settings\.tp_vs_schwelle \}\}&nbsp;€ Einkaufswert Lieferung/],
    ['blocks/tp-verlegeservice-hinweis.liquid', /<dt>Ab \{\{ vsh_schwelle \}\}&nbsp;€ Einkaufswert<\/dt>/],
    ['snippets/tp-verlegeservice-stufen.liquid', /titel">Ab \{\{ vss_schwelle \}\}&nbsp;€ Einkaufswert</],
  ]) assert.match(lesen(...datei.split('/')), form, datei);
});

test('keine Datei des Service schreibt eine Zahl selbst hin', () => {
  // Sonst aendert jemand den Preis in den Einstellungen, und eine Kopie im
  // Code bleibt stehen - genau so sind die Widersprueche entstanden.
  for (const teile of SERVICE_DATEIEN) {
    const code = ohneSchema(ohneKommentare(lesen(...teile)));
    const datei = teile.join('/');
    assert.doesNotMatch(code, /\b\d+(,\d{2})?\s*(€|&nbsp;€)/, `${datei} nennt einen Preis im Code.`);
    assert.doesNotMatch(code, /\b649\b/, `${datei} nennt die Schwelle im Code.`);
    assert.doesNotMatch(code, /\b(15|30|50)\s*(km|&nbsp;km)\b/, `${datei} nennt einen Radius im Code.`);
  }
});

/** Alle Texte des Themes, in Saetze zerlegt, samt Herkunft. */
function alleSaetze() {
  const saetze = [];
  const zerlegen = (text, herkunft) => {
    for (const satz of text.replace(/<[^>]+>/g, ' ').split(/[.;!?](?=\s|$)|\n/)) {
      if (satz.trim()) saetze.push({ satz: satz.trim(), herkunft });
    }
  };
  const werte = (wert, herkunft) => {
    if (typeof wert === 'string') zerlegen(wert, herkunft);
    else if (wert && typeof wert === 'object') for (const kind of Object.values(wert)) werte(kind, herkunft);
  };
  for (const datei of readdirSync(path.join(WURZEL, 'templates')).filter((d) => d.endsWith('.json'))) {
    werte(vorlage(datei.replace(/\.json$/, '')), `templates/${datei}`);
  }
  for (const ordner of ['sections', 'snippets', 'blocks']) {
    for (const datei of readdirSync(path.join(WURZEL, ordner)).filter((d) => d.endsWith('.liquid'))) {
      zerlegen(ohneKommentare(lesen(ordner, datei)), `${ordner}/${datei}`);
    }
  }
  return saetze;
}

test('nirgends "kostenlose Verlegung", "alles inklusive" oder feste Verlegung ohne Aufpreis', () => {
  const funde = alleSaetze().filter(({ satz }) =>
    /kostenlose Verlegung/i.test(satz)
    || /alles inklusive/i.test(satz)
    || (/feste Verlegung/i.test(satz) && !/Aufpreis/i.test(satz)));
  assert.deepEqual(
    funde.map(({ satz, herkunft }) => `${herkunft}: ${satz}`),
    [],
    'Diese Saetze versprechen eine Verklebung oder einen Service, der nicht inklusive ist.',
  );
});

test('kostenlos steht nur zusammen mit Schwelle und erster Zone', () => {
  // "Lieferung und lose Verlegung kostenlos" ohne Bedingung waere die falsche
  // Zusage an Kunden unter 649 EUR oder aus 30 km Entfernung.
  for (const teile of SERVICE_DATEIEN) {
    const code = ohneSchema(ohneKommentare(lesen(...teile)));
    // Ausnahme seit 2026-09-20: der Aktionshinweis. "Kostenlose Lieferung bis
    // Bordsteinkante" ist eine andere Zusage als die kostenlose Verlegung und gilt
    // ohne Zone; dieselbe Zeile schliesst den kostenlosen Vor-Ort-Service gerade aus.
    // Seit 2026-11-06 (Rundgang, P04) steht der Ausschluss auch als eigener
    // Absatz: er schraenkt die Zusage ein und verspricht selbst nichts.
    const nurAusschluss = (z) => z.trim().replace(/<[^>]+>/g, '') === AKTION_SATZ;
    const pruefbar = (z) => /kostenlos/i.test(z) && !/tp-vs-gratis/.test(z) && !/Bordsteinkante.*nur zum regulären Preis/.test(z)
      && !nurAusschluss(z);
    for (const zeile of code.split('\n').filter(pruefbar)) {
      assert.match(zeile, /tp_vs_radius_basis|vs_nah|vss_nah|vsh_nah|kostenlose Zone/,
        `${teile.join('/')}: "kostenlos" ohne die erste Zone: ${zeile.trim()}`);
    }
  }
});

test('wo die kostenlose Verlegung zugesagt wird, steht der Aktionsausschluss genau einmal (Rundgang 06.11., P04)', () => {
  const zaehle = (text, such) => text.split(such).length - 1;
  const ausschluss = /nur zum regulären Preis/gi;
  // Teppichboden-Seite: Karten mit Hinweis, Liefergebiet mit Hinweis (Standard an).
  assert.match(lesen('sections', 'teppichboden-verlegen.liquid'), /render 'tp-verlegeservice-stufen', aktionshinweis: true/);
  const stufen = ohneKommentare(lesen('snippets', 'tp-verlegeservice-stufen.liquid'));
  assert.equal(zaehle(stufen, AKTION_SATZ), 1, 'Stufen-Karten ohne Aktionsausschluss');
  assert.match(stufen, /{%-?\s*if aktionshinweis\s*-?%}/, 'Der Satz in den Karten haengt nicht am Parameter.');
  const gebiet = ohneSchema(ohneKommentare(lesen('sections', 'tp-verlegegebiet.liquid')));
  assert.equal(zaehle(gebiet, AKTION_SATZ), 1, 'Liefergebiet: kostenlose Stufe ohne Aktionsausschluss');
  // Serviceseite: der Kasten oben hat den Satz schon, Karten und Liefergebiet nicht noch einmal.
  assert.doesNotMatch(lesen('sections', 'tp-verlegeservice.liquid'), /render 'tp-verlegeservice-stufen'[^%]*aktionshinweis/);
  const gebietDort = Object.values(vorlage('page.verlegeservice').sections).find((x) => x.type === 'tp-verlegegebiet');
  assert.equal(gebietDort?.settings?.aktionshinweis, false, '/pages/liefer-verlegeservice zeigt den Satz doppelt.');
  // Vinyl-Rollenware-Karte.
  const vinyl = ohneKommentare(lesen('sections', 'vinylboden-verlegen.liquid'));
  assert.equal((vinyl.match(ausschluss) || []).length, 1, 'Vinyl-Rollenware ohne Aktionsausschluss');
  // Startseite: Service-Text und FAQ.
  const start = vorlage('index');
  assert.match(start.sections.tp_zwei_wege_home.settings.service_text, ausschluss);
  const faq = JSON.stringify(start.sections.tp_start_faq);
  assert.equal((faq.match(ausschluss) || []).length, 1, 'Startseiten-FAQ ohne Aktionsausschluss');
  assert.doesNotMatch(faq, /Stand: Oktober 2026/);
});

test('der Aktionshinweis steht unter dem Preis, nur bei Berechtigung UND aktiver Aktion (D2)', () => {
  const block = lesen('blocks', 'tp-verlegeservice-hinweis.liquid');
  assert.match(block, /render 'tp-aktion-aktiv'/, 'Die Aktion wird nicht ueber das gemeinsame Snippet gefragt.');
  const gilt = block.search(/{%-?\s*if vsh_gilt == 'ja'\s*-?%}/);
  const aktion = block.search(/{%-?\s*if vsh_aktion == 'ja'\s*-?%}/);
  const sonst = block.indexOf('{%- else -%}', aktion);
  assert.ok(gilt > -1 && aktion > gilt, 'Die Aktionsabfrage liegt nicht innerhalb der Berechtigung.');
  // Im Aktionszweig weder Kostenlos-Versprechen noch doppelter Hinweis.
  assert.doesNotMatch(block.slice(aktion, sonst), /vsh_schwelle|vsh_nah|Bordsteinkante/);
  const preis = lesen('snippets', 'tp-aktion-bedingung.liquid');
  assert.match(lesen('blocks', 'price_custom.liquid'), /render 'tp-aktion-bedingung'/, 'Der Preisblock der Produktseite zeigt die Bedingung nicht.');
  const bedingung = preis.indexOf('Verlegeservice nur zum regulären Preis');
  assert.ok(bedingung > -1, 'Die Aktionsbedingung fehlt unter dem Preis.');
  const davor = preis.slice(0, bedingung);
  assert.match(davor, /render 'tp-aktion-aktiv'/, 'Die Bedingung fragt die befristete Aktion nicht ab.');
  assert.match(davor, /render 'tp-vs-berechtigt'/, 'Die Bedingung fragt die Service-Berechtigung nicht ab.');
});

test('der Produkthinweis erscheint nur bei Rollenware der freigegebenen Typen', () => {
  const pruefung = lesen('snippets', 'tp-vs-berechtigt.liquid');
  assert.match(pruefung, /product\.template_suffix == 'rolle'/, 'Die Pruefung auf Rollenware fehlt.');
  assert.match(pruefung, /settings\.tp_vs_produkttypen/, 'Die Freigabe nach Produkttyp fehlt.');
  assert.match(pruefung, /product\.type/);
  const block = lesen('blocks', 'tp-verlegeservice-hinweis.liquid');
  assert.match(block, /render 'tp-vs-berechtigt'/, 'Der Hinweis prueft nicht ueber das gemeinsame Snippet.');
  assert.match(block, /{%-?\s*if vsh_gilt == 'ja'\s*-?%}/, 'Der Hinweis rendert ohne Bedingung.');
  // Freigegeben (Inhaber, 2026-09-11): Teppichboden und Vinyl von der Rolle.
  // Linoleum teilt sich das Template "rolle" und bleibt draussen, bis es
  // bewusst in die Liste kommt.
  const typen = standard('tp_vs_produkttypen').split(',').map((t) => t.trim());
  assert.deepEqual(typen, ['Teppichboden', 'Vinyl von der Rolle']);
});

test('den Produkthinweis setzt nur das Rollenware-Template ein', () => {
  for (const datei of readdirSync(path.join(WURZEL, 'templates')).filter((d) => d.endsWith('.json'))) {
    const setzt = lesen('templates', datei).includes('"tp-verlegeservice-hinweis"');
    assert.equal(setzt, datei === 'product.rolle.json',
      `${datei}: der Hinweis gehoert nur auf die Rollenware-Produktseite.`);
  }
  // Seit dem Umbau des Kaufbereichs (Rollenware) steht der Hinweis nicht mehr
  // in der Detailspalte, sondern im Service-Bereich unter dem Produkt. Geprueft
  // wird deshalb die Eigenschaft, auf die es ankommt und die damals verletzt
  // war: ein Block in "blocks" ohne Eintrag in der zugehoerigen "block_order"
  // wird von Shopify still verschluckt - egal auf welcher Ebene er liegt.
  assert.ok(istVerdrahtet(vorlage('product.rolle'), 'tp-verlegeservice-hinweis'),
    'Der Block steht in blocks, aber nicht in block_order - Shopify zeigt ihn dann nicht.');
});

// Sucht den Block ueber alle Ebenen (Section > Block > Block) und verlangt,
// dass jeder Knoten auf dem Weg in der block_order seines Elternteils steht.
function istVerdrahtet(vorlageJson, blockTyp) {
  const suche = (knoten, order) => {
    for (const [schluessel, block] of Object.entries(knoten ?? {})) {
      if (!Array.isArray(order) || !order.includes(schluessel)) continue;
      if (block.type === blockTyp) return true;
      if (suche(block.blocks, block.block_order)) return true;
    }
    return false;
  };
  for (const schluessel of vorlageJson.order ?? Object.keys(vorlageJson.sections)) {
    const section = vorlageJson.sections[schluessel];
    if (!section || section.disabled) continue;
    // Statische Bloecke (product-details) stehen nicht in der block_order der
    // Section, rendern aber - ihre Kinder brauchen die Ordnung wieder.
    for (const [bs, block] of Object.entries(section.blocks ?? {})) {
      const gelistet = Array.isArray(section.block_order) && section.block_order.includes(bs);
      if (!gelistet && !block.static) continue;
      if (block.type === blockTyp) return true;
      if (suche(block.blocks, block.block_order)) return true;
    }
  }
  return false;
}

test('/pages/liefer-verlegeservice hat ein eigenes Template statt der B2B-Rueckfallseite', () => {
  assert.ok(existsSync(path.join(WURZEL, 'templates', 'page.verlegeservice.json')),
    'Ohne page.verlegeservice.json rendert Shopify still page.json - die B2B-Seite.');
  const seite = vorlage('page.verlegeservice');
  const sichtbar = seite.order.filter((schluessel) => !seite.sections[schluessel].disabled);
  assert.equal(seite.sections[sichtbar[0]].type, 'tp-verlegeservice', 'Der Service muss oben stehen.');
  assert.equal(seite.sections.main.disabled, true,
    'Der Seitentitel waere eine zweite H1 - die steht schon im Einstieg.');
  assert.doesNotMatch(JSON.stringify(seite), /b2b/i);
  const h1 = ohneKommentare(lesen('sections', 'tp-verlegeservice.liquid')).match(/<h1\b/g) || [];
  assert.equal(h1.length, 1, 'Die Seite braucht genau eine H1.');
});

test('weiter als das Liefergebiet: Kontaktwege statt Absage, und zwar hinter der Karte', () => {
  const seite = vorlage('page.verlegeservice');
  assert.ok(seite.order.indexOf('tp_verlegeservice_kontakt') > seite.order.indexOf('tp_verlegegebiet'),
    'Der Kontakt fuer weitere Entfernungen gehoert hinter die Karte.');
  const code = lesen('sections', 'tp-verlegeservice-kontakt.liquid');
  for (const weg of ['tel:', 'mailto:', 'https://wa.me/', 'kontakt_link', 'maps/dir/?api=1']) {
    assert.ok(code.includes(weg), `Kontaktweg fehlt: ${weg}`);
  }
  // Audit 01.10.2026, Punkt 10: der Formular-Weg bleibt auf der Seite - das
  // Anfrageformular (tp-start-kontakt, Anker #tp-anfrage) steht hier selbst.
  assert.equal(seite.sections.tp_verlegeservice_kontakt.settings.kontakt_link,
    '/pages/liefer-verlegeservice#tp-anfrage');
  const formulare = Object.values(seite.sections).filter((s) => s.type === 'tp-start-kontakt' && !s.disabled);
  assert.equal(formulare.length, 1, 'Genau ein Anfrageformular auf der Serviceseite.');
  assert.equal(formulare[0].settings.anliegen, 'Boden verlegen lassen');
});

test('Serviceseiten: Anfrage-Buttons fuehren zum Formular der eigenen Seite', () => {
  const seiten = {
    'page.verlegeservice': 'liefer-verlegeservice',
    'page.teppichboden-verlegen': 'teppichboden-verlegen-lassen',
    'page.vinylboden-verlegen': 'vinylboden-verlegen',
    'page.treppenverlegung': 'treppenverlegung',
  };
  for (const [name, handle] of Object.entries(seiten)) {
    const seite = vorlage(name);
    const formulare = Object.values(seite.sections).filter((s) => s.type === 'tp-start-kontakt' && !s.disabled);
    assert.equal(formulare.length, 1, `${name}: genau ein Anfrageformular`);
    const text = JSON.stringify(seite);
    assert.doesNotMatch(text, /"\/pages\/kontakt"/, `${name}: Button zeigt noch auf /pages/kontakt`);
    assert.match(text, new RegExp(`/pages/${handle}#tp-anfrage`), `${name}: kein Sprung auf #tp-anfrage`);
  }
});

test('Kontaktdaten kommen aus dem Shop, nicht erfunden', () => {
  // Dieselben Nummern wie in Service-Links, Final-CTA und Kontaktseite.
  assert.equal(standard('tp_vs_telefon').replace(/\D/g, ''), '033015733720');
  assert.equal(standard('tp_vs_whatsapp'), '4917657931322');
  assert.equal(standard('tp_vs_email'), 'kontakt@teppich-paradies.net');
  // Seit 2026-12-06 kommen die Knoepfe aus snippets/tp-kontakt-knoepfe (Einstellung, Rueckfall dieselben Nummern).
  assert.match(lesen('blocks', 'tp-service-links.liquid'), /render 'tp-kontakt-knoepfe'/);
  const knoepfe = lesen('snippets', 'tp-kontakt-knoepfe.liquid');
  assert.match(knoepfe, /settings\.tp_vs_telefon \| strip \| default: '03301 573 37 20'/);
  assert.match(knoepfe, /settings\.tp_vs_whatsapp \| strip \| default: '4917657931322'/);
});

test('der Link "Verlegeservice" fuehrt je nach Produktart auf die passende Seite', () => {
  // Vorher ging er bei jedem Produkt auf die Gewerbeseite "Boden &
  // Malerarbeiten". Die Rollenware-Seite darf aber nur bei Rollenware mit
  // Service verlinkt sein - sonst bekommt Klickvinyl & Co. den Service ueber
  // den Link doch zugesagt.
  const code = ohneKommentare(lesen('blocks', 'tp-service-links.liquid'));
  assert.match(code, /render 'tp-vs-berechtigt', product: product/);
  const zweige = code.match(/if tp_sl_neuer_holzboden([\s\S]*?)elsif tp_sl_vs contains 'ja'([\s\S]*?)elsif product\.template_suffix == 'planken'([\s\S]*?)else([\s\S]*?)endif/);
  assert.ok(zweige, 'Die Unterscheidung nach Produktart fehlt.');
  assert.match(zweige[1], /pages\['kontakt'\]/, 'Holzboeden brauchen eine persoenliche Anfrage, keine Vinyl-Anleitung.');
  assert.match(zweige[2], /liefer-verlegeservice/);
  assert.match(zweige[3], /vinylboden-verlegen/);
  assert.doesNotMatch(zweige[4], /liefer-verlegeservice/, 'Andere Produkte duerfen nicht auf die Rollenware-Seite.');
  assert.match(code, /<a href="{{ tp_sl_verlegen_url }}">{{ tp_sl_verlegen_label }}<\/a>/);
});

test('Vinyl von der Rolle: Einstieg und Vinylseite nennen den Service, Klick- und Klebevinyl nicht', () => {
  const einstieg = vorlage('page.verlegeservice').sections.tp_verlegeservice.settings;
  assert.match(einstieg.heading, /Vinyl von der Rolle/);
  assert.equal(einstieg.produkte_link_2, 'shopify://collections/vinylboden-vinyl-von-der-rolle');
  assert.match(ohneKommentare(lesen('sections', 'tp-verlegeservice.liquid')), /section\.settings\.knopf_2/);

  // Auf der Vinylseite nur in der Karte "Vinyl-Rollenware", mit den Zahlen
  // aus den Einstellungen.
  const vinyl = ohneKommentare(lesen('sections', 'vinylboden-verlegen.liquid'));
  const karten = vinyl.split('<div class="vinylart-card">').slice(1);
  const rolle = karten.find((k) => /<h3>Vinyl-Rollenware<\/h3>/.test(k));
  assert.ok(rolle, 'Karte Vinyl-Rollenware fehlt.');
  assert.match(rolle, /settings\.tp_vs_schwelle/);
  assert.match(rolle, /settings\.tp_vs_radius_basis/);
  assert.match(rolle, /liefer-verlegeservice/);
  for (const karte of karten.filter((k) => k !== rolle)) {
    assert.doesNotMatch(karte, /liefer-verlegeservice|kostenlos|tp_vs_/, 'Klick-/Klebevinyl mit dem Rollenware-Service verbunden.');
  }
  assert.doesNotMatch(vinyl, /\b649\b|\b15\s*(km|&nbsp;km)/, 'Zahl von Hand statt aus den Einstellungen.');
});

test('die lose Verlegung steht ueberall mit Preis, wo die Anfahrt steht', () => {
  // Review 2026-09-11: "darunter 39 EUR fuer Lieferung und Anfahrt" allein liest
  // sich, als waere die lose Verlegung unter der Schwelle inklusive.
  assert.match(lesen('assets', 'tp-verlegegebiet.js'), /zoneNah[\s\S]*?losePreis\(s\)/);
  const zonen = ohneKommentare(lesen('sections', 'tp-verlegegebiet.liquid'))
    .match(/<ul class="tp-vg__stufen tp-vg__stufen--zonen"[\s\S]*?<\/ul>/)[0];
  assert.match(zonen.split('<li')[1], /tp_vs_anfahrt_nah[\s\S]*tp_vs_lose/, 'Erste Zone ohne Preis der losen Verlegung.');
  const karte = ohneKommentare(lesen('snippets', 'tp-verlegeservice-stufen.liquid'));
  assert.match(karte.slice(karte.indexOf('Weiter als'), karte.indexOf('Weiter als') + 400), /tp_vs_lose/,
    'Karte ab der Schwelle: jenseits der ersten Zone fehlt die lose Verlegung.');
});

test('der Radius steht in keiner Stufe als Zahl von Hand', () => {
  // Vorlagen und Voreinstellung schreiben [km]; die Sektion setzt die Grenze
  // ein, mit der auch die Pruefung rechnet.
  for (const name of ['page.vinylboden-verlegen', 'page.treppenverlegung']) {
    const sektion = Object.values(vorlage(name).sections).find((s) => s.type === 'tp-verlegegebiet');
    assert.doesNotMatch(JSON.stringify(sektion?.blocks ?? {}), /\b\d+\s*km\b/, `${name}: Radius von Hand statt [km].`);
  }
  const code = lesen('sections', 'tp-verlegegebiet.liquid');
  assert.doesNotMatch(code.slice(code.indexOf('"presets"')), /\b\d+\s*km\b/, 'Voreinstellung nennt den Radius von Hand.');
  assert.match(code, /replace: '\[km\]', vg_km/);
});

test('das am Telefon ausgeblendete Einstiegsbild wird dort nicht geladen', () => {
  assert.match(lesen('sections', 'tp-verlegeservice.liquid'),
    /<source media="\(max-width: 749px\)" srcset="data:image\/gif;base64,/);
});


test('Service-Einstieg bietet die bestehende schriftliche Anfrage vor dem Sortiment an', () => {
  const code = lesen('sections', 'tp-verlegeservice.liquid');
  const hero = code.slice(code.indexOf('<div class="tp-vs__aktionen">'), code.indexOf('tp-vs__vertrauen'));
  // w-111: die Anfrage ist die eine Hauptaktion (gemeinsamer Baustein der
  // Serviceseiten), die Sortimente folgen als Textlinks.
  assert.ok(hero.indexOf("render 'tp-service-hauptaktion'") < hero.indexOf('href="{{ vs_produkte }}"'));
  assert.match(hero, /render 'tp-service-hauptaktion', label: section\.settings\.anfrage_knopf, ziel: vs_anfrage/);
  assert.match(hero, /<p class="tp-vs__sortiment">[\s\S]*href="{{ vs_produkte }}"/);
  const settings = vorlage('page.verlegeservice').sections.tp_verlegeservice.settings;
  assert.equal(settings.anfrage_link, '/pages/liefer-verlegeservice#tp-anfrage');
  assert.equal(settings.anfrage_knopf, 'Aufmaß & Verlegung anfragen');
});

test('w-528: ueber der ersten Zone kostet Fixierung ab der Schwelle nie mehr als darunter', () => {
  // Inhaber 03.12.2026: weiter als die erste Zone gilt auch ab der Schwelle der
  // Komplettpreis (basis), nicht lose Verlegung plus Aufpreis.
  const code = lesen('sections', 'tp-verlegeservice.liquid');
  for (const art of ['band', 'fluessig', 'kleber']) {
    const zelle = new RegExp(`bis \\{\\{ vs_nah \\}\\}&nbsp;km</span><span class="tp-vs-zonen__wert">\\{%- render 'tp-vs-preis', wert: settings\\.tp_vs_${art}_premium -%\\}[\\s\\S]*?<li><span>darüber</span><span class="tp-vs-zonen__wert">\\{%- render 'tp-vs-preis', wert: settings\\.tp_vs_${art}_basis -%\\}`);
    assert.match(code, zelle, `${art}: Zone darueber ohne Komplettpreis`);
  }
});

// 29.12.2026: Vier Verlegeseiten meldeten Name und Adresse von liefer-verlegeservice.
test('JSON-LD Service: jede Verlegeseite nennt sich selbst, Preise nur auf der Serviceseite', async () => {
  const { Liquid } = await import('liquidjs');
  const engine = new Liquid();
  const quelle = readFileSync(path.join(WURZEL, 'sections/tp-verlegegebiet.liquid'), 'utf8');
  const teil = quelle.match(/{%- liquid\s+assign vg_lose[\s\S]*?<\/script>/)[0];
  const auszeichnung = async (handle, title) => {
    const html = await engine.parseAndRender(teil, {
      page: { handle, title, url: `/pages/${handle}` }, request: { origin: 'https://shop.example' },
      settings: { tp_vs_lose: '5,00 €/m²', tp_vs_lose_mindest: '100 €' }, vg_lat: 52.7, vg_lon: 13.2, vg_radius: 30,
    });
    return JSON.parse(html.match(/<script[^>]*>([\s\S]*)<\/script>/)[1]);
  };
  const service = await auszeichnung('liefer-verlegeservice', 'Verlegeservice');
  assert.equal(service.name, 'Liefer- und Verlegeservice für Teppichboden und Vinyl von der Rolle');
  assert.equal(service.url, 'https://shop.example/pages/liefer-verlegeservice');
  assert.equal(service.offers.length, 2);
  for (const [handle, title] of [['treppenverlegung', 'Treppen "neu" belegen'], ['vinylboden-verlegen', 'Vinylboden verlegen'], ['teppichboden-verlegen-lassen', 'Teppichboden verlegen lassen'], ['verlegung-berlin-nord', 'Verlegung Berlin-Nord']]) {
    const d = await auszeichnung(handle, title);
    assert.equal(d.name, title);
    assert.equal(d.url, `https://shop.example/pages/${handle}`);
    assert.equal(d.offers, undefined, 'keine Preise ohne Preistabelle');
  }
});
