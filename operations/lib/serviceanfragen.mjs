/**
 * Ablage der Service-Anfragen (Verlegeservice, Treppe, Aufmass) - Kunden,
 * Reiter "Service-Anfragen" im Control Center.
 *
 * Rein lokal unter $TP_PRIVAT_DIR/serviceanfragen.json (Namen, Telefonnummern),
 * nie im Repository. Zwei Schreiber (Dashboard-Dienst und Postfach-Abgleich):
 * anlegen() und aendern() laufen unter der Dateisperre (dateisperre.mjs).
 * Gleiche Bauart wie rueckrufe.mjs: atomares Schreiben,
 * nur eine FEHLENDE Datei gilt als leer - eine beschaedigte wirft, sonst
 * schriebe der naechste Klick eine Datei mit genau einem Eintrag.
 * Gesichert von `npm run daten:sichern` (SICHERUNGSPFADE).
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pruefeFelder, GRENZEN, STATUS_LABEL, ServiceanfrageFehler } from '../../docs/ai-dashboard/lib/serviceanfragen.mjs';
import { mitDateisperre } from './dateisperre.mjs';

export { ServiceanfrageFehler };

/** Ein anderer Vorgang schreibt gerade. Bewusst kein ServiceanfrageFehler: der Postfach-Abgleich merkt sich
 * Eingabefehler als "geprueft" - eine Anfrage ginge verloren, statt beim naechsten Lauf angelegt zu werden. */
export class ServiceanfragenGesperrt extends Error {}
/** Der Dialog ist aelter als der Stand: ein Kollege hat dasselbe Feld inzwischen geaendert. Antwort 409 wie bei der Sperre. */
export class ServiceanfrageUeberholt extends ServiceanfragenGesperrt {}
const allein = (datei, arbeit) => mitDateisperre(datei, arbeit, () => new ServiceanfragenGesperrt('Die Service-Anfragen werden gerade geschrieben – bitte gleich noch einmal versuchen.'));

const VERLAUF_MAX = 30;
const FELD_LABEL = { datum: 'Datum', status: 'Status', leistung: 'Leistung', quelle: 'Quelle', name: 'Name', telefon: 'Telefon', email: 'E-Mail', plz: 'PLZ', herkunft: 'Herkunft', naechsterSchritt: 'Nächster Schritt', notiz: 'Notiz' };

