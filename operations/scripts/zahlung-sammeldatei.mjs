#!/usr/bin/env node
/**
 * SEPA-Sammeldatei fuer Lieferantenrechnungen (Inhaber 10.11.2026), freitags (Benutzer 19.11.2026, LaunchAgent net.teppich-paradies.sammeldatei).
 *
 *   npm run -s zahlung:sammeldatei                # Probelauf: schreibt nur die Pruefliste
 *   npm run -s zahlung:sammeldatei -- --schreiben # schreibt Sammeldatei und merkt die Rechnungen vor
 *   npm run -s zahlung:sammeldatei -- --auto      # Dienst (Benutzer 04.12.2026): Entwurf, Datei erst nach Freigabe im Control Center
 *                                                 # (Ablauf: operations/lib/zahlung-freigabe.mjs); --mail legt eine A4-Druckliste bei
 *
 * Liest die Manifeste und XML-Rechnungen aus belege-archiv (belege:monat) und den Kontoauszug-Export
 * aus laden-entlastung-2026-11/bank-export/ (CSV, CAMT.053 oder die PDF-Umsatzuebersicht; CSV ist besser,
 * weil das PDF den Verwendungszweck kuerzt). Schreibt nur nach $TP_PRIVAT_DIR/zahlungen/.
 * Kein Bankzugang: die Datei laedt der Inhaber selbst hoch und gibt sie frei.
 *
 * zahlungen/konfiguration.json (privat, nie im Repository):
 *   { "auftraggeber": { "name": "...", "iban": "...", "bic": "..." },
 *     "lieferanten": { "<absender-domain wie im Manifest>": { "name": "...", "iban": "...", "verwendungszweck": "Kd ..." },
 *                      "<domain>": { "zahlart": "lastschrift" | "karte" | "paypal" | "keine" } } }
 *
 * zahlungen/vorgemerkt.json: Rechnungen, die schon in einer Sammeldatei stehen. Wurde eine Datei
 * nicht freigegeben, die Eintraege mit ihrem Dateinamen dort von Hand loeschen.
 * zahlungen/erledigt.json: { "<Belegdatei>": "Grund" } fuer Belege ohne Zahlung (Anschreiben, eigene Rechnung).
 * zahlungen/entschieden.json: { "<Belegdatei>": { nummer, brutto, zahlbetrag?, bis?, grund? } } fuer unklare Rechnungen,
 *   die der Inhaber geprueft hat: sie kommen in die naechste Datei (nur eingetragener Lieferant, Nummer und Betrag genau).
 * Kontoauszug: der Commerzbank-CSV-Export des eigenen Kontos wird aus ~/Downloads geholt oder kommt per
 * Telegram (operations/lib/auszug-telegram.mjs, seit 04.12.2026); mehrere
 * Exporte werden zusammengefuehrt, eine Luecke oder unlesbare Buchung sperrt die Datei. Ein neuer Export
 * ist freiwillig (Benutzer 20.11.2026): was nach der letzten Buchung bezahlt wurde, kennt die Vormerkliste,
 * deshalb werden Lieferantenrechnungen nicht mehr von Hand ueberwiesen.
 * Rechnungen nicht eingetragener Absender (ab PDF_AB) stehen mit Namen als UNKLAR in der Pruefliste.
 * Fehlt nur die Waehrung, liest pdftotext das PDF ein zweites Mal; bestaetigt es den Archivbetrag nicht in EUR, bleibt die Rechnung UNKLAR.
 * Die Ausgabe nennt nur Zahlen.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { belegeOrdner, berlinTag, istPdf, istEigen, pdfTextLesen } from '../lib/belege.mjs';
import { pdfAnalyse } from './belege-monat.mjs';
import { auszugLesen } from '../lib/belege-bank.mjs';
import { nurFehlende } from '../lib/lexware-umsaetze.mjs';
import { pdfRechnungPruefen, pdfTextGlaetten, konfigPruefen, auswaehlen, painBauen, pruefliste, umsatzPdfLesen, tagPlus, mailInhalt, lastschriftFazit } from '../lib/zahlung-sammeldatei.mjs';
import { lesePostfach, postfachPfad } from '../lib/nachfass-versand.mjs';
import { sendeMail } from '../lib/smtp.mjs';
import { auswahlSchluessel, drucklisteHtml, liesEntwurf, schreibeEntwurf, laufWoche, istLauftag, berlin, auszugZuAlt, entwurfAus, euro, wortFreigabe } from '../lib/zahlung-freigabe.mjs';
import { freigabeNummer, liesAbgehakt } from '../lib/freigabe-liste.mjs';
import { leseTelegram, sendeTelegram } from '../lib/sekretaer.mjs';
import { mitZeitstempel } from '../lib/zeitstempel.mjs';

const BANK_EXPORT = ['laden-entlastung-2026-11', 'bank-export'];
// Reine PDF-Rechnungen erst ab hier: aeltere sind ueber die Bank bezahlt worden, bevor es die Datei gab.
const PDF_AB = '2026-11-01';

const jsonLesen = (pfad, ersatz) => (fs.existsSync(pfad) ? JSON.parse(fs.readFileSync(pfad, 'utf8')) : ersatz);

/**
 * Texterkennung (macOS Vision, lokal, pdf_ocr.swift) fuer PDFs, deren Bankverbindung nur als Bild drinsteht
 * (Benutzer 24.11.2026: zwei Lieferanten mit IBAN im Bild-Fuss). Ohne swift (Linux, CI): leerer Text.
 */
export function ocrText(pfad) {
  const r = spawnSync('swift', [path.join(path.dirname(fileURLToPath(import.meta.url)), 'pdf_ocr.swift'), pfad], { encoding: 'utf8', timeout: 300_000 });
  return r.status === 0 ? String(r.stdout || '') : '';
}

