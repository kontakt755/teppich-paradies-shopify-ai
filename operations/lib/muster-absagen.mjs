/**
 * Muster-Absagen der Lieferanten ohne KI erkennen (Inhaber 03.12.2026: "Muster nicht verfuegbar"-Mails
 * sollen von selbst im Control Center landen, Kunden informiert werden).
 *
 * Ablauf je Postfach-Takt (operations/scripts/claude-lauf.mjs, vor der Vorpruefung):
 *  1. Per IMAP nur lesend die Mails der Lieferanten-Domains der letzten Tage holen, die "Muster"
 *     erwaehnen und noch nicht das Label `05 Muster/Nicht verfügbar` tragen (SUCHE).
 *  2. Nur der neue Teil der Mail zaehlt - unsere zitierte Musterbestellung darunter nennt alle Artikel.
 *     Eine Absage erkennt erkenneAbsage() an festen Wendungen ("Muster nicht (mehr) verfuegbar",
 *     "nicht lieferbar", "gibt es ... nicht mehr als Muster" ...).
 *  3. Artikel: Art.-Nr. wie `TEPFEELIN4_033` direkt, oder Linienname + Farbe ("Kordana – Farbe 32")
 *     ueber die Musterartikel des Lexikons (M-TEPKORDA4_032). Nur bekannte Muster-SKUs zaehlen; ist
 *     die Zuordnung nicht eindeutig, bleibt die Mail ein Fall "von Hand".
 *  4. Je Muster-SKU ein Ereignis in mustersperre.json (sperrEreignisse: zunaechst "vom Lieferanten gemeldet").
 *     Eindeutig zugeordnete Farben sperrt operations/scripts/muster-absagen.mjs dann selbst im Shop
 *     (Inhaber 03.12.2026: "muster muessen auch dann nicht mehr verfuegbar sein") - nur die Mustervarianten
 *     dieser SKU, mit Gegenprobe; die Linie bleibt. Geht das nicht (Recht, Zugang, Gegenprobe), bleibt das
 *     Ereignis ohne Shop-Sperre und das Muster steht in Einkauf > Musterlager unter "Im Shop sperren".
 *     In der Packstation steht es so oder so als "kommt nicht", samt "Kunde informieren…"
 *     (Textvorschlag, gesendet wird nichts). Offene Musterbestellungen mit dieser SKU stehen als Auftraege
 *     am Ereignis. Unklare Zuordnung: keine Sperre, Mitteilung "von Hand".
 *  5. Das Label setzt operations/lib/imap-label.mjs (einzige schreibende IMAP-Stelle neben den Entwuerfen).
 *
 * Nichts sendet: keine Kundenmail, keine Antwort an den Lieferanten. In Shopify nur die Mustersperre (Schritt 4).
 * Abschalten: TP_MUSTER_ABSAGEN=aus.
 *
 * Ablage $TP_PRIVAT_DIR/muster-absagen.json: je verarbeiteter Mail-Kennung, was erkannt wurde.
 * Eine Mail wird nur einmal verarbeitet; das Label ist nur Ordnung im Postfach, nicht die Merkliste.
 */

import fs from 'node:fs';
import path from 'node:path';
import { zerlegeMail } from './mime.mjs';
import { musterSchluessel } from './musterlager.mjs';
import { norm, ereignis as sperrEreignis, GRUND as SPERR_GRUND, stand as sperrStand } from './mustersperre.mjs';

export const LABEL = '05 Muster/Nicht verfügbar';
export const VON = 'Postfach-Automatik';
export const FEHLER_GRUND = 'lieferant-meldet';
const EIGENE_DOMAIN = 'teppich-paradies.net';

/**
 * Gmail-Suchen (nur ASCII: imapText kennt keine Literale). Absagen kommen nur von Lieferanten;
 * Kunden schreiben dieselben Woerter ueber ihre eigenen Muster. Die eigentliche Erkennung macht
 * erkenneAbsage() am Text - die Suche grenzt nur ein.
 */
export function suchenAbsagen({ domains = [], tage = 7 } = {}) {
  const s = [];
  for (let i = 0; i < domains.length; i += 20) {
    // Ohne -label: der Labelname hat ein "ü". Was schon verarbeitet ist, kennt die Ablage.
    s.push(`from:(${domains.slice(i, i + 20).join(' OR ')}) Muster newer_than:${tage}d -in:sent -from:${EIGENE_DOMAIN}`);
  }
  return s;
}

