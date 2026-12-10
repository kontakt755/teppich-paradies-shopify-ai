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

const klein = s => String(s ?? '').toLowerCase().replace(/\bart\.?-?\s?nr\.?/g, 'artnr').replace(/\bfarb-?nr\.?/g, 'farbnr').replace(/ae/g, 'ä').replace(/oe/g, 'ö').replace(/ue/g, 'ü').replace(/[^\S\n]+/g, ' ');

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

/** Zusagen im neuen Teil: dann ist die Mail gemischt oder widerruft eine Absage - nie selbst sperren. */
const ZUSAGE = /\b(wieder (verfügbar|lieferbar|vorrätig|erhältlich|da)|(ist|sind|bleibt|bleiben) (noch |weiterhin |aber |dagegen |jedoch )?(lieferbar|verfügbar|vorrätig|erhältlich)|(schicken|senden|versenden|liefern) wir|geht (heute |morgen |noch heute )?(raus|in den versand)|aber (schon|ja)|komm(t|en) (morgen|heute|mit|noch|demnächst|nächste)|(ist|sind) unterwegs|wurden? (versandt|verschickt))\b/;

/** Satzteile einer Zeile ("A nicht lieferbar; B kommt"). Nicht an "Art.-Nr. " oder "Fb. " trennen. */
const satzteile = z => z.split(/(?<!\b(?:Nr|Art|Fb|ca|bzw|z\.B))[;.!?]\s+|,\s+(?=(?:aber|jedoch|während|dagegen|sowie)\b)/i);

/**
 * Eine Listenzeile, die nur den Artikel nennt: Menge, Art.-Nr., Farb-Nr. bzw. Linie + Farbe - sonst nichts.
 * Steht mehr darin ("- B kommt morgen"), ist die Liste gemischt (Codex 03.12.).
 */
const NUR_ARTIKEL = [
  /^\s*([-–•*·]\s*)?(\d+\s*[×x]\s*)?(Art\.?-?\s?Nr\.?:?\s*)?[A-Z][A-Z0-9]{3,14}_\d{2,4}[A-Z]?(\s*[·,;|/-]?\s*(Farb-?Nr\.?|Farbe|Fb\.?):?\s*\w{1,5})?\s*[.,;]?\s*$/i,
  /^\s*([-–•*·]\s*)?(\d+\s*[×x]\s*)?[A-ZÄÖÜ][A-Za-zÄÖÜäöüß]{2,20}\s*[,:–-]?\s*(Farbe|Fb\.?|Farb-?Nr\.?)\s*(Nr\.?\s*)?\d{1,3}\s*[.,;]?\s*$/,
];

/** Bedingung oder Frage: keine Absage, auch wenn "nicht lieferbar" darin steht. */
const BEDINGT = /\b(falls|wenn|sofern|ob|sollte|sollten|eventuell|evtl|vielleicht)\b|\?/;

/** Listenzeile unter einer Absage ("1× Art.-Nr. …", "- 1 × Linie - Farbe 32"). */
const LISTE = /^\s*([-–•*·]\s*|\d+\s*[×x]\s*)/;
const ART_NR = /\b([A-Z][A-Z0-9]{3,14}_\d{2,4}[A-Z]?)\b/g;

/** Ist das eine Muster-Absage? Prueft Betreff und neuen Teil je Zeile (Betreff "Musterbestellung" + "Ware nicht lieferbar" ist keine). */
export function istAbsage({ betreff = '', text = '' } = {}) {
  return auswerten({ betreff, text }).absage;
}

/**
 * Was die Mail sagt, eng gelesen (Codex-Review 03.12.: gemischte Antworten, Zusagen, alter Betreff):
 * - absage: Betreff oder eine Zeile des neuen Teils sagt ab (Label, Mitteilung).
 * - sicher: nur die feste Form, in der die Lieferanten absagen - ein Absagesatz mit ":" am Ende (ohne Artikel,
 *   ohne Bedingung oder Frage), darunter nur Artikelzeilen; keine Zusage, kein Artikel ausserhalb. Nur dann
 *   wird gesperrt. Alles andere ist eine Absage "von Hand" (Label und Mitteilung, keine Sperre).
 * - artikel: die Artikel der Absage-Abschnitte (sicher) bzw. alle Artikel des neuen Teils (zur Anzeige).
 */
