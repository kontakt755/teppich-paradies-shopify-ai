#!/usr/bin/env node
/**
 * GPS-Fahrten des Vortags aus dem PAJ-Portal holen (w-143, Issue #1451; Mac-Dienst
 * net.teppich-paradies.fahrten, taeglich 9:20, ohne KI):
 *
 *   npm run -s fahrten:abrufen                            fehlende Tage bis gestern ablegen
 *   npm run -s fahrten:abrufen -- --tag 2026-12-14        genau diesen Tag
 *   npm run -s fahrten:abrufen -- --tag 2026-12-14 --trocken   nur Summen zeigen, nichts schreiben
 *
 * Ablage: $TP_PRIVAT_DIR/fahrten/JJJJ-MM-TT.json (Rechte 600), nach 90 Tagen geloescht. Enthaelt Orte
 * und ist auf Mitarbeiter beziehbar: nie ins Repository, in PRs, Issues oder Protokolle. Protokoll und
 * Status nennen deshalb nur die Zahl der Fahrzeuge. Zweck ist die Auftragskalkulation.
 *
 * Nur lesend: ausser der Anmeldung sind ausschliesslich die zwei GET-Endpunkte in ERLAUBT moeglich.
 * Zugang: Schluesselbund, Dienst tp-paj-gps (Konto = Portal-Anmeldung). Eine abgelehnte Anmeldung wird
 * nie wiederholt; sonst hoechstens ein zweiter Versuch je Lauf.
 *
 * Dieselpreis: Mittel der offenen Tankstellen im Umkreis von Tankerkoenig (Daten der MTS-K, CC BY 4.0,
 * https://creativecommons.tankerkoenig.de), Schluesselbund-Dienst tp-tankerkoenig. Umkreis und Verbrauch
 * stehen in $TP_PRIVAT_DIR/fahrten/einstellungen.json:
 *   { "umkreis": { "lat": 0, "lng": 0, "radiusKm": 10 }, "verbrauchL100km": { "<Fahrzeugname>": null } }
 * Fehlt etwas davon, bleiben die Kosten leer.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { setTimeout as warten } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { privatDir, berlinZeit, schreibStatus } from '../operations/lib/routinen.mjs';
import { stoerungMitteilung } from '../operations/lib/mac-mitteilung.mjs';
import { auswerten, dieselMittel, gueltigerTag, spritkosten, tagesgrenzen, tagPlus } from '../operations/lib/fahrten.mjs';

export const TITEL = 'GPS-Fahrten';
export const AUFBEWAHREN_TAGE = 90;
export const NACHHOLEN_TAGE = 7;
const PAJ = 'https://connect.paj-gps.de/api/v1/';
const TANKERKOENIG = 'https://creativecommons.tankerkoenig.de/json/list.php';
const ERLAUBT = [/^device$/, /^trackerdata\/\d+\/date_range\?dateStart=\d+&dateEnd=\d+&gps=1$/];
const PAUSE_MS = 30_000;
const TAGESDATEI = /^(\d{4}-\d\d-\d\d)\.json$/;

class Abruffehler extends Error {
  constructor(art, text) { super(text); this.art = art; }
}

/** Passwort und Konto aus dem Schluesselbund; null, wenn der Eintrag fehlt. Fehlertexte von `security` gehen nie weiter. */
export function ausSchluesselbund(dienst, lauf = args => execFileSync('/usr/bin/security', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20_000 })) {
  try {
    const konto = /"acct"<blob>="([^"]*)"/.exec(lauf(['find-generic-password', '-s', dienst]))?.[1] || null;
    const geheim = lauf(['find-generic-password', '-s', dienst, '-w']).replace(/\n$/, '');
    return geheim ? { konto, geheim } : null;
  } catch { return null; }
}

/** Abruf mit Zeitlimit; Netzfehler, 429 und 5xx teilen sich einen einzigen zweiten Versuch je Lauf. Nie URL oder Antwort im Fehlertext. */
export function abrufer({ fetchImpl = fetch, pauseMs = PAUSE_MS } = {}) {
  let uebrig = 1;
  return async function hole(wer, url, optionen = {}) {
    for (;;) {
      let grund;
      try {
        const r = await fetchImpl(url, { ...optionen, redirect: 'error', signal: AbortSignal.timeout(60_000) });
        if (r.ok) {
          try { return await r.json(); } catch { throw new Abruffehler('antwort', `${wer}: Antwort ist nicht lesbar.`); }
        }
        if (r.status !== 429 && r.status < 500) throw new Abruffehler(r.status === 401 || r.status === 403 ? 'anmeldung' : 'antwort', `${wer} antwortet mit HTTP ${r.status}.`);
        grund = `${wer} antwortet mit HTTP ${r.status}.`;
      } catch (e) {
        if (e instanceof Abruffehler) throw e;
        grund = `${wer} ist nicht erreichbar.`;
      }
      if (uebrig < 1) throw new Abruffehler('netz', grund);
      uebrig -= 1;
      await warten(pauseMs);
    }
  };
}

