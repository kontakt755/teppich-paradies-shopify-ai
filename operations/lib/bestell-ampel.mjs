/**
 * Bestell-Ampel (30.12.2026): jede neue Warenbestellung bekommt ohne KI einen geschaetzten Deckungsbeitrag und eine
 * Farbe. Gerechnet wird mit gewinnJeKauf() (onlineshop-gewinn.mjs) - hier stehen nur, was dort fehlt:
 *   - ekAusBelegen()  Einkaufspreise aus Rechnungen/AB frueherer Bestellungen, wo die EK-Liste keinen Preis nennt
 *   - ampelFuer()     Farbe, Betrag und groesste Ursache fuer die Bestellzeile auf "Heute"
 *   - kostenfeldZeile() Kostenfeld der Variante in Shopify als letzte Quelle, nie ein Beleg
 *   - vergleiche()    Probe gegen eine gepruefte Auswertung (npm run -s bestell-ampel -- --probe <csv>)
 *
 * Nur ein Hinweis: sperrt nichts, aendert keinen Preis, sendet nichts. Betraege sieht nur, wer den Onlineshop sehen darf
 * (darfOnlineshop). Reine Funktionen, keine Werte im Repository.
 */
import { fertigpreis, istRollenpreis, istWunschmass, preisartAusBeleg, preisUnsicher, verkaufteFlaeche } from './bestellwarnung.mjs';

/** Gelb unter 15 % oder unter 20 Euro, rot bei Verlust. Betriebliche Annahme, keine Vorgabe des Inhabers. */
export const AMPEL_GRENZEN = Object.freeze({ quote: 0.15, euro: 20 });

const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
const istZahl = x => typeof x === 'number' && Number.isFinite(x);
const summe = l => l.reduce((a, b) => a + b, 0);
const gueltig = id => typeof id === 'string' && id.trim() !== '' && id !== 'UNGEKLAERT';

/**
 * EK-Zeilen aus der Belegsammlung (rentabilitaet-JJJJ-MM-TT/belege-daten.json). Nur eindeutige Faelle: genau eine
 * Kostenzeile "ware" und in der Bestellung nur ein Artikel (auch mehrere Stuecke davon). Flaechenware: Betrag je
 * BERECHNETEM m², Stueckware: Betrag je verkaufter Einheit. Der juengste Beleg gewinnt.
 * `preisart` trennt Rolle und Raummass; eine Wunschmass-Variante hat meist keine Artikelnummer und zaehlt ueber das Produkt.
 * Kein Preis, wenn die Kante im Beleg steckt (kettel_im_preis): das ist nicht der Materialeinkauf.
 */
export function ekAusBelegen({ auftraege = [], kaeufe = {}, ekAufschlag = {}, ohneRaummass = {}, ek: liste }) {
  const je = new Map();
  for (const a of [...auftraege].sort((x, y) => String(x.datum).localeCompare(String(y.datum)))) {
    const b = kaeufe[a.name];
    if (!b || !['R', 'AB', 'A'].includes(b.klasse) || b.kettel_im_preis) continue;
    const zeilen = (b.kosten ?? []).filter(k => k?.art === 'ware');
    if (zeilen.length !== 1 || !(zeilen[0].betrag > 0) || !['R', 'AB', 'A'].includes(zeilen[0].klasse)) continue;
    const ware = (a.positionen ?? []).filter(p => !p.istMuster && !p.eigenleistung && Number(p.mengeBestellt) > 0 && p.masspruefung?.status !== 'bestand');
    const p = ware[0];
    const kennung = x => (gueltig(x.grosshaendlerId) ? x.grosshaendlerId : istWunschmass(x) && x.handle ? `${x.handle}|${x.farbe}` : null);
    if (!p || !kennung(p) || new Set(ware.map(kennung)).size !== 1) continue;
    // Wie im Einkauf: auch eine Festpreis-Zeile (Menge 1 = ein Teppich mit Fertigmass) ist Flaechenware.
    const flaeche = verkaufteFlaeche(p) !== null;
    if (ware.some(x => (verkaufteFlaeche(x) !== null) !== flaeche)) continue;
    // Ein Stueckpreis verdraengt nie einen Preis je m²: mit ihm waere derselbe Boden nicht mehr rechenbar.
    if (!flaeche && je.get(kennung(p))?.bezug === 'm²') continue;
    const menge = flaeche ? Number(b.qm_berechnet) : summe(ware.map(x => Number(x.mengeBestellt)));
    if (!(menge > 0)) continue;
    // Der Belegpreis enthaelt den Lieferantenaufschlag schon; mengeUndEinkauf() rechnet ihn wieder drauf.
    const ek = zeilen[0].betrag / menge / (1 + (ekAufschlag[p.lieferant] ?? 0));
    const einheit = flaeche ? 'm²' : 'Stück';
    const preisart = flaeche ? preisartAusBeleg(ware, menge, { ohneRaummassListe: ohneRaummass[p.lieferant], ek: liste }) : null;
    je.set(`${kennung(p)}${preisart === 'raummass' ? '|raummass' : ''}`, {
      ...(preisart ? { preisart } : {}),
      artikelnummer: gueltig(p.grosshaendlerId) ? p.grosshaendlerId : null, sku: null, handle: p.handle ?? null, variante: p.farbe ?? '', produktart: null,
      vk_einheit: einheit, bezug: einheit, ek_bezug: ek, ek_vk_einheit: ek,
      // Rechnung und Auftragsbestaetigung sind Belege, "A" ist selbst schon aus etwas anderem abgeleitet.
      sicherheit: b.klasse === 'A' || zeilen[0].klasse === 'A' || preisart === 'unklar' ? 'abgeleitet' : 'belegt', quelle: `Beleg zu ${a.name}`, datum: a.datum, bemerkung: '',
    });
  }
  return [...je.values()];
}

