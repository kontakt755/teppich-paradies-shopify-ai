/**
 * Ladenpost, schreibender Teil: Mail senden, in einen Ordner legen, gelesen markieren. Laeuft nur auf den Klick
 * eines Menschen (scripts/ladenpost-api.mjs). Wie beim Lesen kommt nur durch, was in ERLAUBT steht: es gibt kein
 * allgemeines EXPUNGE und kein endgueltiges Loeschen, "loeschen" heisst in den Papierkorb legen.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ImapFehler, imapText, pruefe } from './imap-lesen.mjs';
import { adresse, baueNachricht, sendeMail } from './smtp.mjs';
import { angemeldet, idBauen, idLesen, mitLadenpost } from './ladenpost.mjs';
import { schreibeJson } from './ladenpost-vorgaenge.mjs';

const ERLAUBT = [
  /^LOGIN "/, /^CAPABILITY$/, /^SELECT "(?:[^"\\]|\\.)*"$/, /^UID SEARCH UID \d+$/,
  /^UID STORE \d+ [+-]FLAGS \(\\Seen\)$/, /^UID STORE \d+ \+FLAGS \(\\(?:Answered|Deleted)\)$/,
  /^UID (?:MOVE|COPY) \d+ "(?:[^"\\]|\\.)*"$/, /^UID EXPUNGE \d+$/, /^APPEND "(?:[^"\\]|\\.)*" \(\\Seen\)$/,
];
export const schreibErlaubt = b => ERLAUBT.some(r => r.test(b));

const mitSchreiben = (zugang, arbeit, o) => angemeldet(zugang, 90_000, schreibErlaubt, arbeit, o);

/** Ordner zum Schreiben oeffnen und pruefen, dass die Kennung noch dieselbe Mail meint. */
async function waehle(befehl, id) {
  const { ordner, gueltig, uid } = idLesen(id);
  const a = pruefe(await befehl(`SELECT ${imapText(ordner)}`), 'SELECT');
  const da = a.zeilen.some(z => z.includes(`[UIDVALIDITY ${gueltig}]`))
    && pruefe(await befehl(`UID SEARCH UID ${uid}`), 'SEARCH').zeilen.some(z => new RegExp(`^\\* SEARCH .*\\b${uid}\\b`).test(z));
  if (!da) throw new ImapFehler('Diese Mail liegt nicht mehr hier.');
  return uid;
}

export const markiereGelesen = (zugang, { id, gelesen }, o) => mitSchreiben(zugang, async befehl => {
  pruefe(await befehl(`UID STORE ${await waehle(befehl, id)} ${gelesen ? '+' : '-'}FLAGS (\\Seen)`), 'STORE');
}, o);

/**
 * Verschiebt genau eine Mail. `ziel` ist der Schluessel aus der Ordnerliste und muss auf dem Server stehen.
 * `vorher(art)`: laeuft mit der frisch geholten Art des Zielordners, unmittelbar vor dem Verschieben; wirft er, bleibt
 * die Mail liegen. `id` und `von` (neue Kennung, alter Ordner) stehen nur da, wenn der Server die neue Nummer selbst nennt
 * (COPYUID): nur dann laesst sich genau diese Mail zuruecklegen, geraten wird nie.
 */
