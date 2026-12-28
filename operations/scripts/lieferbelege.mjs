#!/usr/bin/env node
/**
 * Lieferantenbelege aus dem Firmenpostfach uebernehmen (Inhaber 2026-10-19: ABs, Lieferscheine,
 * Storno - wo kommen sie, wurde es abgehakt, ist es mit Shopify synchron).
 *
 *   npm run -s belege -- bekannt                                     # JSON: Mail-IDs, Absenderdomains, letzter Lauf
 *   npm run -s belege -- uebernehmen --datei <json> [--bereiche label,lieferant,stichwort] [--unvollstaendig]
 *   npm run -s belege -- holen [--trocken]                           # wie der Claude-Lauf, aber ohne KI: Postfach per IMAP lesen (nur lesend) und uebernehmen
 *   npm run -s belege -- lieferorte                                  # Lieferort aus Lieferschein-PDFs nachtragen (laeuft auch nach uebernehmen)
 *   npm run -s belege -- preise                                      # Einkaufspreise aus AB- und Rechnungs-PDFs nachtragen (laeuft auch nach uebernehmen)
 *   npm run -s belege -- pdf-angaben [--tage 60] [--max 80]          # Bestellnummer, Liefertermin und Versandart aus AB-/Rechnungs-PDFs nachtragen (laeuft auch nach uebernehmen);
 *                                                                    # --tage/--max: aeltere Belege von Hand nachholen (sonst AB 30 Tage, uebrige 7 Tage, 10 je Lauf)
 *   npm run -s belege -- lieferzeiten                                # Lieferzeit im Shop gegen die Termine der Auftragsbestaetigungen (je Produkt, ohne Kundennamen)
 *   npm run -s belege -- ab-abgleich [--tage 45] [--alle]            # bestaetigte Menge, Mass, Farbe und Termin gegen die Bestellung (liest nur); Exit 1 = Abweichung, 2 = nichts geprueft
 *   npm run -s belege -- vermerke                                    # Probelauf: was wuerde an Belegvermerken gesetzt (schreibt nichts in den Auftragsfluss)
 *   npm run -s belege -- messung                                     # Trefferquote je Lieferant (Stufe 2) und gezaehlte Versandmeldungen (Stufe 3)
 *   npm run -s belege -- still [--einzeln]                           # Trockenlauf stilles Abhaken: Zahlen, bzw. je Bestellung mit Grund
 *   npm run -s belege -- schalter [aus|trocken|scharf]               # Schalter der Belegvermerke lesen bzw. setzen
 *   npm run -s belege -- schalter still [aus|trocken|scharf]         # Schalter des stillen Abhakens (Stufe 3)
 *   npm run -s belege -- schalter avis-mail [aus|trocken|scharf]     # Schalter der Terminmail an den Kunden laut Avisierung
 *   npm run -s belege -- avis-mail                                   # Probelauf dazu (sendet nichts)
 *   npm run -s belege -- still                                       # Probelauf stilles Abhaken (bucht nichts)
 *
 * Der Dashboard-Dienst liest kein Postfach. Das tut der geplante Claude-Lauf
 * "lieferbelege-postfach" (nur lesend ueber Gmail): `bekannt` liefert, was schon da ist und
 * nach welchen Absendern er suchen soll; der Lauf legt neue Mails als JSON in sein Scratchpad -
 * [{ id, threadId, von, datum, betreff, text, anhaenge, quelle, viewUrl }] - und ruft
 * `uebernehmen`. Erkannt und gespeichert wird nur hier (docs/ai-dashboard/lib/lieferbelege.mjs);
 * dieses Skript schreibt nie in auftragsstatus.json. Die Belegvermerke ("AB da", "Rechnung da") setzt der
 * Dashboard-Dienst nach jeder Aenderung selbst (operations/lib/belegvermerke.mjs, Schalter `schalter`);
 * `vermerke` hier ist nur der Probelauf dazu. Rechnungen der Lieferanten kommen mit jedem Lauf mit
 * (Suche nach Absender); der Rechnungspruefer am Freitag bleibt davon unberuehrt. Die Ausgabe nennt nur
 * Zahlen und Belegarten, keine Namen.
 */

