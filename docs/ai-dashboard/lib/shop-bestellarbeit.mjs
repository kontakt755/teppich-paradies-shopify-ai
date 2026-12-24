/** Shop-Arbeit aus vorhandenen Bestellzeilen: keine Ablage und keine Statusaenderung. */
import { bestellArbeitsstand, bestellZahlungOffen, bestellPruefgruende, bestellungAusgeblendet } from './bestellarbeit.mjs';
import { selbstStand, selbstStandText, lieferwegVon } from './lieferweg.mjs';
import { beschaffungsStand, restmenge } from './beschaffung.mjs';
import { werWartet } from './todos.mjs';
import { kalendertage } from './kalendertage.mjs';
import { zeilenAblauf, teilstandText, warenAmpel, tageBeimLieferanten, kundeInformiertAus } from './auftrags-ablauf.mjs';
import { warteWort, warteTitel, tageMitBezug, dringendsterGrund } from './ampel.mjs';
import { zusatzGruende } from './bestell-zusatzgruende.mjs';
import { lieferantName as lieferantAnzeige } from './einkauf-lieferanten.mjs';

const positionenVon = z => Array.isArray(z?.auftrag?.positionen) ? z.auftrag.positionen.filter(Boolean) : [];
const warenVon = z => positionenVon(z).filter(p => p.istMuster !== true);
const musterVon = z => positionenVon(z).filter(p => p.istMuster === true);
const fehlerhaft = d => Array.isArray(d?.fehler) ? d.fehler.length > 0 : Boolean(d?.fehler);

/** Gemischte Auftraege bleiben in beiden bewussten Artfiltern; unbekannte Ware bleibt kontrollierbar. */
export function bestellArtPasst(z, art = 'alle') {
  if (art === 'muster') return musterVon(z).length > 0 || (!positionenVon(z).length && z?.auftragsart === 'muster');
  if (art === 'ware') return warenVon(z).length > 0 || (!positionenVon(z).length && z?.auftragsart !== 'muster');
  return true;
}

/**
 * Warum braucht diese Bestellung Kontrolle? Eine Regel fuer "Waren", "Muster", "Waren und Muster" und
 * die Zahl auf Heute (01.12.2026): bis dahin zaehlte "Waren" mehr Faelle als "Waren und Muster".
 * Der Warenanteil folgt dem Warenstand, der Musteranteil bestellPruefgruende; "alle" ist beides zusammen.
 */
export function kontrollGruende(z = {}, { art = 'alle', ...opt } = {}) {
  // Ohne bekannte Positionen und schon fertig: nichts zu kontrollieren.
  if (z.testbestellung || z.storniert || (z.fertig && !positionenVon(z).length)) return [];
  const gruende = [];
  if (art !== 'muster' && bestellArtPasst(z, 'ware')) {
    const ware = z.warenarbeit || warenArbeitsstand(z, opt);
    if (ware.kontrollieren) gruende.push(ware.naechstes);
  }
  if (art !== 'ware' && bestellArtPasst(z, 'muster')) gruende.push(...bestellPruefgruende(z));
  return gruende;
}

/**
 * Was wir selbst als Naechstes tun (zuschneiden, packen, verschicken) - dieselbe Regel wie
 * "Von uns abschicken" und die Ansicht "Laden" (lib/lieferweg.mjs selbstStand), damit eine
 * Bestellung nicht je Seite einen anderen Schritt nennt. '' = nichts liegt bei uns.
 */
function selbstSchritte(z, waren) {
  const texte = [];
  const dabei = new Set();
  for (const p of waren) {
    if ((p.menge ?? 1) <= 0) continue;
    const eintrag = z.positionsstatus?.[p.lineItemId] || null;
    const stand = selbstStand(p, eintrag);
    if (!stand) continue;
    dabei.add(p.lineItemId);
    const t = selbstStandText(stand, lieferwegVon(p, eintrag)?.weg, eintrag).replace(/^./, c => c.toUpperCase());
    if (!texte.includes(t)) texte.push(t);
  }
  // Weitere Warenpositionen, die noch nicht bei uns und noch nicht raus sind (z. B. Teppich beim Hersteller).
  const uebrig = waren.some(p => !dabei.has(p.lineItemId) && !p.eigenleistung && (p.menge ?? 1) > 0
    && !['raus', 'erledigt'].includes(z.positionsstatus?.[p.lineItemId]?.status));
  return { text: texte.join(' · '), uebrig };
}