/** Zeilen ab hier sind Zitat oder Signatur der vorigen Mail. */
const ZITAT_BEGINN = [
  /^\s*>/,
  /^\s*-{2,}\s*(urspr(ü|ue)ngliche nachricht|original message|weitergeleitete nachricht|forwarded message)/i,
  /^\s*(von|from|gesendet|sent)\s*:/i,
  /^\s*am .{4,120}schrieb.{0,120}:\s*$/i,
  /^\s*on .{4,120}wrote:\s*$/i,
];

/** Der neue Teil einer Mail: alles vor dem ersten Zitat. */
export function neuerTeil(text = '') {
  const zeilen = String(text).replace(/\r\n?/g, '\n').split('\n');
  const ende = zeilen.findIndex(z => ZITAT_BEGINN.some(r => r.test(z)));
  return (ende < 0 ? zeilen : zeilen.slice(0, ende)).join('\n');
}

const klein = s => String(s ?? '').toLowerCase().replace(/ae/g, 'ä').replace(/oe/g, 'ö').replace(/ue/g, 'ü').replace(/[^\S\n]+/g, ' ');

/** Wendungen einer Absage. Bewusst eng: lieber ein Fall von Hand als ein falsch gesperrtes Muster. */
const ABSAGE = [
  /muster[^.!?\n]{0,80}\bnicht (mehr )?(verfügbar|lieferbar|erhältlich|vorrätig)/,
  /\bnicht (mehr )?(verfügbar|lieferbar|erhältlich|vorrätig)[^.!?\n]{0,40}\bmuster/,
  /\bnicht (mehr )?als muster\b/,
  /\bgibt es[^.!?\n]{0,60}\bkeine? muster\b/,
  /\bkeine muster (mehr )?(verfügbar|lieferbar|vorhanden|da)\b/,
  /\bmuss?terbestellung (ist )?nicht möglich\b/,
  /\bmuster[^.!?\n]{0,60}\b(ausverkauft|vergriffen|ausgelaufen)\b/,
];

/** Ist das eine Muster-Absage? Prueft Betreff und neuen Teil; Zeilen bleiben getrennt (Betreff "Musterbestellung" + "Ware nicht lieferbar" ist keine). */
export function istAbsage({ betreff = '', text = '' } = {}) {
  const t = klein(`${betreff}\n${neuerTeil(text)}`);
  return ABSAGE.some(r => r.test(t));
}

/**
 * Artikel aus dem neuen Teil: Art.-Nr. (`TEPFEELIN4_033`, `TEPCONNET1_4022`, `LVTDESF7_702H`, auch ohne "TEP") und Linie + Farbe
 * ("Kordana – Farbe 32", "Kordana Farbe Nr. 32", "Kordana Fb. 32").
 * @returns {{artNr: string[], linieFarbe: {linie: string, farbe: string}[]}}
 */
export function artikelAus(text = '') {
  const t = neuerTeil(text);
  const artNr = [...new Set([...t.matchAll(/\b([A-Z][A-Z0-9]{3,14}_\d{2,4}[A-Z]?)\b/g)].map(m => m[1].toUpperCase()))];
  const linieFarbe = [];
  for (const m of t.matchAll(/\b([A-ZÄÖÜ][A-Za-zÄÖÜäöüß]{2,20})\b[\s,:–-]*(?:in\s+)?(?:der\s+)?(?:Farbe|Fb\.?|Farb-?Nr\.?)\s*(?:Nr\.?\s*)?(\d{1,3})\b/g)) {
    const linie = m[1];
    if (/^(Muster|Die|Der|Das|Artikel|Qualität|Qualitaet|Teppich|Teppichboden|Leider|Ihre|Unsere)$/i.test(linie)) continue;
    if (!linieFarbe.some(x => x.linie === linie && x.farbe === m[2])) linieFarbe.push({ linie, farbe: m[2] });
  }
  return { artNr, linieFarbe };
}

const farbe3 = f => String(Number(f)).padStart(3, '0');

/**
 * Art.-Nr. bzw. Linie + Farbe -> Muster-SKUs, nur aus `bekannt` (Muster-SKUs des Lexikons, M-…).
 * @returns {{skus: string[], offen: string[]}}  offen: was sich nicht eindeutig zuordnen liess
 */
