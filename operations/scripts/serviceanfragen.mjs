#!/usr/bin/env node
/**
 * Service-Anfragen aus dem Firmenpostfach uebernehmen (Werkbank w-030,
 * Inhaber 16.10.2026: automatisch, Handeingabe bleibt).
 *
 *   npm run -s service -- bekannt                    # JSON: schon gepruefte Mail-IDs
 *   npm run -s service -- uebernehmen --datei <json> # Mails pruefen und anlegen
 *
 * Der Dashboard-Dienst liest kein Postfach. Das tut der geplante Claude-Lauf
 * "serviceanfragen-postfach" (nur lesend ueber Gmail), legt die neuen Mails
 * als JSON in seinem Scratchpad ab - [{ id, von, datum, betreff, text }] - und
 * ruft dieses Skript im Dienst-Checkout auf. Uebernommen wird nur, was
 * automatischUebernehmbar() erlaubt (feste Betreffe der Serviceseiten,
 * Verlegung/Angebot/Beratungstermin von der Produktseite, Mass-Anfragen
 * (Schablone, Skizze, Formen auf Anfrage) aus dem Mass-Konfigurator); dieselbe Nachricht nie zweimal. Schreibt
 * derselbe Kunde binnen 7 Tagen noch einmal, ergaenzt das seine unbearbeitete Anfrage zur selben Leistung,
 * sonst entsteht eine neue. Die Musterberatung aus dem Warenkorb ("RÜCKRUF – Musterberatung")
 * wird seit 2026-11-06 ein Rueckruf in rueckrufe.json (Kunden > Rueckrufe &
 * Beratungen) statt uebersprungen. Die Ausgabe nennt nur Nummern und Gruende,
 * keine Kundendaten.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mitNurLesen } from '../lib/imap-lesen.mjs';
import { lesePostfach } from '../lib/nachfass-versand.mjs';
import { sammle } from '../lib/belege-holen.mjs';
import { SUCHEN_SERVICE } from '../lib/postfach-vorpruefung.mjs';
import {
  serviceanfragenPfad, postfachPfad, leseAlle, anlegen, aehnlicheAnfragen, schonErfasst, mailErgaenzen, mailAbdruck, leseGeprueft, schreibeGeprueft, ServiceanfrageFehler, ServiceanfragenGesperrt,
} from '../lib/serviceanfragen.mjs';
import { rueckrufePfad, rueckrufAusMailAnlegen, RueckrufFehler, RueckrufeGesperrt } from '../lib/rueckrufe.mjs';
import { ausFormularMail, automatischUebernehmbar, rueckrufAusMail } from '../../docs/ai-dashboard/lib/serviceanfragen.mjs';

export const AKTEUR = 'Postfach (automatisch)';
const ABSENDER = /mailer@shopify\.com/i;

/** Kalendertag in Berlin - eine Mail um 0:30 Uhr gehoert zum neuen Tag. */
export function berlinerTag(iso) {
  const d = new Date(iso);
  // Ungueltiges Datum (kaputter Mail-Kopf): null statt RangeError, der Aufrufer nimmt dann den Abrufzeitpunkt.
  return Number.isNaN(d.getTime()) ? null : new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(d);
}

export function bekannt({ privatDir } = {}) {
  const ids = new Set(Object.keys(leseGeprueft(postfachPfad(privatDir))));
  for (const e of leseAlle(serviceanfragenPfad(privatDir))) for (const id of [e.mailId, ...(e.weitereMailIds || [])]) if (id) ids.add(id);
  return { mailIds: [...ids].sort() };
}