const seitText = t => (t === 0 ? 'seit heute' : t === 1 ? 'seit 1 Tag' : `seit ${t} Tagen`);

/**
 * Warenstand verwendet den vorhandenen positionsweisen Fortschritt, niemals den gemischten Gesamtstand.
 * Zusaetzlich (#1996, 06.11.2026) aus derselben Rechnung wie "Je Auftrag" (zeilenAblauf):
 *   teilstand  "Teillieferung: 1 von 2 Warenartikeln da – fehlt noch: …" oder ''
 *   ampel      rote Ampel der Ware (warenAmpel) oder null
 * @param opt.lieferzeitFuer Kennung -> uebliche Lieferzeit in Werktagen (Stammdaten) oder null; dann gelten 7/14 Tage
 * @param opt.lieferantName  Kennung -> Anzeigename fuer den Teilstand (Stammdaten der Ansicht); ohne
 *                           Stammdaten der neutrale Ersatz "Lieferant A" wie in "Je Auftrag" und den To-dos
 */
export function warenArbeitsstand(z = {}, { jetzt = Date.now(), lieferantName = id => lieferantAnzeige(id), lieferzeitFuer = null } = {}) {
  const waren = warenVon(z);
  const gemischt = waren.length > 0 && musterVon(z).length > 0;
  const fortschritt = z.warenFortschritt || (!gemischt && waren.length ? z.fortschritt : null);
  const mitStatus = z.positionsstatus && typeof z.positionsstatus === 'object' && !Array.isArray(z.positionsstatus);
  // Explizites null bedeutet noch kein lokaler Arbeitsschritt. Ein fehlendes Feld
  // in einer sonst gelieferten Statuskarte ist dagegen keine bestaetigte Null.
  const unklar = !waren.length || !fortschritt || fortschritt.unklar || waren.some(p => !p.lineItemId
    || (mitStatus && !Object.hasOwn(z.positionsstatus, p.lineItemId)));
  const eintraege = waren.map(p => ({ p, eintrag: mitStatus
    ? beschaffungsStand(z.positionsstatus[p.lineItemId], p.bestellSoll || p.bestellmenge) : null }));
  const fehlteile = eintraege.filter(x => x.eintrag?.beschaffung?.klaerung || restmenge(x.eintrag) > 0);
  // Auch alte lokale Abschluesse und persoenliche Uebergaben belegen keine Shopify-Buchung.
  // Nur Warenpositionen pruefen: ein Muster-Versandhinweis darf fertige Ware nicht wieder oeffnen.
  const versandOffen = z.fulfillmentstatus !== 'FULFILLED'
    && eintraege.some(({ p, eintrag: e }) => !p.eigenleistung && ['raus', 'erledigt'].includes(e?.status)
      && !['gebucht', 'bereits'].includes(e?.shopifyVersand?.status));
  const raus = (fortschritt?.minStufe || 0) >= 3;
  const warenHinweise = z.warenWasFehlt || (!gemischt ? z.wasFehlt : []) || [];
  const vorVersand = !raus && z.fulfillmentstatus !== 'FULFILLED';
  const warenKlaerung = vorVersand ? warenHinweise.filter(t => !['Noch nicht versendet', 'Noch nicht bezahlt'].includes(t)) : [];
  // Nur, was noch offen ist: bei versendeter Ware heisst die Einkaufsmenge auch UNGEKLAERT ("keine offene Menge").
  if (vorVersand && waren.some(p => !p.eigenleistung && (p.menge ?? 1) > 0 && p.bestellmenge?.menge === 'UNGEKLAERT')) warenKlaerung.push('Einkaufsmenge klären');
  const manuellOffen = Boolean(z.abgehakt && !raus && z.fulfillmentstatus !== 'FULFILLED' && fortschritt?.stufe !== 'erledigt');
  const archiviert = z.archiviert === true;
  const bezahlt = ['PAID', 'PARTIALLY_REFUNDED'].includes(z.zahlungsstatus);
  const finanziellAbgeschlossen = ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED', 'VOIDED'].includes(z.zahlungsstatus);
  const kontrollieren = !archiviert && Boolean(unklar || fehlteile.length || versandOffen || manuellOffen || warenKlaerung.length);
  const zahlungOffen = bestellZahlungOffen(z);
  // Archivieren ist ein bewusster Abschluss, kein nachtraeglicher Versandbeleg.
  const abgeschlossen = archiviert ? finanziellAbgeschlossen : !kontrollieren && !zahlungOffen
    && (fortschritt?.stufe === 'erledigt' || z.fulfillmentstatus === 'FULFILLED');
  const quelle = { ...z, fortschritt, fertig: abgeschlossen,
    // Eine Muster-Zeitleiste ist keine Aussage ueber den Warenanteil.
    naechsterSchritt: gemischt ? null : z.naechsterSchritt,
    wasFehlt: warenHinweise,
  };
  let arbeit = bestellArbeitsstand(quelle);
  const statusAlle = Object.fromEntries(eintraege.filter(x => x.p.lineItemId && x.eintrag)
    .map(x => [`${z.orderId}::${x.p.lineItemId}`, x.eintrag]));
  // Dieselben Handlungs-/Warteregeln wie auf Heute, hier ausschliesslich fuer Warenpositionen.
  // wartet: 'lieferant' | 'kunde', wenn gerade andere dran sind (Rundgang 29.10., T4) - solche
  // Zeilen stehen hinter denen mit eigenem Schritt und bekommen nicht den Hauptknopf.
  let wartet = null;
  let liefertermin = null;
  if (!unklar && mitStatus && !abgeschlossen && z.offen) {
    const zeile = { ...quelle, auftrag: { ...z.auftrag, positionen: waren, ampel: warenKlaerung.length ? 'rot' : 'gruen' } };
    const warten = werWartet({ bestellzeilen: [zeile], statusAlle }, { jetzt: new Date(jetzt) });
    const n = [...warten.wir, ...warten.lieferant, ...warten.kunde][0];
    if (n) arbeit = { ...arbeit, naechstes: n.schritt };
    if (!warten.wir.length) wartet = warten.lieferant.length ? 'lieferant' : warten.kunde.length ? 'kunde' : null;
    if (wartet === 'lieferant') liefertermin = n.liefertermin || null;
  }
  // Nur bezahlt (wie "Laden"): sonst ist erst der Kunde dran. Eine fehlende Angabe zur Ware geht vor.
  const selbst = bezahlt && mitStatus && z.offen !== false && z.fulfillmentstatus !== 'FULFILLED'
    && (manuellOffen || !warenKlaerung.length) ? selbstSchritte(z, waren) : { text: '' };
  if (archiviert) arbeit = { stand: 'In Shopify archiviert', naechstes: finanziellAbgeschlossen ? 'Bewusst abgeschlossen; kein Versand daraus abgeleitet' : 'Zahlungseingang prüfen' };
  else if (unklar) arbeit = { stand: 'Warenstand prüfen', naechstes: 'Warenpositionen und aktuellen Bestellstand prüfen' };
  else if (fehlteile.length) arbeit = { ...arbeit, naechstes: 'Fehlmenge / Wareneingang klären' };
  else if (versandOffen) arbeit = { ...arbeit, naechstes: 'Versandbuchung prüfen und gegebenenfalls nachholen' };
  // Wartet die Bestellung noch auf den Lieferanten, sagt der Teilstand mehr (#1996) - er bleibt.
  else if (selbst.text && (manuellOffen || wartet !== 'lieferant')) {
    const rest = !selbst.uebrig ? '' : manuellOffen ? 'übrige Ware prüfen' : `übrige Ware: ${arbeit.naechstes}`;
    arbeit = { ...arbeit, naechstes: [selbst.text, rest].filter(Boolean).join(' · ') };
    wartet = null;
  } else if (manuellOffen) arbeit = { ...arbeit, naechstes: 'Prüfen: Ist die Ware da und verschickt?' };
  else if (warenKlaerung.length) arbeit = { ...arbeit, naechstes: warenKlaerung.join(' · ') };
  else if (zahlungOffen && (raus || z.fulfillmentstatus === 'FULFILLED')) arbeit = { ...arbeit, naechstes: 'Zahlungseingang prüfen' };
  // "Angefragt - noch nicht bestellen" geht jedem anderen Schritt vor.
  const angefragt = z.auftrag?.wartetAufAntwort;
  if (angefragt && !abgeschlossen && !archiviert && waren.some(p => !z.positionsstatus?.[p.lineItemId]?.status)) {
    arbeit = { ...arbeit, naechstes: `NICHT bestellen – wartet auf Antwort: ${angefragt}` };
    wartet = 'antwort';
  }
  const zahlung = z.zahlungsstatus;
  const zahlungsRang = bezahlt ? 0 : zahlung === 'PARTIALLY_PAID' ? 1 : zahlung === 'AUTHORIZED' ? 2 : 3;
  const tage = kalendertage(z.datum, Number(jetzt));
  // Jede Pruef-/Zahlungsaufgabe von oben ist unser Schritt, auch wenn der Lieferant noch liefert.
  if (archiviert || unklar || kontrollieren || zahlungOffen) wartet = null;
  const lage = !archiviert && !unklar && !abgeschlossen && z.offen ? zeilenAblauf(z, new Date(jetzt), { lieferzeitFuer }) : null;
  const teilstand = lage ? teilstandText(lage.ab, lage.e, { lieferantName }) : '';
  // Wartet nur auf den Lieferanten: der Stand ("Beim Lieferanten bestellt") steht schon in der Zeile -
  // vorher wiederholte der naechste Schritt ihn ("Ware bestellt"). Ein Teilstand sagt mehr; ein
  // bestaetigter Termin bleibt "Ware kommt bis …" wie auf Heute und in den To-dos.
  if (wartet === 'lieferant') {
    // Ohne belegte Wartezeit (kein Bestelldatum, Termin im Plan) keine Tageszahl - nicht "seit heute".
    const tageL = tageBeimLieferanten(lage?.ab, new Date(jetzt));
    const warten = liefertermin ? arbeit.naechstes : tageL === null ? 'wartet auf Lieferant' : `wartet auf Lieferant · ${seitText(tageL)}`;
    arbeit = { ...arbeit, naechstes: teilstand ? (liefertermin ? `${teilstand} · ${arbeit.naechstes}` : teilstand) : warten };
  }
  return { ...arbeit, wartet, liefertermin: wartet === 'lieferant' ? liefertermin : null, fortschritt: fortschritt || null, waren, gemischt, unklar: Boolean(unklar),
    kontrollieren, abgeschlossen, bezahlt, zahlungOffen, zahlungsRang, tage, fehlteile: fehlteile.length,
    teilstand, ampel: lage ? warenAmpel(lage.ab, lage.e) : null };
}