export function serviceanfragenPfad(privatDir) {
  return path.join(privatDir || process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse'), 'serviceanfragen.json');
}

export function leseAlle(datei) {
  let roh;
  try {
    roh = fs.readFileSync(datei, 'utf8');
  } catch (e) {
    if (e?.code === 'ENOENT') return [];
    throw new Error(`${path.basename(datei)} ist nicht lesbar (${e?.code || e?.message}) – bitte aus der Sicherung holen`);
  }
  if (!roh.trim()) return [];
  let daten;
  try { daten = JSON.parse(roh); } catch {
    throw new Error(`${path.basename(datei)} ist beschädigt – bitte aus der Sicherung holen`);
  }
  return Array.isArray(daten?.eintraege) ? daten.eintraege : [];
}

function schreibeAlle(datei, eintraege) {
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  const tmp = `${datei}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, eintraege }, null, 2));
  fs.renameSync(tmp, datei);
}

function naechsteId(eintraege) {
  const hoechste = eintraege.reduce((max, e) => Math.max(max, Number(/^S-(\d+)$/.exec(e.id)?.[1] || 0)), 0);
  return `S-${String(hoechste + 1).padStart(3, '0')}`;
}

/**
 * Legt eine Anfrage an. Mit `mailId` (Gmail-Nachricht) wird dieselbe Mail
 * nur einmal uebernommen - ein spaeterer automatischer Abgleich kann also
 * gefahrlos mehrfach laufen.
 */
export function anlegen(datei, roh, { actor, jetzt = new Date() } = {}) {
  if (!actor) throw new ServiceanfrageFehler('actor ist Pflicht');
  const felder = pruefeFelder(roh);
  return allein(datei, () => {
    const alle = leseAlle(datei);
    if (felder.mailId) {
      const schon = alle.find(e => e.mailId === felder.mailId);
      if (schon) return { eintrag: schon, doppelt: true };
    }
    const zeit = jetzt.toISOString();
    const eintrag = {
      id: naechsteId(alle), ...felder,
      erstelltAm: zeit, erstelltVon: actor, aktualisiertAm: zeit, aktualisiertVon: actor,
      verlauf: [{ wann: zeit, wer: actor, was: `angelegt (${STATUS_LABEL[felder.status]})` }],
    };
    alle.push(eintrag);
    schreibeAlle(datei, alle);
    return { eintrag, doppelt: false };
  });
}

/**
 * Aendert die mitgeschickten Felder; ein Statuswechsel landet im Verlauf. `nurBei`: nur, wenn der Status noch dieser ist -
 * sonst null und keine Aenderung (Abgleiche, die zwischen Lesen und Schreiben auf ein Postfach warten).
 * `roh.vorher` (aus dem Bearbeiten-Dialog): Werte beim Oeffnen. Hat inzwischen jemand eines der geaenderten Felder
 * anders gesetzt, wird nichts geschrieben, statt seinen Eintrag zu ueberschreiben.
 */
export function aendern(datei, id, roh, { actor, jetzt = new Date(), nurBei = null } = {}) {
  if (!actor) throw new ServiceanfrageFehler('actor ist Pflicht');
  const felder = pruefeFelder(roh, { teil: true });
  delete felder.mailId;
  return allein(datei, () => {
    const alle = leseAlle(datei);
    const i = alle.findIndex(e => e.id === id);
    if (i < 0) throw new ServiceanfrageFehler(`Anfrage ${id || '(ohne Nummer)'} gibt es nicht`);
    const bisher = alle[i];
    if (nurBei && bisher.status !== nurBei) return null;
    const gleich = (a, b) => String(a ?? '').trim() === String(b ?? '').trim();
    const vorher = roh?.vorher && typeof roh.vorher === 'object' ? roh.vorher : {};
    const fremd = Object.keys(felder).filter(k => Object.hasOwn(vorher, k) && !gleich(bisher[k], vorher[k]) && !gleich(bisher[k], felder[k]));
    if (fremd.length) {
      throw new ServiceanfrageUeberholt(`${fremd.map(k => FELD_LABEL[k] || k).join(', ')} inzwischen geändert (zuletzt ${bisher.aktualisiertVon || 'jemand'}) – bitte eigenen Text kopieren und die Anfrage neu öffnen.`);
    }
    const neu = { ...bisher, ...felder };
    if (!neu.name && !neu.telefon && !neu.email) throw new ServiceanfrageFehler('Name, Telefon oder E-Mail – mindestens eins braucht es');
    const zeit = jetzt.toISOString();
    neu.aktualisiertAm = zeit;
    neu.aktualisiertVon = actor;
    if (felder.status && felder.status !== bisher.status) {
      neu.verlauf = [...(bisher.verlauf || []), { wann: zeit, wer: actor, was: `${STATUS_LABEL[bisher.status]} → ${STATUS_LABEL[felder.status]}` }].slice(-VERLAUF_MAX);
    }
    alle[i] = neu;
    schreibeAlle(datei, alle);
    return neu;
  });
}

// --- Postfach-Abgleich ----------------------------------------------------------

/**
 * Anfragen desselben Kunden: gleiche E-Mail oder Telefonnummer innerhalb von 7 Tagen. Das allein heisst nicht
 * "schon erfasst": bis 2026-12-31 fiel damit jede zweite Anfrage weg, auch zu einer anderen Leistung.
 */
export function aehnlicheAnfragen(alle, felder) {
  const mail = String(felder.email || '').trim().toLowerCase();
  const tel = String(felder.telefon || '').replace(/\D/g, '');
  const tag = d => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
  return alle.filter(e => {
    if (Math.abs(tag(e.datum) - tag(felder.datum)) > 7) return false;
    if (mail && String(e.email || '').trim().toLowerCase() === mail) return true;
    return tel.length >= 6 && String(e.telefon || '').replace(/\D/g, '') === tel;
  });
}

const eineZeile = s => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const KONTAKT = ['name', 'telefon', 'email', 'plz'];

/** Fingerabdruck des Inhalts einer Formular-Mail: dieselbe Nachricht, zweimal zugestellt, hat denselben. */
export function mailAbdruck(felder) {
  return createHash('sha256').update(JSON.stringify([...KONTAKT, 'leistung', 'herkunft', 'notiz'].map(k => eineZeile(felder[k])))).digest('hex').slice(0, 32);
}

/**
 * Ist die Mail dieselbe Nachricht wie eine schon erfasste? Ueber den Fingerabdruck der gemerkten Mails; aeltere
 * Eintraege haben keinen, dort zaehlt, ob ihre Notiz den ganzen Text schon enthaelt und keine Kontaktangabe neu ist.
 * Eine bearbeitete Anfrage deckt nur denselben Tag ab: fragt der Kunde spaeter gleichlautend noch einmal, wartet er.
 */
export function schonErfasst(kandidaten, felder, geprueft = {}) {
  const abdruck = mailAbdruck(felder);
  return kandidaten.find(e => {
    if (e.status !== 'neu' && e.datum !== felder.datum) return false;
    if ([e.mailId, ...(e.weitereMailIds || [])].some(id => id && geprueft[id]?.abdruck === abdruck)) return true;
    return e.leistung === felder.leistung && eineZeile(e.herkunft) === eineZeile(felder.herkunft) && eineZeile(e.notiz).includes(eineZeile(felder.notiz))
      && KONTAKT.every(k => !felder[k] || eineZeile(e[k]) === eineZeile(felder[k]));
  }) || null;
}

/**
 * Weitere Nachricht desselben Kunden zur selben, noch unbearbeiteten Anfrage: Text an die Notiz, fehlende
 * Kontaktangaben nachtragen. Null (nichts geschrieben), wenn die Anfrage nicht mehr "neu" ist oder der Text
 * nicht mehr ganz in die Notiz passt - der Aufrufer legt dann eine eigene Anfrage an.
 */
export function mailErgaenzen(datei, id, felder, { actor, jetzt = new Date() } = {}) {
  if (!actor) throw new ServiceanfrageFehler('actor ist Pflicht');
  return allein(datei, () => {
    const alle = leseAlle(datei);
    const i = alle.findIndex(e => e.id === id);
    if (i < 0 || alle[i].status !== 'neu') return null;
    const bisher = alle[i];
    const neu = { ...bisher };
    const abweichend = [];
    for (const k of KONTAKT) {
      if (!felder[k]) continue;
      if (!bisher[k]) neu[k] = felder[k];
      else if (eineZeile(bisher[k]) !== eineZeile(felder[k])) abweichend.push(`${FELD_LABEL[k]}: ${felder[k]}`);
    }
    neu.notiz = [bisher.notiz, `Weitere Nachricht vom ${felder.datum}${felder.herkunft ? ` (${felder.herkunft})` : ''}:`, ...abweichend, felder.notiz].filter(Boolean).join('\n');
    if (neu.notiz.length > GRENZEN.notiz) return null;
    const zeit = jetzt.toISOString();
    Object.assign(neu, { aktualisiertAm: zeit, aktualisiertVon: actor, weitereMailIds: [...(bisher.weitereMailIds || []), felder.mailId],
      verlauf: [...(bisher.verlauf || []), { wann: zeit, wer: actor, was: 'weitere Nachricht des Kunden ergänzt' }].slice(-VERLAUF_MAX) });
    alle[i] = neu;
    schreibeAlle(datei, alle);
    return neu;
  });
}

/**
 * Gepruefte Mails ($TP_PRIVAT_DIR/serviceanfragen-postfach.json): schreibt nur
 * der Abgleich (operations/scripts/serviceanfragen.mjs), damit eine einmal
 * uebersprungene Mail (Musteranfrage, kein Service) nicht bei jedem Lauf neu
 * geholt wird. Angelegte Anfragen tragen ihre mailId selbst.
 */
export function postfachPfad(privatDir) {
  return path.join(path.dirname(serviceanfragenPfad(privatDir)), 'serviceanfragen-postfach.json');
}

export function leseGeprueft(datei) {
  let roh;
  try { roh = fs.readFileSync(datei, 'utf8'); } catch (e) {
    if (e?.code === 'ENOENT') return {};
    throw new Error(`${path.basename(datei)} ist nicht lesbar (${e?.code || e?.message})`);
  }
  if (!roh.trim()) return {};
  try { return JSON.parse(roh).geprueft || {}; } catch {
    throw new Error(`${path.basename(datei)} ist beschädigt – bitte aus der Sicherung holen`);
  }
}

export function schreibeGeprueft(datei, geprueft) {
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  const tmp = `${datei}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, geprueft }, null, 2));
  fs.renameSync(tmp, datei);
}