export function zuordnen({ artNr = [], linieFarbe = [] } = {}, bekannt = new Set()) {
  const skus = new Set();
  const offen = [];
  for (const a of artNr) {
    const kandidaten = [`M-${a}`, `M-TEP${a}`].filter(s => bekannt.has(s));
    if (kandidaten.length === 1) skus.add(kandidaten[0]); else offen.push(a);
  }
  // Je Artikelstamm (M-TEPKORDA4) die Buchstaben ohne Ziffern am Ende: KORDA. Die Linie muss damit beginnen;
  // gewinnt der laengste Stamm, gleich lange Treffer sind mehrdeutig.
  const staemme = [...new Set([...bekannt].map(s => s.replace(/_[^_]*$/, '')))];
  for (const { linie, farbe } of linieFarbe) {
    const l = linie.toUpperCase().replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE').replace(/ß/g, 'SS');
    const treffer = staemme.map(st => ({ st, b: st.replace(/^M-(TEP)?/, '').replace(/\d+$/, '') }))
      .filter(x => x.b.length >= 4 && /^[A-Z]+$/.test(x.b) && l.startsWith(x.b))
      .map(x => ({ ...x, sku: `${x.st}_${farbe3(farbe)}` }))
      .filter(x => bekannt.has(x.sku));
    const max = Math.max(0, ...treffer.map(x => x.b.length));
    const beste = [...new Set(treffer.filter(x => x.b.length === max).map(x => x.sku))];
    if (beste.length === 1) skus.add(beste[0]); else offen.push(`${linie} Farbe ${farbe}`);
  }
  return { skus: [...skus], offen };
}

/** Muster-SKUs des Lexikons (aktive und archivierte Produkte). */
export function bekannteMusterSkus(lexikon = {}) {
  const alle = [...(lexikon.produkte || []), ...(lexikon.archiviert || [])];
  return new Set(alle.flatMap(p => (p.varianten || []).map(v => norm(v.sku))).filter(s => s.startsWith('M-') && s.length > 2));
}

/**
 * Offene Musterpositionen je Muster-SKU aus dem Bestellmodell (aufbereiten), ohne Stornos und Tests.
 * @returns {Map<string, {orderId, orderName, lineItemId, titel, farbe, handle}[]>}
 */
export function offeneMusterJeSku(modell = {}) {
  const map = new Map();
  for (const a of modell.auftraege || []) {
    if (a.storniert || a.testbestellung || a.archiviert || a.offen === false) continue;
    for (const p of a.positionen || []) {
      if (!p.istMuster) continue;
      const k = musterSchluessel(p);
      if (!k) continue;
      const sku = `M-${k}`;
      if (!map.has(sku)) map.set(sku, []);
      map.get(sku).push({ orderId: a.id, orderName: a.name, lineItemId: p.lineItemId, titel: String(p.titel || '').replace(/^\s*Muster\s*:?\s*/i, ''), farbe: p.farbe && p.farbe !== '–' ? p.farbe : null, handle: p.handle || null });
    }
  }
  return map;
}

/** Produktname und Farbe einer Muster-SKU aus dem Lexikon, fuer die Anzeige in Packstation und Musterlager. */
function infoAusLexikon(lexikon, sku) {
  for (const p of [...(lexikon.produkte || []), ...(lexikon.archiviert || [])]) {
    const v = (p.varianten || []).find(x => norm(x.sku) === sku);
    if (v) return { produkt: String(p.titel || '').replace(/^\s*Muster\s*:?\s*/i, '') || null, farbe: v.farbe || null, handle: p.handle || null };
  }
  return { produkt: null, farbe: null, handle: null };
}

const datumKurz = d => {
  const t = Date.parse(d || '');
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' }) : 'unbekannt';
};

/**
 * Sperr-Ereignisse fuer eine erkannte Absage (ohne zu schreiben). Je SKU und offener Bestellung eines;
 * ohne offene Bestellung eines ohne Auftrag. Was schon als Sperre steht (gleiche SKU, gleicher Auftrag
 * oder ohne Auftrag), kommt nicht noch einmal.
 */
export function sperrEreignisse({ skus = [], mail = {}, offeneJeSku = new Map(), lexikon = {}, aktiv = new Map(), jetzt = new Date() } = {}) {
  const fehler = `Lieferant meldet „nicht verfügbar“ (Mail vom ${datumKurz(mail.datum)}${mail.betreff ? `, „${String(mail.betreff).slice(0, 80)}“` : ''}). Im Shop noch nicht gesperrt – „Erneut sperren“ sperrt die Farbe.`;
  const aus = [];
  for (const sku of skus) {
    const s = aktiv.get(sku);
    const lex = infoAusLexikon(lexikon, sku);
    const offene = offeneJeSku.get(sku) || [];
    const ziele = offene.length ? offene : [null];
    for (const o of ziele) {
      if (s && (!o || s.auftraege.some(a => a.orderId === String(o.orderId)))) continue;
      if (o && aus.some(e => e.sku === sku && e.orderId === String(o.orderId))) continue;
      aus.push(sperrEreignis({
        sku, farbe: o?.farbe || lex.farbe, produkt: o?.titel || lex.produkt, handle: o?.handle || lex.handle,
        orderId: o?.orderId || null, orderName: o?.orderName || null, von: VON, grund: SPERR_GRUND.GESPERRT,
        shopify: { geschrieben: false, aenderungMoeglich: false, fehler, fehlerGrund: FEHLER_GRUND }, jetzt,
      }));
    }
  }
  return aus;
}