export function auswerten({ betreff = '', text = '' } = {}) {
  const nt = neuerTeil(text);
  const zeilen = nt.split('\n');
  const block = [];
  let mehrdeutig = false;
  let gemischt = false;
  let freieForm = false;
  for (let i = 0; i < zeilen.length; i += 1) {
    if (!ABSAGE.some(r => r.test(klein(zeilen[i])))) continue;
    // Feste Form (Codex Runde 4: freier Text findet immer neue Wendungen, "falls … nicht lieferbar"):
    // der Absagesatz endet mit ":", nennt selbst keinen Artikel, ist keine Bedingung oder Frage.
    const satz = zeilen[i].trim();
    const a0 = artikelAus(satz);
    // Der Satz kann ueber zwei Zeilen laufen ("Falls es\nfolgende Muster nicht lieferbar sind:"): endet die letzte
    // nichtleere Zeile davor nicht mit Satzzeichen, gehoert sie zum Satz (Codex-Restbefund w-561).
    let k = i - 1;
    while (k >= 0 && !zeilen[k].trim()) k -= 1;
    const davor = k >= 0 && !/[.!?:]\s*$/.test(zeilen[k].trim()) ? zeilen[k].trim() : '';
    if (!satz.endsWith(':') || a0.artNr.length + a0.linieFarbe.length || BEDINGT.test(klein(`${davor} ${satz}`))) freieForm = true;
    const listeVorher = block.length;
    // Nur die Satzteile der Zeile, die selbst absagen (Codex 03.12.: "A nicht lieferbar; B ist lieferbar").
    const teile = satzteile(zeilen[i]).filter(t => ABSAGE.some(r => r.test(klein(t))));
    // Mehrere Artikel in einem absagenden Satz ("A nicht lieferbar, B aber schon"): nicht eindeutig.
    if (teile.some(t => { const a = artikelAus(t); return a.artNr.length + a.linieFarbe.length > 1; })) mehrdeutig = true;
    block.push(teile.join(' '));
    // Listenzeilen darunter, Leerzeilen dazwischen erlaubt; die erste andere Zeile beendet den Abschnitt.
    for (let j = i + 1; j < zeilen.length; j += 1) {
      if (!zeilen[j].trim()) continue;
      if (!LISTE.test(zeilen[j])) break;
      if (!NUR_ARTIKEL.some(r => r.test(zeilen[j]))) gemischt = true;
      block.push(zeilen[j]);
      i = j;
    }
    if (block.length - listeVorher < 2) freieForm = true;
  }
  const imText = block.length > 0;
  const imBetreff = ABSAGE.some(r => r.test(klein(betreff)));
  const alle = artikelAus(nt);
  const imBlock = artikelAus(block.join('\n'));
  const schluessel = a => [...a.artNr, ...a.linieFarbe.map(x => `${x.linie}|${x.farbe}`)].sort().join(',');
  let grund = null;
  if (!imText) grund = imBetreff ? 'nur der Betreff sagt ab' : null;
  else if (ZUSAGE.test(klein(nt))) grund = 'Mail enthält auch eine Zusage';
  else if (freieForm) grund = 'Absage nicht in der festen Form (Satz mit „:“, darunter nur Artikelzeilen)';
  else if (mehrdeutig) grund = 'mehrere Artikel in einem Satz';
  else if (gemischt) grund = 'Listenzeile mit weiterem Text';
  else if (schluessel(alle) !== schluessel(imBlock)) grund = 'Mail nennt auch Artikel außerhalb der Absage';
  else if (!nt.includes('\n') && nt.length > 400) grund = 'Text ohne Zeilen – Zitat nicht sicher abtrennbar';
  return { absage: imText || imBetreff, sicher: imText && !grund, grund, artikel: imText && !grund ? imBlock : alle };
}

