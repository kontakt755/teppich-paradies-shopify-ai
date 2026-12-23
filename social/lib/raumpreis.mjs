/**
 * Raumpreis: Was kostet der Boden fuer den ganzen Raum, fertig lose verlegt?
 *
 * Auftrag des Benutzers (22.12.2026): Preise fuer den ganzen Raum zeigen, aber so gerechnet wie das
 * Angebot im Laden - mit Material und Grobreinigung und immer auf dem guenstigsten Weg. Kostet der
 * Boden 629 €, wird auf 649 € aufgefuellt (laengerer Zuschnitt), weil ab dort lose Verlegung und
 * erste Anfahrt entfallen, statt beides obendrauf zu berechnen.
 *
 * Gerechnet wird mit dem Lexware-Angebotsassistenten (domains/lexware/angebotsassistent) - dieselben
 * Regeln fuer Bestellmass, 649-€-Aktion und MG-010 wie im echten Angebot. Zwei Zusicherungen:
 *   1. Der gezeigte Preis liegt nie unter dem Lexware-Angebot (auf volle Euro aufgerundet).
 *   2. Gezeigt wird nur, was nach Shop- UND Lexware-Preisen der guenstigste Weg ist - sonst gibt es
 *      keinen Raumpreis (`RaumpreisFehler`).
 *
 * Lexware-Preise stehen nicht im Repository, sondern mit Datum in $TP_PRIVAT_DIR/social/lexware-preise.json
 * (Artikel MG-010, FA-010, TB-080, PVC-010, AK-010). Aelter als `preisstandTage` heisst: neu abrufen.
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { REPO, socialDir } from './pfade.mjs';

/** `einzeln`: Preis des Wegs ohne Aktion, wenn genau der guenstiger ist. */
export class RaumpreisFehler extends Error {
  constructor(text, { einzeln = null } = {}) { super(text); this.einzeln = einzeln; }
}

export const RAUMPREIS_REGELN = Object.freeze({
  preisstandTage: 35,
  // Bei Kaelte wird PVC/CV vorab angeliefert und diese Fahrt berechnet (Text von FA-010 in Lexware,
  // 15.12.2026). Ein Raumpreis ohne diese Fahrt waere zu niedrig - in diesen Monaten nur Teppichboden.
  vinylPauseMonate: [11, 12, 1, 2, 3],
});

const BODENART = { Teppichboden: 'teppichboden', 'Vinyl von der Rolle': 'pvc' };
const BELAG = '00000000-0000-4000-8000-000000000001';
const TAG = 24 * 60 * 60 * 1000;
const runden = n => Math.round((n + Number.EPSILON) * 100) / 100;

