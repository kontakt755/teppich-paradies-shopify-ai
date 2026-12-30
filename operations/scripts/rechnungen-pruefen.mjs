#!/usr/bin/env node
/**
 * Rechnungspruefer (Benutzer 24.11.2026, fester Betrieb seit 22.12.2026, Werkbank w-414): Warenrechnungen aus dem
 * Rechnungsarchiv (belege:monat) gegen die Auftragsbestaetigung desselben Lieferantenauftrags.
 *
 *   npm run -s rechnungen:pruefen -- --monat 2026-11              # Probelauf: prueft, schreibt nichts
 *   npm run -s rechnungen:pruefen -- --monat 2026-11 --schreiben  # legt die Ergebnisse ab
 *
 * Laeuft freitags nach `belege:monat --schreiben` mit (Dienst net.teppich-paradies.sammeldatei), nur fuer
 * neue Rechnungen und solche, die in den letzten 14 Tagen nicht pruefbar waren (die AB kann spaeter kommen). Mit
 * Vorgangszuordnung auch solche, an denen noch Vorgaenge ungeprueft sind (bis nach der Frist fuer die AB), dazu einmal jede, die noch ohne sie geprueft
 * wurde (nach dem Einschalten je Monat ein Lauf, der aelteste zuerst). Kommt dabei eine Abweichung dazu, geht noch
 * eine Mail raus.
 * AB-Texte kommen nur lesend aus dem Postfach (wie bei den Lieferbelegen) und werden nie gespeichert.
 * Ergebnis: $TP_PRIVAT_DIR/rechnungspruefung/ergebnisse.json - das Control Center zeigt es (Heute, Laden).
 * Mail an verkauf@ nur mit einstellungen.json "mailAnVerkauf": true (Ja des Benutzers 24.11.2026), je Abweichung
 * einmal, auch fuer schon gefundene der letzten 30 Tage (mit Vorgangszuordnung nur fuer Rechnungen, die nach deren
 * erstem Lauf kamen). Nie eine Mail an Lieferanten. Die Ausgabe nennt nur Zahlen.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { belegeOrdner, monatDavor, monatsGrenzen } from '../lib/belege.mjs';
import { leseBelege, lieferbelegePfad } from '../lib/lieferbelege.mjs';
import {
  PRUEFSTAND, TOLERANZ_EUR, pruefeRechnung, pruefeSatz, abNummern, nummerImText, vorgaengeIn, warenlieferant, vorgangDomains, vorgangHinweis, schonBerechnet, kettlerEinstellung, kettlerHinweis, rechnungenZurGutschrift,
  leseErgebnisse, leseEinstellungen, ergebnissePfad, einstellungenPfad, belegpreisePfad,
} from '../lib/rechnungspruefung.mjs';
import { belegpreiseAusXml } from '../lib/ek-rechnungen.mjs';
import { lesePostfach, postfachPfad } from '../lib/nachfass-versand.mjs';
import { sendeMail } from '../lib/smtp.mjs';
import { pdfAnalyse } from './belege-monat.mjs';
import { pdfTexte, lieferantenDomains } from './lieferbelege.mjs';
import { rechnungMail } from '../../docs/ai-dashboard/lib/rechnungspruefung.mjs';

const TAG_MS = 86400000;
/** So lange vor der Rechnung darf die AB liegen. */
const AB_FENSTER_TAGE = 150;
/** So weit darf der Zeitstempel einer Mail vor der eigenen Uhr liegen, ohne dass sie als falsch gilt. */
const UHR_TOLERANZ_MS = 3600000;
/** So lange wird eine nicht pruefbare Rechnung erneut versucht. */
const NOCHMAL_TAGE = 14;
/** Mit Vorgangszuordnung: So lange nach der Rechnung darf die AB kommen. */
const AB_NACH_TAGE = 14;
/** Zuschlag, bis eine AB sicher in der Lieferbeleg-Ablage steht. */
const AB_ABLAGE_TAGE = 2;
const abweichungSchluessel = a => `${a.vorgang ?? ''}|${a.position}|${a.art}`;
/** Abweichungen, die gegenueber dem gespeicherten Stand neu oder groesser sind. */
function neueAbweichungen(jetzige, alte = []) {
  const summe = (liste, k) => liste.filter(a => abweichungSchluessel(a) === k).reduce((x, a) => x + (Number(a.differenz) || 0), 0);
  return jetzige.filter((a) => {
    const k = abweichungSchluessel(a);
    return !alte.some(x => abweichungSchluessel(x) === k) || summe(jetzige, k) > summe(alte, k) + TOLERANZ_EUR;
  });
}
/** So weit zurueck wird eine Abweichung neu geprueft, wenn sich die Leseregeln geaendert haben (PRUEFSTAND). */
const NEU_LESEN_TAGE = 30;
const LAEUFE_MAX = 60;
/** Bis so weit zurueck werden noch nicht gemeldete Abweichungen per Mail nachgeholt. */
const MAIL_NACHHOLEN_TAGE = 30;