// ---------------------------------------------------------------------------
// Ablage
// ---------------------------------------------------------------------------

export function absagenPfad(privatDir) {
  return path.join(privatDir, 'muster-absagen.json');
}

/** Verarbeitete Mails. Fehlend = leer; beschaedigt wirft (sonst kaemen alle Mails noch einmal). */
export function leseAbsagen(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e?.code === 'ENOENT') return { version: 1, mails: {} }; throw e; }
  if (!text.trim()) return { version: 1, mails: {} };
  const roh = JSON.parse(text);
  if (!roh || typeof roh.mails !== 'object' || Array.isArray(roh.mails)) throw new Error(`${path.basename(file)} ist beschädigt – bitte aus der Sicherung holen.`);
  return roh;
}

export function schreibeAbsagen(file, daten) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(daten, null, 2));
  fs.renameSync(tmp, file);
}

// ---------------------------------------------------------------------------
// Ein Lauf
// ---------------------------------------------------------------------------

/**
 * Wertet geholte Mails aus (ohne IMAP, ohne Schreiben): je neuer Mail { id, absage, skus, offen, ereignisse }.
 * @param {{id: string, roh: Buffer}[]} nachrichten
 */
export function werteAus({ nachrichten = [], schonVerarbeitet = {}, lexikon = {}, modell = {}, sperren = [], jetzt = new Date() } = {}) {
  const bekannt = bekannteMusterSkus(lexikon);
  const offeneJeSku = offeneMusterJeSku(modell);
  const aktiv = sperrStand(sperren);
  const ergebnisse = [];
  const neueEreignisse = [];
  for (const n of nachrichten) {
    if (!n?.id || schonVerarbeitet[n.id]) continue;
    let mail;
    try { mail = zerlegeMail(n.roh); } catch { continue; }
    if (String(mail.von?.adresse || '').toLowerCase().endsWith(`@${EIGENE_DOMAIN}`)) continue;
    if (!istAbsage({ betreff: mail.betreff, text: mail.text })) {
      ergebnisse.push({ id: n.id, absage: false });
      continue;
    }
    const { skus, offen } = zuordnen(artikelAus(mail.text), bekannt);
    // Bekannte Sperren um das schon Geplante ergaenzen, damit zwei Mails zur selben Farbe nicht doppelt eintragen.
    const ev = sperrEreignisse({ skus, mail, offeneJeSku, lexikon, aktiv: sperrStand([...sperren, ...neueEreignisse]), jetzt });
    neueEreignisse.push(...ev);
    ergebnisse.push({
      id: n.id, absage: true, betreff: String(mail.betreff || '').slice(0, 160), datum: mail.datum || null, skus, offen,
      auftraege: [...new Set(skus.flatMap(s => (offeneJeSku.get(s) || []).map(o => o.orderName)))],
      ohneArtikel: !skus.length && !offen.length,
    });
  }
  return { ergebnisse, ereignisse: neueEreignisse };
}

/** Kurztext fuer Protokoll und Mitteilung. */
export function zusammenfassung(ergebnisse = []) {
  const abs = ergebnisse.filter(e => e.absage);
  if (!abs.length) return { text: 'keine neue Muster-Absage', vonHand: [] };
  const skus = [...new Set(abs.flatMap(e => e.skus))];
  const auftraege = [...new Set(abs.flatMap(e => e.auftraege))];
  const vonHand = abs.filter(e => e.offen.length || e.ohneArtikel).map(e => `„${e.betreff || 'ohne Betreff'}“${e.offen.length ? `: ${e.offen.join(', ')}` : ': kein Artikel erkannt'}`);
  const teile = [`${abs.length} Muster-Absage(n)`];
  if (skus.length) teile.push(`${skus.length} Farbe(n) als nicht lieferbar eingetragen (${skus.join(', ')})`);
  if (auftraege.length) teile.push(`betrifft ${auftraege.join(', ')}`);
  if (vonHand.length) teile.push(`von Hand: ${vonHand.join('; ')}`);
  return { text: teile.join(' · '), vonHand };
}