/**
 * Zweiter PDF-Leser (poppler, Benutzer 17.12.2026) fuer Rechnungen, bei denen der erste die Betragszeile nicht liefert,
 * der Betrag aber im Archiv steht. Fehlt pdftotext (CI) oder scheitert es: leerer Text, dann bleibt es beim ersten Leser.
 */
export function layoutText(pfad) {
  const umgebung = { ...process.env, PATH: `${process.env.PATH || ''}${path.delimiter}/opt/homebrew/bin${path.delimiter}/usr/local/bin` };
  const r = spawnSync('pdftotext', ['-layout', pfad, '-'], { encoding: 'utf8', timeout: 60_000, maxBuffer: 64 * 1024 * 1024, env: umgebung });
  return r.status === 0 ? String(r.stdout || '') : '';
}

const ANDERE_WAEHRUNG = /[$£¥]|\b(?:USD|GBP|CHF|SFr|PLN|CZK|DKK|SEK|NOK|HUF|TRY|JPY|Franken|Dollar|Zloty|Kronen)\b/i;

/**
 * Der zweite Leser bestaetigt nur die Waehrung, wenn Betrag und Nummer im Archiv stehen und allein sie fehlt. Sein Text
 * muss dafuer allein die ganze Rechnungspruefung bestehen (IBAN, Nummer, Betrag, Zahlungsart, Gutschrift, Skonto) und EUR
 * in der Zeile des Rechnungsbetrags nennen; kein Text darf eine andere Waehrung oder einen anderen Betrag nennen, und
 * Skonto nennen beide oder keiner. Uebernommen wird nur die Betragszeile. Sonst bleibt es wie ohne ihn (UNKLAR).
 */
export function mitZweitleser(text, archiv, pfad, layout, lieferant) {
  const ohne = { text, waehrung: archiv.waehrung };
  if (archiv.waehrung || !archiv.nummer || !(archiv.brutto > 0)) return ohne;
  const erster = pdfTextGlaetten(text);
  const eins = pdfTextLesen(erster);
  if (eins.waehrung || eins.betragMehrdeutig || (eins.brutto !== null && eins.brutto !== archiv.brutto)) return ohne;
  const zweiter = pdfTextGlaetten(layout(pfad));
  if ([erster, zweiter].some(t => ANDERE_WAEHRUNG.test(t)) || pdfTextLesen(zweiter).brutto !== archiv.brutto) return ohne;
  if (/skonto/i.test(zweiter) !== /skonto/i.test(erster)) return ohne;
  if (pdfRechnungPruefen({ ...archiv, text: zweiter, waehrung: 'EUR' }, lieferant).status !== 'ok') return ohne;
  const [ganz, rest] = archiv.brutto.toFixed(2).split('.');
  const betrag = `${ganz.replace(/\B(?=(\d{3})+$)/g, '\\.?')},${rest}`;
  // Jede Zeile mit dem Rechnungsbetrag besteht nur aus Beschriftung, Betrag und EUR (kein Vorzeichen, keine Nachbarspalte).
  const nurEur = new RegExp(`^[\\s\\p{L}:.]*(?:(?:€|\\bEUR)\\s*${betrag}|\\s${betrag}\\s*(?:€|EUR|Euro))\\s*$`, 'u');
  const zeilen = zweiter.split(/\r?\n/).filter(z => pdfTextLesen(z).brutto !== null);
  if (!zeilen.length || !zeilen.every(z => nurEur.test(z))) return ohne;
  return { text: `${text}\nRechnungsbetrag: ${archiv.brutto.toFixed(2).replace('.', ',')} EUR`, waehrung: 'EUR' };
}

