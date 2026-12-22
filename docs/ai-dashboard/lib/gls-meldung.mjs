/**
 * GLS-Meldungen zu Direktlieferungen (Benutzer 22.12.2026): Schickt ein Hersteller per GLS direkt an den Kunden, mailt GLS
 * uns beim Versand "Dein GLS Paket ist unterwegs!" mit Sendungsnummer, Versender und Empfaengeranschrift, spaeter
 * "kommt heute" und "zugestellt". Bis dahin las das niemand aus; die Kunden bekamen keine Versandmail.
 *
 * Hier: Meldung lesen, je Sendungsnummer zusammenfuehren, genau einer offenen Bestellung zuordnen. Gebucht wird in
 * belegStillBuchen (scripts/dashboard-api.mjs, Schalter `still`) - mit Versandmail, solange das Paket unterwegs ist,
 * ohne Mail, wenn es schon zugestellt ist. Reine Funktionen, kein Netz, keine Dateien.
 */
import { normalisiere, domainVon } from './lieferbelege.mjs';

export const GLS_DOMAIN = 'gls-pakete.de';
/** So viele Sendungen behaelt die Ablage hoechstens (aelteste fallen weg). */
export const GLS_MAX = 500;
const UNSERE_PLZ = '16515';
const UNSERE_STRASSE = 'saarlandstr73';
const EIGEN = /teppich.{0,3}paradies|\btp oranienburg/;

export const istGlsMail = von => { const d = domainVon(von) || ''; return d === GLS_DOMAIN || d.endsWith(`.${GLS_DOMAIN}`); };

/** Lange Verfolgungslinks "( https://… )" entfernen: sie machen den Text unlesbar lang. */
export const ohneLinks = t => String(t ?? '').replace(/\(\s*https?:\/\/[^\s)]+\s*\)/g, '').replace(/https?:\/\/\S+/g, '');

const adressKern = t => normalisiere(t).replace(/strasse|str\./g, 'str').replace(/[^a-z0-9]/g, '');
/** Strasse mit Hausnummer; Shopify fuehrt oft einen Zusatz davor ("Firma, Strasse 1"): der letzte Teil mit Ziffer zaehlt. */
const strasseVon = t => adressKern(String(t ?? '').split(',').map(x => x.trim()).filter(x => /\d/.test(x)).pop() ?? '');

/** Gleiche Strasse mit Hausnummer? GLS haengt manchmal den Namen an ("Musterweg 11 Will"); "11a" und "110" sind andere Haeuser. */
const strasseGleich = (gls, strasse) => {
  const s = strasseVon(strasse);
  return s.length >= 4 && /\d/.test(s) && gls.startsWith(s) && !/^(?:\d|[a-z]$)/.test(gls.slice(s.length));
};

/** Name und Anschrift aus den Zeilen nach einer Ueberschrift ("Empfänger", "Zustellort", "Versender"). */
function abschnitt(zeilen, titel) {
  const i = zeilen.findIndex(z => normalisiere(z) === titel);
  if (i < 0) return null;
  const teil = zeilen.slice(i + 1, i + 6);
  const a = teil.findIndex(z => /(?<!\d)\d{5}(?!\d)\s+\S/.test(z));
  if (a < 0) return { name: teil[0] || null, plz: null, strasse: null };
  const m = /^(.*?)[\s,]*(?<!\d)(\d{5})(?!\d)\s+\S/.exec(teil[a]);
  // Steht vor der Postleitzahl nichts, ist die Zeile davor die Strasse.
  const strasse = m[1].trim() || teil[a - 1] || '';
  return { name: teil[0] || null, plz: m[2], strasse: strasseVon(strasse) || null };
}

/**
 * @returns {null|{nummer:string, status:'unterwegs'|'heute'|'zugestellt', versender:string|null, plz:string|null, strasse:string|null}}
 */