const jsonLesen = (p, ersatz) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return ersatz; } };

/**
 * @param {object} o
 * @param {Function} o.texte  (offen, optionen) => { mailId: [PDF-Text] } | null - in Tests ersetzbar
 * @returns Zahlen fuer die Ausgabe (keine Namen, keine Nummern)
 */
export async function rechnungenPruefen({ privatDir, monat, schreiben = false, jetzt = new Date(), analyse = pdfAnalyse, texte = pdfTexte, senden = sendeMail } = {}) {
  const privat = privatDir || process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
  const g = monatsGrenzen(monat);
  const ordner = path.join(belegeOrdner(privat), g.jahr, g.mm);
  const manifest = jsonLesen(path.join(ordner, 'manifest.json'), null);
  if (!manifest) return { monat, geprueft: 0, hinweis: 'kein Archiv fuer diesen Monat' };
  const einst = leseEinstellungen(einstellungenPfad(privat));
  const ablage = leseErgebnisse(ergebnissePfad(privat));
  const abAlle = Object.values(leseBelege(lieferbelegePfad(privat)).belege).filter(b => b.art === 'ab');

  // Warenlieferant: schickt ABs per Mail, steht in den Stammdaten oder ist in den Einstellungen genannt.
  const waren = new Set([...abAlle.map(b => b.domain), ...lieferantenDomains(privat), ...Object.keys(einst.warenlieferanten)]);
  // Kettler (Einstellung `kettler` mit Absender und Satz, sonst aus): seine Rechnung wird gegen den Satz je Meter geprueft, nicht gegen eine AB.
  const kettler = kettlerEinstellung(einst);
  const istKettler = b => Boolean(kettler) && b.anbieterSchluessel === kettler.absender;
  const mitVorgang = b => Boolean(warenlieferant(einst, b.anbieterSchluessel).vorgang);
  const eingetragen = new Set(vorgangDomains(einst));
  // Der Pruefer laeuft nur etwa einmal je Woche. Darum zaehlt nicht das Alter der Rechnung: Ein offener Rest wird so
  // lange erneut geprueft, bis ein Lauf nach dem letzten Tag stattfand, an dem seine AB kommen darf.
  const mitRest = e => Boolean(e.teilweise || e.ungeprueft?.length || ['nicht_pruefbar', 'nicht_verglichen'].includes(e.ergebnis));
  const nachFrist = (e, b) => Date.parse(e.geprueftAm) > Date.parse(b.datum) + (AB_NACH_TAGE + AB_ABLAGE_TAGE) * TAG_MS;
  const istFaellig = (b) => {
    if (b.rolle !== 'rechnung' || b.art !== 'rechnung' || b.format !== 'pdf' || b.dublette || b.nichtMehrGefunden || !(waren.has(b.anbieterSchluessel) || istKettler(b))) return false;
    if (istKettler(b) && kettler.gueltigAb && String(b.datum).slice(0, 10) < kettler.gueltigAb) return false;
    const alt = ablage.rechnungen[b.sha256];
    const alter = jetzt.getTime() - Date.parse(b.datum);
    // Muster gerade ungueltig (vorgangHinweis): was je Vorgang geprueft ist, bleibt stehen, bis es repariert ist.
    if (alt?.jeVorgang && eingetragen.has(b.anbieterSchluessel) && !mitVorgang(b)) return false;
    if (alt && mitVorgang(b) && (!alt.jeVorgang || (mitRest(alt) && !nachFrist(alt, b)))) return true;
    return !alt || (['nicht_pruefbar', 'nicht_verglichen'].includes(alt.ergebnis) && alter <= NOCHMAL_TAGE * TAG_MS)
      || (alt.ergebnis === 'abweichung' && (alt.pruefStand ?? 1) < PRUEFSTAND && alter <= NEU_LESEN_TAGE * TAG_MS);
  };
  // Die Frist endet nicht am Monatswechsel: schon je Vorgang Geprueftes mit offenem Rest auch aus dem Vormonat.
  const davor = monatsGrenzen(monatDavor(monat));
  const ordnerDavor = path.join(belegeOrdner(privat), davor.jahr, davor.mm);
  const ausVormonat = vorgangDomains(einst).length ? (jsonLesen(path.join(ordnerDavor, 'manifest.json'), {}).belege || [])
    .filter(b => ablage.rechnungen[b.sha256]?.jeVorgang && istFaellig(b)) : [];
  const ordnerVon = new Map(ausVormonat.map(b => [b, ordnerDavor]));
  const faellig = [...(manifest.belege || []).filter(istFaellig), ...ausVormonat];

  const lesen = faellig.map((b) => {
    const ordner = ordnerVon.get(b) || path.join(belegeOrdner(privat), g.jahr, g.mm);
    const text = analyse(fs.readFileSync(path.join(ordner, b.datei)))?.text || '';
    const xml = b.xmlDatei ? fs.readFileSync(path.join(ordner, b.xmlDatei), 'utf8') : null;
    const suchtext = `${text}\n${String(xml || '').replace(/<[^>]+>/g, ' ')}`;
    if (istKettler(b)) return { b, text, xml, kandidaten: [], satz: true };
    const wl = warenlieferant(einst, b.anbieterSchluessel);
    const t = Date.parse(b.datum);
    const rv = wl.vorgang ? vorgaengeIn(suchtext, wl.vorgang.rechnung) : [];
    // Vorauswahl ohne Postfach: ABs dieses Lieferanten im Zeitfenster, deren Nummer aus Betreff/Dateiname in der
    // Rechnung steht (mit Vorgangszuordnung: deren Vorgang auf der Rechnung steht) - oder die (noch) keine Nummer
    // haben. Nur diese werden geholt. Mit Vorgangszuordnung darf die AB auch nach der Rechnung kommen: der Vorgang
    // ordnet sie eindeutig zu.
    const bis = t + (wl.vorgang ? AB_NACH_TAGE : 1) * TAG_MS;
    const kandidaten = abAlle.filter((ab) => {
      if (ab.domain !== wl.abDomain || Date.parse(ab.datum) > bis || Date.parse(ab.datum) < t - AB_FENSTER_TAGE * TAG_MS) return false;
      const n = abNummern({ belegnummer: ab.refs?.belegnummer, anhaenge: ab.anhaenge });
      if (wl.vorgang) {
        const av = vorgaengeIn([ab.refs?.belegnummer, ab.betreff, ...(ab.anhaenge || [])].filter(Boolean).join('\n'), wl.vorgang.ab);
        return av.length ? av.some(v => rv.includes(v)) : !n.length;
      }
      return !n.length || n.some(x => nummerImText(x, suchtext));
    });
    return { b, text, xml, kandidaten, vorgang: wl.vorgang };
  });

  const offen = [...new Map(lesen.flatMap(x => x.kandidaten).map(ab => [ab.id, { id: ab.id, von: ab.von }])).values()];
  const abTexte = offen.length ? await texte(offen, { privatDir: privat, analyse, zeitraum: `${AB_FENSTER_TAGE + 30}d` }) : {};
  if (!abTexte) return { monat, geprueft: 0, faellig: faellig.length, fehler: 'kein Postfach-Zugang' };

  const neu = {};
  let ohneKettelzeile = 0;
  // Aelteste zuerst: wird ein Vorgang zweimal berechnet, meldet es die spaetere Rechnung.
  for (const { b, text, xml, kandidaten, satz, vorgang } of [...lesen].sort((x, y) => String(x.b.datum).localeCompare(String(y.b.datum)))) {
    const abs = kandidaten.map((ab) => {
      const t = (abTexte[ab.id] || []).filter(Boolean);
      return { id: ab.id, datum: ab.datum, nachgereicht: Date.parse(ab.datum) > Date.parse(b.datum) + TAG_MS, texte: t, nummern: abNummern({ belegnummer: ab.refs?.belegnummer, anhaenge: ab.anhaenge, texte: t }) };
    });
    const alt = ablage.rechnungen[b.sha256];
    // Erneut geprueft, aber eine schon benutzte AB kam diesmal nicht an: das belegte Ergebnis bleibt stehen.
    if (alt?.jeVorgang && ['abweichung', 'passt'].includes(alt.ergebnis) && (alt.abIds || []).some(id => !(abTexte[id] || []).some(Boolean))) continue;
    const schluessel = b.sha256.slice(0, 16);
    const frueher = vorgang ? schonBerechnet(Object.values({ ...ablage.rechnungen, ...neu }), { schluessel, anbieterSchluessel: b.anbieterSchluessel, nummer: b.rechnungsnummer, eingang: b.datum, rechnungsdatum: b.rechnungsdatum, brutto: b.brutto }) : undefined;
    const e = satz ? pruefeSatz(text, kettler) : pruefeRechnung({ xml, text, brutto: b.brutto }, abs, { vorgang, frueher });
    // Kettler-Rechnung ohne Kettelzeile (nur Leisten, Bild-PDF derselben Mail): nichts zu pruefen, nichts abgelegt.
    if (!e) { ohneKettelzeile += 1; continue; }
    // Kommt bei der erneuten Pruefung etwas dazu, gilt die Rechnung wieder als ungemeldet und im Laden als unerledigt.
    const dazu = alt && e.ergebnis === 'abweichung' ? neueAbweichungen(e.abweichungen, alt.abweichungen) : [];
    const erneutMelden = Boolean(vorgang && dazu.length);
    const gemeldetVorher = erneutMelden ? alt.gemeldetAm ?? alt.gemeldetVorher : alt?.gemeldetVorher;
    if (gemeldetVorher && (erneutMelden || !alt.gemeldetAm)) {
      const nochNeu = alt.gemeldetAm ? [] : (alt.abweichungen || []).filter(a => a.neu).map(abweichungSchluessel);
      e.abweichungen = e.abweichungen.map(a => (dazu.includes(a) || nochNeu.includes(abweichungSchluessel(a)) ? { ...a, neu: true } : a));
    }
    const nachtrag = (alt?.nachtrag ?? 0) + (dazu.length && (vorgang || alt.ergebnis !== 'abweichung') ? 1 : 0);
    neu[b.sha256] = {
      schluessel, monat: alt?.monat ?? monat, datei: b.datei, anbieter: b.anbieter, anbieterSchluessel: b.anbieterSchluessel,
      eingang: b.datum, nummer: b.rechnungsnummer, brutto: b.brutto, mailId: b.mailId,
      // Ohne Nummer erkennt nur das Rechnungsdatum dieselbe Rechnung wieder (schonBerechnet).
      ...(vorgang && !b.rechnungsnummer && b.rechnungsdatum ? { rechnungsdatum: b.rechnungsdatum } : {}),
      ...e, pruefStand: PRUEFSTAND, geprueftAm: jetzt.toISOString(), gemeldetAm: erneutMelden ? null : alt?.gemeldetAm ?? null,
      ...(vorgang ? { jeVorgang: true } : {}), ...(gemeldetVorher ? { gemeldetVorher } : {}), ...(nachtrag ? { nachtrag } : {}),
      ...(alt?.gutschriften ? { gutschriften: alt.gutschriften } : {}),
    };
  }

  const zahlen = { monat, faellig: faellig.length, geprueft: Object.keys(neu).length, abGeholt: Object.keys(abTexte).length, passt: 0, abweichung: 0, nicht_pruefbar: 0 };
  for (const e of Object.values(neu)) zahlen[e.ergebnis] = (zahlen[e.ergebnis] ?? 0) + 1;
  if (ohneKettelzeile) zahlen.ohneKettelzeile = ohneKettelzeile;
  // Halb eingerichtet (Satz oder Absender fehlt) zeigt auch das Control Center; gar nicht eingerichtet steht nur im Lauf.
  if (!kettler) zahlen[einst.kettler ? 'kettlerHinweis' : 'kettler'] = kettlerHinweis(einst);

  const alle = { ...ablage.rechnungen, ...neu };
  const gutschriften = gutschriftenAnhaengen({ manifest, ordner, alle, einst, waren, analyse });
  if (gutschriften) zahlen.gutschriften = gutschriften;

  // Seit wann laeuft die Vorgangszuordnung je Lieferant? Der erste schreibende Lauf nach dem Einschalten haelt es fest.
  // Was vorher kam, steht nur im Control Center: das Einschalten loest keinen Schwung Mails ueber alte Rechnungen aus.
  // Eine falsch gehende Uhr darf das nicht aushebeln: Liegt schon eine Rechnung in der Zukunft, geht sie nach - dann
  // haelt erst ein spaeterer Lauf den Beginn fest, bis dahin gibt es keine Mail. Ein unlesbarer Beginn oder einer, der
  // nach heute und nach jeder bekannten Rechnung liegt (Uhr ging vor), wird neu gesetzt.
  // Der Beginn bleibt auch bei ungueltigem Muster stehen, sonst ginge nach der Reparatur eine Mail verloren.
  const vorgangSeit = {};
  let uhrHinweis = null;
  for (const d of eingetragen) {
    const eingaenge = [...(manifest.belege || []).filter(b => b.rolle === 'rechnung' && b.anbieterSchluessel === d).map(b => b.datum),
      ...Object.values(alle).filter(e => e.anbieterSchluessel === d).map(e => e.eingang)].map(x => Date.parse(x)).filter(Number.isFinite);
    const letzte = Math.max(0, ...eingaenge);
    const gespeichert = Date.parse(ablage.vorgangSeit[d]);
    if (gespeichert <= Math.max(jetzt.getTime(), letzte + 1)) { vorgangSeit[d] = ablage.vorgangSeit[d]; continue; }
    if (!warenlieferant(einst, d).vorgang) continue;
    if (letzte > jetzt.getTime() + UHR_TOLERANZ_MS) { uhrHinweis = 'Vorgangsprüfung ohne Mail: Die Uhr des Rechners geht nach (eine Rechnung liegt in der Zukunft)'; continue; }
    vorgangSeit[d] = new Date(Math.max(jetzt.getTime(), letzte + 1)).toISOString();
  }
  const hinweisVorgang = vorgangHinweis(einst) || uhrHinweis;
  if (hinweisVorgang) zahlen.vorgangHinweis = hinweisVorgang;
  const vorEinschalten = e => Boolean(e.vorgaenge) && !(Date.parse(e.eingang) >= Date.parse(vorgangSeit[e.anbieterSchluessel]));

  // Mail an verkauf@ nur mit eingeschaltetem Schalter und nur einmal je Rechnung - auch fuer Abweichungen aus
  // frueheren Laeufen, die noch keine Mail hatten (Schalter spaeter eingeschaltet). Abweichungen vom Kettelsatz
  // gehen nicht per Mail: sie stehen nur im Control Center (Entscheidung beim Inhaber, w-676).
  let gemeldet = 0;
  let mailFehler = null;
  if (schreiben && einst.mailAnVerkauf && einst.verkaufAn) {
    const pf = lesePostfach(postfachPfad(privat));
    const ab = jetzt.getTime() - MAIL_NACHHOLEN_TAGE * TAG_MS;
    // Je Vorgang kann die Abweichung lange nach dem Eingang auffallen (spaete AB): dann zaehlt der Tag der Pruefung.
    const seit = x => Date.parse(x.jeVorgang ? x.geprueftAm : x.eingang);
    for (const e of Object.values(alle).filter(x => x.ergebnis === 'abweichung' && x.quelle !== 'satz' && !x.gemeldetAm && !vorEinschalten(x) && seit(x) >= ab)) {
      if (!pf.zugang) break;
      const m = rechnungMail(e);
      try {
        await senden(pf.zugang, { von: { name: pf.zugang.absenderName, adresse: pf.zugang.absender }, an: [einst.verkaufAn], betreff: m.betreff, text: m.text });
      } catch (err) {
        // Abbrechen, aber die Ergebnisse unten trotzdem schreiben: schon gesendete Mails bleiben vermerkt und gehen
        // nicht noch einmal raus; der Rest kommt beim naechsten Lauf.
        mailFehler = String(err?.message || err);
        break;
      }
      e.gemeldetAm = jetzt.toISOString();
      gemeldet += 1;
    }
  }
  if (!schreiben) return zahlen;
  // Ein Fehler hier darf das Speichern unten nicht verhindern: sonst fehlt der Vermerk der schon gesendeten Mails,
  // und sie gehen beim naechsten Lauf noch einmal raus.
  try { zahlen.belegpreise = belegpreiseFortschreiben({ privat }); } catch (err) { zahlen.belegpreiseFehler = String(err?.message || err); }

  const pfad = ergebnissePfad(privat);
  fs.mkdirSync(path.dirname(pfad), { recursive: true, mode: 0o700 });
  const daten = {
    version: 1, rechnungen: alle, ...(Object.keys(vorgangSeit).length ? { vorgangSeit } : {}),
    laeufe: [...ablage.laeufe, { am: jetzt.toISOString(), ...zahlen, gemeldet, ...(mailFehler ? { mailFehler } : {}) }].slice(-LAEUFE_MAX),
  };
  const temp = `${pfad}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(daten, null, 1)}\n`, { mode: 0o600 });
  fs.renameSync(temp, pfad);
  return { ...zahlen, gemeldet, ...(mailFehler ? { mailFehler } : {}) };
}

