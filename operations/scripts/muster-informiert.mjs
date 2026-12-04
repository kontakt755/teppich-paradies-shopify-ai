/**
 * Kunde ueber ein abgesagtes Muster informiert -> Packstation von selbst weiter, ohne KI
 * (Regeln: operations/lib/muster-informiert.mjs).
 *
 *   node operations/scripts/muster-informiert.mjs            # echter Lauf
 *   node operations/scripts/muster-informiert.mjs --trocken  # nur lesen und anzeigen, nichts schreiben
 *
 * Laeuft sonst im Postfach-Takt nach den Muster-Absagen mit (operations/scripts/claude-lauf.mjs).
 * Abschalten: TP_MUSTER_INFORMIERT=aus.
 *
 * Ist die Mail an den Kunden belegt, fuehrt der Lauf aus, was die Knoepfe der Packstation tun - ueber dieselbe
 * Serverlogik (scripts/dashboard-api.mjs), kein zweiter Schreibweg:
 *   - ohneMusterMoeglich  -> "Ohne dieses Muster weiter packen" (aktion ohne-muster) je gesperrte Position;
 *   - sonst umschlagAbschliessbar -> "Kunde ist informiert – abschliessen" (Schritt muster_nicht_verfuegbar);
 *   - sonst nichts, Fall "von Hand".
 * Gesendet wird nie etwas. Im Shop gesperrt wird nur mit TP_MUSTER_ABSAGEN_SPERREN=an (wie bei den Absagen).
 */

import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lesePostfach } from '../lib/nachfass-versand.mjs';
import { nachrichtenNurLesend } from '../lib/imap-lesen.mjs';
import { postfachZugangPfad } from '../lib/postfach-vorpruefung.mjs';
import { absagenPfad, leseAbsagen, schreibeAbsagen } from '../lib/muster-absagen.mjs';
import { VON, offeneFaelle, suche, belegMail, notizText, gesperrteZiele, emailVon } from '../lib/muster-informiert.mjs';
import { ohneMusterMoeglich, umschlagAbschliessbar, musterversandErstattung } from '../../docs/ai-dashboard/lib/muster-packen.mjs';
import { musterKurz } from '../../docs/ai-dashboard/lib/muster-nachfassen.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BENUTZER = Object.freeze({ name: VON, rolle: 'mitarbeiter' });

/** Die Serverlogik des Control Centers, erst bei Bedarf geladen (das Modul ist gross und liest beim Laden den privaten Ordner). */
async function serverApi(privat, env) {
  const { createApi } = await import('../../scripts/dashboard-api.mjs');
  return createApi({ root: ROOT, privatDirPath: privat, env, gh: async () => '' });
}

const packliste = api => {
  const r = api.kundenMusterPacken();
  if (!r?.verfuegbar) throw new Error(r?.hinweis || 'Packstation nicht lesbar');
  return r.kunden || [];
};

/**
 * Fuehrt einen belegten Fall aus. Nach jedem Klick wird die Packliste neu gelesen: "ohne-muster" aendert, was
 * fuer das naechste Muster moeglich ist. Erledigte oder nicht mehr gesperrte Positionen stehen dort nicht mehr.
 * `farben`: die Farben, die die Mail nennt (alle gesperrten Positionen beim Pruefen); ohne Angabe keine Pruefung (nur Tests).
 * @returns {Promise<{status: 'erledigt'|'von-hand'|'nicht-offen', aktionen: string[], grund?: string}>}
 */
