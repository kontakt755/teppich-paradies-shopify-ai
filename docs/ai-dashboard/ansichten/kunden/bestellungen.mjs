import { musterAutomatikHtml } from '../../bausteine/muster-bestellanzeige.mjs';
/**
 * Kunden, Reiter "Bestellungen": vollwertige Bestellliste wie im Shopify-Admin,
 * nur uebersichtlicher. Eine Zeile je Bestellung, sortierbar, filterbar,
 * durchsuchbar; Klick auf die Zeile klappt die Detailansicht auf.
 */
import { woerterPassen } from '../../lib/namenssuche.mjs';
import {
  bestellKundenKey, gruppiereBestellzeilenNachKunde, sortKundenname, sortiereNachAmpel,
} from '../../lib/kunden-bestellgruppen.mjs';
import { bestellArbeitsstand, bestellungAusgeblendet, bestellZahlungOffen } from '../../lib/bestellarbeit.mjs';
import { bestellArtPasst, warenArbeitsstand, shopBestellarbeit, kontrollGruende, bestellAmpel, handgriffText, hakenUeberfaellig } from '../../lib/shop-bestellarbeit.mjs';
import { zusatzGrund, zusatzGruende } from '../../lib/bestell-zusatzgruende.mjs';
import { veralteteQuellen } from '../../lib/datenstand.mjs';
import { darfAnsicht } from '../../kern/router.mjs';
import { belege, ensureBelege, stornoOhneBestellungHtml } from '../einkauf/belege.mjs';
import { state } from '../../kern/zustand.mjs';
import { esc, fmtDate, fmtDateTime, plural, toast, geldText } from '../../kern/helfer.mjs';
import { fetchEinkauf, orgSchreiben } from '../../kern/api.mjs';
import { istNurLesend } from '../../kern/sitzung.mjs';
import { render } from '../../kern/render.mjs';
import { emptyState, stoerungState } from '../../bausteine/karten.mjs';
import { einkauf, AF_STATUS_LABEL, setzeAuftragsstatus, ladeStandNeu, ensureEinkaufLieferanten, auftragsstatusPositionen } from '../einkauf/auftragsfluss.mjs';
import { lieferantName as lieferantAnzeige } from '../../lib/einkauf-lieferanten.mjs';
import { ampelPlakette } from '../../bausteine/ampel.mjs';
import { kunden, telLink, kundenAuftragKarte, ratgeberKnopf, ZAHLUNG_TEXT, VERSAND_TEXT, statusText } from './gemeinsam.mjs';
import { zeitleisteBlock, auftragAusZeile, zeitleisteKlick, setzeSchritt, ladeNeu } from './zeitleiste.mjs';
import { oeffneVersandDialog } from '../einkauf/versand.mjs';
import { bestellinhalt, wareZeilen } from '../../lib/bestellinhalt.mjs';
import { abAuskuenfte, abErwartetBis, KUNDE_INFORMIERT_VERMERK, terminSchonMitgeteilt, terminVorbei } from '../../lib/ab-termin.mjs';
import { kettelmassBefund } from '../../lib/kettel-masspruefung.mjs';
import { textDialog } from '../../bausteine/text-dialog.mjs';
import { lieferzeitAbgleiche, gehtDirekt, terminNachricht } from '../../lib/lieferzeit-abgleich.mjs';
import { versandRueckmeldung, kundenmailKandidaten } from '../../lib/versand.mjs';
import { kundenmailFrage } from '../../bausteine/kundenmail.mjs';
import { aktualisiereMusteretiketten, bestellungsEtikettenDrucken, musteretikettenBlock, musteretikettenKlick } from './musteretiketten.mjs';

/** Setzt den Auftragsfluss-Status fuer ALLE Positionen einer Bestellung auf einmal (Bereich Kunden/Bestellungen). */
async function setzeAuftragsstatusFuerBestellung(orderId, status) {
  const zeile = (kunden.bestellungen?.zeilen || []).find(z => z.orderId === orderId);
  const positionen = (zeile?.auftrag?.positionen || []).filter(p => p.lineItemId);
  if (!positionen.length) { toast('Keine Positionen mit Auftragsfluss gefunden', 'warn'); return; }
  let ok = 0;
  for (const p of positionen) {
    const gesetzt = await setzeAuftragsstatus({ orderId, lineItemId: p.lineItemId, orderName: zeile.orderName, titel: p.titel, farbe: p.farbe }, status, { still: true, nachladen: false });
    if (gesetzt) ok += 1;
  }
  toast(`${ok}/${positionen.length} Artikel: ${AF_STATUS_LABEL[status]}`);
  // Nach dem Sammelschritt nur einmal frisch lesen. Der vorhandene Helfer bewahrt lesbare
  // Bestell-/Packlisten bei Abruffehlern; ein Lesefehler darf keine Schreibwiederholung ausloesen.
  try { await ladeStandNeu(); }
  catch {
    toast(`${ok}/${positionen.length} Artikel gespeichert. Listen nicht vollständig neu geladen – letzter lesbarer Stand bleibt sichtbar.`, 'warn');
    render();
  }
}

export function ensureKundenBestellungen() {
  if (kunden.bestellungen || kunden.loadingBestellungen) return;
  kunden.loadingBestellungen = true;
  // Die Menuezahl zaehlt offene Stornos mit: jede Seite, die Bestellungen laedt, braucht auch die Belege (sonst alte Zahl bis "Heute").
  if (darfAnsicht('einkauf')) ensureBelege();
  fetchEinkauf('/api/kunden/bestellungen').then(d => {
    kunden.bestellungen = d; kunden.loadingBestellungen = false;
    if (['heute', 'kunden', 'zuschnitt'].includes(state.route.view)) render();
  });
}

// "nicht_fertig" zuerst - das ist die Voreinstellung (Inhabervorgabe: "welcher
// Kunde ist fertig, welcher nicht" soll sofort sichtbar sein). Muss zu
// operations/lib/bestellliste.mjs (FILTERCHIPS/wendeFilterAn) passen.
const BQ_FILTER_LABEL = { nicht_fertig: 'Offen', alle: 'Alle Bestellungen', pruefen: 'Kontrolle nötig', fertig: 'Abgehakt / versandt', offen: 'Zahlung offen', bezahlt: 'Bezahlt', unerfuellt: 'Unerfüllt', storniert: 'Storniert', beratung: 'Beratung offen', muster: 'Muster', test: 'Testbestellung' };
// Voreinstellung (Benutzer 04.12.2026): Dringendes zuerst - rot, gelb, dann was nur wartet.
const STANDARD_SORT = 'wichtigkeit';
const BQ_SORT_LABEL = { wichtigkeit: 'Dringlichkeit', datum: 'Datum', orderName: 'Bestellnr.', kundenname: 'Kunde', gesamtbetrag: 'Betrag', zahlungsstatus: 'Zahlung', fulfillmentstatus: 'Versand', anzahlArtikel: 'Artikel', fortschritt: 'Fortschritt' };

const KANAL_TEXT = { web: 'Onlineshop', pos: 'Ladengeschäft', shopify_draft_order: 'Angebot' };

// Jedes Wort irgendwo in der Bestellung, ein Tippfehler im Namen erlaubt ("Tara Beispiel" findet "Taara Beispiel", 09.12.2026).
function bqFeldTreffer(felder, q) { return woerterPassen(felder, q); }

/** Anzeigename je Lieferant fuer den Teilstand - dieselbe Quelle wie "Je Auftrag" (einkauf.lieferanten). */
const lieferantName = id => lieferantAnzeige(id, einkauf.lieferanten?.lieferanten || []);

/** Uebliche Lieferzeit je Lieferant aus den Stammdaten; leer = es gelten 7/14 Tage (lib/ampel.mjs). */
const lieferzeitFuer = id => { const l = (einkauf.lieferanten?.lieferanten || []).find(x => x?.id === id); return l?.lieferzeitWerktage ?? l?.stammdaten?.lieferzeitWerktage ?? null; };

function zeilenNachArt(zeilen, art) {
  if (!['ware', 'muster'].includes(art)) return zeilen;
  return zeilen.filter(z => bestellArtPasst(z, art))
    .map(z => art === 'ware' ? { ...z, warenarbeit: warenArbeitsstand(z, { lieferantName, lieferzeitFuer }) } : z);
}

/** Offene Stornos der Lieferanten (Belegabgleich), alle oder die einer Bestellung. */
const offeneStornos = orderId => (belege.daten?.verfuegbar ? belege.daten.abweichungen || [] : []).filter(a => a.art === 'storno' && (!orderId || a.orderId === orderId));
/** Bestellungen mit offenem Storno; null, solange die Belege nicht gelesen sind. Auch fuer die Zahlen auf "Heute". */
export function stornoIds() {
  return belege.daten?.verfuegbar ? new Set(offeneStornos().map(a => a.orderId)) : null;
}
/**
 * Zur roten Ampel "Storno vom Lieferanten": je Mail Lieferant, Datum, Link und "Storno erledigt". Der Knopf stand bis 08.12.2026 im
 * Reiter "Belege"; Klick und Server sind dieselben (einkaufKlickBelege in ansichten/einkauf/belege.mjs, Aktion "erledigt" je Bestellung).
 */
function stornoZeilen(z, a) {
  if (a.grund !== 'storno') return '';
  return offeneStornos(z.orderId).map((s) => {
    const b = (belege.daten.belege || []).find(x => x.id === s.belegId);
    const mail = b?.viewUrl ? ` <a class="btn btn-sm btn-ghost" href="${esc(b.viewUrl)}" target="_blank" rel="noopener noreferrer" title="${esc(b.betreff || '')}">Storno-Mail öffnen</a>` : '';
    const knopf = istNurLesend() ? '' : ` <button type="button" class="btn btn-sm" data-bl-erledigt="${esc(s.belegId)}" data-bl-order="${esc(s.orderId)}" data-bl-frage="${esc(`Storno zu ${z.orderName} abhaken? Der rote Hinweis verschwindet. Danach darf der Dienst an dieser Bestellung wieder automatisch vermerken (z. B. Versand laut Beleg). Mit dem Klick geht keine Nachricht raus. Zurücknehmen geht im Control Center nicht.`)}">Storno erledigt</button>`;
    return `<div class="bq-neben"><span class="small">${esc([s.lieferant ? lieferantName(s.lieferant) : 'Lieferant', fmtDate(s.datum)].filter(Boolean).join(' · '))}</span>${mail}${knopf}</div>`;
  }).join('');
}

/** Ergebnisse des AB-Abgleichs zu einer Bestellung: nur mit Schalter `ab-abgleich` und nur, solange eine Position der AB noch nicht geprueft ist. */
const abBefunde = z => (belege.daten?.verfuegbar ? belege.daten.abweichungen || [] : []).filter(a => a.art === 'ab_pruefen' && (a.befund || a.aeltere) && a.orderId === z.orderId
  && (a.positionen || []).some(p => !z.positionsstatus?.[p.lineItemId]?.beschaffung?.ab));