import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { bekannt, uebernehmen, LieferbelegFehler, lieferorteOffen, lieferorteSetzen, lieferortAusText, preiseOffen, preiseSetzen, preiseAusText, pdfAngabenOffen, pdfAngabenSetzen } from '../lib/lieferbelege.mjs';
import { leseStammdaten, stammdatenPfad } from '../lib/lieferanten.mjs';
import { mitNurLesen } from '../lib/imap-lesen.mjs';
import { zerlegeMail } from '../lib/mime.mjs';
import { lesePostfach } from '../lib/nachfass-versand.mjs';
import { istPdf } from '../lib/belege.mjs';
import { pdfAnalyse } from './belege-monat.mjs';
import { domainVon, FREEMAIL, pdfNummern, angebotsNummern, klassifiziere, ARTEN, dienstleisterRegeln as regelnAus } from '../../docs/ai-dashboard/lib/lieferbelege.mjs';
import { sammle, suchplan } from '../lib/belege-holen.mjs';
import { teilImPdf, pdfLieferziel, pdfLieferPlz, pdfSendung } from '../../docs/ai-dashboard/lib/belegvermerke.mjs';
import { bloeckeAusText } from '../../docs/ai-dashboard/lib/sammelbeleg.mjs';
import { masseAusText } from '../../docs/ai-dashboard/lib/kettel-masspruefung.mjs';
import { abAngabenAusText } from '../../docs/ai-dashboard/lib/ab-termin.mjs';
import { leseAb } from '../lib/ab-parser.mjs';
import { leseBelegEinstellungen, einstellungenPfad, MODI } from '../lib/belegvermerke.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Die Serverlogik des Control Centers (nur lesend genutzt), erst bei Bedarf geladen (das Modul ist gross). */
async function serverApi(privatDir) {
  const { createApi } = await import('../../scripts/dashboard-api.mjs');
  return createApi({ root: ROOT, privatDirPath: privatDir || undefined, gh: async () => '' });
}

/** Absenderdomains der hinterlegten Lieferanten (Stammdaten), ohne allgemeine Mailanbieter. */
export function lieferantenDomains(privatDir) {
  const st = leseStammdaten(stammdatenPfad(privatDir));
  const domains = new Set();
  for (const l of Object.values(st.lieferanten || {})) {
    for (const d of [...(l.postfachDomains || []), domainVon(l.ware?.mail), domainVon(l.muster?.mail)]) {
      if (d && !FREEMAIL.includes(d)) domains.add(d);
    }
  }
  return [...domains].sort();
}

/** Rechnungs-Dienstleister aus den Stammdaten (`postfachDienstleister`): Domain plus Kennzeichen des Lieferanten, nie die Domain allein. */
export function dienstleisterRegeln(privatDir) {
  return regelnAus(leseStammdaten(stammdatenPfad(privatDir)));
}

/** Hoechstens so viele Belege je Lauf und Auswertung - der Lauf haengt an einem Claude-Befehl mit Zeitlimit. */
const LIEFERORTE_JE_LAUF = 10;

/**
 * PDF-Texte der genannten Belegmails (nur lesend per IMAP, gleicher Zugang wie die Vorpruefung).
 * Der Claude-Lauf kann das nicht: der Gmail-Konnektor liefert keine Anhaenge. Der Text wird nie gespeichert.
 * Auch der Rechnungspruefer holt so die AB-Texte (operations/scripts/rechnungen-pruefen.mjs, zeitraum laenger).
 * @returns {null | Object<string, string[]>}  null = kein Zugang; eine nicht gefundene Mail fehlt im Ergebnis
 */
