/**
 * Muster-Absage -> Gmail-Entwurf an den Kunden; gesendet -> Packstation weiter. Ohne KI, ohne Textdeutung
 * (Regeln: operations/lib/muster-entwurf.mjs, Werkbank w-561).
 *
 *   node operations/scripts/muster-entwurf.mjs            # echter Lauf (Entwurf ablegen, "gesendet" vermerken)
 *   node operations/scripts/muster-entwurf.mjs --trocken  # nur zeigen, was entstuende - nichts ablegen, nichts vermerken
 *
 * Laeuft sonst im Postfach-Takt nach den Muster-Absagen mit (operations/scripts/claude-lauf.mjs).
 * Abschalten: TP_MUSTER_ENTWURF=aus.
 *
 * Je Takt:
 *   0. Gemerkte, aber nicht bestaetigte Entwuerfe (Abbruch, Zeitueberschreitung): im Postfach suchen; fehlen sie, die
 *      Positionen frisch pruefen und nur dann mit derselben Message-ID erneut ablegen.
 *   1. Fuer jeden offenen Entwurf seinen Gmail-Faden (X-GM-THRID) und seine Message-ID im Ordner "Gesendet" suchen
 *      (IMAP, nur lesend). Gesendet: in muster-absagen.json als 'gesendet' vermerken. Gebucht wird in der Packstation
 *      NICHT hier, sondern im laufenden Dashboard-Dienst (packstationNachziehen) - dessen Ergebnis liest der Takt und meldet.
 *   2. Neue Entwuerfe: erst merken, dann per IMAP APPEND in den Entwuerfe-Ordner (lib/mail-entwuerfe.mjs, entwurfAblegen),
 *      danach per Suche bestaetigen und den Faden merken. Es gibt hier keinen SMTP-Aufruf; APPEND geht nur in den
 *      Ordner mit \Drafts.
 * Die Serverlogik (createApi) nutzt der Takt nur lesend: Packliste und Textvorlage.
 */

import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { lesePostfach } from '../lib/nachfass-versand.mjs';
import { suchenNurLesend, mitNurLesen } from '../lib/imap-lesen.mjs';
import { entwurfAblegen } from '../lib/mail-entwuerfe.mjs';
import { baueNachricht } from '../lib/smtp.mjs';
import { postfachZugangPfad } from '../lib/postfach-vorpruefung.mjs';
import { absagenPfad, leseAbsagen, schreibeAbsagen, offeneMusterJeSku } from '../lib/muster-absagen.mjs';
import { abgeschaltet, absagenJeAuftrag, planeEntwuerfe, offeneEntwuerfe, abgelaufeneEntwuerfe, gesendetSuchen, vorhandenSuche, gesperrteDes, skuJePosition, fallSchluessel, lesePackstation, packstationPfad } from '../lib/muster-entwurf.mjs';
import { ladeModell } from './muster-absagen.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const kurzFehler = e => String(e?.message || e).split('\n')[0].slice(0, 200);
/** So lange darf der Dienst fuer das Buchen brauchen, dann sagt der Takt es. */
const DIENST_WARTEN_MS = 2 * 3600_000;

/** Die Serverlogik des Control Centers (nur lesend), erst bei Bedarf geladen (das Modul ist gross). */
async function serverApi(privat, env) {
  const { createApi } = await import('../../scripts/dashboard-api.mjs');
  return createApi({ root: ROOT, privatDirPath: privat, env, gh: async () => '' });
}

const packliste = api => {
  const r = api.kundenMusterPacken();
  if (!r?.verfuegbar) throw new Error(r?.hinweis || 'Packstation nicht lesbar');
  return r.kunden || [];
};

/** Aenderungen an `entwuerfe` frisch einlesen und schreiben: die Absagen desselben Takts stehen schon darin. */
function speichere(file, setzen = {}, entfernen = []) {
  const ablage = leseAbsagen(file);
  ablage.entwuerfe = { ...(ablage.entwuerfe || {}), ...setzen };
  for (const s of entfernen) delete ablage.entwuerfe[s];
  schreibeAbsagen(file, ablage);
  return ablage;
}

/**
 * Wo liegt unsere Nachricht? Nur lesend: Suche nach der Message-ID ueberall, dazu X-GM-THRID (Faden).
 * @returns {Promise<{gefunden: boolean, thread: string|null}>}
 */