export const euroText = n => `${n.toLocaleString('de-DE', Number.isInteger(n) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
/** Quadratmeterpreis immer mit zwei Stellen - so sucht ihn die Live-Pruefung auf der Produktseite. */
const m2Text = n => `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €/m²`;
const meter = n => n.toLocaleString('de-DE', { maximumFractionDigits: 2 });
/** "4 × 5 m" */
export const raumText = r => `${meter(r.breiteM)} × ${meter(r.laengeM)} m`;

// --- Preisquellen ---------------------------------------------------------------

/** Der Angebotsassistent laeuft in Apps Script (globaler Namensraum) - hier in einem eigenen Kontext. */
let rechner = null;
function lexwareRechner() {
  if (rechner) return rechner;
  const src = path.join(REPO, 'domains', 'lexware', 'angebotsassistent', 'src');
  const kontext = vm.createContext({});
  for (const datei of ['00_konfig.js', '05_hilfen.js', '10_artikel.js', '20_textbausteine.js', '30_kalkulation.js']) {
    vm.runInContext(fs.readFileSync(path.join(src, datei), 'utf8'), kontext, { filename: datei });
  }
  rechner = kontext;
  return rechner;
}

export const lexwarePreisePfad = (dir = socialDir()) => path.join(dir, 'lexware-preise.json');

/** Lexware-Artikel mit Stand. Bricht ab, wenn der Stand fehlt oder zu alt ist - geraten wird nie. */
export function ladeLexwarePreise({ dir = socialDir(), jetzt = new Date(), regeln = RAUMPREIS_REGELN } = {}) {
  let roh;
  try { roh = JSON.parse(fs.readFileSync(lexwarePreisePfad(dir), 'utf8')); } catch { throw new RaumpreisFehler('Lexware-Preisstand fehlt (social/lexware-preise.json) – Artikel MG-010, FA-010, TB-080, PVC-010 und AK-010 abrufen'); }
  const alter = (jetzt.getTime() - Date.parse(roh.exportDate)) / TAG;
  if (!Number.isFinite(alter) || alter > regeln.preisstandTage) throw new RaumpreisFehler(`Lexware-Preisstand vom ${roh.exportDate ?? '?'} ist älter als ${regeln.preisstandTage} Tage – neu abrufen`);
  return roh;
}

const zahlAus = text => Number(/(\d+(?:\.\d{3})*(?:,\d+)?)/.exec(String(text ?? ''))?.[1]?.replace(/\./g, '').replace(',', '.'));

/** Servicepreise, wie die Verlegeseite im Shop sie nennt (Theme-Einstellungen tp_vs_*). */
export function ladeServicePreise(repo = REPO) {
  const lies = datei => JSON.parse(fs.readFileSync(path.join(repo, 'config', datei), 'utf8').replace(/^\s*\/\*[\s\S]*?\*\//, ''));
  const werte = Object.fromEntries(lies('settings_schema.json').flatMap(g => g.settings ?? []).filter(s => /^tp_vs_/.test(s.id ?? '')).map(s => [s.id, s.default]));
  const daten = lies('settings_data.json').current;
  if (daten && typeof daten === 'object') for (const k of Object.keys(werte)) if (daten[k] !== undefined) werte[k] = daten[k];
  const preise = {
    schwelle: Number(werte.tp_vs_schwelle), radiusKm: Number(werte.tp_vs_radius_basis),
    loseM2: zahlAus(werte.tp_vs_lose), loseMindest: zahlAus(werte.tp_vs_lose_mindest), anfahrt: zahlAus(werte.tp_vs_anfahrt_nah),
  };
  for (const [k, v] of Object.entries(preise)) if (!(v > 0)) throw new RaumpreisFehler(`Servicepreis „${k}“ ist in den Theme-Einstellungen nicht lesbar`);
  return preise;
}

// --- Rechnung -------------------------------------------------------------------

/**
 * @param raum {breiteM, laengeM, name}
 * @param boden {typ: 'Teppichboden'|'Vinyl von der Rolle', preisM2, rollenbreiteM, reduziert}
 * @param lexware  ladeLexwarePreise()   @param service  ladeServicePreise()
 * @returns {{preis, boden, bodenGenau, materialReinigung, zuschnitt: {breiteM, laengeM, flaeche}, aufgefuelltM, schwelle, radiusKm, stand}}
 * @throws RaumpreisFehler, wenn kein ehrlicher Raumpreis moeglich ist - mit Grund
 */
export function raumpreis({ raum, boden, lexware, service, jetzt = new Date(), regeln = RAUMPREIS_REGELN }) {
  const tp = lexwareRechner();
  const bodenart = BODENART[boden.typ];
  if (!bodenart) throw new RaumpreisFehler(`Raumpreis gibt es nur für Teppichboden und Vinyl von der Rolle, nicht für „${boden.typ}“`);
  if (bodenart === 'pvc' && regeln.vinylPauseMonate.includes(jetzt.getMonth() + 1)) throw new RaumpreisFehler('Vinyl von der Rolle wird bei Kälte vorab angeliefert und diese Fahrt berechnet – in den Wintermonaten nur Teppichboden mit Raumpreis zeigen');
  if (!(boden.preisM2 > 0) || !(boden.rollenbreiteM > 0)) throw new RaumpreisFehler('Quadratmeterpreis oder Rollenbreite fehlt');
  const aktion = tp.TP_KONFIG.aktion649;
  if (service.schwelle !== aktion.grenzeBrutto || service.radiusKm !== aktion.maxEntfernungKm) throw new RaumpreisFehler(`Shop (${service.schwelle} €, ${service.radiusKm} km) und Lexware-Regel (${aktion.grenzeBrutto} €, ${aktion.maxEntfernungKm} km) nennen verschiedene Grenzen – erst klären`);

  const netto = runden(boden.preisM2 / 1.19);
  const stamm = tp.tpArtikelstammAufbauen({ exportDate: lexware.exportDate, source: lexware.source, articles: [...lexware.articles, {
    id: BELAG, articleNumber: null, title: 'Bodenbelag laut Shop', type: 'PRODUCT', unitName: 'm²', archived: false,
    price: { leadingPrice: 'NET', netPrice: netto, grossPrice: runden(netto * 1.19), taxRate: 19 },
  }] });
  const rechne = ({ laengeM = null, ohneAktion = false } = {}) => {
    const erg = tp.tpAngebotBerechnen({
      kunde: { kundentyp: 'privat' }, baustelle: { entfernungKm: aktion.maxEntfernungKm }, fahrten: { anzahl: 1 },
      untergrundOhneArbeiten: true, keineSockelleisten: true, ...(ohneAktion ? { aktion649: 'aus' } : {}),
      raeume: [{ name: 'Raum', bodenart, laengeM: raum.laengeM, breiteM: raum.breiteM, rollenbreiteM: boden.rollenbreiteM, bestellLaengeM: laengeM, verlegeart: 'lose', fixierung: 'nein', belag: { ref: { id: BELAG } } }],
    }, stamm);
    const problem = erg.meldungen.find(m => m.stufe === 'fehler' || m.stufe === 'konflikt');
    if (problem) throw new RaumpreisFehler(problem.text);
    return erg;
  };

  // Der Shop rechnet Quadratmeterpreis x Zuschnitt; das ist der Betrag, den der Kunde im Warenkorb sieht.
  const shopBoden = erg => runden(erg.raeume[0].bestellung.flaeche * boden.preisM2);
  const genau = rechne();
  // Gegenrechnung ohne Aktion, einmal nach Lexware und einmal nach der Verlegeseite im Shop.
  const einzeln = Math.min(
    rechne({ ohneAktion: true }).summen.brutto,
    shopBoden(genau) + Math.max(service.loseMindest, raum.breiteM * raum.laengeM * service.loseM2) + service.anfahrt,
  );
  // Kein eigener Raumpreis, aber der einzelne Weg zaehlt beim Vergleich mit den anderen Breiten der Farbe.
  if (boden.reduziert) throw new RaumpreisFehler('Reduzierte Ware zählt nicht für die Verlege-Aktion – kein Raumpreis', { einzeln });
  const noetigM = genau.raeume[0].bestellung.bahnen[0].laengeM;
  let erg = genau; let laengeCm = Math.round(noetigM * 100);
  if (!erg.aktion.gilt || shopBoden(erg) < service.schwelle) {
    // Auffuellen: so viel laenger zuschneiden, dass die Schwelle im Shop und in Lexware erreicht ist.
    laengeCm = Math.max(laengeCm, Math.ceil((service.schwelle / boden.preisM2 / boden.rollenbreiteM) * 100 - 1e-6));
    erg = rechne({ laengeM: laengeCm / 100 });
    while (!erg.aktion.gilt || shopBoden(erg) < service.schwelle) { laengeCm += 1; erg = rechne({ laengeM: laengeCm / 100 }); }
  }

  const mg = erg.positionen.find(p => p.artikel.nr === 'MG-010');
  if (!mg) throw new RaumpreisFehler('Material und Grobreinigung (MG-010) fehlt in der Rechnung');
  const materialReinigung = runden(mg.preisNetto * 1.19);
  const preis = Math.ceil(Math.max(shopBoden(erg) + materialReinigung, erg.summen.brutto) - 1e-9);

  if (einzeln < preis) throw new RaumpreisFehler(`Für ${raumText(raum)} ist Boden plus einzeln berechnete Verlegung günstiger (${euroText(runden(einzeln))} statt ${euroText(preis)}) – größeren Raum oder anderen Boden zeigen`, { einzeln });

  const zuschnitt = erg.raeume[0].bestellung;
  return {
    preis, einzeln: runden(einzeln), boden: shopBoden(erg), bodenGenau: shopBoden(genau), materialReinigung,
    zuschnitt: { breiteM: zuschnitt.bahnen[0].breiteM, laengeM: zuschnitt.bahnen[0].laengeM, flaeche: zuschnitt.flaeche },
    aufgefuelltM: runden(laengeCm / 100 - noetigM), schwelle: service.schwelle, radiusKm: service.radiusKm, stand: lexware.exportDate,
  };
}

/**
 * Dieselbe Farbe gibt es oft in 4 und 5 m Breite. Gezeigt wird die guenstigste Rolle - und nur, wenn
 * keine andere Breite mit einzeln berechneter Verlegung darunter liegt (Gerbera, 4 x 6 m: 5-m-Rolle
 * aufgefuellt 721 €, 4-m-Rolle mit einzelner Verlegung rund 656 €).
 * @param boeden [{id, typ, preisM2, rollenbreiteM, reduziert}]
 */
export function guenstigsterRaumpreis({ boeden, ...rest }) {
  const fehler = []; const einzeln = []; let beste = null;
  for (const boden of boeden) {
    try {
      const ergebnis = raumpreis({ ...rest, boden });
      einzeln.push(ergebnis.einzeln);
      if (!beste || ergebnis.preis < beste.ergebnis.preis) beste = { boden, ergebnis };
    } catch (e) {
      if (!(e instanceof RaumpreisFehler)) throw e;
      fehler.push(e);
      if (e.einzeln) einzeln.push(e.einzeln);
    }
  }
  if (!beste) throw fehler.find(e => e.einzeln) ?? fehler[0] ?? new RaumpreisFehler('Keine bestellbare Rollenbreite');
  const guenstigster = Math.min(...einzeln);
  if (guenstigster < beste.ergebnis.preis) throw new RaumpreisFehler(`Eine andere Rollenbreite derselben Farbe ist mit einzeln berechneter Verlegung günstiger (${euroText(runden(guenstigster))} statt ${euroText(beste.ergebnis.preis)}) – größeren Raum oder anderen Boden zeigen`, { einzeln: guenstigster });
  return beste;
}

// --- Shop-Produkt -----------------------------------------------------------------

/** Rollenbreite einer Variante aus ihrem Namen ("Sand (8211) / 400 cm"). */
export function rollenbreite(variante) {
  const cm = Number(/(\d{3})\s?cm/.exec(variante?.title ?? '')?.[1]);
  return cm > 0 ? cm / 100 : null;
}

/** Farbe einer Variante, null ohne Farboption - gilt fuer den Produktfeed und fuer /products/<handle>.js. */
export function farbeVon(produkt, variante) {
  const i = (produkt?.options ?? []).findIndex(o => /^(farbe|dekor|design)$/i.test(o?.name ?? ''));
  return i < 0 ? null : variante[`option${produkt.options[i].position ?? i + 1}`] ?? null;
}

/**
 * Boden-Angaben aller jetzt bestellbaren Breiten einer Farbe aus /products/<handle>.js, Preise in Cent.
 * Immer ueber die Farbe, nicht ueber gemerkte Varianten: kommt eine guenstigere Breite wieder herein, zaehlt sie mit.
 */
export function boedenAusProdukt(produkt, farbe) {
  const boeden = (produkt?.variants ?? []).filter(v => v.available && farbeVon(produkt, v) === farbe)
    .map(v => ({ id: String(v.id), typ: produkt.type, preisM2: v.price / 100, rollenbreiteM: rollenbreite(v), reduziert: Number(v.compare_at_price) > Number(v.price) }));
  if (!boeden.length) throw new RaumpreisFehler('Die gezeigte Farbe ist im Shop nicht mehr bestellbar');
  return boeden;
}

/** Raum aus "4x5", "4,00 x 5,50" -> {breiteM, laengeM}. */
export function leseRaum(text, name = null) {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(?:m)?\s*$/i.exec(String(text ?? ''));
  const [breiteM, laengeM] = m ? [m[1], m[2]].map(z => Number(z.replace(',', '.'))) : [];
  if (!(breiteM >= 1 && laengeM >= 1 && breiteM <= 20 && laengeM <= 20)) throw new RaumpreisFehler('Raum bitte in Metern angeben, z. B. --raum 4x5');
  return { breiteM, laengeM, name };
}

/** Was im Bild steht. Kein "kostenlos" und kein "alles inklusive": Altbelag, Leisten und Fixierung kommen extra. */
export function raumpreisBild({ raum, ergebnis, bild, titel, typ, preisM2, jetzt = new Date() }) {
  return {
    bild, kicker: [raum.name, raumText(raum)].filter(Boolean).join(' '), raumpreis: euroText(ergebnis.preis),
    leistung: ['Boden mit loser Verlegung', '1. Anfahrt, Kleinmaterial und Grobreinigung'],
    titel, zeile: typ, preis: m2Text(preisM2),
    fuss: `Inkl. MwSt., bis ${ergebnis.radiusKm} km um Oranienburg, für Privatkunden, ab ${ergebnis.schwelle} € Warenwert. Zuschnitt ${raumText(ergebnis.zuschnitt).replace(/ /g, '\u00a0')}. Altbelag, Untergrund, Leisten und Fixierung nach Bedarf extra. Stand ${jetzt.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}`,
  };
}

/** Bildunterschrift: derselbe Preis mit Rechenweg, damit im Laden niemand nachfragen muss. */
export function raumpreisText({ raum, ergebnis, titel, preisM2 }) {
  const auffuellen = ergebnis.aufgefuelltM > 0
    ? ` Für den Raum allein würde Boden für ${euroText(ergebnis.bodenGenau)} reichen. Mit ${Math.round(ergebnis.aufgefuelltM * 100)} cm mehr Länge sind ${ergebnis.schwelle} € erreicht, und ab dann berechnen wir die lose Verlegung und die erste Anfahrt nicht. Das ist günstiger, als beides einzeln zu bezahlen.`
    : '';
  return `${raum.name ?? 'Raum'} mit ${raumText(raum)}: ${titel} für ${euroText(ergebnis.preis)}, lose verlegt.\n\nSo setzt sich der Preis zusammen: Boden ${euroText(ergebnis.boden)} (${meter(ergebnis.zuschnitt.flaeche)} m² zu ${m2Text(preisM2)}), dazu ${euroText(ergebnis.materialReinigung)} für Kleinmaterial und Grobreinigung, aufgerundet auf volle Euro.${auffuellen}\n\nGilt bis ${ergebnis.radiusKm} km um Oranienburg für Privatkunden. Schicken Sie uns Ihr Raummaß, wir rechnen Ihren Raum aus.`;
}

/**
 * Vor dem Posten: stimmt der Raumpreis noch? Rechnet mit Shop- und Lexware-Preisen von jetzt neu.
 * @returns Liste der Sperren (leer = stimmt)
 */
export function pruefeRaumpreis({ daten, produkt, texte = '', gedruckt = null, jetzt = new Date(), laden = {} }) {
  try {
    const lexware = laden.lexware ?? ladeLexwarePreise({ jetzt });
    const { ergebnis: neu, boden } = guenstigsterRaumpreis({ raum: daten.raum, boeden: boedenAusProdukt(produkt, daten.farbe ?? null), lexware, service: laden.service ?? ladeServicePreise(), jetzt });
    const sperren = [];
    if (gedruckt !== euroText(neu.preis)) sperren.push(`Raumpreis im Bild ${gedruckt ?? 'fehlt'}, gerechnet sind es jetzt ${euroText(neu.preis)}`);
    // Gleicher Gesamtpreis, andere Rolle: Zuschnitt und Quadratmeterpreis stehen im Bild und im Text.
    const alt = daten.ergebnis?.zuschnitt;
    if (alt && (alt.breiteM !== neu.zuschnitt.breiteM || alt.laengeM !== neu.zuschnitt.laengeM)) sperren.push(`Zuschnitt im Bild ${raumText(alt)}, gerechnet sind es jetzt ${raumText(neu.zuschnitt)}`);
    if (daten.preisM2 && daten.preisM2 !== boden.preisM2) sperren.push(`Quadratmeterpreis im Bild ${m2Text(daten.preisM2)}, gerechnet wird jetzt mit ${m2Text(boden.preisM2)}`);
    const erlaubt = new Set([neu.preis, neu.boden, neu.bodenGenau, neu.materialReinigung, neu.schwelle].map(euroText));
    for (const m of String(texte).matchAll(/(\d{1,3}(?:\.\d{3})*(?:,\d{2})?)\s?€(?!\s?\/)/g)) if (!erlaubt.has(`${m[1]} €`)) sperren.push(`Betrag ${m[1]} € im Text passt nicht zur Rechnung`);
    return sperren;
  } catch (e) {
    if (!(e instanceof RaumpreisFehler)) throw e;
    return [`Raumpreis: ${e.message}`];
  }
}
