/**
 * Dienstlauf zum Beleg-gestuetzten Abhaken (Benutzer 04.12.2026): setzt nach jeder Beleg-Uebernahme die
 * Belegvermerke "AB da" und "Rechnung da" an sicher zugeordneten Positionen. Die Regeln stehen in
 * docs/ai-dashboard/lib/belegvermerke.mjs, der Schreibweg in auftragsstatus.mjs (setzeBelegvermerke).
 *
 * Schalter: $TP_PRIVAT_DIR/lieferbelege/einstellungen.json  { "vermerke": "aus" | "trocken" | "scharf" }
 *   Ohne Datei laeuft der Dienst TROCKEN (zaehlt, schreibt nichts). Eine unlesbare Datei schaltet ab.
 * Stand:    $TP_PRIVAT_DIR/lieferbelege/vermerke-stand.json - nur Zahlen (fuer den Sekretaer-Bericht und
 *   den Probelauf), nie Namen, Bestellnummern oder Belegtexte.
 *
 * Dieser Lauf bucht nie in Shopify, schickt nie eine Mail und setzt nie einen Schritt. Das stille Abhaken
 * (Stufe 3, Schalter `still`) ist ein eigener Lauf im Dashboard-Dienst (belegStillBuchen in scripts/dashboard-api.mjs).
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { auftragsstatusPfad, leseAlle, setzeBelegvermerke, bucheBestelltLautBeleg } from './auftragsstatus.mjs';
import { planeVermerke, versandVorschlag, messungAus } from '../../docs/ai-dashboard/lib/belegvermerke.mjs';
import { lieferwegVon } from '../../docs/ai-dashboard/lib/lieferweg.mjs';
import { planeAbBestellt, eingangsVorschlag } from '../../docs/ai-dashboard/lib/beleg-bestellt.mjs';

export const MODI = Object.freeze(['aus', 'trocken', 'scharf']);
const TAGE_MAX = 30;
const BERLIN = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });

const ordner = privatDir => path.join(privatDir || process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse'), 'lieferbelege');
export const einstellungenPfad = privatDir => path.join(ordner(privatDir), 'einstellungen.json');
export const vermerkStandPfad = privatDir => path.join(ordner(privatDir), 'vermerke-stand.json');

/** Fehlt die Datei: trocken. Unlesbar oder unbekannter Wert: aus - nie versehentlich scharf. */
export function leseBelegEinstellungen(privatDir) {
  let roh;
  try { roh = fs.readFileSync(einstellungenPfad(privatDir), 'utf8'); } catch (e) {
    const m = e?.code === 'ENOENT' ? 'trocken' : 'aus';
    return { vermerke: m, still: m, abBestellt: m, avisMail: m, stillStreng: false, sammelBuchen: false, lieferortZaehlt: false, glsMehrere: false, glsVersender: {} };
  }
  try {
    const d = JSON.parse(roh);
    const vermerke = MODI.includes(d?.vermerke) ? d.vermerke : 'aus';
    // Stilles Abhaken (Stufe 3): eigener Schalter `still`; fehlt er, laeuft es trocken mit. Nie schaerfer als die Vermerke.
    const still = d?.still === undefined ? 'trocken' : MODI.includes(d.still) ? d.still : 'aus';
    // "Bestellt laut AB" (09.12.2026): eigener Schalter `abBestellt`, gleiche Regel - fehlt er: trocken, nie schaerfer als die Vermerke.
    const ab = d?.abBestellt === undefined ? 'trocken' : MODI.includes(d.abBestellt) ? d.abBestellt : 'aus';
    // Terminmail an den Kunden laut Avisierung (16.12.2026): eigener Schalter `avisMail`, gleiche Regel.
    const avis = d?.avisMail === undefined ? 'trocken' : MODI.includes(d.avisMail) ? d.avisMail : 'aus';
    const hoechstens = x => (vermerke === 'aus' ? 'aus' : x === 'scharf' && vermerke !== 'scharf' ? 'trocken' : x);
    return { vermerke, still: hoechstens(still), abBestellt: hoechstens(ab), avisMail: hoechstens(avis), stillStreng: d?.stillStreng === true,
      // Sammelbelege (22.12.2026): bucht das stille Abhaken auch Lieferschein-Bloecke einer Sammelrechnung (Shopify-Versand MIT Kundenmail)?
      // Standard AUS - ohne den Schalter bleibt es beim Vermerk. Nie schaerfer als `still`.
      sammelBuchen: d?.sammelBuchen === true && hoechstens(still) === 'scharf',
      // Lieferort laut Lieferschein (w-568): "Kunde" belegt das Lieferziel und heisst geliefert (ohne Kundenmail). Standard AUS, nie schaerfer als `still`.
      lieferortZaehlt: d?.lieferortZaehlt === true && hoechstens(still) === 'scharf',
      // GLS-Meldungen (lib/gls-meldung.mjs): mehrere offene Positionen als ein Paket buchen? Und welcher Versendername zu welcher Kennung gehoert.
      glsMehrere: d?.glsMehrere === true,
      glsVersender: Object.fromEntries(Object.entries(d?.glsVersender && typeof d.glsVersender === 'object' ? d.glsVersender : {}).map(([id, n]) => [id, (Array.isArray(n) ? n : [n]).filter(x => typeof x === 'string')])) };
  } catch { return { vermerke: 'aus', still: 'aus', abBestellt: 'aus', avisMail: 'aus', stillStreng: false, sammelBuchen: false, lieferortZaehlt: false, glsMehrere: false, glsVersender: {} }; }
}

