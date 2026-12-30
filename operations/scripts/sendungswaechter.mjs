#!/usr/bin/env node
/**
 * Sendungswaechter (Inhaber 09.12.2026) - Mac-Dienst net.teppich-paradies.sendungswaechter, Mo-Sa 9:15 und 15:15, ohne KI.
 *
 *   npm run -s sendungswaechter                    Lauf nach Schalter (ohne Schalterdatei: Trockenlauf)
 *   npm run -s sendungswaechter -- --trocken       zeigt nur, schreibt und sendet nichts
 *   npm run -s sendungswaechter -- --rueckblick    Zahlen: was waere in den letzten 30 Tagen gemeldet worden
 *
 * Liest lokale Dateien (Auftragsstatus, Bestellexport des Sync-Dienstes). Kein Abruf bei GLS (nicht erlaubt). Bei GEL
 * mit Schalter `gelAbruf` der oeffentliche Status je offener Sendung, hoechstens zweimal am Tag; ein Probelauf ruft nie ab.
 * Bei einem Befund, je Sendung und Stufe einmal: Karte „Sendung prüfen“ in der Freigabe-Liste (ueber das Journal),
 * eine Telegram-Zeile, und - nur mit eigenem Schalter - ein Mail-VORSCHLAG an den Dienstleister bzw. den Kunden.
 * Gesendet wird nie hier: erst nach „M<n> ja“ sendet der Dashboard-Dienst (operations/lib/sekretaer-mail.mjs).
 * Regeln und Schalter: operations/lib/sendungswaechter.mjs, operations/README.md „Sendungswächter“.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { privatDir, schreibStatus } from '../lib/routinen.mjs';
import { stoerungMitteilung } from '../lib/mac-mitteilung.mjs';
import { auftragsstatusPfad, leseAlle } from '../lib/auftragsstatus.mjs';
import { leseBestellExport, bestellExportZeit } from '../lib/einkauf-offen.mjs';
import { liesNachlauf, LIEGEND_ARTEN } from '../lib/bestell-nachlauf.mjs';
import { ART_NACHLAUF, NACHLAUF_MAX_STUNDEN } from '../lib/freigabe-liste.mjs';
import { leseTelegram, sendeTelegram, teile } from '../lib/sekretaer.mjs';
import { legeVorschlagAn, vorschauText, vorschauKnoepfe, empfaengerAnzeige } from '../lib/sekretaer-mail.mjs';
import { freigabeNummer, liesAbgehakt, istAbgehakt } from '../lib/freigabe-liste.mjs';
import {
  leseKonfig, leseJournal, schreibeJournal, sammleSendungen, plane, telegramText, dienstleisterMail, kundenMail,
  zeile, rueckblick, gelStandAusSeite, berlinTag, DIENSTE, STUFEN, STUFE_TITEL, MAX_ALTER_TAGE, GEL_SEITE, GEL_ABRUFE_JE_TAG,
} from '../lib/sendungswaechter.mjs';

export const TITEL = 'Sendungswächter';
/** Aelterer Export: der Shopify-Status kann fehlen - der Lauf arbeitet weiter, sagt es aber. */
const EXPORT_MAX_STUNDEN = 6;

/**
 * Liegende Ware aus dem Bestell-Nachlauf (lib/liegende-ware.mjs): je Bestellung und Art einmal melden. Verschwindet
 * ein Fall und kommt wieder, wird er erneut gemeldet. Ein alter oder fehlender Nachlauf aendert das Gemerkte nicht.
 */