/** Abweichende AB (nur mit Schalter `ab-abgleich`) steht vorn: "Heute" zeigt nur die ersten Zeilen. */
const abWeichtAb = a => Boolean(a.warnung?.gruende?.some(g => g.grund === 'ab_abweichung'));

/**
 * Eine gemeinsam verwendbare Projektion fuer Waren-Startseite und bewusste Artfilter.
 * @param opt.stornos  Set der orderIds mit offenem Lieferanten-Storno (Belegabgleich) oder null = unbekannt: eine sonst fertige
 *                     Bestellung zaehlt dann weiter, wie in Kunden > Bestellungen (istErledigt)
 * @param opt.warnungFuer  Bestellzeile -> Ampel, wenn ein Storno offen ist oder die AB abweicht, sonst null (belegWarnung in
 *                     ansichten/kunden/bestellungen.mjs): die Zeile nennt dann denselben Handgriff wie die Bestellliste
 */
export function shopBestellarbeit(daten, { jetzt = Date.now(), lieferantName, stornos = null, warnungFuer = null } = {}) {
  if (daten == null) return { verfuegbar: false, laedt: true, hinweis: 'Warenbestellungen werden geladen …', zeilen: [], offen: null };
  if (!daten.verfuegbar || fehlerhaft(daten) || !Array.isArray(daten.zeilen)) return {
    verfuegbar: false, laedt: false, hinweis: daten.hinweis || 'Warenbestellungen können gerade nicht vollständig gelesen werden.', zeilen: [], offen: null,
  };
  const zeilen = daten.zeilen.filter(z => z && !z.testbestellung && !z.storniert && bestellArtPasst(z, 'ware'))
    .map(z => ({ zeile: z, ...warenArbeitsstand(z, { jetzt, lieferantName }) }))
    .map(a => (a.abgeschlossen && stornos?.has(a.zeile.orderId) ? { ...a, abgeschlossen: false, naechstes: STORNO_GRUND.handgriff, wartet: null } : a))
    .map((a) => { const warnung = a.abgeschlossen ? null : warnungFuer?.(a.zeile); return warnung ? { ...a, warnung, naechstes: handgriffText(warnung), wartet: null } : a; })
    .filter(z => !z.abgeschlossen)
    .sort((a, b) => Number(abWeichtAb(b)) - Number(abWeichtAb(a)) || a.zahlungsRang - b.zahlungsRang || Number(Boolean(a.wartet)) - Number(Boolean(b.wartet))
      || Number(b.kontrollieren) - Number(a.kontrollieren)
      || (b.tage ?? -1) - (a.tage ?? -1) || String(a.zeile.orderId).localeCompare(String(b.zeile.orderId)));
  return { verfuegbar: true, laedt: false, zeilen, offen: zeilen.length,
    bezahlt: zeilen.filter(z => z.bezahlt).length, kontrolle: zeilen.filter(z => z.kontrollieren).length };
}