const mitAbgleich = z => (abBefunde(z).some(a => a.aeltere?.length || a.befund.stand === 'abweichung') ? { ...z, abWeichtAb: true } : z);
/**
 * AB-Abgleich an der Bestellung: Abweichungen in Warnfarbe mit jedem Punkt, nicht Pruefbares leise in einer Zeile (alle Punkte erst
 * aufgeklappt), "passt" nur als leises Zeichen. "AB prüfen…" oeffnet den vorhandenen Dialog (ansichten/einkauf/lieferantenstand.mjs).
 * Gewinnt ein anderer Grund die Ampel, steht die Plakette "AB weicht ab" hier - eine Abweichung ist nie nur eine Zeile unter etwas anderem.
 * `aeltere`: Abweichungen frueherer AB, die die neueste nicht geklaert hat (ungelesen, nicht pruefbar, andere Position).
 */
function abgleichHtml(z, { kurz = false } = {}) {
  if (z.storniert) return '';
  const auf = kunden.erweitert.has(z.orderId);
  const plakette = () => (ampelVon(z).grund === 'ab_abweichung' ? '' : `<div>${ampelPlakette('gelb', zusatzGrund('ab_abweichung').wort)}</div>`);
  const mailLink = (id, text) => {
    const link = (belege.daten.belege || []).find(b => b.id === id)?.viewUrl;
    return link ? `<a class="btn btn-sm btn-ghost" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${text}</a>` : '';
  };
  const punkteHtml = zeilen => zeilen.map(x => `<div class="${x.art === 'abweichung' ? 'bq-ab-warn' : 'bq-ab-leise'}">${esc(x.text)}</div>`).join('');
  const auchHtml = f => (f.auch?.length ? ` · gilt auch für ${esc(f.auch.join(', '))}` : '');
  return abBefunde(z).map((a) => {
    const pruefen = () => (istNurLesend() ? '' : (a.positionen || [])
      .map(p => ` <button type="button" class="btn btn-sm" data-ls-ab-beleg="${esc(a.belegId)}" data-af-order="${esc(a.orderId)}" data-af-item="${esc(p.lineItemId)}">${esc(a.positionen.length > 1 ? `AB prüfen: ${p.titel || 'Position'}` : 'AB prüfen…')}</button>`).join(''));
    // Neue Fassung derselben AB-Nummer: ungelesen oder nicht vergleichbar - die Abweichung der frueheren Fassung gilt weiter.
    const alt = (a.aeltere || []).map(x => `<div class="bq-ab-leise">${x.neuereFassung ? 'Frühere Fassung der AB' : 'Ältere AB'} vom ${esc(fmtDate(x.datum))}${auchHtml(x)}</div>${punkteHtml(x.zeilen)}${x.neuereFassung
      ? `<div class="bq-ab-hinweis">Neuere Fassung vom ${esc(fmtDate(x.neuereFassung))} noch nicht prüfbar</div>` : ''}`).join('');
    const vorn = !alt ? '' : `<div class="bq-ab bq-abgleich">${plakette()}${alt}${a.aeltere.every(x => x.neuereFassung) ? '' : `<div class="bq-ab-hinweis">Neuere AB vom ${esc(fmtDate(a.datum))} noch nicht geprüft</div>`}
      <div class="bq-neben">${a.aeltere.map(x => mailLink(x.belegId, 'Ältere AB ansehen')).join('')}${mailLink(a.belegId, 'Neuere AB ansehen')}${pruefen()}</div></div>`;
    const f = a.befund;
    if (!f) return vorn;
    if (f.stand === 'passt') return kurz ? vorn : `${vorn}<div class="bq-ab bq-abgleich"><span class="bq-ab-leise">AB verglichen: ${esc((f.verglichen || []).join(', '))} passt${f.nichtVerglichen?.length ? ` (${esc(f.nichtVerglichen.join(', '))} nicht verglichen)` : ''}. Alles andere bitte selbst ansehen, auch Lieferweg und Zuschläge.</span></div>`;
    const abweichung = f.stand === 'abweichung';
    // Stand 'hinweis': z. B. eine Position mehr bestaetigt als bestellt - lesbar, aber keine Abweichung.
    const wort = f.stand === 'hinweis' ? 'mit Hinweis' : 'nicht ganz prüfbar';
    const zeilen = f.zeilen || [];
    const punkte = abweichung || auf ? punkteHtml(zeilen)
      : `<span class="bq-ab-leise">AB ${wort}: ${esc(zeilen[0]?.text || '')}${zeilen.length > 2 ? ` · und ${zeilen.length - 1} weitere Hinweise` : zeilen.length > 1 ? ' · und 1 weiterer Hinweis' : ''}</span>`;
    const kopf = abweichung || auf ? `<div class="bq-ab-leise">AB vom ${esc(fmtDate(a.datum))}${abweichung ? '' : ` ${wort}`}${auchHtml(f)}</div>` : '';
    const knoepfe = alt || !(abweichung || auf) ? '' : `<div class="bq-neben">${mailLink(a.belegId, 'AB ansehen')}${pruefen()}</div>`;
    return `${vorn}<div class="bq-ab bq-abgleich">${abweichung && !alt ? plakette() : ''}${kopf}${punkte}${knoepfe}</div>`;
  }).join('');
}

/**
 * Die eine Ampel je Bestellung (Benutzer 04.12.2026, Regel: bestellAmpel in lib/shop-bestellarbeit.mjs):
 * Punkt vorn, daneben immer Grund (Plakette) und Handgriff - Farbe steht nie allein. Ruhig bleibt ohne Farbe.
 */
const ampelVon = z => z.bestellAmpel || bestellAmpel(mitAbgleich(z), { lieferantName, lieferzeitFuer, stornos: stornoIds() });
/** Fuer "Heute › Warenbestellungen": die Ampel der Liste, wenn ein Storno offen ist oder die AB abweicht - sonst null. */
export function belegWarnung(z) {
  const mit = mitAbgleich(z);
  return offeneStornos(z.orderId).length || mit.abWeichtAb ? bestellAmpel(mit, { lieferantName, lieferzeitFuer, stornos: stornoIds(), art: 'ware' }) : null;
}
const ampelPunkt = z => { const s = ampelVon(z).stufe; return `<span class="bq-punkt${s ? ` ${s}` : ''}" aria-hidden="true"></span>`; };
function ampelGrund(z) {
  const a = ampelVon(z);
  return `${a.stufe ? `<div>${ampelPlakette(a.stufe, a.wort, { titel: a.titel })}</div>` : ''}${stornoZeilen(z, a)}${nebenGruende(z, a)}`;
}
/** Karte: Hauptgrund und Zusatzgruende nebeneinander in einer umbrechenden Zeile statt untereinander. */
function ampelPlaketten(z) {
  const a = ampelVon(z);
  return `${a.stufe ? ampelPlakette(a.stufe, a.wort, { titel: a.titel }) : ''}${stornoZeilen(z, a)}${nebenGruende(z, a)}`;
}
/**
 * Zusatzgruende mit Knopf, die an der Ampel nicht gewonnen haben (z. B. "vermutlich versendet" hinter "Ueberfaellig"):
 * als eigene Zeile mit ihren Knoepfen - sonst saehe niemand den Hinweis genau dort, wo er den Handgriff aendert.
 */
function nebenGruende(z, a) {
  if (z.storniert || z.testbestellung) return '';
  return zusatzGruende(z).filter(g => g.grund !== a.grund && zusatzGrund(g.grund)?.knopf)
    .map(g => `<div class="bq-neben">${ampelPlakette(g.stufe, g.wort, { titel: g.titel })}${grundKnopf(z, g)}</div>`).join('');
}
/** Knopf eines Zusatzgrunds (lib/bestell-zusatzgruende.mjs), z. B. "vermutlich versendet". */
function grundKnopf(z, a) {
  if (!a.zusatz || istNurLesend()) return '';
  // Ein Knopf oder mehrere ({ text, href?, aktion?, leise? }); `aktion` geht beim Klick an das Modul zurueck.
  return [zusatzGrund(a.grund)?.knopf?.(z)].flat().filter(k => k?.text).map(k => (k.href ? ` <a class="btn btn-sm" href="${esc(k.href)}">${esc(k.text)}</a>`
    : ` <button type="button" class="btn btn-sm${k.leise ? ' btn-ghost' : ''}" data-bq-grund="${esc(a.grund)}" data-bq-aktion="${esc(k.aktion || '')}" data-bq-order="${esc(z.orderId)}">${esc(k.text)}</button>`)).join('');
}
/** Naechster Handgriff: bei Rot/Gelb der Handgriff der Ampel ("Lieferanten anrufen · heute"), sonst der Arbeitsstand. */
function handgriffHtml(z, { fett = false } = {}) {
  const a = ampelVon(z);
  if (!a.stufe) return fett ? `<strong class="bq-handgriff">${esc(klartext(arbeitsstand(z).naechstes))}</strong>` : esc(klartext(arbeitsstand(z).naechstes));
  const griff = klartext(handgriffText(a));
  // Nur der eine Handgriff: der Arbeitsstand darunter sagte dasselbe noch einmal in anderen Worten.
  return `<strong class="bq-handgriff">${esc(griff)}</strong>${grundKnopf(z, a)}`;
}

const pruefgruende = (z, art) => kontrollGruende(z, { art, lieferantName });

function arbeitsstand(z) { return z.warenarbeit || bestellArbeitsstand(z); }
/** Anzeige: interne Bezeichnung in das Wort aus BEGRIFFE.md uebersetzen (wie auf Heute). */
const klartext = t => String(t || '').replaceAll('Großhändler-ID', 'Lieferanten-Artikelnummer');
function sichtbarerFortschritt(z) { return z.warenarbeit ? z.warenarbeit.fortschritt : z.fortschritt; }