export async function pdfTexte(offen, { privatDir, sitzung = mitNurLesen, analyse = pdfAnalyse, zugang, zeitraum = '10d' }) {
  const zug = zugang || lesePostfach(path.join(path.dirname(path.dirname(stammdatenPfad(privatDir))), 'nachfassen', 'postfach.json')).zugang;
  if (!zug) return null;
  const adressen = [...new Set(offen.map(b => /[^\s<>"]+@[^\s<>"]+/.exec(b.von || '')?.[0]).filter(a => a && /^[\x21-\x7e]+$/.test(a)))];
  const roh = await sitzung(zug, async (s) => {
    const aus = {};
    for (const adresse of adressen) {
      const uids = await s.suche(`from:${adresse} has:attachment newer_than:${zeitraum}`);
      for (const d of await s.daten(uids)) if (offen.some(b => b.id === d.id)) aus[d.id] = await s.nachricht(d.uid);
    }
    return aus;
  });
  return Object.fromEntries(Object.entries(roh).map(([id, bytes]) => [id,
    zerlegeMail(bytes).anhaenge.filter(a => a.inhalt?.length && istPdf(a.inhalt)).map(a => analyse(a.inhalt)?.text)]));
}

/**
 * Lieferort offener Lieferscheine aus dem PDF lesen. Gespeichert wird nur das Ergebnis
 * (laden/kettler/kunde/abholung/unklar). Nicht gefundene Mails bleiben offen fuer den naechsten Lauf.
 * shortcut: laeuft nur im Anschluss an `uebernehmen`, ein IMAP-Fehler wird also erst mit der naechsten neuen
 * Belegmail erneut versucht - eigener Zeitplan, falls das im Betrieb stoert.
 */
export async function lieferorteNachtragen({ privatDir, jetzt = new Date(), sitzung = mitNurLesen, analyse = pdfAnalyse, zugang } = {}) {
  const offen = lieferorteOffen({ privatDir, jetzt }).slice(0, LIEFERORTE_JE_LAUF);
  if (!offen.length) return { gelesen: 0, offen: 0 };
  const texte = await pdfTexte(offen, { privatDir, sitzung, analyse, zugang });
  if (!texte) return { gelesen: 0, offen: offen.length, fehler: 'kein Postfach-Zugang' };
  const anschriften = (() => { const a = leseStammdaten(stammdatenPfad(privatDir)).absender || {}; return { laden: a.lieferanschrift, kettler: a.kettelservice }; })();
  const orte = {};
  for (const [id, pdfs] of Object.entries(texte)) {
    const gelesen = pdfs.map(t => lieferortAusText(t, anschriften));
    // Ein erkannter Schein entscheidet; mehrere verschiedene oder ein unlesbares PDF sind unklar.
    const klar = [...new Set(gelesen.filter(Boolean))];
    orte[id] = klar.length === 1 ? klar[0] : klar.length > 1 || !pdfs.length ? 'unklar' : null;
  }
  const gesetzt = lieferorteSetzen(orte, { privatDir, jetzt });
  return { gelesen: gesetzt, offen: offen.length - gesetzt };
}

/**
 * Einkaufspreise aus den PDFs neuer Auftragsbestaetigungen und Rechnungen nachtragen - daraus warnt das
 * Control Center, wenn der Einkauf ueber dem Verkauf liegt (docs/ai-dashboard/lib/einkauf-ueber-verkauf.mjs).
 * Gespeichert werden nur Artikelnummer, Menge und Nettowert je Zeile, nie der PDF-Text.
 */