export function glsMeldung(mail) {
  if (!istGlsMail(mail?.von)) return null;
  const betreff = normalisiere(mail?.betreff);
  const status = /zugestellt/.test(betreff) && !/nicht/.test(betreff) ? 'zugestellt' : /kommt heute/.test(betreff) ? 'heute' : /unterwegs/.test(betreff) ? 'unterwegs' : null;
  if (!status) return null;
  const zeilen = ohneLinks(mail?.text).split(/\r?\n/).map(z => z.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const i = zeilen.findIndex(z => /^sendungsnummer\b/i.test(z));
  const nummer = i < 0 ? null : /(?<!\d)(\d{11,14})(?!\d)/.exec(zeilen.slice(i, i + 3).join(' '))?.[1];
  if (!nummer) return null;
  const an = abschnitt(zeilen, 'empfaenger') || abschnitt(zeilen, 'zustellort');
  return { nummer, status, versender: abschnitt(zeilen, 'versender')?.name?.slice(0, 80) || null, plz: an?.plz || null, strasse: an?.strasse || null };
}

/** Meldung in die Ablage `gls` (Sendungsnummer -> Stand) einarbeiten. Kein Empfaengername, nur PLZ und Strasse. */
export function merkeMeldung(ablage, m, { id, datum }) {
  const alt = ablage[m.nummer] || {};
  const frueh = [alt.gemeldetAm, datum].filter(Boolean).sort()[0];
  ablage[m.nummer] = {
    nummer: m.nummer, versender: alt.versender || m.versender, plz: alt.plz || m.plz, strasse: alt.strasse || m.strasse,
    gemeldetAm: frueh, zugestelltAm: m.status === 'zugestellt' ? alt.zugestelltAm || datum : alt.zugestelltAm || null,
    mailId: alt.gemeldetAm && alt.gemeldetAm <= datum ? alt.mailId : id,
  };
  const alle = Object.values(ablage);
  if (alle.length > GLS_MAX) for (const x of alle.sort((a, b) => a.gemeldetAm.localeCompare(b.gemeldetAm)).slice(0, alle.length - GLS_MAX)) delete ablage[x.nummer];
}

/** Bekannter Lieferant zum Versendernamen (erstes tragendes Wort des Anzeigenamens) oder null. */
function lieferantZuVersender(versender, stammdaten) {
  const v = normalisiere(versender);
  const treffer = Object.entries(stammdaten?.lieferanten || {}).filter(([, l]) => {
    const wort = normalisiere(l?.anzeigename).split(/[^a-z0-9]+/).find(w => w.length >= 4);
    return wort && new RegExp(`\\b${wort}\\b`).test(v);
  });
  return treffer.length === 1 ? treffer[0][0] : null;
}

/**
 * Welche Positionen bucht eine GLS-Meldung? Nur wenn PLZ und Strasse zu genau einer Bestellung mit offener Ware passen,
 * die Ware von einem Lieferanten kommt und der Versender ihm nicht widerspricht.
 * Nie: Paket an uns, eigenes Paket, Bestellung nach der Meldung, noch offenes Muster an derselben Anschrift (das Paket
 * koennte das Muster sein), "stimmt nicht" oder ein Stopp an der Bestellung.
 * @returns {{liste: object[], offen: {nummer:string, grund:string}[]}}
 */
export function planeGlsBuchungen({ meldungen = {}, kandidaten = [], stammdaten = null, plan = null } = {}) {
  const liste = [];
  const offen = [];
  const schon = new Set();
  const gestoppt = new Set((plan?.gestoppt || []).filter(g => g.art === 'storno' || /storn/i.test(g.grund || '')).map(g => g.orderId));
  const istOffen = p => p.shopifyOffen !== false && [undefined, null, 'bestellt'].includes(p.eintrag?.status);
  const gesperrt = p => ['rechnung', 'versand'].some(a => p.eintrag?.belegvermerke?.[a]?.vorschlag?.entscheidung === 'verworfen');
  for (const m of Object.values(meldungen).sort((a, b) => a.gemeldetAm.localeCompare(b.gemeldetAm))) {
    if (!m.plz || !m.strasse || m.strasse.length < 4 || EIGEN.test(normalisiere(m.versender))) continue;
    if (m.plz === UNSERE_PLZ && m.strasse.startsWith(UNSERE_STRASSE)) continue;
    const da = kandidaten.filter(k => k.plz === m.plz && strasseGleich(m.strasse, k.strasse) && (!k.datum || Date.parse(k.datum) <= Date.parse(m.gemeldetAm)));
    const mitWare = da.filter(k => k.positionen.some(p => !p.istMuster && !p.eigenleistung && istOffen(p)));
    if (!mitWare.length) continue;
    const nein = grund => offen.push({ nummer: m.nummer, grund });
    if (mitWare.length > 1) { nein('mehrere offene Bestellungen an dieser Anschrift'); continue; }
    if (da.some(k => k.positionen.some(p => p.istMuster && istOffen(p)))) { nein('an dieser Anschrift ist noch ein Muster offen'); continue; }
    const k = mitWare[0];
    if (gestoppt.has(k.orderId)) { nein(`${k.orderName}: Storno offen`); continue; }
    if (schon.has(k.orderId)) continue;
    const ware = k.positionen.filter(p => !p.istMuster && !p.eigenleistung && istOffen(p));
    if (ware.some(p => p.lagerware === true)) { nein(`${k.orderName}: enthält Lagerware`); continue; }
    if (ware.some(gesperrt)) { nein(`${k.orderName}: Beleg wurde als falsch gemeldet`); continue; }
    const von = new Set(ware.map(p => p.lieferant || 'UNGEKLAERT'));
    if (von.size > 1) { nein(`${k.orderName}: Ware von mehreren Lieferanten offen`); continue; }
    const bekannt = lieferantZuVersender(m.versender, stammdaten);
    if (bekannt && !von.has(bekannt) && !von.has('UNGEKLAERT')) { nein(`${k.orderName}: Versender passt nicht zum Lieferanten`); continue; }
    schon.add(k.orderId);
    const tag = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });
    const notiz = m.zugestelltAm ? `Still abgehakt laut GLS: zugestellt am ${tag.format(new Date(m.zugestelltAm))}` : `Still abgehakt laut GLS: unterwegs seit ${tag.format(new Date(m.gemeldetAm))}`;
    for (const p of [...ware, ...k.positionen.filter(x => x.eigenleistung && istOffen(x))]) {
      liste.push({ orderId: k.orderId, lineItemId: p.lineItemId, art: 'versand', belegId: `gls:${m.nummer}`, datum: m.gemeldetAm, sendung: { nummer: m.nummer, dienst: 'GLS' }, zugestellt: Boolean(m.zugestelltAm), notiz });
    }
  }
  return { liste, offen };
}