/** PDF-Text; fehlt die erwartete IBAN (oder der Betrag) darin, wird zusaetzlich die Texterkennung angehaengt. */
export const mitOcr = (text, iban, pfad, ocr, betragFehlt = false) => ((!iban || nurIban(text).includes(iban)) && !betragFehlt ? text : `${text}\n${ocr(pfad)}`);
const nurIban = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Rechnungen aller archivierten Monate; XML- bzw. PDF-Text nur fuer konfigurierte Lieferanten. */
function belegeLesen(privat, lieferanten, pdf, ocr = ocrText, layout = layoutText) {
  const wurzel = belegeOrdner(privat);
  const belege = [];
  const fremde = [];
  let andere = 0;
  let vorStart = 0;
  for (const jahr of fs.existsSync(wurzel) ? fs.readdirSync(wurzel).filter(n => /^\d{4}$/.test(n)) : []) {
    for (const mm of fs.readdirSync(path.join(wurzel, jahr)).filter(n => /^\d{2}$/.test(n))) {
      const ordner = path.join(wurzel, jahr, mm);
      for (const b of jsonLesen(path.join(ordner, 'manifest.json'), {}).belege || []) {
        // Auch „unklar“ eingestufte Belege: die XML entscheidet, und nichts faellt still heraus.
        if (b.nichtMehrGefunden || b.dublette || !['rechnung', 'unklar'].includes(b.rolle)) continue;
        const tag = b.rechnungsdatum || b.tag || '';
        if (!lieferanten[b.anbieterSchluessel]) {
          // Nicht eingetragene Absender ab PDF_AB mit Namen in die Pruefliste, nicht nur zaehlen (eine Paketdienst-Rechnung fehlte so am 20.11.2026).
          if (tag >= PDF_AB && b.art !== 'gutschrift' && !istEigen(`x@${b.anbieterSchluessel}`)) {
            // PDF-Text nur fuer die Zahlungsart (wird eingezogen / verlangt Ueberweisung), erst beim Auswerten gelesen.
            const fremdPfad = b.format === 'pdf' && b.datei ? path.join(ordner, b.datei) : null;
            fremde.push({ schluessel: b.anbieterSchluessel, anbieter: b.anbieter || b.anbieterSchluessel, datei: b.datei, nummer: b.rechnungsnummer || null, brutto: b.brutto ?? null, datum: tag || null,
              pdfText: () => { try { return fremdPfad && b.pdfLesbar && fs.existsSync(fremdPfad) ? String(pdf(fs.readFileSync(fremdPfad))?.text || '') : ''; } catch { return ''; } } });
          } else andere += 1;
          continue;
        }
        const xmlDatei = b.xmlDatei || (b.format === 'xml' ? b.datei : null);
        const pfad = xmlDatei && path.join(ordner, xmlDatei);
        const xml = pfad && fs.existsSync(pfad) ? fs.readFileSync(pfad, 'utf8') : null;
        if (!xml && !lieferanten[b.anbieterSchluessel].lastschrift && !lieferanten[b.anbieterSchluessel].anders && b.format === 'pdf') {
          if (tag < PDF_AB) { vorStart += 1; continue; }
          const pdfPfad = path.join(ordner, b.datei);
          const roh = b.pdfLesbar && fs.existsSync(pdfPfad) ? String(pdf(fs.readFileSync(pdfPfad))?.text || '') : '';
          // Ohne Betrag im Archiv steht er meist nur im Bild: dann ebenfalls Texterkennung.
          const archiv = { brutto: b.brutto ?? null, waehrung: b.waehrung || null, nummer: b.rechnungsnummer || null, datum: tag || null, rechnungsdatum: b.rechnungsdatum || null };
          const mitBild = roh && mitOcr(roh, lieferanten[b.anbieterSchluessel].iban, pdfPfad, ocr, b.brutto == null);
          const gelesen = mitBild ? mitZweitleser(mitBild, archiv, pdfPfad, layout, lieferanten[b.anbieterSchluessel]) : { text: '', waehrung: archiv.waehrung };
          belege.push({ schluessel: b.anbieterSchluessel, datei: b.datei, xml: null, pdf: { ...archiv, ...gelesen } });
          continue;
        }
        // Fehlt in der XML das Empfaengerkonto, darf es im PDF derselben Mail stehen (nur bei Bedarf gelesen).
        const pdfPfad = b.format === 'pdf' && b.datei ? path.join(ordner, b.datei) : null;
        const pdfText = () => (pdfPfad && b.pdfLesbar && fs.existsSync(pdfPfad) ? mitOcr(String(pdf(fs.readFileSync(pdfPfad))?.text || ''), lieferanten[b.anbieterSchluessel].iban, pdfPfad, ocr) : '');
        belege.push({ schluessel: b.anbieterSchluessel, datei: b.datei, nummer: b.rechnungsnummer || null, xml, pdfText });
      }
    }
  }
  return { belege, fremde, andere, vorStart };
}

/** Alle Exporte im Ordner. Kein Ordner, keine Datei oder keine Buchung: kein Abgleich. */
const AUSZUG_HOECHSTALTER_TAGE = 4; // Wochenende plus ein Banktag

/**
 * Commerzbank-Exporte des eigenen Kontos (Dateiname beginnt mit der IBAN) aus Downloads in den
 * Bank-Ordner kopieren, damit niemand sie von Hand verschieben muss. Gibt die Zahl neuer Dateien
 * zurueck, oder null, wenn macOS dem Dienst den Ordner nicht freigibt (dann bleibt die Hand-Ablage).
 */
export function exporteHolen(ordner, iban, downloads) {
  try {
    let neu = 0;
    for (const n of fs.readdirSync(downloads)) {
      if (!n.startsWith(`${iban}_`) || !/\.csv$/i.test(n) || fs.existsSync(path.join(ordner, n))) continue;
      fs.mkdirSync(ordner, { recursive: true, mode: 0o700 });
      fs.copyFileSync(path.join(downloads, n), path.join(ordner, n));
      neu += 1;
    }
    return neu;
  } catch { return null; }
}

/**
 * Mehrere Exporte ueberlappen sich: eine Buchung zaehlt so oft, wie sie in einer einzelnen Datei
 * vorkommt, nie doppelt. Liegt zwischen zwei Exporten eine Luecke, fehlen dort vielleicht
 * Zahlungen: dann ist der Auszug nicht vollstaendig.
 * Umsaetze aus Lexware (Spalte „Quelle“) ergaenzen nur, was in keinem Export der Bank steht.
 */
export function exporteZusammenfuehren(jeDatei) {
  const schluessel = b => [b.quelle || '', b.datum, b.betrag, b.name, b.iban, b.zweck].join('|');
  const genommen = new Map();
  const buchungen = [];
  const ausLexware = [];
  for (const liste of jeDatei) {
    const hier = new Map();
    for (const b of liste) {
      const k = schluessel(b);
      const n = (hier.get(k) || 0) + 1;
      hier.set(k, n);
      if (n > (genommen.get(k) || 0)) { genommen.set(k, n); (b.quelle === 'Lexware' ? ausLexware : buchungen).push(b); }
    }
  }
  const ergaenzt = nurFehlende(ausLexware, buchungen);
  buchungen.push(...ergaenzt.fehlt);
  const spannen = jeDatei.filter(l => l.length).map(l => l.map(b => b.datum).sort()).map(d => [d[0], d.at(-1)]).sort((a, b) => a[0].localeCompare(b[0]));
  // Gebucht wird nur an Banktagen: Luecke erst, wenn ein Werktag zwischen zwei Exporten fehlt.
  // shortcut: der CSV-Export nennt keinen Zeitraum, also zaehlen Buchungstage. Ein Feiertag oder ein Werktag ohne
  // Umsatz zwischen zwei Exporten meldet eine Luecke zu viel (sicher: die Mail verlangt dann einen 30-Tage-Export).
  // Besser erst mit einem Bankformat, das den Zeitraum traegt (CAMT.053).
  const werktagDazwischen = (a, b) => {
    for (let t = tagPlus(a, 1); t < b; t = tagPlus(t, 1)) if (![0, 6].includes(new Date(`${t}T12:00:00Z`).getUTCDay())) return true;
    return false;
  };
  // Nicht eindeutig zuordenbar wirkt wie eine Luecke: ein neuer Export der Bank loest beides auf.
  let luecke = ergaenzt.mehrdeutig.length ? `gleich hohe Umsätze am ${ergaenzt.mehrdeutig[0]} nicht eindeutig` : null;
  let bis = spannen[0]?.[1];
  for (const [von, ende] of spannen.slice(1)) {
    if (von > bis && werktagDazwischen(bis, von) && !luecke) luecke = `${bis} bis ${von}`;
    if (ende > bis) bis = ende;
  }
  return { buchungen, luecke };
}