export function liegendMeldungen(privat, gemerkt = {}, jetzt = new Date()) {
  let daten = null;
  try { daten = liesNachlauf(privat); } catch { /* kaputt: meldet die Freigabe-Liste */ }
  if (!daten?.erzeugtAm || jetzt.getTime() - Date.parse(daten.erzeugtAm) > NACHLAUF_MAX_STUNDEN * 3_600_000) {
    return { neu: [], gemerkt, hinweis: 'Bestell-Nachlauf fehlt oder ist alt – liegende Ware nicht geprüft' };
  }
  const faelle = daten.eintraege.filter(e => LIEGEND_ARTEN.includes(e.art));
  return {
    neu: faelle.filter(e => !gemerkt[`${e.art}:${e.nr}`]),
    gemerkt: Object.fromEntries(faelle.map(e => [`${e.art}:${e.nr}`, gemerkt[`${e.art}:${e.nr}`] || berlinTag(jetzt)])),
    hinweis: null,
  };
}

export const liegendText = neu => (neu.length
  ? ['Ware liegt – bitte nachsehen:', ...neu.map(e => `#${e.nr} · ${ART_NACHLAUF[e.art]}`)].join('\n')
  : '');

/** Schluessel der Sendungen, deren Karte im Control Center abgehakt ist. */
export function geklaerteSendungen(privat, sendungen) {
  const stand = liesAbgehakt(privat);
  return new Set(sendungen.filter(s => istAbgehakt(stand[freigabeNummer('sendung', s.schluessel)])).map(s => s.schluessel));
}

/** Oeffentliche Statusseite einer GEL-Sendung laden (nur lesen, ein Versuch, 20 Sekunden). */
export async function ladeGelSeite(nummer, { fetchImpl = fetch } = {}) {
  const antwort = await fetchImpl(`${GEL_SEITE}?snr=${encodeURIComponent(nummer)}`, { signal: AbortSignal.timeout(20_000), redirect: 'follow' });
  if (!antwort.ok) throw new Error(`HTTP ${antwort.status}`);
  return antwort.text();
}

/**
 * Setzt an offenen GEL-Sendungen den Stand der GEL-Seite: frisch abgerufen (Schalter an, kein Probelauf, heute noch
 * nicht GEL_ABRUFE_JE_TAG-mal) oder den zuletzt gemerkten. Ein Status aus Shopify geht vor. Fehler: alter Stand bleibt.
 */
export async function gelStaendeSetzen({ sendungen, journal, abrufen, jetzt, holen = ladeGelSeite }) {
  const heute = berlinTag(jetzt);
  const fehler = [];
  let abrufe = 0;
  for (const s of sendungen.filter(x => x.dienst === 'GEL')) {
    const alt = journal?.sendungen?.[s.schluessel] || {};
    if (alt.zugestelltAm || alt.geklaertAm || s.abgeschlossen || s.stand.zustand === 'zugestellt') continue;
    let stand = alt.gelStand || null;
    const heuteSchon = alt.abruf?.tag === heute ? alt.abruf.anzahl : 0;
    if (abrufen && heuteSchon < GEL_ABRUFE_JE_TAG) {
      s.abruf = { tag: heute, anzahl: heuteSchon + 1, am: jetzt.toISOString() };
      abrufe += 1;
      try { stand = gelStandAusSeite(await holen(s.nummer)); } catch (e) { fehler.push(`GEL ${s.nummer}: Status nicht abrufbar (${String(e?.message || e).split('\n')[0].slice(0, 80)})`); }
    }
    s.gelStand = stand;
    if (stand && stand.quelle !== 'keine' && s.stand.quelle === 'keine') s.stand = stand;
  }
  return { abrufe, fehler };
}

