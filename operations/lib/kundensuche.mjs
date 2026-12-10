/**
 * Kundensuche fuer das Control Center - Team sucht am Telefon nach einem
 * Kunden ueber Name, E-Mail, Telefonnummer, Bestellnummer, Strasse/Ort,
 * PLZ, Sendungs-, Lieferanten-Bestell- oder AB-Nummer und sieht sofort alle
 * Bestellungen dieses Kunden.
 *
 * Reine Aufbereitung des bereits vorhandenen Bestellmodells aus
 * operations/lib/bestelluebersicht.mjs (aufbereiten()) - keine eigene
 * Shopify-Abfrage, keine eigene Kundendatenbank. Testbestellungen bleiben
 * im Index (Telefonanrufe koennen auch dazu vorkommen), tragen aber je
 * Bestellung das Flag `testbestellung` und zaehlen nie in Anzahl/Umsatz.
 *
 * Datenschutz: diese Datei liest/verarbeitet nur, was ohnehin lokal unter
 * $TP_PRIVAT_DIR liegt (siehe operations/lib/bestelluebersicht.mjs). Nichts
 * davon darf ins Repository, in Tests (nur erfundene Fixtures) oder in Logs.
 */

import { kundenFortschritt, auftragFertig } from './bestellliste.mjs';
import { positionKey, STATUS_LABEL } from './auftragsstatus.mjs';
import { normalisieren, passtBegriff, suchbegriffe } from '../../docs/ai-dashboard/lib/lexikon-suche.mjs';
import { woerterPassen } from '../../docs/ai-dashboard/lib/namenssuche.mjs';

function leer(v) {
  return v === undefined || v === null || String(v).trim() === '' || v === '–';
}

/** Gruppierschluessel: bevorzugt E-Mail, sonst Telefon, sonst Name. */
export function kundenSchluessel(auftrag) {
  const k = auftrag?.details?.kunde || {};
  if (!leer(k.email)) return `email:${String(k.email).trim().toLowerCase()}`;
  if (!leer(k.telefon)) return `tel:${String(k.telefon).replace(/[^0-9+]/g, '')}`;
  return `name:${String(k.name || 'unbekannt').trim().toLowerCase()}`;
}

function betragVon(auftrag) {
  const b = auftrag?.details?.summen?.gesamt?.betrag;
  return typeof b === 'number' && Number.isFinite(b) ? b : 0;
}

/** Baut je Kunde einen Eintrag mit allen zugehoerigen Auftraegen. */
export function kundenIndex(modell, { statusAlle = {} } = {}) {
  const map = new Map();
  const alle = [...(modell?.auftraege ?? []), ...(modell?.testauftraege ?? [])];
  for (const a of alle) {
    const key = kundenSchluessel(a);
    if (!map.has(key)) {
      map.set(key, {
        key,
        kunde: a.details?.kunde ?? { name: '–', email: '–', telefon: '–' },
        lieferadresse: a.details?.lieferadresse ?? null,
        rechnungsadresse: a.details?.rechnungsadresse ?? null,
        auftraege: [],
      });
    }
    map.get(key).auftraege.push(a);
  }
  return [...map.values()].map(e => summarisieren(e, statusAlle));
}

function summarisieren(eintrag, statusAlle = {}) {
  const echte = eintrag.auftraege.filter(a => !a.testbestellung);
  const sortiert = [...eintrag.auftraege].sort((a, b) => String(b.datum ?? '').localeCompare(String(a.datum ?? '')));
  const letzte = echte.length ? echte.slice().sort((a, b) => String(b.datum ?? '').localeCompare(String(a.datum ?? '')))[0] : sortiert[0];
  return {
    ...eintrag,
    auftraege: sortiert,
    anzahlBestellungen: echte.length,
    gesamtumsatz: Math.round(echte.reduce((s, a) => s + betragVon(a), 0) * 100) / 100,
    waehrung: echte.find(a => a.details?.summen?.gesamt?.waehrung)?.details?.summen?.gesamt?.waehrung || 'EUR',
    letzteBestellungDatum: letzte?.datum ?? null,
    letzteBestellungName: letzte?.name ?? null,
    nurTestbestellungen: echte.length === 0 && eintrag.auftraege.length > 0,
    // Fortschritt ueber alle echten Bestellungen dieses Kunden - "welcher
    // Kunde ist fertig" auf einen Blick (Inhabervorgabe).
    fortschritt: kundenFortschritt(echte, statusAlle),
  };
}

const feldText = felder => felder.filter(f => typeof f === 'string').map(normalisieren).join(' | ');

