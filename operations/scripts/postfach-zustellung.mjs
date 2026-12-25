#!/usr/bin/env node
/**
 * Zustellungs-Waechter Laden-Postfach (nur lesend, ohne KI):
 *
 *   npm run -s postfach:zustellung              # letzte 3 Tage, Text
 *   npm run -s postfach:zustellung -- --tage 7 --json
 *   npm run -s postfach:zustellung -- --lieferanten [--domain a.example,b.example] [--ohne portal.example]
 *       zusaetzlich alle Mails von Lieferanten-Domains mit Betreff zu AB/Rechnung/Avis/Lieferschein,
 *       auch wenn kein Filter sie erfasst hat ("Filter griff nie" = Luecke im Gmail-Filter).
 *       Domains: Absender des Labels der letzten 90 Tage, --domain und <privat>/lieferanten-domains.json
 *       (Form ["a.example"] oder {"domains": [...], "ohne": [...]}); "ohne" und --ohne nehmen
 *       Absender wie Vergabeportale heraus.
 *
 * Meldet jede Mail, die Gmail (kontakt@) laut Label der Weiterleitungsfilter an verkauf@ geschickt
 * hat und die in keinem Ordner von verkauf@ steht.
 * Der Standardlauf (ohne --tage und --lieferanten, so laeuft der Dienst) merkt sich Fehlendes in
 * <privat>/routinen/dienste/postfach-zustellung-offen.json und meldet es weiter, bis es ankommt,
 * hoechstens MERK_TAGE Tage. Laeufe mit eigenem Zeitraum lassen dieses Gedaechtnis unberuehrt.
 * Exit 0 = alles da, 10 = es fehlt etwas (EXIT_BEFUND), 1 = Absturz,
 * 2 = Abruf nicht moeglich (Zugang fehlt, Server nicht erreichbar). Zugaenge liegen im Privatordner:
 * nachfassen/postfach.json (Gmail) und laden-postfach.json (IONOS), siehe laden-mails.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { privatDir, routinenDir, EXIT_BEFUND } from '../lib/routinen.mjs';
import { lesePostfach } from '../lib/nachfass-versand.mjs';
import { leseLadenZugang, ladenPostfachPfad } from '../lib/laden-mails.mjs';
import { vergleiche, erwartetAusGmail, erwartetAusGmailLieferanten, angekommenAusLaden, berichtText, mitEinemNeuversuch, STANDARD_TAGE, MERK_TAGE,
  leseGemerkt, schreibeGemerkt, teileGemerkt, suchTage, mitGemerkten, naechsterMerkstand } from '../lib/zustellung-abgleich.mjs';

export function argumente(argv) {
  const a = { tage: STANDARD_TAGE, json: false, lieferanten: false, domains: [], ohne: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--tage') a.tage = Math.max(1, Math.min(30, Number(argv[++i]) || STANDARD_TAGE));
    else if (argv[i] === '--json') a.json = true;
    else if (argv[i] === '--lieferanten') a.lieferanten = true;
    else if (argv[i] === '--ohne') a.ohne.push(...String(argv[++i] || '').split(',').map(x => x.trim()).filter(Boolean));
    else if (argv[i] === '--domain') a.domains.push(...String(argv[++i] || '').split(',').map(x => x.trim()).filter(Boolean));
  }
  return a;
}

export const merkPfad = privat => path.join(routinenDir(privat), 'dienste', 'postfach-zustellung-offen.json');

/** `deps` nur fuer Tests: privat, jetzt, gmail, laden, holeErwartet, holeLieferanten, holeAngekommen, warteMs. */
export async function main(argv = process.argv.slice(2), deps = {}) {
  const a = argumente(argv);
  const privat = deps.privat || privatDir();
  const jetzt = deps.jetzt || new Date();
  const holeErwartet = deps.holeErwartet || erwartetAusGmail;
  const holeLieferanten = deps.holeLieferanten || erwartetAusGmailLieferanten;
  const holeAngekommen = deps.holeAngekommen || angekommenAusLaden;
  const gmail = deps.gmail || lesePostfach(path.join(privat, 'nachfassen', 'postfach.json'));
  const laden = deps.laden || leseLadenZugang(ladenPostfachPfad(privat));
  if (!gmail.zugang || !laden.zugang) {
    console.error(`Kein Zugang: ${gmail.zugang ? '' : 'Gmail (nachfassen/postfach.json) '}${laden.zugang ? '' : 'IONOS (laden-postfach.json)'}`.trim());
    return 2;
  }
  // Protokollzeilen auf stderr, damit --json auf stdout lesbar bleibt.
  const mitGedaechtnis = !a.lieferanten && a.tage === STANDARD_TAGE;
  const gelesen = mitGedaechtnis ? leseGemerkt(merkPfad(privat), jetzt) : { offen: [], fehler: null };
  if (gelesen.fehler) console.error(`Gemerkte fehlende Mails: ${gelesen.fehler}`);
  const { aktiv, abgelaufen } = teileGemerkt(gelesen.offen, jetzt);
  // Gemerktes braucht ein weiteres Suchfenster. Scheitert der Abruf damit, nimmt der zweite Versuch das uebliche.
  let fenster = suchTage(aktiv, a.tage, jetzt);
  let verkuerzt = false;
  let erg;
  try {
    let domainsExtra = a.domains;
    let domainsOhne = a.ohne;
    if (a.lieferanten) {
      try {
        const datei = JSON.parse(fs.readFileSync(path.join(privat, 'lieferanten-domains.json'), 'utf8'));
        const nurText = l => (Array.isArray(l) ? l : []).filter(x => typeof x === 'string');
        domainsExtra = [...domainsExtra, ...nurText(Array.isArray(datei) ? datei : datei?.domains)];
        domainsOhne = [...domainsOhne, ...nurText(datei?.ohne)];
      } catch { /* Datei ist optional */ }
    }
    // Beide Abrufe lesen nur; bei Zeitlimit oder Verbindungsabbruch einmal neu statt den Lauf rot zu beenden.
    const [gm, postfach] = await mitEinemNeuversuch(() => Promise.all([
      a.lieferanten
        ? holeLieferanten(gmail.zugang, { tage: a.tage, domainsExtra, domainsOhne })
        : holeErwartet(gmail.zugang, { tage: a.tage }).then(erwartet => ({ erwartet })),
      holeAngekommen(laden.zugang, { tage: fenster, jetzt }),
    ]), {
      warteMs: deps.warteMs,
      melde: (e) => {
        console.error(`Abruf gestoert, zweiter Versuch: ${String(e?.message || e).slice(0, 120)}`);
        verkuerzt = fenster > a.tage;
        fenster = a.tage;
        if (verkuerzt) console.error(`Zweiter Versuch nur mit ${a.tage} Tagen; gemerkte fehlende Mails bleiben unveraendert gemerkt`);
      },
    });
    erg = vergleiche({ erwartet: mitGemerkten(gm.erwartet, aktiv), angekommen: postfach.ids, kopien: postfach.kopien, jetzt });
    if (gm.domains) erg.domains = gm.domains;
  } catch (e) {
    console.error(`Abruf nicht moeglich: ${String(e?.message || e).slice(0, 160)}`);
    return 2;
  }
  // Nach verkuerztem Abruf ist ueber Gemerktes nichts bewiesen: weiter melden, Datei nicht anfassen.
  if (mitGedaechtnis && !verkuerzt) {
    // Obergrenze: die Meldung endet, obwohl der Beleg nie ankam - das muss im Protokoll stehen.
    for (const e of abgelaufen) console.error(`Nach ${MERK_TAGE} Tagen nicht mehr gemeldet, nie in verkauf@ gefunden: ${e.betreff.slice(0, 80)}`);
    const { offen, gefunden } = naechsterMerkstand(aktiv, erg.fehlend, jetzt);
    for (const e of gefunden) console.error(`Inzwischen in verkauf@ gefunden: ${e.betreff.slice(0, 80)}`);
    try { schreibeGemerkt(merkPfad(privat), offen, jetzt); } catch (e) { console.error(`Gemerkte fehlende Mails nicht gespeichert (${e.code || 'Fehler'})`); }
  }
  console.log(a.json ? JSON.stringify(erg, null, 2) : berichtText(erg));
  if (erg.fehlend.length) {
    // Letzte Zeile auf stderr = Hinweis des Befunds im Control Center (dienst-status.mjs --befund 10: gelb, nicht rot).
    const f = erg.fehlend[0];
    console.error(`${erg.fehlend.length} Weiterleitung(en) fehlen bei verkauf@, z. B. ${String(f.betreff || '').slice(0, 80)}`);
  }
  return erg.fehlend.length ? EXIT_BEFUND : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().then(c => process.exit(c));