function rueckblickText(r, tage) {
  const z = [`Rückblick ${tage} Tage: ${r.sendungen} Sendungen (${DIENSTE.map(d => `${d} ${r.jeDienst[d]}`).join(', ')})`];
  z.push(`  Status vom Dienst vorhanden: ${r.sendungen - r.ohneStatus} · nur zeitbasiert: ${r.ohneStatus} · Zustellung belegt: ${r.zugestelltBelegt}`);
  z.push(`  wären gemeldet worden: ${r.gemeldet} · noch in der Laufzeit: ${r.nochInLaufzeit}`);
  z.push(`  je Stufe: ${STUFEN.map(s => `${STUFE_TITEL[s]} ${r.stufen[s]}`).join(' · ')}`);
  return z.join('\n');
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const env = deps.env || process.env;
  const aus = deps.aus || console.log;
  const fehlerAus = deps.fehler || console.error;
  const jetzt = deps.jetzt || new Date();
  const erlaubt = ['--trocken', '--rueckblick'];
  const unbekannt = argv.filter(a => !erlaubt.includes(a));
  if (unbekannt.length) { fehlerAus(`Unbekanntes Argument: ${unbekannt.join(' ')}`); return 2; }
  const privat = privatDir(env);
  let trocken = argv.includes('--trocken') || argv.includes('--rueckblick');
  try {
    const konfig = leseKonfig(privat);
    const export_ = leseBestellExport(privat);
    if (!export_ || !Array.isArray(export_.orders)) throw new Error('Bestellexport fehlt (bestelluebersicht/orders.json) – der Sync-Dienst muss einmal laufen.');
    const statusAlle = leseAlle(auftragsstatusPfad(privat));
    if (argv.includes('--rueckblick')) {
      const alle = sammleSendungen({ statusAlle, orders: export_.orders, jetzt, maxAlterTage: MAX_ALTER_TAGE });
      const r = rueckblick({ sendungen: alle, jetzt, schwellen: konfig.schwellen });
      aus(rueckblickText(r, MAX_ALTER_TAGE));
      for (const x of r.je) aus(`  ${x.sendung.dienst} ${x.sendung.bestellNr || ''} übergeben ${x.sendung.uebergabeAm.slice(0, 10)}, ${x.werktage} Werktage: ${x.zustand}${x.befunde.length ? ` (${x.befunde.map(b => STUFE_TITEL[b.stufe]).join(', ')})` : ''}`);
      return 0;
    }
    if (!konfig.melden) trocken = true;
    const sendungen = sammleSendungen({ statusAlle, orders: export_.orders, jetzt, ab: konfig.ab });
    const journalAlt = leseJournal(privat);
    const gel = await gelStaendeSetzen({ sendungen, journal: journalAlt, abrufen: konfig.gelAbruf && !trocken, jetzt, holen: deps.ladeGelSeite || ladeGelSeite });
    const p = plane({ sendungen, journal: journalAlt, geklaert: geklaerteSendungen(privat, sendungen), jetzt, schwellen: konfig.schwellen });
    const alterStd = (jetzt.getTime() - Date.parse(bestellExportZeit(privat, export_))) / 3_600_000;
    const hinweise = [...gel.fehler];
    if (!(alterStd <= EXPORT_MAX_STUNDEN)) hinweise.push(`Bestellexport ist ${Number.isFinite(alterStd) ? `${Math.round(alterStd)} Std.` : 'unbekannt'} alt – Zustellstatus kann fehlen`);
    const kurz = `${sendungen.length} Sendungen überwacht, ${p.offen.length} auffällig, ${p.neu.length} neu, ${p.zugestellt.length} zugestellt`;
    const liegend = liegendMeldungen(privat, journalAlt?.liegend || {}, jetzt);
    if (liegend.hinweis) hinweise.push(liegend.hinweis);
    if (trocken) {
      for (const e of liegend.neu) aus(`  würde melden: #${e.nr} ${ART_NACHLAUF[e.art]}`);
      aus(`${jetzt.toISOString()} TROCKENLAUF${konfig.melden ? '' : ' (Schalter „melden“ ist aus)'}: ${kurz}`);
      for (const n of p.neu) aus(`  würde melden: ${zeile(n)}`);
      return 0;
    }
    const journal = p.journal;
    const ungesendet = [...(journalAlt?.ungesendet || [])];
    const text = telegramText(p.neu, { zugestellt: p.zugestellt });
    if (text) ungesendet.push(text);
    const liegt = liegendText(liegend.neu);
    if (liegt) ungesendet.push(liegt);
    journal.liegend = liegend.gemerkt;
    journal.ungesendet = ungesendet;
    // Erst das Journal (die Karte steht dann im Control Center und nichts wird doppelt gemeldet), dann Telegram.
    schreibeJournal(privat, journal);
    const tg = (deps.leseTelegram || leseTelegram)(privat);
    const senden = deps.senden || sendeTelegram;
    const schicke = async (nachricht, knoepfe = null) => {
      for (const teil of teile(nachricht)) await senden({ token: tg.token, chatId: tg.chatId, text: teil, leise: true, ...(knoepfe ? { knoepfe } : {}) });
    };
    if (ungesendet.length) {
      if (!tg.ok) hinweise.push('Telegram nicht eingerichtet – Meldung steht nur im Control Center');
      else {
        try { while (journal.ungesendet.length) { await schicke(journal.ungesendet[0]); journal.ungesendet.shift(); schreibeJournal(privat, journal); } } catch (e) {
          hinweise.push(`Telegram: ${String(e?.message || e).split('\n')[0].slice(0, 120)} – wird beim nächsten Lauf nachgeholt`);
        }
      }
    }
    // Mail-Vorschlaege (eigene Schalter): je Sendung hoechstens einer an den Dienst und einer an den Kunden.
    let vorschlaege = 0;
    for (const n of p.neu.filter(x => x.befund.nachfragen)) {
      const e = journal.sendungen[n.sendung.schluessel];
      const arten = [
        ...(konfig.dienstleisterEntwuerfe ? [['dienst', dienstleisterMail(n, konfig), `${n.sendung.dienst} · ${String(konfig.mail[n.sendung.dienst] || '').split('@')[1] || '?'}`]] : []),
        ...(konfig.kundenEntwuerfe ? [['kunde', kundenMail(n), null]] : []),
      ];
      for (const [art, mail, anzeige] of arten) {
        if (e.vorschlaege[art]) continue;
        if (mail.fehlt) { hinweise.push(mail.fehlt); continue; }
        const v = legeVorschlagAn(privat, { ...mail, anzeige: anzeige || `Kunde ${n.sendung.bestellNr || ''} · ${empfaengerAnzeige(null, mail.an)}`, quelle: 'sendungswaechter' }, { jetzt });
        e.vorschlaege[art] = v.kennung;
        schreibeJournal(privat, journal);
        vorschlaege += 1;
        if (tg.ok) { try { await schicke(vorschauText(v), vorschauKnoepfe(v)); } catch (err) { hinweise.push(`Telegram (${v.kennung}): ${String(err?.message || err).split('\n')[0].slice(0, 120)} – „${v.kennung}“ zeigt ihn erneut`); } }
      }
    }
    const meldung = `${kurz}${gel.abrufe ? `, ${gel.abrufe} GEL-Abrufe` : ''}${vorschlaege ? `, ${vorschlaege} Mail-Vorschläge` : ''}`;
    aus(`${jetzt.toISOString()} ${meldung}${hinweise.length ? ` | ${hinweise.join(' | ')}` : ''}`);
    for (const n of p.neu) aus(`  gemeldet: ${zeile(n)}`);
    schreibStatus(privat, 'sendungswaechter', { ok: true, art: null, meldung, hinweis: hinweise[0] || null }, jetzt);
    return 0;
  } catch (e) {
    fehlerAus(`${jetzt.toISOString()} ${TITEL} FEHLER: ${e.message}`);
    if (trocken) return 1; // ein Probelauf meldet nichts an das Control Center
    const { mitteilen } = schreibStatus(privat, 'sendungswaechter', { ok: false, art: 'lauf', meldung: e.message }, jetzt);
    if (mitteilen) (deps.melde || stoerungMitteilung)(TITEL, e.message);
    return 1;
  }
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  process.exitCode = await main();
}