export function fadenSuchen(zugang, messageId) {
  return mitNurLesen(zugang, async s => {
    const uids = await s.suche(vorhandenSuche(messageId));
    if (!uids.length) return { gefunden: false, thread: null };
    const daten = await s.daten(uids);
    return { gefunden: true, thread: daten.find(d => d.thread)?.thread || null };
  }, { zeitLimitMs: 60_000 });
}

/**
 * Ein Lauf. `deps` ersetzt in Tests Postfach, Serverlogik und Bestellmodell.
 * @returns {Promise<{ok: boolean, meldung: string, vonHand: string[], hinweise: string[], angelegt: number, erledigt: number}>}
 */
export async function musterEntwurfLauf({ privat, trocken = false, jetzt = new Date(), env = process.env, deps = {} } = {}) {
  const leer = meldung => ({ ok: true, meldung, vonHand: [], hinweise: [], angelegt: 0, erledigt: 0 });
  if (abgeschaltet(env)) return leer('abgeschaltet (TP_MUSTER_ENTWURF=aus)');
  const file = absagenPfad(privat);
  let ablage = leseAbsagen(file);
  // Ueber 30 Tage: bleibt stehen (kein neuer Entwurf fuer dieselben Positionen), wird nur nicht mehr gesucht.
  const alt = abgelaufeneEntwuerfe(ablage, jetzt);
  if (alt.length && !trocken) ablage = speichere(file, Object.fromEntries(alt.map(s => [s, { ...ablage.entwuerfe[s], status: 'abgelaufen' }])));
  const wartenAufDienst = Object.values(ablage.entwuerfe || {}).some(e => e?.status === 'gesendet');
  if (!offeneEntwuerfe(ablage, jetzt).length && !absagenJeAuftrag(ablage, jetzt).size && !wartenAufDienst) return leer('nichts zu tun');
  const zugang = (deps.zugangLesen || lesePostfach)(postfachZugangPfad(privat));
  if (!zugang.zugang) return leer(`übersprungen: kein Postfach-Zugang (${zugang.hinweis || 'nachfassen/postfach.json'})`);
  const api = deps.api || await serverApi(privat, env);
  const sperren = String(env.TP_MUSTER_ABSAGEN_SPERREN || '').toLowerCase() === 'an';
  const ablegen = deps.ablegen || entwurfAblegen;
  const faden = deps.faden || fadenSuchen;
  const vonHand = [];
  const hinweise = [];
  const teile = [];
  let erledigt = 0;
  let angelegt = 0;
  let wartet = 0;
  let ok = true;

  /**
   * Ablegen mit Gegenprobe. Vorher gemerkt (abgelegt: false, mit `nachricht`), dann - wenn es die Nachricht nicht
   * schon gibt - APPEND mit derselben Message-ID, danach suchen. Gefunden: Faden merken, Nachricht aus der Merkliste.
   * Nicht gefunden oder Fehler: bleibt gemerkt, der naechste Takt prueft und legt erneut ab (kein zweiter Entwurf).
   */
  const sichern = async (schluessel, e, { schonVersucht }) => {
    let abgelegtJetzt = false;
    try {
      let f = schonVersucht ? await faden(zugang.zugang, e.messageId) : { gefunden: false };
      if (!f.gefunden && schonVersucht) {
        // Vor dem erneuten Ablegen frisch pruefen (Codex-Review #2601): kommt das Muster doch oder ist die Bestellung
        // erledigt, entsteht kein Entwurf mehr. Hat sich nur ein Teil geaendert, plant der Takt neu (Text passt nicht mehr).
        const noch = new Set(gesperrteDes(packliste(api), e.orderId).map(z => z.m.lineItemId));
        const bleiben = e.lineItemIds.filter(id => noch.has(id));
        if (!bleiben.length) {
          const { nachricht, ...rest } = e;
          speichere(file, { [schluessel]: { ...rest, status: 'nicht-offen', grund: 'vor dem erneuten Ablegen nicht mehr gesperrt oder erledigt' } });
          teile.push(`${e.auftrag}: kein Entwurf mehr nötig (Muster nicht mehr gesperrt oder erledigt)`);
          return false;
        }
        if (bleiben.length !== e.lineItemIds.length) {
          speichere(file, {}, [schluessel]);
          return false;
        }
      }
      if (!f.gefunden) {
        const { daten } = baueNachricht({ von: { name: zugang.zugang.absenderName, adresse: zugang.zugang.absender }, an: [e.nachricht.an],
          betreff: e.nachricht.betreff, text: e.nachricht.text, messageId: e.messageId, datum: new Date(e.am) });
        await ablegen(zugang.zugang, daten);
        abgelegtJetzt = true;
        f = await faden(zugang.zugang, e.messageId);
      }
      if (!f.gefunden) {
        ok = false;
        vonHand.push(`${e.auftrag}: Entwurf nach dem Ablegen nicht gefunden – nächster Takt prüft erneut`);
        return abgelegtJetzt;
      }
      const { nachricht, ...rest } = e;
      speichere(file, { [schluessel]: { ...rest, abgelegt: true, thread: f.thread || null } });
      if (!f.thread) hinweise.push(`${e.auftrag}: Gmail-Faden nicht ermittelt – „gesendet“ nur über die Message-ID erkennbar`);
    } catch (err) {
      ok = false;
      vonHand.push(`${e.auftrag}: Entwurf nicht sicher angelegt (${kurzFehler(err)}) – nächster Takt prüft erneut`);
    }
    return abgelegtJetzt;
  };

  // 0. Gemerkt, aber nicht als abgelegt bestaetigt (Abbruch, Zeitueberschreitung): erst pruefen, dann ggf. erneut ablegen.
  if (!trocken) {
    for (const e of offeneEntwuerfe(ablage, jetzt).filter(x => x.abgelegt === false && x.nachricht)) {
      const { schluessel, ...eintrag } = e;
      // eslint-disable-next-line no-await-in-loop -- je Entwurf nacheinander.
      if (await sichern(schluessel, eintrag, { schonVersucht: true })) angelegt += 1;
    }
    ablage = leseAbsagen(file);
  }

  // 1. Gesendet? Eine Verbindung fuer alle offenen Entwuerfe, nur lesend: eigene Message-ID oder Faden in "Gesendet".
  const offen = offeneEntwuerfe(ablage, jetzt);
  if (offen.length) {
    const suchen = offen.map(e => gesendetSuchen(e));
    let treffer = null;
    try { treffer = await (deps.suchen || suchenNurLesend)(zugang.zugang, suchen.flat()); }
    catch (e) { ok = false; teile.push(`Gesendet-Suche gescheitert (${kurzFehler(e)})`); }
    let i0 = 0;
    for (const [i, e] of offen.entries()) {
      const meine = treffer ? treffer.slice(i0, i0 + suchen[i].length) : null;
      i0 += suchen[i].length;
      if (!meine?.some(t => t?.length)) { if (treffer) wartet += 1; continue; } // nicht gesendet: der naechste Takt fragt wieder
      if (trocken) { teile.push(`${e.auftrag}: Entwurf gesendet – Packstation würde weiter packen`); continue; }
      const { schluessel, nachricht, ...eintrag } = e;
      // Gebucht wird im Dashboard-Dienst (packstationNachziehen); `sperren` nimmt er von hier mit.
      speichere(file, { [schluessel]: { ...eintrag, status: 'gesendet', gesendetAm: jetzt.toISOString(), sperren } });
      teile.push(`${e.auftrag}: Entwurf gesendet – Packstation folgt`);
    }
  }

  // 1b. Was der Dashboard-Dienst gebucht hat: uebernehmen und melden (jeder Fall einmal).
  if (!trocken) {
    ablage = leseAbsagen(file);
    const gesendet = Object.entries(ablage.entwuerfe || {}).filter(([, e]) => e?.status === 'gesendet');
    if (gesendet.length) {
      let stand = null;
      try { stand = lesePackstation(packstationPfad(privat)); } catch (e) { ok = false; teile.push(`Packstation-Ergebnis nicht lesbar (${kurzFehler(e)})`); }
      const setzen = {};
      for (const [schluessel, e] of gesendet) {
        const r = stand?.faelle?.[schluessel];
        // "in-arbeit" ist kein Ergebnis: der Dienst bucht gerade, der naechste Takt holt es.
        if (!r || r.status === 'in-arbeit') {
          if (stand && Date.parse(e.gesendetAm || '') < jetzt.getTime() - DIENST_WARTEN_MS) hinweise.push(`${e.auftrag}: gesendet, die Packstation hat es noch nicht gebucht – läuft der Dashboard-Dienst?`);
          continue;
        }
        setzen[schluessel] = { ...e, status: r.status, gebuchtAm: r.am, aktionen: r.aktionen || [], ...(r.grund ? { grund: r.grund } : {}) };
        if (r.status === 'erledigt') { erledigt += 1; teile.push(`${e.auftrag}: Kunde informiert, ${(r.aktionen || []).join(', ')}`); }
        if (['von-hand', 'fehler'].includes(r.status)) vonHand.push(`${e.auftrag}: Entwurf gesendet, ${r.grund}${r.aktionen?.length ? ` (schon: ${r.aktionen.join(', ')})` : ''}`);
      }
      if (Object.keys(setzen).length) speichere(file, setzen);
    }
  }

  // 2. Neue Entwuerfe aus sicheren Absagen.
  ablage = leseAbsagen(file);
  if (absagenJeAuftrag(ablage, jetzt).size) {
    let plan = [];
    try {
      const modell = (deps.modell || ladeModell)(privat, jetzt);
      // Kontaktadresse der Bestellung selbst (order.email), nicht das Kundenprofil (Codex-Review #2601).
      const emails = new Map((modell.auftraege || []).map(a => [String(a.id), a.details?.kunde?.bestellEmail || null]));
      let vorlage = null;
      try { vorlage = api.kundenMusterTexte?.()?.nichtVerfuegbar || null; } catch { vorlage = null; }
      plan = planeEntwuerfe({ ablage, kunden: packliste(api), skuVon: skuJePosition(offeneMusterJeSku(modell)), emailVon: id => emails.get(String(id)), vorlage, jetzt });
    } catch (e) { ok = false; teile.push(`Entwürfe nicht geplant (${kurzFehler(e)})`); }
    const domain = String(zugang.zugang.absender || '').split('@')[1] || 'teppich-paradies.net';
    for (const p of plan) {
      const schluessel = fallSchluessel(p.orderId, p.lineItemIds);
      const basis = { auftrag: p.auftrag, orderId: p.orderId, lineItemIds: p.lineItemIds, am: jetzt.toISOString() };
      if (p.art === 'von-hand') {
        vonHand.push(`${p.auftrag}: ${p.grund}`);
        if (!trocken) speichere(file, { [schluessel]: { ...basis, status: 'von-hand', grund: p.grund } });
        continue;
      }
      if (trocken) { teile.push(`${p.auftrag}: Entwurf „${p.betreff}“ (${p.lineItemIds.length} Muster)`); continue; }
      // Erst merken, dann ablegen: bricht der Lauf ab oder laeuft das Ablegen in eine Zeitueberschreitung, prueft der
      // naechste Takt mit derselben Message-ID, ob es den Entwurf schon gibt - nie ein zweiter Entwurf.
      const eintrag = { ...basis, status: 'entwurf', messageId: `<muster-absage.${randomUUID()}@${domain}>`, abgelegt: false,
        nachricht: { an: p.email, betreff: p.betreff, text: p.text } };
      speichere(file, { [schluessel]: eintrag });
      // eslint-disable-next-line no-await-in-loop -- je Entwurf nacheinander, ein Fehler haelt die anderen nicht auf.
      if (await sichern(schluessel, eintrag, { schonVersucht: false })) { angelegt += 1; teile.push(`${p.auftrag}: Entwurf an den Kunden angelegt`); }
    }
  }
  const text = [
    trocken && teile.length ? `TROCKEN · ${teile.join(' · ')}` : teile.join(' · ') || null,
    vonHand.length ? `von Hand: ${vonHand.join('; ')}` : null,
    hinweise.length ? `Hinweis: ${hinweise.join('; ')}` : null,
    wartet ? `${wartet} Entwurf/Entwürfe noch nicht gesendet` : null,
  ].filter(Boolean).join(' · ') || 'nichts zu tun';
  return { ok, meldung: text, vonHand, hinweise, angelegt, erledigt };
}

async function main(argv) {
  const trocken = argv.includes('--trocken');
  const privat = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
  const r = await musterEntwurfLauf({ privat, trocken });
  console.log(r.meldung);
  return r.ok ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => { console.error(e.message); process.exitCode = 1; });
}
