#!/usr/bin/env node
/**
 * WhatsApp-Dolmetscher als Mac-Dienst (Benutzer 08.12.2026). Logik: operations/lib/whatsapp-dolmetscher.mjs.
 *
 * Holt alle paar Sekunden die Webhooks beim Worker tp-whatsapp-eingang ab (operations/whatsapp-eingang/), prueft die
 * Signatur selbst noch einmal und
 *   - schickt Auftraege der Verkaeufer ("<Rufname>, …") gekuerzt auf Deutsch und Tuerkisch an den Abholer,
 *     mit Bestaetigung an den Verkaeufer,
 *   - uebersetzt die Antwort des Abholers ins Deutsche und schickt sie dem Verkaeufer.
 * Alles andere bleibt unangetastet (kein Lesebestaetigen, keine Antwort). Fuer Kundennachrichten laeuft im selben Dienst
 * die zweite Schleife aus operations/lib/whatsapp-antworten.mjs (Entwurf + Telegram-Hinweis, kein Versand).
 *
 * Privat: $TP_PRIVAT_DIR/whatsapp/zugang.json (token, phoneNumberId, wabaId, appSecret, eingang: {url, schluessel}),
 * Rollen aus $TP_PRIVAT_DIR/lieferanten/stammdaten.json (absender.verkaeufer, absender.abholer, absender.dolmetscherTest),
 * Zustand whatsapp/dolmetscher.json, Protokoll whatsapp/dolmetscher-protokoll.jsonl.
 *
 *   node operations/scripts/whatsapp-dolmetscher.mjs                 # Dienst (Dauerschleife)
 *   node operations/scripts/whatsapp-dolmetscher.mjs --einmal        # ein Abruf
 *   node operations/scripts/whatsapp-dolmetscher.mjs --probe "<Rufname>, …"   # nur uebersetzen, nichts senden
 *   node operations/scripts/whatsapp-dolmetscher.mjs --vorlagen-einreichen | --vorlagen-status
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as schlafe } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { leseZugang, sendeText, sendeVorlage, reicheVorlageEin, vorlagenStatus } from '../lib/whatsapp-api.mjs';
import {
  signaturGueltig, nachrichtenAus, rollenAus, einordnen, uebersetze, auftragstext, textAnAbholer, vorlageAuftragParams, VORLAGE_SPRACHE,
  textAnVerkaeufer, vorlageAntwortParams, hinweisAnVerkaeufer, VORLAGEN, VORLAGE_AUFTRAG, VORLAGE_ANTWORT,
  leererZustand, aufraeumen, fensterOffen,
} from '../lib/whatsapp-dolmetscher.mjs';
import { mitteilung } from '../lib/mac-mitteilung.mjs';
import { schleife as antwortSchleife } from '../lib/whatsapp-antworten.mjs';
import { leseAusgang, postausgangPfad, HOECHSTALTER_MS as POST_HOECHSTALTER_MS } from '../lib/dolmetscher-postausgang.mjs';

export const privatDir = (env = process.env) => env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
export const zustandPfad = privat => path.join(privat, 'whatsapp', 'dolmetscher.json');
export const protokollPfad = privat => path.join(privat, 'whatsapp', 'dolmetscher-protokoll.jsonl');
const stammdatenPfad = privat => path.join(privat, 'lieferanten', 'stammdaten.json');
/** Aeltere Nachrichten (Rueckstau nach Ausfall oder Neustart) gehen nie raus - ein alter Auftrag kann laengst erledigt sein. */
export const HOECHSTALTER_MS = 15 * 60_000;

