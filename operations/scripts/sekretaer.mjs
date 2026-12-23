#!/usr/bin/env node
/**
 * Sekretaer-Bericht v1 (launchd-Dienst net.teppich-paradies.sekretaer, stuendlich): meldet den
 * Betriebsstand ohne KI per Telegram (nur Vorgangsnummern und Link), ohne Telegram per
 * Mac-Mitteilung und Datei. Nur lesen und melden; Logik und Quellen: operations/lib/sekretaer.mjs.
 *
 *   node operations/scripts/sekretaer.mjs               # Mo-Sa 8 Uhr Tagesbericht, 14 Uhr nur Neues; SOFORT nur bei echter Eskalation
 *   node operations/scripts/sekretaer.mjs --trocken     # nur ausgeben, nichts schreiben, nichts senden
 *   node operations/scripts/sekretaer.mjs --erzwingen   # Fenster und Tagesbericht ignorieren
 *
 * Exit 0 = nichts zu tun, gesendet oder ersatzweise abgelegt; 1 = Senden an Telegram fehlgeschlagen; 2 = falscher Aufruf.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abgleichLaufen } from './freigaben-abgleich.mjs';
import { privatDir, schreibStatus, berlinZeit } from '../lib/routinen.mjs';
import { mitteilung } from '../lib/mac-mitteilung.mjs';
import {
  sammle, sammleAbschnitte, meldeGezeigt, bewerte, entscheide, baueBericht, teile, leseZuletzt, schreibeZuletzt, leseDienstZustand,
  schreibeDienstZustand, leseTelegram, sendeTelegram, ohneToken, berichtPfad, sekretaerDir, schreibeDatei,
} from '../lib/sekretaer.mjs';
import { technikAlarm, alarmText, alarmAusText, leseAlarmKonfig, leseAlarmZustand, alarmZustandPfad } from '../lib/technik-alarm.mjs';

/** Ersatzweg: Mac-Mitteilung (nur die Kopfzeile) und private Datei mit dem ganzen Bericht. */
function ablegen({ privat, jetzt, text, melde }) {
  const datei = berichtPfad(privat, berlinZeit(jetzt).datum);
  fs.mkdirSync(sekretaerDir(privat), { recursive: true, mode: 0o700 });
  const zeit = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(jetzt);
  fs.appendFileSync(datei, `## ${zeit} Uhr\n\n${text}\n\n`, { mode: 0o600 });
  fs.chmodSync(datei, 0o600);
  melde('Sekretär-Bericht', `${text.split('\n')[0]} – Bericht: sekretaer/${path.basename(datei)}`);
  return datei;
}

/**
 * Technik-Alarm (operations/lib/technik-alarm.mjs): eigener Weg neben dem Bericht, fuer den, der die Technik betreut.
 * Fehler hier stoppen den Bericht nie. Der Zustand wird nur nach erfolgreichem Senden als "gemeldet" fortgeschrieben,
 * sonst versucht es der naechste Lauf noch einmal. `--trocken` zeigt nur, was ginge.
 */
