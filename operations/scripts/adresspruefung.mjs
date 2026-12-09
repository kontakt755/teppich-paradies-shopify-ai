/**
 * Adresspruefung beim Bestelleingang (Regeln: operations/lib/adresspruefung.mjs). Laeuft im Sync-Dienst nach jedem
 * Bestellungen-Abgleich, ohne KI.
 *
 *   node operations/scripts/adresspruefung.mjs --trocken [--tage 90]   # nur zaehlen und zeigen, nichts schreiben
 *   node operations/scripts/adresspruefung.mjs                         # echter Lauf
 *
 * Je Bestellung hoechstens ein Fall: er merkt sich in adresspruefung.json (erst merken, dann ablegen), legt einen
 * Gmail-ENTWURF an den Kunden ab (IMAP APPEND in den Entwuerfe-Ordner, nie gesendet) und erscheint als rotes To-do.
 * Abschalten: TP_ADRESSPRUEFUNG=aus. Ohne Postfach-Zugang entsteht nur das To-do.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { lesePostfach } from '../lib/nachfass-versand.mjs';
import { entwurfAblegen } from '../lib/mail-entwuerfe.mjs';
import { baueNachricht } from '../lib/smtp.mjs';
import { postfachZugangPfad } from '../lib/postfach-vorpruefung.mjs';
import { ablagePfad, leseAblage, schreibeAblage, plane, suchBefunde, entwurfFuer, TAGE } from '../lib/adresspruefung.mjs';
import { fadenSuchen } from './muster-entwurf.mjs';

const kurzFehler = e => String(e?.message || e).split('\n')[0].slice(0, 200);

function ladeBestellungen(privat) {
  try { return JSON.parse(fs.readFileSync(path.join(privat, 'bestelluebersicht', 'orders.json'), 'utf8')).orders || []; } catch { return []; }
}

/** @returns {Promise<{ok: boolean, meldung: string, neu: number, entwuerfe: number, behoben: number, treffer: object[]}>} */
export async function adresspruefungLauf({ privat, trocken = false, tage = TAGE, jetzt = new Date(), env = process.env, deps = {} } = {}) {
  const leer = meldung => ({ ok: true, meldung, neu: 0, entwuerfe: 0, behoben: 0, treffer: [] });
  if (String(env.TP_ADRESSPRUEFUNG || '').toLowerCase() === 'aus') return leer('abgeschaltet (TP_ADRESSPRUEFUNG=aus)');
  const orders = (deps.bestellungen || ladeBestellungen)(privat);
  if (!orders.length) return leer('keine Bestelldaten');
  const datei = ablagePfad(privat);
  let ablage = leseAblage(datei);
  const { neu, behoben } = plane({ orders, ablage, jetzt, tage });
  const alle = suchBefunde(orders, { jetzt, tage }).length;
  const treffer = neu.map(n => ({ name: n.order.name, arten: n.befunde.map(b => b.art) }));
  if (trocken) return { ok: true, meldung: `TROCKEN · ${alle} Bestellungen mit Befund in ${tage} Tagen, davon ${neu.length} noch nicht verschickt${neu.length ? `: ${treffer.map(t => `${t.name} (${t.arten.join('+')})`).join(', ')}` : ''}`, neu: neu.length, entwuerfe: 0, behoben: behoben.length, treffer };

  const zugang = (deps.zugangLesen || lesePostfach)(postfachZugangPfad(privat));
  const ablegen = deps.ablegen || entwurfAblegen;
  const faden = deps.faden || fadenSuchen;
  const domain = String(zugang?.zugang?.absender || '').split('@')[1] || 'teppich-paradies.net';
  const speichere = (id, fall) => { ablage = leseAblage(datei); ablage.faelle[id] = fall; schreibeAblage(datei, ablage); };
  let ok = true;
  let entwuerfe = 0;
  const probleme = [];

  // Neue Faelle: erst merken, dann ablegen - bricht es ab, prueft der naechste Takt mit derselben Message-ID.
  for (const { order, befunde } of neu) {
    const e = entwurfFuer(order, befunde);
    const fall = { name: order.name, kunde: String(order.shippingAddress?.name || '').trim() || null, am: jetzt.toISOString(), status: 'offen',
      befunde: befunde.map(b => ({ art: b.art, text: b.text })), entwurf: false };
    if (e.an && zugang?.zugang) { fall.messageId = `<adresspruefung.${randomUUID()}@${domain}>`; fall.nachricht = e; fall.abgelegt = false; }
    speichere(order.id, fall);
  }
  // Gemerkte, aber nicht bestaetigte Entwuerfe ablegen (auch die aus frueheren Takten).
  for (const [id, fall] of Object.entries(leseAblage(datei).faelle)) {
    if (fall.status !== 'offen' || fall.abgelegt !== false || !fall.nachricht) continue;
    try {
      let f = await faden(zugang.zugang, fall.messageId);
      if (!f.gefunden) {
        const { daten } = baueNachricht({ von: { name: zugang.zugang.absenderName, adresse: zugang.zugang.absender }, an: [fall.nachricht.an], betreff: fall.nachricht.betreff, text: fall.nachricht.text, messageId: fall.messageId, datum: new Date(fall.am) });
        await ablegen(zugang.zugang, daten);
        f = await faden(zugang.zugang, fall.messageId);
      }
      if (!f.gefunden) { ok = false; probleme.push(`${fall.name}: Entwurf nach dem Ablegen nicht gefunden`); continue; }
      const { nachricht, ...rest } = fall;
      speichere(id, { ...rest, abgelegt: true, entwurf: true, thread: f.thread || null });
      entwuerfe += 1;
    } catch (err) { ok = false; probleme.push(`${fall.name}: Entwurf nicht sicher angelegt (${kurzFehler(err)})`); }
  }
  // Behoben: Adresse in Shopify korrigiert, Versandvorbereitung wieder frei.
  for (const id of behoben) { const f = leseAblage(datei).faelle[id]; if (f) speichere(id, { ...f, status: 'behoben', behobenAm: jetzt.toISOString() }); }

  const teile = [neu.length ? `${neu.length} neue Befunde (${treffer.map(t => t.name).join(', ')})` : null, entwuerfe ? `${entwuerfe} Entwurf/Entwürfe an Kunden abgelegt` : null,
    behoben.length ? `${behoben.length} behoben` : null, probleme.length ? `Hinweis: ${probleme.join('; ')}` : null].filter(Boolean);
  return { ok, meldung: teile.join(' · ') || 'nichts zu tun', neu: neu.length, entwuerfe, behoben: behoben.length, treffer };
}

async function main(argv) {
  const trocken = argv.includes('--trocken');
  const i = argv.indexOf('--tage');
  const tage = i >= 0 ? Number(argv[i + 1]) || TAGE : TAGE;
  const privat = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
  const r = await adresspruefungLauf({ privat, trocken, tage });
  console.log(r.meldung);
  return r.ok ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => { console.error(e.message); process.exitCode = 1; });
}