function bestellzeileGefiltert(zeilen, params) {
  const art = params.get('bart') || 'alle';
  const filter = params.get('bfilter') || 'nicht_fertig';
  const q = (params.get('bq') || '').trim().toLowerCase();
  // Neueste Bestellung oben (Inhabervorgabe 2026-10-22) - vorher Kundenname A-Z.
  const sort = params.get('bsort') || STANDARD_SORT;
  const dir = params.get('bdir') || (sort === 'kundenname' ? 'asc' : 'desc');
  // "Nicht fertig" laesst fertige Bestellungen drin - sie landen im Bereich "Erledigt" (istErledigt).
  let liste = zeilenNachArt(zeilen, art).filter(z => filter === 'nicht_fertig' ? !z.testbestellung && !z.storniert
    : filter === 'pruefen' ? pruefgruende(z, art).length > 0
    : filter === 'fertig' ? (istErledigt(z) && !z.testbestellung)
    : filter === 'offen' ? bestellZahlungOffen(z)
    : filter === 'bezahlt' ? z.zahlungsstatus === 'PAID'
    : filter === 'unerfuellt' ? ['UNFULFILLED', 'PARTIALLY_FULFILLED', null].includes(z.fulfillmentstatus)
    : filter === 'storniert' ? z.storniert
    : filter === 'beratung' ? z.beratungOffen
    : filter === 'muster' ? (z.tags.typ.some(t => /muster/i.test(t)) || (z.auftrag?.positionen || []).some(p => p.istMuster))
    : filter === 'test' ? z.testbestellung
    : !z.testbestellung);
  // Auch Produkt und Farbe: "wer hat das Regalia-Muster bestellt?" findet sich so ohne Aufklappen.
  if (q) liste = liste.filter(z => bqFeldTreffer([z.orderName, z.kundenname, z.email, z.telefon, z.kundenId, z.kanal, z.zustellmethode, z.zahlungsstatus, z.fulfillmentstatus, ...(z.tags.beratung || []), ...(z.tags.typ || []), ...(z.tags.sonstige || []),
    ...(z.auftrag?.positionen || []).flatMap(p => [p.titel, p.farbe])], q));
  const cmp = {
    datum: z => z.datum || '', orderName: z => z.orderName || '', kundenname: z => (z.kundenname || '').toLowerCase(),
    gesamtbetrag: z => z.gesamtbetrag ?? -Infinity, zahlungsstatus: z => z.zahlungsstatus || '', fulfillmentstatus: z => z.fulfillmentstatus || '', anzahlArtikel: z => z.anzahlArtikel ?? 0,
    fortschritt: z => sichtbarerFortschritt(z)?.minStufe ?? 0,
  }[sort] || (z => z.datum || '');
  // Die Ampel je Zeile einmal rechnen - Sortierung, Abschnitt und Anzeige lesen dasselbe Ergebnis.
  const stornos = stornoIds();
  liste = liste.map(mitAbgleich).map(z => ({ ...z, bestellAmpel: bestellAmpel(z, { lieferantName, lieferzeitFuer, stornos, art }) }));
  // Voreinstellung: rot, dann gelb, dann ruhig; je Stufe die aelteste zuerst.
  if (sort === 'wichtigkeit') return sortiereNachAmpel(liste);
  const vz = dir === 'asc' ? 1 : -1;
  const namen = new Intl.Collator('de', { sensitivity: 'base', numeric: true });
  liste = [...liste].sort((a, b) => {
    if (sort === 'kundenname') {
      if (!a.kundenname || !b.kundenname) return Number(!a.kundenname) - Number(!b.kundenname);
      return namen.compare(sortKundenname(a.kundenname), sortKundenname(b.kundenname)) * vz
        || namen.compare(bestellKundenKey(a), bestellKundenKey(b))
        || String(b.datum || '').localeCompare(String(a.datum || ''));
    }
    const av = cmp(a), bv = cmp(b);
    return av < bv ? -vz : av > bv ? vz : 0;
  });
  return liste;
}

function fortschrittKlasse(stufe) {
  if (stufe === 'erledigt' || stufe === 'keine') return 'erledigt';
  if (stufe === 'offen') return 'offen';
  return 'unterwegs';
}

/**
 * Versand: der Stand kommt aus dem Auftragsfluss, Shopify nur als Hinweis. Steht die Ware dort
 * schon "An Kunden raus", hiess es in derselben Zeile sonst zugleich "Noch nicht versandt".
 */
function versandZelle(z) {
  if (z.versandHinweis) return `<span class="small muted" title="Im Auftragsfluss an Kunden raus – in Shopify ist keine Sendung gebucht.">in Shopify nicht gebucht</span>`;
  return statusText(z.fulfillmentstatus, VERSAND_TEXT);
}

function wertText(v) { return v === null || v === undefined ? '<span class="small muted">nicht hinterlegt</span>' : esc(v); }

/**
 * Unter den Details (Benutzer 06.12.2026): Ein naechster Schritt - der steht oben in der Zeitleiste. Hier bleibt sichtbar
 * nur, was kein Statussprung ist (Ratgeber, Aufkleber, Termintext, Weg zur Rueckrufliste); die Statusknoepfe
 * stehen eingeklappt unter "Stand von Hand setzen". Die data-Attribute sind unveraendert (Klick-Handler).
 */
function bestellzeileAktionen(z) {
  // Rolle "lesen" darf nichts aendern - der Server lehnt ab, die Knoepfe
  // endeten in einer Fehlermeldung. Der Weg zur Rueckrufliste bleibt, das
  // ist nur Navigation.
  const lesend = istNurLesend();
  const af = ['bestellt', 'geliefert', 'raus'];
  const fertig = !lesend && !z.fertig && z.anzahlArtikel;
  const vonHand = lesend ? '' : `<details class="bq-vonhand"><summary>Stand von Hand setzen …</summary>
    <p class="small muted">Nur nötig, wenn der Ablauf oben nicht passt. Gilt für alle Artikel der Bestellung.</p>
    <div class="btn-row">
      ${af.map(s => `<button type="button" class="btn btn-sm btn-ghost" data-bq-af="${esc(z.orderId)}" data-bq-af-status="${s}" title="${esc(`Alle Artikel dieser Bestellung auf „${AF_STATUS_LABEL[s]}“`)}">${esc(AF_STATUS_LABEL[s])}${s === 'raus' ? '…' : ''}</button>`).join('')}
      ${fertig ? `<button type="button" class="btn btn-sm btn-ghost" data-bq-fertig="${esc(z.orderId)}">Kunde fertig …</button>` : ''}
    </div></details>`;
  const sichtbar = [
    (z.auftrag?.positionen || []).some(p => p?.istMuster) ? `<button type="button" class="btn btn-sm" data-bq-etiketten="${esc(z.orderId)}">Aufkleber drucken</button>` : '',
    !lesend && !z.storniert ? terminKnopfHtml(z) : '',
    ratgeberKnopf(z.auftrag, z.orderId),
    z.beratungOffen || z.rueckrufThema ? `<a class="btn btn-sm" href="#/kunden?tab=rueckrufe">Zur Rückrufliste →</a>` : '',
  ].join('');
  return `${lieferzeitFormular(z)}${sichtbar.trim() ? `<div class="btn-row bq-aktionen">${sichtbar}</div>` : ''}${vonHand}`;
}

/** "Kunde fertig": alle Positionen einer Bestellung auf Erledigt - mit Rueckfrage,
 * kein stiller Massenwechsel. Protokolleintrag laeuft serverseitig (merke()). */
async function kundeFertigSetzen(orderId) {
  const zeile = (kunden.bestellungen?.zeilen || []).find(z => z.orderId === orderId);
  const ids = (zeile?.auftrag?.positionen || []).filter(p => p.lineItemId).map(p => p.lineItemId);
  if (!ids.length) return;
  const test = zeile.auftrag?.testbestellung;
  // Ware, die "raus" uebersprungen hat: Rueckfrage mit vorab angehakter Kundenmail (w-276).
  const kandidaten = kundenmailKandidaten({ ...zeile.auftrag, id: orderId }, await auftragsstatusPositionen() || {}, ids);
  let kundeInformieren = false;
  if (kandidaten.length) {
    const wahl = await kundenmailFrage({ titel: `Kunde fertig · ${zeile.orderName}`, kandidaten,
      text: `Alle ${ids.length} Artikel dieser Bestellung auf „Erledigt“ setzen? In Shopify wird die Bestellung als versendet gebucht, falls noch nicht geschehen.` });
    if (wahl === null) return;
    kundeInformieren = wahl;
  } else if (!window.confirm(`${zeile.orderName}: alle ${ids.length} Artikel dieser Bestellung wirklich auf „Erledigt" setzen?${test ? '' : '\n\nIn Shopify wird die Bestellung als versendet gebucht, falls noch nicht geschehen – ohne Mail an den Kunden.'}`)) return;
  try {
    const r = await fetch('/api/kunden/bestellung-fertig', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderId, lineItemIds: ids, notiz: 'Kunde fertig (Sammelschritt, Bestellliste)', kundeInformieren }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast(`Fehler: ${j.error || r.status}`, 'crit'); return; }
    const rm = versandRueckmeldung(`${zeile.orderName}: ${j.anzahl} Artikel abgeschlossen`, j.shopify);
    toast(rm.text, rm.ton, rm.ton ? { dauer: 9000 } : {});
    kunden.bestellungen = null;
    einkauf.auftragsstatus = null;
    ensureKundenBestellungen();
    render();
  } catch (e) { toast(`Fehler: ${e.message}`, 'crit'); }
}

/** E-Mail und Telefon in einer Spalte - zwei eigene Spalten sprengten die Breite. */
function kontaktZelle(z) {
  const teile = [];
  if (z.email) teile.push(`<a href="mailto:${esc(z.email)}">${esc(z.email)}</a> <button type="button" class="btn btn-sm btn-ghost" data-kopiertext="${esc(z.email)}">Kopieren</button>`);
  if (z.telefon) teile.push(`${telLink(z.telefon)} <button type="button" class="btn btn-sm btn-ghost" data-kopiertext="${esc(z.telefon)}">Kopieren</button>`);
  return teile.length ? teile.join('<br>') : '<span class="small muted">kein Kontakt hinterlegt</span>';
}

/**
 * Selten gebrauchte Angaben (Kunden-ID, Kanal, Zustellmethode, Artikelzahl,
 * Tags) standen als eigene Spalten in der Tabelle - fuenfzehn Spalten, die
 * niemand ohne Scrollen ueberblickt. Sie stehen jetzt in der aufgeklappten
 * Zeile; die Suche findet sie weiterhin.
 */
function weitereAngaben(z, tagListe) {
  const zeile = (label, wert) => `<div><span class="small muted">${esc(label)}</span><div>${wert}</div></div>`;
  return `<div class="bq-weitere">
    ${zeile('Kunden-ID', wertText(z.kundenId))}
    ${zeile('Kanal', statusText(z.kanal, KANAL_TEXT))}
    ${zeile('Zustellmethode', wertText(z.zustellmethode))}
    ${zeile('Artikel', String(z.anzahlArtikel ?? '–'))}
    ${zeile('Tags', tagListe.length ? tagListe.map(t => `<span class="tag">${esc(t)}</span>`).join(' ') : '<span class="small muted">keine</span>')}
  </div>`;
}

