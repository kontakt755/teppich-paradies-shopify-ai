#!/usr/bin/env node
/**
 * Posteingang kontakt@ per Telegram-Liste (Inhaber 04.12.2026), Werkzeug fuer die geplante Aufgabe
 * `gmail-aufraeumen`. Logik: operations/lib/posteingang-fragen.mjs. Sendet nie Mails.
 *
 *   node operations/scripts/posteingang-fragen.mjs liste  < eintraege.json   # [{thread,kurz,thema,art,vorschlag}] -> Liste merken, im Buendel an Telegram
 *   node operations/scripts/posteingang-fragen.mjs offen                     # offene Antworten des Inhabers (JSON) samt Listenpunkt
 *   node operations/scripts/posteingang-fragen.mjs erledigt < ergebnisse.json # [{thread,ok,ergebnis}] -> eintragen, Bestaetigung an Telegram
 *
 * Liste kommt Mo-Sa um 8 Uhr als Kurzliste (hoechstens 5 wichtige Punkte, ohne Ton), um 14 Uhr nur bei neuem Wichtigem; "spaeter" legt einen Punkt bis zum genannten Tag
 * (sonst bis zum naechsten Werktag) zurueck.
 * Optionen: --trocken (nichts senden/schreiben, Text ausgeben), --erzwingen (Liste auch ausserhalb des Buendels senden).
 * Exit 0 ok, 1 Fehler, 2 falscher Aufruf.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { privatDir } from '../lib/routinen.mjs';
import { leseTelegram, sendeTelegram } from '../lib/sekretaer.mjs';
import { kurzKnoepfe, baueListe, formatiereKurz, neuesWichtige, heuteSchon, markiereGezeigt, sollSenden, zurueckgestellt, lies, schreib, listePfad, offeneAntworten, trageErledigtEin } from '../lib/posteingang-fragen.mjs';

export async function main(argv = process.argv.slice(2), deps = {}) {
  const privat = privatDir(deps.env || process.env);
  const jetzt = deps.jetzt || new Date();
  const [befehl, ...rest] = argv;
  const trocken = rest.includes('--trocken');
  const erzwingen = rest.includes('--erzwingen');
  const unbekannt = rest.filter(a => !['--trocken', '--erzwingen'].includes(a));
  if (!['liste', 'offen', 'erledigt'].includes(befehl) || unbekannt.length) {
    console.error('Aufruf: posteingang-fragen.mjs liste|offen|erledigt [--trocken] [--erzwingen]');
    return 2;
  }
  const eingabe = () => JSON.parse((deps.stdin ?? fs.readFileSync(0, 'utf8')) || '[]');
  const senden = async (text, knoepfe = null) => {
    if (trocken || !text) { if (text) console.log(text); return; }
    const t = (deps.telegram || leseTelegram)(privat);
    if (!t.ok) throw new Error(`Telegram nicht eingerichtet (${t.grund})`);
    await (deps.senden || sendeTelegram)({ token: t.token, chatId: t.chatId, text, leise: true, ...(knoepfe ? { knoepfe } : {}) });
  };
  try {
    if (befehl === 'offen') {
      const liste = lies(listePfad(privat), { punkte: [] });
      const offen = offeneAntworten(privat).map(a => ({ ...a, punkt: liste.punkte.find(p => p.thread === a.thread) || null }));
      console.log(JSON.stringify(offen, null, 2));
      return 0;
    }
    if (befehl === 'liste') {
      const vorher = lies(listePfad(privat), null);
      const liste = baueListe(eingabe(), { jetzt, zurueck: zurueckgestellt(privat, jetzt) });
      const faellig = sollSenden({ vorher, jetzt, erzwingen });
      // Zweite Liste des Tages nur, wenn etwas Wichtiges dazukam; sonst gilt die vom Morgen mit ihren Nummern weiter.
      if (faellig && !erzwingen && heuteSchon(vorher, jetzt) && !neuesWichtige(liste, vorher)) {
        if (!trocken) schreib(listePfad(privat), { ...vorher, gesendet: jetzt.toISOString() });
        console.log('Nichts Wichtiges dazugekommen; nichts geschickt, alte Nummern gelten weiter.');
        return 0;
      }
      const raus = faellig;
      const kurz = formatiereKurz(liste);
      if (raus) await senden(kurz.text, kurzKnoepfe(liste, kurz.gezeigt));
      if (!trocken) schreib(listePfad(privat), raus ? { ...markiereGezeigt(liste, kurz.gezeigt), gesendet: jetzt.toISOString() } : vorher ? { ...vorher, gesendet: vorher.gesendet || null } : { ...liste, gesendet: null });
      console.log(raus ? `Liste mit ${liste.punkte.length} Punkt(en) gesendet.` : 'Liste in diesem Bündel schon gesendet; nichts geschickt, alte Nummern gelten weiter.');
      return 0;
    }
    const ergebnisse = eingabe();
    if (trocken) { console.log(JSON.stringify(ergebnisse)); return 0; }
    const text = trageErledigtEin(privat, ergebnisse, { jetzt });
    await senden(text);
    console.log(text || 'Nichts einzutragen.');
    return 0;
  } catch (e) {
    console.error(String(e?.message || e).slice(0, 200));
    return 1;
  }
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  process.exitCode = await main();
}
