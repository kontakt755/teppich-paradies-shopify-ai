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
import { fertigpreis, verkaufteFlaeche } from './bestellwarnung.mjs';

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
 * Kein Preis, wenn die Kante im Beleg steckt (kettel_im_preis): das ist nicht der Materialeinkauf.
 */
export function ekAusBelegen({ auftraege = [], kaeufe = {}, ekAufschlag = {} }) {
  const je = new Map();
  for (const a of [...auftraege].sort((x, y) => String(x.datum).localeCompare(String(y.datum)))) {
    const b = kaeufe[a.name];
    if (!b || !['R', 'AB', 'A'].includes(b.klasse) || b.kettel_im_preis) continue;
    const zeilen = (b.kosten ?? []).filter(k => k?.art === 'ware');
    if (zeilen.length !== 1 || !(zeilen[0].betrag > 0) || !['R', 'AB', 'A'].includes(zeilen[0].klasse)) continue;
    const ware = (a.positionen ?? []).filter(p => !p.istMuster && !p.eigenleistung && Number(p.mengeBestellt) > 0 && p.masspruefung?.status !== 'bestand');
    const p = ware[0];
    if (!p || !gueltig(p.grosshaendlerId) || new Set(ware.map(x => x.grosshaendlerId)).size !== 1) continue;
    // Wie im Einkauf: auch eine Festpreis-Zeile (Menge 1 = ein Teppich mit Fertigmass) ist Flaechenware.
    const flaeche = verkaufteFlaeche(p) !== null;
    if (ware.some(x => (verkaufteFlaeche(x) !== null) !== flaeche)) continue;
    // Ein Stueckpreis verdraengt nie einen Preis je m²: mit ihm waere derselbe Boden nicht mehr rechenbar.
    if (!flaeche && je.get(p.grosshaendlerId)?.bezug === 'm²') continue;
    const menge = flaeche ? Number(b.qm_berechnet) : summe(ware.map(x => Number(x.mengeBestellt)));
    if (!(menge > 0)) continue;
    // Der Belegpreis enthaelt den Lieferantenaufschlag schon; mengeUndEinkauf() rechnet ihn wieder drauf.
    const ek = zeilen[0].betrag / menge / (1 + (ekAufschlag[p.lieferant] ?? 0));
    const einheit = flaeche ? 'm²' : 'Stück';
    je.set(p.grosshaendlerId, {
      artikelnummer: p.grosshaendlerId, sku: null, handle: p.handle ?? null, variante: p.farbe ?? '', produktart: null,
      vk_einheit: einheit, bezug: einheit, ek_bezug: ek, ek_vk_einheit: ek, sicherheit: 'abgeleitet', quelle: `Beleg zu ${a.name}`, datum: a.datum, bemerkung: '',
    });
  }
  return [...je.values()];
}

/**
 * EK-Liste plus Belegpreise; die (gecachte) Liste selbst bleibt unveraendert. Ein belegter Listenpreis geht vor. Einen nur
 * abgeleiteten (Listenpreis x Rabattannahme) ersetzt der eigene Beleg desselben Artikels und Produkts - nicht aber den Preis
 * eines fertigen Teppichs: dort steckt die Kante im Listenpreis, im Beleg nicht erkennbar.
 */
export function ekErgaenzen(ek, belegZeilen = []) {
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
    const ersetzt = rang(z) === 0 && z.bezug === 'm²' && da.some(hatPreis) && da.filter(hatPreis).every(x => x.sicherheit === 'abgeleitet') && da.some(x => hatPreis(x) && abgeleitet(x));
    if (da.some(hatPreis) && !ersetzt) continue;
    zeilen.set(z.artikelnummer, ersetzt ? [z, ...da] : [...da, z]);
    // Andere Farbe desselben Bodens kostet je m² dasselbe; Stueckware (80 oder 120 cm breit) nicht. Nennt die Liste
    // fuer das Produkt schon Preise, bleibt es dabei: ein abweichender Belegpreis naehme den uebrigen Farben den Ersatzpreis.
    if (z.handle && z.bezug === 'm²' && !vergeben.has(z.handle)) handles.set(z.handle, [...(handles.get(z.handle) ?? []), z]);
  }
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
  return { ...ek, zeilen, handles };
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
  // Einkauf nur aus dem Kostenfeld: nie still wie eine gute Bestellung, die Zeile sagt "vorlaeufig".
  const vorlaeufig = Boolean(z.einkaufUnsicher);
  const grundlage = vorlaeufig ? 'Einkauf nur aus dem Kostenfeld in Shopify, ohne Beleg' : z.guete === 'belegt' ? 'Einkauf belegt' : 'Schätzung';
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
