/**
 * Abruf der Google Search Console (nur lesend) fuer den SEO-Monitor: baut die Abfragen, wandelt die
 * Antworten und liefert dieselben Tabellen, die Google auch als Export anbietet. Kein KI-Aufruf.
 *
 * `holen` ist austauschbar, damit alles mit ausgedachten Antworten getestet wird. Anmeldung und Token:
 * operations/scripts/seo-monitor.mjs (--anmelden).
 */
import { DATEN_AB, FENSTER_TAGE, tagPlus, verbinde } from './seo-monitor.mjs';

export const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const BASIS = 'https://www.googleapis.com/webmasters/v3/sites';
/** Obergrenze der Schnittstelle je Antwort. */
export const ZEILEN_JE_ANTWORT = 25000;
/** Notbremse: mehr als 250.000 Zeilen hat dieser Shop nicht. */
const MAX_SEITEN = 10;
const GESAMT_TAGE = 90;

/** Koerper fuer searchanalytics.query. "final" laesst die noch wachsenden letzten zwei, drei Tage weg. */
export function abfrageKoerper({ von, bis, dimensionen, startZeile = 0 }) {
  return { startDate: von, endDate: bis, dimensions: dimensionen, type: 'web', dataState: 'final', rowLimit: ZEILEN_JE_ANTWORT, startRow: startZeile };
}

export function zeilenAus(antwort) {
  return (antwort?.rows ?? []).map(r => ({ schluessel: r.keys, klicks: r.clicks, impressionen: r.impressions, position: r.position }));
}

async function google(url, token, { holen = fetch, body } = {}) {
  const anfrage = () => holen(url, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  let r = await anfrage();
  // Projektregel: bei 429/503 hoechstens ein unmittelbarer zweiter Versuch.
  if (r.status === 429 || r.status === 503) r = await anfrage();
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Search Console ${r.status}: ${j.error?.message || 'keine Einzelheiten'}`), { status: r.status });
  return j;
}

export async function abfrage(property, token, { von, bis, dimensionen }, deps = {}) {
  const alle = [];
  for (let i = 0; i < MAX_SEITEN; i += 1) {
    const teil = zeilenAus(await google(`${BASIS}/${encodeURIComponent(property)}/searchAnalytics/query`, token, { ...deps, body: abfrageKoerper({ von, bis, dimensionen, startZeile: alle.length }) }));
    alle.push(...teil);
    if (teil.length < ZEILEN_JE_ANTWORT) break;
  }
  return alle;
}

/** Die Property unseres Shops: Domain-Property vor einzelner Adresse. Nicht eindeutig = null. */
export function propertyWaehlen(sites, domain = 'teppich-paradies.net') {
  const passend = (sites ?? []).filter(s => s.permissionLevel !== 'siteUnverifiedUser').map(s => s.siteUrl)
    .filter(u => u === `sc-domain:${domain}` || new RegExp(`^https://(www\\.)?${domain.replaceAll('.', '\\.')}/$`).test(u));
  return passend.find(u => u.startsWith('sc-domain:')) ?? (passend.length === 1 ? passend[0] : null);
}

export async function propertiesLesen(token, deps = {}) {
  return (await google(BASIS, token, deps)).siteEntry ?? [];
}

const feld = w => { const s = String(w ?? ''); return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
const csv = (kopf, zeilen) => `${[kopf, ...zeilen].map(z => z.map(feld).join(',')).join('\n')}\n`;
const werte = z => [z.klicks, z.impressionen, z.position === null ? 0 : Math.round(z.position * 100) / 100];
const METRIK = ['Klicks', 'Impressionen', 'Position'];
const benannt = zeilen => zeilen.map(z => ({ name: z.schluessel[0], ...z }));
const einfach = (kopf, zeilen) => csv([kopf, ...METRIK], zeilen.map(z => [...z.schluessel, ...werte(z)]));

function vergleichCsv(kopf, neu, alt, raumNeu, raumAlt) {
  const spalten = METRIK.flatMap(m => [`${raumNeu.von} - ${raumNeu.bis} ${m}`, `${raumAlt.von} - ${raumAlt.bis} ${m}`]);
  return csv([kopf, ...spalten], verbinde(benannt(neu), benannt(alt)).map(z => { const [a, b] = [werte(z.neu), werte(z.alt)]; return [z.name, a[0], b[0], a[1], b[1], a[2], b[2]]; }));
}

/** Volle Monate seit Datenbeginn bis zum letzten Tag, fuer die noch keine Datei da ist. */
export function fehlendeMonate(bis, vorhanden = []) {
  const aus = [];
  for (let m = DATEN_AB.slice(0, 7); ; ) {
    const [j, n] = m.split('-').map(Number);
    const ende = new Date(Date.UTC(j, n, 0)).toISOString().slice(0, 10);
    if (ende > bis) return aus;
    if (`${m}-01` >= DATEN_AB && !vorhanden.includes(m)) aus.push({ monat: m, von: `${m}-01`, bis: ende });
    m = tagPlus(ende, 1).slice(0, 7);
  }
}

/**
 * Alle Tabellen eines Laufs. Rueckgabe { bis, dateien: { name: csv }, monate: { 'JJJJ-MM': csv } } - erst
 * wenn jede Abfrage geklappt hat; ein halber Abruf ersetzt nie einen guten.
 */
export async function abrufen({ property, token, heute, vorhandeneMonate = [], ...deps }) {
  const frage = (von, bis, dimensionen) => abfrage(property, token, { von, bis, dimensionen }, deps);
  const frueh = tagPlus(heute, -GESAMT_TAGE - 5);
  const alleTage = (await frage(frueh < DATEN_AB ? DATEN_AB : frueh, heute, ['date'])).sort((a, b) => (a.schluessel[0] < b.schluessel[0] ? -1 : 1));
  const bis = alleTage.at(-1)?.schluessel[0];
  if (!bis) throw new Error('Search Console: keine Tageszahlen im Zeitraum');
  const start = tagPlus(bis, 1 - GESAMT_TAGE);
  const von = start < DATEN_AB ? DATEN_AB : start;
  const neu = { von: tagPlus(bis, 1 - FENSTER_TAGE), bis };
  const alt = { von: tagPlus(bis, 1 - 2 * FENSTER_TAGE), bis: tagPlus(bis, -FENSTER_TAGE) };
  const dateien = {
    'tage.csv': einfach('Datum', alleTage.filter(z => z.schluessel[0] >= von)),
    'suchanfragen.csv': einfach('Suchanfragen', await frage(von, bis, ['query'])),
    'seiten.csv': einfach('Seiten', await frage(von, bis, ['page'])),
    'je-seite.csv': csv(['Seite', 'Suchanfrage', ...METRIK], (await frage(von, bis, ['page', 'query'])).map(z => [...z.schluessel, ...werte(z)])),
    'vergleich-suchanfragen.csv': vergleichCsv('Suchanfragen', await frage(neu.von, neu.bis, ['query']), await frage(alt.von, alt.bis, ['query']), neu, alt),
    'vergleich-seiten.csv': vergleichCsv('Seiten', await frage(neu.von, neu.bis, ['page']), await frage(alt.von, alt.bis, ['page']), neu, alt),
  };
  const monate = {};
  for (const m of fehlendeMonate(bis, vorhandeneMonate)) monate[m.monat] = einfach('Seiten', await frage(m.von, m.bis, ['page']));
  return { bis, dateien, monate };
}
