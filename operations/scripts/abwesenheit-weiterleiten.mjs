#!/usr/bin/env node
/**
 * Bestellmails, auf die nur eine Abwesenheitsnotiz kam, an die Vertretung nachsenden (ohne KI).
 *
 *   npm run -s postfach:abwesenheit                 # ein Lauf (Mac-Dienst, halbstuendlich)
 *   npm run -s postfach:abwesenheit -- --trocken    # nur zeigen: nichts senden, nichts merken
 *
 * Regeln: operations/lib/abwesenheit.mjs. Journal: $TP_PRIVAT_DIR/abwesenheit/journal.json.
 * Der erste Lauf merkt sich seinen Zeitpunkt; aeltere Notizen werden nie angefasst.
 * Bremse: Datei $TP_PRIVAT_DIR/abwesenheit/aus.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { privatDir } from '../lib/routinen.mjs';
import { lesePostfach, postfachPfad } from '../lib/nachfass-versand.mjs';
import { nachrichtenNurLesend } from '../lib/imap-lesen.mjs';
import { sendeMail } from '../lib/smtp.mjs';
import { leseTelegram, sendeTelegram } from '../lib/sekretaer.mjs';
import { notizAus, entscheide, schluessel, SUCHE_NOTIZEN, MAX_TAGE } from '../lib/abwesenheit.mjs';

/** Mo-Fr 7-17 Uhr Berliner Zeit: nachts und am Wochenende liest beim Lieferanten niemand. */
export function arbeitszeit(d) {
  const t = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(d).map(p => [p.type, p.value]));
  return !['Sat', 'Sun'].includes(t.weekday) && Number(t.hour) >= 7 && Number(t.hour) < 17;
}

export async function lauf({ privat, zugang, trocken = false, jetzt = new Date(), lesen = nachrichtenNurLesend, senden = sendeMail, melden, log = console.log }) {
  const ordner = path.join(privat, 'abwesenheit');
  const datei = path.join(ordner, 'journal.json');
  if (fs.existsSync(path.join(ordner, 'aus'))) { log('Bremse gesetzt, nichts getan.'); return; }
  let journal = { seit: null, faelle: {} };
  // Ein beschaedigtes Journal bricht ab: lieber kein Lauf als eine Bestellung zweimal.
  if (fs.existsSync(datei)) journal = JSON.parse(fs.readFileSync(datei, 'utf8'));
  const merken = () => {
    if (trocken) return;
    fs.mkdirSync(ordner, { recursive: true });
    fs.writeFileSync(`${datei}.tmp`, JSON.stringify(journal, null, 2), { mode: 0o600 });
    fs.renameSync(`${datei}.tmp`, datei);
  };
  if (!journal.seit) {
    journal.seit = jetzt.toISOString();
    merken();
    if (!trocken) { log('Erster Lauf: ab jetzt wird beobachtet.'); return; }
  }
  const ab = trocken ? jetzt - MAX_TAGE * 86_400_000 : Math.max(Date.parse(journal.seit), jetzt - MAX_TAGE * 86_400_000);
  const eigene = [zugang.absender, zugang.benutzer].filter(Boolean);
  const { nachrichten } = await lesen(zugang, [SUCHE_NOTIZEN]);
  let offen = 0;
  for (const n of nachrichten) {
    const notiz = notizAus(n.roh);
    if (!notiz || notiz.am < ab) continue;
    const key = schluessel(notiz);
    if (journal.faelle[key]) continue;
    const d = notiz.absender.split('@')[1];
    if (!/^[a-z0-9.-]+$/.test(d)) continue;
    const tage = MAX_TAGE + 4;
    const { nachrichten: umfeld } = await lesen(zugang, [`from:${d} newer_than:${tage}d`, `from:me to:${d} newer_than:${tage}d`]);
    const e = entscheide({ notiz, mails: umfeld.map(x => x.roh), eigene, jetzt: jetzt.getTime() });
    const nr = notiz.nummern.map(x => `#${x}`).join(', ');
    if (trocken) { log(`${nr}: ${e.tun} – ${e.grund}${e.an ? ` → ${e.an}` : ''}`); continue; }
    if (e.tun === 'warten' || (e.tun === 'senden' && !arbeitszeit(jetzt))) { offen += 1; continue; }
    if (e.tun === 'fertig') { journal.faelle[key] = { stand: 'fertig', am: jetzt.toISOString() }; merken(); continue; }
    if (e.tun === 'melden') {
      await melden(`Bestellung ${nr}: Es kam nur eine Abwesenheitsnotiz. ${e.grund} Bitte prüfen.`);
      journal.faelle[key] = { stand: 'gemeldet', am: jetzt.toISOString() }; merken();
      continue;
    }
    // Vor dem Senden reservieren: stuerzt der Lauf dazwischen ab, geht nichts doppelt raus.
    journal.faelle[key] = { stand: 'sendet', am: jetzt.toISOString(), an: e.an }; merken();
    try {
      await senden(zugang, { von: zugang.absender, an: [e.an], bcc: zugang.kopie ? [zugang.kopie] : [], betreff: notiz.betreff, text: e.text });
    } catch (f) {
      journal.faelle[key].stand = 'fehler'; merken();
      await melden(`Bestellung ${nr}: Nachsenden an ${e.an} ${f?.unklar ? 'ist unklar (bitte in „Gesendet“ nachsehen)' : 'ist gescheitert'}. Bitte von Hand prüfen, es wird nicht erneut versucht.`);
      continue;
    }
    journal.faelle[key].stand = 'gesendet'; merken();
    await melden(`Bestellung ${nr}: Ansprechpartner abwesend und nach 2 Stunden keine Antwort. Die Bestellung ging jetzt an ${e.an}.`);
  }
  log(`${nachrichten.length} Notiz(en) gesehen, ${offen} warten.`);
}

export async function main(argv = process.argv.slice(2)) {
  const privat = privatDir();
  const p = lesePostfach(postfachPfad(privat));
  if (!p.zugang) { console.error(p.hinweis || 'Kein Postfach-Zugang'); return 2; }
  const tg = leseTelegram(privat);
  const melden = async (text) => {
    console.log(text);
    if (!tg.ok) return;
    try { await sendeTelegram({ token: tg.token, chatId: tg.chatId, text }); } catch { console.error('Telegram-Meldung nicht gesendet'); }
  };
  await lauf({ privat, zugang: p.zugang, trocken: argv.includes('--trocken'), melden });
  return 0;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  main().then((c) => { process.exitCode = c; }, (e) => { console.error(String(e?.message || e).slice(0, 200)); process.exitCode = 1; });
}