/** Angemeldeter, nur lesender Zugriff auf das Portal. */
export async function pajAnmelden(hole, zugang) {
  if (!zugang?.konto || !zugang.geheim) throw new Abruffehler('zugang', 'PAJ-Zugang fehlt im Schlüsselbund (Dienst tp-paj-gps).');
  const antwort = await hole('PAJ-Anmeldung', `${PAJ}login`, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ email: zugang.konto, password: zugang.geheim }),
  });
  const token = antwort?.success?.token;
  if (typeof token !== 'string' || !token) throw new Abruffehler('anmeldung', 'PAJ-Anmeldung wurde abgelehnt.');
  return async function lies(pfad) {
    if (!ERLAUBT.some(e => e.test(pfad))) throw new Error('Nur lesende PAJ-Endpunkte sind erlaubt.');
    const j = await hole('PAJ-Portal', PAJ + pfad, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
    if (!Array.isArray(j?.success)) throw new Abruffehler('antwort', 'PAJ-Portal: Antwort hat ein unbekanntes Format.');
    return j.success;
  };
}

export async function holeTag(lies, geraete, tag) {
  const grenzen = tagesgrenzen(tag);
  const fahrzeuge = [];
  for (const g of geraete) {
    const roh = await lies(`trackerdata/${g.id}/date_range?dateStart=${grenzen.von}&dateEnd=${grenzen.bis - 1}&gps=1`);
    const werte = auswerten(roh, grenzen);
    if (roh.length && !werte.punkte) throw new Abruffehler('antwort', 'PAJ-Portal: Positionen geliefert, aber keine ist auswertbar.');
    fahrzeuge.push({ name: String(g.name), ...werte });
  }
  return fahrzeuge;
}

