/**
 * Abhaken im Control Center per Telegram (Inhaber 08.12.2026: „abhaken im Dashboard kann er zum Beispiel nicht“).
 *
 * Bauart wie die Versandbefehle (versand-vorbereitung.mjs): Der Telegram-Abholer (oder der KI-Lauf ueber
 * `sekretaer-antwort.mjs abhaken`) legt einen Befehl nur ab; gebucht wird ausschliesslich im Dashboard-Dienst, dem einzigen
 * Schreiber von auftragsstatus.json, ueber dieselben Wege wie die Knoepfe im Control Center. Danach meldet der Dienst das
 * Ergebnis per Telegram.
 *
 *   „#1285 bestellt“            Ware/Muster beim Lieferanten bestellt (von Hand bestellt, nur Vermerk, nichts wird gesendet)
 *   „#1285 geliefert“ / „ist da“ Ware bzw. Muster bei uns angekommen
 *   „#1285 Kunde informiert“     Kunde weiss, dass die Ware da ist
 *   „#1285 nachgefasst“          (Musterbestellungen)
 *   „#1285 abhaken“ / „erledigt“ Haken in der Bestellliste („Erledigt“), ohne Buchung in Shopify
 *   „#1285 Haken weg“            Haken zuruecknehmen
 *
 * Bewusst NICHT per Telegram: „raus“ (dafuer gibt es „#1285 GLS <Nummer>“ / „#1285 abgeholt“ mit Shopify-Buchung) und
 * der Schritt „Erledigt“ im Auftragsfluss (bucht in Shopify), ebenso die Muster-Ergebnisse „kein Interesse“ und „Kunde hat
 * bestellt“ (setzen intern „erledigt“ und buchen damit in Shopify) und „Kunde hat Muster“ (setzt ggf. „raus“). Was die Regeln
 * im Control Center ablehnen (Lagerware, Restposten-Muster, offene Fehlmenge, falscher Bestelltyp), lehnt es hier genauso ab.
 *
 * Ablage ($TP_PRIVAT_DIR/sekretaer/, 600):
 *   abhaken-befehle/<id>.json  Eingang, je Befehl eine Datei (exklusiv angelegt): Abholer und Antwortskript schreiben nie
 *                              in dieselbe Datei, nichts kann verloren gehen (Codex-Review #2830). Der Dienst entfernt sie
 *                              nach dem Eintragen.
 *   abhaken-journal.json       verarbeitete Befehle samt Rueckmeldung, Schreiber: nur der Dashboard-Dienst. Eine
 *                              Rueckmeldung bleibt offen (gemeldet: false), bis Telegram sie angenommen hat.
 */

import fs from 'node:fs';
import path from 'node:path';
import { sekretaerDir } from './sekretaer.mjs';

export const abhakenEingangPfad = privat => path.join(sekretaerDir(privat), 'abhaken-befehle');
export const abhakenJournalPfad = privat => path.join(sekretaerDir(privat), 'abhaken-journal.json');

/** Aktion -> Schritt im Auftragsfluss oder Haken in der Bestellliste, mit Klartext fuer die Rueckmeldung. */
export const AKTIONEN = Object.freeze({
  bestellt: { kurz: 'bestellt', schritt: 'bestellt', text: 'als bestellt vermerkt' },
  geliefert: { kurz: 'angekommen', schritt: 'geliefert', text: 'als bei uns angekommen vermerkt' },
  kunde_informiert: { kurz: 'Kunde informiert', schritt: 'kunde_informiert', text: '„Kunde informiert“ vermerkt' },
  nachgefasst: { kurz: 'nachgefasst', schritt: 'nachgefasst', text: '„nachgefasst“ vermerkt' },
  haken: { kurz: 'abhaken', haken: true, text: 'abgehakt (Bestellliste „Erledigt“, nichts in Shopify)' },
  haken_weg: { kurz: 'Haken weg', haken: false, text: 'Haken zurückgenommen' },
});