/**
 * Was bestellt wurde, ohne Aufklappen (Inhaber 2026-10-13): bei Mustern Produkt und Farben und
 * woher sie kommen, bei Ware die Artikel. Steht unter der Zeile ueber die ganze Breite.
 */
function inhaltHtml(z, { kurz = false, karte = false } = {}) {
  const i = bestellinhalt(z.auftrag?.positionen);
  const zeilen = [];
  if (i.muster.anzahl) {
    zeilen.push(`<div class="bq-inhalt-zeile"><span class="bq-art">${esc(i.muster.anzahl === 1 ? '1 Muster' : `${i.muster.anzahl} Muster`)}</span> <span class="bq-was">${esc(i.muster.text)}</span>${i.muster.herkunft ? ` <span class="bq-herkunft">${esc(i.muster.herkunft)}</span>` : ''}${kurz ? '' : `<button type="button" class="btn btn-sm btn-ghost bq-aufkleber" data-bq-musteretiketten-open="${esc(z.orderId)}">Musteraufkleber ansehen</button>`}</div>`);
  }
  if (i.ware.anzahl && karte) {
    // Karte: eine Zeile je Artikel, hoechstens zwei, der Rest als "+N weitere" (Details zeigen alles).
    const w = wareZeilen(z.auftrag?.positionen, { max: 2 });
    zeilen.push(`<div class="bq-inhalt-zeile bq-artikel"><span class="bq-art bq-art-ware">${esc(i.ware.anzahl === 1 ? '1 Artikel' : `${i.ware.anzahl} Artikel`)}</span><span class="bq-artikelliste">${w.zeilen.map((t, n) => `<span class="bq-artikelzeile"><span class="bq-was" title="${esc(t)}">${esc(t)}</span>${w.mehr && n === w.zeilen.length - 1 ? `<span class="bq-mehr">+${w.mehr} weitere</span>` : ''}</span>`).join('')}</span></div>`);
  } else if (i.ware.anzahl) {
    zeilen.push(`<div class="bq-inhalt-zeile"><span class="bq-art bq-art-ware">${esc(i.ware.anzahl === 1 ? '1 Artikel' : `${i.ware.anzahl} Artikel`)}</span> <span class="bq-was">${esc(i.ware.text)}</span></div>`);
  }
  if (z.musterAutomatik) zeilen.push(musterAutomatikHtml(z.musterAutomatik, { kurz }));
  return zeilen.join('');
}

const heuteBerlin = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());

/**
 * Was die Auftragsbestaetigung zur Lieferung sagt (Inhaber 05.12.2026): steht an der Bestellung, solange die
 * Ware beim Lieferanten ist - fuer die Auskunft am Telefon. Dahinter, ob es zur Lieferzeit im Shop passt
 * (lib/lieferzeit-abgleich.mjs). Reine Anzeige: bestaetigt wird der Termin weiter nur unter "AB pruefen".
 */
function abInfoHtml(z, { kurz = false } = {}) {
  if (z.storniert) return '';
  const liste = abAuskuenfte(z.auftrag?.positionen, p => z.positionsstatus?.[p.lineItemId] || null, { direktVon: p => gehtDirekt(p, z.positionsstatus?.[p.lineItemId]) });
  // Kettler-Weg (Issue #2927): hat der Lieferant laut AB/Lieferschein das Kettelmass statt des Bestellmasses genommen?
  const masse = (z.auftrag?.positionen || []).map(p => ({ p, b: kettelmassBefund(z.positionsstatus?.[p.lineItemId] || null) }))
    .filter(x => x.b && (x.b.ergebnis === 'kettelmass' || x.b.ergebnis === 'abweichung' || (!kurz && x.b.ergebnis === 'passt')));
  const massHtml = masse.map(({ p, b }) => `<div class="bq-ab" title="${esc(b.text)}"><span class="${b.ergebnis === 'passt' ? 'bq-ab-termin' : 'bq-ab-vorbei'}">${esc(p.titel && masse.length > 1 ? `${p.titel}: ` : '')}${esc(b.kurz)}</span></div>`).join('');
  if (!liste.length) return massHtml;
  const abgleich = new Map(lieferzeitAbgleiche(z).map(a => [a.lineItemId, a]));
  // Liegt der Termin der AB schon hinter uns und die Ware ist noch nicht da: sagen, bevor ihn jemand am Telefon nennt.
  // "Versand ab Werk" zaehlt mit Laufzeit (abErwartetBis) - wie die Ampel, die bis dahin "Im Plan" sagt.
  const heute = heuteBerlin();
  return liste.map((a) => {
    const g = abgleich.get(a.lineItemId);
    const artikel = liste.length > 1 && a.titel ? `${a.titel}: ` : '';
    const bis = a.tag ? abErwartetBis(a.tag, a.angaben) || a.tag : null;
    const vorbei = bis && bis < heute ? ' <span class="bq-ab-vorbei">Termin vorbei</span>' : '';
    return `<div class="bq-ab" title="${esc(a.text)}"><span class="bq-ab-termin">${esc(artikel)}${esc(a.kurz)}</span>${vorbei}${g && !(kurz && g.stand === 'passt') ? ` <span class="bq-ab-shop ${esc(g.stand)}" title="${esc(g.text)}">${esc(g.kurz)}</span>` : ''}</div>`;
  }).join('') + massHtml;
}

/** Letzter Vermerk "Kunde ueber Liefertermin informiert" - steht als Notiz im Verlauf der Bestellung. */
function terminMitgeteilt(z) {
  return (z.verlaufNotizen || []).filter(n => String(n?.text || '').startsWith(KUNDE_INFORMIERT_VERMERK)).at(-1) || null;
}

/**
 * Gilt der Vermerk noch? Nur wenn er jeden Termin der Nachricht von heute nennt (lib/ab-termin.mjs
 * terminSchonMitgeteilt) - sonst muss der neue raus. Der Server sperrt den Versand nach derselben Regel.
 */
function terminMitgeteiltAktuell(z, n) {
  const schon = terminMitgeteilt(z);
  return Boolean(schon && n && terminSchonMitgeteilt(schon.text, n.vermerk));
}

/**
 * Fertiger Text fuer den Kunden aus der Auftragsbestaetigung (lib/lieferzeit-abgleich.mjs terminNachricht): nur fuer
 * Ware mit Termin, die noch beim Lieferanten ist. Der Server rechnet denselben Text und Vermerk.
 */
const terminNachrichtFuer = z => terminNachricht(z);

function terminKnopfHtml(z) {
  const n = terminNachrichtFuer(z);
  if (!n) return '';
  return `<button type="button" class="btn btn-sm" data-bq-termin-kunde="${esc(z.orderId)}" title="Fertiger Text aus der Auftragsbestätigung – gesendet wird nichts automatisch">Liefertermin an Kunden…${terminMitgeteiltAktuell(z, n) ? ' ✓' : ''}</button>`;
}

/**
 * Dialog "Liefertermin an den Kunden": Text gegenlesen und anpassen, dann kopieren, im Mailprogramm oeffnen oder
 * per Klick vom Firmenpostfach senden (Inhaber 05.12.2026). Von selbst geht nichts raus; der Server prueft alles
 * noch einmal (Empfaenger aus den Bestelldaten, derselbe Termin nie zweimal) und schreibt den Vermerk in den Verlauf.
 */
function oeffneTerminNachricht(orderId) {
  const z = (kunden.bestellungen?.zeilen || []).find(x => x.orderId === orderId);
  const n = z ? terminNachrichtFuer(z) : null;
  if (!n) { toast('Zu dieser Bestellung nennt keine Auftragsbestätigung einen Termin.', 'warn'); return; }
  const schon = terminMitgeteilt(z);
  const aktuell = terminMitgeteiltAktuell(z, n);
  const wann = schon ? `${esc(fmtDate(schon.am))}${schon.von ? ` (${esc(schon.von)})` : ''}` : '';
  // Abgelaufener Termin: der Text nennt ihn noch als "voraussichtlich" - per Klick geht er so nicht mehr raus.
  const vorbei = terminVorbei(n, heuteBerlin());
  const stand = aktuell ? `Schon mitgeteilt am ${wann}.`
    : vorbei ? `Der Termin der Auftragsbestätigung (${esc(fmtDate(vorbei))}) ist schon vorbei – bitte erst beim Lieferanten nachfragen. Per Klick wird dieser Text nicht gesendet.`
      : schon ? `Zuletzt mitgeteilt am ${wann} – damals mit anderem Termin. Bitte den neuen Termin mitteilen.`
        : 'Der Termin ist die Angabe des Herstellers – bitte kurz gegenlesen, bevor der Text rausgeht.';
  const mail = /^[^@\s]+@[^@\s]+$/.test(String(z.email || '')) ? z.email : '';
  const telefon = /\d{4}/.test(String(z.telefon || '')) ? z.telefon : '';
  // Senden nur mit Adresse, nur solange dieser Termin dem Kunden noch nicht mitgeteilt ist - und nie einen abgelaufenen.
  const darfSenden = Boolean(mail) && !aktuell && !vorbei && !istNurLesend();
  textDialog({ titel: `Liefertermin an den Kunden · ${z.orderName}`, an: mail, telefon, betreff: n.betreff, text: n.text, bearbeitbar: darfSenden,
    nachher: `<p class="small" data-ab-mitgeteilt>${stand}</p>
      <p class="btn-row">${darfSenden ? '<button type="button" class="btn btn-sm btn-primary" data-ab-senden>Jetzt per E-Mail senden</button>' : ''}<button type="button" class="btn btn-sm" data-ab-vermerken>${aktuell ? 'Noch einmal als mitgeteilt vermerken' : 'Als mitgeteilt vermerken'}</button></p>` });
  const schliessen = () => { document.querySelector('#dialogRoot').innerHTML = ''; };
  const knopf = document.querySelector('#dialogRoot [data-ab-vermerken]');
  knopf?.addEventListener('click', async () => {
    knopf.disabled = true;
    // Notiz im Verlauf der Bestellung: wer wann - damit niemand dem Kunden denselben Termin zweimal schreibt.
    if (await setzeSchritt(orderId, 'notiz', { notiz: n.vermerk, meldung: 'Vermerkt – steht im Verlauf der Bestellung' })) schliessen();
    else knopf.disabled = false;
  });
  const senden = document.querySelector('#dialogRoot [data-ab-senden]');
  senden?.addEventListener('click', async () => {
    const text = document.getElementById('abTxt')?.value ?? '';
    if (!text.trim()) { toast('Der Text der E-Mail ist leer.', 'crit'); return; }
    if (!window.confirm(`E-Mail jetzt vom Firmenpostfach senden?\n\nAn: ${mail}\nBetreff: ${n.betreff}`)) return;
    senden.disabled = true;
    try {
      const antwort = await orgSchreiben('/api/kunden/liefertermin-senden', { orderId, vermerk: n.vermerk, betreff: n.betreff, text });
      const kopie = antwort?.kopie ? ` (Kopie an ${antwort.kopie})` : '';
      if (antwort?.verlaufFehler) toast(`E-Mail an ${antwort.an} verschickt${kopie} – Vermerk nicht gespeichert: ${antwort.verlaufFehler}`, 'warn', { dauer: 9000 });
      else toast(`E-Mail an ${antwort?.an || mail} verschickt${kopie} – steht im Verlauf der Bestellung`);
      schliessen();
      await ladeNeu();
    } catch (err) {
      toast(`Nicht verschickt: ${err.message}`, 'crit', { dauer: 9000 });
      senden.disabled = false;
    }
  });
}