/** Nur eine FEHLENDE Datei ist leer; kaputtes JSON bricht ab (sonst ginge Doppeltes raus). */
export function leseZustand(file) {
  try { return { ...leererZustand(), ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch (e) { if (e.code === 'ENOENT') return leererZustand(); throw e; }
}
function schreibeZustand(file, z) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(z, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}
function protokolliere(privat, eintrag) {
  fs.mkdirSync(path.join(privat, 'whatsapp'), { recursive: true, mode: 0o700 });
  fs.appendFileSync(protokollPfad(privat), JSON.stringify({ zeit: new Date().toISOString(), ...eintrag }) + '\n', { mode: 0o600 });
}

/**
 * Freier Text, wenn das 24-Stunden-Fenster offen ist; sonst (oder bei Meta-Fehler 131047) die Vorlage.
 * Rueckgabe {ok, id, weg:'text'|'vorlage', fehler}.
 */
export async function sendeMitFenster({ zugang, zustand, an, text, vorlage, sprache = 'de', params, jetzt = Date.now(), fetchFn = fetch }) {
  if (fensterOffen(zustand, an, jetzt)) {
    const r = await sendeText({ zugang, an, text, fetchFn });
    if (r.ok || r.code !== 131047) return { ...r, weg: 'text' };
  }
  const r = await sendeVorlage({ zugang, an, name: vorlage, params, sprache, fetchFn });
  return { ...r, weg: 'vorlage' };
}

/**
 * Einen Auftrag uebersetzen und an den Abholer schicken. Gemeinsamer Weg fuer WhatsApp-Auftraege der Verkaeufer und fuer
 * Nachrichten aus dem Control Center (postId gesetzt). Bei Nachrichten aus dem Control Center bekommt der Verkaeufer keine
 * WhatsApp-Bestaetigung: Zustellung und Fehler stehen dort im Verlauf. Die Antwort des Abholers geht trotzdem an seine Nummer.
 */
async function sendeAuftrag({ verkaeufer, text, nachricht, postId = null }, { zugang, zustand, rollen, uebersetzen, fetchFn, jetzt }) {
  const abholerName = rollen.rufname;
  const meldeVerkaeufer = !postId;
  const kennung = postId ? { postId } : {};
  if (!rollen.abholer) return { art: 'auftrag', ok: false, von: verkaeufer.name, fehler: ['Abholer ohne WhatsApp-Nummer in den Stammdaten'], nachricht, ...kennung };
  const u = await uebersetzen('auftrag', text, { jetzt: new Date(jetzt), name: abholerName });
  if (!u.ok) {
    if (meldeVerkaeufer) await sendeText({ zugang, an: verkaeufer.nummer, text: hinweisAnVerkaeufer('auftrag-gestoert', abholerName), fetchFn });
    return { art: 'auftrag', ok: false, von: verkaeufer.name, fehler: u.fehler, original: text, nachricht, ...kennung };
  }
  const daten = { abholerName, verkaeufer: verkaeufer.name, de: u.de, tr: u.tr };
  const s = await sendeMitFenster({ zugang, zustand, an: rollen.abholer.nummer, text: textAnAbholer(daten), vorlage: VORLAGE_AUFTRAG, sprache: VORLAGE_SPRACHE[VORLAGE_AUFTRAG], params: vorlageAuftragParams(daten), jetzt, fetchFn });
  if (s.ok) {
    zustand.auftraege.push({ nachricht, verkaeufer: verkaeufer.name, verkaeuferNummer: verkaeufer.nummer, abholer: rollen.abholer.nummer, gesendetId: s.id, zeit: jetzt, ...kennung });
    if (meldeVerkaeufer) await sendeText({ zugang, an: verkaeufer.nummer, text: `An ${abholerName} gesendet (auf Türkisch):\n\n${textAnAbholer(daten)}\n\nAuf Deutsch: ${u.de}`, fetchFn });
  } else if (meldeVerkaeufer) {
    await sendeText({ zugang, an: verkaeufer.nummer, text: `Nachricht an ${abholerName} ging NICHT raus (${s.fehler}). Bitte direkt schreiben.`, fetchFn });
  }
  return { art: 'auftrag', ok: s.ok, von: verkaeufer.name, ki: u.ki, weg: s.weg, gesendetId: s.id || null, fehler: s.ok ? u.fehler : [...u.fehler, s.fehler], original: text, de: u.de, tr: u.tr, nachricht, ...kennung };
}

/**
 * Eine eingehende Nachricht verarbeiten. Kern des Dienstes, ohne Dateien (Zustand wird veraendert, Protokoll ueber log).
 * @returns {Promise<object>} Protokolleintrag
 */
export async function verarbeite(n, { zugang, zustand, rollen, uebersetzen = uebersetze, fetchFn = fetch, jetzt = Date.now() }) {
  // Jede Nachricht der Positivliste oeffnet das Fenster fuer freie Texte an diese Nummer.
  zustand.fenster[n.von] = Math.max(zustand.fenster[n.von] || 0, n.zeit || jetzt);
  const e = einordnen(n, { rollen, auftraege: zustand.auftraege, jetzt });
  if (e.art === 'ignorieren') return { art: 'ignoriert', grund: e.grund, typ: n.typ, endung: n.von.slice(-3), nachricht: n.id };
  const abholerName = rollen.rufname;

  if (e.art === 'auftrag') return sendeAuftrag({ verkaeufer: e.verkaeufer, text: e.text, nachricht: n.id }, { zugang, zustand, rollen, uebersetzen, fetchFn, jetzt });

  // Antwort des Abholers
  const a = e.auftrag;
  const kennung = a.postId ? { postId: a.postId } : {};
  // Reaktion (z. B. Daumen): ohne KI eine knappe Zeile, nur im offenen Fenster - dafuer keine kostenpflichtige Vorlage.
  if (n.typ === 'reaction') {
    const text = `${abholerName} hat mit ${n.text} reagiert.`;
    if (!fensterOffen(zustand, a.verkaeuferNummer, jetzt)) return { art: 'antwort', ok: true, an: a.verkaeufer, typ: n.typ, weg: null, fehler: [], de: text, nachricht: n.id, ...kennung };
    const s = await sendeText({ zugang, an: a.verkaeuferNummer, text, fetchFn });
    return { art: 'antwort', ok: s.ok, an: a.verkaeufer, typ: n.typ, weg: 'text', fehler: s.ok ? [] : [s.fehler], de: text, nachricht: n.id, ...kennung };
  }
  if (n.typ !== 'text' || !String(n.text || '').trim()) {
    const s = await sendeMitFenster({ zugang, zustand, an: a.verkaeuferNummer, text: hinweisAnVerkaeufer('medien', abholerName), vorlage: VORLAGE_ANTWORT, params: vorlageAntwortParams({ abholerName, de: `(${n.typ}) bitte in der WhatsApp-Business-App ansehen` }), jetzt, fetchFn });
    return { art: 'antwort', ok: s.ok, an: a.verkaeufer, typ: n.typ, weg: s.weg, fehler: s.ok ? [] : [s.fehler], nachricht: n.id, ...(a.postId ? { postId: a.postId } : {}) };
  }
  const u = await uebersetzen('antwort', n.text, { jetzt: new Date(jetzt), name: abholerName });
  const text = u.ok ? textAnVerkaeufer({ abholerName, de: u.de, sprache: u.sprache, original: n.text }) : `${hinweisAnVerkaeufer('antwort-gestoert', abholerName)}\nOriginal: ${n.text}`;
  const s = await sendeMitFenster({ zugang, zustand, an: a.verkaeuferNummer, text, vorlage: VORLAGE_ANTWORT, params: vorlageAntwortParams({ abholerName, de: u.ok ? u.de : n.text }), jetzt, fetchFn });
  return { art: 'antwort', ok: s.ok && u.ok, an: a.verkaeufer, ki: u.ki, sprache: u.sprache, weg: s.weg, fehler: [...u.fehler, ...(s.ok ? [] : [s.fehler])], original: n.text, de: u.de || null, nachricht: n.id, ...(a.postId ? { postId: a.postId } : {}) };
}

/**
 * Eine Nachricht aus dem Postausgang (Control Center) verarbeiten: wie ein Auftrag eines Verkaeufers, nur dass der
 * Absender schon feststeht. Zu alte Nachrichten (Rueckstau nach Ausfall) gehen nie raus.
 * @returns {Promise<object>} Protokolleintrag mit postId
 */
export async function verarbeitePost(p, { zugang, zustand, rollen, uebersetzen = uebersetze, fetchFn = fetch, jetzt = Date.now() }) {
  const kennung = { postId: p.id, nachricht: `post:${p.id}` };
  if (jetzt - Date.parse(p.zeit) > POST_HOECHSTALTER_MS) {
    return { art: 'auftrag', ok: false, von: p.von, fehler: [`zu alt: älter als ${POST_HOECHSTALTER_MS / 60_000} min, nicht gesendet`], original: p.text, ...kennung };
  }
  const verkaeufer = rollen.verkaeufer.find(v => v.name.toLowerCase() === String(p.von).toLowerCase());
  if (!verkaeufer) return { art: 'auftrag', ok: false, von: p.von, fehler: ['Absender nicht in den Stammdaten'], original: p.text, ...kennung };
  return sendeAuftrag({ verkaeufer, text: p.text, nachricht: kennung.nachricht, postId: p.id }, { zugang, zustand, rollen, uebersetzen, fetchFn, jetzt });
}

/** Nach dieser Zeit gilt eine Nachricht als erledigt, auch wenn der Dienst sie nie gesehen hat (er vergisst IDs nach 7 Tagen). */
const POST_VERGESSEN_MS = 5 * 24 * 3600_000;

/** Ein Durchgang ueber den Postausgang. Rueckgabe Anzahl verarbeiteter Nachrichten. */
export async function postAbarbeiten({ privat, zugang, fetchFn = fetch, uebersetzen = uebersetze, log = console.log, jetzt = () => Date.now(), melde = mitteilung, signal }) {
  const { eintraege, unlesbar } = leseAusgang(postausgangPfad(privat));
  if (unlesbar) log(`Postausgang: ${unlesbar} unlesbare Zeile(n) übersprungen`);
  const file = zustandPfad(privat);
  const zustand = aufraeumen(leseZustand(file), jetzt());
  const offen = eintraege
    .filter(p => !zustand.verarbeitet[`post:${p.id}`] && jetzt() - Date.parse(p.zeit) < POST_VERGESSEN_MS)
    .sort((a, b) => Date.parse(a.zeit) - Date.parse(b.zeit));
  if (!offen.length) return 0;
  const rollen = rollenAus(JSON.parse(fs.readFileSync(stammdatenPfad(privat), 'utf8')).absender || {});
  let zahl = 0;
  for (const p of offen) {
    if (signal?.aborted) break; // Rest holt der neue Prozess
    // Vor dem Senden merken: lieber eine Nachricht verlieren als dem Abholer doppelt schreiben.
    zustand.verarbeitet[`post:${p.id}`] = jetzt();
    schreibeZustand(file, zustand);
    let eintrag;
    try { eintrag = await verarbeitePost(p, { zugang, zustand, rollen, uebersetzen, fetchFn, jetzt: jetzt() }); } catch (e) {
      eintrag = { art: 'auftrag', ok: false, von: p.von, fehler: [String(e?.message || e).split(zugang.token).join('<token>')], original: p.text, postId: p.id, nachricht: `post:${p.id}` };
    }
    schreibeZustand(file, zustand);
    protokolliere(privat, eintrag);
    zahl += 1;
    log(`Postausgang ${p.id.slice(0, 8)} von ${p.von}: ${eintrag.ok ? 'ok' : 'FEHLER'} (${eintrag.weg || '-'}, ${eintrag.ki || '-'})${eintrag.ok ? '' : ` ${eintrag.fehler?.join('; ')}`}`);
    if (!eintrag.ok) melde('WhatsApp-Dolmetscher', `Nachricht aus dem Control Center: ${eintrag.fehler?.join('; ').slice(0, 120) || 'Fehler'}`);
  }
  return zahl;
}

async function eingang(zugang, pfad, init = {}, fetchFn = fetch) {
  const r = await fetchFn(`${zugang.eingang.url.replace(/\/$/, '')}${pfad}`, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${zugang.eingang.schluessel}`, 'Content-Type': 'application/json' } });
  if (!r.ok) throw new Error(`Eingang ${pfad}: HTTP ${r.status}`);
  return r.json();
}

/** Ein Abruf: holen, pruefen, verarbeiten, quittieren. Rueckgabe Anzahl verarbeiteter Nachrichten. */
export async function abrufen({ privat, zugang, fetchFn = fetch, uebersetzen = uebersetze, log = console.log, jetzt = () => Date.now(), signal }) {
  const { ereignisse = [] } = await eingang(zugang, '/abholen', {}, fetchFn);
  if (!ereignisse.length) return 0;
  const absender = JSON.parse(fs.readFileSync(stammdatenPfad(privat), 'utf8')).absender || {};
  const rollen = rollenAus(absender);
  const file = zustandPfad(privat);
  const zustand = aufraeumen(leseZustand(file), jetzt());
  let zahl = 0;
  for (const ev of ereignisse) {
    if (!signaturGueltig(ev.roh, ev.signatur, zugang.appSecret)) { log(`Ereignis ${ev.id}: Signatur ungültig – verworfen`); continue; }
    let body; try { body = JSON.parse(ev.roh); } catch { continue; }
    for (const n of nachrichtenAus(body, zugang.phoneNumberId)) {
      if (zustand.verarbeitet[n.id]) continue;
      // Beim Stoppen nichts Neues anfangen und nicht quittieren: der neue Prozess holt die Ereignisse noch einmal.
      if (signal?.aborted) return zahl;
      if (n.zeit && jetzt() - n.zeit > HOECHSTALTER_MS) {
        zustand.verarbeitet[n.id] = jetzt();
        log(`Nachricht ${n.id.slice(-8)}: älter als ${HOECHSTALTER_MS / 60_000} min – nicht verarbeitet`);
        continue;
      }
      // Vor dem Senden merken: lieber eine Nachricht verlieren als dem Abholer doppelt schreiben.
      zustand.verarbeitet[n.id] = jetzt();
      schreibeZustand(file, zustand);
      let eintrag;
      try { eintrag = await verarbeite(n, { zugang, zustand, rollen, uebersetzen, fetchFn, jetzt: jetzt() }); } catch (e) { eintrag = { art: 'fehler', ok: false, fehler: [String(e?.message || e).split(zugang.token).join('<token>')], nachricht: n.id }; }
      schreibeZustand(file, zustand);
      // Uebersprungenes nur im Log (ohne Inhalt), damit ein ausbleibender Ablauf nachvollziehbar ist.
      if (eintrag.art === 'ignoriert') log(`übersprungen: ${eintrag.grund} (${eintrag.typ}, Nummer …${eintrag.endung})`);
      if (eintrag.art !== 'ignoriert') {
        protokolliere(privat, eintrag);
        zahl += 1;
        log(`${eintrag.art}${eintrag.von ? ` von ${eintrag.von}` : ''}${eintrag.an ? ` an ${eintrag.an}` : ''}: ${eintrag.ok ? 'ok' : 'FEHLER'} (${eintrag.weg || '-'}, ${eintrag.ki || '-'})${eintrag.ok ? '' : ` ${eintrag.fehler?.join('; ')}`}`);
        if (!eintrag.ok) mitteilung('WhatsApp-Dolmetscher', `${eintrag.art}: ${eintrag.fehler?.join('; ').slice(0, 120) || 'Fehler'}`);
      }
    }
  }
  await eingang(zugang, '/quittieren', { method: 'POST', body: JSON.stringify({ bis: Math.max(...ereignisse.map(e => e.id)) }) }, fetchFn);
  return zahl;
}

/** Pause, die beim Stoppen sofort endet. */
const pause = (ms, signal) => schlafe(ms, undefined, { signal }).catch(() => {});

export async function dauerschleife({ privat, takt = 5000, log = console.log, signal, ...rest }) {
  let fehlerSeit = 0; let postFehlerSeit = 0;
  while (!signal?.aborted) {
    const zugang = leseZugang(privat);
    // Nachrichten aus dem Control Center brauchen den Webhook-Eingang nicht: eigener Durchgang, eigener Fehlerweg.
    if (zugang) try { await postAbarbeiten({ privat, zugang, log, signal, ...rest }); postFehlerSeit = 0; } catch (e) {
      if (!postFehlerSeit) log(`Postausgang gestört: ${String(e?.message || e).slice(0, 200)}`);
      postFehlerSeit = postFehlerSeit || Date.now();
    }
    if (signal?.aborted) break; // beim Stoppen keinen neuen Abruf anfangen
    if (!zugang?.appSecret || !zugang?.eingang?.url || !zugang?.eingang?.schluessel) {
      if (!fehlerSeit) log('wartet-zugang: appSecret oder eingang {url, schluessel} fehlt in whatsapp/zugang.json');
      fehlerSeit = fehlerSeit || Date.now();
      await pause(60_000, signal);
      continue;
    }
    try { await abrufen({ privat, zugang, log, signal, ...rest }); if (fehlerSeit) log('Eingang wieder erreichbar'); fehlerSeit = 0; } catch (e) {
      if (!fehlerSeit) log(`Abruf gestört: ${String(e?.message || e).slice(0, 200)}`);
      fehlerSeit = fehlerSeit || Date.now();
    }
    await pause(fehlerSeit ? Math.min(60_000, takt * 6) : takt, signal);
  }
}

async function main(argv) {
  const privat = privatDir();
  if (argv[0] === '--probe') {
    const text = argv.slice(1).join(' ');
    const { rufname } = rollenAus(JSON.parse(fs.readFileSync(stammdatenPfad(privat), 'utf8')).absender || {});
    const auftrag = auftragstext(text, rufname);
    const u = await uebersetze(auftrag ? 'auftrag' : 'antwort', auftrag ?? text, { name: rufname });
    console.log(JSON.stringify(u, null, 2));
    return u.ok ? 0 : 1;
  }
  const zugang = leseZugang(privat);
  if (!zugang) { console.log('wartet-zugang: whatsapp/zugang.json ohne Token'); return 1; }
  if (argv[0] === '--vorlagen-status') {
    const st = await vorlagenStatus({ zugang });
    for (const name of Object.keys(VORLAGEN)) console.log(`${name}: ${st[name] || 'nicht eingereicht'}`);
    return 0;
  }
  if (argv[0] === '--vorlagen-einreichen') {
    const st = await vorlagenStatus({ zugang });
    for (const [name, v] of Object.entries(VORLAGEN)) {
      if (st[name]) { console.log(`${name}: schon da (${st[name]})`); continue; }
      const r = await reicheVorlageEin({ zugang, name, text: v.text, beispiel: v.beispiel, sprache: v.sprache });
      console.log(`${name}: eingereicht (${r.status}, ${r.kategorie})`);
    }
    return 0;
  }
  if (argv[0] === '--einmal') { console.log(`${await abrufen({ privat, zugang })} Nachricht(en) verarbeitet`); return 0; }
  if (argv.length) throw new Error(`Unbekanntes Argument: ${argv[0]}`);
  // Zweite Schleife im selben Dienst: Antwortvorschlaege fuer Kundennachrichten (sendet nie an Kunden).
  // Beim Stoppen (Nachziehen, Neustart) die laufende Nachricht zu Ende bringen: sie ist vor dem Senden schon als verarbeitet
  // gemerkt und ginge sonst verloren. Spaetestens nach 15 s enden (launchd erzwingt nach 20 s). Ein unterbrochener
  // Antwortvorschlag bleibt offen und wird neu versucht, darauf wird nicht gewartet.
  const stopp = new AbortController();
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { stopp.abort(); setTimeout(() => process.exit(0), 15_000).unref(); });
  antwortSchleife({ privat, leseZugang });
  await dauerschleife({ privat, signal: stopp.signal });
  process.exit(0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main(process.argv.slice(2)).then(c => { process.exitCode = c; }, e => { console.error(String(e?.message || e)); process.exitCode = 1; });
}