export async function fallAusfuehren(api, fall, beleg, { sperren = false, farben = null } = {}) {
  const aktionen = [];
  for (let runde = 0; runde < 50; runde += 1) {
    const ziele = gesperrteZiele(packliste(api), fall.auftrag);
    if (!ziele.length) return { status: aktionen.length ? 'erledigt' : 'nicht-offen', aktionen };
    // Nur die Positionen, deren Farbe die Mail nennt (belegMail): kam seither eine gesperrte dazu, nichts weiter tun.
    if (farben && ziele.some(({ m }) => !farben.includes(String(m.bestellt?.farbe || '').trim()))) {
      return { status: 'von-hand', aktionen, grund: 'Mail nennt nicht alle abgesagten Muster' };
    }
    // Bezahlter Musterversand (Inhaber 19.11.): die 4,99 € erstattet ein Mensch. Der Hinweis dazu haengt am gesperrten
    // Muster und verschwaende mit beiden Wegen - also nichts tun, von Hand (Codex-Review #2596).
    if (ziele.some(({ k, b }) => musterversandErstattung(k).erstatten.some(x => x.orderId === b.orderId))) {
      return { status: 'von-hand', aktionen, grund: 'Musterversand bezahlt – 4,99 € in Shopify erstatten, dann in der Packstation weiter' };
    }
    const ohne = ziele.find(({ k, m }) => ohneMusterMoeglich(k, m));
    if (ohne) {
      // eslint-disable-next-line no-await-in-loop -- nacheinander, jeder Klick aendert die Packliste.
      await api.kundenMusterPackenSchreiben({ aktion: 'ohne-muster', packSchluessel: ohne.k.packSchluessel, lineItemId: ohne.m.lineItemId }, BENUTZER);
      aktionen.push(`ohne Muster weiter: ${musterKurz([{ istMuster: true, titel: ohne.m.bestellt?.titel, farbe: ohne.m.bestellt?.farbe }]).join('') || ohne.m.lineItemId}`);
      continue;
    }
    const ab = ziele.find(({ k }) => umschlagAbschliessbar(k));
    if (ab) {
      const gesperrt = ziele.filter(z => z.b.orderId === ab.b.orderId).map(z => z.m);
      const farben = musterKurz(gesperrt.map(m => ({ istMuster: true, titel: m.bestellt?.titel, farbe: m.bestellt?.farbe }))).join('; ');
      // Mit `muster` sperrt der Schritt die Farben im Shop - das tut die Automatik nur mit TP_MUSTER_ABSAGEN_SPERREN=an.
      // Ohne steht die Farbe in der Notiz wie beim Knopf ("Nicht verfuegbar: … – …").
      const notiz = sperren ? notizText(beleg.datum) : [farben ? `Nicht verfügbar: ${farben}` : null, notizText(beleg.datum)].filter(Boolean).join(' – ');
      // eslint-disable-next-line no-await-in-loop
      await api.einkaufAuftragsstatusSetzen({ aktion: 'schritt', orderId: ab.b.orderId, schritt: 'muster_nicht_verfuegbar', notiz,
        ...(sperren ? { muster: gesperrt.map(m => m.lineItemId) } : {}) }, BENUTZER);
      aktionen.push('abgeschlossen: Muster nicht verfügbar');
      continue;
    }
    // Z. B. eine reine Musterbestellung im selben Umschlag wie eine Bestellung mit Ware: erst dort weiter packen.
    return { status: 'von-hand', aktionen, grund: 'im Umschlag liegt noch eine andere Bestellung – bitte in der Packstation weiter' };
  }
  return { status: 'von-hand', aktionen, grund: 'zu viele Schritte' };
}

/**
 * Ein Lauf. `deps` ersetzt in Tests Postfach und Serverlogik.
 * @returns {Promise<{ok: boolean, meldung: string, vonHand: string[], erledigt: number}>}
 */
