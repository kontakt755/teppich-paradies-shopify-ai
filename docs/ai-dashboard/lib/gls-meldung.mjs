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
import { lieferwegVon } from './lieferweg.mjs';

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
/**
 * Strasse mit Hausnummer samt Zusatz ("14a", "14 a"); Shopify fuehrt oft einen Zusatz davor ("Firma, Strasse 1"): der letzte
 * Teil mit Ziffer zaehlt. Was GLS hinter die Hausnummer haengt ("Musterweg 11 Will"), faellt weg.
 */
const strasseVon = t => {
  const teil = String(t ?? '').split(',').map(x => x.trim()).filter(x => /\d/.test(x)).pop() ?? '';
  const m = /^(.*\D)(\d+)\s*([a-z](?![a-zäöüß]))?/i.exec(teil);
  return m ? adressKern(`${m[1]}${m[2]}${m[3] || ''}`) : '';
};

const strasseGleich = (gls, strasse) => { const s = strasseVon(strasse); return s.length >= 4 && gls === s; };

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

/**
 * Gehoert der Versender zu diesem Lieferanten? Sind Namen in `glsVersender` hinterlegt (lieferbelege/einstellungen.json,
 * privat: { "<Kennung>": ["Name"] }), gelten nur diese, sonst der volle Anzeigename. Ohne Beleg: nein.
 */
function versenderPasst(versender, lieferant, stammdaten, glsVersender) {
  const worte = t => normalisiere(t).replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  const eigene = glsVersender?.[lieferant];
  const namen = (eigene?.length ? eigene : [stammdaten?.lieferanten?.[lieferant]?.anzeigename]).map(worte).filter(n => n.length >= 4);
  return namen.some(n => ` ${worte(versender)} `.includes(` ${n} `));
}

/**
 * Welche Positionen bucht eine GLS-Meldung? Nur wenn PLZ und Strasse zu genau einer Bestellung mit offener Ware passen,
 * die Ware von einem Lieferanten kommt und der Versender nachweislich dieser Lieferant ist.
 * GLS nennt den Inhalt nicht: Mehrere Positionen bucht nur der Schalter `mehrere` (glsMehrere), mehr als ein Stueck
 * einer Position oder mehrere GLS-Sendungen zur selben Bestellung nie.
 * Nie: Paket an uns, eigenes Paket, Bestellung nach der Meldung, noch offenes Muster an derselben Anschrift (das Paket
 * koennte das Muster sein), Eigenleistung (Ware kommt erst zu uns), gesperrter oder verworfener Vermerk, Stopp im Plan,
 * vermerkter Lieferweg zu uns oder zum Kettler, schon ein Teil in Shopify versendet.
 * @returns {{liste: object[], info: object[], offen: {nummer:string, grund:string}[]}}
 *   info: wie `liste`, aber auch fuer Bestellungen mit mehreren Positionen - ergaenzt nur Buchungen, die ein Beleg schon traegt
 */