const WOERTER = [
  [/^(?:ist |wurde |schon |jetzt )?(?:beim lieferanten )?bestellt$/, 'bestellt'],
  [/^(?:ist |sind |wurde |schon )?(?:geliefert|da|angekommen|eingetroffen|bei uns|im laden)$|^ware (?:ist )?(?:da|angekommen)$/, 'geliefert'],
  [/^(?:kunde|kundin) (?:ist |wurde )?informiert$|^informiert$/, 'kunde_informiert'],
  [/^nachgefasst$/, 'nachgefasst'],
  [/^(?:abhaken|abgehakt|haken|erledigt|fertig|ist erledigt)$/, 'haken'],
  [/^(?:haken (?:weg|raus|zurück|zurueck)|nicht erledigt|wieder offen|nicht abhaken)$/, 'haken_weg'],
];
const TEIL = /^#?\s?(\d{4,6})\s*[:,-]?\s+(.+)$/;

/**
 * Erkennt Abhak-Befehle. Die ganze Nachricht muss aus solchen Befehlen bestehen (getrennt durch Zeilen, „;“, „,“ oder
 * „und“ vor einer Nummer) - sonst [] und die Nachricht geht den normalen Weg (Auskunft, KI). Eine Frage ist nie ein Befehl.
 * @returns {{nummer: string, aktion: string}[]}
 */