/**
 * EK-Liste plus Belegpreise; die (gecachte) Liste selbst bleibt unveraendert. Ein belegter Listenpreis geht vor. Einen nur
 * abgeleiteten (Listenpreis x Rabattannahme) ersetzt der eigene Beleg desselben Artikels und Produkts - nicht aber den Preis
 * eines fertigen Teppichs: dort steckt die Kante im Listenpreis, im Beleg nicht erkennbar.
 * Raummass-Preise kommen nur nach `raummass` (je Produkt), nie in die Zeilen der Rolle.
 * Weicht der juengste Rollen-Beleg um mehr als 5 % vom Listenpreis der Rolle ab, tragen die Listenzeilen dieses Produkts und
 * dieser Artikelnummer `widerspruch`: sie bleiben gueltig, die Bestellung ist aber nur vorlaeufig gerechnet.
 */
export function ekErgaenzen(ek, alleBelege = []) {
  const raummass = new Map();
  for (const z of alleBelege.filter(x => x.preisart === 'raummass' && x.handle)) if (!raummass.has(z.handle) || String(z.datum) > String(raummass.get(z.handle).datum)) raummass.set(z.handle, z);
  const belegZeilen = alleBelege.filter(x => x.preisart !== 'raummass');
  const zeilen = new Map(ek.zeilen);
  const handles = new Map(ek.handles ?? []);
  const hatPreis = z => z.sicherheit !== 'offen' && (istZahl(z.ek_bezug) || istZahl(z.ek_vk_einheit));
  const vergeben = new Set([...handles].filter(([, l]) => l.some(hatPreis)).map(([h]) => h));
  // Mehrere Belegwege: der juengste Beleg eines Artikels zuerst, Abgeleitetes nach Belegtem.
  const rang = z => (z.sicherheit === 'abgeleitet' && /^m²-Preis der Kollektion/.test(z.quelle ?? '') ? 1 : 0);
  const sortiert = [...belegZeilen].sort((a, b) => rang(a) - rang(b) || String(b.datum ?? '').localeCompare(String(a.datum ?? '')));
  for (const z of sortiert) {
    const da = zeilen.get(z.artikelnummer) ?? [];
    const abgeleitet = x => x.sicherheit === 'abgeleitet' && x.handle === z.handle && !fertigpreis(x) && !x.datum;
    // Ein Kostenfeld weicht auch bei Stueckware dem echten Beleg, wenn beide dieselbe Einheit nennen.
    const ersetzt = rang(z) === 0 && z.preisart !== 'unklar' && (z.bezug === 'm²' || da.filter(hatPreis).every(x => x.kostenfeld && x.bezug === z.bezug)) && da.some(hatPreis) && da.filter(hatPreis).every(x => x.sicherheit === 'abgeleitet') && da.some(x => hatPreis(x) && abgeleitet(x));
    if (da.some(hatPreis) && !ersetzt) continue;
    zeilen.set(z.artikelnummer, ersetzt ? [z, ...da] : [...da, z]);
    // Andere Farbe desselben Bodens kostet je m² dasselbe; Stueckware (80 oder 120 cm breit) nicht. Nennt die Liste
    // fuer das Produkt schon Preise, bleibt es dabei: ein abweichender Belegpreis naehme den uebrigen Farben den Ersatzpreis.
    if (z.handle && z.bezug === 'm²' && !vergeben.has(z.handle)) handles.set(z.handle, [...(handles.get(z.handle) ?? []), { ...z, sicherheit: 'abgeleitet' }]);
  }
  widersprueche({ ek, zeilen, handles, belege: sortiert.filter(z => z.sicherheit === 'belegt' && z.preisart === 'rolle'), hatPreis });
  // Stueckware desselben Produkts (Farbe, Breite): derselbe Anteil am Listenpreis des Lieferanten wie im juengsten Beleg.
  // Ohne Listenpreis auf beiden Seiten gibt es keinen Ersatzpreis.
  for (const z of sortiert) {
    const liste = z.bezug === 'm²' || !z.handle ? [] : ek.handles?.get(z.handle) ?? [];
    const uvp = liste.find(x => x.artikelnummer === z.artikelnummer)?.uvp_netto_bezug;
    const anteil = uvp > 0 ? z.ek_vk_einheit / uvp : null;
    if (!(anteil > 0.1 && anteil < 1)) continue;
    for (const x of liste) {
      const da = zeilen.get(x.artikelnummer) ?? [];
      if (!x.artikelnummer || !(x.uvp_netto_bezug > 0) || da.some(hatPreis)) continue;
      zeilen.set(x.artikelnummer, [...da, { ...x, ek_bezug: x.uvp_netto_bezug * anteil, ek_vk_einheit: x.uvp_netto_bezug * anteil, sicherheit: 'abgeleitet', quelle: `Listenpreis-Anteil wie ${z.quelle}`, bemerkung: '' }]);
    }
  }
  return { ...ek, zeilen, handles, raummass };
}