export async function verschiebe(zugang, { id, ziel, vorher = null }, o) {
  const roh = Buffer.from(String(ziel || ''), 'base64url').toString('utf8');
  const box = (await mitLadenpost(zugang, s => s.ordner(), o)).find(b => b.roh === roh);
  if (!box) throw new ImapFehler('Diesen Ordner gibt es nicht mehr.');
  if (idLesen(id).ordner === roh) return { nach: box.name, art: box.art };
  await vorher?.(box.art);
  const neu = a => /\[COPYUID (\d+) \d+ (\d+)\]/i.exec([a.text, ...a.zeilen].join('\n'));
  const m = await mitSchreiben(zugang, async befehl => {
    const kann = pruefe(await befehl('CAPABILITY'), 'CAPABILITY').zeilen.join(' ');
    if (!/\b(?:MOVE|UIDPLUS)\b/i.test(kann)) throw new ImapFehler('IMAP: kein gezieltes Verschieben');
    const uid = await waehle(befehl, id);
    if (/\bMOVE\b/i.test(kann)) return neu(pruefe(await befehl(`UID MOVE ${uid} ${imapText(roh)}`), 'MOVE'));
    const kopie = pruefe(await befehl(`UID COPY ${uid} ${imapText(roh)}`), 'COPY');
    pruefe(await befehl(`UID STORE ${uid} +FLAGS (\\Deleted)`), 'STORE');
    // Nur genau diese Mail entfernen, nie ein allgemeines EXPUNGE.
    pruefe(await befehl(`UID EXPUNGE ${uid}`), 'EXPUNGE');
    return neu(kopie);
  }, o);
  return { nach: box.name, art: box.art, ...(m ? { id: idBauen(roh, m[1], m[2]), von: Buffer.from(idLesen(id).ordner).toString('base64url') } : {}) };
}

/**
 * "a@x.de; Muster, Anna <b@y.de>" -> Liste. Kommas im Namen trennen nicht (Outlook schreibt "Nachname, Vorname");
 * eine ungueltige Adresse wirft, statt still wegzufallen.
 */
export function adressListe(wert) {
  const roh = String(wert ?? '').replace(/"[^"]*"/g, ' ').split(/[,;]/).map(s => s.trim()).filter(Boolean);
  const teile = roh.filter((s, i) => s.includes('@') || !/^[^<]+<[^<>@]+@[^<>]+>$/.test(roh[i + 1] || ''))
    .map(s => /<([^<>]+)>$/.exec(s)?.[1] || s).map(s => s.replace(/^'+|'+$/g, '').replace(/^mailto:/i, '').replace(/\.+$/, ''));
  for (const t of teile) if (!adresse(t) || !/^[\x21-\x7e]+$/.test(t)) throw new ImapFehler(`Diese Adresse stimmt nicht: ${t.slice(0, 80)}`);
  return [...new Map(teile.map(t => [t.toLowerCase(), t])).values()];
}