// ---------------------------------------------------------------------------
// Bestell-Ampel: eine Farbe, ein Grund und ein Handgriff je Bestellung (Benutzer 04.12.2026)
// ---------------------------------------------------------------------------

/** Ab so vielen Tagen bei uns ist eingetroffene Ware rot; ab so vielen Tagen holt ein Haken ohne Versandbuchung die Bestellung zurueck. */
export const BESTELL_AMPEL_TAGE = Object.freeze({ liegt: 7, haken: 7, zahlung: 7, musterBestellen: 3 });

const STORNO_GRUND = Object.freeze({ stufe: 'rot', grund: 'storno', wort: 'Storno vom Lieferanten', handgriff: 'Storno-Mail lesen, Kunde informieren', wann: 'heute', tage: null, titel: '' });
const RUHIG = Object.freeze({ stufe: null, grund: null, wort: '', handgriff: '', wann: null, tage: null, titel: '', gruende: [] });
const heuteTag = jetzt => new Date(Number(jetzt)).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const datumKurz = iso => { const [, m, t] = String(iso || '').slice(0, 10).split('-'); return t && m ? `${t}.${m}.` : ''; };

/**
 * Von Hand abgehakt, aber in Shopify nie als versendet gebucht: Tage seit dem Haken, sonst null.
 * Ab BESTELL_AMPEL_TAGE.haken kommt die Bestellung zurueck in die offene Liste (gelb) - ein Haken ist kein Versandbeleg.
 */