/**
 * Artikelpreise der strukturierten Rechnungen ablegen (belegpreise.json): je Rechnung einmal, ohne Text und ohne
 * Kundendaten. Die Bestell-Ampel nimmt sie als Einkaufspreis; eine neue Rechnung wirkt so ohne Handgriff.
 * Gelesen werden alle Monate des Archivs: der erste Lauf holt die aelteren Rechnungen nach, eine verlorene Ablage baut sich
 * wieder auf. Ohne Absenderfilter: zugeordnet wird spaeter nur ueber unsere Artikelnummern, und nicht jeder Warenlieferant ist
 * als solcher eingetragen. Zeilen ohne brauchbare Artikelnummer entfallen (belegpreiseAusXml). Geschrieben wird nur diese Datei - keine Pruefergebnisse, keine Mail.
 * @returns Zahl neu gelesener Rechnungen
 */
export function belegpreiseFortschreiben({ privat }) {
  const pfad = belegpreisePfad(privat);
  const gelesen = jsonLesen(pfad, null);
  const stand = gelesen?.belege ? gelesen : { version: 1, belege: {} };
  let neu = 0;
  const unter = (p, muster) => { try { return fs.readdirSync(p).filter(n => muster.test(n)).map(n => path.join(p, n)); } catch { return []; } };
  const monate = unter(belegeOrdner(privat), /^\d{4}$/).flatMap(j => unter(j, /^\d{2}$/));
  for (const b of monate.flatMap(ordner => (jsonLesen(path.join(ordner, 'manifest.json'), null)?.belege || []).map(x => ({ ...x, ordner })))) {
    if (b.rolle !== 'rechnung' || b.art !== 'rechnung' || !b.xmlDatei || b.dublette || stand.belege[b.sha256]) continue;
    let xml;
    try { xml = fs.readFileSync(path.join(b.ordner, b.xmlDatei), 'utf8'); } catch { continue; }
    stand.belege[b.sha256] = { datum: b.rechnungsdatum || b.datum, nummer: b.rechnungsnummer ?? null, zeilen: belegpreiseAusXml(xml) };
    neu += 1;
  }
  if (neu) {
    fs.mkdirSync(path.dirname(pfad), { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${pfad}.tmp`, `${JSON.stringify(stand)}\n`, { mode: 0o600 });
    fs.renameSync(`${pfad}.tmp`, pfad);
  }
  return neu;
}

/**
 * Gutschriften des Monats an das Pruefergebnis ihrer Rechnung haengen (Feld `gutschriften`): die Gutschrift nennt die
 * Rechnungsnummer oder - mit Vorgangszuordnung - einen Vorgang der Rechnung. Gesucht wird in allen gespeicherten
 * Ergebnissen, die Rechnung kann also aus einem frueheren Monat stammen. Jede Gutschrift haengt nur einmal.
 * @returns Zahl neu angehaengter Gutschriften
 */
function gutschriftenAnhaengen({ manifest, ordner, alle, einst, waren, analyse }) {
  let neu = 0;
  const liste = Object.values(alle);
  for (const g of (manifest.belege || []).filter(b => b.rolle === 'rechnung' && b.art === 'gutschrift' && b.format === 'pdf' && !b.dublette && waren.has(b.anbieterSchluessel))) {
    const schluessel = g.sha256.slice(0, 16);
    if (liste.some(e => (e.gutschriften || []).some(x => x.schluessel === schluessel))) continue;
    let text = '';
    try { text = analyse(fs.readFileSync(path.join(ordner, g.datei)))?.text || ''; } catch { continue; }
    const muster = warenlieferant(einst, g.anbieterSchluessel).vorgang?.rechnung ?? null;
    const treffer = rechnungenZurGutschrift({ text, anbieterSchluessel: g.anbieterSchluessel, nummer: g.rechnungsnummer }, liste, muster);
    for (const e of treffer) {
      e.gutschriften = [...(e.gutschriften || []), { schluessel, nummer: g.rechnungsnummer ?? null, brutto: g.brutto ?? null, eingang: g.datum, datei: g.datei }];
    }
    if (treffer.length) neu += 1;
  }
  return neu;
}

function argWert(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? '' : null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const monat = argWert(args, '--monat');
  if (!monat) {
    console.error('Aufruf: rechnungen:pruefen -- --monat JJJJ-MM [--schreiben]');
    process.exit(2);
  }
  rechnungenPruefen({ monat, schreiben: args.includes('--schreiben') })
    .then(e => { console.log(JSON.stringify(e)); if (e.mailFehler || e.belegpreiseFehler) process.exitCode = 1; })
    .catch((e) => { console.error(String(e?.message || e)); process.exitCode = 1; });
}