/** Dateiname, den jeder Mailserver annimmt; die Endung bleibt. */
export function dateiName(name) {
  const s = String(name || 'anhang').replace(/[äöüÄÖÜß]/g, c => ({ ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss' }[c])).normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '') || 'anhang';
  const punkt = s.lastIndexOf('.');
  const endung = punkt > 0 && s.length - punkt <= 10 ? s.slice(punkt) : '';
  return s.slice(0, s.length - endung.length).slice(0, 90) + endung;
}

// Eine angehaengte Mail (message/rfc822) darf nicht base64 verschickt werden; als gewoehnliche .eml-Datei kommt sie ueberall an.
const dateiTyp = typ => (/^(?!message\/|multipart\/)[a-z]+\/[a-z0-9.+-]+$/i.test(typ || '') ? typ : 'application/octet-stream');

const smtpZugang = z => ({ host: z.host.replace(/^imap\./, 'smtp.'), port: 465, sicherheit: 'tls', benutzer: z.benutzer, passwort: z.passwort });

/**
 * Sendet eine Mail und legt sie unter "Gesendet" ab. Wirft nur, solange sie sicher NICHT raus ist oder der Ausgang
 * unklar ist (SmtpFehler mit unklar: true); was danach schiefgeht, steht als hinweis im Ergebnis.
 */
export async function sendeLadenmail(zugang, { an, kopie = [], betreff, text, anhaenge = [], antwortAuf = null, inReplyTo = null, references = [] }, { versenden = sendeMail, ...o } = {}) {
  const mail = { von: { name: 'Teppich Paradies', adresse: zugang.benutzer }, an, cc: kopie, betreff, text, anhaenge: anhaenge.map(a => ({ ...a, name: dateiName(a.typ === 'message/rfc822' && !/\.eml$/i.test(a.name) ? `${a.name}.eml` : a.name), typ: dateiTyp(a.typ) })), inReplyTo, references };
  const nachricht = baueNachricht(mail);
  const box = (await mitLadenpost(zugang, s => s.ordner(), o)).find(b => b.art === 'gesendet');
  await versenden(smtpZugang(zugang), { ...mail, bcc: kopie, messageId: nachricht.messageId });
  let hinweis = null;
  try {
    let abgelegt = false;
    await mitSchreiben(zugang, async befehl => {
      if (box) try { pruefe(await befehl(`APPEND ${imapText(box.roh)} (\\Seen)`, Buffer.from(nachricht.daten)), 'APPEND'); abgelegt = true; } catch { /* "Beantwortet" trotzdem setzen */ }
      // Auch ohne Ablage: sonst saehe der naechste Platz die Mail als unbeantwortet und schickte eine zweite Antwort.
      if (antwortAuf) pruefe(await befehl(`UID STORE ${await waehle(befehl, antwortAuf)} +FLAGS (\\Answered)`), 'STORE');
    }, o);
    if (!abgelegt) throw new Error('Ablage fehlt');
  } catch { hinweis = 'Die Mail ist raus. Nur die Ablage unter „Gesendet“ oder die Markierung „Beantwortet“ hat nicht geklappt. Bitte nicht noch einmal senden.'; }
  return { messageId: nachricht.messageId, hinweis };
}

/**
 * Sorgt dafuer, dass ein Klick auf "Senden" hoechstens eine Mail ausloest, auch bei Doppelklick, Neuladen oder
 * Neustart mittendrin. Datei: { "<sendeId>": { stand: 'laeuft'|'gesendet'|'unklar', am, pruef?, hinweis? } }, ohne Inhalte.
 * `pruef` ist die Pruefsumme der Mail: so faellt auf, wenn nach einer verlorenen Antwort eine geaenderte Fassung kommt.
 */
export async function sendeEinmal(file, sendeId, arbeit, { jetzt = new Date(), pruef = null } = {}) {
  if (!/^[A-Za-z0-9-]{16,64}$/.test(String(sendeId || ''))) throw new ImapFehler('Diese Mail hat keine gültige Sendekennung. Bitte die Seite neu laden.');
  const lies = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e?.code === 'ENOENT') return {}; throw new Error(`${path.basename(file)} ist nicht lesbar oder beschädigt – bitte aus der Sicherung holen`); } };
  const setze = wert => {
    const alle = lies();
    if (wert) alle[sendeId] = wert; else delete alle[sendeId];
    schreibeJson(file, Object.fromEntries(Object.entries(alle).slice(-500)));
  };
  const alt = lies()[sendeId];
  if (alt?.stand === 'gesendet') return { schon: true, anders: (alt.pruef || null) !== pruef, hinweis: alt.hinweis || null };
  if (alt) throw Object.assign(new Error('unklar'), { unklar: true });
  setze({ stand: 'laeuft', am: jetzt.toISOString() });
  let r;
  try { r = await arbeit(); } catch (e) {
    // Nur eine eindeutige Ablehnung gibt die Kennung wieder frei.
    setze(e?.unklar ? { stand: 'unklar', am: jetzt.toISOString() } : null);
    throw e;
  }
  // Ab hier ist die Mail raus. Scheitert das Speichern, bleibt die Kennung auf "laeuft" und damit gesperrt.
  try { setze({ stand: 'gesendet', am: jetzt.toISOString(), pruef: pruef || undefined, hinweis: r.hinweis || undefined }); } catch {
    return { ...r, hinweis: r.hinweis || 'Die Mail ist raus. Nur das Protokoll am Mac konnte nicht gespeichert werden. Bitte nicht noch einmal senden.' };
  }
  return r;
}