export async function preiseNachtragen({ privatDir, jetzt = new Date(), sitzung = mitNurLesen, analyse = pdfAnalyse, zugang } = {}) {
  const offen = preiseOffen({ privatDir, jetzt }).slice(0, LIEFERORTE_JE_LAUF);
  if (!offen.length) return { gelesen: 0, offen: 0 };
  const texte = await pdfTexte(offen, { privatDir, sitzung, analyse, zugang });
  if (!texte) return { gelesen: 0, offen: offen.length, fehler: 'kein Postfach-Zugang' };
  const preise = Object.fromEntries(Object.entries(texte).map(([id, pdfs]) => [id, pdfs.flatMap(t => preiseAusText(t) || [])]));
  const gesetzt = preiseSetzen(preise, { privatDir, jetzt });
  return { gelesen: gesetzt, offen: offen.length - gesetzt, mitPreis: Object.values(preise).filter(p => p.length).length };
}

/**
 * Unsere Bestellnummer ("#1041", vom Lieferanten als Kommission gedruckt) und - bei einer AB - Liefertermin, Kalenderwoche,
 * Versand ab Werk oder Ankunft und Versandart aus dem PDF lesen (lib/ab-termin.mjs). Damit wird ein Beleg ohne Nummer im
 * Betreff sicher zuordenbar (ordneZu), und bei der Bestellung steht, was die AB zur Lieferung sagt. Gespeichert werden
 * nur diese Angaben, nie der PDF-Text.
 * `tage`/`max` sind fuer den Nachhol-Lauf von Hand (aeltere Belege); die Postfachsuche reicht immer bis zum aeltesten
 * offenen Beleg zurueck. Eine Mail, die das Postfach nicht mehr hergibt, wird gezaehlt und nach drei Versuchen gelassen.
 * shortcut: eigener Abruf nach preiseNachtragen (zweite kurze IMAP-Sitzung je Lauf) - zusammenlegen, wenn es stoert.
 */
/** Die eine Auftragsbestaetigung unter den PDFs einer Mail (leseAb, strenge Leser) - null bei keiner oder mehreren. */
export function abAusPdfs(pdfs) {
  const gelesen = (pdfs || []).filter(t => String(t ?? '').trim()).map(t => leseAb(t)).filter(a => a.layout && a.belegnummer);
  return gelesen.length === 1 ? gelesen[0] : null;
}

export async function pdfAngabenNachtragen({ privatDir, jetzt = new Date(), sitzung = mitNurLesen, analyse = pdfAnalyse, zugang, tage = null, max = LIEFERORTE_JE_LAUF } = {}) {
  const alle = pdfAngabenOffen({ privatDir, jetzt, tage });
  const offen = alle.slice(0, Number.isInteger(max) && max > 0 ? max : LIEFERORTE_JE_LAUF);
  if (!offen.length) return { gelesen: 0, offen: 0 };
  const aeltester = Math.min(...offen.map(b => Date.parse(b.datum)).filter(Number.isFinite));
  const zeitraum = `${Math.max(10, Math.ceil((jetzt.getTime() - aeltester) / 86400000) + 3)}d`;
  const texte = await pdfTexte(offen, { privatDir, sitzung, analyse, zugang, zeitraum });
  if (!texte) return { gelesen: 0, offen: alle.length, fehler: 'kein Postfach-Zugang' };
  const angaben = Object.fromEntries(Object.entries(texte).map(([id, pdfs]) => {
    const text = pdfs.filter(Boolean).join('\n');
    const b = offen.find(x => x.id === id);
    const lieferung = b?.art === 'ab' ? abAngabenAusText(text, b.datum) : null;
    // agNummern: Angebotsnummer aus Lexware, nur in der Kommissions-/Referenzzeile des PDFs (Laden-Auftrag).
    return [id, { nummern: pdfNummern(text), agNummern: angebotsNummern(text, { nurMitMarker: true }), liefertermin: lieferung?.liefertermin || null, angaben: lieferung?.angaben || null, teil: teilImPdf(text), unlesbar: !pdfs.length || pdfs.some(t => !String(t ?? '').trim()),
      ...(pdfLieferziel(text) ? { anKunde: pdfLieferziel(text) === 'kunde' } : {}), lieferPlz: pdfLieferPlz(text), sendung: pdfSendung(text),
      // Seitenmasse fuer die Pruefung auf dem Kettler-Weg (Issue #2927): nur Zahlen, nie Text.
      ...(['ab', 'lieferschein', 'avis'].includes(b?.art) ? { masse: masseAusText(text) } : {}),
      // Positionen der AB fuer den Zuordnungsvorschlag (w-505): je PDF einzeln gelesen; nur wenn genau eines eine AB ist.
      ...(b?.art === 'ab' ? { ab: abAusPdfs(pdfs) } : {}),
      // Lieferschein-Bloecke einer Sammelrechnung (nur Nummern, Datum, Lieferart, Artikel und Mengen - nie Preise oder Namen).
      ...(['rechnung', 'lieferschein'].includes(b?.art) ? { bloecke: bloeckeAusText(text) } : {}) }];
  }));
  for (const b of offen) if (!Object.hasOwn(angaben, b.id)) angaben[b.id] = { nichtGefunden: true };
  const n = pdfAngabenSetzen(angaben, { privatDir, jetzt });
  // offen: was nach diesem Lauf noch zu lesen bleibt - auch ueber die Menge je Lauf hinaus.
  return { gelesen: n.gelesen, offen: alle.length - n.gelesen, mitNummer: n.mitNummer, mitTermin: n.mitTermin, ...(n.anKunde ? { anKunde: n.anKunde } : {}), ...(n.mitAg ? { mitAg: n.mitAg } : {}), ...(n.nichtGefunden ? { nichtGefunden: n.nichtGefunden } : {}) };
}