function bankLesen(privat, pdf, heute, { iban, downloads }) {
  const ordner = path.join(privat, ...BANK_EXPORT);
  const ausDownloads = downloads ? exporteHolen(ordner, iban, downloads) : 0;
  const jeDatei = [];
  let dateien = 0;
  let fehler = 0;
  let zeilenNichtLesbar = 0;
  for (const name of fs.existsSync(ordner) ? fs.readdirSync(ordner).filter(n => !n.startsWith('.')) : []) {
    try {
      const inhalt = fs.readFileSync(path.join(ordner, name));
      const r = istPdf(inhalt) ? umsatzPdfLesen(pdf(inhalt).text) : auszugLesen(inhalt);
      jeDatei.push(r.buchungen);
      // CSV: erkannte Saldo- und Summenzeilen zaehlen nicht, jede andere unlesbare Zeile sperrt.
      zeilenNichtLesbar += (r.unlesbareBuchungen ?? r.nichtLesbar) || 0;
      dateien += 1;
    } catch { fehler += 1; }
  }
  const { buchungen, luecke } = exporteZusammenfuehren(jeDatei);
  const bis = buchungen.map(b => b.datum).sort().at(-1) || null;
  // Eine ungelesene Zeile oder eine Luecke kann eine schon bezahlte Rechnung verdecken: dann nicht aktuell.
  return { moeglich: buchungen.length > 0, buchungen: buchungen.length, dateien, fehler, zeilenNichtLesbar, luecke, ausDownloads, bis, aktuell: Boolean(bis) && !zeilenNichtLesbar && !luecke && bis >= tagPlus(heute, -AUSZUG_HOECHSTALTER_TAGE), liste: buchungen.length ? buchungen : null };
}

/** @returns zahlen fuer die Ausgabe (keine Namen, keine IBAN) */
export function sammelLauf({ privat, schreiben = false, jetzt = new Date(), pdf = pdfAnalyse, downloads = null, ocr = ocrText, layout = layoutText, liste: listeSchreiben = true, nurWenn = null }) {
  const ordner = path.join(privat, 'zahlungen');
  const konfigPfad = path.join(ordner, 'konfiguration.json');
  if (!fs.existsSync(konfigPfad)) throw new Error(`Konfiguration fehlt: ${konfigPfad} (Aufbau steht im Kopf des Skripts)`);
  const konfig = konfigPruefen(JSON.parse(fs.readFileSync(konfigPfad, 'utf8')));
  const vorgemerktPfad = path.join(ordner, 'vorgemerkt.json');
  const vorgemerkt = jsonLesen(vorgemerktPfad, []);
  const heute = berlinTag(jetzt.toISOString());
  const { belege, fremde, andere, vorStart } = belegeLesen(privat, konfig.lieferanten, pdf, ocr, layout);
  const abgleich = bankLesen(privat, pdf, heute, { iban: konfig.auftraggeber.iban, downloads });
  // zahlungen/erledigt.json: { "<Belegdatei>": "Grund" } fuer Belege, die keine Zahlung brauchen (Anschreiben, Anhang, eigene Rechnung).
  const erledigt = jsonLesen(path.join(ordner, 'erledigt.json'), {});
  // zahlungen/entschieden.json: { "<Belegdatei>": { nummer, brutto, zahlbetrag?, bis?, grund? } } fuer unklare Rechnungen,
  // die der Inhaber geprueft hat und mit der naechsten Datei zahlen will (Inhaber 11.12.2026).
  const entschieden = jsonLesen(path.join(ordner, 'entschieden.json'), {});
  const auswahl = auswaehlen({ belege, fremde, erledigt, entschieden, konfig, buchungen: abgleich.liste, auszugGesperrt: !abgleich.moeglich || Boolean(abgleich.luecke) || abgleich.fehler > 0 || abgleich.zeilenNichtLesbar > 0, vorgemerkt, heute });

  // Uhrzeit im Namen: zwei Laeufe am selben Tag ueberschreiben sich nicht und haben eigene Kennungen.
  const stempel = `${heute}-${jetzt.toISOString().slice(11, 19).replace(/:/g, '')}`;
  // Freigabe (Benutzer 04.12.2026): Datei nur, wenn die Auswahl noch genau dem freigegebenen Entwurf entspricht.
  const abweichung = Boolean(nurWenn) && auswahlSchluessel(auswahl.zeilen).join('\n') !== [...nurWenn].sort().join('\n');
  if (abweichung) schreiben = false;
  const pain = schreiben ? painBauen({ zeilen: auswahl.zeilen, konfig, heute, kennung: `TP-${stempel.replace(/-/g, '')}` }) : null;
  const datei = pain ? `sammeldatei-${stempel}.xml` : null;
  const zahlen = auswahl.zeilen.filter(z => z.status === 'zahlen');
  const summeCent = zahlen.reduce((a, z) => a + Math.round(z.zahlbetrag * 100), 0);
  const liste = `pruefliste-${stempel}${schreiben ? '' : '-probelauf'}.csv`;

  fs.mkdirSync(ordner, { recursive: true, mode: 0o700 });
  if (pain) {
    // Reihenfolge (#2773): XML unter Temp-Namen, dann vormerken, zuletzt die XML per rename freigeben.
    // Scheitert etwas, bleibt weder eine Vormerkung ohne Datei (Skonto verfiele) noch eine fertige Datei ohne
    // Vormerkung (der naechste Lauf baute sonst eine zweite Datei fuer dieselben Rechnungen).
    const dateiPfad = path.join(ordner, datei);
    if (fs.existsSync(dateiPfad)) throw new Error(`Sammeldatei ${datei} gibt es schon`);
    const xmlTemp = `${dateiPfad}.${process.pid}.tmp`;
    const temp = `${vorgemerktPfad}.${process.pid}.tmp`;
    fs.writeFileSync(xmlTemp, pain.xml, { mode: 0o600, flag: 'wx' });
    try {
      const neu = [...vorgemerkt, ...zahlen.map(z => ({ schluessel: z.schluessel, nummer: z.nummer, betrag: z.zahlbetrag, datei, am: heute }))];
      fs.writeFileSync(temp, `${JSON.stringify(neu, null, 1)}\n`, { mode: 0o600 });
      fs.renameSync(temp, vorgemerktPfad);
    } catch (e) { fs.rmSync(xmlTemp, { force: true }); fs.rmSync(temp, { force: true }); throw e; }
    fs.renameSync(xmlTemp, dateiPfad);
  }
  if (listeSchreiben || schreiben) fs.writeFileSync(path.join(ordner, liste), pruefliste({ auswahl, abgleich, datei, andere, vorStart, pdfAb: PDF_AB, summeCent, fazit: lastschriftFazit({ buchungen: abgleich.liste, konfig, heute }) }), { mode: 0o600 });

  const status = {};
  for (const z of auswahl.zeilen) status[z.status] = (status[z.status] || 0) + 1;
  const ergebnis = {
    lauf: heute, naechsterLauf: auswahl.naechster, schreiben, bezahltAbgleich: abgleich.moeglich, auszugAktuell: abgleich.aktuell, bankDateienNichtLesbar: abgleich.fehler, bankZeilenNichtLesbar: abgleich.zeilenNichtLesbar, bankLuecke: abgleich.luecke, bankAusDownloads: abgleich.ausDownloads,
    zahlungen: zahlen.length, summe: summeCent / 100, status, andereLieferanten: andere, pdfVorStart: vorStart, ordner, pruefliste: liste, datei, auszugBis: abgleich.bis, ...(abweichung ? { abweichung } : {}),
  };
  // Nicht in der Ausgabe (Namen): fuer Entwurf und Druckliste. Nicht aufzaehlbar, JSON.stringify laesst es weg.
  Object.defineProperty(ergebnis, 'zeilen', { value: auswahl.zeilen, enumerable: false });
  return ergebnis;
}