export async function musterInformiertLauf({ privat, trocken = false, jetzt = new Date(), env = process.env, deps = {} } = {}) {
  const leer = meldung => ({ ok: true, meldung, vonHand: [], erledigt: 0 });
  if (String(env.TP_MUSTER_INFORMIERT || '').toLowerCase() === 'aus') return leer('abgeschaltet (TP_MUSTER_INFORMIERT=aus)');
  const ablageFile = absagenPfad(privat);
  const faelle = offeneFaelle(leseAbsagen(ablageFile), jetzt);
  if (!faelle.length) return leer('kein offener Fall');
  const zugang = (deps.zugangLesen || lesePostfach)(postfachZugangPfad(privat));
  if (!zugang.zugang) return leer(`übersprungen: kein Postfach-Zugang (${zugang.hinweis || 'nachfassen/postfach.json'})`);
  const api = deps.api || await serverApi(privat, env);

  // 1. Was ist in der Packstation noch offen? Ohne gesperrtes Muster ist nichts zu tun (schon von Hand erledigt).
  const kunden = packliste(api);
  const merken = {};
  const vonHand = [];
  const pruefen = [];
  for (const f of faelle) {
    if (!gesperrteZiele(kunden, f.auftrag).length) { merken[f.schluessel] = { am: jetzt.toISOString(), auftrag: f.auftrag, status: 'nicht-offen' }; continue; }
    const s = suche(emailVon(kunden, f.auftrag), f.seit);
    if (!s) { merken[f.schluessel] = { am: jetzt.toISOString(), auftrag: f.auftrag, status: 'von-hand', grund: 'keine verwendbare E-Mail-Adresse' }; vonHand.push(`${f.auftrag}: keine verwendbare E-Mail-Adresse`); continue; }
    // Jede gesperrte Position zaehlt; ohne Farbe ('') kann die Mail sie nicht nennen -> von Hand (Codex-Review #2596 Runde 2).
    const farben = [...new Set(gesperrteZiele(kunden, f.auftrag).map(z => String(z.m.bestellt?.farbe || '').trim()))];
    pruefen.push({ ...f, email: emailVon(kunden, f.auftrag), farben, suche: s });
  }
  // Genau ein offener Absage-Auftrag je Adresse? Nur dann darf eine Mail ohne Bestellnummer ueber die Farben zaehlen.
  const jeAdresse = new Map();
  for (const f of pruefen) jeAdresse.set(f.email.toLowerCase(), (jeAdresse.get(f.email.toLowerCase()) || 0) + 1);

  // 2. Gesendet-Ordner, eine Verbindung fuer alle Faelle.
  let erledigt = 0;
  let wartet = 0;
  const teile = [];
  if (pruefen.length) {
    const { nachrichten } = await (deps.holen || nachrichtenNurLesend)(zugang.zugang, pruefen.map(f => f.suche));
    for (const f of pruefen) {
      // Alle geholten Mails: zwei Bestellungen desselben Kunden finden dieselbe Mail, IMAP liefert sie nur einmal.
      // belegMail prueft Empfaenger und Datum selbst.
      const beleg = belegMail(nachrichten, { ...f, einzig: jeAdresse.get(f.email.toLowerCase()) === 1 });
      if (!beleg) { wartet += 1; continue; } // Ohne gesendete Mail aendert sich nichts - der naechste Takt fragt wieder.
      if (beleg.ohneBezug || beleg.farbenFehlen) {
        // Mail an die Adresse, aber nicht sicher dieser Auftrag - oder nicht alle abgesagten Muster: nichts geteilt erledigen.
        const grund = beleg.farbenFehlen ? 'Mail nennt nicht alle abgesagten Muster' : 'Mail an den Kunden gehört zu einer anderen oder keiner eindeutigen Bestellung';
        if (!trocken) merken[f.schluessel] = { am: jetzt.toISOString(), auftrag: f.auftrag, mail: beleg.datum, status: 'von-hand', grund };
        vonHand.push(`${f.auftrag}: ${grund}`);
        continue;
      }
      if (trocken) { teile.push(`${f.auftrag}: Kunde am ${beleg.datum.slice(0, 10)} informiert – würde weiter packen`); continue; }
      let r;
      try {
        // eslint-disable-next-line no-await-in-loop -- je Fall nacheinander, ein Fehler haelt die anderen nicht auf.
        r = await fallAusfuehren(api, f, beleg, { farben: f.farben, sperren: String(env.TP_MUSTER_ABSAGEN_SPERREN || '').toLowerCase() === 'an' });
      } catch (e) {
        r = { status: 'fehler', aktionen: [], grund: String(e?.message || e).split('\n')[0].slice(0, 200) };
      }
      merken[f.schluessel] = { am: jetzt.toISOString(), auftrag: f.auftrag, mail: beleg.datum, status: r.status, aktionen: r.aktionen, ...(r.grund ? { grund: r.grund } : {}) };
      if (r.status === 'erledigt') { erledigt += 1; teile.push(`${f.auftrag}: ${r.aktionen.join(', ')}`); }
      if (['von-hand', 'fehler'].includes(r.status)) vonHand.push(`${f.auftrag}: ${r.grund}${r.aktionen.length ? ` (schon: ${r.aktionen.join(', ')})` : ''}`);
    }
  }
  if (!trocken && Object.keys(merken).length) {
    // Frisch lesen: die Absagen desselben Takts stehen schon darin.
    const ablage = leseAbsagen(ablageFile);
    ablage.informiert = { ...(ablage.informiert || {}), ...merken };
    schreibeAbsagen(ablageFile, ablage);
  }
  const text = [
    erledigt ? `Kunde informiert, Packstation weiter: ${teile.join(' · ')}` : trocken && teile.length ? `TROCKEN · ${teile.join(' · ')}` : null,
    wartet ? `${wartet} Fall/Fälle ohne gesendete Mail (wartet)` : null,
    vonHand.length ? `von Hand: ${vonHand.join('; ')}` : null,
  ].filter(Boolean).join(' · ') || `${faelle.length} Fall/Fälle geprüft, nichts zu tun`;
  return { ok: true, meldung: text, vonHand, erledigt };
}

async function main(argv) {
  const trocken = argv.includes('--trocken');
  const privat = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
  const r = await musterInformiertLauf({ privat, trocken });
  console.log(r.meldung);
  return r.ok ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => { console.error(e.message); process.exitCode = 1; });
}
