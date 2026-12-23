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
  schreibeDienstZustand, leseTelegram, sendeTelegram, ohneToken, berichtPfad, sekretaerDir,
} from '../lib/sekretaer.mjs';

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
    schreibStatus(privat, 'sekretaer', { ok: true, art: null, meldung: `Nichts gesendet (${entscheidung.grund}).` }, jetzt);
    return 0;
  }

  const speichern = () => schreibeZuletzt(privat, { jetzt, befunde, art: entscheidung.art, vorher: zuletzt, slot: entscheidung.slot ?? null, keys: bericht.keys, zeilen: bericht.zeilen, abschnitte, bezahlt: bezahlteBestellungen });
  if (!telegram.ok) {
    ablegen({ privat, jetzt, text, melde });
    speichern();
    aus(`${jetzt.toISOString()} Sekretär: ${telegram.grund}; Bericht als Mitteilung und Datei abgelegt.`);
    schreibStatus(privat, 'sekretaer', { ok: true, art: null, meldung: 'Bericht abgelegt (Mitteilung und Datei).', hinweis: telegram.grund }, jetzt);
    return 0;
  }
  try {
    // Ein Buendel = eine Nachricht; nur ueber 4000 Zeichen wird sauber geteilt.
    for (const teil of teile(text)) await sendeTelegram({ token: telegram.token, chatId: telegram.chatId, text: teil }, { holen: deps.holen || globalThis.fetch });
  } catch (e) {
    const grund = ohneToken(e?.message, telegram.token);
    ablegen({ privat, jetzt, text, melde });
    fehler(`${jetzt.toISOString()} Sekretär: Senden fehlgeschlagen – ${grund}`);
    schreibStatus(privat, 'sekretaer', { ok: false, art: 'senden', meldung: `Telegram-Versand fehlgeschlagen: ${grund}`.slice(0, 300), hinweis: null }, jetzt);
    return 1;
  }
  speichern();
  try { await meldeGezeigt({ privat, jetzt, abschnitte, text }, deps.abschnitte || {}); } catch (e) { fehler(`Sekretär: Bestellvorschläge nicht als gezeigt markiert – ${String(e?.message || e).slice(0, 120)}`); }
  aus(`${jetzt.toISOString()} Sekretär: gesendet (${entscheidung.art}, ${befunde.length} Punkt(e)).`);
  schreibStatus(privat, 'sekretaer', { ok: true, art: null, meldung: `Gesendet (${entscheidung.art}, ${befunde.length} Punkt(e)).`, hinweis: null }, jetzt);
  return 0;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  process.exitCode = await main(process.argv.slice(2), { abgleich: abgleichLaufen });
}