export function erkenneAbhaken(text) {
  const roh = String(text ?? '').trim();
  if (!roh || roh.length > 300 || /\?/.test(roh)) return [];
  const teile = roh.split(/[\n;]+|,\s*(?=#?\s?\d{4,6}\b)|\s+und\s+(?=#?\s?\d{4,6}\b)/i).map(s => s.trim()).filter(Boolean);
  const befehle = [];
  for (const t of teile) {
    const m = t.toLowerCase().replace(/[.!]+$/, '').replace(/\s+/g, ' ').match(TEIL);
    if (!m) return [];
    const aktion = WOERTER.find(([re]) => re.test(m[2].trim()))?.[1];
    if (!aktion) return [];
    befehle.push({ nummer: m[1], aktion });
  }
  return befehle;
}

function leseJson(datei, leer) {
  try { return JSON.parse(fs.readFileSync(datei, 'utf8')); } catch (e) {
    // Nur eine FEHLENDE Datei ist leer; eine kaputte darf der naechste Schreibvorgang nie ueberschreiben.
    if (e.code === 'ENOENT') return leer();
    throw new Error(`${path.basename(datei)} nicht lesbar: ${String(e.message).split('\n')[0]}`);
  }
}
function schreibeJson(datei, daten) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const temp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(daten, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, datei);
}

/**
 * Legt Befehle im Eingang ab, je Befehl eine Datei. Kennung aus Herkunft (Telegram-Nachricht bzw. KI-Frage) und Position:
 * dieselbe Nachricht zweimal (Abholer-Neustart) ergibt keinen zweiten Eintrag - angelegt wird per link(), das bei einer
 * vorhandenen Datei scheitert. Ist der Befehl schon eingetragen und die Datei weg, faengt das Journal ihn ab.
 * @returns {{neu: number}}
 */
export function merkeAbhaken(privat, befehle, { herkunft, jetzt = new Date(), von = 'telegram' } = {}) {
  if (!herkunft || !/^[A-Za-z0-9_-]{1,80}$/.test(herkunft)) throw new Error('Herkunft fehlt oder ist ungültig');
  for (const b of befehle) if (!AKTIONEN[b.aktion] || !Object.hasOwn(AKTIONEN, b.aktion) || !/^\d{4,6}$/.test(String(b.nummer))) throw new Error('Kein gültiger Abhak-Befehl');
  const ordner = abhakenEingangPfad(privat);
  fs.mkdirSync(ordner, { recursive: true, mode: 0o700 });
  let neu = 0;
  befehle.forEach((b, pos) => {
    const id = `a-${herkunft}-${pos}`;
    const temp = path.join(ordner, `.${id}.${process.pid}.tmp`);
    fs.writeFileSync(temp, `${JSON.stringify({ id, nummer: String(b.nummer), aktion: b.aktion, von, eingang: jetzt.toISOString(), pos }, null, 2)}\n`, { mode: 0o600 });
    try { fs.linkSync(temp, path.join(ordner, `${id}.json`)); neu += 1; } catch (e) { if (e.code !== 'EEXIST') throw e; } finally { fs.rmSync(temp, { force: true }); }
  });
  return { neu };
}

/**
 * Reihenfolge: Eingangszeit, dann Herkunft (Nachricht), dann Position NUMERISCH - sonst liefe bei elf Befehlen in einer
 * Nachricht Position 10 vor 2 („Haken weg“ vor „abhaken“; Codex-Review #2830 Runde 2).
 */
const herkunftVon = id => String(id).replace(/-\d+$/, '');
const positionVon = b => (Number.isInteger(b.pos) ? b.pos : Number(String(b.id).match(/-(\d+)$/)?.[1] ?? 0));
const reihenfolge = (a, b) => String(a.eingang).localeCompare(String(b.eingang)) || herkunftVon(a.id).localeCompare(herkunftVon(b.id)) || positionVon(a) - positionVon(b);

/** Eingang lesen, aelteste zuerst. Eine unlesbare Datei wird als Fehler zurueckgegeben, nie still uebergangen. */
function leseEingang(privat) {
  const ordner = abhakenEingangPfad(privat);
  let namen;
  try { namen = fs.readdirSync(ordner).filter(n => n.endsWith('.json') && !n.startsWith('.')); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  return namen.map((n) => {
    const datei = path.join(ordner, n);
    try {
      const b = JSON.parse(fs.readFileSync(datei, 'utf8'));
      if (`${b?.id}.json` !== n) throw new Error('Kennung passt nicht');
      return { ...b, datei };
    } catch (e) {
      if (e.code === 'ENOENT') return null; // gerade entfernt
      return { id: n.slice(0, -5), datei, kaputt: true, eingang: '' };
    }
  }).filter(Boolean).sort(reihenfolge);
}

/** Kurze Bestaetigung nach dem Ablegen (noch nicht gebucht). */
export const abhakenQuittung = befehle => `${befehle.map(b => `#${b.nummer} ${AKTIONEN[b.aktion].kurz}`).join(', ')}: angenommen – das Control Center trägt es gleich ein und meldet das Ergebnis.`;

/**
 * Arbeitet neue Befehle ab (Dashboard-Dienst). Jeder Befehl hoechstens einmal; ein Fehler wird gemeldet, nie wiederholt.
 * Doppelt ausgefuehrt waere harmlos (gleicher Schritt bzw. Haken aendert nichts), deshalb gibt es kein „laeuft“.
 * @param {object} p
 * @param {object[]} p.auftraege    Bestellungen aus dem Bestellmodell (name „#1285“, id)
 * @param {Function} p.setzeSchritt async ({orderId, schritt, notiz}) -> {positionen}; wirft bei Ablehnung (Regeln wie im Control Center)
 * @param {Function} p.setzeHaken   ({orderId, erledigt}) -> beliebig; wirft bei Fehler
 * @returns {Promise<{ergebnisse: {id, nummer, ok, text}[]}>}
 */
export async function verarbeiteAbhaken({ privat, jetzt = new Date(), auftraege = [], setzeSchritt, setzeHaken }) {
  const eingang = leseEingang(privat);
  const journal = leseJson(abhakenJournalPfad(privat), () => ({ version: 1, befehle: {} }));
  if (journal?.version !== 1 || typeof journal.befehle !== 'object') throw new Error('abhaken-journal.json: Aufbau ungültig');
  const ergebnisse = [];
  for (const b of eingang) {
    if (journal.befehle[b.id]) { fs.rmSync(b.datei, { force: true }); continue; }
    const kopf = b.kaputt ? '#?' : `#${b.nummer}`;
    const auftrag = auftraege.find(a => String(a.name ?? '').replace(/^#/, '') === String(b.nummer));
    const a = Object.hasOwn(AKTIONEN, String(b.aktion ?? '')) ? AKTIONEN[b.aktion] : null;
    let ok = false;
    let text;
    if (b.kaputt) text = 'Ein Abhak-Befehl war nicht lesbar – nichts geändert. Bitte noch einmal schicken.';
    else if (!auftrag) text = `${kopf}: Bestellung nicht gefunden (nur Shop-Bestellungen der letzten Zeit) – nichts geändert.`;
    else if (!a) text = `${kopf}: unbekannter Befehl – nichts geändert.`;
    else {
      try {
        if (a.schritt) {
          // eslint-disable-next-line no-await-in-loop -- nacheinander: dieselbe Bestellung nie gleichzeitig.
          const r = await setzeSchritt({ orderId: auftrag.id, schritt: a.schritt, notiz: 'per Telegram' });
          ok = true;
          text = Number(r?.positionen) === 0 && ['bestellt', 'geliefert'].includes(a.schritt) ? `${kopf}: war schon so – nichts geändert.` : `${kopf}: ${a.text}.`;
        } else {
          // eslint-disable-next-line no-await-in-loop
          await setzeHaken({ orderId: auftrag.id, erledigt: a.haken });
          ok = true;
          text = `${kopf}: ${a.text}.`;
        }
      } catch (e) {
        text = `${kopf}: nicht geändert – ${String(e?.message || e).split('\n')[0].slice(0, 180)}`;
      }
    }
    journal.befehle[b.id] = { ok, am: jetzt.toISOString(), nummer: b.nummer ?? null, aktion: b.aktion ?? null, text, gemeldet: false };
    // Nach jedem Befehl sichern: ein Abbruch spaeter fasst diesen nie ein zweites Mal an. Erst danach die Datei entfernen.
    schreibeJson(abhakenJournalPfad(privat), journal);
    fs.rmSync(b.datei, { force: true });
    ergebnisse.push({ id: b.id, nummer: b.nummer, ok, text });
  }
  // Aufraeumen: gemeldete Eintraege nach 30 Tagen vergessen (so lange faengt das Journal doppelte Zustellungen ab).
  const grenze = jetzt.getTime() - 30 * 86_400_000;
  let geaendert = false;
  for (const [id, e] of Object.entries(journal.befehle)) if (e.gemeldet !== false && Date.parse(e.am) < grenze) { delete journal.befehle[id]; geaendert = true; }
  if (geaendert) schreibeJson(abhakenJournalPfad(privat), journal);
  return { ergebnisse };
}

/** Noch nicht zugestellte Rueckmeldungen (auch aus frueheren Laeufen, etwa bei Telegram-Ausfall), aelteste zuerst. */
export function offeneRueckmeldungen(privat) {
  const journal = leseJson(abhakenJournalPfad(privat), () => ({ version: 1, befehle: {} }));
  return Object.entries(journal?.befehle || {}).filter(([, e]) => e.gemeldet === false)
    .map(([id, e]) => ({ id, ok: e.ok, text: e.text, am: e.am })).sort((a, b) => String(a.am).localeCompare(String(b.am)));
}

/** Nach erfolgreicher Zustellung: Rueckmeldungen als gemeldet vermerken (nur der Dashboard-Dienst). */
export function markiereGemeldet(privat, ids, jetzt = new Date()) {
  const datei = abhakenJournalPfad(privat);
  const journal = leseJson(datei, () => ({ version: 1, befehle: {} }));
  if (journal?.version !== 1 || typeof journal.befehle !== 'object') throw new Error('abhaken-journal.json: Aufbau ungültig');
  let n = 0;
  for (const id of ids) if (journal.befehle[id]?.gemeldet === false) { journal.befehle[id].gemeldet = jetzt.toISOString(); n += 1; }
  if (n) schreibeJson(datei, journal);
  return n;
}

/** Rueckmeldung an Telegram; leer, wenn nichts passiert ist. */
export const abhakenRueckmeldung = ergebnisse => (ergebnisse.length ? `Control Center:\n${ergebnisse.map(e => `${e.ok ? '✓' : '✗'} ${e.text}`).join('\n')}` : '');