function argWert(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? '' : null;
}

/** `uebernehmen` plus die Nachtraege aus den PDFs - gemeinsam fuer die Befehle `uebernehmen` und `holen`. */
async function uebernehmenUndNachtragen(mails, { privatDir, bereiche, vollstaendig }) {
  const e = uebernehmen(mails, { privatDir, lieferantenDomains: lieferantenDomains(privatDir), dienstleister: dienstleisterRegeln(privatDir), lauf: { bereiche, vollstaendig } });
  const arten = {};
  for (const n of e.neu) arten[n.art] = (arten[n.art] || 0) + 1;
  const gruende = {};
  for (const u of e.uebersprungen) gruende[u.grund] = (gruende[u.grund] || 0) + 1;
  // Der Lieferort ist Zusatz: scheitert er (Netz, Zugang), ist die Uebernahme trotzdem gelungen.
  let lieferorte;
  try { lieferorte = await lieferorteNachtragen({ privatDir }); } catch (f) { lieferorte = { fehler: String(f?.message || f).slice(0, 120) }; }
  let preise;
  try { preise = await preiseNachtragen({ privatDir }); } catch (f) { preise = { fehler: String(f?.message || f).slice(0, 120) }; }
  let pdfAngaben;
  try { pdfAngaben = await pdfAngabenNachtragen({ privatDir }); } catch (f) { pdfAngaben = { fehler: String(f?.message || f).slice(0, 120) }; }
  return { neu: e.neu.length, arten, uebersprungen: e.uebersprungen.length, gruende, lieferorte, preise, pdfAngaben };
}

