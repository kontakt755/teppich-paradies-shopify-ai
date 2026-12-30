/**
 * Lieferantenkarte im Einkauf auf einen Blick: was blockiert eine Position, welche Angaben zum
 * Zuschnitt gehoeren in die Zeile, Muster je Kommission statt je Farbe.
 *
 * Inhaber 2026-10-14: "teilweise alles sehr unuebersichtlich". Vorher standen Ware und Muster in
 * einer Liste "Zu bestellen", jedes Muster als eigene Zeile ("Muster: Solenta Schiefer Berg /
 * Solenta Schiefer Berg · 1 Muster") und von 25 laufenden Posten drei - welche ueberfaellig sind,
 * sah man nur am Hinweis oben. Reine Funktionen ohne DOM; die Eintraege kommen aus
 * lieferantenKarten() ({pos, eintrag, wartetage, warnstufe}).
 */

import { musterEigen } from './einkauf-lieferanten.mjs';
import { dringendereAmpel } from './ampel.mjs';
import { istLagerware } from './lieferweg.mjs';

const UNGEKLAERT = 'UNGEKLAERT';
const leer = v => v === null || v === undefined || String(v).trim() === '' || v === '–' || v === UNGEKLAERT;

/**
 * Gekettelter Direktversand: beim Bestellen ist zu vermerken, wer kettelt, sonst belegt nichts den
 * Weg. Dasselbe Kriterium wie wirdGekettelt() in operations/lib/kettelpuffer.mjs.
 */
export const kettelwegNoetig = p => p?.route === 'SUPPLIER_DIRECT'
  && (p.ausfuehrung ?? []).some(z => /^Einfassung:/.test(z) && /gekettelt/i.test(z));

/**
 * Warum eine Position so nicht bestellt werden kann. Leer = bestellbar. Nur, was die Bestellung
 * wirklich aufhaelt (Artikelnummer, Menge); ein fehlender Link zur Produktseite haelt nichts auf.
 */
export function blockGruende(p) {
  if (!p || p.istMuster) return [];
  const g = [];
  if (p.grosshaendlerId === UNGEKLAERT) g.push('Artikelnummer beim Lieferanten fehlt');
  if (p.bestellmenge?.menge === UNGEKLAERT) g.push(`Menge ungeklärt${leer(p.bestellmenge?.grund) ? '' : ` (${p.bestellmenge.grund})`}`);
  return g;
}

/** Bestellmenge als Text; ungeklaert steht als Grund in blockGruende(). */
export function mengeText(p) {
  const b = p?.bestellmenge;
  if (!b || b.menge === UNGEKLAERT) return '';
  return leer(b.text) ? '' : String(b.text);
}

/**
 * Fertigmass und Einfassung einer Massanfertigung (aus #1248, operations/lib/bestelluebersicht.mjs).
 * "Zuschnitt aus Rollenbreite" (nur noch in Altdaten vor 2026-10-14) faellt weg - die Rolle waehlt der Lieferant.
 */
export function ausfuehrungKurz(p) {
  return (Array.isArray(p?.ausfuehrung) ? p.ausfuehrung : [])
    .filter(z => !leer(z) && !/^Zuschnitt aus Rollenbreite/i.test(z));
}

const STUFE_RANG = { crit: 2, warn: 1 };

/**
 * Eintraege je Kommission (Kundenbestellung) zusammenfassen - fuer Muster: ein Kunde bestellt
 * meist drei bis fuenf auf einmal, und sie gehen gemeinsam raus. Reihenfolge: laengste Wartezeit
 * zuerst, sonst wie gekommen.
 * @returns {{orderId: string, orderName: string, eintraege: object[], positionen: object[], wartetage: number|null, warnstufe: string|null}[]}
 */
export function jeKommission(eintraege = []) {
  const je = new Map();
  for (const x of eintraege || []) {
    const p = x?.pos || {};
    const key = p.orderId || p.orderName || '?';
    if (!je.has(key)) je.set(key, { orderId: p.orderId || null, orderName: p.orderName || '', eintraege: [], positionen: [], wartetage: null, warnstufe: null, ampel: null });
    const k = je.get(key);
    k.eintraege.push(x);
    k.positionen.push(p);
    // Die Kommission traegt die dringendste Ampel ihrer Muster (ein gesperrtes Muster macht sie rot).
    if (x.ampel) k.ampel = dringendereAmpel(k.ampel, x.ampel);
    if (x.wartetage !== null && x.wartetage !== undefined && (k.wartetage === null || x.wartetage > k.wartetage)) k.wartetage = x.wartetage;
    if ((STUFE_RANG[x.warnstufe] || 0) > (STUFE_RANG[k.warnstufe] || 0)) k.warnstufe = x.warnstufe;
  }
  return [...je.values()].sort((a, b) => (b.wartetage ?? -1) - (a.wartetage ?? -1));
}

/**
 * Der eine naechste Schritt fuer alle Muster eines Kunden (Innendienst 2026-10-15: "pro Kunde
 * anklicken, die drei Muster sind angekommen, nicht jedes Muster einzeln"). `statusVon(p)` liefert
 * den Auftragsfluss-Status einer Position oder null.
 * - "angekommen": mindestens ein Muster ist beim Lieferanten bestellt - alle bestellten auf einmal.
 * - "direkt": alle bestellten Muster schickt der Lieferant direkt an den Kunden (`direktVon(p)`,
 *   Lieferziel "Kunden") - der naechste Schritt ist "raus", nicht "angekommen".
 * - "verschicken": nichts mehr zu bestellen oder unterwegs, mindestens eins liegt bei uns
 *   (angekommen oder aus eigenem Bestand). `uebergabe`, wenn alle persoenlich vorbeigebracht werden.
 * - null: es gibt fuer diese Muster gerade keinen gemeinsamen Schritt.
 */
