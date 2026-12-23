#!/usr/bin/env node
/**
 * Antwort-Entwuerfe ohne claude.ai-Konnektor (Werkbank w-698, Gesamtplan 15.12.2026): die beiden Skript-Schritte
 * um Claudes Einordnung. Regeln und Ablauf: operations/lib/entwuerfe-lokal.mjs.
 *
 *   npm run -s entwuerfe:lokal -- vorbereiten [--aus <ordner>]
 *       Neue Mails des Postfachs nur lesend per IMAP holen und fuer Claude ablegen:
 *       <ordner>/eingang.json (was Claude liest) und <ordner>/gesammelt.json (was nur das Skript braucht).
 *   npm run -s entwuerfe:lokal -- anlegen --datei <entscheidungen.json> [--aus <ordner>] [--trocken]
 *       Claudes Entscheidungen pruefen (Regeln der Wache), Entwuerfe per IMAP APPEND ablegen, Labels setzen,
 *       Messung schreiben. --trocken legt nichts ab und setzt kein Label (die Messung entsteht ebenfalls nicht).
 *
 * Ausgabe nur Zahlen. Exit 0 = ok, 2 = Fehler (nichts Halbes: die Mails kommen im naechsten Takt wieder).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mitNurLesen } from '../lib/imap-lesen.mjs';
import { labelSetzen } from '../lib/imap-label.mjs';
import { entwurfAblegen } from '../lib/mail-entwuerfe.mjs';
import { lesePostfach } from '../lib/nachfass-versand.mjs';
import { bekannt, bekanntAktuell } from '../lib/postfach-entwuerfe.mjs';
import { schreibeEingang, sammleEntwuerfe, wendeAn } from '../lib/entwuerfe-lokal.mjs';

const privat = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
const args = process.argv.slice(2);
const wert = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] ?? '' : null; };
const ordner = wert('--aus') || path.join(privat, 'routinen', 'postfach-entwuerfe', 'arbeit-lokal');

function schreibe(datei, daten) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(daten)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

async function main() {
  const befehl = args[0];
  const zug = lesePostfach(path.join(privat, 'nachfassen', 'postfach.json'));
  if (!zug.zugang) { console.error(`kein Postfach-Zugang (${zug.hinweis || 'nachfassen/postfach.json'})`); return 2; }
  if (befehl === 'vorbereiten') {
    const g = await mitNurLesen(zug.zugang, s => sammleEntwuerfe(s, { bekannteIds: bekannt(privat).mailIds, threadsMitEntwurf: bekanntAktuell(privat).threadsMitEntwurf }));
    schreibeEingang(ordner, g);
    schreibe(path.join(ordner, 'gesammelt.json'), g);
    const neu = g.verlaeufe.reduce((n, v) => n + v.neueIds.length, 0);
    console.log(JSON.stringify({ verlaeufe: g.verlaeufe.length, neueMails: neu, rest: g.rest, hatEntwurf: g.verlaeufe.filter(v => v.hatEntwurf).length, beantwortet: g.verlaeufe.filter(v => v.beantwortet).length }));
    return 0;
  }
  if (befehl === 'anlegen') {
    const datei = wert('--datei');
    if (!datei) { console.error('--datei <entscheidungen.json> fehlt'); return 2; }
    const trocken = args.includes('--trocken');
    const g = JSON.parse(fs.readFileSync(path.join(ordner, 'gesammelt.json'), 'utf8'));
    const entscheidungen = JSON.parse(fs.readFileSync(datei, 'utf8'));
    const ablegen = trocken ? async () => {} : entwurfAblegen;
    const label = trocken ? async (z, ids) => ({ gesetzt: ids, fehlt: [] }) : labelSetzen;
    if (trocken) process.env.TP_PRIVAT_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'entw-trocken-'));
    const r = await wendeAn({ privat: trocken ? process.env.TP_PRIVAT_DIR : privat, gesammelt: g, entscheidungen, zugang: zug.zugang, ablegen, label });
    // Eingang und Verlaeufe enthalten Kundendaten: nach dem Anlegen weg.
    if (!trocken) for (const n of fs.readdirSync(ordner)) if (/^(eingang|gesammelt|verlauf-\d+)\.json$/.test(n)) fs.rmSync(path.join(ordner, n), { force: true });
    console.log(JSON.stringify({ trocken, entwuerfe: r.entwuerfe, labels: r.labels, abgelehnt: r.abgelehnt.length, gruende: [...new Set(r.abgelehnt)], messung: r.messung }));
    return 0;
  }
  console.error('Befehle: vorbereiten [--aus <ordner>] | anlegen --datei <json> [--aus <ordner>] [--trocken]');
  return 2;
}

main().then(c => { process.exitCode = c; }, e => { console.error(`entwuerfe-lokal: ${String(e?.message || e).slice(0, 200)}`); process.exitCode = 2; });