const PYTHON = process.env.TP_ANALYSE_PYTHON || path.join(os.homedir(), '.venvs', 'analyse', 'bin', 'python');

/**
 * Zwischenpruefer (Benutzer 24.11.2026): unabhaengige Kontrolle der fertigen Datei in Python, ohne KI.
 * @returns {{ frei: boolean, bericht: string }} frei nur bei Exit 0; kann er nicht laufen, gilt die Datei nicht als frei.
 */
export function zwischenpruefen(privat, datei) {
  const r = spawnSync(PYTHON, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'zahlung_zwischenpruefer.py'), path.join(privat, 'zahlungen', datei)],
    { env: { ...process.env, TP_PRIVAT_DIR: privat }, encoding: 'utf8', timeout: 300_000 });
  const bericht = String(r.stdout || '').trim() || `Zwischenpruefer lief nicht: ${String(r.error?.message || r.stderr || '').slice(0, 200)}`;
  return { frei: r.status === 0, bericht };
}

/**
 * Pruefliste und Datei per Mail an `mailAn` aus der Konfiguration, ueber das Firmenpostfach des
 * Nachfassens. Ohne `mailAn` oder Postfach: keine Mail, nur ein Hinweis im Ergebnis.
 */
export async function laufMailen({ privat, ergebnis, senden = sendeMail, pruefen = zwischenpruefen }) {
  // Zuerst pruefen, auch wenn danach keine Mail geht: sonst hiesse es „selbst ins Banking laden“ fuer eine ungepruefte Datei.
  // Fuer autoLauf: ein „NICHT HOCHLADEN“ darf nicht als Versand gelten (S03#2).
  const pruef = ergebnis.datei ? pruefen(privat, ergebnis.datei) : null;
  ergebnis.pruefFrei = pruef ? pruef.frei : null;
  const konfig = konfigPruefen(JSON.parse(fs.readFileSync(path.join(privat, 'zahlungen', 'konfiguration.json'), 'utf8')));
  if (!konfig.mailAn) return 'keine Mail: mailAn fehlt in der Konfiguration';
  const pf = lesePostfach(postfachPfad(privat));
  if (!pf.zugang) return `keine Mail: ${pf.hinweis}`;
  const ordner = path.join(privat, 'zahlungen');
  const liste = fs.readFileSync(path.join(ordner, ergebnis.pruefliste));
  const inhalt = mailInhalt(liste.toString('utf8'), { lauf: ergebnis.lauf, datei: ergebnis.datei, zahlungen: ergebnis.zahlungen, summe: ergebnis.summe });
  const betreff = pruef && !pruef.frei ? `NICHT HOCHLADEN – ${inhalt.betreff}` : inhalt.betreff;
  const text = pruef ? `${pruef.frei ? '' : 'Der Zwischenprüfer hat Fehler gefunden: diese Datei NICHT hochladen.\n\n'}${inhalt.text}\n\n${pruef.bericht}` : inhalt.text;
  const anhaenge = [{ name: ergebnis.pruefliste, typ: 'text/csv', inhalt: liste }];
  if (ergebnis.datei) anhaenge.unshift({ name: ergebnis.datei, typ: 'application/xml', inhalt: fs.readFileSync(path.join(ordner, ergebnis.datei)) });
  if (ergebnis.druckliste) anhaenge.push({ name: ergebnis.druckliste, typ: ergebnis.druckliste.endsWith('.pdf') ? 'application/pdf' : 'text/html', inhalt: fs.readFileSync(path.join(ordner, ergebnis.druckliste)) });
  await senden(pf.zugang, { von: { name: pf.zugang.absenderName, adresse: pf.zugang.absender }, an: [konfig.mailAn], betreff, text, anhaenge });
  return `gesendet an ${konfig.mailAn}`;
}

