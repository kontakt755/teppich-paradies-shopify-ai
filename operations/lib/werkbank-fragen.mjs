/**
 * Fragen von Claude zu Werkbank-Aufgaben ("Fragebogen" im Control Center).
 *
 * Kommt ein Claude-Lauf bei einer Werkbank-Aufgabe nicht weiter, legt er eine
 * Frage an (scripts/werkbank-frage.mjs neu). Der Benutzer beantwortet sie unter
 * "Entscheidungen"; der naechste Lauf holt die Antwort ab (beantwortet) und
 * meldet sie als uebernommen.
 *
 * Seit 23.12.2026 zugleich die Entscheidungsliste aller Chats (scripts/entscheidungen.mjs): Fragen aus
 * einem Chat (`werkbankId: null`) und Entscheidungen, die im Chat gefallen sind (`art: 'entscheidung'`).
 *
 * Rein lokal unter $TP_PRIVAT_DIR: Werkbank-Inhalte sind privat und gehoeren
 * nicht ins oeffentliche Repository.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export class WerkbankFrageFehler extends Error {}

const FRAGE_MAX = 600;
const TITEL_MAX = 160;
const LABEL_MAX = 80;
const BESCHREIBUNG_MAX = 300;
const FREITEXT_MAX = 1000;

export function fragenPfad(privatDir) {
  return path.join(privatDir || process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse'), 'werkbank-fragen.json');
}

/** Fehlende Datei = noch keine Frage. Kaputtes JSON ist ein Fehler, sonst ueberschriebe der naechste Schreibvorgang alles. */
export function leseFragen(datei) {
  let roh;
  try { roh = fs.readFileSync(datei, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  let daten;
  try { daten = JSON.parse(roh); } catch {
    throw new WerkbankFrageFehler(`${path.basename(datei)} ist beschädigt – bitte aus der Sicherung holen`);
  }
  return Array.isArray(daten?.fragen) ? daten.fragen : [];
}

const SPERRE_WARTEN_MS = 3000;
const SPERRE_VERWAIST_MS = 15_000;

/** Viele Chats und der Server schreiben dieselbe Datei: Lesen, Aendern und Schreiben laufen einzeln. */
function mitSperre(datei, arbeit) {
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  const sperre = `${datei}.lock`;
  const bis = Date.now() + SPERRE_WARTEN_MS;
  for (;;) {
    try { fs.closeSync(fs.openSync(sperre, 'wx', 0o600)); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      // Ein Schreibvorgang dauert Millisekunden: eine alte Sperre stammt von einem abgebrochenen Prozess.
      try { if (Date.now() - fs.statSync(sperre).mtimeMs > SPERRE_VERWAIST_MS) { fs.unlinkSync(sperre); continue; } } catch { continue; }
      if (Date.now() > bis) throw new WerkbankFrageFehler('Die Entscheidungsliste wird gerade geschrieben – bitte gleich noch einmal versuchen.');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  try { return arbeit(); } finally { fs.rmSync(sperre, { force: true }); }
}

function schreib(datei, fragen, jetzt) {
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ aktualisiertAm: jetzt.toISOString(), fragen }, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

const text = (wert, max) => {
  const t = String(wert ?? '').replace(/\r\n?/g, '\n').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

const neueId = (fragen, kopf) => `${kopf}-${Math.max(0, ...fragen.filter(f => f.id.startsWith(`${kopf}-`)).map(f => Number(f.id.slice(kopf.length + 1)) || 0)) + 1}`;

/**
 * Legt eine Frage an und gibt sie zurueck. Dieselbe offene Frage zur selben Aufgabe wird nicht doppelt angelegt.
 * `ausChat: true`: Frage aus einem Chat ohne Werkbank-Eintrag, dann ist `titel` (das Thema) Pflicht.
 */
export function frageAnlegen(datei, eingabe = {}, { jetzt = new Date() } = {}) {
  const ausChat = eingabe.ausChat === true && !eingabe.werkbankId;
  const werkbankId = ausChat ? null : text(eingabe.werkbankId, 20);
  if (ausChat && !text(eingabe.titel, TITEL_MAX)) throw new WerkbankFrageFehler('titel fehlt (worum geht es?)');
  if (!ausChat && !/^w-\d+$/.test(werkbankId)) throw new WerkbankFrageFehler('werkbankId fehlt oder hat nicht die Form w-123');
  const frage = text(eingabe.frage, FRAGE_MAX);
  if (frage.length < 5) throw new WerkbankFrageFehler('frage fehlt');
  const optionen = (Array.isArray(eingabe.optionen) ? eingabe.optionen : [])
    .map(o => ({ label: text(o?.label, LABEL_MAX), beschreibung: text(o?.beschreibung, BESCHREIBUNG_MAX) }))
    .filter(o => o.label);
  if (optionen.length < 2 || optionen.length > 4) throw new WerkbankFrageFehler('2 bis 4 Optionen mit label nötig');
  if (new Set(optionen.map(o => o.label)).size !== optionen.length) throw new WerkbankFrageFehler('Optionen brauchen verschiedene Labels');
  const empfehlung = text(eingabe.empfehlung ?? optionen[0].label, LABEL_MAX);
  if (!optionen.some(o => o.label === empfehlung)) throw new WerkbankFrageFehler('empfehlung muss eines der Options-Labels sein');
  // Empfehlung zuerst, damit sie auch im Control Center oben steht.
  optionen.sort((a, b) => (b.label === empfehlung) - (a.label === empfehlung));

  return mitSperre(datei, () => {
    const fragen = leseFragen(datei);
    const doppelt = fragen.find(f => f.werkbankId === werkbankId && f.frage === frage && !f.antwort);
    if (doppelt) return { frage: doppelt, doppelt: true };
    const neu = {
      id: neueId(fragen, ausChat ? 'q-chat' : `q-${werkbankId}`),
      werkbankId,
      titel: text(eingabe.titel, TITEL_MAX),
      frage,
      optionen,
      empfehlung,
      freitextErlaubt: eingabe.freitextErlaubt === true,
      gestellt: jetzt.toISOString(),
      antwort: null,
      uebernommen: null,
    };
    fragen.push(neu);
    schreib(datei, fragen, jetzt);
    return { frage: neu, doppelt: false };
  });
}

/** Antwort aus dem Control Center. `von` kommt aus der Sitzung, nie aus der Anfrage. */
export function frageBeantworten(datei, { id, label, freitext = '' } = {}, { von = 'Inhaber', jetzt = new Date() } = {}) {
  return mitSperre(datei, () => {
    const fragen = leseFragen(datei);
    const f = fragen.find(x => x.id === id);
    if (!f) throw new WerkbankFrageFehler('Frage nicht gefunden');
    if (f.antwort) throw new WerkbankFrageFehler('Diese Frage ist schon beantwortet.');
    const frei = text(freitext, FREITEXT_MAX);
    const gewaehlt = String(label || '');
    if (gewaehlt && !f.optionen.some(o => o.label === gewaehlt)) throw new WerkbankFrageFehler('Unbekannte Option');
    if (frei && !f.freitextErlaubt) throw new WerkbankFrageFehler('Freitext ist bei dieser Frage nicht vorgesehen.');
    if (!gewaehlt && !frei) throw new WerkbankFrageFehler('Bitte eine Option wählen.');
    f.antwort = { label: gewaehlt || null, freitext: frei || null, von: text(von, 60) || 'Inhaber', am: jetzt.toISOString() };
    schreib(datei, fragen, jetzt);
    return f;
  });
}

/**
 * Entscheidung festhalten, die im Chat gefallen ist, damit kein anderer Chat sie noch einmal erfragt. Steht dieselbe
 * Frage noch offen in der Liste, wird sie damit beantwortet. Eine spaetere Entscheidung zum selben Thema gilt neu.
 */
export function entscheidungMerken(datei, eingabe = {}, { jetzt = new Date() } = {}) {
  const titel = text(eingabe.thema, TITEL_MAX);
  const antwort = text(eingabe.entscheidung, FREITEXT_MAX);
  const von = text(eingabe.von, 60);
  if (titel.length < 3) throw new WerkbankFrageFehler('thema fehlt');
  if (!antwort) throw new WerkbankFrageFehler('entscheidung fehlt');
  if (!von) throw new WerkbankFrageFehler('von fehlt (wer hat entschieden?)');
  const frage = text(eingabe.frage || titel, FRAGE_MAX);
  return mitSperre(datei, () => {
    const fragen = leseFragen(datei);
    const am = jetzt.toISOString();
    const erledigt = { label: null, freitext: antwort, von, am };
    // Ein automatisch gespeicherter Klick beantwortet nie eine offene Frage: gleicher Wortlaut ("Wie weiter?") heisst
    // nicht gleiche Sache, und der Werkbank-Lauf handelte danach. Das macht nur `antwort <id>` oder bewusstes Merken.
    const offen = eingabe.quelle === 'klick' ? null : fragen.find(f => !f.antwort && f.frage === frage);
    if (offen) {
      const passend = offen.optionen.find(o => o.label === antwort);
      offen.antwort = passend ? { ...erledigt, label: passend.label, freitext: null } : erledigt;
      schreib(datei, fragen, jetzt);
      return offen;
    }
    const neu = { id: neueId(fragen, 'e'), art: 'entscheidung', werkbankId: null, titel, frage, optionen: [], empfehlung: null,
      freitextErlaubt: false, gestellt: am, antwort: erledigt, uebernommen: am,
      // Automatisch gespeicherter Klick (.claude/hooks/antworten-merken.mjs), nicht bewusst gemerkt.
      ...(eingabe.quelle === 'klick' ? { quelle: 'klick' } : {}) };
    fragen.push(neu);
    schreib(datei, fragen, jetzt);
    return neu;
  });
}

const FUELLWOERTER = new Set(['der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'und', 'oder', 'ist', 'soll', 'wie', 'was', 'fuer', 'mit', 'von', 'zum', 'zur', 'auf', 'bei', 'ich', 'wir']);
const suchform = t => String(t ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');

/** Trifft `inhalt` die Suchworte? Anteil der gefundenen Worte (0-1); Zahlen (#1345, w-604) muessen genau passen. */
export function trefferAnteil(inhalt, worte) {
  const heu = suchform(inhalt);
  const begriffe = [...new Set((suchform(worte).match(/[a-z0-9]+(?:-\d+)*/g) || []).filter(w => (w.length > 2 || /\d/.test(w)) && !FUELLWOERTER.has(w)))];
  if (!begriffe.length) return 0;
  const da = w => (/\d/.test(w) ? new RegExp(`(?<![a-z0-9])${w}(?![a-z0-9])`).test(heu) : heu.includes(w));
  if (begriffe.some(w => /\d/.test(w) && !da(w))) return 0;
  return begriffe.filter(da).length / begriffe.length;
}

/**
 * Fragen und Entscheidungen zu einem Thema: beste Treffer zuerst, bei Gleichstand die neueste. Automatisch
 * gespeicherte Klicks stehen danach und sind eigens begrenzt, sonst verdraengten Einzelfaelle die gemerkte Regel.
 */
export function sucheEntscheidungen(fragen, worte, { max = 8, maxKlicks = 5 } = {}) {
  const zeit = f => String(f.antwort?.am || f.gestellt);
  const treffer = fragen
    .map(f => ({ f, wert: trefferAnteil([f.id, f.werkbankId, f.titel, f.frage, f.antwort?.label, f.antwort?.freitext].join(' '), worte) }))
    .filter(x => x.wert >= 0.5)
    .sort((a, b) => b.wert - a.wert || zeit(b.f).localeCompare(zeit(a.f))).map(x => x.f);
  return [...treffer.filter(f => f.quelle !== 'klick').slice(0, max), ...treffer.filter(f => f.quelle === 'klick').slice(0, maxKlicks)];
}

export function frageUebernommen(datei, id, { jetzt = new Date() } = {}) {
  return mitSperre(datei, () => {
    const fragen = leseFragen(datei);
    const f = fragen.find(x => x.id === id);
    if (!f) throw new WerkbankFrageFehler(`Frage ${id} nicht gefunden`);
    if (!f.antwort) throw new WerkbankFrageFehler(`Frage ${id} ist noch nicht beantwortet`);
    if (!f.uebernommen) { f.uebernommen = jetzt.toISOString(); schreib(datei, fragen, jetzt); }
    return f;
  });
}

export const offeneFragen = fragen => fragen.filter(f => !f.antwort);
/** Fuer den Werkbank-Lauf: Antworten zu Fragen aus Chats gehoeren dem Chat, nicht der Werkbank. */
export const beantworteteFragen = fragen => fragen.filter(f => f.werkbankId && f.antwort && !f.uebernommen);

/**
 * Fuer das Control Center: alle offenen (aelteste zuerst) und die zuletzt beantworteten - je 10 bewusste und
 * automatisch gespeicherte, sonst verdraengten viele Klicks die Antworten zur Werkbank.
 */
export function fragenUebersicht(fragen) {
  const offen = offeneFragen(fragen).sort((a, b) => String(a.gestellt).localeCompare(String(b.gestellt)));
  const neueste = liste => liste.sort((a, b) => String(b.antwort.am).localeCompare(String(a.antwort.am)));
  const letzte = klick => neueste(fragen.filter(f => f.antwort && (f.quelle === 'klick') === klick)).slice(0, 10);
  const beantwortet = neueste([...letzte(false), ...letzte(true)]);
  return { offen, beantwortet };
}