/** Reine Musterbestellung ohne Betrag: "kostenlos" sagt mehr als "0,00 €". */
function betragText(z) {
  if (!z.gesamtbetrag && bestellinhalt(z.auftrag?.positionen).art === 'muster') return '<span class="small muted">kostenlos</span>';
  return geldText({ betrag: z.gesamtbetrag, waehrung: z.waehrung });
}

/**
 * Abhaken (Inhaber 2026-10-22): erledigte Bestellungen rutschen in den eingeklappten
 * Bereich "Erledigt" - gemeinsam fuer alle, ohne Shopify-Buchung (das macht "Kunde fertig").
 */
/** Erledigt: von Hand abgehakt oder in Shopify/Auftragsfluss abgeschlossen (Abgleich laeuft serverseitig). */
// Auch in Shopify archiviert oder voll erstattet (#1698) - ausgeblendet ohne den eigenen Haken.
function automatischErledigt(z) { return bestellungAusgeblendet({ ...z, abgehakt: null }); }
// Ein Haken ohne Versandbuchung haelt nur 7 Tage: danach kommt die Bestellung gelb zurueck (Benutzer 04.12.2026).
// Ein offenes Storno haelt sie in der Arbeitsliste: sonst zaehlt "Heute" etwas, das hier niemand sieht.
function istErledigt(z) { return offeneStornos(z.orderId).length ? false : z.warenarbeit ? z.warenarbeit.abgeschlossen : bestellungAusgeblendet(z) && !hakenUeberfaellig(z); }
export function bestellungenOffen({ art = 'alle' } = {}) {
  if (art === 'ware') return shopBestellarbeit(kunden.bestellungen, { stornos: stornoIds() }).offen;
  return kunden.bestellungen?.verfuegbar ? zeilenNachArt(kunden.bestellungen.zeilen, art).filter(z => !z.testbestellung && !z.storniert && !istErledigt(z)).length : null;
}

function hakenKnopf(z) {
  if (!z.abgehakt && automatischErledigt(z)) return '<span class="bq-haken-auto" title="In Shopify bzw. im Auftragsfluss abgeschlossen">✓</span> ';
  if (istNurLesend()) return '';
  return z.abgehakt
    ? `<button type="button" class="btn btn-sm btn-ghost bq-haken" data-bq-haken="${esc(z.orderId)}" data-bq-haken-wert="0" title="Zurück in die offene Liste" aria-label="${esc(`${z.orderName} zurückholen`)}">↩</button> `
    : `<button type="button" class="btn btn-sm btn-ghost bq-haken" data-bq-haken="${esc(z.orderId)}" data-bq-haken-wert="1" title="Abhaken – nur aus der Arbeitsliste, ohne Versandbuchung" aria-label="${esc(`${z.orderName} abhaken`)}">☐</button> `;
}

async function hakenSetzen(orderId, erledigt) {
  const zeile = (kunden.bestellungen?.zeilen || []).find(z => z.orderId === orderId);
  if (!zeile) return;
  const vorher = zeile.abgehakt;
  zeile.abgehakt = erledigt ? { zeit: new Date().toISOString() } : null;
  render();
  try {
    const r = await fetch('/api/kunden/bestellung-abhaken', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderId, erledigt }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.status);
    zeile.abgehakt = j.abgehakt;
    toast(erledigt ? `${zeile.orderName} abgehakt` : `${zeile.orderName} wieder offen`);
  } catch (e) {
    zeile.abgehakt = vorher;
    toast(`Fehler: ${e.message}`, 'crit');
  }
  render();
}

/*
 * "Lieferzeit angefragt" (Inhaber 08.12.2026): beim Lieferanten nachgefragt, wie lange die Ware braucht - direkt
 * gekettelt zum Kunden, als Zuschnitt zu uns/zum Kettler oder beides. Rein lokal (operations/lib/lieferzeitanfragen.mjs).
 * Die Tage seit der Anfrage stehen dabei; ohne Antwort ab dem dritten Tag bernsteinfarben, damit Nachhaken auffaellt.
 */
const LZ_WEG = { direkt: 'direkt zum Kunden', zu_uns: 'zu uns/Kettler', beide: 'beide Wege' };
const LZ_NACHHAKEN_TAGE = 3;
const berlinTag = d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(d);
export function lieferzeitTage(anfrage, jetzt = new Date()) {
  const t = new Date(anfrage?.zeit || '');
  if (Number.isNaN(t.getTime())) return null;
  return Math.max(0, Math.round((Date.parse(berlinTag(jetzt)) - Date.parse(berlinTag(t))) / 86400000));
}
export function lieferzeitChip(z, jetzt = new Date()) {
  const a = z?.lieferzeitAnfrage;
  if (!a) return '';
  const tage = lieferzeitTage(a, jetzt);
  const seit = tage === null ? '' : tage === 0 ? 'heute' : tage === 1 ? 'seit 1 Tag' : `seit ${tage} Tagen`;
  const nachhaken = !a.antwort && tage !== null && tage >= LZ_NACHHAKEN_TAGE;
  const teile = ['Lieferzeit angefragt', LZ_WEG[a.weg] || '', seit, a.antwort || ''].filter(Boolean);
  const titel = `Angefragt am ${fmtDate(a.zeit)}${a.von ? ` von ${a.von}` : ''}${nachhaken ? ' – noch keine Antwort, nachhaken' : ''}`;
  return `<span class="badge bq-lz${nachhaken ? ' nachhaken' : ''}" title="${esc(titel)}">${esc(teile.join(' · '))}</span>`;
}
function lieferzeitFormular(z) {
  if (istNurLesend() || z.storniert || !bestellinhalt(z.auftrag?.positionen).ware.anzahl) return '';
  const a = z.lieferzeitAnfrage;
  const knopf = `<button type="button" class="btn btn-sm${a ? ' btn-ghost' : ''}" data-bq-lz="${esc(z.orderId)}">${a ? 'Ändern …' : 'Lieferzeit angefragt …'}</button>`;
  return `<div class="btn-row bq-lz-box">${a ? lieferzeitChip(z) : '<span class="small muted">Beim Lieferanten nach der Lieferzeit gefragt?</span>'}${knopf}</div>`;
}
/*
 * Eingabe im Dialog (#dialogRoot), nicht in der Liste: die Liste wird still neu gezeichnet (Abgleich, Meldungen),
 * ein Textfeld darin verloere dabei das Getippte.
 */