export function musterSchritt(positionen = [], statusVon = () => null, { direktVon = () => false, ungeklaertVon = () => false } = {}) {
  const muster = (positionen || []).filter(p => p?.istMuster && p.lineItemId);
  const bestellt = muster.filter(p => statusVon(p) === 'bestellt');
  // Versandweg ungeklaert (lib/musterweg.mjs): weder "angekommen" noch "an den Kunden raus" behaupten - erst festlegen.
  const anUns = bestellt.filter(p => !direktVon(p) && !ungeklaertVon(p));
  if (anUns.length) return { schritt: 'angekommen', positionen: anUns };
  if (bestellt.some(ungeklaertVon)) return null;
  if (bestellt.length) return { schritt: 'direkt', positionen: bestellt };
  if (muster.some(p => !statusVon(p) && !musterEigen(p))) return null;
  // Restposten im Laden: das Muster ist erst zuzuschneiden - der Restposten allein ist noch nichts zum Verschicken.
  const restOffen = p => p.restposten === true && !p.musterLager;
  if (muster.some(p => !statusVon(p) && restOffen(p))) return null;
  const bereit = muster.filter(p => statusVon(p) === 'geliefert' || (!statusVon(p) && musterEigen(p)));
  if (!bereit.length) return null;
  return { schritt: 'verschicken', positionen: bereit, uebergabe: bereit.every(p => p.musterHerkunft === 'eigen_vorbei') };
}

/**
 * Muss an dieser Position noch jemand den Lieferanten klaeren, bevor bestellt werden kann? `lieferantFehlt` setzt die
 * Bestelluebersicht; hier faellt weg, was sie nicht weiss: schon bestellt oder da, gesperrtes Muster, eigener Bestand.
 */
export const lieferantNochOffen = (p, eintrag = null, gesperrt = false) => p?.lieferantFehlt === true
  && !eintrag?.status && !gesperrt && !musterEigen(p) && !istLagerware(p, eintrag);

/**
 * Gesperrte Muster (Lieferant kann nicht liefern, `gesperrteMuster` aus /api/einkauf/bestellungen) werden nie
 * bestellt - ihnen fehlt die Artikelnummer also nicht. Nimmt sie aus dem Grund "ohne Großhändler-ID" eines
 * Auftrags heraus: Hinweis mit der Restzahl, und ohne Rest die Ampel der übrigen Gründe (`ampelOhneIdGrund`
 * der Bestellübersicht). Nur solange das Muster noch nicht bei uns ist (wie die Ampel "Gesperrt").
 * Ebenso faellt aus dem Grund "Lieferant nicht zugeordnet" heraus, was lieferantNochOffen() verneint (24.12.2026): sonst
 * verdeckte "Zuerst klären" das Nachhaken und Rausgeben schon bestellter Ware.
 * Ohne Sperrliste oder ohne die Felder der Bestellübersicht bleibt der Auftrag unverändert.
 * @param {object} a  Auftrag aus bestellungen.auftraege
 * @param {Set<string>} sperre  lineItemIds gesperrter Muster
 * @param {(p:{orderId, lineItemId})=>object|null} [statusVon]  Auftragsfluss-Eintrag
 * @returns {object} derselbe Auftrag oder eine Kopie mit angepassten `hinweise`/`ampel` und `gesperrtOhneId`
 */
export function ohneGesperrteKlaerung(a, sperre, statusVon = () => null) {
  const ids = Array.isArray(a?.ohneIdPositionen) ? a.ohneIdPositionen : [];
  const lfIds = Array.isArray(a?.ohneLieferantPositionen) ? a.ohneLieferantPositionen : [];
  if (!a?.ampelOhneIdGrund || !((ids.length && sperre?.size) || lfIds.length)) return a;
  const gesperrt = ids.filter(id => sperre?.has(id) && !['geliefert', 'raus', 'erledigt'].includes(statusVon({ orderId: a.id, lineItemId: id })?.status));
  const jePosition = new Map((a.positionen || []).map(p => [p.lineItemId, p]));
  const lfRest = lfIds.filter(id => lieferantNochOffen(jePosition.get(id), statusVon({ orderId: a.id, lineItemId: id }), sperre?.has(id))).length;
  if (!gesperrt.length && lfRest === lfIds.length) return a;
  const rest = ids.length - gesperrt.length;
  const texte = new Map([[`${ids.length} Position(en) ohne Großhändler-ID`, rest ? `${rest} Position(en) ohne Großhändler-ID` : null],
    [`${lfIds.length} Position(en): Lieferant nicht zugeordnet`, lfRest ? `${lfRest} Position(en): Lieferant nicht zugeordnet` : null]]);
  const hinweise = (a.hinweise || []).map(h => (texte.has(h) ? texte.get(h) : h)).filter(h => h !== null);
  return { ...a, hinweise, ampel: rest || lfRest ? a.ampel : a.ampelOhneIdGrund, gesperrtOhneId: gesperrt.length,
    ...(lfIds.length ? { ampelOhneLieferantGrund: rest ? a.ampelOhneLieferantGrund : a.ampelOhneIdGrund } : {}) };
}