/** Text aus einer HTML-Mail: Zitat (Gmail, Outlook, blockquote) vorher abschneiden, Zeilen erhalten. */
export function htmlZuText(html = '') {
  let h = String(html);
  const schnitt = [/<div[^>]*class="[^"]*gmail_quote/i, /<div[^>]*id="?divRplyFwdMsg/i, /<div[^>]*id="?appendonsend/i, /<blockquote/i, /<hr[\s>/]/i, /-{2,}\s*(Urspr(ü|&uuml;|ue)ngliche Nachricht|Original Message)/i, /<(p|div)[^>]*>\s*(<[^>]+>\s*)*(Von|From)\s*:/i]
    .map(r => h.search(r)).filter(i => i >= 0);
  if (schnitt.length) h = h.slice(0, Math.min(...schnitt));
  return h.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&times;/g, '×').replace(/&ndash;/g, '–').replace(/&middot;/g, '·').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([aou])uml;/gi, (_, c) => ({ a: 'ä', o: 'ö', u: 'ü', A: 'Ä', O: 'Ö', U: 'Ü' }[c])).replace(/&szlig;/g, 'ß')
    .replace(/[^\S\n]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Der Text einer Mail fuer die Auswertung: Textteil, sonst das HTML mit Zeilen (zerlegeMail macht daraus eine Zeile). */
export function mailText(mail = {}) {
  const t = String(mail.text || '');
  if (mail.html && !t.trim().includes('\n')) return htmlZuText(mail.html);
  return t;
}

/**
 * Artikel aus dem neuen Teil: Art.-Nr. (`TEPFEELIN4_033`, `TEPCONNET1_4022`, `LVTDESF7_702H`, auch ohne "TEP") und Linie + Farbe
 * ("Kordana – Farbe 32", "Kordana Farbe Nr. 32", "Kordana Fb. 32").
 * @returns {{artNr: string[], linieFarbe: {linie: string, farbe: string}[]}}
 */
export function artikelAus(text = '') {
  const t = neuerTeil(text);
  const artNr = [...new Set([...t.matchAll(ART_NR)].map(m => m[1].toUpperCase()))];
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
    // Erst die Linie eindeutig (laengster passender Stamm), dann die Farbe - fehlt sie, bleibt es offen (Codex 03.12.).
    const treffer = staemme.map(st => ({ st, b: st.replace(/^M-(TEP)?/, '').replace(/\d+$/, '') }))
      .filter(x => x.b.length >= 4 && /^[A-Z]+$/.test(x.b) && l.startsWith(x.b));
    const max = Math.max(0, ...treffer.map(x => x.b.length));
    const linieStaemme = [...new Set(treffer.filter(x => x.b.length === max).map(x => x.st))];
    const sku = linieStaemme.length === 1 ? `${linieStaemme[0]}_${farbe3(farbe)}` : null;
    if (sku && bekannt.has(sku)) skus.add(sku); else offen.push(`${linie} Farbe ${farbe}`);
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
 * oder ohne Auftrag), kommt nicht noch einmal; eine im Shop schon gesperrte SKU gar nicht.
 */
export function sperrEreignisse({ skus = [], mail = {}, offeneJeSku = new Map(), lexikon = {}, aktiv = new Map(), jetzt = new Date() } = {}) {
  const fehler = `Lieferant meldet „nicht verfügbar“ (Mail vom ${datumKurz(mail.datum)}${mail.betreff ? `, „${String(mail.betreff).slice(0, 80)}“` : ''}). Im Shop noch nicht gesperrt – „Erneut sperren“ sperrt die Farbe.`;
  const aus = [];
  for (const sku of skus) {
    const s = aktiv.get(sku);
    // Im Shop schon gesperrt (von Hand oder frueher): nichts eintragen, Shopify nicht noch einmal fragen.
    if (s?.imShop) continue;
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
    const a = auswerten({ betreff: mail.betreff, text: mailText(mail) });
    if (!a.absage) {
      ergebnisse.push({ id: n.id, absage: false });
      continue;
    }
    // Nicht sicher (gemischt, Zusage, nur Betreff): nichts sperren, alle genannten Artikel "von Hand".
    const z = zuordnen(a.artikel, bekannt);
    const skus = a.sicher ? z.skus : [];
    const offen = a.sicher ? z.offen : [...a.artikel.artNr, ...a.artikel.linieFarbe.map(x => `${x.linie} Farbe ${x.farbe}`)];
    // Bekannte Sperren um das schon Geplante ergaenzen, damit zwei Mails zur selben Farbe nicht doppelt eintragen.
    const ev = sperrEreignisse({ skus, mail, offeneJeSku, lexikon, aktiv: sperrStand([...sperren, ...neueEreignisse]), jetzt });
    neueEreignisse.push(...ev);
    ergebnisse.push({
      id: n.id, absage: true, betreff: String(mail.betreff || '').slice(0, 160), datum: mail.datum || null, skus, offen,
      auftraege: [...new Set(skus.flatMap(s => (offeneJeSku.get(s) || []).map(o => o.orderName)))],
      ohneArtikel: !skus.length && !offen.length, ...(a.grund ? { grund: a.grund } : {}),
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
  const vonHand = abs.filter(e => e.offen.length || e.ohneArtikel || e.grund).map(e => `„${e.betreff || 'ohne Betreff'}“${e.grund ? ` (${e.grund})` : ''}${e.offen.length ? `: ${e.offen.join(', ')}` : ': kein Artikel erkannt'}`);
  const teile = [`${abs.length} Muster-Absage(n)`];
  if (skus.length) teile.push(`${skus.length} Farbe(n) als nicht lieferbar erkannt (${skus.join(', ')})`);
  if (auftraege.length) teile.push(`betrifft ${auftraege.join(', ')}`);
  if (vonHand.length) teile.push(`von Hand: ${vonHand.join('; ')}`);
  return { text: teile.join(' · '), vonHand };
}