export async function technikAlarmLauf({ privat, jetzt, dienste, trocken, melde, holen, aus, fehler, telegramDateien = {} }) {
  const konfig = leseAlarmKonfig(privat);
  if (konfig.hinweis) fehler(`Technik-Alarm: ${konfig.hinweis} – ${konfig.empfaenger === 'aus' ? 'bleibt aus' : `geht an ${konfig.empfaenger}`}.`);
  if (konfig.empfaenger === 'aus' || !Array.isArray(dienste)) return 'aus';
  const ergebnis = technikAlarm({ dienste, zustand: leseAlarmZustand(privat), jetzt });
  const speichere = z => schreibeDatei(alarmZustandPfad(privat), `${JSON.stringify(z, null, 2)}\n`);
  if (trocken) {
    if (ergebnis.senden) aus(`Technik-Alarm würde an ${konfig.empfaenger} gehen:\n${alarmText(ergebnis.zeilen, jetzt)}`);
    return ergebnis.senden ? 'trocken' : 'nichts';
  }
  if (!ergebnis.senden) { speichere(ergebnis.zustand); return 'nichts'; }
  const text = alarmText(ergebnis.zeilen, jetzt);
  try {
    if (konfig.empfaenger === 'mac') {
      if (!melde('Technik-Alarm', ergebnis.zeilen.map(z => z.replace(/^- /, '')).join('; '))) throw new Error('Mac-Mitteilung nicht zugestellt');
    } else {
      const tg = leseTelegram(privat, telegramDateien);
      if (!tg.ok) throw new Error(tg.grund);
      await sendeTelegram({ token: tg.token, chatId: konfig.empfaenger === 'telegram' ? konfig.chatId : tg.chatId, text }, { holen });
    }
  } catch (e) {
    speichere(ergebnis.zustand);
    fehler(`${jetzt.toISOString()} Technik-Alarm: Senden fehlgeschlagen – ${String(e?.message || e).slice(0, 160)}`);
    return 'fehler';
  }
  speichere(ergebnis.nachSenden);
  aus(`${jetzt.toISOString()} Technik-Alarm an ${konfig.empfaenger}: ${ergebnis.zeilen.length} Zeile(n).`);
  return 'gesendet';
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const env = deps.env || process.env;
  const aus = deps.aus || console.log;
  const fehler = deps.fehler || console.error;
  const jetzt = deps.jetzt || new Date();
  const melde = deps.melde || mitteilung;
  const unbekannt = argv.filter(a => !['--trocken', '--erzwingen'].includes(a));
  if (unbekannt.length) { fehler(`Unbekanntes Argument: ${unbekannt.join(' ')}`); return 2; }
  const trocken = argv.includes('--trocken');
  const erzwingen = argv.includes('--erzwingen');
  const privat = privatDir(env);
  const home = env.HOME || os.homedir();

  // Freigaben-Abgleich (Inhaber 2026-12-15): beantwortete Antwort-Entwuerfe schliessen sich vor dem Bericht selbst.
  // Nur im echten Lauf (`deps.abgleich` setzt der Einstieg unten); Fehler stoppen den Bericht nie.
  if (!trocken && deps.abgleich) {
    try {
      const ab = await deps.abgleich({ privat, jetzt });
      if (ab?.geschlossen?.length) aus(`${jetzt.toISOString()} Sekretär: ${ab.geschlossen.length} beantwortete Entwurf-Karte(n) geschlossen.`);
      if (ab?.fehler) fehler(`Sekretär: Freigaben-Abgleich übersprungen – ${ab.fehler}`);
    } catch (e) { fehler(`Sekretär: Freigaben-Abgleich fehlgeschlagen – ${String(e?.message || e).slice(0, 120)}`); }
  }
  const sammlung = sammle({ privat, jetzt, codexDir: env.TP_CODEX_DIR || path.join(home, '.codex') }, deps.quellen || {});
  const abschnitte = await sammleAbschnitte({ privat, jetzt }, deps.abschnitte || {});
  const zuletzt = leseZuletzt(privat);
  const { befunde, neueBestellungen, bezahlteBestellungen, belegZeile, dienstZustand } = bewerte(sammlung, { jetzt, zuletzt, dienstZustand: leseDienstZustand(privat) });
  // Entprellung der Dienste: der Stand wird bei jedem Lauf fortgeschrieben, nicht nur beim Senden.
  if (!trocken) schreibeDienstZustand(privat, dienstZustand);
  try {
    await technikAlarmLauf({ privat, jetzt, dienste: sammlung.dienste?.daten, trocken, melde, holen: deps.holen || globalThis.fetch, aus, fehler, telegramDateien: deps.telegramDateien || {} });
  } catch (e) { fehler(`Technik-Alarm übersprungen – ${String(e?.message || e).slice(0, 120)}`); }
  // Der Status sagt dazu, wenn der Technik-Alarm aus ist (z. B. noch nicht eingestellt).
  const alarmAus = alarmAusText(leseAlarmKonfig(privat));
  const status = neu => schreibStatus(privat, 'sekretaer', { ...neu, meldung: [neu.meldung, alarmAus].filter(Boolean).join(' ').slice(0, 300) }, jetzt);
  const entscheidung = entscheide({ jetzt, zuletzt, befunde, abschnitte, erzwingen });
  const telegram = leseTelegram(privat, deps.telegramDateien || {});
  const link = telegram.ok ? telegram.link : null;
  const bericht = baueBericht({ befunde, neueBestellungen, belegZeile, abschnitte, zuletzt, art: entscheidung.art || 'tag', link, jetzt });
  const text = bericht.text;

  if (trocken) {
    aus(`${entscheidung.senden ? `Würde senden (${entscheidung.art})` : `Würde nichts senden (${entscheidung.grund})`}; ${telegram.ok ? 'Telegram eingerichtet' : telegram.grund}.`);
    aus(text);
    return 0;
  }
  if (!entscheidung.senden) {
    aus(`${jetzt.toISOString()} Sekretär: nichts gesendet (${entscheidung.grund}).`);
    status({ ok: true, art: null, meldung: `Nichts gesendet (${entscheidung.grund}).` });
    return 0;
  }

  const speichern = () => schreibeZuletzt(privat, { jetzt, befunde, art: entscheidung.art, vorher: zuletzt, slot: entscheidung.slot ?? null, keys: bericht.keys, zeilen: bericht.zeilen, abschnitte, bezahlt: bezahlteBestellungen });
  if (!telegram.ok) {
    ablegen({ privat, jetzt, text, melde });
    speichern();
    aus(`${jetzt.toISOString()} Sekretär: ${telegram.grund}; Bericht als Mitteilung und Datei abgelegt.`);
    status({ ok: true, art: null, meldung: 'Bericht abgelegt (Mitteilung und Datei).', hinweis: telegram.grund });
    return 0;
  }
  try {
    // Ein Buendel = eine Nachricht; nur ueber 4000 Zeichen wird sauber geteilt.
    for (const teil of teile(text)) await sendeTelegram({ token: telegram.token, chatId: telegram.chatId, text: teil }, { holen: deps.holen || globalThis.fetch });
  } catch (e) {
    const grund = ohneToken(e?.message, telegram.token);
    ablegen({ privat, jetzt, text, melde });
    fehler(`${jetzt.toISOString()} Sekretär: Senden fehlgeschlagen – ${grund}`);
    status({ ok: false, art: 'senden', meldung: `Telegram-Versand fehlgeschlagen: ${grund}`.slice(0, 300), hinweis: null });
    return 1;
  }
  speichern();
  try { await meldeGezeigt({ privat, jetzt, abschnitte, text }, deps.abschnitte || {}); } catch (e) { fehler(`Sekretär: Bestellvorschläge nicht als gezeigt markiert – ${String(e?.message || e).slice(0, 120)}`); }
  aus(`${jetzt.toISOString()} Sekretär: gesendet (${entscheidung.art}, ${befunde.length} Punkt(e)).`);
  status({ ok: true, art: null, meldung: `Gesendet (${entscheidung.art}, ${befunde.length} Punkt(e)).`, hinweis: null });
  return 0;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  process.exitCode = await main(process.argv.slice(2), { abgleich: abgleichLaufen });
}