/** Listenzeilen kennzeichnen, denen der juengste eigene Beleg widerspricht (Kopien, die gecachte Liste bleibt). */
function widersprueche({ ek, zeilen, handles, belege, hatPreis }) {
  const treffer = new Set();
  const gesehen = new Set();
  for (const z of belege) {
    if (gesehen.has(z.artikelnummer)) continue;
    gesehen.add(z.artikelnummer);
    for (const x of [...(ek.zeilen.get(z.artikelnummer) ?? []), ...(ek.handles?.get(z.handle) ?? [])]) {
      if (!hatPreis(x) || x.bezug !== 'm²' || fertigpreis(x) || (istWunschmass({ farbe: x.variante }) && !istRollenpreis(x))) continue;
      if (Math.abs(x.ek_bezug - z.ek_bezug) > z.ek_bezug * 0.05) treffer.add(x);
    }
  }
  const mark = l => l.map(x => (treffer.has(x) ? { ...x, widerspruch: true } : x));
  for (const k of new Set([...treffer].flatMap(x => [x.artikelnummer, x.sku]))) if (zeilen.has(k)) zeilen.set(k, mark(zeilen.get(k)));
  for (const h of new Set([...treffer].map(x => x.handle))) if (handles.has(h)) handles.set(h, mark(handles.get(h)));
}

/**
 * Kostenfeld "Kosten pro Artikel" der Variante (Shopify unitCost) als letzte Preisquelle: je Verkaufseinheit, Stand
 * unbekannt, von Hand gepflegt. Eine Stichprobe gegen Rechnungen (30.12.2026) zeigte deutliche Abweichungen - deshalb
 * "hinterlegt", nie "belegt", und eine Bestellung darauf gilt nur als vorlaeufig gerechnet (ampelFuer).
 */
export function kostenfeldZeile(betrag) {
  const ek = Number(betrag);
  return ek > 0 ? { artikelnummer: null, vk_einheit: 'Verkaufseinheit', bezug: 'Verkaufseinheit', ek_bezug: null, ek_vk_einheit: ek, sicherheit: 'hinterlegt', quelle: 'Kostenfeld in Shopify', bemerkung: '' } : null;
}

const euro = x => `${Math.round(x).toLocaleString('de-DE')} €`.replace('-', '−');
/** Text je Grund aus preisUnsicher(), schwerster zuerst. */
export const EINKAUF_UNSICHER = Object.freeze({
  kostenfeld: 'Einkauf nur aus dem Kostenfeld in Shopify, ohne Beleg',
  raummass: 'Einkauf mit dem Rollenpreis gerechnet, der Raummaß-Preis fehlt',
  widerspruch: 'Ein eigener Beleg nennt einen anderen Einkaufspreis als die Liste',
  abgeleitet: 'Einkaufspreis nur abgeleitet, ohne Beleg',
});
/** Der schwerste Grund unter mehreren Positionen, null = Einkauf sicher. */
export const einkaufUnsicherAus = positionen => Object.keys(EINKAUF_UNSICHER).find(g => positionen.some(p => preisUnsicher(p.zeile) === g)) ?? null;
const URSACHE = { verschnitt: 'Verschnitt', kettel: 'Ketteln', zuschlag: 'Lieferzuschläge', weg: 'Versand', gebuehr: 'Zahlungsgebühr' };

function stufeFuer(db, netto) {
  if (db < 0) return 'rot';
  return db < AMPEL_GRENZEN.euro || !(netto > 0) || db / netto < AMPEL_GRENZEN.quote ? 'gelb' : null;
}