async function main(argv) {
  const [befehl, ...rest] = argv;
  const privatDir = process.env.TP_PRIVAT_DIR || undefined;
  if (befehl === 'bekannt') {
    console.log(JSON.stringify(bekannt({ privatDir, domains: lieferantenDomains(privatDir), dienstleister: dienstleisterRegeln(privatDir) })));
    return 0;
  }
  if (befehl === 'uebernehmen') {
    const datei = argWert(rest, '--datei');
    if (!datei) { console.error('--datei <json> fehlt'); return 2; }
    let mails;
    try { mails = JSON.parse(fs.readFileSync(datei, 'utf8')); } catch (e) { console.error(`Datei nicht lesbar: ${e.message}`); return 2; }
    if (!Array.isArray(mails)) { console.error('Die Datei muss eine JSON-Liste sein'); return 2; }
    const bereiche = (argWert(rest, '--bereiche') || '').split(',').map(s => s.trim()).filter(Boolean);
    console.log(JSON.stringify(await uebernehmenUndNachtragen(mails, { privatDir, bereiche, vollstaendig: !rest.includes('--unvollstaendig') })));
    return 0;
  }
  if (befehl === 'holen') {
    // Der Lauf "lieferbelege-postfach" ohne Claude und ohne Gmail-Konnektor (Gesamtplan 15.12.2026, Stufe 3):
    // gleiche Suchen wie die Vorpruefung, Mails nur lesend per IMAP, danach dieselbe Uebernahme wie `uebernehmen`.
    const trocken = rest.includes('--trocken');
    const privat = privatDir || path.join(os.homedir(), 'teppich-paradies-analyse');
    const zugang = lesePostfach(path.join(privat, 'nachfassen', 'postfach.json'));
    if (!zugang.zugang) { console.error(`kein Postfach-Zugang (${zugang.hinweis || 'nachfassen/postfach.json'})`); return 2; }
    const domains = lieferantenDomains(privatDir);
    const b = bekannt({ privatDir, domains, dienstleister: dienstleisterRegeln(privatDir) });
    const plan = suchplan({ domains: b.domains, dienstleister: b.dienstleister, letzterLauf: b.letzterLauf });
    let gesammelt;
    try {
      gesammelt = await mitNurLesen(zugang.zugang, s => sammle(s, { ...plan, bekannteIds: b.mailIds }));
    } catch (e) { console.error(`Postfach nicht lesbar: ${String(e?.message || e).slice(0, 160)}`); return 2; }
    const bereiche = [...new Set(plan.quellen)];
    if (trocken) {
      const arten = {};
      for (const m of gesammelt.mails) {
        const a = klassifiziere({ von: m.von, betreff: m.betreff, text: m.text, anhaenge: m.anhaenge }).art;
        const schluessel = ARTEN.includes(a) ? a : 'kein Beleg';
        arten[schluessel] = (arten[schluessel] || 0) + 1;
      }
      console.log(JSON.stringify({ trocken: true, suchen: gesammelt.gesucht, treffer: gesammelt.treffer, neueMails: gesammelt.mails.length, unvollstaendig: gesammelt.unvollstaendig, arten }));
      return 0;
    }
    console.log(JSON.stringify({ gelesen: gesammelt.mails.length, ...(await uebernehmenUndNachtragen(gesammelt.mails, { privatDir, bereiche, vollstaendig: !gesammelt.unvollstaendig })) }));
    return 0;
  }
  if (befehl === 'lieferorte') {
    console.log(JSON.stringify(await lieferorteNachtragen({ privatDir })));
    return 0;
  }
  if (befehl === 'preise') {
    console.log(JSON.stringify(await preiseNachtragen({ privatDir })));
    return 0;
  }
  if (befehl === 'pdf-angaben') {
    const zahl = name => { const w = Number(argWert(rest, name)); return Number.isInteger(w) && w > 0 ? w : undefined; };
    console.log(JSON.stringify(await pdfAngabenNachtragen({ privatDir, tage: zahl('--tage') ?? null, max: zahl('--max') })));
    return 0;
  }
  if (befehl === 'vermerke') {
    // Immer trocken: scharf schreibt nur der Dashboard-Dienst (ein Schreiber auf auftragsstatus.json).
    const r = (await serverApi(privatDir)).belegvermerkeNachziehen({ modus: 'trocken' });
    console.log(JSON.stringify({ schalter: leseBelegEinstellungen(privatDir).vermerke, probelauf: r }));
    return 0;
  }
  if (befehl === 'ab-bestellt') {
    // Probelauf "Bestellt laut AB" und "Laut Lieferschein eingetroffen?": immer trocken, nur Zahlen.
    const r = (await serverApi(privatDir)).belegvermerkeNachziehen({ modus: 'trocken' });
    console.log(JSON.stringify({ schalter: leseBelegEinstellungen(privatDir).abBestellt, probelauf: r.abBestellt || null }));
    return 0;
  }
  if (befehl === 'still') {
    // Probelauf zum stillen Abhaken (Stufe 3): immer trocken, bucht nichts. Scharf bucht nur der Dashboard-Dienst.
    if (rest.includes('--einzeln')) {
      const u = (await serverApi(privatDir)).belegStillUebersicht();
      if (!u.verfuegbar) { console.error(u.hinweis); return 2; }
      const tag = d => String(d).slice(0, 10);
      console.log([`Würde buchen: ${u.buchungen.length} (mit Kundenmail: ${u.buchungen.filter(b => b.mail).length})`,
        ...u.buchungen.map(b => `  ${b.orderName}: ${b.positionen} Position(en), ${b.mail ? 'mit' : 'ohne'} Kundenmail${b.sendungsnummer ? ', mit Sendungsnummer' : ''} – ${b.notiz}`),
        'Versandbelege nach Ergebnis:', ...Object.entries(u.gruende).sort((a, b) => b[1] - a[1]).map(([g, n]) => `  ${n} × ${g}`),
        'Offene Bestellungen, nicht gebucht:', ...u.zeilen.filter(z => !z.bucht && z.orderName && z.grund !== 'schon als versendet gebucht').map(z => `  ${z.orderName} (${z.art} ${tag(z.datum)}): ${z.grund}`),
        ...(u.glsOffen.length ? ['GLS-Meldungen ohne Buchung:', ...u.glsOffen.map(g => `  ${g}`)] : [])].join('\n'));
      return 0;
    }
    const r = await (await serverApi(privatDir)).belegStillBuchen({ modus: 'trocken' });
    console.log(JSON.stringify({ schalter: leseBelegEinstellungen(privatDir).still, probelauf: r }));
    return 0;
  }
  if (befehl === 'avis-mail') {
    // Probelauf der Terminmail laut Avisierung: immer trocken. Senden tut nur der Dashboard-Dienst.
    const r = await (await serverApi(privatDir)).avisMailsSenden({ modus: 'trocken' });
    console.log(JSON.stringify({ schalter: leseBelegEinstellungen(privatDir).avisMail, probelauf: r }));
    return 0;
  }
  if (befehl === 'messung') {
    console.log((await serverApi(privatDir)).belegMessung().text);
    return 0;
  }
  if (befehl === 'lieferzeiten') {
    // Liest nur: Termine der Auftragsbestaetigungen gegen die Lieferzeit auf der Produktseite, je Produkt.
    console.log((await serverApi(privatDir)).lieferzeitBericht().text);
    return 0;
  }
  if (befehl === 'ab-abgleich') {
    // Liest nur die Ablage (kein Postfach): gelesene AB gegen die Bestellpositionen. Bucht nichts.
    const i = rest.indexOf('--tage');
    const tage = i >= 0 ? Number(rest[i + 1]) : 45;
    if (!(tage > 0)) { console.error('--tage braucht eine Zahl größer 0'); return 2; }
    const r = (await serverApi(privatDir)).abAbgleichBericht({ alle: rest.includes('--alle'), tage });
    console.log(r.text);
    if (r.verfuegbar && !r.zahlen.geprueft) console.error('Keine einzige AB geprüft – das ist kein „alles passt“. Lieferanten-Stammdaten und Zuordnung ansehen.');
    return !r.verfuegbar || !r.zahlen.geprueft ? 2 : r.zahlen.abweichung ? 1 : 0;
  }
  if (befehl === 'schalter') {
    // `schalter [wert]` = Belegvermerke, `schalter still [wert]` = stilles Abhaken; der jeweils andere Wert bleibt.
    // `schalter ab-bestellt [wert]` = "Bestellt laut AB" (09.12.2026), `schalter avis-mail [wert]` = Terminmail laut Avisierung.
    // `schalter sammel-buchen [aus|scharf]` = Lieferschein-Bloecke aus Sammelrechnungen stillbuchen (Versand ohne Kundenmail), Standard aus.
    // `schalter ab-abgleich [aus|scharf]` = Ergebnis des AB-Abgleichs neben "AB pruefen" zeigen (nur Anzeige), Standard aus.
    // `schalter gls-mehrere [aus|scharf]` = GLS-Paket auch bei mehreren offenen Positionen buchen, Standard aus.
    const feld = rest[0] === 'sammel-buchen' ? 'sammelBuchen' : rest[0] === 'gls-mehrere' ? 'glsMehrere' : rest[0] === 'ab-abgleich' ? 'abAbgleich' : rest[0] === 'still' ? 'still' : rest[0] === 'ab-bestellt' ? 'abBestellt' : rest[0] === 'avis-mail' ? 'avisMail' : 'vermerke';
    const wert = feld === 'vermerke' ? rest[0] : rest[1];
    if (wert === undefined) { console.log(leseBelegEinstellungen(privatDir)[feld]); return 0; }
    if (!(['sammelBuchen', 'glsMehrere', 'abAbgleich'].includes(feld) ? ['aus', 'scharf'] : MODI).includes(wert)) { console.error(`Erlaubt: ${MODI.join(' | ')}`); return 2; }
    const datei = einstellungenPfad(privatDir);
    let bisher = {};
    try { const d = JSON.parse(fs.readFileSync(datei, 'utf8')); if (d && typeof d === 'object' && !Array.isArray(d)) bisher = d; } catch { /* fehlt oder unlesbar: neu anlegen */ }
    fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
    fs.writeFileSync(datei, `${JSON.stringify({ ...(MODI.includes(bisher.vermerke) ? { vermerke: bisher.vermerke } : {}), ...(MODI.includes(bisher.still) ? { still: bisher.still } : {}), ...(MODI.includes(bisher.abBestellt) ? { abBestellt: bisher.abBestellt } : {}), ...(MODI.includes(bisher.avisMail) ? { avisMail: bisher.avisMail } : {}), ...(bisher.stillStreng === true ? { stillStreng: true } : {}), ...(bisher.sammelBuchen === true ? { sammelBuchen: true } : {}), ...(bisher.glsMehrere === true ? { glsMehrere: true } : {}), ...(bisher.abAbgleich === true ? { abAbgleich: true } : {}), ...(bisher.glsVersender ? { glsVersender: bisher.glsVersender } : {}), [feld]: ['sammelBuchen', 'glsMehrere', 'abAbgleich'].includes(feld) ? wert === 'scharf' : wert, geaendertAm: new Date().toISOString() }, null, 2)}\n`, { mode: 0o600 });
    console.log(`${feld === 'sammelBuchen' ? 'Sammelbelege stillbuchen' : feld === 'glsMehrere' ? 'GLS-Paket mit mehreren Positionen buchen' : feld === 'abAbgleich' ? 'AB-Abgleich neben „AB prüfen“ zeigen' : feld === 'still' ? 'Stilles Abhaken' : feld === 'abBestellt' ? 'Bestellt laut AB' : feld === 'avisMail' ? 'Terminmail laut Avisierung' : 'Belegvermerke'}: ${wert}`);
    return 0;
  }
  console.error('Befehle: vermerke | ab-bestellt | avis-mail | messung | lieferzeiten | ab-abgleich [--tage n] [--alle] | still [--einzeln] | schalter [still|ab-bestellt|avis-mail|sammel-buchen|ab-abgleich] [aus|trocken|scharf] | pdf-angaben [--tage n] [--max n] | bekannt | uebernehmen --datei <json> [--bereiche a,b] [--unvollstaendig] | lieferorte | preise');
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => process.exit(code)).catch((e) => {
    console.error(e instanceof LieferbelegFehler ? e.message : (e?.stack || e?.message || String(e)));
    process.exit(1);
  });
}