/**
 * Druckliste A4 neben die Datei legen (Benutzer 04.12.2026). PDF ueber WeasyPrint; fehlt es, die HTML-Datei
 * (laesst sich im Browser drucken). @returns Dateiname im Ordner zahlungen/ oder null
 */
export function drucklisteSchreiben(privat, ergebnis, { weasyprint = process.env.TP_WEASYPRINT || '/opt/homebrew/bin/weasyprint' } = {}) {
  if (!ergebnis.datei || !ergebnis.zeilen) return null;
  const ordner = path.join(privat, 'zahlungen');
  const basis = ergebnis.datei.replace(/^sammeldatei-/, 'druckliste-').replace(/\.xml$/, '');
  const htmlPfad = path.join(ordner, `${basis}.html`);
  fs.writeFileSync(htmlPfad, drucklisteHtml({ zeilen: ergebnis.zeilen, lauf: ergebnis.lauf, datei: ergebnis.datei, summe: ergebnis.summe }), { mode: 0o600 });
  const r = spawnSync(weasyprint, [htmlPfad, path.join(ordner, `${basis}.pdf`)], { encoding: 'utf8', timeout: 120_000 });
  if (r.status === 0 && fs.existsSync(path.join(ordner, `${basis}.pdf`))) { fs.rmSync(htmlPfad); return `${basis}.pdf`; }
  return `${basis}.html`;
}

/** Taegliche Erinnerung an den fehlenden Kontoauszug nur in diesem Stundenfenster (Berlin). */
export const ERINNERUNG_AB_STUNDE = 9;
export const ERINNERUNG_BIS_STUNDE = 19;

/** Nur die Art des Mailfehlers fuer Telegram, nie die rohe Meldung (Adressen, Server); Einzelheiten stehen im Entwurf. */
const mailFehlerArt = mail => /^keine Mail/.test(String(mail || '')) ? 'kein Postfach oder keine Empfängeradresse' : 'Fehler beim Senden oder bei der Druckliste';

async function telegram(privat, text, senden) {
  const t = leseTelegram(privat);
  if (!t.ok) return `kein Telegram: ${t.grund}`;
  try { await senden({ token: t.token, chatId: t.chatId, text: t.link ? `${text}\n${t.link}` : text }); return 'Telegram gesendet'; } catch (e) { return `Telegram-Fehler: ${String(e?.message || e).slice(0, 120)}`; }
}

/**
 * Rechnungen ins Archiv holen (belege-monat), genau einmal je Lauf-Woche (11.12.2026). Vorher nur, wenn der
 * Dienst freitags in der Stunde 10 lief: war der Mac da aus oder im Ruhezustand, fehlten die Rechnungen eine
 * ganze Woche (Skonto weg). Jetzt holt der erste Lauf ab Freitag 10 Uhr nach, auch Samstag oder Montag.
 * Lag der vorige Lauftag im Vormonat, auch den (nach dem 30.12. ist das der 08.01.). Scheitert ein Abruf, kein Stand: der naechste Lauf versucht es neu.
 */
export function belegeAbruf({ privat, jetzt = new Date(), ausfuehren = args => spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'belege-monat.mjs'), ...args], { stdio: 'inherit', env: { ...process.env, TP_PRIVAT_DIR: privat }, timeout: 3_600_000 }) }) {
  const standPfad = path.join(privat, 'zahlungen', 'belege-abruf.json');
  const woche = laufWoche(jetzt);
  if (jsonLesen(standPfad, {}).woche === woche) return { abruf: 'schon', woche };
  const { tag } = berlin(jetzt);
  const monat = tag.slice(0, 7);
  let vorlauf = tagPlus(woche, -1);
  while (!istLauftag(vorlauf)) vorlauf = tagPlus(vorlauf, -1);
  const monate = [...new Set([vorlauf.slice(0, 7), monat])];
  for (const m of monate) {
    const r = ausfuehren(['--monat', m, '--schreiben']);
    if (r?.status !== 0) throw new Error(`Belege-Abruf ${m} fehlgeschlagen (Exit ${r?.status ?? r?.error?.message ?? 'unbekannt'}), naechster Lauf versucht es neu`);
  }
  fs.writeFileSync(standPfad, `${JSON.stringify({ woche, am: jetzt.toISOString(), monate })}\n`, { mode: 0o600 });
  return { abruf: 'geholt', woche, monate };
}

/**
 * Stuendlicher Lauf mit Freigabe (Benutzer 04.12.2026), Ablauf im Kopf von operations/lib/zahlung-freigabe.mjs.
 * Telegram nennt nur Zahlen.
 */