export function uebernehmen(mails, { privatDir, jetzt = new Date() } = {}) {
  const datei = serviceanfragenPfad(privatDir);
  const pDatei = postfachPfad(privatDir);
  const geprueft = leseGeprueft(pDatei);
  const ergebnis = { angelegt: [], uebersprungen: [], rueckrufe: [] };
  for (const m of Array.isArray(mails) ? mails : []) {
    const mailId = String(m?.id || '').trim();
    if (!mailId) { ergebnis.uebersprungen.push({ mailId: null, grund: 'Mail ohne ID' }); continue; }
    const merke = grund => {
      geprueft[mailId] = { am: jetzt.toISOString(), ergebnis: grund };
      ergebnis.uebersprungen.push({ mailId, grund });
    };
    if (geprueft[mailId]) continue;
    if (leseAlle(datei).some(e => e.mailId === mailId || (e.weitereMailIds || []).includes(mailId))) continue;
    if (!ABSENDER.test(String(m.von || ''))) { merke('Absender ist nicht das Shopify-Kontaktformular'); continue; }
    const gelesen = ausFormularMail(`${m.betreff || ''}\n\n${m.text || ''}`);
    // Musterberatung im Warenkorb oder Seite "Rückruf anfordern": der Kunde will angerufen werden. Das ist ein Rueckruf
    // (Kunden > Rueckrufe & Beratungen), keine Service-Anfrage und kein Fall fuer eine Antwortmail.
    const rueckruf = rueckrufAusMail(gelesen);
    if (rueckruf) {
      try {
        const { eintrag, doppelt, zusammengefasst } = rueckrufAusMailAnlegen(rueckrufePfad(privatDir), { ...rueckruf, mailId, eingangAm: m.datum }, { actor: AKTEUR, jetzt });
        // Zweite Anfrage derselben Person: ergaenzt den offenen Rueckruf, kein zweiter Eintrag.
        geprueft[mailId] = { am: jetzt.toISOString(), ergebnis: doppelt ? 'Rückruf schon erfasst' : zusammengefasst ? `Rückruf ergänzt (${eintrag.orderId})` : 'Rückruf angelegt' };
        if (zusammengefasst) ergebnis.rueckrufe.push({ mailId, ergaenzt: eintrag.orderId });
        else if (!doppelt) ergebnis.rueckrufe.push({ mailId });
      } catch (e) {
        if (e instanceof RueckrufFehler) { merke(e.message); continue; }
        // Gerade gesperrt: nicht als geprueft merken - der naechste Lauf holt die Mail wieder.
        if (e instanceof RueckrufeGesperrt) { ergebnis.uebersprungen.push({ mailId, grund: e.message }); continue; }
        throw e;
      }
      continue;
    }
    const pruefung = automatischUebernehmbar(gelesen);
    if (!pruefung.ok) { merke(pruefung.grund); continue; }
    const felder = { ...gelesen.felder, datum: gelesen.felder.datum || (berlinerTag(m.datum || jetzt) || berlinerTag(jetzt)), mailId, status: 'neu' };
    const vomKunden = aehnlicheAnfragen(leseAlle(datei), felder);
    const schon = schonErfasst(vomKunden, felder, geprueft);
    if (schon) { merke(`schon erfasst als ${schon.id}`); continue; }
    const abdruck = mailAbdruck(felder);
    try {
      const offen = vomKunden.find(e => e.status === 'neu' && e.leistung === felder.leistung);
      if (offen && mailErgaenzen(datei, offen.id, felder, { actor: AKTEUR, jetzt })) {
        merke(`schon erfasst als ${offen.id}, Nachricht ergänzt`);
        geprueft[mailId].abdruck = abdruck;
        continue;
      }
      const { eintrag } = anlegen(datei, felder, { actor: AKTEUR, jetzt });
      geprueft[mailId] = { am: jetzt.toISOString(), ergebnis: `angelegt ${eintrag.id}`, abdruck };
      ergebnis.angelegt.push({ id: eintrag.id, mailId, leistung: eintrag.leistung, quelle: eintrag.quelle });
    } catch (e) {
      // Pruefungsfehler (z. B. keine Kontaktangabe): einmal merken, nicht jeden Lauf neu.
      if (e instanceof ServiceanfrageFehler) { merke(e.message); continue; }
      // Gerade gesperrt: nicht als geprueft merken - der naechste Lauf holt die Mail wieder.
      if (e instanceof ServiceanfragenGesperrt) { ergebnis.uebersprungen.push({ mailId, grund: e.message }); continue; }
      throw e;
    }
  }
  schreibeGeprueft(pDatei, geprueft);
  return ergebnis;
}

function argWert(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? '' : null;
}

async function main(argv) {
  const [befehl, ...rest] = argv;
  if (befehl === 'bekannt') { console.log(JSON.stringify(bekannt())); return 0; }
  if (befehl === 'uebernehmen') {
    const pfad = argWert(rest, '--datei');
    if (!pfad) { console.error('--datei <mails.json> fehlt'); return 2; }
    const mails = JSON.parse(fs.readFileSync(pfad, 'utf8'));
    console.log(JSON.stringify(uebernehmen(mails)));
    return 0;
  }
  if (befehl === 'holen') {
    // Der Lauf "serviceanfragen-postfach" ohne Claude und ohne Gmail-Konnektor (Gesamtplan 15.12.2026, Stufe 3):
    // dieselbe Suche, Mails nur lesend per IMAP, danach dieselbe Uebernahme wie `uebernehmen`.
    const trocken = rest.includes('--trocken');
    const privat = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
    const zugang = lesePostfach(path.join(privat, 'nachfassen', 'postfach.json'));
    if (!zugang.zugang) { console.error(`kein Postfach-Zugang (${zugang.hinweis || 'nachfassen/postfach.json'})`); return 2; }
    let gesammelt;
    try {
      gesammelt = await mitNurLesen(zugang.zugang, s => sammle(s, { suchen: [...SUCHEN_SERVICE], quellen: ['stichwort'], bekannteIds: bekannt().mailIds, max: 100 }));
    } catch (e) { console.error(`Postfach nicht lesbar: ${String(e?.message || e).slice(0, 160)}`); return 2; }
    if (trocken) { console.log(JSON.stringify({ trocken: true, treffer: gesammelt.treffer, neueMails: gesammelt.mails.length })); return 0; }
    const e = uebernehmen(gesammelt.mails);
    console.log(JSON.stringify({ gelesen: gesammelt.mails.length, angelegt: e.angelegt.length, rueckrufe: e.rueckrufe.length, uebersprungen: e.uebersprungen.length }));
    return 0;
  }
  console.error('Befehle: bekannt | uebernehmen --datei <mails.json> | holen [--trocken]');
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => { console.error(e.message); process.exitCode = 1; });
}