function oeffneLieferzeitDialog(orderId) {
  const z = (kunden.bestellungen?.zeilen || []).find(x => x.orderId === orderId);
  if (!z) return;
  const a = z.lieferzeitAnfrage;
  const root = document.querySelector('#dialogRoot');
  root.innerHTML = `<div class="dialog-backdrop" data-close-dialog><div class="dialog" role="dialog" aria-modal="true" aria-labelledby="lzTitel" data-dialog>
    <h2 id="lzTitel">Lieferzeit angefragt · ${esc(z.orderName)}</h2>
    <p class="small muted">${a ? `Angefragt am ${esc(fmtDate(a.zeit))}${a.von ? ` von ${esc(a.von)}` : ''}. Ändern lässt die Tage weiterzählen.` : 'Vermerkt nur hier im Control Center – es wird nichts gesendet und nichts in Shopify geändert.'}</p>
    <p><label class="small" for="lzWeg">Für welchen Weg?</label><br><select id="lzWeg">${Object.entries(LZ_WEG).map(([k, t]) => `<option value="${k}"${(a?.weg || 'beide') === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></p>
    <p><label class="small" for="lzAntwort">Antwort des Lieferanten (optional)</label><br><input id="lzAntwort" type="text" maxlength="200" style="width:100%" value="${esc(a?.antwort || '')}" placeholder="z. B. Rückmeldung: 2 Wochen"></p>
    <div class="actions"><button type="button" class="btn" data-close-dialog>Abbrechen</button>
      ${a ? '<button type="button" class="btn" data-lz-weg-damit>Zurücknehmen</button>' : ''}
      <button type="button" class="btn btn-primary" data-lz-speichern>${a ? 'Speichern' : 'Lieferzeit angefragt'}</button></div>
  </div></div>`;
  const schliessen = () => { root.innerHTML = ''; };
  const senden = async (knopf, angefragt) => {
    knopf.disabled = true;
    try {
      const j = await orgSchreiben('/api/kunden/lieferzeit-anfrage', { orderId, angefragt, weg: root.querySelector('#lzWeg')?.value || 'beide', antwort: root.querySelector('#lzAntwort')?.value || '' });
      z.lieferzeitAnfrage = j.lieferzeitAnfrage;
      toast(angefragt ? `${z.orderName}: Lieferzeit angefragt` : `${z.orderName}: Lieferzeit-Anfrage zurückgenommen`);
      schliessen();
      render();
    } catch (e) {
      toast(`Nicht gespeichert: ${e.message}`, 'crit');
      knopf.disabled = false;
    }
  };
  const speichern = root.querySelector('[data-lz-speichern]');
  speichern.addEventListener('click', () => senden(speichern, true));
  const wegDamit = root.querySelector('[data-lz-weg-damit]');
  wegDamit?.addEventListener('click', () => senden(wegDamit, false));
  root.querySelector('#lzWeg')?.focus();
}

// Von Hand gemeldet (Zeitleiste "Falsch geliefert – Kunde anrufen"): rot, bis der Rueckruf erledigt ist.
const RUECKRUF_STAND = { offen: 'Kunde anrufen', nicht_erreicht: 'Kunde nicht erreicht – nochmal anrufen', angerufen: 'Kunde angerufen' };
function rueckrufMarke(z) {
  if (!z.rueckrufThema) return '';
  return `<div><a class="badge level-kritisch" style="white-space:normal;border-radius:8px" href="#/kunden?tab=rueckrufe&auftrag=${encodeURIComponent(z.orderId)}" onclick="event.stopPropagation()" title="Zur Rückrufliste – dort abhaken">${esc(z.rueckrufThema)} · ${esc(RUECKRUF_STAND[z.rueckrufStatus] || RUECKRUF_STAND.offen)}</a></div>`;
}

/**
 * @param opt.kompakt  Einzeiler fuer "Wartet auf Lieferant": ohne Inhaltszeile, bis die Zeile aufgeklappt wird.
 */
function bestellzeileHtml(z, { kompakt = false } = {}) {
  const offen = kunden.erweitert.has(z.orderId);
  const offenKlasse = offen ? ' offen' : '';
  const tagListe = [...z.tags.beratung, ...z.tags.typ, ...z.tags.sonstige];
  const pk = fortschrittKlasse(sichtbarerFortschritt(z)?.stufe);
  // Zugeklappt die Kurzform, aufgeklappt die ganze Musterbestellung (wann, was, an wen).
  const inhalt = kompakt && !offen ? '' : inhaltHtml(z, { kurz: !offen });
  const grund = '';
  return `<tr class="bq-row${kompakt ? ' bq-kompakt' : ''}${offenKlasse}${inhalt ? ' mit-inhalt' : ''}" data-bq-toggle="${esc(z.orderId)}" tabindex="0" role="button" aria-expanded="${kunden.erweitert.has(z.orderId)}" aria-label="Bestellung ${esc(z.orderName)} von ${esc(z.kundenname)} auf- oder zuklappen">
      <td data-l="Bestellnr.">${ampelPunkt(z)}${hakenKnopf(z)}<a href="${esc(z.adminUrl)}" target="_blank" rel="noopener">${esc(z.orderName)}</a>${neuBadge(z)}${z.testbestellung ? ' <span class="badge plain">Test</span>' : ''}</td>
      <td data-l="Kunde">${z.kundenSchluessel ? `<a href="#" data-kunden-open="${esc(z.kundenSchluessel)}">${wertText(z.kundenname)}</a>` : wertText(z.kundenname)}${kompakt && !offen ? ` <span class="small muted">· ${fmtDate(z.datum)}</span>` : `<div class="small muted">${fmtDateTime(z.datum)} · ${betragText(z)}</div>`}${rueckrufMarke(z)}${grund}</td>
      <td data-l="Stand">${ampelGrund(z)}${lieferzeitChip(z) ? `<div>${lieferzeitChip(z)}</div>` : ''}<span class="bq-fortschritt ${pk}">${esc(ampelVon(z).wort && !ampelVon(z).stufe ? ampelVon(z).wort : arbeitsstand(z).stand)}</span>${z.zahlungsstatus !== 'PAID' ? `<div class="small">${statusText(z.zahlungsstatus, ZAHLUNG_TEXT)}</div>` : ''}${abInfoHtml(z, { kurz: kompakt && !offen })}${abgleichHtml(z, { kurz: kompakt && !offen })}</td>
      <td data-l="Nächster Schritt">${handgriffHtml(z)}</td>
    </tr>
    ${inhalt ? `<tr class="bq-inhalt${offenKlasse}" data-bq-toggle="${esc(z.orderId)}"><td colspan="4">${inhalt}</td></tr>` : ''}
    ${kunden.erweitert.has(z.orderId) ? `<tr class="bq-detail"><td colspan="4">${musteretikettenBlock(z)}${zeitleisteBlock(auftragAusZeile(z), { kontakt: true, ohneNummer: true })}<details><summary>Kontakt, Zahlung und weitere Angaben</summary>${kontaktZelle(z)}${weitereAngaben(z, tagListe)}</details><details><summary>Artikel und Beleg ansehen</summary>${kundenAuftragKarte(z.auftrag, { ohneStatus: true })}</details>${bestellzeileAktionen(z)}</td></tr>` : ''}`;
}

function bestellzeileKarte(z, gruppiert = false, { kompakt = false } = {}) {
  const offen = kunden.erweitert.has(z.orderId);
  const inhalt = kompakt && !offen ? '' : inhaltHtml(z, { kurz: !offen, karte: true });
  const pk = fortschrittKlasse(sichtbarerFortschritt(z)?.stufe);
  const a = ampelVon(z);
  // Einzeiler: Nummer, Kunde und worauf gewartet wird - Details erst nach dem Antippen.
  if (kompakt && !offen) return `<div class="row bq-karte bq-kompakt" data-bq-toggle="${esc(z.orderId)}" tabindex="0" role="button" aria-expanded="false" aria-label="Bestellung ${esc(z.orderName)} von ${esc(z.kundenname || 'unbekannt')} aufklappen">
    <div><div class="t">${ampelPunkt(z)}${esc(z.orderName)} · ${wertText(z.kundenname)}</div>
      <div class="m">${esc(a.wort || arbeitsstand(z).stand)} · ${esc(klartext(arbeitsstand(z).naechstes))}</div>${lieferzeitChip(z) ? `<div>${lieferzeitChip(z)}</div>` : ''}${abInfoHtml(z, { kurz: true })}${abgleichHtml(z, { kurz: true })}</div>
    <div class="r"><span class="small muted">▼</span></div>
  </div>`;
  // Eine abgegrenzte Karte je Bestellung (Inhaber 04.12.2026): oben eine Zeile - Punkt, Nummer, Kunde,
  // Datum und Betrag, rechts der naechste Schritt fett; darunter die Plaketten in einer Zeile (der
  // Stand nur klein dahinter) und die Artikel. Die Zahlung steht nur da, wenn sie vom Normalfall abweicht.
  const zahlung = z.zahlungsstatus !== 'PAID' ? ` · ${statusText(z.zahlungsstatus, ZAHLUNG_TEXT)}` : '';
  // Karte und aufgeklappte Details sind EINE Einheit (gleicher Rahmen, gleicher Ampelrand) - sonst haengt das Detail lose darunter.
  return `<div class="bq-einheit${offen ? ' offen' : ''}${a.stufe ? ` ${a.stufe}` : ''}"><div class="row bq-karte${a.stufe ? ` ampel-karte ${a.stufe}` : ''}" data-bq-toggle="${esc(z.orderId)}" tabindex="0" role="button" aria-expanded="${offen}" aria-label="Bestellung ${esc(z.orderName)} von ${esc(z.kundenname || 'unbekannt')} auf- oder zuklappen">
    <div class="bq-karte-inhalt">
      <div class="bq-kopf">
        <div class="t bq-id">${ampelPunkt(z)}${hakenKnopf(z)}${esc(z.orderName)}${neuBadge(z)}${gruppiert ? '' : ` · ${wertText(z.kundenname)}`}${z.testbestellung ? ' <span class="badge plain">Test</span>' : ''} <span class="bq-meta">${fmtDate(z.datum)} · ${betragText(z)}${zahlung}</span></div>
        <div class="bq-schritt">${handgriffHtml(z, { fett: true })}</div>
      </div>
      <div class="bq-plaketten">${ampelPlaketten(z)}${lieferzeitChip(z)}<span class="bq-fortschritt bq-stand ${pk}">${esc(arbeitsstand(z).stand)}</span></div>
      ${abInfoHtml(z)}${abgleichHtml(z)}
      ${rueckrufMarke(z)}${inhalt ? `<div class="bq-inhalt-mobil">${inhalt}</div>` : ''}
    </div>
    <div class="r"><span class="small muted">${offen ? 'zuklappen ▲' : 'Details ▼'}</span></div>
  </div>
  ${offen ? `<div class="bq-detail-mobil">${musteretikettenBlock(z)}${zeitleisteBlock(auftragAusZeile(z), { kontakt: true, ohneNummer: true })}<details><summary>Artikel und Beleg ansehen</summary>${kundenAuftragKarte(z.auftrag, { ohneStatus: true })}</details>${bestellzeileAktionen(z)}</div>` : ''}</div>`;
}

export function viewKundenBestellungen() {
  ensureKundenBestellungen();
  const d = kunden.bestellungen;
  if (!d && kunden.loadingBestellungen) return `<div class="empty">Lade Bestellungen …</div>`;
  if (d?.fehler) return stoerungState(d, 'Die Bestellliste');
  if (!d || !d.verfuegbar) return emptyState('Keine Bestelldaten verfügbar.', d?.hinweis || 'Bestellübersicht noch nicht exportiert.');
  const params = state.route.params;
  const art = ['ware', 'muster'].includes(params.get('bart')) ? params.get('bart') : 'alle';
  // Namen fuer den Teilstand-Satz ("fehlt noch: … (Lieferant)") wie in "Je Auftrag".
  // Auch die uebliche Lieferzeit je Lieferant (Ampel) kommt aus den Stammdaten - deshalb in jeder Art.
  ensureEinkaufLieferanten();
  // Stornos der Lieferanten und der Stand des Postfach-Laufs (Warnzeile). Die Abfrage sperrt derzeit niemanden: "einkauf" steht nicht in
  // ANSICHT_ROLLEN (kern/router.mjs), jede Rolle sieht sie, auch "lesen" - wie im frueheren Reiter "Belege". Sie griffe erst mit einem Eintrag dort.
  if (darfAnsicht('einkauf')) ensureBelege();
  const filter = params.get('bfilter') || 'nicht_fertig';
  const sort = params.get('bsort') || STANDARD_SORT;
  const dir = params.get('bdir') || (sort === 'kundenname' ? 'asc' : 'desc');
  const gefiltert = bestellzeileGefiltert(d.zeilen, params);
  // Auch eine offene Zahlung bleibt nach Versand oder manuellem Haken direkt sichtbar.
  const direkt = ['alle', 'pruefen', 'fertig', 'storniert', 'test', 'offen'].includes(filter);
  const zeilen = direkt ? gefiltert : gefiltert.filter(z => !istErledigt(z));
  // Ohne Suche nur die letzten 30 Tage - sonst wuechse "Erledigt" endlos. Aeltere findet die Suche.
  const grenze = Date.now() - ERLEDIGT_TAGE * 864e5;
  const erledigtAlle = direkt ? [] : gefiltert.filter(istErledigt).sort((a, b) => String(b.datum || '').localeCompare(String(a.datum || '')));
  const erledigt = params.get('bq') ? erledigtAlle : erledigtAlle.filter(z => Date.parse(z.datum) >= grenze);
  const erledigtAelter = erledigtAlle.length - erledigt.length;
  // Zwei Abschnitte in der offenen Arbeitsliste (Benutzer 04.12.2026): oben, wo wir dran sind (rot, gelb) mit
  // vollen Karten; darunter als Einzeiler, was nur wartet. Andere Filter bleiben eine Liste.
  const geteilt = filter === 'nicht_fertig';
  const dran = geteilt ? zeilen.filter(z => ampelVon(z).stufe) : zeilen;
  const ruhig = geteilt ? zeilen.filter(z => !ampelVon(z).stufe) : [];
  // Direktmuster nach der Frist (lib/muster-frist.mjs) warten nicht mehr auf den Lieferanten.
  const vermutlichDa = z => z.direktmuster?.erreicht === true && !z.direktmuster.restOffen && !z.naechsterSchritt?.rot;
  const wartet = ruhig.filter(z => !vermutlichDa(z));
  const beimKunden = ruhig.filter(vermutlichDa);
  const alleGruppen = sort === 'kundenname' ? gruppiereBestellzeilenNachKunde(dran) : null;
  // Seitenweise (25 Kunden bzw. 25 Bestellungen): die volle Liste samt Produktinhalt wurde
  // am Handy mehrere Meter lang (Codex-Audit 2026-10-19).
  const einheiten = alleGruppen || dran;
  const seiten = Math.max(1, Math.ceil(einheiten.length / BQ_SEITE));
  const seite = Math.min(seiten, Math.max(1, Number(params.get('bseite')) || 1));
  const ausschnitt = einheiten.slice((seite - 1) * BQ_SEITE, seite * BQ_SEITE);
  const gruppen = alleGruppen ? ausschnitt : null;
  const sichtbar = alleGruppen ? ausschnitt.flatMap(g => g.zeilen) : ausschnitt;
  const blaettern = seiten > 1 ? `<div class="bq-blaettern">
      <button type="button" class="btn btn-sm" ${seite <= 1 ? 'disabled' : ''} data-param="bseite" data-value="${seite > 2 ? seite - 1 : ''}">← Zurück</button>
      <span class="small muted">Seite ${seite} von ${seiten}</span>
      <button type="button" class="btn btn-sm" ${seite >= seiten ? 'disabled' : ''} data-param="bseite" data-value="${seite + 1}">Weiter →</button></div>` : '';
  // Kontrolle nur einmal (Benutzer 06.12.2026): die Zahl steht am Filter, kein eigener Kasten darueber.
  const pruefen = zeilenNachArt(d.zeilen, art).filter(z => pruefgruende(z, art).length).length;
  const filterKnopf = f => `<button type="button" class="chip" data-param="bfilter" data-value="${f === 'nicht_fertig' ? '' : f}" aria-pressed="${filter === f}">${esc(BQ_FILTER_LABEL[f])}${f === 'pruefen' && pruefen ? `<span class="chip-zahl bq-pruef-zahl">${pruefen}</span>` : ''}</button>`;
  const weitererFilterAktiv = FILTERCHIPS_WEITERE.includes(filter);
  const chips = `<div class="chips chips-zeile bq-filter-haupt" role="group" aria-label="Bestellarbeit filtern">
    ${FILTERCHIPS_KUNDEN.map(filterKnopf).join('')}
  </div>`;
  const chipsWeitere = `<details class="bq-filter-extra"${weitererFilterAktiv ? ' open' : ''}>
    <summary>Weitere Filter${weitererFilterAktiv ? ` · ${esc(BQ_FILTER_LABEL[filter])}` : ''}</summary>
    <div class="chips" role="group" aria-label="Weitere Bestellfilter">${FILTERCHIPS_WEITERE.map(filterKnopf).join('')}</div>
  </details>`;
  // Segmentschalter statt Chips: die Art ist eine andere Wahl als die Arbeitsliste und soll nicht gleich aussehen.
  const artWahl = `<div class="seg bq-seg" role="group" aria-label="Bestellart">
    ${[['ware', 'Waren'], ['muster', 'Muster'], ['alle', 'Waren und Muster']].map(([wert, label]) => `<button type="button" data-param="bart" data-value="${wert === 'alle' ? '' : wert}" aria-pressed="${art === wert}">${label}</button>`).join('')}
  </div>`;
  // Kein data-param hier: der generische Handler wuerde vorher greifen und nur
  // die Spalte setzen - die Richtung liesse sich dann nie umschalten.
  const sortHead = (feld, label) => `<th><button type="button" class="th-sort" data-bq-sort-toggle="${feld}" aria-label="Nach ${esc(label)} sortieren${sort === feld ? (dir === 'asc' ? ', aktuell aufsteigend' : ', aktuell absteigend') : ''}">${esc(label)}${sort === feld ? (dir === 'asc' ? ' ↑' : ' ↓') : ''}</button></th>`;
  const kopf = `<tr>${sortHead('orderName', 'Bestellung')}${sortHead('kundenname', 'Kunde')}${sortHead('fortschritt', 'Stand')}<th>Nächster Schritt</th></tr>`;
  const gruppenkopf = g => `<tr class="bq-gruppenkopf"><th colspan="4" scope="rowgroup"><span>${esc(g.name)}</span><span class="small muted">${plural(g.zeilen.length, 'Bestellung', 'Bestellungen')}</span></th></tr>`;
  // Ein Kunde, eine Bestellung (der Normalfall): keine eigene Kopfzeile - der Name stand sonst zweimal untereinander.
  const allein = g => g.zeilen.length === 1;
  // Mit Suchtext stehen erledigte Treffer (z. B. versandte #1120) gleich darunter aufgeklappt - vorher hiess es
  // oben "Keine Treffer", der Treffer lag zugeklappt im Erledigt-Bereich (Inhaber 07.12.2026).
  const leer = params.get('bq') && erledigt.length ? emptyState('Keine offene Bestellung dazu.', `${plural(erledigt.length, 'erledigter Treffer', 'erledigte Treffer')} direkt darunter.`)
    : geteilt && ruhig.length ? emptyState('Gerade ist bei uns nichts zu tun.', 'Alle offenen Bestellungen warten – siehe unten.') : emptyState('Keine Treffer.', '');
  const tabelle = dran.length ? gruppen
    ? gruppen.map(g => `<tbody class="bq-tbody-desktop bq-kundengruppe">${allein(g) ? bestellzeileHtml(g.zeilen[0]) : gruppenkopf(g) + g.zeilen.map(z => bestellzeileHtml(z)).join('')}</tbody>`).join('')
    : `<tbody class="bq-tbody-desktop">${sichtbar.map(z => bestellzeileHtml(z)).join('')}</tbody>`
    : `<tbody><tr><td colspan="4">${leer}</td></tr></tbody>`;
  const karten = dran.length ? gruppen
    ? gruppen.map(g => allein(g) ? bestellzeileKarte(g.zeilen[0])
      : `<section class="bq-kundengruppe-mobil"><h3>${esc(g.name)} <span class="small muted">· ${plural(g.zeilen.length, 'Bestellung', 'Bestellungen')}</span></h3>${g.zeilen.map(z => bestellzeileKarte(z, true)).join('')}</section>`).join('')
    : sichtbar.map(z => bestellzeileKarte(z)).join('')
    : leer;
  const rot = dran.filter(z => ampelVon(z).stufe === 'rot').length;
  const dranKopf = geteilt ? `<h3 class="bq-abschnitt">Wir sind dran <span class="small muted">· ${dran.length ? [rot ? `${rot} dringend` : '', dran.length - rot ? `${dran.length - rot} zu tun` : ''].filter(Boolean).join(', ') : 'nichts offen'}</span></h3>` : '';
  // Einzeiler: aufgeklappt zeigt die Zeile dieselben Details wie oben.
  const wartetListe = liste => `<div class="table-wrap kunden-table bq-table"><table><tbody class="bq-tbody-desktop">${liste.map(z => bestellzeileHtml(z, { kompakt: true })).join('')}</tbody></table></div>
      <div class="rows bq-karten">${liste.map(z => bestellzeileKarte(z, false, { kompakt: true })).join('')}</div>`;
  const ruhigBlock = (titel, hinweis, liste, weitere) => (liste.length ? `<section class="bq-wartet">
      <h3 class="bq-abschnitt">${titel} <span class="small muted">· ${plural(liste.length, 'Bestellung', 'Bestellungen')}</span></h3>
      <p class="small muted">${hinweis}</p>
      ${wartetListe(liste.slice(0, WARTET_ZEILEN))}
      ${liste.length > WARTET_ZEILEN ? `<details class="bq-wartet-rest"><summary>Weitere ${plural(liste.length - WARTET_ZEILEN, ...weitere)}</summary>${wartetListe(liste.slice(WARTET_ZEILEN))}</details>` : ''}
    </section>` : '');
  const wartetBlock = ruhigBlock('Wartet auf Lieferant', 'Hier ist gerade nichts zu tun – rückt bei Bedarf von selbst nach oben.', wartet, ['wartende Bestellung', 'wartende Bestellungen'])
    + ruhigBlock('Muster vermutlich beim Kunden', 'Der Hersteller schickt direkt. Hier ist nichts zu tun, außer der Kunde vermisst sein Muster.', beimKunden, ['Bestellung', 'Bestellungen']);
  const alleLink = new URLSearchParams(params);
  alleLink.set('bfilter', 'alle'); alleLink.delete('bseite');
  // Die beiden Sortierknoepfe sagen ihre Reihenfolge selbst; nur eine Spaltensortierung wird benannt.
  const sortiert = sort === 'wichtigkeit' || (sort === 'datum' && dir === 'desc') ? '' : ` · Sortiert nach ${esc(BQ_SORT_LABEL[sort] || 'Kunde')} ${dir === 'asc' ? 'aufsteigend' : 'absteigend'}`;
  // Eine Leiste statt acht Zeilen (13.11.2026): Suche, Art und Arbeitsliste zusammen, Seltenes eingeklappt
  // in einer Zeile; die Sortierung steht am Listenkopf. Dass Muster automatisch bestellt werden, ist der
  // Normalfall und steht nicht mehr als Dauersatz oben - nur eine Stoerung der Automatik wird gemeldet.
  return `
    ${datenWarnungHtml()}
    ${art !== 'ware' && d.musterAutomatik?.hinweis ? `<p class="notice warn">${esc(d.musterAutomatik.hinweis)}</p>` : ''}
    ${filter === 'pruefen' ? '<p class="small muted">Hier bleiben auch von Hand abgehakte Fälle sichtbar – erst Versand und Artikel prüfen, dann abschließen.</p>' : ''}
    <div class="bq-leiste">
      <div class="toolbar"><input type="search" placeholder="Suchen – Kunde, E-Mail, Telefon, Bestellnummer, Produkt, Farbe, Tags …" value="${esc(params.get('bq') || '')}" data-param="bq" aria-label="Bestellungen durchsuchen"></div>
      <div class="bq-wahl">${artWahl}${chips}</div>
      <div class="bq-extras">${chipsWeitere}${art === 'muster' ? '' : ratgeberVorlagenHtml(d.ratgeberVorlagen)}</div>
    </div>
    ${params.get('bq') && filter !== 'alle' ? `<p class="small muted">Die Suche gilt für „${esc(BQ_FILTER_LABEL[filter] || filter)}“. <a href="#/kunden?${esc(alleLink)}">In allen Bestellungen suchen →</a></p>` : ''}
    ${filter === 'alle' ? '<p class="small muted">Alle echten Bestellungen im Betriebsbestand: letzte 90 Tage sowie ältere mit offenem Versand oder offener Zahlung. Ältere vollständig abgeschlossene Bestellungen findest du in Shopify.</p>' : ''}
    <div class="bq-listenkopf">
      <p class="small muted"${art === 'ware' ? ` title="${esc(WARE_HINWEIS)}"` : ''}>${zeilen.length} ${zeilen.length === 1 ? 'Bestellung' : 'Bestellungen'}${seiten > 1 ? ` · Seite ${seite} von ${seiten}` : ''}${sortiert} · Zeile anklicken für Details${art === 'ware' ? ` <span class="bq-info" title="${esc(WARE_HINWEIS)}" aria-label="${esc(WARE_HINWEIS)}">ⓘ</span>` : ''}</p>
      <div class="chips" role="group" aria-label="Sortierung">
        <button class="chip" data-bq-dringend aria-pressed="${sort === 'wichtigkeit'}" title="Rot, dann gelb, dann was nur wartet – je die älteste zuerst">Dringendes zuerst</button>
        <button class="chip" data-bq-neueste aria-pressed="${sort === 'datum' && dir === 'desc'}">Neueste zuerst</button>
      </div>
    </div>
    ${['nicht_fertig', 'alle'].includes(filter) && !params.get('bq') && darfAnsicht('einkauf') ? stornoOhneBestellungHtml() : ''}
    ${dranKopf}
    <div class="table-wrap kunden-table bq-table"><table><thead>${kopf}</thead>
    ${tabelle}
    </table></div>
    <div class="rows bq-karten">${karten}</div>
    ${blaettern}
    ${wartetBlock}
    ${erledigt.length || erledigtAelter ? `<details class="bq-erledigt"${filter === 'fertig' || params.get('bq') ? ' open' : ''}><summary>Abgehakt / versandt · ${plural(erledigt.length, 'Bestellung', 'Bestellungen')}${erledigtAelter ? ` <span class="small muted">· letzte ${ERLEDIGT_TAGE} Tage, ${erledigtAelter} ältere über die Suche</span>` : ''}</summary>
      <div class="table-wrap kunden-table bq-table"><table><thead>${kopf}</thead><tbody class="bq-tbody-desktop">${erledigt.map(bestellzeileHtml).join('')}</tbody></table></div>
      <div class="rows bq-karten">${erledigt.map(z => bestellzeileKarte(z)).join('')}</div>
    </details>` : ''}
  `;
}

/**
 * Warnzeile ueber der Liste (Benutzer 04.12.2026): Ist der Bestelldatenstand
 * veraltet, fehlen Warnungen - "keine Warnung" soll dann nicht wie "alles gut" aussehen.
 * Grenze: lib/datenstand.mjs (Bestellungen 30 Min.); den Beleglauf zeigt die Liste seit 08.12.2026 nicht mehr.
 */
function datenWarnungHtml() {
  const teile = [];
  const alt = veralteteQuellen(einkauf.aktualisierung).find(q => q.teil === 'bestellungen');
  if (alt) teile.push(`Bestelldaten ${alt.seit} aktualisiert`);
  if (!teile.length) return '';
  return `<p class="notice warn" role="status"><strong>Stand nicht aktuell:</strong> ${esc(teile.join(' · '))}. Solange das so ist, können Warnungen fehlen (Liefertermin, Storno, Versand) – „keine Warnung“ heißt dann nicht „alles in Ordnung“.</p>`;
}

/** Alle Kurz-Ratgeber als leere Druckvorlage fuer Warenbestellungen (bei "Muster" ausgeblendet) - Laden, Abholer, Beratung. */
function ratgeberVorlagenHtml(vorlagen = []) {
  if (!vorlagen.length) return '';
  return `<details class="bq-ratgeber"><summary>Ratgeber zum Ausdrucken · ${vorlagen.length}</summary>
    <p class="small muted">Leere Vorlagen je Bodenart, zwei Seiten zum beidseitigen Druck. Mit Bestellnummer und Maß ausgefüllt: in der Bestellung „Ratgeber drucken“.</p>
    <div class="btn-row">${vorlagen.map(v => `<a class="btn btn-sm" href="/api/kunden/ratgeber-vorlage?${esc(new URLSearchParams({ schluessel: v.schluessel }).toString())}" target="_blank" rel="noopener">${esc(v.titel)}</a>`).join('')}</div>
  </details>`;
}

// Frueher ein Dauersatz unter der Liste; jetzt ein Hinweis am Listenkopf (nur bei "Waren").
const WARE_HINWEIS = 'Stand und nächster Schritt beziehen sich auf die Ware. Gemischte Bestellungen behalten ihre Muster in den Details; der Betrag ist der ganze Bestellwert.';
const WARTET_ZEILEN = 8;
const BQ_SEITE = 25;
const ERLEDIGT_TAGE = 30;
const NEU_STUNDEN = 24;

/** "Neu": offene Bestellung der letzten 24 Stunden - beim Oeffnen sofort sichtbar, was dazukam. */
function neuBadge(z) {
  return !istErledigt(z) && Date.now() - Date.parse(z.datum) < NEU_STUNDEN * 36e5 ? ' <span class="badge bq-neu">Neu</span>' : '';
}

const FILTERCHIPS_KUNDEN = ['nicht_fertig', 'fertig', 'pruefen', 'alle'];
const FILTERCHIPS_WEITERE = ['offen', 'bezahlt', 'unerfuellt', 'storniert', 'beratung', 'muster', 'test'];

/** Kunden, Reiter Bestellungen: sortieren, aufklappen, Auftragsfluss, fertig. Gibt true zurueck, wenn der Klick damit erledigt ist. */
export function kundenKlickBestellungen(e) {
  if (musteretikettenKlick(e)) return true;
  // Zeitleiste (Kundenakte und Bestelldetail): Hauptknopf und "Etwas anderes ist passiert ...".
  if (zeitleisteKlick(e)) return true;
  const sortChip = e.target.closest('[data-bq-neueste], [data-bq-dringend]');
  if (sortChip) {
    e.preventDefault();
    const p = new URLSearchParams(state.route.params);
    // "Dringendes zuerst" ist die Voreinstellung und steht deshalb nicht in der Adresse.
    if (sortChip.matches('[data-bq-neueste]')) p.set('bsort', 'datum'); else p.delete('bsort');
    p.delete('bdir');
    p.delete('bseite');
    location.hash = `#/${state.route.view}?${p}`;
    return true;
  }
  const sortKopf = e.target.closest('[data-bq-sort-toggle]');
  if (sortKopf) {
    // Zweiter Klick auf dieselbe Spalte dreht die Richtung - vorher war
    // aufsteigend nur ueber die Adresszeile erreichbar.
    e.preventDefault();
    const feld = sortKopf.dataset.bqSortToggle;
    const p = new URLSearchParams(state.route.params);
    const vorherigesFeld = p.get('bsort') || STANDARD_SORT;
    const warSortiert = vorherigesFeld === feld;
    const richtung = warSortiert ? ((p.get('bdir') || (feld === 'kundenname' ? 'asc' : 'desc')) === 'desc' ? 'asc' : 'desc') : (feld === 'kundenname' ? 'asc' : 'desc');
    p.set('bsort', feld);
    if (richtung === (feld === 'kundenname' ? 'asc' : 'desc')) p.delete('bdir'); else p.set('bdir', richtung);
    p.delete('bseite');
    location.hash = `#/${state.route.view}?${p}`;
    return true;
  }
  const bqToggle = e.target.closest('[data-bq-toggle]');
  // Klicks auf Links, Schaltflaechen oder Kopierfelder gehoeren diesen
  // Elementen - vorher hingen dort inline-stopPropagation-Aufrufe, die
  // genau die Handler abgeschnitten haben, die am document warten.
  if (bqToggle && !e.target.closest('a, button, [data-kopiertext], [data-kunden-open]')) {
    const id = bqToggle.dataset.bqToggle;
    if (kunden.erweitert.has(id)) kunden.erweitert.delete(id);
    else {
      kunden.erweitert.add(id);
      const bestellung = (kunden.bestellungen?.zeilen || []).find(z => z.orderId === id);
      if (bestellung?.auftrag?.positionen?.some(p => p?.istMuster)) void aktualisiereMusteretiketten(id);
    }
    render();
    return true;
  }
  const bqAf = e.target.closest('[data-bq-af]');
  if (bqAf) {
    e.preventDefault(); e.stopPropagation();
    // "raus" bucht in Shopify und schickt die Versandmail: ein Paket, ein Fenster - nicht je Artikel.
    if (bqAf.dataset.bqAfStatus === 'raus') oeffneVersandDialog(bqAf.dataset.bqAf);
    else setzeAuftragsstatusFuerBestellung(bqAf.dataset.bqAf, bqAf.dataset.bqAfStatus);
    return true;
  }
  const bqTermin = e.target.closest('[data-bq-termin-kunde]');
  if (bqTermin) { e.preventDefault(); e.stopPropagation(); oeffneTerminNachricht(bqTermin.dataset.bqTerminKunde); return true; }
  const bqEtk = e.target.closest('[data-bq-etiketten]');
  if (bqEtk) {
    e.preventDefault(); e.stopPropagation();
    void bestellungsEtikettenDrucken(bqEtk.dataset.bqEtiketten);
    return true;
  }
  // Knopf eines Zusatzgrunds: die Aktion gehoert dem Modul, das den Grund eingetragen hat.
  const bqGrund = e.target.closest('[data-bq-grund]');
  if (bqGrund) {
    e.preventDefault(); e.stopPropagation();
    const zeile = (kunden.bestellungen?.zeilen || []).find(z => z.orderId === bqGrund.dataset.bqOrder);
    const neuLaden = () => { kunden.bestellungen = null; ensureKundenBestellungen(); render(); };
    if (zeile) void zusatzGrund(bqGrund.dataset.bqGrund)?.klick?.(zeile, { neuLaden, toast, aktion: bqGrund.dataset.bqAktion || '' });
    return true;
  }
  const bqLz = e.target.closest('[data-bq-lz]');
  if (bqLz) { e.preventDefault(); e.stopPropagation(); oeffneLieferzeitDialog(bqLz.dataset.bqLz); return true; }
  const bqHaken = e.target.closest('[data-bq-haken]');
  if (bqHaken) { e.preventDefault(); e.stopPropagation(); void hakenSetzen(bqHaken.dataset.bqHaken, bqHaken.dataset.bqHakenWert === '1'); return true; }
  const bqFertig = e.target.closest('[data-bq-fertig]');
  if (bqFertig) { e.preventDefault(); e.stopPropagation(); kundeFertigSetzen(bqFertig.dataset.bqFertig); return true; }
  return false;
}
