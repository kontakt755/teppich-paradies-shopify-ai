/**
 * Warteschlange fuer die Uebernahme von Fehlermeldungen in die Werkbank (Issue #2950).
 *
 * Der Mac-Dienst darf nicht in die Werkbank schreiben: das Artifact-Datenwerkzeug
 * verlangt fuer jeden Schreibzugriff einen Menschen, im nicht-interaktiven Lauf
 * (--permission-mode dontAsk) wird daraus eine Ablehnung. Deshalb legt der Dienst
 * neue Meldungen OHNE KI hier ab. Ein Lauf mit Freigabe (App-Aufgabe
 * werkbank-claude-auftraege) oder eine Sitzung mit Mensch holt sie mit
 * `npm run -s fehler -- offen`, schreibt sie in die Werkbank und hakt sie mit
 * `npm run -s fehler -- uebernommen F-005` ab.
 *
 * Eigene Datei $TP_PRIVAT_DIR/fehlermeldungen-warteschlange.json (Muster:
 * werkbank-fragen.json). Die Quelle der Wahrheit bleibt der Abgleich-Stand:
 * "offen" ist, was nicht abgehakt ist UND dessen Meldung noch auf "neu" steht.
 * Wird eine Meldung auf anderem Weg uebernommen, faellt sie von selbst heraus.
 * Die Rueckmeldung an den Melder (Stand, Ergebnis) laeuft unveraendert ueber
 * fehlermeldungen-abgleich.json und `werkbank-stand` (lesend).
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  meldungenPfad, alleMeldungen, abgleichSetzen, bildDatei, FehlermeldungFehler,
} from './fehlermeldungen.mjs';

export function warteschlangePfad(privatDir) {
  return path.join(path.dirname(meldungenPfad(privatDir)), 'fehlermeldungen-warteschlange.json');
}

/** Fehlende Datei = leer. Kaputtes JSON ist ein Fehler, sonst ueberschriebe der naechste Schreibvorgang alles. */
function lies(datei) {
  let roh;
  try { roh = fs.readFileSync(datei, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw e;
  }
  let daten;
  try { daten = JSON.parse(roh); } catch {
    throw new FehlermeldungFehler(`${path.basename(datei)} ist beschädigt – bitte aus der Sicherung holen`);
  }
  const w = daten?.eintraege;
  return w && typeof w === 'object' && !Array.isArray(w) ? w : {};
}

function schreib(datei, eintraege, jetzt) {
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ aktualisiertAm: jetzt.toISOString(), eintraege }, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

const kuerze = (text, max) => {
  const t = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

const BEREICHE = [
  ['monteur-app', /monteur|auftrags-?app/i],
  ['produktdaten', /produktdaten|lexikon|produktsuche/i],
  ['verkauf', /onlineshop|shopify|kasse|warenkorb|storefront/i],
];

/** Berlin-Zeit fuer die Notiz, z. B. "10.12. 14:35". */
function berlinKurz(iso) {
  const t = Object.fromEntries(new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date(iso)).map(p => [p.type, p.value]));
  return `${t.day}.${t.month}. ${t.hour}:${t.minute}`;
}

/** Erster Satz, hoechstens 80 Zeichen, ohne Vorsilbe "Fehler:". */
function titelAus(text) {
  const erste = String(text).split('\n')[0].replace(/^\s*fehler\s*:\s*/i, '').trim();
  const satz = erste.split(/(?<=[.!?])\s/)[0] || erste;
  return kuerze(satz, 80).replace(/[.!?]$/, '') || 'Fehlermeldung aus dem Dashboard';
}

/**
 * Der fertige Werkbank-Eintrag zu einer Meldung (Felder wie im Auftragstext
 * der App-Aufgabe, ohne KI zusammengesetzt). Kundennamen und Lieferantennamen
 * erkennt ein Skript nicht: der schreibende Lauf ersetzt sie vor dem Schreiben
 * (Hinweis steht in der Ausgabe von `offen`).
 */
export function werkbankEintrag(m, jetzt = new Date()) {
  const t = m.technik || {};
  const schritte = (t.schritte || []).map(s => String(s).replace(/^\d{1,2}:\d{2}(:\d{2})?\s*/, '')).filter(Boolean);
  const zeilen = [];
  if (m.dringend) zeilen.push('Blockiert die Arbeit.');
  zeilen.push(m.text, '');
  zeilen.push(`Gemeldet von ${m.von?.name || 'Inhaber'} im Teppich Dashboard, Seite „${m.ort || '–'}“, am ${berlinKurz(m.erstelltAm)}.`);
  if (schritte.length) zeilen.push(`Letzte Schritte: ${schritte.join(' → ')}`);
  const technik = [t.adresse && `Adresse ${t.adresse}`, t.browser, t.breite ? `${t.breite} px` : '', t.version && `Stand ${t.version}`].filter(Boolean);
  if (technik.length) zeilen.push(`Technik: ${technik.join(', ')}.`);
  if (t.fehler?.length) zeilen.push('Letzte Fehler im Browser:', ...t.fehler);
  const bereich = (BEREICHE.find(([, re]) => re.test(`${m.ort} ${m.text}`)) || ['dashboard'])[0];
  const j = jetzt.toISOString();
  return {
    id: m.id,
    art: 'fehler',
    meldung: m.id,
    titel: titelAus(m.text),
    notiz: zeilen.join('\n'),
    gemeldetVon: m.von?.name || 'Inhaber',
    gemeldetAm: m.erstelltAm,
    dringend: m.dringend === true,
    status: 'als-naechstes',
    prio: 1,
    phase: 'heute',
    aufwand: '',
    bereich,
    quelle: 'teppich-dashboard',
    verweis: `Meldung ${m.id}`,
    naechsterSchritt: `Nachstellen (${m.ort || 'Dashboard'}), dann Ursache beheben.`,
    frage: '', antwort: '', ergebnis: '', stand: '',
    bilder: [],
    erstellt: j,
    geaendert: j,
    verlauf: [{ wann: j, wer: 'Claude (Fehlermeldungen)', was: 'aus dem Teppich Dashboard übernommen' }],
  };
}

/** Meldungen, die in der Werkbank noch fehlen: nicht abgehakt und noch "neu". Aelteste zuerst. */
export function wartendeMeldungen(md, ad, sd) {
  const schlange = lies(sd);
  return alleMeldungen(md, ad).filter(m => m.status === 'neu' && !schlange[m.id]?.uebernommenAm).reverse();
}

/**
 * Legt jede Meldung mit Stand "neu" genau einmal in die Warteschlange - ohne KI,
 * idempotent. Gibt die neu eingereihten Nummern zurueck (fuer die Mitteilung).
 */
export function einreihen(md, ad, sd, { jetzt = new Date() } = {}) {
  const schlange = lies(sd);
  const neu = [];
  for (const m of alleMeldungen(md, ad).reverse()) {
    if (m.status !== 'neu' || schlange[m.id]) continue;
    schlange[m.id] = { abgelegtAm: jetzt.toISOString(), dringend: m.dringend === true, uebernommenAm: null };
    neu.push(m.id);
  }
  if (neu.length) schreib(sd, schlange, jetzt);
  return { neu, dringend: neu.filter(id => schlange[id].dringend), offen: wartendeMeldungen(md, ad, sd).length };
}

/** Die offene Warteschlange als fertige Werkbank-Eintraege samt Pfaden der Bildschirmfotos. */
export function offeneEintraege(md, ad, sd, { jetzt = new Date() } = {}) {
  einreihen(md, ad, sd, { jetzt });
  return wartendeMeldungen(md, ad, sd).map(m => ({
    eintrag: werkbankEintrag(m, jetzt),
    bilder: (m.bilder || []).map(name => bildDatei(md, name).pfad),
  }));
}

/**
 * Nach dem Schreiben in die Werkbank: Meldung auf "Bei der Technik" setzen und
 * in der Warteschlange abhaken. Werkbank-Dokument = Meldungsnummer.
 */
export function abhaken(md, ad, sd, id, { werkbankId = null, jetzt = new Date() } = {}) {
  const schlange = lies(sd);
  const stand = abgleichSetzen(md, ad, id, { status: 'uebernommen', werkbankId: werkbankId || id }, { jetzt });
  schlange[id] = { ...(schlange[id] || { abgelegtAm: jetzt.toISOString(), dringend: false }), uebernommenAm: jetzt.toISOString() };
  schreib(sd, schlange, jetzt);
  return stand;
}

/** Fuer das Control Center: was wartet (nur Inhaber), ohne Bilder und Technikangaben. */
export function wartendeFuerAnzeige(md, ad, sd) {
  return wartendeMeldungen(md, ad, sd).map(m => ({
    id: m.id, erstelltAm: m.erstelltAm, von: m.von?.name || '', ort: m.ort, dringend: m.dringend === true, text: kuerze(m.text, 160),
  }));
}