export function hakenOhneVersandTage(z = {}, jetzt = Date.now()) {
  if (!z.abgehakt?.zeit || z.testbestellung || z.storniert) return null;
  if (bestellungAusgeblendet({ ...z, abgehakt: null })) return null;
  if ((z.fortschritt?.minStufe || 0) >= 3 && z.shopifyVersandVermerk === 'gebucht') return null;
  return kalendertage(z.abgehakt.zeit, Number(jetzt));
}
export const hakenUeberfaellig = (z, jetzt = Date.now()) => (hakenOhneVersandTage(z, jetzt) ?? -1) >= BESTELL_AMPEL_TAGE.haken;

/**
 * Die eine Ampel einer Bestellung in Kunden > Bestellungen. Die dringendste offene Position bestimmt die Farbe.
 *   rot    Storno vom Lieferanten offen · bestaetigter Liefertermin vorbei · Einkauf ungeklaert bzw. Muster gesperrt ·
 *          Rueckruf offen · ueberfaellig beim Lieferanten (ab 14 Tagen bzw. Lieferzeit + 1 Woche) ·
 *          Ware vollstaendig bei uns und seit 7 Tagen nicht raus
 *   gelb   bezahlt und noch nicht bestellt · Mass erst pruefen · Ware eingetroffen · von uns abzuschicken ·
 *          Muster da · nachhaken beim Lieferanten (ab 7 Tagen bzw. Lieferzeit) · von Hand abgehakt und nach 7 Tagen
 *          ohne Versandbuchung · Zahlung seit 7 Tagen offen · sonstige Kontrolle · Zusatzgruende anderer Module
 *   ruhig  bestellt und im Zeitrahmen, unbezahlt unter Frist, frisch abgehakt, abgeschlossen (stufe null)
 * Ein offenes Storno des Lieferanten bleibt auch an abgehakten und abgeschlossenen Bestellungen rot, bis es jemand abhakt.
 * Kein falsches Rot: Fehlt nur die Bestellmenge, weil das Mass noch geprueft wird, ist das gelb ("Maß prüfen").
 * Ein vereinbarter Kundentermin (z.kundentermin, heute oder spaeter) haelt eingetroffene Ware ruhig; ist der
 * Kunde informiert, zaehlen die 7 Tage ab der Information. Eine Teillieferung wartet auf den Rest und wird nie rot.
 * @param opt.art             'ware': nur die Warenpositionen zaehlen (Artfilter "Waren" - dort gilt alles fuer die Ware)
 * @param opt.stornos         Set der orderIds mit offenem Lieferanten-Storno (Belegabgleich) oder null = unbekannt
 * @param opt.lieferzeitFuer  Lieferantenkennung -> uebliche Lieferzeit in Werktagen oder null
 * @param opt.zusatz          Liste wie ZUSATZGRUENDE (lib/bestell-zusatzgruende.mjs); nur fuer Tests
 * @returns {{stufe:'rot'|'gelb'|null, grund:string|null, wort:string, handgriff:string, wann:string|null, tage:number|null, titel:string, gruende:object[]}}
 */