export async function autoLauf({ privat, jetzt = new Date(), downloads = null, lauf = sammelLauf, mailen = laufMailen, telegramSenden = sendeTelegram, druck = drucklisteSchreiben }) {
  const woche = laufWoche(jetzt);
  const { tag: heute, stunde } = berlin(jetzt);
  const alt = liesEntwurf(privat);
  const aktuell = alt && alt.woche === woche ? alt : null;
  if (aktuell && ['versendet', 'verworfen', 'mail-fehlt'].includes(aktuell.stand)) return { schritt: 'nichts', stand: aktuell.stand };
  // Am Lauftag vor 10 Uhr dieser Lauf-Woche nichts Neues; laufWoche springt erst dann um.
  const faellig = !istLauftag(heute) || stunde >= 10;
  if (!aktuell && !faellig) return { schritt: 'nichts', grund: 'noch nicht faellig' };

  // Ein Entwurf ohne Zahlungen hat keine Karte und laesst sich nicht freigeben: dann jede Stunde neu rechnen (S03#0).
  if (aktuell?.stand === 'wartet-freigabe' && aktuell.zahlungen > 0) {
    // Haken im Control Center oder Freigabe per Wort (Telegram/KI, Benutzer 11.12.2026) fuer genau diesen Entwurf.
    // Nur ein echter Status zaehlt (ein Eintrag mit blosser Zustaendigkeit verdraengt die Wortfreigabe nicht, Codex #2979).
    const eintrag = liesAbgehakt(privat)[freigabeNummer('zahlung', aktuell.id)];
    const haken = ['erledigt', 'nicht-noetig'].includes(eintrag?.status) ? eintrag : (wortFreigabe(privat, aktuell.id) ? { status: 'erledigt' } : null);
    if (haken?.status === 'nicht-noetig') { schreibeEntwurf(privat, { ...aktuell, stand: 'verworfen', am: jetzt.toISOString() }); return { schritt: 'verworfen' }; }
    if (haken?.status === 'erledigt') {
      const ergebnis = lauf({ privat, schreiben: true, jetzt, downloads, nurWenn: aktuell.schluessel });
      if (!ergebnis.abweichung && ergebnis.datei) {
        try {
          ergebnis.druckliste = druck(privat, ergebnis);
          ergebnis.mail = await mailen({ privat, ergebnis });
        } catch (e) { ergebnis.mail = `FEHLER: ${String(e?.message || e).slice(0, 120)}`; }
        // Nur eine wirklich gesendete Mail gilt als versendet (#2773). Sonst eigener Stand: die Datei liegt schon
        // und ist vorgemerkt, also kein zweiter Schreiblauf - ein Mensch schickt sie und bekommt den Hinweis.
        // Meldet der Zwischenpruefer Fehler (oder lief er nicht), ist die Datei nicht versendet, auch wenn die Mail
        // „NICHT HOCHLADEN“ rausging: Stand wie mail-fehlt (Karte bleibt, Exit 1), die Vormerkung nimmt ein Mensch zurueck (S03#2).
        const pruefFehler = ergebnis.pruefFrei !== true;
        const gemailt = /^gesendet/.test(String(ergebnis.mail || ''));
        const gesendet = gemailt && !pruefFehler;
        const stand = gesendet ? 'versendet' : 'mail-fehlt';
        schreibeEntwurf(privat, { ...aktuell, stand, am: jetzt.toISOString(), datei: ergebnis.datei, mail: ergebnis.mail, ...(pruefFehler ? { pruefer: 'fehler' } : {}) });
        const prueferText = `der Zwischenprüfer hat ${ergebnis.pruefFrei === false ? 'Fehler gefunden' : 'die Datei nicht geprüft'} – Datei ${ergebnis.datei} (${ergebnis.zahlungen} Zahlungen, ${euro(ergebnis.summe)}) NICHT hochladen.`;
        ergebnis.telegram = await telegram(privat, pruefFehler
          ? (gemailt
            ? `Sammelüberweisung gemailt, aber ${prueferText} Bericht in der Mail; wird sie verworfen, die Einträge aus vorgemerkt.json löschen.`
            : `Sammelüberweisung NICHT gemailt (${mailFehlerArt(ergebnis.mail)}), und ${prueferText} Wird sie verworfen, die Einträge aus vorgemerkt.json löschen.`)
          : gesendet
            ? `Sammelüberweisung freigegeben: ${ergebnis.zahlungen} Zahlungen, ${euro(ergebnis.summe)}. Datei und Druckliste sind an verkauf@ gegangen.`
            : `Sammelüberweisung freigegeben, aber NICHT gemailt (${mailFehlerArt(ergebnis.mail)}). Die Datei ${ergebnis.datei} (${ergebnis.zahlungen} Zahlungen, ${euro(ergebnis.summe)}) liegt im Zahlungsordner – bitte selbst ins Banking laden.`, telegramSenden);
        return { schritt: stand, ...ergebnis };
      }
      // Seit dem Entwurf hat sich etwas geaendert (neue Rechnung, Zahlung im Auszug): neuer Entwurf, neue Freigabe.
    } else {
      return { schritt: 'wartet', id: aktuell.id };
    }
  }

  const ergebnis = lauf({ privat, schreiben: false, jetzt, downloads, liste: false });
  // Gesperrter Auszug (Luecke, nicht eindeutig, unlesbare Datei oder Zeile) zaehlt wie ein fehlender: sonst steht jede
  // offene Rechnung still auf unklar, der Entwurf hat 0 Zahlungen und niemand erfaehrt davon (S03#0).
  // Telegram nennt nur Zahlen und Daten, keine Dateinamen (die Exporte heissen nach der IBAN).
  const dateienNichtLesbar = ergebnis.bankDateienNichtLesbar || 0;
  const zeilenNichtLesbar = ergebnis.bankZeilenNichtLesbar || 0;
  const unlesbar = [dateienNichtLesbar ? `${dateienNichtLesbar} Datei${dateienNichtLesbar === 1 ? '' : 'en'}` : '', zeilenNichtLesbar ? `${zeilenNichtLesbar} Buchungszeile${zeilenNichtLesbar === 1 ? '' : 'n'}` : ''].filter(Boolean).join(' und ');
  // Der neue Export muss vor der Luecke beginnen; feste 30 Tage schliessen eine aeltere nie.
  const lueckeAb = /\d{4}-\d{2}-\d{2}/.exec(String(ergebnis.bankLuecke || ''))?.[0] || 'vor 30 Tagen';
  const sperre = [
    unlesbar ? `${unlesbar} nicht lesbar: bitte die Datei im Ordner bank-export und in Downloads löschen (sonst kommt sie von dort zurück), dann einen neuen Commerzbank-CSV-Export speichern` : '',
    ergebnis.bankLuecke ? `Kontoauszug lückenhaft (${ergebnis.bankLuecke}): bitte Commerzbank-Umsätze ab ${lueckeAb} bis heute als CSV hier im Chat senden oder in Downloads speichern` : '',
  ].filter(Boolean).join('; ') || null;
  const auszugFehlt = auszugZuAlt(ergebnis.auszugBis, heute) || Boolean(sperre);
  const neu = entwurfAus({ woche, ergebnis, zeilen: ergebnis.zeilen, jetzt, auszugFehlt });
  const auszugBitte = sperre
    ? `${sperre} (letzte Buchung ${ergebnis.auszugBis || 'unbekannt'}). Danach entsteht der Entwurf von selbst.`
    : `bitte Commerzbank-Umsätze als CSV hier im Chat senden oder in Downloads speichern (letzte Buchung ${ergebnis.auszugBis || 'unbekannt'}). Danach entsteht der Entwurf von selbst.`;
  // Fuer die Karte im Control Center; undefined faellt beim Schreiben weg.
  const auszugHinweis = auszugFehlt && sperre ? sperre : undefined;
  if (aktuell && aktuell.id === neu.id && aktuell.stand === neu.stand) {
    // Fehlt der Auszug weiter: einmal am Tag erinnern (Benutzer 04.12.2026), nur tagsueber.
    const erinnern = aktuell.stand === 'auszug-fehlt' && aktuell.erinnertAm !== heute && stunde >= ERINNERUNG_AB_STUNDE && stunde < ERINNERUNG_BIS_STUNDE;
    schreibeEntwurf(privat, { ...aktuell, geprueftAm: jetzt.toISOString(), auszugBis: neu.auszugBis, auszugHinweis, ...(erinnern ? { erinnertAm: heute } : {}) });
    if (erinnern) return { schritt: 'erinnert', stand: aktuell.stand, telegram: await telegram(privat, `Erinnerung Sammelüberweisung: ${sperre ? 'Kontoauszug gesperrt' : 'Kontoauszug fehlt noch'} – ${auszugBitte}`, telegramSenden) };
    return { schritt: 'unveraendert', stand: aktuell.stand };
  }
  // Eine offene Prueferwarnung ueberlebt den Wochenwechsel: ihre Rechnungen sind vorgemerkt und fielen sonst still aus
  // allen weiteren Laeufen. Sie faellt erst weg, wenn der Inhaber die Karte abhakt (Codex #3217).
  const abgehakt = alt?.pruefer === 'fehler' || alt?.offeneWarnungen?.length ? liesAbgehakt(privat) : {};
  const offeneWarnungen = [
    ...(alt?.offeneWarnungen || []),
    ...(alt?.stand === 'mail-fehlt' && alt.pruefer === 'fehler' ? [{ id: alt.id, datei: alt.datei, zahlungen: alt.zahlungen, mail: alt.mail, am: alt.am || alt.erstelltAm }] : []),
  ].filter(w => !['erledigt', 'nicht-noetig'].includes(abgehakt[freigabeNummer('zahlung', `${w.id}:pruefer`)]?.status));
  schreibeEntwurf(privat, { ...neu, ...(auszugFehlt ? { erinnertAm: heute, auszugHinweis } : {}), ...(offeneWarnungen.length ? { offeneWarnungen } : {}) });
  // Nichts zu zahlen: keine Karte, keine Nachricht; der naechste Lauf prueft wieder (neue Rechnungen).
  if (!auszugFehlt && !neu.zahlungen) return { schritt: 'nichts-zu-zahlen', id: neu.id };
  const text = auszugFehlt
    ? `Sammelüberweisung: ${sperre ? 'Kontoauszug gesperrt' : 'Kontoauszug fehlt'} – ${auszugBitte}`
    : `Sammelüberweisung wartet auf Freigabe: ${neu.zahlungen} Zahlungen, ${euro(neu.summe)}, ${neu.vonHand} von Hand. Antworte „freigeben“ oder Control Center → Freigaben. [Z-${neu.id}]`;
  return { schritt: neu.stand, id: neu.id, zahlungen: neu.zahlungen, summe: neu.summe, telegram: await telegram(privat, text, telegramSenden) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Mit Uhrzeit je Zeile (bis 23.12.2026 nur ein `date` am Anfang des Laufs in der Plist).
  const protokoll = mitZeitstempel(console);
  try {
    const args = process.argv.slice(2);
    const fremd = args.filter(a => !['--schreiben', '--mail', '--auto'].includes(a));
    if (fremd.length) throw new Error(`Unbekanntes Argument: ${fremd.join(' ')} (erlaubt: --schreiben, --mail, --auto)`);
    const privat = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
    if (args.includes('--auto')) {
      // Erst die Rechnungen der Woche ins Archiv; scheitert das, kein Entwurf auf altem Stand (Exit 1).
      belegeAbruf({ privat });
      const r = await autoLauf({ privat, downloads: path.join(os.homedir(), 'Downloads') });
      protokoll.log(JSON.stringify(r, null, 1));
      if (r.schritt === 'mail-fehlt') process.exitCode = 1;
    } else {
      const ergebnis = sammelLauf({ privat, schreiben: args.includes('--schreiben'), downloads: path.join(os.homedir(), 'Downloads') });
      // Die Mail ist Zugabe: scheitert sie, bleibt der Lauf gueltig, aber der Exit-Code meldet es.
      if (args.includes('--mail')) {
        ergebnis.druckliste = drucklisteSchreiben(privat, ergebnis);
        try { ergebnis.mail = await laufMailen({ privat, ergebnis }); } catch (e) { ergebnis.mail = `FEHLER: ${String(e?.message || e).slice(0, 120)}`; process.exitCode = 1; }
      }
      protokoll.log(JSON.stringify(ergebnis, null, 1));
    }
  } catch (e) {
    protokoll.error(String(e?.message || e));
    process.exitCode = 1;
  }
}