/**
 * Eine Zeile aus gewinnJeKauf() -> Ampel. `unbekannt` ist nie gruen: die Zeile nennt den Grund.
 * Ursache: der groesste Nebenposten, wenn die Bestellung ohne ihn unauffaellig waere, sonst Einkauf und Preis.
 */
export function ampelFuer(z) {
  const basis = { orderId: z.orderId, name: z.name, datum: z.datum, netto: z.netto };
  if (z.rohertrag === null) return { ...basis, stufe: null, unbekannt: true, db: null, quote: null, wort: `Gewinn nicht berechenbar: ${z.gruende[0]?.split(':')[0] ?? 'Angaben fehlen'}`, titel: z.gruende.join('; ') };
  const db = z.rohertrag;
  const stufe = stufeFuer(db, z.netto);
  // Einkauf ohne sicheren Beleg: nie still wie eine gute Bestellung, die Zeile sagt "vorlaeufig".
  const vorlaeufig = Boolean(z.einkaufUnsicher);
  const grundlage = vorlaeufig ? EINKAUF_UNSICHER[z.einkaufUnsicher] : z.guete === 'belegt' ? 'Einkauf belegt' : 'Schätzung';
  const nebenbei = { verschnitt: z.verschnitt ?? 0, kettel: z.kettel, zuschlag: z.zuschlag, weg: z.weg, gebuehr: z.gebuehr };
  const [art, betrag] = Object.entries(nebenbei).sort((a, b) => b[1] - a[1])[0];
  const ursache = stufe && (stufeFuer(db + betrag, z.netto) === null ? `vor allem ${URSACHE[art]} ${euro(betrag)}` : `vor allem Einkauf ${euro(z.ware)} bei ${euro(z.netto)} Erlös netto`);
  // Nur wegen einer Annahme auffaellig (volle Rollenbreite, Weg ueber unser Lager): kein Verlust behaupten, Spanne nennen.
  if (stufe && z.ausAnnahme > 0 && stufeFuer(db + z.ausAnnahme, z.netto) === null) {
    return { ...basis, stufe: 'gelb', spanne: true, unbekannt: false, vorlaeufig, db, quote: z.quote, wort: `Je nach Weg: ${euro(db)} bis ${euro(db + z.ausAnnahme)}`,
      titel: `Hängt an Zuschnitt und Lieferweg: vor dem Bestellen den günstigeren Weg wählen · ${grundlage} · ohne Werbung und Arbeitszeit` };
  }
  const zahl = `etwa ${euro(db)}${z.netto > 0 ? ` (${Math.round(z.quote * 100)} %)`.replace('-', '−') : ''}`;
  return {
    ...basis, stufe, unbekannt: false, vorlaeufig, db, quote: z.quote,
    wort: stufe === 'rot' ? `Verlust: ${zahl}` : stufe === 'gelb' ? `Bleibt wenig: ${zahl}` : `${vorlaeufig ? 'Vorläufig: bleibt' : 'Bleibt'} ${zahl}`,
    titel: [ursache, grundlage, 'ohne Werbung und Arbeitszeit'].filter(Boolean).join(' · '),
  };
}

/**
 * Probe: geschaetzte Ampeln gegen den geprueften Deckungsbeitrag je Bestellung (Map Name -> Betrag).
 * verpasst = geprueft auffaellig, geschaetzt unauffaellig; falscherAlarm = umgekehrt; wegOffen = nur als Spanne gelb;
 * unbekannt zaehlt getrennt.
 */
export function vergleiche(ampeln, geprueft) {
  const paare = ampeln.filter(a => geprueft.has(a.name)).map(a => ({ ...a, soll: geprueft.get(a.name) }));
  const bekannt = paare.filter(p => !p.unbekannt).map(p => ({ ...p, sollStufe: stufeFuer(p.soll, p.netto), abweichung: r2(p.db - p.soll) }));
  const betraege = bekannt.map(p => Math.abs(p.abweichung)).sort((a, b) => a - b);
  return {
    verglichen: paare.length, gerechnet: bekannt.length,
    unbekannt: paare.filter(p => p.unbekannt),
    medianAbweichung: betraege.length ? betraege[Math.floor(betraege.length / 2)] : null,
    summeAbweichung: r2(summe(bekannt.map(p => p.abweichung))),
    auffaellig: bekannt.filter(p => p.sollStufe).length,
    getroffen: bekannt.filter(p => p.sollStufe && p.stufe).length,
    verpasst: bekannt.filter(p => p.sollStufe && !p.stufe),
    falscherAlarm: bekannt.filter(p => !p.sollStufe && p.stufe && !p.spanne),
    wegOffen: bekannt.filter(p => !p.sollStufe && p.spanne),
    groesste: [...bekannt].sort((a, b) => Math.abs(b.abweichung) - Math.abs(a.abweichung)).slice(0, 8),
  };
}