export function bestellAmpel(z = {}, { jetzt = Date.now(), lieferantName, lieferzeitFuer = null, stornos = null, zusatz, art = 'alle' } = {}) {
  if (!z || z.testbestellung || z.storniert) return RUHIG;
  const jetztMs = Number(jetzt);
  const waren = warenVon(z);
  const w = waren.length ? warenArbeitsstand(z, { jetzt: jetztMs, lieferzeitFuer, ...(lieferantName ? { lieferantName } : {}) }) : null;
  const storno = stornos?.has?.(z.orderId) ? { ...STORNO_GRUND } : null;
  const stornoAllein = storno && { ...storno, gruende: [storno] };
  // Abgeschlossen ohne den eigenen Haken: Shopify versendet/archiviert/erstattet bzw. Auftragsfluss erledigt.
  if (w ? w.abgeschlossen : bestellungAusgeblendet({ ...z, abgehakt: null })) return stornoAllein || RUHIG;
  const hakenTage = hakenOhneVersandTage(z, jetztMs);
  if (hakenTage !== null && storno) return stornoAllein;
  if (hakenTage !== null && hakenTage < BESTELL_AMPEL_TAGE.haken) return { ...RUHIG, wort: 'Von Hand abgehakt' };
  // Abgehakt heisst: jemand hielt die Bestellung fuer erledigt. Der alte Lieferantenstand dahinter ist dann kein
  // Verzug mehr - sie kommt nur gelb zurueck, bis der Versand gebucht oder der Haken zurueckgenommen ist.
  if (hakenTage !== null) {
    const haken = { stufe: 'gelb', grund: 'haken', wort: 'Abgehakt, Versand nicht gebucht', handgriff: 'Versand prüfen und in Shopify buchen', wann: null, tage: hakenTage,
      titel: `Vor ${hakenTage} Tagen von Hand abgehakt – in Shopify ist kein Versand gebucht` };
    return { ...haken, gruende: [haken] };
  }

  const k = [];
  const dazu = (stufe, grund, wort, handgriff, mehr = {}) => k.push({ stufe, grund, wort, handgriff, wann: null, tage: null, titel: '', ...mehr });
  const bezahlt = ['PAID', 'PARTIALLY_REFUNDED'].includes(z.zahlungsstatus);
  const { ab, e } = z.offen === false ? { ab: null, e: null } : zeilenAblauf(z, new Date(jetztMs), { lieferzeitFuer });
  const zaehlt = art === 'ware' ? x => x.art === 'ware' : () => true;

  if (storno) k.push(storno);
  if (z.rueckrufThema) dazu('rot', 'rueckruf', 'Rückruf offen', 'Kunde anrufen', { wann: 'heute', titel: String(z.rueckrufThema) });

  if (ab && bezahlt) {
    // Einkauf ungeklaert. Fehlt nur die Menge und das Mass ist noch nicht geprueft, ist erst die Massprüfung dran.
    const massOffen = x => x.fehlt.length === 1 && /Bestellmenge/.test(x.fehlt[0])
      && ((x.pos.masspruefung?.status && x.pos.masspruefung.status !== 'ok') || ['Problem', 'Ja'].includes(z.auftrag?.checks?.masspruefung));
    const ungeklaert = (ab.ungeklaert || []).filter(zaehlt);
    if (ungeklaert.some(x => !massOffen(x))) dazu('rot', 'blockiert', 'Einkauf ungeklärt', 'Bestellangaben klären', { wann: 'heute', titel: warteTitel({ grund: 'blockiert' }) });
    else if (ungeklaert.length) dazu('gelb', 'mass', 'Maß prüfen', 'Maß prüfen, dann bestellen');
    if (z.auftrag?.wartetAufAntwort && ab.lieferanten.some(x => x.art === 'ware')) {
      dazu('rot', 'angefragt', 'NICHT bestellen', 'Antwort abwarten', { titel: z.auftrag.wartetAufAntwort });
    } else if (ab.lieferanten.some(zaehlt)) {
      const nurMuster = ab.positionen.every(x => x.art === 'muster');
      const tage = kalendertage(z.datum, jetztMs);
      // Muster bestellt die Automatik; erst wenn sie es nach 3 Tagen nicht getan hat, ist jemand dran.
      if (!nurMuster || (tage ?? 0) >= BESTELL_AMPEL_TAGE.musterBestellen) dazu('gelb', 'bestellen', 'Noch nicht bestellt', 'Beim Lieferanten bestellen', { wann: 'heute', tage });
    }
  }
  if (ab) {
    if (ab.positionen.filter(zaehlt).some(x => x.gesperrt)) dazu('rot', 'gesperrt', 'Muster kommt nicht', 'Kunde informieren', { wann: 'heute', titel: warteTitel({ grund: 'gesperrt' }) });
    for (const v of e.verzug.filter(zaehlt)) {
      const a = v.ampel;
      const mehr = { tage: a.tage, titel: warteTitel(a) };
      if (a.grund === 'termin') dazu('rot', 'termin', warteWort(a), 'Lieferanten anrufen', { ...mehr, wann: 'heute' });
      else if (a.stufe === 'rot') dazu('rot', 'ueberfaellig', warteWort(a), 'Lieferanten anrufen', { ...mehr, wann: 'heute' });
      else dazu('gelb', 'nachhaken', warteWort(a), 'Beim Lieferanten nachfragen', mehr);
    }
    // Ware bei uns: erst wenn alles da ist, das zu uns kommt - eine Teillieferung wartet auf den Rest.
    const da = e.wareDa || [];
    if (da.length && ab.eingang?.ware?.alle !== false) {
      const informiert = kundeInformiertAus(z.verlauf);
      const termin = typeof z.kundentermin === 'string' ? z.kundentermin.slice(0, 10) : null;
      const seit = [...da.map(x => x.eintrag?.geliefertAm), informiert?.am].filter(Boolean).sort().at(-1);
      const tage = kalendertage(seit, jetztMs);
      const terminSteht = termin && termin >= heuteTag(jetztMs);
      // Der Handgriff ist der Schritt, den der Warenstand schon nennt ("Eingetroffen – noch packen") -
      // derselbe wie in "Von uns abschicken" und "Laden". Nur ohne ihn der allgemeine Satz.
      const selbst = w?.naechstes && !w.wartet && !w.kontrollieren ? w.naechstes : '';
      if (terminSteht) { /* vereinbarte Lieferung/Abholung: nichts zu tun bis zum Termin */ }
      else if ((tage ?? 0) >= BESTELL_AMPEL_TAGE.liegt) dazu('rot', 'liegt', informiert ? `Kunde informiert · ${tageMitBezug(tage)} ohne Übergabe` : tageMitBezug(tage, 'hier'),
        selbst || (informiert ? 'Kunde erneut anrufen' : 'Kunde anrufen und Ware rausgeben'), { wann: 'heute', tage });
      else dazu('gelb', 'eingetroffen', 'Ware eingetroffen', selbst || (informiert ? 'Übergabe mit Kunde abstimmen' : 'Kunde informieren'), { tage });
    }
    if (bezahlt && (ab.selbst || []).length && !da.length) dazu('gelb', 'selbst', 'Von uns abschicken', w?.naechstes || 'Zuschneiden, packen und verschicken');
    if (art !== 'ware' && e.gruende.includes('muster_da')) dazu('gelb', 'muster_da', 'Muster da', 'Muster packen und verschicken');
  }
  if (bestellZahlungOffen(z)) {
    const tage = kalendertage(z.datum, jetztMs);
    if ((tage ?? 0) >= BESTELL_AMPEL_TAGE.zahlung) dazu('gelb', 'zahlung', `Zahlung offen · ${tage} Tage`, 'Zahlungseingang prüfen, Kunde erinnern', { tage });
  }
  k.push(...zusatzGruende(z, { jetzt: jetztMs, ...(zusatz ? { liste: zusatz } : {}) }));
  if (!k.length) {
    const kontrolle = kontrollGruende({ ...z, ...(w ? { warenarbeit: w } : {}) });
    if (kontrolle.length) dazu('gelb', 'kontrolle', 'Kontrolle nötig', kontrolle[0]);
  }
  const beste = dringendsterGrund(k);
  if (!beste) return { ...RUHIG, handgriff: w?.naechstes || '', wort: z.zahlungsstatus && !bezahlt && bestellZahlungOffen(z) ? 'Wartet auf Zahlung'
    : z.kundentermin && String(z.kundentermin).slice(0, 10) >= heuteTag(jetztMs) ? `Termin ${datumKurz(z.kundentermin)}` : '' };
  return { ...beste, gruende: k };
}

/** "Lieferanten anrufen · heute" - Handgriff mit Zeitpunkt, wie er neben der Plakette steht. */
export function handgriffText(a) {
  return [a?.handgriff, a?.wann].filter(Boolean).join(' · ');
}