/** Letzter Stand des Laufs oder null (fehlt/kaputt: der Bericht laesst die Zeile dann weg). */
export function leseVermerkStand(privatDir) {
  try {
    const d = JSON.parse(fs.readFileSync(vermerkStandPfad(privatDir), 'utf8'));
    return d && typeof d === 'object' && !Array.isArray(d) ? d : null;
  } catch { return null; }
}

function schreibeStand(privatDir, stand) {
  const datei = vermerkStandPfad(privatDir);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(stand, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

const zaehle = (liste, schluessel) => liste.reduce((z, x) => { const k = schluessel(x); z[k] = (z[k] || 0) + 1; return z; }, {});

/** Offene Hinweise "vermutlich versendet/unterwegs" ueber alle Positionen - mit dem Stand, der gerade gilt. */
function offeneVorschlaege(kandidaten, eintragVon) {
  const n = { versendet: 0, unterwegs: 0 };
  for (const k of kandidaten) for (const p of k.positionen) {
    const v = versandVorschlag(p, eintragVon(k, p));
    if (v) n[v.art] += 1;
  }
  return n;
}

/**
 * Ein Lauf: planen, (im Modus scharf) schreiben, Zahlen ablegen.
 * @param {object} o
 * @param {{belege: object[], kandidaten: object[], stammdaten: object}} o.kontext  wie das Control Center sie sieht
 *   (Belege mit Zuordnung und Lieferant, Kandidaten mit Auftragsfluss-Eintrag)
 * @param {'aus'|'trocken'|'scharf'} [o.modus]  ohne Angabe aus den Einstellungen
 * @returns Zahlen ohne Namen: { modus, gesetzt, unveraendert, gestoppt, arten, gruende, vorschlaege }
 */
export function vermerkeLauf({ privatDir, kontext, modus = null, jetzt = new Date() } = {}) {
  const m = MODI.includes(modus) ? modus : leseBelegEinstellungen(privatDir).vermerke;
  if (m === 'aus') return { modus: 'aus', gesetzt: 0, unveraendert: 0, gestoppt: 0, gesperrt: 0, arten: {}, gruende: {}, vorschlaege: { versendet: 0, unterwegs: 0 } };
  const plan = planeVermerke(kontext);
  const datei = auftragsstatusPfad(privatDir);
  const r = setzeBelegvermerke(datei, plan.setzen, { jetzt, trocken: m !== 'scharf', sperren: plan.sperren });
  // Was der Schreibweg selbst ablehnt (Stand hat sich seit dem Lesen geaendert), zaehlt wie gestoppt.
  const gestoppt = [...plan.gestoppt, ...r.abgelehnt];
  const frisch = m === 'scharf' ? leseAlle(datei) : null;
  // Trocken: so, als waeren die Vermerke gesetzt - sonst zeigte der Probelauf nie einen Vorschlag.
  const geplant = new Map(plan.setzen.filter(v => v.art === 'rechnung').map(v => [`${v.orderId}::${v.lineItemId}`, v]));
  const gesperrtGeplant = new Set(plan.sperren.filter(x => x.art === 'rechnung').map(x => `${x.orderId}::${x.lineItemId}`));
  const eintragVon = (k, p) => {
    const key = `${k.orderId}::${p.lineItemId}`;
    if (frisch) return frisch[key] || null;
    const v = geplant.get(key);
    let e = p.eintrag || null;
    if (e?.belegvermerke?.rechnung && gesperrtGeplant.has(key)) e = { ...e, belegvermerke: { ...e.belegvermerke, rechnung: { ...e.belegvermerke.rechnung, gesperrt: { grund: 'Probelauf' } } } };
    return v && e ? { ...e, belegvermerke: { ...(e.belegvermerke || {}), rechnung: { ...(e.belegvermerke?.rechnung || {}), belegId: v.belegId, datum: v.datum, amVersandtag: v.amVersandtag, quelle: 'beleg' } } } : e;
  };
  const ergebnis = {
    modus: m, gesetzt: r.gesetzt.length, unveraendert: r.unveraendert, gestoppt: gestoppt.length, gesperrt: r.gesperrt.length,
    arten: zaehle(r.gesetzt, v => v.art), gruende: zaehle(gestoppt, g => g.grund.replace(/\d+ verschiedene/, 'verschiedene')),
    vorschlaege: offeneVorschlaege(kontext.kandidaten || [], eintragVon),
  };
  const alt = leseVermerkStand(privatDir) || {};
  const heute = BERLIN.format(jetzt);
  const jeTag = { ...(alt.gesetztJeTag || {}) };
  if (m === 'scharf') jeTag[heute] = (jeTag[heute] || 0) + ergebnis.gesetzt;
  schreibeStand(privatDir, {
    am: jetzt.toISOString(), modus: m, letzterLauf: { gesetzt: ergebnis.gesetzt, unveraendert: ergebnis.unveraendert, gestoppt: ergebnis.gestoppt, gesperrt: ergebnis.gesperrt, arten: ergebnis.arten, gruende: ergebnis.gruende },
    vorschlaege: ergebnis.vorschlaege,
    ...(alt.still ? { still: alt.still } : {}), ...(alt.stillJeTag ? { stillJeTag: alt.stillJeTag } : {}),
    ...(alt.abBestellt ? { abBestellt: alt.abBestellt } : {}), ...(alt.abBestelltJeTag ? { abBestelltJeTag: alt.abBestelltJeTag } : {}),
    gesetztJeTag: Object.fromEntries(Object.entries(jeTag).sort().slice(-TAGE_MAX)),
  });
  return ergebnis;
}

const median = l => (l.length ? l[Math.floor((l.length - 1) / 2)] : null);

/**
 * Kurzbericht `npm run -s belege -- messung`: je Lieferant (nur Kennung) Vorschlaege, Trefferquote, Tage zwischen
 * Rechnung und Versand-/Eingangsbuchung und die gezaehlten Versandmeldungen. Liest nur.
 */
export function messung({ kontext } = {}) {
  const positionen = (kontext?.kandidaten || []).flatMap(k => k.positionen.map(p => ({ lieferant: p.lieferant, weg: lieferwegVon(p, p.eintrag, { vorschlag: false })?.weg || null, eintrag: p.eintrag })));
  const jeLieferant = messungAus({ positionen, belege: kontext?.belege || [] });
  const zeilen = Object.keys(jeLieferant).sort().map((id) => {
    const m = jeLieferant[id];
    const v = m.vorschlaege;
    const regel = kontext?.stammdaten?.lieferanten?.[id]?.rechnungAmVersandtag;
    const teile = [];
    if (v.gesamt) teile.push(`${v.gesamt} Vorschläge, ${v.bestaetigt} bestätigt, ${v.verworfen} verworfen, ${v.offen} offen · Trefferquote ${m.trefferquote === null ? 'noch offen' : `${m.trefferquote} %`}`);
    if (m.still) teile.push(`${m.still} still abgehakt (zählen nicht in die Trefferquote)`);
    if (m.nachtraeglich) teile.push(`${m.nachtraeglich} Rechnungen erst nach der Buchung erfasst (zählen nicht als Vorschlag)`);
    teile.push(`Rechnungen ${m.rechnungen}${m.tage.length ? ` · Tage Rechnung→Buchung: Median ${median(m.tage)}, 0–1 Tage bei ${m.tage.filter(t => t >= 0 && t <= 1).length} von ${m.tage.length}` : ''}`);
    teile.push(`Versandmeldungen ${m.versandmeldungen.gesamt}, mit Sendungsnummer ${m.versandmeldungen.mitSendungsnummer}, sicher zugeordnet ${m.versandmeldungen.sicherZugeordnet}`);
    teile.push(`Regel: ${regel === true ? 'Rechnung am Versandtag' : regel === false ? 'Rechnung ist Buchhaltung' : 'nicht geprüft'}`);
    return `Lieferant ${id}: ${teile.join(' · ')}`;
  });
  return { jeLieferant, text: zeilen.length ? zeilen.join('\n') : 'Noch keine Belegvermerke – nichts zu messen.' };
}

/** Zahlen des letzten Laufs "stilles Abhaken" in den Stand schreiben (nur Zahlen, wie oben). */
export function merkeStillLauf(privatDir, ergebnis, jetzt = new Date()) {
  const alt = leseVermerkStand(privatDir) || {};
  const heute = BERLIN.format(jetzt);
  const jeTag = { ...(alt.stillJeTag || {}) };
  if (ergebnis.gebucht) jeTag[heute] = (jeTag[heute] || 0) + ergebnis.gebucht;
  schreibeStand(privatDir, { ...alt, still: { am: jetzt.toISOString(), ...ergebnis }, stillJeTag: Object.fromEntries(Object.entries(jeTag).sort().slice(-TAGE_MAX)) });
}

/**
 * "Bestellt laut AB" (09.12.2026): offene Positionen mit eindeutig zugeordneter Auftragsbestaetigung als bestellt
 * buchen (Regel: planeAbBestellt, Schreibweg: bucheBestelltLautBeleg). Schalter `abBestellt` in
 * lieferbelege/einstellungen.json; ohne Eintrag trocken. Nur der Dienstlauf (`merken`) schreibt den Stand.
 * @returns Zahlen ohne Namen: { modus, geplant, gebucht, gestoppt, gruende, eingangVorbelegt }
 */
export function abBestelltLauf({ privatDir, kontext, modus = null, jetzt = new Date(), merken = true } = {}) {
  const m = MODI.includes(modus) ? modus : leseBelegEinstellungen(privatDir).abBestellt;
  if (m === 'aus') return { modus: 'aus', geplant: 0, gebucht: 0, gestoppt: 0, gruende: {}, eingangVorbelegt: 0 };
  const plan = planeAbBestellt(kontext);
  const r = bucheBestelltLautBeleg(auftragsstatusPfad(privatDir), plan.buchen, { jetzt, trocken: m !== 'scharf' });
  const gestoppt = [...plan.gestoppt, ...r.abgelehnt];
  // Wie viele Zeilen gerade "Laut Lieferschein eingetroffen?" zeigen (nur Zaehlung, gebucht wird dort nie).
  const eingangVorbelegt = (kontext.kandidaten || []).reduce((n, k) => n + k.positionen.filter(p => eingangsVorschlag(p, p.eintrag)).length, 0);
  const ergebnis = { modus: m, geplant: plan.buchen.length, gebucht: m === 'scharf' ? r.gebucht.length : 0, gestoppt: gestoppt.length, gruende: zaehle(gestoppt, g => g.grund), eingangVorbelegt };
  if (merken) {
    const alt = leseVermerkStand(privatDir) || {};
    const heute = BERLIN.format(jetzt);
    const jeTag = { ...(alt.abBestelltJeTag || {}) };
    if (ergebnis.gebucht) jeTag[heute] = (jeTag[heute] || 0) + ergebnis.gebucht;
    schreibeStand(privatDir, { ...alt, abBestellt: { am: jetzt.toISOString(), ...ergebnis }, abBestelltJeTag: Object.fromEntries(Object.entries(jeTag).sort().slice(-TAGE_MAX)) });
  }
  return ergebnis;
}