// Ab so vielen Ziffern gilt eine Eingabe als Rufnummer: Bestellnummern und PLZ bleiben darunter.
const RUF_MIN = 6;
const RUF_IM_TEXT = /(?<![\p{L}\p{N}#])[+(]*\d(?:[\d\s/().–-]*\d)?(?![\p{L}\p{N}])/gu;
const ziffernzahl = wert => wert.replace(/\D/g, '').length;
const istRufnummer = wert => /^\s*[+(]*\d[\d\s/().–-]*$/.test(wert) && ziffernzahl(wert) >= RUF_MIN;

/** Vergleichsform: "+49 (0)30 …", "0049 30 …" und "030 …" werden zu "4930…". Ohne Vorwahl bleiben die Ziffern. */
function rufziffern(wert) {
  return wert.replace(/\(0\)/g, '').replace(/[^\d+]/g, '')
    .replace(/^(\+|00)/, '').replace(/^0/, '49').replace(/\D/g, '').replace(/^490/, '49');
}

/** Mit "+" oder "0" getippt zaehlt die Nummer ab Anfang, sonst auch ein Stueck daraus (Durchwahl ohne Vorwahl). */
function rufnummerPasst(eingabe, nummern) {
  if (ziffernzahl(eingabe) < RUF_MIN) return false;
  const such = rufziffern(eingabe), abAnfang = /^\(*[+0]/.test(eingabe);
  return nummern.some(n => abAnfang ? n.startsWith(such) : n.includes(such));
}

/**
 * Jedes Wort muss irgendwo stehen ("Hans Mueller" findet "Müller, Hans"), PLZ auch als Teil.
 * Telefonfelder zaehlen nur fuer eine getippte Rufnummer - als Ganzes, in jeder Schreibweise.
 */
export function kontaktPasst(felder, suchtext) {
  const werte = felder.filter(f => typeof f === 'string');
  const nummern = werte.filter(istRufnummer).map(rufziffern);
  const text = feldText(werte.filter(f => !istRufnummer(f)));
  const eingabe = String(suchtext ?? '');
  // "030 / 12 34 56" faellt als eine Nummer aus den Woertern, der Rest (Name, Ort) muss weiter passen.
  const rest = eingabe.replace(RUF_IM_TEXT, t => rufnummerPasst(t, nummern) ? ' ' : t);
  const begriffe = suchbegriffe(rest);
  if (!begriffe.length) return rest !== eingabe;
  return begriffe.every(b => text.includes(b));
}

// Nummern aus dem Auftragsfluss (auftragsstatus.mjs) - dieselben, die im Einkauf an der Position stehen.
const BELEGNUMMERN = [
  ['Sendungsnummer', e => e.sendungsnummer],
  ['Lieferanten-Bestellnr.', e => e.lieferantBestellnummer],
  ['AB-Nr.', e => e.beschaffung?.ab?.nummer],
];
const nummernTeile = wert => String(wert).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * Erste Position, deren Sendungs-, Lieferanten-Bestell- oder AB-Nummer zur ganzen Eingabe passt
 * (Leer- und Trennzeichen egal): vollstaendig, als abgesetzter Teil ("4711" in "AB-4711") oder ab
 * sechs Zeichen als Stueck. Kuerzer als vier Zeichen, ohne Ziffer oder mit "#" (Bestellnummer): nie.
 */
function nummerTreffer(k, suchtext, statusAlle) {
  const such = nummernTeile(suchtext).join('');
  if (suchtext.startsWith('#') || such.length < 4 || !/\d/.test(such)) return null;
  for (const a of k.auftraege) {
    for (const p of a.positionen || []) {
      const e = statusAlle[positionKey(a.id, p.lineItemId)];
      if (!e) continue;
      for (const [art, lies] of BELEGNUMMERN) {
        const nummer = lies(e);
        if (!nummer) continue;
        const teile = nummernTeile(nummer), wert = teile.join('');
        if (wert === such || teile.includes(such) || (such.length >= 6 && wert.includes(such))) return { art, nummer, bestellung: a.name };
      }
    }
  }
  return null;
}

/**
 * Erste bestellte Position, zu deren Produktname, Farbe oder SKU alle Woerter passen - fuer
 * "Kunde nennt nur das Produkt": wer hat Cameo bestellt? Zahlen wie im Lexikon ("73" findet
 * "(073)", aber nicht "8H73"). `einkaufText` ergaenzt, was beim Lieferanten dazu steht
 * (positionSuchtext). null = kein Treffer.
 */
function produktTreffer(k, suchtext, einkaufText) {
  const begriffe = suchbegriffe(suchtext);
  for (const a of k.auftraege) {
    for (const p of a.positionen || []) {
      if (p.eigenleistung) continue;
      const text = feldText([p.titel, p.farbe, p.sku, einkaufText?.(p)]);
      if (begriffe.every(b => passtBegriff(b, text))) return { titel: p.titel, farbe: p.farbe && p.farbe !== '–' ? p.farbe : null, bestellung: a.name };
    }
  }
  return null;
}

/**
 * Sucht waehrend des Tippens - mind. 2 Zeichen, sonst keine Treffer (kein "alle Kunden"-Dump).
 * Kontakt, Anschrift und Bestellnummer zaehlen zuerst; danach Sendungs-, Lieferanten-Bestell-
 * und AB-Nummern (`trefferNummer`), dann Kunden, die ein passendes Produkt bestellt haben
 * (`trefferProdukt`) - beide Felder sagen der Liste, warum der Kunde dasteht.
 */
export function sucheKunden(modell, suchtext, { statusAlle = {}, einkaufText = null } = {}) {
  const q = String(suchtext ?? '').trim().toLowerCase();
  if (q.length < 2) return [];
  const alle = kundenIndex(modell, { statusAlle });
  const neuesteZuerst = (a, b) => String(b.letzteBestellungDatum ?? '').localeCompare(String(a.letzteBestellungDatum ?? ''));
  const direkt = [];
  const ueberNummer = [];
  const ueberProdukt = [];
  const aehnlich = [];
  for (const k of alle) {
    const felder = [
      k.kunde.name, k.kunde.email, k.kunde.telefon,
      k.lieferadresse?.strasse, k.lieferadresse?.ort, k.lieferadresse?.plz,
      k.rechnungsadresse?.strasse, k.rechnungsadresse?.ort, k.rechnungsadresse?.plz,
      ...k.auftraege.map(a => a.name),
      // Gastbestellungen tragen die Rufnummer oft nur in der Anschrift - die Liste zeigt sie von dort an.
      ...k.auftraege.flatMap(a => [a.details?.lieferadresse?.telefon, a.details?.rechnungsadresse?.telefon]),
    ];
    if (kontaktPasst(felder, q)) { direkt.push(k); continue; }
    const n = nummerTreffer(k, q, statusAlle);
    if (n) { ueberNummer.push({ ...k, trefferNummer: n }); continue; }
    const t = produktTreffer(k, q, einkaufText);
    if (t) { ueberProdukt.push({ ...k, trefferProdukt: t }); continue; }
    // Zuletzt Name, E-Mail und Anschrift mit einem Tippfehler Spielraum ("Jana" fuer "Jaana", 09.12.2026).
    const namensfelder = [k.kunde.name, k.kunde.email, k.lieferadresse?.name, k.lieferadresse?.strasse, k.lieferadresse?.ort, k.rechnungsadresse?.name, k.rechnungsadresse?.strasse, k.rechnungsadresse?.ort];
    if (woerterPassen(namensfelder, q)) aehnlich.push(k);
  }
  return [...direkt.sort(neuesteZuerst), ...ueberNummer.sort(neuesteZuerst), ...ueberProdukt.sort(neuesteZuerst), ...aehnlich.sort(neuesteZuerst)];
}

/**
 * Offene Bestellpositionen je Produkt-Handle - fuers Lexikon: "liegt dieses Produkt gerade
 * in einer Bestellung, die noch nicht beim Kunden ist?". Offen heisst: echte Bestellung,
 * nicht storniert oder archiviert, die Position in Shopify noch nicht versendet und im
 * Auftragsfluss nicht erledigt.
 * Eigenleistungen zaehlen nicht. Muster tragen den Handle ihres Originals (aufbereiten()).
 */
export function offeneBestellungenJeProdukt(modell, { statusAlle = {} } = {}) {
  const map = new Map();
  for (const a of modell?.auftraege ?? []) {
    if (a.testbestellung || a.storniert || !a.offen) continue;
    for (const p of a.positionen || []) {
      if (!p.handle || p.eigenleistung) continue;
      // Teilversand: schon verschickte Positionen (offene Menge 0) sind nicht mehr offen.
      if (!(Number(p.menge) > 0)) continue;
      const status = statusAlle[positionKey(a.id, p.lineItemId)]?.status || null;
      if (status === 'erledigt') continue;
      if (!map.has(p.handle)) map.set(p.handle, []);
      map.get(p.handle).push({
        orderId: a.id,
        bestellung: a.name,
        datum: a.datum,
        kunde: a.details?.kunde?.name || p.kunde || '–',
        kundenKey: kundenSchluessel(a),
        titel: p.titel,
        farbe: p.farbe && p.farbe !== '–' ? p.farbe : null,
        menge: p.kundenmenge || null,
        istMuster: !!p.istMuster,
        stand: status ? STATUS_LABEL[status] : 'Noch nicht bestellt',
      });
    }
  }
  // Aelteste zuerst: wer am laengsten wartet, steht oben.
  for (const liste of map.values()) liste.sort((x, y) => String(x.datum ?? '').localeCompare(String(y.datum ?? '')));
  return map;
}

function aeltesteOffeneDatum(k, statusAlle) {
  const offene = k.auftraege.filter(a => !a.testbestellung);
  const kandidaten = offene.filter(a => !auftragFertig(a, statusAlle));
  const quelle = kandidaten.length ? kandidaten : offene;
  if (!quelle.length) return null;
  return quelle.reduce((min, a) => (!min || String(a.datum) < String(min)) ? a.datum : min, null);
}

export function kundenListenEintrag(k, { statusAlle = {} } = {}) {
  return {
    key: k.key,
    name: k.kunde.name,
    email: k.kunde.email,
    telefon: k.kunde.telefon,
    ort: k.lieferadresse?.ort && k.lieferadresse.ort !== '–' ? k.lieferadresse.ort : (k.rechnungsadresse?.ort && k.rechnungsadresse.ort !== '–' ? k.rechnungsadresse.ort : null),
    letzteBestellung: k.letzteBestellungDatum,
    letzteBestellungName: k.letzteBestellungName,
    anzahlBestellungen: k.anzahlBestellungen,
    gesamtumsatz: k.gesamtumsatz,
    waehrung: k.waehrung,
    nurTestbestellungen: k.nurTestbestellungen,
    fortschritt: k.fortschritt,
    aeltesteOffeneBestellungDatum: aeltesteOffeneDatum(k, statusAlle),
    beratungOffen: k.auftraege.some(a => !a.testbestellung && a.checks?.beratung === 'Ja'),
    muster: k.auftraege.some(a => !a.testbestellung && (a.positionen || []).some(p => p.istMuster)),
    trefferProdukt: k.trefferProdukt ?? null,
    trefferNummer: k.trefferNummer ?? null,
    // Alle echten Bestellnummern, neueste zuerst, mit Haken fuer erledigte (gleiche Regel wie
    // kundenFortschritt) - die Liste zeigt sie direkt an der Kundenzeile (Inhaber 07.12.2026).
    bestellungen: k.auftraege.filter(a => !a.testbestellung && a.name).map(a => ({ name: a.name, offen: !auftragFertig(a, statusAlle) })),
  };
}

export function findeKunde(modell, key, { statusAlle = {} } = {}) {
  return kundenIndex(modell, { statusAlle }).find(k => k.key === key) || null;
}

/**
 * Alle Kunden - fuer die Startansicht "Kunden" (Inhabervorgabe: die Liste ist
 * beim Oeffnen sofort da, das Suchfeld filtert nur zusaetzlich). Sortierung:
 * nicht fertige zuerst, darin die aelteste offene Bestellung zuerst; fertige
 * Kunden danach, neueste zuerst.
 *
 * Filter: 'in_arbeit' (Standard - mind. eine offene, nicht erledigte
 * Bestellung), 'fertig' (alle Bestellungen erledigt), 'rueckruf_offen'
 * (Beratung gewuenscht in mind. einer Bestellung), 'muster', 'test' (nur
 * Kunden, deren Bestellungen ausschliesslich Testbestellungen sind), '' = alle.
 */
export function alleKunden(modell, { statusAlle = {}, filter = '' } = {}) {
  const basis = kundenIndex(modell, { statusAlle }).filter(k => !k.nurTestbestellungen || filter === 'test');
  let liste = basis;
  if (filter === 'in_arbeit') liste = basis.filter(k => !k.fortschritt.fertig);
  else if (filter === 'fertig') liste = basis.filter(k => k.fortschritt.fertig && k.fortschritt.gesamt > 0);
  else if (filter === 'rueckruf_offen') liste = basis.filter(k => k.auftraege.some(a => !a.testbestellung && a.checks?.beratung === 'Ja'));
  else if (filter === 'muster') liste = basis.filter(k => k.auftraege.some(a => !a.testbestellung && (a.positionen || []).some(p => p.istMuster)));
  else if (filter === 'test') liste = kundenIndex(modell, { statusAlle }).filter(k => k.nurTestbestellungen);
  return liste
    .map(k => ({ k, eintrag: kundenListenEintrag(k, { statusAlle }) }))
    .sort((a, b) => {
      const fa = a.k.fortschritt.fertig, fb = b.k.fortschritt.fertig;
      if (fa !== fb) return fa ? 1 : -1;
      if (!fa) return String(a.eintrag.aeltesteOffeneBestellungDatum ?? '9999').localeCompare(String(b.eintrag.aeltesteOffeneBestellungDatum ?? '9999'));
      return String(b.eintrag.letzteBestellung ?? '').localeCompare(String(a.eintrag.letzteBestellung ?? ''));
    })
    .map(x => x.eintrag);
}