export function liesEinstellungen(ordner) {
  let text;
  try { text = fs.readFileSync(path.join(ordner, 'einstellungen.json'), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
  try { return JSON.parse(text); } catch { throw new Abruffehler('einstellungen', 'fahrten/einstellungen.json ist nicht lesbar.'); }
}

/** { preis, hinweis, fehler }: Ohne Schluessel oder Umkreis nur ein Hinweis, ein gescheiterter Abruf ist ein Fehler. */
export async function holeDiesel(hole, schluessel, umkreis, jetzt) {
  if (!schluessel?.geheim) return { preis: null, hinweis: 'Dieselpreis fehlt: Tankerkönig-Schlüssel nicht hinterlegt' };
  const { lat, lng, radiusKm = 10 } = umkreis || {};
  if (![lat, lng, radiusKm].every(Number.isFinite) || radiusKm <= 0 || radiusKm > 25) return { preis: null, hinweis: 'Dieselpreis fehlt: Umkreis nicht eingestellt' };
  try {
    const frage = new URLSearchParams({ lat, lng, rad: radiusKm, sort: 'dist', type: 'diesel', apikey: schluessel.geheim });
    const mittel = dieselMittel(await hole('Tankerkönig', `${TANKERKOENIG}?${frage}`));
    return { preis: { ...mittel, radiusKm, abgerufen: jetzt.toISOString(), quelle: 'Tankerkönig / MTS-K, CC BY 4.0' } };
  } catch (e) {
    return { preis: null, fehler: e.message };
  }
}

const vorhandeneTage = ordner => {
  try { return fs.readdirSync(ordner).map(n => TAGESDATEI.exec(n)?.[1]).filter(Boolean).sort(); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
};

/**
 * Gestern, dazu Tage, die seit der letzten Datei fehlen (Mac war aus), hoechstens sieben. Ohne jede
 * Datei nur gestern: der erste Lauf holt keine Fahrten aus der Zeit vor dem Einschalten nach.
 */
export function offeneTage(vorhanden, heute) {
  const gestern = tagPlus(heute, -1);
  const letzter = vorhanden.filter(t => t <= gestern).at(-1);
  if (!letzter) return [gestern];
  const tage = [];
  for (let t = gestern; t > letzter && tage.length < NACHHOLEN_TAGE; t = tagPlus(t, -1)) tage.unshift(t);
  return tage;
}

export function raeumeAuf(ordner, heute) {
  const grenze = tagPlus(heute, -AUFBEWAHREN_TAGE);
  const alt = vorhandeneTage(ordner).filter(t => t < grenze);
  for (const t of alt) fs.rmSync(path.join(ordner, `${t}.json`), { force: true });
  return alt.length;
}

function schreibe(ordner, tag, inhalt) {
  fs.mkdirSync(ordner, { recursive: true, mode: 0o700 });
  const datei = path.join(ordner, `${tag}.json`);
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(inhalt, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

function argumente(argv) {
  const a = { tag: null, trocken: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--trocken') a.trocken = true;
    else if (argv[i] === '--tag' && gueltigerTag(argv[i + 1] || '')) a.tag = argv[i += 1];
    else return null;
  }
  return a;
}

/** Exit 0 = abgelegt oder nichts offen, 1 = Stoerung, 2 = falscher Aufruf. */
export async function main(argv = process.argv.slice(2), deps = {}) {
  const env = deps.env || process.env;
  const aus = deps.aus || console.log;
  const fehlerAus = deps.fehler || console.error;
  const jetzt = deps.jetzt || new Date();
  const geheimnis = deps.geheimnis || ausSchluesselbund;
  const a = argumente(argv);
  const heute = berlinZeit(jetzt).datum;
  if (!a || (a.tag && a.tag >= heute)) { fehlerAus('Aufruf: paj-fahrten.mjs [--tag JJJJ-MM-TT (vor heute)] [--trocken]'); return 2; }
  const privat = privatDir(env);
  const ordner = path.join(privat, 'fahrten');
  const stoerung = (art, text) => {
    fehlerAus(`${jetzt.toISOString()} GPS-Fahrten FEHLER: ${text}`);
    if (a.trocken) return 1;
    const { mitteilen } = schreibStatus(privat, 'fahrten', { ok: false, art, meldung: text, hinweis: null }, jetzt);
    if (mitteilen) (deps.melde || stoerungMitteilung)(TITEL, text);
    return 1;
  };
  try {
    // Zuerst loeschen: die Frist gilt auch, wenn das Portal gerade nicht antwortet.
    if (!a.trocken) raeumeAuf(ordner, heute);
    const tage = a.tag ? [a.tag] : offeneTage(vorhandeneTage(ordner), heute);
    const einstellungen = liesEinstellungen(ordner);
    const hole = abrufer(deps);
    let diesel = {};
    let anzahl = 0;
    let ohneMeldung = 0;
    if (tage.length) {
      const lies = await pajAnmelden(hole, geheimnis('tp-paj-gps'));
      const geraete = await lies('device');
      if (!geraete.length || geraete.some(g => !/^\d+$/.test(String(g?.id)) || !g.name)) throw new Abruffehler('antwort', 'PAJ-Portal liefert keine brauchbare Geräteliste.');
      anzahl = geraete.length;
      const gestern = tagPlus(heute, -1);
      // Es gibt nur den Preis von jetzt: fuer nachgeholte aeltere Tage bleibt er leer.
      if (tage.includes(gestern)) diesel = await holeDiesel(hole, geheimnis('tp-tankerkoenig'), einstellungen.umkreis, jetzt);
      for (const tag of tage) {
        const preis = tag === gestern ? diesel.preis : null;
        const fahrzeuge = (await holeTag(lies, geraete, tag)).map(f => {
          const verbrauchL100km = einstellungen.verbrauchL100km?.[f.name] ?? null;
          return { ...f, verbrauchL100km, spritkostenEur: spritkosten(f.km, verbrauchL100km, preis?.eurJeLiter) };
        });
        ohneMeldung += fahrzeuge.filter(f => f.bewegung === 'keine-meldung').length;
        if (a.trocken) {
          for (const f of fahrzeuge) aus(`TROCKENLAUF ${tag} ${f.name} (${f.bewegung}): ${f.km ?? '–'} km, ${f.fahrzeitMin ?? '–'} Min. Fahrzeit, ${f.fahrten.length} Fahrten, ${f.standzeiten.length} Standzeiten, ${f.luecken.length} Lücken, ${f.verworfen} von ${f.punkte + f.verworfen} Punkten verworfen`);
        } else schreibe(ordner, tag, { schema: 1, tag, abgerufen: jetzt.toISOString(), dieselpreis: preis ?? null, fahrzeuge });
      }
    }
    if (diesel.fehler) return stoerung('dieselpreis', `Fahrten abgelegt, Dieselpreis fehlt: ${diesel.fehler}`);
    if (a.trocken) return 0;
    const text = tage.length ? `${tage.length} Tag(e), ${anzahl} Fahrzeuge abgelegt${ohneMeldung ? `, ${ohneMeldung}× keine Meldung vom Tracker` : ''}` : 'nichts offen';
    aus(`${jetzt.toISOString()} GPS-Fahrten: ${text}${diesel.hinweis ? ` (${diesel.hinweis})` : ''}.`);
    schreibStatus(privat, 'fahrten', { ok: true, art: null, meldung: text, hinweis: diesel.hinweis ?? null }, jetzt);
    return 0;
  } catch (e) {
    // Fremde Fehlertexte koennten Pfade oder Daten enthalten: nur die eigenen weitergeben.
    return stoerung(e instanceof Abruffehler ? e.art : 'lauf', e instanceof Abruffehler ? e.message : `unerwarteter Fehler (${e.code || e.name})`);
  }
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  process.exitCode = await main();
}