export function planeGlsBuchungen({ meldungen = {}, kandidaten = [], stammdaten = null, plan = null, glsVersender = {}, mehrere = false } = {}) {
  const liste = [];
  const info = [];
  const offen = [];
  const schon = new Set();
  const mehrfach = new Set();
  // Eine AB sagt nichts zum Versand; ein Beleg eines unbeteiligten Absenders auch nicht. Jeder andere Stopp haelt an.
  const gestoppt = new Map((plan?.gestoppt || []).filter(g => g.art !== 'ab' && !/^Absender liefert/.test(g.grund || '')).map(g => [`${g.orderId}|${g.lineItemId ?? '*'}`, g.grund || 'gestoppt']));
  const istOffen = p => p.shopifyOffen !== false && [undefined, null, 'bestellt'].includes(p.eintrag?.status);
  const gesperrt = p => ['rechnung', 'versand'].some(a => p.eintrag?.belegvermerke?.[a]?.vorschlag?.entscheidung === 'verworfen' || p.eintrag?.belegvermerke?.[a]?.gesperrt);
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
    const ware = k.positionen.filter(p => !p.istMuster && !p.eigenleistung && istOffen(p));
    if (ware.some(p => p.lagerware === true)) { nein(`${k.orderName}: enthält Lagerware`); continue; }
    const stopp = [k.orderId + '|*', ...ware.map(p => `${k.orderId}|${p.lineItemId}`)].map(x => gestoppt.get(x)).find(Boolean);
    if (stopp) { nein(`${k.orderName}: ${stopp}`); continue; }
    if (ware.some(gesperrt)) { nein(`${k.orderName}: Beleg gesperrt oder als falsch gemeldet`); continue; }
    if (k.positionen.some(p => p.eigenleistung && istOffen(p))) { nein(`${k.orderName}: Eigenleistung offen`); continue; }
    const von = new Set(ware.map(p => p.lieferant || 'UNGEKLAERT'));
    if (von.size > 1) { nein(`${k.orderName}: Ware von mehreren Lieferanten offen`); continue; }
    if (!versenderPasst(m.versender, [...von][0], stammdaten, glsVersender)) { nein(`${k.orderName}: Versender ist nicht als Lieferant der Ware belegt`); continue; }
    const wegPasst = p => { const lw = p.eintrag ? lieferwegVon(p, p.eintrag, { vorschlag: false }) : null; return !lw?.belegt || ['hersteller', 'baustelle'].includes(lw.weg); };
    if (!ware.every(wegPasst)) { nein(`${k.orderName}: Lieferweg laut Bestellung nicht zum Kunden`); continue; }
    if (ware.some(p => p.shopifyTeil === true)) { nein(`${k.orderName}: ein Teil ist schon versendet`); continue; }
    // Zweite Sendung zur selben Bestellung: welche Ware in welchem Paket liegt, sagt GLS nicht - dann gilt keine.
    if (schon.has(k.orderId)) { mehrfach.add(k.orderId); nein(`${k.orderName}: mehrere GLS-Sendungen zu dieser Bestellung`); continue; }
    const bucht = (ware.length === 1 || mehrere) && !ware.some(p => p.mengeBestellt > 1);
    if (!bucht) nein(`${k.orderName}: mehrere Positionen oder Stück offen, GLS nennt den Inhalt nicht`);
    schon.add(k.orderId);
    const tag = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });
    const notiz = m.zugestelltAm ? `Still abgehakt laut GLS: zugestellt am ${tag.format(new Date(m.zugestelltAm))}` : `Still abgehakt laut GLS: unterwegs seit ${tag.format(new Date(m.gemeldetAm))}`;
    for (const p of ware) {
      info.push({ orderId: k.orderId, lineItemId: p.lineItemId, art: 'versand', belegId: `gls:${m.nummer}`, datum: m.gemeldetAm, sendung: { nummer: m.nummer, dienst: 'GLS' }, zugestellt: Boolean(m.zugestelltAm), notiz });
      if (bucht) liste.push(info.at(-1));
    }
  }
  const eine = b => !mehrfach.has(b.orderId);
  return { liste: liste.filter(eine), info: info.filter(eine), offen };
}

/** Buchungen laut Beleg um Sendungsnummer und "zugestellt" ergaenzen - nie, wenn der Beleg eine andere Sendungsnummer nennt. */
export function ergaenzeUmGls(buchungen, info) {
  const key = b => `${b.orderId}::${b.lineItemId}`;
  const von = new Map(info.map(g => [key(g), g]));
  return buchungen.map((b) => {
    const g = von.get(key(b));
    if (!g || (b.sendung?.nummer && String(b.sendung.nummer).replace(/\D/g, '') !== g.sendung.nummer)) return b;
    return { ...b, sendung: b.sendung || g.sendung, zugestellt: b.zugestellt || g.zugestellt };
  });
}
